// Renderer projection of backend-issued review-only rows. This is not a local
// authority store, and never sends raw paths or metadata to a removal route.
import { REVIEW_LIMITS } from '../packages/purgeon-core/src/internal/cleaner-review-plan.js';
const id = value => typeof value === 'string' && value.length > 0 && value.length <= 128;
const hex = value => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);
const count = value => Number.isSafeInteger(value) && value >= 0;
const fail = () => { throw new Error('Cleaner review response is invalid or stale'); };
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const keys = (value, names) => value && typeof value === 'object' && !Array.isArray(value) && Object.keys(value).length === names.length && names.every(name => Object.hasOwn(value, name));
const rowKeys = ['id', 'categoryId', 'path', 'bytes', 'newest'];
function copyRow(row) {
  if (!keys(row, rowKeys) || !id(row.id) || typeof row.categoryId !== 'string' || typeof row.path !== 'string' || !row.path || row.path.length > REVIEW_LIMITS.pathChars || !count(row.bytes) || !count(row.newest)) fail();
  return Object.freeze({ id: row.id, categoryId: row.categoryId, path: row.path, bytes: row.bytes, newest: row.newest });
}
const rowArray = rows => {
  if (!Array.isArray(rows) || rows.length > REVIEW_LIMITS.scanRows) fail();
  return Object.freeze(rows.map(copyRow));
};
async function digest(value) {
  const raw = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify(value)));
  return Array.from(new Uint8Array(raw), byte => byte.toString(16).padStart(2, '0')).join('');
}
export function createCleanerReviewClient({ invoke, scope, inventory, nonce = () => crypto.randomUUID() }) {
  const context = Object.freeze({ requestId: scope.requestId, scanId: scope.scanId, sessionId: scope.sessionId });
  const matches = value => value?.requestId === context.requestId && value?.scanId === context.scanId && value?.sessionId === context.sessionId;
  if (!keys(inventory, ['requestId', 'scanId', 'sessionId', 'policy', 'rows', 'reviewOnly']) || !matches(inventory) || inventory.reviewOnly !== true || !keys(inventory.policy, ['ruleRevision', 'exclusionRevision']) || !hex(inventory.policy.ruleRevision) || !hex(inventory.policy.exclusionRevision)) fail();
  const policy = Object.freeze({ ruleRevision: inventory.policy.ruleRevision, exclusionRevision: inventory.policy.exclusionRevision });
  const rows = rowArray(inventory.rows);
  if (new Set(rows.map(row => row.id)).size !== rows.length || rows.reduce((n, row) => n + row.path.length, 0) > REVIEW_LIMITS.scanPathChars) fail();
  const known = new Map(rows.map(row => [row.id, row]));
  let current = null, closed = false;
  const call = (name, body) => invoke(`junk:${name}`, body);
  function select(ids, limit, nonempty = false) {
    if (closed || !Array.isArray(ids) || ids.length > limit || (nonempty && !ids.length) || new Set(ids).size !== ids.length || ids.some(value => !known.has(value))) fail();
    const set = new Set(ids);
    return rows.filter(row => set.has(row.id));
  }
  function projectSelection({ scanId, selectedIds, visibleIds }) {
    if (scanId !== context.scanId) fail();
    const selectedRows = Object.freeze(select(selectedIds, REVIEW_LIMITS.selectedRows));
    const visibleRows = Object.freeze(select(visibleIds, REVIEW_LIMITS.scanRows));
    const visibleSet = new Set(visibleIds);
    const selectedBytes = selectedRows.reduce((n, row) => n + row.bytes, 0);
    if (!count(selectedBytes)) fail();
    return Object.freeze({ scanId, selectedRows, visibleRows, selectedCount: selectedRows.length, selectedBytes, hiddenSelectedCount: selectedRows.filter(row => !visibleSet.has(row.id)).length, reviewOnly: true });
  }
  function discardReview() {
    const attempt = current; current = null;
    if (attempt && !closed) { try { void Promise.resolve(call('reviewDiscard', { ...context, reviewRequestId: attempt.id })).catch(() => {}); } catch { /* Locally invalidated; backend expiry is fail closed. */ } }
  }
  function cancelSession() {
    if (closed) return;
    discardReview(); closed = true;
    try { void Promise.resolve(call('reviewCancel', context)).catch(() => {}); } catch { /* Locally closed; backend expiry is fail closed. */ }
  }
  async function prepareReview({ scanId, selectedIds }) {
    if (scanId !== context.scanId || closed) fail();
    discardReview();
    const selectedRows = select(selectedIds, REVIEW_LIMITS.selectedRows, true);
    const selectedBytes = selectedRows.reduce((n, row) => n + row.bytes, 0);
    if (!count(selectedBytes)) fail();
    const attempt = { id: nonce(), review: null }; current = attempt;
    try {
      const result = await call('reviewPrepare', { ...context, reviewRequestId: attempt.id, selectedIds: selectedRows.map(row => row.id) });
      if (closed || current !== attempt || !matches(result) || result.reviewRequestId !== attempt.id || !keys(result, ['requestId', 'scanId', 'sessionId', 'reviewRequestId', 'token', 'reviewDigest', 'schema', 'policy', 'selectedRows', 'selectedCount', 'selectedBytes', 'expiresAt', 'reviewOnly']) || result.schema !== 1 || result.reviewOnly !== true || !id(result.token) || !hex(result.reviewDigest) || !same(result.policy, policy) || !same(rowArray(result.selectedRows), selectedRows) || result.selectedCount !== selectedRows.length || result.selectedBytes !== selectedBytes || !Number.isFinite(result.expiresAt) || result.expiresAt <= 0) fail();
      const payload = { token: result.token, schema: 1, scanId, policy, selectedRows, selectedCount: selectedRows.length, selectedBytes, expiresAt: result.expiresAt, reviewOnly: true };
      if (await digest(payload) !== result.reviewDigest || closed || current !== attempt) fail();
      attempt.review = Object.freeze({ ...payload, reviewDigest: result.reviewDigest });
      return attempt.review;
    } catch (error) { if (current === attempt) discardReview(); throw error; }
  }
  async function acknowledgeReview({ scanId, token, reviewDigest }) {
    const attempt = current;
    if (closed || scanId !== context.scanId || !attempt?.review || token !== attempt.review.token || reviewDigest !== attempt.review.reviewDigest) fail();
    try {
      const result = await call('reviewAcknowledge', { ...context, reviewRequestId: attempt.id, token, reviewDigest });
      if (closed || current !== attempt || !matches(result) || result.reviewRequestId !== attempt.id || !keys(result, ['requestId', 'scanId', 'sessionId', 'reviewRequestId', 'schema', 'reviewDigest', 'selectedCount', 'status', 'reviewOnly', 'executionAuthorized']) || result.schema !== 1 || result.reviewDigest !== reviewDigest || result.selectedCount !== attempt.review.selectedCount || result.status !== 'reviewed' || result.reviewOnly !== true || result.executionAuthorized !== false) fail();
      current = null;
      return Object.freeze({ schema: 1, scanId, reviewDigest, selectedCount: result.selectedCount, status: 'reviewed', reviewOnly: true, executionAuthorized: false });
    } catch (error) { if (current === attempt) discardReview(); throw error; }
  }
  return Object.freeze({ scan: Object.freeze({ scanId: context.scanId, policy, rows, reviewOnly: true }), projectSelection, prepareReview, acknowledgeReview, discardReview, cancelSession });
}
