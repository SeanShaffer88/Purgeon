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

// Shared by dry run and apply. A fresh stat cannot prove file identity across
// the later native move; held identity and full scan receipts are subsequent gates.
export async function checkJunkItem(item, now = Date.now()) {
  const c = safeRule(item?.path);
  if (!c || item.dir !== false) return { ok: false, detail: 'Unavailable or outside the permitted direct-file cleanup rule; skipped' };
  const entries = await sys.readDir(path.dirname(item.path)).catch(() => null);
  const matches = Array.isArray(entries) ? entries.filter(entry => typeof entry.name === 'string' && entry.name.toLowerCase() === path.basename(item.path).toLowerCase()) : [];
  if (matches.length !== 1 || matches[0].file !== true || matches[0].dir !== false || matches[0].link !== false) return { ok: false, detail: 'Could not check a unique ordinary file leaf; skipped' };
  const s = await sys.stat(item.path).catch(() => null);
  if (!s || s.dir !== false || !Number.isFinite(s.modified) || s.modified <= 0 || !Number.isSafeInteger(s.size) || s.size < 0) return { ok: false, detail: 'Could not check the current regular file; skipped' };
  if (c.minAge && now - s.modified < c.minAge) return { ok: false, detail: 'File is too recent; skipped' };
  return { ok: true };
}

// Scan only the reviewed categories. Blocked categories are not enumerated.
// Completeness/cancellation are handled in a separate native scan contract.
export async function scan(now = Date.now()) {
  return Promise.all(CATEGORIES.map(async c => {
    const items = [];
    const unavailable = categoryUnavailable(c.id) || !c.roots().some(root => !!ordinaryPath(root));
    const summary = { id: c.id, label: c.label, detail: unavailable ? (['appdata','chrome-cookies','edge-cookies','firefox-cookies'].includes(c.id) ? c.detail : unavailableReason) : c.detail, admin: !!c.admin, privacy: !!c.privacy, unavailable, bytes: 0, items };
    if (unavailable) return summary;
    for (const root of [...new Set(c.roots().filter(Boolean))]) {
      if (!ordinaryPath(root)) continue;
      for (const e of await sys.listJunk(root, 8000).catch(() => [])) {
        if (e.dir !== false || safeRule(e.path)?.id !== c.id || !Number.isFinite(e.newest) || e.newest <= 0 || (c.minAge && now - e.newest < c.minAge)) continue;
        if (!Number.isSafeInteger(e.bytes) || e.bytes < 0) continue;
        items.push({ path: e.path, dir: false, bytes: e.bytes });
      }
    }
    return { ...summary, bytes: items.reduce((n, i) => n + i.bytes, 0) };
  }));
}

// Never turn a blocked category or directory into a deletion candidate.
export const cleanupItems = (categories) => categories.flatMap(c => c.unavailable ? [] : c.items
  .filter(i => i.dir === false && safeRule(i.path)?.id === c.id)
  .map(i => ({ kind: 'junk', path: i.path, dir: false, bytes: i.bytes, confidence: 'high', reason: c.label })));
