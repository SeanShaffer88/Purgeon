// Conservative cleaner: known direct-file leaves only; permanent Windows cleanup is unavailable.
// Recovery depends on the exact Recycle Bin copy remaining available; no blanket Undo promise.
import { sys, env, homeDir } from './sys.js';
import * as path from './winpath.js';

const DAY = 24 * 3600 * 1000;

const local = (...p) => env('LOCALAPPDATA') && path.join(env('LOCALAPPDATA'), ...p);
const win = (...p) => env('SystemRoot') && path.join(env('SystemRoot'), ...p);
const progData = (...p) => env('ProgramData') && path.join(env('ProgramData'), ...p);

export const CATEGORIES = [
  { id: 'usertemp', label: 'Temporary files', detail: 'Known local AppData Temp folder only. Recent files and all folders are kept.', roots: () => [local('Temp')], minAge: DAY },
  { id: 'wintemp', label: 'Windows temporary files', detail: 'The Windows Temp folder. Items used in the last day are kept.', roots: () => [win('Temp')], minAge: DAY, admin: true },
  { id: 'dumps', label: 'Crash dumps', detail: 'Memory dumps written when programs or Windows crashed.', roots: () => [local('CrashDumps')] },
  {
    id: 'wer',
    label: 'Windows error reports',
    detail: 'Problem reports already sent or queued for Microsoft.',
    roots: () => [progData('Microsoft', 'Windows', 'WER', 'ReportArchive'), progData('Microsoft', 'Windows', 'WER', 'ReportQueue'), local('Microsoft', 'Windows', 'WER', 'ReportArchive'), local('Microsoft', 'Windows', 'WER', 'ReportQueue')],
  },
  { id: 'thumbs', label: 'Thumbnail cache', detail: 'Explorer rebuilds thumbnails when needed. Files in use are skipped.', roots: () => [local('Microsoft', 'Windows', 'Explorer')], match: /^thumbcache_.*\.db$/i },
  { id: 'shaders', label: 'DirectX shader cache', detail: 'Compiled graphics shaders; games and apps rebuild them.', roots: () => [local('D3DSCache'), local('NVIDIA', 'DXCache'), local('AMD', 'DxCache')] },
  { id: 'update', label: 'Windows Update downloads', detail: 'Update files already downloaded. Windows downloads them again if still needed.', roots: () => [win('SoftwareDistribution', 'Download')], minAge: 3 * DAY, admin: true },
  {
    id: 'delivery',
    label: 'Delivery Optimization cache',
    detail: 'Update pieces kept to share with other PCs.',
    roots: () => [win('ServiceProfiles', 'NetworkService', 'AppData', 'Local', 'Microsoft', 'Windows', 'DeliveryOptimization', 'Cache')],
    admin: true,
  },
  // Privacy traces: not junk as such, so they start unselected.
  { id: 'recent', label: 'Recent files list', detail: 'Shortcuts to files you opened recently. The files themselves are not touched.', roots: () => [env('APPDATA') && path.join(env('APPDATA'), 'Microsoft', 'Windows', 'Recent')], match: /\.lnk$/i, privacy: true },
  {
    id: 'jumplists',
    label: 'Jump lists',
    detail: 'Recent and pinned items shown when you right-click taskbar icons.',
    roots: () => [env('APPDATA') && path.join(env('APPDATA'), 'Microsoft', 'Windows', 'Recent', 'AutomaticDestinations'), env('APPDATA') && path.join(env('APPDATA'), 'Microsoft', 'Windows', 'Recent', 'CustomDestinations')],
    match: /-ms$|Destinations-ms$|\.(automatic|custom)Destinations-ms$/i,
    privacy: true,
  },
  { id: 'iconcache', label: 'Icon cache', detail: 'Explorer rebuilds program and file icons when needed. Files in use are skipped.', roots: () => [local('Microsoft', 'Windows', 'Explorer')], match: /^iconcache_.*\.db$/i, privacy: true },
  {
    id: 'appdata',
    label: 'Retained Store app data',
    detail: 'Retained settings and user data are not cleanup candidates.',
    roots: () => [],
  },
  // Browser caches — safe to clean, browsers rebuild them.
  { id: 'chrome-cache',
    label: 'Google Chrome cache',
    detail: 'Chromium cache, code cache and GPU cache. Sites load again on next visit.',
    roots: () => [
      local('Google', 'Chrome', 'User Data', 'Default', 'Cache'),
      local('Google', 'Chrome', 'User Data', 'Default', 'Code Cache'),
      local('Google', 'Chrome', 'User Data', 'Default', 'GPUCache'),
      local('Google', 'Chrome SxS', 'User Data', 'Default', 'Cache'),
      local('Google', 'Chrome SxS', 'User Data', 'Default', 'Code Cache'),
      local('Google', 'Chrome SxS', 'User Data', 'Default', 'GPUCache'),
    ],
    minAge: DAY,
  },
  { id: 'edge-cache',
    label: 'Microsoft Edge cache',
    detail: 'Chromium cache, code cache and GPU cache. Sites load again on next visit.',
    roots: () => [
      local('Microsoft', 'Edge', 'User Data', 'Default', 'Cache'),
      local('Microsoft', 'Edge', 'User Data', 'Default', 'Code Cache'),
      local('Microsoft', 'Edge', 'User Data', 'Default', 'GPUCache'),
      local('Microsoft', 'Edge SxS', 'User Data', 'Default', 'Cache'),
      local('Microsoft', 'Edge SxS', 'User Data', 'Default', 'Code Cache'),
      local('Microsoft', 'Edge SxS', 'User Data', 'Default', 'GPUCache'),
    ],
    minAge: DAY,
  },
  { id: 'firefox-cache',
    label: 'Mozilla Firefox cache',
    detail: 'Firefox cache2 and startup cache. Pages re-fetch assets on next visit.',
    roots: () => [local('Mozilla', 'Firefox', 'Profiles')],
    match: /^(cache2|startupCache)$/i,
    minAge: DAY,
  },
  // Retired raw profile deletion rules; retain IDs for existing saved settings.
  { id: 'chrome-cookies', label: 'Chrome cookies and history', detail: 'Unavailable: profile data is protected.', roots: () => [], privacy: true },
  { id: 'edge-cookies', label: 'Edge cookies and history', detail: 'Unavailable: profile data is protected.', roots: () => [], privacy: true },
  { id: 'firefox-cookies', label: 'Firefox cookies and history', detail: 'Unavailable: profile data is protected.', roots: () => [], privacy: true },
];

// Permanent Windows cleanup is suspended while exact native admission and
// recovery are qualified. The former fixed Disk Cleanup selection number
// could overlap an existing selection. No system tools or registry writes run.
const systemUnavailable = 'Unavailable: permanent Windows cleanup requires separate safety qualification.';
export const SYSTEM_CATEGORIES = [
  { id: 'winsxs', label: 'Outdated WinSxS libraries' },
  { id: 'windowsold', label: 'Previous Windows installation' },
  { id: 'updatecleanup', label: 'Windows Update clean-up' },
  { id: 'retaildemo', label: 'Windows demo content' },
  { id: 'restorepoints', label: 'Older system restore points' },
];

export async function scanSystem() {
  return SYSTEM_CATEGORIES.map(c => ({ ...c, detail: systemUnavailable, system: true, admin: true, items: [], present: false, unavailable: true, bytes: null, note: systemUnavailable }));
}

export async function cleanSystem(ids, shouldStop) {
  return SYSTEM_CATEGORIES.filter(c => ids.includes(c.id)).map(c => ({ id: c.id, label: c.label, ok: false, detail: shouldStop && shouldStop() ? 'Cancelled' : systemUnavailable, freed: 0 }));
}
// Containment policy: only named, ordinary immediate file leaves. Legacy
// privacy/retained data options stay recognizable but cannot authorize removal.
const unavailableIds = new Set(['wintemp', 'update', 'delivery', 'appdata', 'chrome-cookies', 'edge-cookies', 'firefox-cookies', 'firefox-cache']);
const unavailableReason = 'Unavailable: this category needs a separately verified, safe cleanup method.';
export const categoryUnavailable = id => unavailableIds.has(id);
const sensitiveLeaf = /^(?:login data|web data|bookmarks|history|visited links|top sites|cookies|places\.sqlite|favicons\.sqlite|logins\.json|key[34]\.db|sessionstore(?:\.jsonlz4)?|siteSecurityService\.txt)(?:$|[-.])/i;

function ordinaryPath(p) {
  if (typeof p !== 'string' || !/^[a-z]:\\/i.test(p) || p.slice(2).includes(':') || /[/~<>"|?*\x00-\x1f]/.test(p)) return null;
  const parts = p.slice(3).split('\\');
  if (parts.some(part => !part || /[. ]$/.test(part) || /^(?:con|prn|aux|nul|conin\$|conout\$|com[0-9\u00b9\u00b2\u00b3]|lpt[0-9\u00b9\u00b2\u00b3])(?:\.|$)/i.test(part))) return null;
  return p.toLowerCase();
}

const within = (p, parent) => p === parent || p.startsWith(parent + '\\');
// Generic leftover/recording cleanup must not route around cleaner policy by
// relabeling a profile as a file or directory. Both ancestor and descendant
// intersections are blocked regardless of caller-supplied kind. This protects
// known standard roots, not arbitrary relocated or portable browser profiles.
function protectedProfileRoots() {
  const home = homeDir();
  const bases = [env('LOCALAPPDATA'), env('APPDATA'), ...(home ? ['Local', 'LocalLow', 'Roaming'].map(name => path.join(home, 'AppData', name)) : [])].filter(Boolean);
  const profiles = [
    'Google\\Chrome\\User Data', 'Google\\Chrome SxS\\User Data', 'Google\\Chrome Beta\\User Data', 'Google\\Chrome Dev\\User Data',
    'Microsoft\\Edge\\User Data', 'Microsoft\\Edge SxS\\User Data', 'Microsoft\\Edge Beta\\User Data', 'Microsoft\\Edge Dev\\User Data',
    'BraveSoftware\\Brave-Browser\\User Data', 'BraveSoftware\\Brave-Browser-Beta\\User Data', 'BraveSoftware\\Brave-Browser-Nightly\\User Data',
    'Chromium\\User Data', 'Vivaldi\\User Data', 'Mozilla\\Firefox', 'Opera Software', 'Waterfox', 'LibreWolf',
    'Moonchild Productions\\Pale Moon', 'Zen Browser', 'zen', 'Packages',
  ];
  return bases.flatMap(base => profiles.map(profile => ordinaryPath(path.join(base, profile)))).filter(Boolean);
}

export function protectedCleanupReason(p) {
  const n = ordinaryPath(p);
  if (!n) return 'Non-ordinary path or alias, skipped';
  if (n.slice(3).split('\\').some(part => sensitiveLeaf.test(part))) return 'Protected browser data, skipped';
  if (protectedProfileRoots().some(root => within(n, root) || within(root, n))) return 'Protected browser profile or retained app data; use only the reviewed cleaner cache route, skipped';
  return null;
}
function safeRule(p) {
  const n = ordinaryPath(p);
  if (!n || sensitiveLeaf.test(path.basename(n))) return null;
  const forbidden = [env('SystemRoot'), env('windir'), local('Packages'), sys.info?.dataDir].map(ordinaryPath).filter(Boolean);
  if (forbidden.some(r => within(n, r)) || /^[a-z]:\\windows(?:\\|$)/i.test(n)) return null;
  for (const c of CATEGORIES) {
    if (categoryUnavailable(c.id)) continue;
    for (const root of c.roots().map(ordinaryPath).filter(Boolean)) {
      if (path.dirname(n) !== root) continue;
      if (c.match && !c.match.test(path.basename(n))) continue;
      return c;
    }
  }
  return null;
}

export function isJunkPath(p) { return !!safeRule(p); }

// Review-only policy snapshot: same live rules/roots used by safeRule. Increment
// this schema when its path admission or protected-root semantics change. No
// custom Cleaner exclusions exist; that fact is bound independently by the adapter.
function reviewRuleProjection() {
  return JSON.stringify({ schema: 'cleaner-rules-v1', sensitiveLeaf: sensitiveLeaf.source, sensitiveFlags: sensitiveLeaf.flags,
    forbidden: [env('SystemRoot'), env('windir'), local('Packages'), sys.info?.dataDir].map(value => value ?? null),
    categories: CATEGORIES.map(c => ({ id: c.id, roots: c.roots().map(value => value ?? null), minAge: c.minAge ?? 0,
      match: c.match?.source ?? null, matchFlags: c.match?.flags ?? null, unavailable: categoryUnavailable(c.id), admin: !!c.admin, privacy: !!c.privacy })) });
}
function readReviewPolicy() {
  try { return reviewRuleProjection(); } catch { return null; }
}

const rootKeys = ['schema', 'root', 'scanId', 'status', 'reason', 'visited', 'lookahead', 'entries'];
const rowKeys = ['path', 'dir', 'bytes', 'newest'];
const exactKeys = (value, keys) => value != null && typeof value === 'object' && !Array.isArray(value) && Object.keys(value).length === keys.length && keys.every(key => Object.hasOwn(value, key));
const scanStates = new Set(['complete', 'missing', 'partial', 'canceled', 'failed']);
const scanReasons = {
  missing: new Set(['missingRoot']),
  canceled: new Set(['canceled']),
  partial: new Set(['timeBudget', 'entryBudget', 'entryReadFailed', 'invalidName', 'ambiguousName', 'metadataFailed', 'reparseEntry', 'unsupportedEntry', 'modifiedUnavailable', 'sizeBudget', 'rootChanged', 'batchEntryBudget']),
  failed: new Set(['invalidRoot', 'reparseRoot', 'notDirectory', 'accessDenied', 'rootReadFailed', 'workerFailed', 'scanBusy', 'staleScan', 'scanStateFailed']),
};const failRoot = (root, scanId, reason = 'unexpectedResponse', status = 'failed') => ({ schema: 1, root, scanId, status, reason, visited: 0, lookahead: false, entries: [] });
const safeId = value => Number.isSafeInteger(value) && value > 0;
const sameLeaf = (a, b) => a.path === b.path && a.dir === false && b.dir === false && a.bytes === b.bytes && a.newest === b.newest;

export function validateRootScan(value, root, scanId, maxEntries = 4096) {
  if (!exactKeys(value, rootKeys) || value.schema !== 1 || value.root !== root || value.scanId !== scanId || !safeId(scanId)
      || !scanStates.has(value.status) || !Number.isSafeInteger(value.visited) || value.visited < 0 || value.visited > maxEntries || typeof value.lookahead !== 'boolean' || (value.lookahead && (value.visited !== maxEntries || !['partial', 'canceled'].includes(value.status))) || !Array.isArray(value.entries)
      || value.entries.length > value.visited || (value.status === 'complete' ? value.reason !== null : !scanReasons[value.status]?.has(value.reason) || value.entries.length !== 0)) return failRoot(root, scanId);
  const seen = new Set();
  let bytes = 0;
  for (const e of value.entries) {
    const normal = ordinaryPath(e?.path);
    if (!exactKeys(e, rowKeys) || !normal || path.dirname(normal) !== ordinaryPath(root) || seen.has(normal) || e.dir !== false || !Number.isSafeInteger(e.bytes) || e.bytes < 0 || !Number.isSafeInteger(e.newest) || e.newest <= 0 || !Number.isSafeInteger(bytes + e.bytes)) return failRoot(root, scanId);
    seen.add(normal);
    bytes += e.bytes;
  }
  return { schema: 1, root, scanId, status: value.status, reason: value.reason, visited: value.visited, lookahead: value.lookahead,
    entries: value.entries.map(e => ({ path: e.path, dir: false, bytes: e.bytes, newest: e.newest })) };
}

async function readRoot(root, scanId, maxMs, maxEntries = 4096) {
  try { return validateRootScan(await sys.listJunk(root, maxMs, scanId, maxEntries), root, scanId, maxEntries); }
  catch { return failRoot(root, scanId, 'workerFailed'); }
}

let current = null;
let generation = 0;
let pending = Promise.resolve();
export function invalidateScan(scanId) {
  if (current?.scanId === scanId) current = null;
}

// Shared by dry run and apply. The scan membership is process-local, and the
// second full root observation compares exact size/time. Neither is a held file
// identity across the later native move; that remains a separate gate.
export async function checkJunkItem(item, now = Date.now()) {
  const c = safeRule(item?.path);
  const approved = current;
  const expected = approved?.items.get(ordinaryPath(item?.path));
  if (!c || item.dir !== false || !approved || item.scanId !== approved.scanId || !expected || !sameLeaf(expected, item)) return { ok: false, detail: 'Run a complete current Cleaner scan and review the exact file; skipped' };
  let scanId;
  try {
    scanId = await sys.beginScans();
    if (!safeId(scanId)) throw new Error('scan unavailable');
    const observed = await readRoot(path.dirname(item.path), scanId, 8000);
    if (observed.status !== 'complete' || current !== approved || !observed.entries.some(e => sameLeaf(e, expected))) return { ok: false, detail: 'Cleaner scan is incomplete or file changed; skipped' };
    if (c.minAge && now - expected.newest < c.minAge) return { ok: false, detail: 'File is too recent; skipped' };
    if (await sys.finishScans(scanId) !== true) return { ok: false, detail: 'Could not close the scan; skipped' };
    scanId = undefined;
    return current === approved ? { ok: true } : { ok: false, detail: 'Cleaner scan changed; skipped' };
  } catch { return { ok: false, detail: 'Fresh Cleaner scan failed; skipped' }; }
  finally { if (safeId(scanId)) await sys.finishScans(scanId).catch(() => {}); }
}

function categoryState(roots) {
  if (roots.some(r => r.status === 'canceled')) return 'canceled';
  if (roots.some(r => r.status === 'partial')) return 'partial';
  if (roots.some(r => r.status === 'failed')) return roots.some(r => r.status === 'complete' || r.status === 'missing') ? 'partial' : 'failed';
  return roots.every(r => r.status === 'missing') ? 'missing' : 'complete';
}

export const scanIncomplete = category => !category.unavailable && !['complete', 'missing'].includes(category.status);

// One process-local latest scan, with serialized native batches. Starting a new
// request immediately invalidates prior candidates; a deferred old result can
// never publish current eligibility.
export function scan(now = Date.now(), options = {}) {
  const run = ++generation;
  current = null;
  const stopped = () => generation !== run || options.shouldStop?.() === true;
  const execute = async () => {
    const reviewPolicyAtStart = readReviewPolicy();
    const wanted = options.categoryIds ? new Set(options.categoryIds) : null;
    const categories = CATEGORIES.filter(c => !wanted || wanted.has(c.id));
    const result = [];
    const rootCache = new Map();
    const start = performance.now();
    let remainingEntries = 8192;
    let scanId, finished = false;
    try {
      if (!stopped() && categories.some(c => !categoryUnavailable(c.id) && c.roots().some(root => ordinaryPath(root)))) {
        try { scanId = await sys.beginScans(); } catch { /* unavailable below */ }
        if (safeId(scanId)) options.onToken?.(scanId);
      }
      for (const c of categories) {
        const declaredRoots = c.roots();
        const roots = [...new Set(declaredRoots.filter(Boolean))];
        const unavailable = categoryUnavailable(c.id);
        const summary = { id: c.id, label: c.label, detail: unavailable ? unavailableReason : c.detail,
          admin: !!c.admin, privacy: !!c.privacy, unavailable, status: 'unavailable', scanId: safeId(scanId) ? scanId : null, roots: [], bytes: null, items: [] };
        if (unavailable) { result.push(summary); continue; }
        const observations = !declaredRoots.length || declaredRoots.some(root => !root) ? [failRoot(null, scanId, 'missingEnvironment')] : [];
        for (const root of roots) {
          if (!ordinaryPath(root)) observations.push(failRoot(root, scanId, 'invalidRoot'));
          else if (stopped()) observations.push(failRoot(root, scanId, 'canceled', 'canceled'));
          else if (!safeId(scanId)) observations.push(failRoot(root, scanId, 'scanBusy'));
          else if (remainingEntries <= 0 && !rootCache.has(root)) observations.push(failRoot(root, scanId, 'batchEntryBudget', 'partial'));
          else if (performance.now() - start >= 8000) observations.push(failRoot(root, scanId, 'timeBudget', 'partial'));
          else {
            const reused = rootCache.has(root);
            if (!reused) {
              // Reserve room for one metadata-free lookahead, including failures.
              const maxEntries = Math.min(4096, remainingEntries - 1);
              const observed = await readRoot(root, scanId, Math.max(1, Math.floor(8000 - (performance.now() - start))), maxEntries);
              const unknown = ['workerFailed', 'unexpectedResponse'].includes(observed.reason);
              const charge = unknown ? maxEntries + 1 : observed.visited + Number(observed.lookahead);
              remainingEntries -= charge;
              rootCache.set(root, { ...observed, inspectionUnknown: unknown, budgetCharged: charge });
            }
            const cached = rootCache.get(root);
            observations.push({ ...cached, reused, budgetCharged: reused ? 0 : cached.budgetCharged });
          }
        }
        const status = stopped() ? 'canceled' : categoryState(observations);
        const items = status === 'complete' ? observations.flatMap(r => r.entries).filter(e =>
          safeRule(e.path)?.id === c.id && (!c.minAge || now - e.newest >= c.minAge)) : [];
        const bytes = items.reduce((n, i) => n + i.bytes, 0);
        result.push({ ...summary, status: Number.isSafeInteger(bytes) ? status : 'partial',
          roots: observations.map(({ root, status, reason, visited, lookahead, inspectionUnknown, budgetCharged, reused }) => ({ root, status, reason, visited: inspectionUnknown ? null : visited, lookahead: inspectionUnknown ? null : lookahead, budgetCharged: budgetCharged ?? 0, reused: !!reused })),
          items: Number.isSafeInteger(bytes) ? items : [], bytes: status === 'complete' && Number.isSafeInteger(bytes) ? bytes : null });
      }
      if (safeId(scanId)) {
        if (stopped()) await sys.cancelScans(scanId).catch(() => {});
        finished = await sys.finishScans(scanId).catch(() => false) === true;
      }
    } finally { if (safeId(scanId) && !finished) await sys.finishScans(scanId).catch(() => {}); }
    if (stopped() || (!finished && safeId(scanId))) return result.map(c => c.unavailable ? c : { ...c, status: stopped() ? 'canceled' : 'failed', bytes: null, items: [] });
    if (safeId(scanId) && finished) {
      const complete = result.filter(c => c.status === 'complete');
      const policyAtFinish = readReviewPolicy();
      const entries = complete.flatMap(c => c.items.map(i => [ordinaryPath(i.path), { ...i, categoryId: c.id }]));
      const items = new Map(entries);
      current = { scanId, items, categoryIds: Object.freeze(categories.map(c => c.id)),
        reviewPolicy: reviewPolicyAtStart !== null && reviewPolicyAtStart === policyAtFinish && items.size === entries.length ? policyAtFinish : null };
    }
    return result;
  };
  const work = pending.then(execute);
  pending = work.catch(() => {});
  return work;
}

// Private trusted core adapter. Never accepts renderer rows, paths or bytes.
// This is complete scan membership only, not fresh native file identity.
export function captureCleanerReview(scanId) {
  const observed = current;
  const isCurrent = () => {
    if (observed === null || current !== observed || observed.scanId !== scanId || observed.reviewPolicy === null) return false;
    if (readReviewPolicy() !== observed.reviewPolicy) { observed.reviewPolicy = null; return false; }
    return true;
  };
  if (!safeId(scanId) || !isCurrent()) throw new Error('Current Cleaner review scan unavailable');
  const candidates = [];
  for (const item of observed.items.values()) {
    const rule = safeRule(item.path);
    if (!rule || rule.id !== item.categoryId || (rule.minAge && Date.now() - item.newest < rule.minAge)) { observed.reviewPolicy = null; throw new Error('Cleaner review rules changed'); }
    candidates.push(Object.freeze({ categoryId: rule.id, path: item.path, bytes: item.bytes, newest: item.newest }));
  }
  return Object.freeze({ scanId, categoryIds: observed.categoryIds, ruleProjection: observed.reviewPolicy, exclusionProjection: '{"schema":1,"customExclusions":false}',
    candidates: Object.freeze(candidates), isCurrent });
}

// Renderer claims alone do not grant admission; fresh backend preflight also
// checks membership and source metadata.
export const cleanupItems = categories => (categories || []).flatMap(c => c.unavailable || c.status !== 'complete' || current?.scanId !== c.scanId || !Array.isArray(c.items) ? [] : c.items
  .filter(i => safeRule(i.path)?.id === c.id && current.items.has(ordinaryPath(i.path)) && sameLeaf(i, current.items.get(ordinaryPath(i.path))))
  .map(i => ({ kind: 'junk', path: i.path, dir: false, bytes: i.bytes, newest: i.newest, scanId: c.scanId, confidence: 'high', reason: c.label })));