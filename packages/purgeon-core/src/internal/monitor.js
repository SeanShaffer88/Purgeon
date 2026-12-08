// Installation monitoring: a snapshot before and after an installer runs, compared to record
// what the installation added and which existing settings it changed, so the program can be
// removed precisely later and those settings put back.
// With administrator rights, the installer is also tracked live (see src-tauri/src/tracker.rs):
// every file and registry change made by it and the processes it starts is recorded as it
// happens, at any depth, and added to what the snapshots found.
import { sys } from './sys.js';
import * as path from './winpath.js';
import { runPS, runPSJson, psq } from './shell.js';
import { isProtected, isProtectedKey } from './paths.js';
import { capture, revertible } from './snapshots.js';
import { stillPresent } from './installers.js';
import * as backups from './backups.js';

let storeDir = '';
const setRoot = async (dir) => {
  storeDir = dir;
  await sys.makeDir(path.join(storeDir, 'programs'));
};
const sessionFile = () => path.join(storeDir, 'session.json');
const beforeFile = () => path.join(storeDir, 'session-before.snap');
const afterFile = () => path.join(storeDir, 'session-after.snap');

async function start(installer) {
  const stats = await capture(beforeFile(), 'Before installation', 'standard');
  if (stats.cancelled) return { cancelled: true };
  // Live tracking only follows an installer Purgeon starts itself.
  const live = !!installer && !!sys.trackStart && (await sys.trackStart().then(() => true, () => false));
  await sys.writeTextAtomic(sessionFile(), JSON.stringify({ started: new Date().toISOString(), installer, live }));
  return { entries: stats.dirs + stats.files + stats.keys + stats.values, live };
}

// Monitoring for an installer that is already running (spotted by installwatch.js): the "before"
// snapshot is taken now, while it waits on its first page. Snapshots only, no live tracking.
async function attach(installer, name) {
  const stats = await capture(beforeFile(), 'Before installation', 'standard');
  if (stats.cancelled) return { cancelled: true };
  await sys.writeTextAtomic(sessionFile(), JSON.stringify({ started: new Date().toISOString(), installer, name, live: false, attached: true }));
  return { entries: stats.dirs + stats.files + stats.keys + stats.values };
}

// Starts the installer: as a tracked child process when live tracking runs, otherwise through Explorer.
async function launch(installer, open) {
  if (sys.trackRunning && (await sys.trackRunning())) return sys.trackLaunch(installer);
  return open(installer);
}

const status = async () => {
  if (!(await sys.exists(sessionFile()))) return null;
  const { started, installer, name, attached } = JSON.parse(await sys.readText(sessionFile()));
  // A trace does not survive Purgeon closing, so a resumed session has snapshots only.
  const live = !!sys.trackRunning && (await sys.trackRunning());
  return { started, installer, name, attached: !!attached, live };
};

// Polls live tracking progress during an active monitoring session. Returns the running
// event/process count so the UI can show a progress indicator while the installer runs.
const poll = async () => {
  if (!(await sys.exists(sessionFile()))) return null;
  const session = JSON.parse(await sys.readText(sessionFile()));
  if (!session.live) return { started: session.started, live: false };
  const running = !!sys.trackRunning && (await sys.trackRunning());
  if (!running) return { started: session.started, live: false };
  // TrackStop returns the accumulated events; poll the count without stopping tracking.
  const peek = typeof sys.trackPeek === 'function' ? await sys.trackPeek().catch(() => null) : null;
  return {
    started: session.started,
    live: true,
    processes: peek?.processes ?? null,
    events: peek?.events ?? null,
  };
};

const cancel = async () => {
  if (sys.trackRunning && (await sys.trackRunning())) await sys.trackStop().catch(() => {});
  await sys.removePath(sessionFile());
  await sys.removePath(beforeFile());
  await sys.removePath(afterFile());
};

// Keep only top-most added paths: if a folder was added, its children are implied.
function collapse(paths) {
  const sorted = [...paths].sort((a, b) => a.length - b.length);
  const kept = [];
  const keptSet = new Set();
  for (const p of sorted) {
    const lower = p.toLowerCase();
    let parent = lower;
    let implied = false;
    while (parent.includes('\\')) {
      parent = parent.slice(0, parent.lastIndexOf('\\'));
      if (keptSet.has(parent)) {
        implied = true;
        break;
      }
    }
    if (!implied) {
      kept.push(p);
      keptSet.add(lower);
    }
  }
  return kept.sort((a, b) => a.localeCompare(b));
}

const SERVICE_KEY = /\\SYSTEM\\CurrentControlSet\\Services\\([^\\]+)$/i;

// Turns a before/after comparison into the items an uninstall of the monitored program removes or puts back.
function recordItems(comparison) {
  const items = [];
  for (const c of comparison.added) {
    if (c.kind === 'dir' || c.kind === 'file') {
      if (!isProtected(c.path)) items.push({ kind: c.kind, path: c.path, confidence: 'high', score: 100, reason: 'Created during installation' });
    } else if (c.kind === 'key') {
      const service = c.path.match(SERVICE_KEY);
      if (service) items.push({ kind: 'service', path: service[1], confidence: 'high', score: 100, reason: 'Service created during installation' });
      else if (!isProtectedKey(c.path)) items.push({ kind: 'key', path: c.path, confidence: 'high', score: 100, reason: 'Created during installation' });
    } else if (c.kind === 'value' && !SERVICE_KEY.test(c.path)) {
      items.push({ kind: 'value', path: c.path, name: c.name, confidence: 'high', score: 100, reason: 'Value added during installation' });
    }
  }
  // Settings the installer changed or removed are put back to what they were before.
  for (const c of [...comparison.changed, ...comparison.removed]) {
    if (c.kind === 'value' && revertible(c.valueType, c.before)) {
      items.push({ kind: 'setvalue', path: c.path, name: c.name, valueType: c.valueType, data: c.before, confidence: 'high', score: 90, reason: 'Changed during installation; put back the earlier value' });
    }
  }
  return items;
}

// The current user's SID, from the typed native operation when the host
// provides it; hosts without it (older builds, the Node test layer) fall back
// to the fixed PowerShell identity script this replaced in the app.
async function currentSid() {
  if (typeof sys.currentUserSid === 'function') {
    try { return await sys.currentUserSid(); } catch { /* fall back to the script form */ }
  }
  return runPS('[Security.Principal.WindowsIdentity]::GetCurrent().User.Value').catch(() => '');
}

// Merges snapshot items with live tracking items and computes uninstall keys.
// Used by both finish() (permanent record) and testInstallFinish() (disposable test).
async function buildItems(session, comparison, tracked) {
  let items = recordItems(comparison).map((item) => ({ ...item, source: 'snapshot', evidence: 'Unattributed snapshot difference', score: 35, confidence: 'low', reason: `${item.reason}; ownership is not established by timing` }));
  if (tracked) {
    const sid = (await currentSid()).trim();
    const live = await stillPresent(liveItems(tracked, sid, path.basename(session.installer || 'the installer')));
    items = mergeItems(items, live);
  }
  const uninstallKeys = items.filter((k) => k.kind === 'key' && /\\CurrentVersion\\Uninstall\\[^\\]+$/i.test(k.path)).map((k) => k.path);
  return { items, uninstallKeys };
}

// What can be known about the installer itself: where it came from (its path) and the
// product/company/version its own file stamps carry. Best effort — an installer that
// stamps nothing records empty fields, never a guess.
export async function installerInfo(installer) {
  const info = { path: installer || '', product: '', company: '', version: '' };
  if (!installer) return info;
  try {
    const data = await runPSJsonSafe(installer);
    const row = Array.isArray(data) ? data[0] : (data || {});
    info.product = String(row.product || '');
    info.company = String(row.company || '');
    info.version = String(row.version || '');
  } catch { /* keep the path only */ }
  return info;
}

async function runPSJsonSafe(file) {
  return runPSJson(`
$v = [System.Diagnostics.FileVersionInfo]::GetVersionInfo(${psq(file)})
[pscustomobject]@{ product = [string]$v.ProductName; company = [string]$v.CompanyName; version = [string]$v.FileVersion } | ConvertTo-Json -Compress
`);
}

async function finish(name) {
  const session = JSON.parse(await sys.readText(sessionFile()));
  const stats = await capture(afterFile(), 'After installation', 'standard');
  if (stats.cancelled) return { cancelled: true };
  const tracked = sys.trackRunning && (await sys.trackRunning()) ? await sys.trackStop().catch(() => null) : null;
  const comparison = await sys.compareSnapshots(beforeFile(), afterFile(), 100000);
  const { items, uninstallKeys } = await buildItems(session, comparison, tracked);

  const record = {
    id: `${Date.now()}`,
    name: name || path.basename(session.installer || 'Monitored program'),
    installer: session.installer,
    installerInfo: await installerInfo(session.installer),
    notes: '',
    started: session.started,
    finished: new Date().toISOString(),
    uninstallKeys,
    items,
    changedFiles: comparison.changed.filter((c) => c.kind === 'file').length,
    ...(tracked && { tracked: { processes: [...new Set(tracked.processes.map((p) => path.basename(p.image)))], events: tracked.events } }),
  };
  await sys.writeTextAtomic(path.join(storeDir, 'programs', `${record.id}.json`), JSON.stringify(record, null, 2));
  await cancel();
  return record;
}

// ---- disposable isolated test environment --------------------------------------

// Starts a disposable test install: takes a "before" snapshot and optionally
// starts live tracking. The installer is not started here; call launch() next.
// Nothing is stored permanently — the session is marked as a test install so
// finish() knows not to persist it.
async function testInstallStart(installer, name) {
  const stats = await capture(beforeFile(), 'Before installation (test)', 'standard');
  if (stats.cancelled) return { cancelled: true };
  const live = !!installer && !!sys.trackStart && (await sys.trackStart().then(() => true, () => false));
  await sys.writeTextAtomic(sessionFile(), JSON.stringify({ started: new Date().toISOString(), installer, name, live, testInstall: true }));
  return { entries: stats.dirs + stats.files + stats.keys + stats.values, live };
}

// Finishes a disposable test install: takes an "after" snapshot, compares it
// with the "before" snapshot, and returns the captured items WITHOUT storing
// anything permanently. The session is cleaned up. A temp copy of the items is
// kept so revertTestInstall can remove them without the user re-supplying them.
const TEST_RESULT_FILE = () => path.join(sys.info.dataDir, 'test-install-last.json');

async function testInstallFinish(name) {
  const session = JSON.parse(await sys.readText(sessionFile()));
  const stats = await capture(afterFile(), 'After installation (test)', 'standard');
  if (stats.cancelled) return { cancelled: true };
  const tracked = sys.trackRunning && (await sys.trackRunning()) ? await sys.trackStop().catch(() => null) : null;
  const comparison = await sys.compareSnapshots(beforeFile(), afterFile(), 100000);
  const { items, uninstallKeys } = await buildItems(session, comparison, tracked);
  const result = {
    name: name || path.basename(session.installer || 'Test install'),
    installer: session.installer,
    installerInfo: await installerInfo(session.installer),
    started: session.started,
    finished: new Date().toISOString(),
    uninstallKeys,
    items,
    changedFiles: comparison.changed.filter((c) => c.kind === 'file').length,
    ...(tracked && { tracked: { processes: [...new Set(tracked.processes.map((p) => path.basename(p.image)))], events: tracked.events } }),
  };
  // Keep a temp copy so revertTestInstall can remove the captured changes.
  await sys.writeTextAtomic(TEST_RESULT_FILE(), JSON.stringify(result, null, 2));
  await cancel(); // recovery result is durable before session evidence is removed
  return result;
}

// Reverts every change captured during a disposable test install: removes all
// recorded files, directories, registry keys and values, and restores any
// changed values to their earlier state. Uses the backup system so the revert
// itself can be undone. Returns the removal results.
async function revertTestInstall(items) {
  if (!items || !items.length) {
    // No items passed: try the last test install result.
    try {
      const saved = JSON.parse(await sys.readText(TEST_RESULT_FILE()));
      items = saved.items;
    } catch {
      return { results: [], backupId: null, note: 'No test install items to revert.' };
    }
  }
  if (!items.length) return { results: [], backupId: null };
  const tempRoot = path.join(sys.info.dataDir, 'test-revert-' + Date.now());
  await backups.setRoot(tempRoot);
  try {
    const result = await backups.removeItems({
      title: 'Revert test install',
      items,
      owners: [],
    });
    await backups.prune({ maxDays: 0 }, Date.now()); // clean up the temp backup immediately
    return result;
  } finally {
    await sys.removePath(tempRoot).catch(() => {});
    await sys.removePath(TEST_RESULT_FILE()).catch(() => {});
  }
}

async function list() {
  const dir = path.join(storeDir, 'programs');
  const files = (await sys.readDir(dir).catch(() => [])).filter((f) => f.file && f.name.endsWith('.json'));
  const records = await Promise.all(files.map(async (f) => JSON.parse(await sys.readText(path.join(dir, f.name)))));
  return records.sort((a, b) => a.name.localeCompare(b.name));
}

const remove = (id) => {
  if (!/^\d+$/.test(String(id))) throw new Error('Invalid monitor id');
  return sys.removePath(path.join(storeDir, 'programs', `${id}.json`));
};

// User notes on a recording: free text the user keeps with the record (where the
// installer came from, options chosen, anything the recording itself cannot know).
// Selected installer components cannot be read back from a finished install, so the
// notes field is where they are recorded — by the person who chose them.
const MAX_NOTES = 4000;
export function cleanNotes(notes) {
  return String(notes ?? '').slice(0, MAX_NOTES);
}

async function setNotes(id, notes) {
  // Same validation remove() applies: the id becomes a file name, so anything
  // but digits could reach outside the programs directory on the read below.
  if (!/^\d+$/.test(String(id))) throw new Error('Invalid monitor id');
  const file = path.join(storeDir, 'programs', `${id}.json`);
  const record = JSON.parse(await sys.readText(file));
  record.notes = cleanNotes(notes);
  await sys.writeTextAtomic(file, JSON.stringify(record, null, 2));
  return record;
}

// ---- live tracking results ------------------------------------------------------------

// Registry paths as the kernel reports them, as normal key names.
export function registryName(raw, sid) {
  let k = String(raw || '').replace(/^\\REGISTRY\\MACHINE(?=\\|$)/i, 'HKEY_LOCAL_MACHINE');
  if (sid) {
    const esc = sid.replace(/-/g, '\\-');
    k = k.replace(new RegExp(`^\\\\REGISTRY\\\\USER\\\\${esc}_Classes(?=\\\\|$)`, 'i'), 'HKEY_CURRENT_USER\\Software\\Classes');
    k = k.replace(new RegExp(`^\\\\REGISTRY\\\\USER\\\\${esc}(?=\\\\|$)`, 'i'), 'HKEY_CURRENT_USER');
  }
  k = k.replace(/^\\REGISTRY\\USER(?=\\)/i, 'HKEY_USERS');
  return k.replace(/^HKEY_LOCAL_MACHINE\\SYSTEM\\ControlSet\d{3}(?=\\)/i, 'HKEY_LOCAL_MACHINE\\SYSTEM\\CurrentControlSet');
}

// Places that change all the time or belong to Windows' own bookkeeping, never to a program.
const LIVE_NOISE = /\\(temp|tmp)\\|\\\$recycle\.bin\\|\\system volume information\\|\\appdata\\local\\microsoft\\|\\programdata\\microsoft\\windows\\(wer|caches)\\|\\package cache\\|\\appdata\\local\\packages\\|\\inetcache\\|\\recent\\/i;
const KEY_NOISE = /\\(microsoft\\windows\\currentversion\\explorer|microsoft\\windows\\shell\\bag|microsoft\\windows nt\\currentversion\\appcompatflags|classes\\local settings|microsoft\\windows\\currentversion\\(installer|group policy)|microsoft\\(rasapi32|tracing|cryptography)|control\\deviceclasses|services\\bam\\)/i;

// Turns live tracking results into removal items, before checking which still exist.
export function liveItems(t, sid, installer) {
  const reason = `Seen being created by ${installer} during installation`;
  const own = (sys.info?.dataDir || '').toLowerCase();
  const fileOk = (p) => !isProtected(p) && !LIVE_NOISE.test(p + '\\') && !(own && p.toLowerCase().startsWith(own));
  const dirs = collapse(t.created_dirs.filter(fileOk));
  const files = t.created_files.filter((f) => fileOk(f) && !dirs.some((d) => f.toLowerCase().startsWith(d.toLowerCase() + '\\')));
  const keyNames = t.created_keys.map((k) => registryName(k, sid)).filter((k) => !KEY_NOISE.test(k) && !/^HKEY_USERS\\/i.test(k));
  const items = [
    ...dirs.map((p) => ({ kind: 'dir', path: p, confidence: 'high', score: 100, reason })),
    ...files.map((p) => ({ kind: 'file', path: p, confidence: 'high', score: 100, reason })),
  ];
  for (const k of collapse(keyNames)) {
    const service = k.match(SERVICE_KEY);
    if (service) items.push({ kind: 'service', path: service[1], confidence: 'high', score: 100, reason: `Service created by ${installer}` });
    else if (!isProtectedKey(k)) items.push({ kind: 'key', path: k, confidence: 'high', score: 100, reason });
  }
  const created = collapse(keyNames).map((k) => k.toLowerCase());
  for (const v of t.set_values) {
    const k = registryName(v.key, sid);
    // New values in existing keys; values inside new keys go with their key. Changed values are
    // put back from the snapshot comparison where it reached them.
    if (!v.new || KEY_NOISE.test(k) || /^HKEY_USERS\\/i.test(k) || created.some((c) => k.toLowerCase() === c || k.toLowerCase().startsWith(c + '\\'))) continue;
    items.push({ kind: 'value', path: k, name: v.name, confidence: 'high', score: 100, reason: `Value added by ${installer}` });
  }
  return items;
}

// Snapshot findings plus live findings, without repeating anything a folder or key already covers.
export function mergeItems(snapshot, live) {
  const direct = new Set(live.map((i) => `${i.kind}|${i.path}|${i.name || ''}`.toLowerCase()));
  const out = snapshot.filter((i) => !direct.has(`${i.kind}|${i.path}|${i.name || ''}`.toLowerCase()));
  const id = (i) => `${i.kind}|${i.path}|${i.name || ''}`.toLowerCase();
  const seen = new Set(out.map(id));
  const covers = (i) =>
      out.some((o) => o.source !== 'snapshot' && ((o.kind === 'dir' && (i.kind === 'dir' || i.kind === 'file')) || (o.kind === 'key' && (i.kind === 'key' || i.kind === 'value'))) ? i.path.toLowerCase().startsWith(o.path.toLowerCase() + '\\') : false);
  for (const i of live) {
    if (seen.has(id(i)) || covers(i)) continue;
    seen.add(id(i));
    out.push(i);
  }
  return out;
}

export { setRoot, start, attach, launch, status, cancel, finish, list, remove, setNotes, collapse, recordItems, buildItems, testInstallStart, testInstallFinish, revertTestInstall, poll };
