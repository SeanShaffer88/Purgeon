// Pure Cleaner review contract. Not connected to scanning, recycling, IPC or recovery.
// Neither a token nor a reviewed receipt grants permission to remove a file.
export const REVIEW_LIMITS = Object.freeze({ scanRows: 8192, selectedRows: 128, pathChars: 2048, scanPathChars: 2 * 1024 * 1024, ttlMs: 120000 });
const digestPattern = /^[a-f0-9]{64}$/;
const noncePattern = /^[a-f0-9]{32}$/;
const categoryPattern = /^[a-z][a-z0-9-]{0,63}$/;
const positive = number => Number.isSafeInteger(number) && number > 0;
const nonnegative = number => Number.isSafeInteger(number) && number >= 0;
const refuse = reason => { throw new Error(`Cleaner review refused: ${reason}`); };
function fields(value, names) {
  if (!value || Object.getPrototypeOf(value) !== Object.prototype) return false;
  const descriptors = Object.getOwnPropertyDescriptors(value);
  const keys = Reflect.ownKeys(descriptors);
  return keys.length === names.length && names.every(name => Object.hasOwn(descriptors, name) && Object.hasOwn(descriptors[name], 'value') && descriptors[name].enumerable);
}
function boundedList(value, maximum) {
  return Array.isArray(value) && Object.getPrototypeOf(value) === Array.prototype && value.length <= maximum && Reflect.ownKeys(value).length === value.length + 1
    && Array.from({ length: value.length }, (_, index) => Object.getOwnPropertyDescriptor(value, String(index))).every(d => d && Object.hasOwn(d, 'value') && d.enumerable);
}
function policyCopy(value) {
  if (!fields(value, ['ruleRevision', 'exclusionRevision']) || typeof value.ruleRevision !== 'string' || typeof value.exclusionRevision !== 'string'
      || !digestPattern.test(value.ruleRevision) || !digestPattern.test(value.exclusionRevision)) refuse('invalid policy revision');
  return Object.freeze({ ruleRevision: value.ruleRevision, exclusionRevision: value.exclusionRevision });
}
const equalPolicy = (a, b) => a.ruleRevision === b.ruleRevision && a.exclusionRevision === b.exclusionRevision;
// This is a display-data sanity check only. Native containment and object identities
// must be established by the future adapter; never interpret these paths as commands.
function displayPath(value) {
  if (typeof value !== 'string' || value.length > REVIEW_LIMITS.pathChars || !/^[a-z]:\\[^\\]/i.test(value) || /[/~<>"|?*\x00-\x1f]/.test(value) || value.slice(2).includes(':')) return false;
  return value.slice(3).split('\\').every(part => part && !/[. ]$/.test(part));
}
function validateCandidates(candidates) {
  if (!boundedList(candidates, REVIEW_LIMITS.scanRows)) refuse('invalid candidate list');
  const paths = new Set();
  let chars = 0;
  for (const row of candidates) {
    if (!fields(row, ['categoryId', 'path', 'bytes', 'newest']) || typeof row.categoryId !== 'string' || !categoryPattern.test(row.categoryId)
      || !displayPath(row.path) || !nonnegative(row.bytes) || !positive(row.newest)) refuse('invalid candidate row');
    const key = row.path.toLowerCase();
    chars += row.path.length;
    if (paths.has(key) || chars > REVIEW_LIMITS.scanPathChars) refuse('duplicate or oversized candidates');
    paths.add(key);
  }
}
const ordinal = (a, b) => a < b ? -1 : a > b ? 1 : 0;
const order = (a, b) => ordinal(a.categoryId, b.categoryId) || ordinal(a.path.toLowerCase(), b.path.toLowerCase()) || ordinal(a.path, b.path);
const defaultNonce = () => crypto.randomUUID().replaceAll('-', '');
async function sha256(value) {
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify(value)));
  return Array.from(new Uint8Array(bytes), value => value.toString(16).padStart(2, '0')).join('');
}
const copyRow = row => Object.freeze({ id: row.id, categoryId: row.categoryId, path: row.path, bytes: row.bytes, newest: row.newest });
const freezeRows = rows => Object.freeze(rows.map(copyRow));

/** Create an isolated process-local review store. The future trusted scan/policy adapter
 * owns replaceScan/updatePolicy; renderer supplies only currently issued IDs. Injected
 * clock and nonce are for deterministic tests, not alternate production authority. */
export function createCleanerReviewStore({ policy, now = () => performance.now(), nonce = defaultNonce } = {}) {
  let currentPolicy = policyCopy(policy);
  let current = null;
  let lastScanId = 0;
  let lastTime = -1;
  let generation = 0;
  let reviewNumber = 0;
  let active = null;
  function clock() {
    const time = now();
    if (!Number.isFinite(time) || time < 0 || time < lastTime) { discardReview(); refuse('clock invalid'); }
    lastTime = time;
    return time;
  }
  function nextNonce() {
    const value = nonce();
    if (typeof value !== 'string' || !noncePattern.test(value)) refuse('invalid token source');
    return value;
  }
  function discardReview() { active = null; generation++; }
  function invalidateScan() { current = null; discardReview(); }
  function updatePolicy(value) {
    let next;
    try { next = policyCopy(value); } catch (error) { invalidateScan(); throw error; }
    if (!equalPolicy(currentPolicy, next)) { currentPolicy = next; invalidateScan(); }
  }
  function replaceScan(value) {
    // A new observation invalidates previous authority even if the new result is malformed.
    invalidateScan();
    // Advance the high-water mark from an own plain-data ID before validating
    // the rest of the observation. A newer malformed completion must not allow
    // an older completion to become current. Invalid IDs never advance it.
    const descriptor = value && Object.getPrototypeOf(value) === Object.prototype ? Object.getOwnPropertyDescriptor(value, 'scanId') : null;
    const observedId = descriptor?.enumerable && Object.hasOwn(descriptor, 'value') ? descriptor.value : undefined;
    if (!positive(observedId) || observedId <= lastScanId) refuse('invalid or stale scan');
    lastScanId = observedId;
    if (!fields(value, ['scanId', 'policy', 'candidates'])) refuse('invalid scan observation');
    if (!equalPolicy(currentPolicy, policyCopy(value.policy))) refuse('stale policy');
    validateCandidates(value.candidates);
    const prefix = nextNonce();
    const rows = freezeRows([...value.candidates].sort(order).map((row, index) => ({ ...row, id: `${value.scanId}-${prefix}-${index}` })));
    current = { scanId: value.scanId, rows, byId: new Map(rows.map(row => [row.id, row])) };
    return Object.freeze({ scanId: current.scanId, policy: currentPolicy, rows, reviewOnly: true });
  }
  function requireScan(scanId) {
    if (!current || !positive(scanId) || current.scanId !== scanId) refuse('stale or missing scan');
    return current;
  }
  function identify(scan, ids, maximum, nonempty = false) {
    if (!boundedList(ids, maximum) || (nonempty && !ids.length)) refuse('invalid selection');
    const set = new Set();
    for (const id of ids) {
      if (typeof id !== 'string' || set.has(id) || !scan.byId.has(id)) refuse('unknown or duplicate item ID');
      set.add(id);
    }
    return set;
  }
  function selection(scan, ids, nonempty = false) {
    const picked = identify(scan, ids, REVIEW_LIMITS.selectedRows, nonempty);
    const rows = scan.rows.filter(row => picked.has(row.id));
    let bytes = 0;
    for (const row of rows) { bytes += row.bytes; if (!nonnegative(bytes)) refuse('selected byte total exceeds safe range'); }
    return { rows: freezeRows(rows), bytes };
  }
  function projectSelection(request) {
    if (!fields(request, ['scanId', 'selectedIds', 'visibleIds'])) refuse('invalid projection request');
    const scan = requireScan(request.scanId);
    const selected = selection(scan, request.selectedIds);
    const visible = identify(scan, request.visibleIds, REVIEW_LIMITS.scanRows);
    const hiddenSelectedCount = selected.rows.filter(row => !visible.has(row.id)).length;
    return Object.freeze({ scanId: scan.scanId, visibleRows: freezeRows(scan.rows.filter(row => visible.has(row.id))), selectedRows: selected.rows,
      selectedCount: selected.rows.length, selectedBytes: selected.bytes, hiddenSelectedCount, reviewOnly: true });
  }
  async function prepareReview(request) {
    discardReview();
    if (!fields(request, ['scanId', 'selectedIds'])) refuse('invalid review request');
    const scan = requireScan(request.scanId);
    const selected = selection(scan, request.selectedIds, true);
    const capturedPolicy = currentPolicy;
    const start = clock();
    const expiresAt = start + REVIEW_LIMITS.ttlMs;
    if (!Number.isFinite(expiresAt) || expiresAt <= start || !positive(reviewNumber + 1)) refuse('clock or review sequence invalid');
    const ticket = generation;
    const token = `${scan.scanId}-${++reviewNumber}-${nextNonce()}`;
    const review = Object.freeze({ schema: 1, scanId: scan.scanId, policy: capturedPolicy, selectedRows: selected.rows,
      selectedCount: selected.rows.length, selectedBytes: selected.bytes, expiresAt, reviewOnly: true });
    // The digest binds exact ordered selected rows, scan, policy and expiry to this token.
    const reviewDigest = await sha256({ token, ...review });
    if (generation !== ticket || current !== scan || currentPolicy !== capturedPolicy || clock() >= expiresAt) refuse('review changed or expired during preparation');
    active = Object.freeze({ token, reviewDigest, ...review });
    return active;
  }
  function cancelReview(request) {
    if (!fields(request, ['token']) || typeof request.token !== 'string') refuse('invalid cancellation');
    if (!active || request.token !== active.token) return false;
    discardReview(); return true;
  }
  function acknowledgeReview(request) {
    if (!fields(request, ['scanId', 'token', 'reviewDigest']) || typeof request.token !== 'string' || typeof request.reviewDigest !== 'string' || !digestPattern.test(request.reviewDigest)) refuse('invalid review acknowledgement');
    const scan = requireScan(request.scanId);
    if (!active || active.token !== request.token || active.reviewDigest !== request.reviewDigest || active.scanId !== scan.scanId) refuse('review absent or mismatched');
    const reviewed = active;
    discardReview(); // consume before any subsequent check; no replay on failure
    if (clock() >= reviewed.expiresAt || !equalPolicy(currentPolicy, reviewed.policy)) refuse('review expired or stale');
    return Object.freeze({ schema: 1, scanId: scan.scanId, reviewDigest: reviewed.reviewDigest, selectedCount: reviewed.selectedCount,
      status: 'reviewed', reviewOnly: true, executionAuthorized: false });
  }
  return Object.freeze({ replaceScan, updatePolicy, invalidateScan, discardReview, projectSelection, prepareReview, cancelReview, acknowledgeReview });
}
