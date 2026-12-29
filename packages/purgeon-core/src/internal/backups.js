// Backs up and removes leftover items, and restores backups.
// Registry keys are exported to .reg files, values are recorded with their type and data,
// and files go to the Recycle Bin, so every removal can be undone.
import { firewallRemovalScript, firewallRestoreScript } from './backup-scripts.js';
import * as nativeTasks from './tasks.js';
import { sys } from './sys.js';
import * as path from './winpath.js';
import { runPS, runPSJson, psq } from './shell.js';
import { isProtected, isProtectedKey } from './paths.js';
import { regSetValueRequest } from './snapshots.js';
import * as registry from './registry.js';
import { checkJunkItem, protectedCleanupReason } from './junk.js';
import { readState, guardReason } from './safety.js';
import { readSettings, settingsFile } from './settings.js';
import { isLegacyMsiDirectory, isMsiFile } from './installers.js';
import { cleanupImpact, hasImpactPaths } from './cleanup-impact.js';
import * as startup from './startup.js';
import { classifyResult, summarizeResults } from './result-summary.js';

let backupRoot = '';
const setRoot = async (dir) => {
  backupRoot = dir;
  await sys.makeDir(backupRoot);
};

// ---- AES-GCM encryption ----------------------------------------------------------
// When settings.encryptionKey is set, backup manifests are encrypted at rest with AES-GCM.
// The key is derived from the user's password with PBKDF2-HMAC-SHA256 (random salt).
// New manifests use the current OWASP-recommended iteration count, stored in the
// encrypted blob's header; legacy manifests (the ENC1 layout, which carries no
// count) keep their original 100k count and stay readable. Backups made without
// a key stay unencrypted; backups made with a key require the same key
// to read or restore. Losing the key means losing the backup.

const recoveryRestoreToken = Symbol('internal interrupted rollback');
// Tokens remain in each operation's lexical scope; concurrent reads and other
// roots never borrow an ambient recovery capability.
// Service stop/delete, firewall removal/restoration, and Recycle Bin COM
// restoration delegate to Windows providers. Job closure proves application
// processes exited, not provider completion; inFlight/rollback guards retain
// that uncertainty. registry_recovery transfer journals are a separate workflow
// outside this backup-journal lease contract.
function recoveryCommands(token) {
  return {
    runPS: (script, { input, timeout = 60000 } = {}) => sys.runPS(script, input, timeout, token),
    // Query is observational and export writes only the requested backup
    // file; both run without the token, as the reg.exe calls did. The
    // typed mutations carry the token so the native side admits them
    // under the lease.
    queryKey: (key) => registry.queryKey(key),
    exportKey: (key, file) => registry.exportKey(key, file),
    importKey: (key, file) => registry.importKey(key, file, { token }),
    setValue: (key, name, valueType, data) => registry.setValue(key, name, valueType, data, { token }),
    deleteValue: (key, name) => registry.deleteValue(key, name, { token }),
    deleteKey: (key) => registry.deleteKey(key, { token }),
    createKey: (key) => registry.createKey(key, { token }),
    deleteService: (name) => registry.deleteService(name, { token }),
  };
}
let pendingRelease;
let releaseRetry;
async function withRecoveryLease(operation) {
  if (typeof sys.acquireRecoveryLease !== 'function' || typeof sys.releaseRecoveryLease !== 'function') throw new Error('Recovery lease capability unavailable; no operation was started');
  if (pendingRelease) {
    releaseRetry ||= Promise.resolve().then(() => sys.releaseRecoveryLease(pendingRelease))
      .then(() => { pendingRelease = undefined; })
      .finally(() => { releaseRetry = undefined; });
    await releaseRetry;
  }
  const token = await sys.acquireRecoveryLease();
  let operationFailure;
  try { return await operation(token); }
  catch (error) { operationFailure = { error }; throw error; }
  finally {
    try { await sys.releaseRecoveryLease(token); }
    catch (error) {
      pendingRelease = token;
      if (operationFailure) throw new AggregateError([operationFailure.error, error], 'Recovery operation and lease release failed');
      throw error;
    }
  }
}
const removeItems = (...args) => withRecoveryLease((token) => removeItemsLocked(token, ...args));
const restore = (id, indexes, shouldStop, options) => withRecoveryLease((token) => restoreLocked(token, id, indexes, shouldStop, undefined, options));
const prune = (...args) => withRecoveryLease((token) => pruneLocked(token, ...args));
const restoreManyFromRecycleBin = (...args) => withRecoveryLease((token) => restoreManyFromRecycleBinLocked(token, ...args));
const resolveInterrupted = async (action) => {
  if (!['dismiss', 'keep', 'rollback', 'finish'].includes(action)) throw new Error('Invalid recovery action');
  return action === 'dismiss' ? Promise.resolve({ action, results: [], retained: true }) : withRecoveryLease((token) => resolveInterruptedLocked(token, action));
};
const ENC_PREFIX = 'PURGEON-ENC1:';  // legacy encrypted manifest: salt | iv | ciphertext
const ENC2_PREFIX = 'PURGEON-ENC2:'; // current encrypted manifest: iterations | salt | iv | ciphertext
// PBKDF2-HMAC-SHA256 counts: current OWASP guidance for new manifests, and the
// count every ENC1 manifest was written with (the legacy layout stores none).
const KDF_ITERATIONS = 600000;
const LEGACY_KDF_ITERATIONS = 100000;
// A stored count outside this range is corrupt or tampered with, never a
// reason to burn unbounded CPU deriving a key.
const MAX_KDF_ITERATIONS = 10000000;

async function encryptionKey() {
  await readSettings(); // migrate an existing plaintext key before use
  return sys.secretGet ? sys.secretGet() : '';
}

async function deriveKey(password, salt, iterations) {
  const keyMaterial = await globalThis.crypto.subtle.importKey(
    'raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveKey']
  );
  return globalThis.crypto.subtle.deriveKey(
    { name: 'PBKDF2', salt, iterations, hash: 'SHA-256' },
    keyMaterial,
    { name: 'AES-GCM', length: 256 },
    false, ['encrypt', 'decrypt']
  );
}

async function encryptText(text, password) {
  const salt = globalThis.crypto.getRandomValues(new Uint8Array(16));
  const iv = globalThis.crypto.getRandomValues(new Uint8Array(12));
  const key = await deriveKey(password, salt, KDF_ITERATIONS);
  const ct = await globalThis.crypto.subtle.encrypt(
    { name: 'AES-GCM', iv },
    key,
    new TextEncoder().encode(text)
  );
  const out = new Uint8Array(4 + salt.length + iv.length + ct.byteLength);
  new DataView(out.buffer).setUint32(0, KDF_ITERATIONS);
  out.set(salt, 4);
  out.set(iv, 4 + salt.length);
  out.set(new Uint8Array(ct), 4 + salt.length + iv.length);
  // Convert in chunks: spreading a large array into fromCharCode overflows
  // the call stack (RangeError past ~125 KB), which would abort a removal
  // midway once an encrypted manifest grew past that size.
  let bin = '';
  for (let i = 0; i < out.length; i += 0x8000) bin += String.fromCharCode(...out.subarray(i, i + 0x8000));
  return ENC2_PREFIX + btoa(bin);
}

async function decryptText(ciphertext, password) {
  const raw = atob(ciphertext.slice(ENC_PREFIX.length));
  const bytes = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
  let iterations = LEGACY_KDF_ITERATIONS;
  let header = 0;
  if (ciphertext.startsWith(ENC2_PREFIX)) {
    iterations = new DataView(bytes.buffer, bytes.byteOffset, 4).getUint32(0);
    if (!Number.isInteger(iterations) || iterations < 1 || iterations > MAX_KDF_ITERATIONS) {
      throw new Error('Encrypted backup has an invalid key-derivation count');
    }
    header = 4;
  }
  const salt = bytes.slice(header, header + 16);
  const iv = bytes.slice(header + 16, header + 28);
  const ct = bytes.slice(header + 28);
  const key = await deriveKey(password, salt, iterations);
  const pt = await globalThis.crypto.subtle.decrypt(
    { name: 'AES-GCM', iv },
    key,
    ct
  );
  return new TextDecoder().decode(pt);
}

function isEncrypted(text) {
  return text.startsWith(ENC_PREFIX) || text.startsWith(ENC2_PREFIX);
}

async function readEncryptedText(p, { readOnly = false } = {}) {
  const raw = await sys.readText(p);
  if (!isEncrypted(raw)) return raw;
  const password = readOnly ? (sys.secretKeys ? '' : await sys.secretGet?.()) : await encryptionKey();
  const keys = sys.secretKeys ? await sys.secretKeys() : [password].filter(Boolean);
  for (const key of keys) {
    try { return await decryptText(raw, key); } catch { /* Try retained prior keys. */ }
  }
  if (readOnly && sys.readOptionalText) {
    try {
      const legacy = JSON.parse(await sys.readOptionalText(settingsFile()) || '{}')?.encryptionKey;
      if (typeof legacy === 'string' && legacy && !keys.includes(legacy)) return await decryptText(raw, legacy);
    } catch { /* Verification never migrates or repairs settings. */ }
  }
  if (!keys.length) throw new Error('This backup is encrypted but no encryption key is available for this data root.');
  throw new Error('No retained encryption key can decrypt this backup. Set its original password to recover it.');
}

async function writeEncryptedText(p, text) {
  const password = await encryptionKey();
  const toWrite = password ? await encryptText(text, password) : text;
  await sys.writeTextAtomic(p, toWrite);
}

const slug = (s) => (s || 'items').replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '').slice(0, 40);

async function readValues(values) {
  if (!values.length) return [];
  const byPath = new Map();
  for (const v of values) {
    if (!byPath.has(v.path)) byPath.set(v.path, []);
    byPath.get(v.path).push(v.name);
  }
  const rows = [];
  for (const [path, names] of byPath) {
    const found = await registry.queryValues(path, names);
    if (!found) continue;
    for (const row of found) rows.push({ path, name: row.name, valueKind: row.valueKind, data: row.data });
  }
  return rows;
}

const REG_TYPE = { String: 'REG_SZ', ExpandString: 'REG_EXPAND_SZ', DWord: 'REG_DWORD', QWord: 'REG_QWORD', Binary: 'REG_BINARY', MultiString: 'REG_MULTI_SZ' };

// ---- crash safety and fingerprints ------------------------------------------------
// While a removal runs, pending.json names it and its manifest is saved after every item, so
// if Purgeon stops halfway (a crash, a power cut) the removal can be rolled back or
// finished on the next start. A finished backup is sealed with SHA-256 fingerprints of its
// manifest and files; a restore refuses a backup that was changed afterwards.
const pendingFile = () => path.join(backupRoot, 'pending.json');
const manifestFile = (id) => path.join(backupRoot, id, 'manifest.json');

// Estimates how many bytes a backup of the given items would occupy. Registry keys and values
// are exported to .reg files (small), files and folders are measured from disk. This lets the
// UI warn before a removal that would create an unusually large backup.
export async function forecastSize(items) {
  let bytes = 0;
  for (const item of items) {
    if (item.kind === 'key' || item.kind === 'value') {
      // A registry export is typically well under 64 KB per key/value.
      bytes += 64 * 1024;
    } else if (item.kind === 'file' || item.kind === 'dir') {
      if (!(await sys.exists(item.path))) continue;
      try {
        const s = await sys.stat(item.path);
        if (!s) continue;
        if (s.dir) {
          const fs = await sys.folderSize(item.path, 50000, 10000);
          bytes += fs.bytes;
        } else {
          bytes += s.size;
        }
      } catch {
        // If we can't measure it, assume a modest placeholder.
        bytes += 1024 * 1024;
      }
    } else {
      // services, tasks, firewall, junk: small metadata records.
      bytes += 4 * 1024;
    }
  }
  return bytes;
}

async function sha256Text(text) {
  const digest = await globalThis.crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

async function seal(dir, manifest) {
  const names = [...new Set(manifest.entries.map((e) => e.file).filter(Boolean))];
  const hashes = names.length ? await sys.sha256Files(names.map((n) => path.join(dir, n))) : [];
  manifest.files = Object.fromEntries(names.map((n, i) => [n, hashes[i] || '']));
  manifest.complete = true;
  delete manifest.fingerprint;
  manifest.fingerprint = await sha256Text(JSON.stringify(manifest));
  await writeEncryptedText(path.join(dir, 'manifest.json'), JSON.stringify(manifest, null, 2));
}

// Checks a backup before restoring it. Throws when the manifest was changed; returns the
// names of backup files whose contents changed (those entries are not restored).
async function verify(dir, manifest) {
  if (!manifest.fingerprint) return new Set(); // made before fingerprints existed
  const { fingerprint, ...rest } = manifest;
  if ((await sha256Text(JSON.stringify(rest))) !== fingerprint) throw new Error('This backup was changed after it was made, so it is not restored.');
  const names = Object.keys(manifest.files || {});
  const now = names.length ? await sys.sha256Files(names.map((n) => path.join(dir, n))) : [];
  return new Set(names.filter((n, i) => !manifest.files[n] || now[i] !== manifest.files[n]));
}

// ---- checks shared by removal and dry run ----------------------------------------

// Never delete Windows' own services: protected ones, or ones whose program lives in the Windows folder.
const serviceGuard = (name) =>
  runPS(`
      $s = Get-CimInstance Win32_Service -Filter ${psq(`Name='${String(name).replace(/'/g, "''")}'`)} -ErrorAction SilentlyContinue
      if (-not $s) { 'GONE'; return }
      $prot = (& sc.exe qprotection ${psq(name)} 2>$null | Out-String)
      if ($prot -notmatch 'PROTECTION LEVEL:\\s*NONE') { 'PROTECTED'; return }
      if ([string]$s.PathName -match ('^\\W*' + [regex]::Escape($env:SystemRoot) + '\\\\')) { 'WINDOWS'; return }
      'OK'`)
    .then((s) => s.trim())
    .catch(() => 'ERR');

// A file or folder whose modification time moved on since the scan is in use: leave it.
async function changedSinceScan(item) {
  if (typeof item.seen !== 'number') return false;
  const s = await sys.stat(item.path).catch(() => null);
  return !!s && s.modified > item.seen + 2000;
}

const legacyMsiDirectoryDetail = 'MSI record does not identify this folder for removal. Run a fresh leftover scan.';
const msiFileDetail = 'MSI-recorded path could not be confirmed as a file. Run a fresh leftover scan.';
const confirmedFile = async (target) => (await sys.stat(target).catch(() => null))?.dir === false;

async function guardFor(items, owners, state) {
  const guarded = items.some((i) => ['dir', 'file', 'key'].includes(i.kind));
  const live = guarded && state === undefined ? await readState({ requireEvidence: true }).catch(() => null) : state;
  return (item) => (!guarded ? null : live ? guardReason(item, live, owners) : 'Could not check whether other programs use this, not deleted');
}

const recoveryFor = (item) => {
  if (['file', 'dir', 'junk'].includes(item.kind)) return { kind: 'recycle-bin', detail: 'Recovery depends on the exact Recycle Bin copy remaining available.' };
  if (['service', 'task', 'firewall', 'value', 'key', 'createkey', 'setvalue'].includes(item.kind)) return { kind: 'backup', detail: 'A Recovery Package records the change before it is made.' };
  return { kind: 'none', detail: 'This operation has no supported undo.' };
};

// Read-only early refusal for an entirely blocked file request. If any row
// is not covered here, the ordinary mutation/recovery path remains responsible.
// Callers must return this result, not re-run a potentially changed request.
export async function preflightBlockedFileCleanup(items) {
  if (!Array.isArray(items) || !items.length) return null;
  const results = [];
  for (const item of items) {
    if (!item || !['file', 'dir', 'junk'].includes(item.kind)) return null;
    const detail = item.kind === 'junk' ? (await checkJunkItem(item)).detail : protectedCleanupReason(item.path);
    if (!detail) return null;
    const row = { ...item, ok: false, detail, recovery: recoveryFor(item) };
    row.outcome = classifyResult(row);
    results.push(row);
  }
  return { backupId: null, results, summary: summarizeResults(results), cancelled: false };
}
// What a removal would do, without changing anything: { results } like removeItems, where ok
// means "would be removed or put back".
async function planRemoval({ items, owners = [], state, includeImpact = false }) {
  const results = [];
  const log = (item, ok, detail, extra = {}) => {
    const row = { ...item, ok, detail, recovery: recoveryFor(item), ...extra };
    row.outcome = classifyResult(row, true);
    results.push(row);
  };
  const pathsRequested = includeImpact && hasImpactPaths(items);
  const ownership = pathsRequested && state === undefined ? await readState({ requireEvidence: true }).catch(() => null) : state;
  const blocked = await guardFor(items, owners, ownership);
  for (const item of items.filter((i) => i.kind === 'service')) {
    const g = await serviceGuard(item.path);
    log(item, g === 'OK', { OK: 'Would back up, stop and delete the service', GONE: 'Already gone', ERR: 'Could not check the service, would not be deleted' }[g] || 'Windows service, would be skipped');
  }
  const tasks = items.filter((i) => i.kind === 'task');
  const firewall = items.filter((i) => i.kind === 'firewall');
  const present = firewall.length
    ? await runPSJson(
        `$in = [Console]::In.ReadToEnd() | ConvertFrom-Json
         @(foreach ($i in $in) { [bool](Get-NetFirewallRule -Name $i.path -ErrorAction SilentlyContinue) }) | ConvertTo-Json -Compress`,
        { input: JSON.stringify(firewall.map((i) => ({ path: i.path }))) }
      ).catch(() => [])
    : [];
  const native = tasks.length ? await nativeTasks.list() : undefined;
  if (native) {
    for (const item of tasks) { const task = native.find((row) => row.path + row.name === item.path); log(item, /^[a-f0-9]{32}$/i.test(item.taskId || '') && !!task?.taskId && !task.isWindows && task.enabled === false && !(task.instanceGuids?.length), task?.taskId ? 'Native definition/ACL backup and fresh grant checks are required before disabled-task removal' : 'No current supported native task identity; refresh the scan'); }
  }
  firewall.forEach((item, i) => log(item, true, present[i] ? 'Would save and remove the firewall rule' : 'Already gone'));
  const values = items.filter((i) => i.kind === 'value');
  const captured = await readValues(values).catch(() => []);
  for (const item of values) log(item, true, captured.some((c) => c.path === item.path && c.name === item.name) ? 'Would record and delete the value' : 'Already gone');
  for (const item of items.filter((i) => i.kind === 'key')) {
    if (isProtectedKey(item.path)) log(item, false, 'Protected Windows key, would be skipped');
    else if (blocked(item)) {
      const reason = blocked(item);
      log(item, false, `${reason}, would be skipped`, { uncertain: /could not check/i.test(reason) });
    }
    else log(item, true, (await registry.queryKey(item.path)).ok ? 'Would export and delete the key' : 'Already gone');
  }
  for (const item of items.filter((i) => i.kind === 'createkey')) log(item, true, (await registry.queryKey(item.path)).ok ? 'Already exists' : 'Would recreate the key');
  for (const item of items.filter((i) => i.kind === 'setvalue')) { const request = regSetValueRequest(item.path, item.name, item.valueType, item.data); log(item, !!request, request ? 'Would put back the earlier value' : 'This value type cannot be written back'); }
  for (const item of items.filter((i) => i.kind === 'dir' || i.kind === 'file')) {
    const protectedReason = protectedCleanupReason(item.path);
    if (protectedReason) log(item, false, protectedReason);
    else if (isLegacyMsiDirectory(item)) log(item, false, legacyMsiDirectoryDetail);
    else if (isProtected(item.path)) log(item, false, 'Protected location, would be skipped');
    else if (!(await sys.exists(item.path))) log(item, true, 'Already gone');
    else if (isMsiFile(item) && !(await confirmedFile(item.path))) log(item, false, msiFileDetail);
    else if (blocked(item)) {
      const reason = blocked(item);
      log(item, false, `${reason}, would be skipped`, { uncertain: /could not check/i.test(reason) });
    }
    else if (await changedSinceScan(item)) log(item, false, 'Changed since the scan, would be skipped');
    else log(item, true, 'Would move to the Recycle Bin');
  }
  for (const item of items.filter((i) => i.kind === 'junk')) {
    const check = await checkJunkItem(item);
    log(item, check.ok, check.ok ? 'Would move to the Recycle Bin' : check.detail);
  }
  const summary = summarizeResults(results, true);
  if (!includeImpact) return { results, summary };
  const integrations = pathsRequested ? await startup.referenceInventory(native) : null;
  return { results, summary, impact: cleanupImpact(results, owners, ownership, integrations, pathsRequested) };
}

// `owners`: uninstall keys of the programs being removed (see safety.js). `state` replaces the
// live system state in tests.
async function removeItemsLocked(leaseToken, { title, items, owners = [], state, trashItem, shouldStop }) {
  const cmd = recoveryCommands(leaseToken);
  const runPS = cmd.runPS;
  const moveToRecycleBin = trashItem || ((target) => sys.trash(target));
  const trackRecycleIdentity = !trashItem;
  const pending = await readPending();
  if (pending?.corrupt) throw new Error(pending.detail);
  if (pending) throw recoveryError('the interrupted removal requires review or resolution before another cleanup');
  const settings = await readSettings();
  const refused = [];
  if (settings.safeMode) items = items.filter((item) => {
    const allowed = item.kind === 'junk' || !['service', 'task', 'firewall'].includes(item.kind) && Number(item.score || 0) >= 90;
    if (!allowed) refused.push({ ...item, ok: false, detail: 'Safe Mode refused this operation in the backend' });
    return allowed;
  });
  const id = `${new Date().toISOString().replace(/[:.]/g, '-')}_${slug(title)}`;
  const dir = path.join(backupRoot, id);
  await sys.makeDir(dir);
  const manifest = { id, title, created: new Date().toISOString(), complete: false, entries: [], intents: [] };
  const results = refused.map((row) => ({ ...row, recovery: recoveryFor(row), outcome: classifyResult(row) }));
  // Cancellation: `shouldStop` is polled between items. When it trips, everything
  // not yet touched is reported as left in place and the backup seals with only
  // what was actually removed, so a cancelled removal is still fully undoable.
  const seen = new Set();
  const log = (item, ok, detail, extra = {}) => {
    seen.add(item);
    const row = { ...item, ok, detail, recovery: recoveryFor(item), ...extra };
    row.outcome = classifyResult(row);
    results.push(row);
  };
  let stopped = false;
  let cancelledByUser = false;
  let checkpointFailed = false;
  const stopNow = () => {
    if (manifest.inFlight) stopped = true;
    if (!stopped && shouldStop && shouldStop()) { stopped = true; cancelledByUser = true; }
    return stopped;
  };
  const save = async () => {
    try { await writeEncryptedText(path.join(dir, 'manifest.json'), JSON.stringify(manifest, null, 2)); }
    catch (error) {
      // A rejected write may have committed. Never continue cleanup or retry a
      // different journal state after losing confirmation of its durable state.
      checkpointFailed = true; stopped = true;
      throw new Error(`Recovery checkpoint could not be saved; cleanup stopped and retained evidence needs review: ${error?.message || error}`);
    }
  };
  const intent = async (entry) => {
    if (manifest.inFlight) throw new Error('An earlier mutation is uncertain; its recovery journal must be reviewed first');
    manifest.inFlight = { ...entry, intentId: manifest.intents.length, recorded: new Date().toISOString() };
    manifest.intents.push(manifest.inFlight);
    await save();
  };
  // Each removal is in the manifest before the next one starts.
  const record = async (entry) => {
    const pending = manifest.inFlight, length = manifest.entries.length;
    manifest.entries.push({ ...entry, intentId: manifest.inFlight?.intentId });
    if (manifest.inFlight) manifest.intents[manifest.inFlight.intentId] = { ...manifest.inFlight, status: 'completed' };
    delete manifest.inFlight;
    try { await save(); }
    catch (error) {
      manifest.entries.length = length;
      if (pending) { manifest.inFlight = pending; manifest.intents[pending.intentId] = pending; }
      throw error;
    }
  };
  const unchanged = async () => {
    const pending = manifest.inFlight;
    if (manifest.inFlight) manifest.intents[manifest.inFlight.intentId] = { ...manifest.inFlight, status: 'not-present' };
    delete manifest.inFlight;
    try { await save(); }
    catch (error) {
      if (pending) { manifest.inFlight = pending; manifest.intents[pending.intentId] = pending; }
      throw error;
    }
  };
  await save();
  await sys.writeTextAtomic(pendingFile(), JSON.stringify({ id, title, owners, items, started: manifest.created }));

  // Last check before deleting: is anything still used by another installed program?
  // If the check itself cannot run, files, folders and keys are left alone.
  const blocked = await guardFor(items, owners, state);

  // Services first, so their files are no longer locked. The service's registry definition is
  // exported first; importing it back recreates the service after a reboot.
  let s = 0;
  for (const item of items.filter((i) => i.kind === 'service')) {
    if (stopNow()) break;
    const guard = await serviceGuard(item.path);
    if (guard === 'GONE') {
      log(item, true, 'Already gone');
      continue;
    }
    if (guard !== 'OK') {
      log(item, false, guard === 'ERR' ? 'Could not check the service, not deleted' : 'Windows service, skipped');
      continue;
    }
    const file = path.join(dir, `service-${++s}.reg`);
    const ex = await cmd.exportKey(`HKLM\\SYSTEM\\CurrentControlSet\\Services\\${item.path}`, file);
    if (!ex.ok) {
      log(item, /unable to find/i.test(ex.stderr), /unable to find/i.test(ex.stderr) ? 'Already gone' : `Backup failed, not deleted: ${ex.stderr}`);
      continue;
    }
    await intent({ kind: 'service', path: item.path, file: path.basename(file) });
    await runPS(`Stop-Service -Name ${psq(item.path)} -Force -ErrorAction SilentlyContinue`).catch(() => { /* Best effort: the delete and its result check follow regardless. */ });
    const r = await cmd.deleteService(item.path);
    if (r.ok) await record({ kind: 'service', path: item.path, file: path.basename(file) });
    log(item, r.ok, r.ok ? 'Service deleted' : r.out);
  }

  // Task definitions/ACLs are native protected journals, never caller XML.
  for (const item of items.filter((i) => i.kind === 'task')) {
    if (stopNow()) break;
    if (/^\\Microsoft\\/i.test(item.path)) {
      log(item, false, 'Windows task, skipped');
      continue;
    }
    let nativeIntent = null;
    try {
      const result = await nativeTasks.remove(item, { onPrepared: async (journalId) => {
        try { await intent({ kind: 'task', path: item.path, taskId: item.taskId, nativeTaskJournalId: journalId }); }
        finally { if (manifest.inFlight) nativeIntent = { ...manifest.inFlight }; }
      } });
      await record({ kind: 'task', path: item.path, nativeTaskJournalId: result.journalId }); log(item, true, 'Task removed after native definition/ACL backup');
    }
    catch (error) {
      if (nativeIntent) {
        manifest.inFlight = nativeIntent; manifest.intents[nativeIntent.intentId] = nativeIntent;
        manifest.entries = manifest.entries.filter((entry) => entry.intentId !== nativeIntent.intentId);
        stopped = true;
        if (!checkpointFailed) await save().catch(() => { /* Best effort: the failure is logged below and the native journal is retained. */ });
      }
      log(item, false, `${error.message}${nativeIntent?.nativeTaskJournalId ? ` Native task journal ${nativeIntent.nativeTaskJournalId} is retained for review.` : ''}`);
    }
  }

  // Firewall rules: settings saved to JSON, then removed.
  let f = 0;
  for (const item of items.filter((i) => i.kind === 'firewall')) {
    if (stopNow()) break;
    const file = path.join(dir, `firewall-${++f}.json`);
    await intent({ kind: 'firewall', path: item.path, name: item.name, file: path.basename(file) });
    const out = await runPS(firewallRemovalScript(item.path, file)).catch((e) => `ERR ${e.message}`);
    if (/^GONE/.test(out.trim())) { await unchanged(); log(item, true, 'Already gone'); }
    else if (/^OK/.test(out.trim())) {
      await record({ kind: 'firewall', path: item.path, name: item.name, file: path.basename(file) });
      log(item, true, 'Firewall rule removed');
    } else log(item, false, out.trim().replace(/^ERR /, ''));
  }

  const values = items.filter((i) => i.kind === 'value');
  const captured = await readValues(values);
  for (const item of values) {
    if (stopNow()) break;
    const v = captured.find((c) => c.path === item.path && c.name === item.name);
    if (!v) {
      log(item, true, 'Already gone');
      continue;
    }
    if (isProtectedKey(item.path)) { log(item, false, 'Protected Windows value, skipped'); continue; }
    await intent({ kind: 'value', ...v });
    const r = await cmd.deleteValue(item.path, item.name);
    if (r.ok) await record({ kind: 'value', ...v });
    log(item, r.ok, r.ok ? 'Value deleted' : r.stderr);
  }

  let n = 0;
  for (const item of items.filter((i) => i.kind === 'key')) {
    if (stopNow()) break;
    if (isProtectedKey(item.path)) {
      log(item, false, 'Protected Windows key, skipped');
      continue;
    }
    const why = blocked(item);
    if (why) {
      log(item, false, `${why}, skipped`);
      continue;
    }
    const file = path.join(dir, `key-${++n}.reg`);
    const ex = await cmd.exportKey(item.path, file);
    if (!ex.ok) {
      log(item, /unable to find/i.test(ex.stderr), /unable to find/i.test(ex.stderr) ? 'Already gone' : `Backup failed, not deleted: ${ex.stderr}`);
      continue;
    }
    await intent({ kind: 'key', path: item.path, file: path.basename(file) });
    const r = await cmd.deleteKey(item.path);
    if (r.ok) await record({ kind: 'key', path: item.path, file: path.basename(file) });
    // Keep the export even on an ambiguous failure for manual recovery.
    log(item, r.ok, r.ok ? 'Key deleted' : r.stderr);
  }

  // Recreated keys (from a snapshot cleanup): only created when missing, so undo removes only ours.
  for (const item of items.filter((i) => i.kind === 'createkey')) {
    if (stopNow()) break;
    if ((await cmd.queryKey(item.path)).ok) {
      log(item, true, 'Already exists');
      continue;
    }
    if (isProtectedKey(item.path)) { log(item, false, 'Protected Windows key, skipped'); continue; }
    await intent({ kind: 'newkey', path: item.path });
    const r = await cmd.createKey(item.path);
    if (r.ok) await record({ kind: 'newkey', path: item.path });
    log(item, r.ok, r.ok ? 'Key recreated' : r.stderr);
  }

  // Values written back from a snapshot. The current value (or its absence) is recorded first.
  const toSet = items.filter((i) => i.kind === 'setvalue');
  const current = await readValues(toSet);
  for (const item of toSet) {
    if (stopNow()) break;
    const request = regSetValueRequest(item.path, item.name, item.valueType, item.data);
    if (!request) {
      log(item, false, 'This value type cannot be written back');
      continue;
    }
    const was = current.find((c) => c.path === item.path && c.name === item.name);
    if (isProtectedKey(item.path)) { log(item, false, 'Protected Windows value, skipped'); continue; }
    await intent(was ? { kind: 'value', ...was } : { kind: 'newvalue', path: item.path, name: item.name });
    const r = await cmd.setValue(request.key, request.name, request.valueType, request.data);
    if (r.ok) await record(was ? { kind: 'value', ...was } : { kind: 'newvalue', path: item.path, name: item.name });
    log(item, r.ok, r.ok ? (was ? 'Earlier value put back' : 'Value recreated') : r.stderr);
  }

  for (const item of items.filter((i) => i.kind === 'dir' || i.kind === 'file')) {
    if (stopNow()) break;
    const protectedReason = protectedCleanupReason(item.path);
    if (protectedReason) { log(item, false, protectedReason); continue; }
    if (isLegacyMsiDirectory(item)) {
      log(item, false, legacyMsiDirectoryDetail);
      continue;
    }
    if (isProtected(item.path)) {
      log(item, false, 'Protected location, skipped');
      continue;
    }
    if (!(await sys.exists(item.path))) {
      log(item, true, 'Already gone');
      continue;
    }
    const msiFile = isMsiFile(item);
    if (msiFile && !(await confirmedFile(item.path))) {
      log(item, false, msiFileDetail);
      continue;
    }
    const why = blocked(item) || ((await changedSinceScan(item)) && 'Changed since the scan; scan again to include it');
    if (why) {
      log(item, false, `${why}, skipped`, { uncertain: /could not check/i.test(why) });
      continue;
    }
    let beforeRecycleIds = [];
    if (trackRecycleIdentity) {
      try { beforeRecycleIds = (await recycleBinIds(runPS, [item.path]))[item.path]; }
      catch (error) {
        log(item, false, `Could not confirm the exact Recycle Bin backup; not deleted: ${error?.message || error}`, { uncertain: true });
        continue;
      }
    }
    try {
      await intent({ kind: item.kind, path: item.path, recycled: true });
      if (msiFile && !(await confirmedFile(item.path))) {
        await unchanged();
        log(item, false, msiFileDetail);
        continue;
      }
      await moveToRecycleBin(item.path);
      let recovery = {};
      if (trackRecycleIdentity) {
        try {
          const afterRecycleIds = (await recycleBinIds(runPS, [item.path]))[item.path];
          const added = afterRecycleIds.filter((recycleId) => !beforeRecycleIds.includes(recycleId));
          recovery = added.length === 1 ? { recycleId: added[0] } : { recycleIdentityUncertain: true };
        } catch { recovery = { recycleIdentityUncertain: true }; }
      } else recovery = { recycleIdentityUncertain: true };
      await record({ kind: item.kind, path: item.path, recycled: true, ...recovery });
      log(item, true, recovery.recycleId ? 'Moved to Recycle Bin; exact recovery copy recorded' : 'Moved to Recycle Bin; exact recovery copy could not be confirmed', { ...recovery, uncertain: !recovery.recycleId });
    } catch (e) {
      log(item, false, checkpointFailed ? String(e?.message || e) : `Could not move to Recycle Bin: ${e?.message || e}`, { uncertain: checkpointFailed || !!manifest.inFlight });
    }
  }

  // Junk candidates share the same fail-closed admission as dry run.
  for (const item of items.filter(i => i.kind === 'junk')) {
    if (stopNow()) break;
    const check = await checkJunkItem(item);
    if (!check.ok) { log(item, false, check.detail); continue; }
    const entry = { kind: 'file', path: item.path, recycled: true };
    let beforeRecycleIds = [];
    if (trackRecycleIdentity) {
      try { beforeRecycleIds = (await recycleBinIds(runPS, [item.path]))[item.path]; }
      catch (error) {
        log(item, false, `Could not confirm the exact Recycle Bin backup; not deleted: ${error?.message || error}`, { uncertain: true });
        continue;
      }
    }
    await intent(entry);
    try {
      await moveToRecycleBin(item.path);
      let recovery = {};
      if (trackRecycleIdentity) {
        try {
          const afterRecycleIds = (await recycleBinIds(runPS, [item.path]))[item.path];
          const added = afterRecycleIds.filter((recycleId) => !beforeRecycleIds.includes(recycleId));
          recovery = added.length === 1 ? { recycleId: added[0] } : { recycleIdentityUncertain: true };
        } catch { recovery = { recycleIdentityUncertain: true }; }
      } else recovery = { recycleIdentityUncertain: true };
      await record({ ...entry, ...recovery });
      log(item, true, recovery.recycleId ? 'Moved to Recycle Bin; exact recovery copy recorded' : 'Moved to Recycle Bin; exact recovery copy could not be confirmed', { ...recovery, uncertain: !recovery.recycleId });
    }
    catch (e) { log(item, false, String(e?.message || e), { uncertain: checkpointFailed || !!manifest.inFlight }); }
  }

  if (stopped) for (const item of items) if (!seen.has(item)) log(item, false, checkpointFailed ? 'Left in place — cleanup stopped because recovery information could not be saved' : manifest.inFlight ? 'Left in place — an earlier removal outcome needs review' : 'Left in place — the removal was cancelled');
  if (checkpointFailed || manifest.inFlight) {
    return { backupId: id, results, summary: summarizeResults(results), cancelled: cancelledByUser, interrupted: true, recoveryRequired: true };
  }
  // Keep a backup only when something was actually removed.
  if (!manifest.entries.length) {
    await sys.removePath(dir);
    await sys.removePath(pendingFile());
    return { backupId: null, results, summary: summarizeResults(results), cancelled: cancelledByUser };
  }
  await seal(dir, manifest);
  // Prove the new package can be restored before calling it done. Best
  // effort: a failed proof never fails the removal itself.
  await verifyPackage(id).catch(() => {});
  await sys.removePath(pendingFile());
  return { backupId: id, results, summary: summarizeResults(results), cancelled: cancelledByUser };
}

// Recovery is fail-closed: unreadable evidence is never treated as an empty backup.
const recoveryError = (detail) => new Error(`Recovery needs review: ${detail}. The journal and backup are retained. Restore access or the original encryption password, then retry.`);
const isObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
const nonblank = (value) => typeof value === 'string' && value.trim().length > 0;
const removalKinds = new Set(['service', 'task', 'firewall', 'value', 'key', 'createkey', 'setvalue', 'file', 'dir', 'junk']);
const recoveryKinds = new Set(['service', 'task', 'firewall', 'value', 'key', 'newkey', 'newvalue', 'file', 'dir']);
const validItem = (item, kinds) => isObject(item) && kinds.has(item.kind) && nonblank(item.path);
const validBackupFile = (name) => nonblank(name) && !/[\\/:<>"|?*\x00-\x1f]/.test(name) && name !== '.' && name !== '..' && !/[. ]$/.test(name) && !/^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\.|$)/i.test(name);
function validateRecoveryEntry(entry) {
  if (!validItem(entry, recoveryKinds)) throw new Error('invalid recovery entry');
  if ('file' in entry && !validBackupFile(entry.file)) throw new Error('invalid stored export filename');
  if ('recycleId' in entry && (!validBackupFile(entry.recycleId) || !entry.recycleId.startsWith('$I'))) throw new Error('invalid exact Recycle Bin identity');
  if ('recycleIdentityUncertain' in entry && entry.recycleIdentityUncertain !== true) throw new Error('invalid Recycle Bin identity state');
  if (['key', 'service', 'firewall'].includes(entry.kind) && !validBackupFile(entry.file)) throw new Error('missing stored export filename');
  if (entry.kind === 'task' && !(/^[a-f0-9]{32}$/i.test(entry.nativeTaskJournalId || '') || validBackupFile(entry.file))) throw new Error('missing native task journal or retained legacy export');
  if (['value', 'newvalue'].includes(entry.kind) && typeof entry.name !== 'string') throw new Error('invalid registry value name');
  if (entry.kind === 'value' && (!Object.hasOwn(REG_TYPE, entry.valueKind) || typeof entry.data !== 'string')) throw new Error('invalid stored registry value');
  if (['file', 'dir'].includes(entry.kind) && entry.recycled !== true) throw new Error('missing recycled-file recovery evidence');
  if ('intentId' in entry && entry.intentId !== undefined && (!Number.isInteger(entry.intentId) || entry.intentId < 0)) throw new Error('invalid recovery intent identity');
}
async function readPending() {
  try {
    const text = await sys.readOptionalText(pendingFile());
    if (text === null) return null;
    const p = JSON.parse(text);
    if (!isObject(p) || !nonblank(p.title) || !nonblank(p.started) || !Number.isFinite(Date.parse(p.started)) || !Array.isArray(p.items) || !p.items.every((item) => validItem(item, removalKinds)) || (p.owners !== undefined && (!Array.isArray(p.owners) || !p.owners.every(nonblank)))) throw new Error('invalid pending record');
    backupDir(p.id); // Validate before constructing or reading a manifest path.
    return p;
  } catch (error) {
    return { corrupt: true, reviewRequired: true, detail: recoveryError(error.message).message };
  }
}
function validateRecoveryManifest(m, id) {
    if (!isObject(m) || m.id !== id || typeof m.title !== 'string' || !nonblank(m.created) || !Number.isFinite(Date.parse(m.created)) || !Array.isArray(m.entries) || ('complete' in m && typeof m.complete !== 'boolean')) throw new Error('invalid manifest identity or schema');
    m.entries.forEach(validateRecoveryEntry);
    if ('intents' in m && !Array.isArray(m.intents)) throw new Error('invalid intent journal');
    for (const [index, intent] of (m.intents || []).entries()) {
      validateRecoveryEntry(intent);
      if (intent.intentId !== index || !nonblank(intent.recorded) || !Number.isFinite(Date.parse(intent.recorded)) || ('status' in intent && !['completed', 'not-present'].includes(intent.status))) throw new Error('invalid intent journal entry');
    }
    if ('inFlight' in m) {
      validateRecoveryEntry(m.inFlight);
      if (!Number.isInteger(m.inFlight.intentId) || !m.intents?.[m.inFlight.intentId] || JSON.stringify(m.intents[m.inFlight.intentId]) !== JSON.stringify(m.inFlight)) throw new Error('invalid uncertain operation evidence');
    }
    if (m.intents) {
      const identities = new Set();
      for (const entry of m.entries) {
        const intent = m.intents[entry.intentId];
        if (!intent || intent.status !== 'completed' || identities.has(entry.intentId) || intent.kind !== entry.kind || intent.path !== entry.path || intent.file !== entry.file || intent.name !== entry.name) throw new Error('inconsistent completed operation evidence');
        identities.add(entry.intentId);
      }
      for (const intent of m.intents) {
        if (intent.status === 'completed' && !identities.has(intent.intentId)) throw new Error('completed intent has no recovery entry');
        if (!intent.status && m.inFlight?.intentId !== intent.intentId) throw new Error('unresolved operation evidence without its in-flight marker');
      }
    }
    if ('recovery' in m && (!isObject(m.recovery) || m.recovery.action !== 'rollback' || !['in-progress', 'completed'].includes(m.recovery.status) || !nonblank(m.recovery.started) || (m.recovery.status === 'completed' && (!nonblank(m.recovery.completed) || !m.fingerprint || m.complete !== true || m.inFlight || !m.entries.length)))) throw new Error('invalid rollback progress evidence');
    if (!m.entries.length && !m.inFlight && (m.intents || []).some((intent) => intent.status !== 'not-present')) throw new Error('empty manifest has unresolved operation evidence');
}

async function readRecoveryManifest(p, allowChangedFiles = false) {
  try {
    const dir = backupDir(p.id);
    const m = JSON.parse(await readEncryptedText(path.join(dir, 'manifest.json')));
    validateRecoveryManifest(m, p.id);
    if (m.fingerprint && (await verify(dir, m)).size && !allowChangedFiles) throw new Error('stored backup files changed after sealing');
    return { dir, manifest: m };
  } catch (error) {
    throw recoveryError(error.message);
  }
}

// An interrupted removal, including evidence that requires manual review.
async function interrupted() {
  const p = await readPending();
  if (!p) return null;
  if (p.corrupt) return { id: null, title: '', started: null, done: 0, total: 0, ...p };
  try {
    const { manifest: m } = await readRecoveryManifest(p);
    return { id: p.id, title: p.title, started: p.started, done: m.entries.length, total: p.items.length, uncertain: m.inFlight || null, reviewRequired: !!m.inFlight || !!m.recovery };
  } catch (error) {
    return { id: p.id, title: p.title, started: p.started, done: 0, total: p.items.length, reviewRequired: true, detail: error.message };
  }
}

async function resolveInterruptedLocked(leaseToken, action) {
  if (!['dismiss', 'keep', 'rollback', 'finish'].includes(action)) throw new Error('Invalid recovery action');
  // Closing the review never reads, clears, or modifies its evidence.
  if (action === 'dismiss') return { action, results: [], retained: true };
  const p = await readPending();
  if (!p) return { action, results: [] };
  if (p.corrupt) throw new Error(p.detail);
  const { dir, manifest: m } = await readRecoveryManifest(p);
  if (m.recovery?.status === 'completed') {
    if (action === 'finish') throw recoveryError('automatic finish cannot prove the remaining item identities; the completed rollback must not be replayed');
    await sys.removePath(pendingFile());
    return { action, results: [], alreadyCompleted: true };
  }
  if (m.recovery) throw recoveryError('an earlier rollback may have partially restored data; automatic retry is refused');
  // An explicit rollback may reconcile a completed native task whose outer
  // completion save was interrupted. Unknown/native-uncertain records stay held.
  if (action === 'rollback' && m.inFlight?.kind === 'task' && /^[a-f0-9]{32}$/i.test(m.inFlight.nativeTaskJournalId || '')) {
    const native = await nativeTasks.recoveryStatus(m.inFlight.nativeTaskJournalId);
    if (native?.completed && native.deleted === true && native.recoverable && native.path === m.inFlight.path) {
      const original = m.inFlight;
      m.entries.push({ kind: 'task', path: original.path, nativeTaskJournalId: original.nativeTaskJournalId, intentId: original.intentId });
      m.intents[original.intentId] = { ...original, status: 'completed' }; delete m.inFlight;
      await writeEncryptedText(path.join(dir, 'manifest.json'), JSON.stringify(m, null, 2));
    }
  }
  if (m.inFlight) throw recoveryError(`uncertain ${m.inFlight.kind} operation at ${m.inFlight.path}; automatic replay is refused`);
  // Replaying the original item list could delete an item restored or changed
  // since the crash. A fresh preview is required instead of guessing identity.
  if (action === 'finish') throw recoveryError('automatic finish cannot prove the remaining item identities; keep or roll back this backup, then scan and preview again');
  if (m.entries.length) {
    if (action === 'rollback') m.recovery = { action: 'rollback', status: 'in-progress', started: new Date().toISOString() };
    await seal(dir, m);
    if (action === 'rollback') {
      const results = await restoreLocked(leaseToken, p.id, undefined, undefined, recoveryRestoreToken);
      if (results.length !== m.entries.length || results.some((result) => !result.ok)) return { action, results, retained: true, reviewRequired: true };
      m.recovery = { ...m.recovery, status: 'completed', completed: new Date().toISOString() };
      await seal(dir, m);
      await sys.removePath(pendingFile());
      return { action, results };
    }
  } else {
    await sys.removePath(dir);
  }
  await sys.removePath(pendingFile());
  return { action, results: [] };
}

// Read-only counterpart to pruning. It uses the same age/size selection policy as the remover.
async function prunePlanLocked({ maxDays = 0, maxMB = 0 } = {}, now = Date.now()) {
  if (!maxDays && !maxMB) return { results: [], summary: summarizeResults([], true) };
  const all = await list();
  const newest = new Set();
  const seenTitles = new Set();
  for (const backup of all) if (!seenTitles.has(backup.title)) (seenTitles.add(backup.title), newest.add(backup.id));
  const pending = await readPending();
  if (pending?.corrupt) throw new Error(pending.detail);
  const candidates = all.filter((backup) => !newest.has(backup.id) && backup.id !== pending?.id && backup.complete !== false
    && !backup.inFlight && (!backup.recovery || backup.recovery.status === 'completed')).reverse();
  const reasons = new Map();
  const totalBytes = new Map();
  for (const backup of candidates) {
    if (maxDays && now - new Date(backup.created).getTime() > maxDays * 86400000) {
      reasons.set(backup.id, `Older than the {p0}-day backup limit`.replace('{p0}', String(maxDays)));
    }
  }
  if (maxMB) {
    await Promise.all(all.filter((backup) => !reasons.has(backup.id)).map(async (backup) => {
      const bytes = (await sys.folderSize(path.join(backupRoot, backup.id), 100000, 5000)).bytes;
      totalBytes.set(backup.id, bytes);
    }));
    let total = [...totalBytes.values()].reduce((sum, bytes) => sum + bytes, 0);
    for (const backup of candidates) {
      if (total <= maxMB * 1048576) break;
      if (reasons.has(backup.id)) continue;
      reasons.set(backup.id, `Needed to meet the {p0} MB backup limit`.replace('{p0}', String(maxMB)));
      total -= totalBytes.get(backup.id) || 0;
    }
  }
  const results = candidates.filter((backup) => reasons.has(backup.id)).map((backup) => ({
    kind: 'backup',
    path: backup.id,
    name: backup.title,
    backupId: backup.id,
    created: backup.created,
    bytes: totalBytes.get(backup.id) ?? null,
    reason: reasons.get(backup.id),
    ok: true,
    detail: `Would permanently prune “${backup.title}” (${backup.id}).`,
    recovery: { kind: 'none', detail: 'No backup-of-this-backup exists; pruning is permanent.' },
    outcome: 'wouldRemove',
  }));
  return { results, summary: summarizeResults(results, true) };
}

export async function planPrune(limits, now = Date.now()) {
  return prunePlanLocked(limits, now);
}

// Deletes old backups beyond the limits (days, megabytes; 0 = no limit), oldest first.
async function pruneLocked(_leaseToken, limits = {}, now = Date.now(), hooks = {}) {
  // Called once, just before the first backup is actually removed (so a caller can
  // take a safety snapshot only when something is really about to be deleted).
  let hookDone = false;
  const beforeRemove = async () => {
    if (!hookDone) {
      hookDone = true;
      await hooks.beforeFirstRemove?.();
    }
  };
  const removed = [];
  const plan = await prunePlanLocked(limits, now);
  for (const row of plan.results) {
    await beforeRemove();
    await destroyLocked(row.backupId);
    removed.push(row.backupId);
  }
  return removed;
}

async function list() {
  const dirs = (await sys.readDir(backupRoot).catch(() => [])).filter((d) => d.dir && !d.link && safeReadinessName(d.name));
  const manifests = await Promise.all(
    dirs.map(async (d) => {
      const dir = path.join(backupRoot, d.name);
      const children = await sys.readDir(dir).catch(() => []);
      if (!regularBackupFile(children, 'manifest.json')) return null;
      const m = await readEncryptedText(path.join(dir, 'manifest.json'), { readOnly: true })
        .then(JSON.parse)
        .catch(() => null);
      try { validateRecoveryManifest(m, d.name); } catch { return null; }
      // Verification lives in a sidecar file, not the manifest, so recording
      // it never breaks the manifest's own fingerprint.
      const v = regularBackupFile(children, 'verified.json')
        ? await sys.readText(path.join(dir, 'verified.json')).then(JSON.parse).catch(() => null) : null;
      const bound = validReadinessRecord(v, m) && v.manifestDigest === await sha256Text(JSON.stringify(m));
      delete m.verified;
      delete m.verifiedAt;
      delete m.verifyProblems;
      delete m.readiness;
      if (bound) {
        m.verified = v.readiness.status === 'unknown' ? null : v.readiness.status === 'checked';
        m.verifiedAt = v.at || null;
        m.verifyProblems = Array.isArray(v.problems) ? v.problems : [];
        m.readiness = v.readiness;
      }
      return m;
    })
  );
  return manifests.filter(Boolean).sort((a, b) => b.created.localeCompare(a.created));
}

// Which of these original paths are still in the Recycle Bin (read-only
// check, the same $I-record parsing the restore itself uses). Paths with an
// 8.3 short name in them are skipped by the caller — the Bin records long
// paths, so a short-named path could read as missing when it is not.
async function binPresence(originals) {
  const out = await runPS(
    `$wanted = [Console]::In.ReadToEnd() | ConvertFrom-Json
    $wanted = @($wanted)
    $sid = [Security.Principal.WindowsIdentity]::GetCurrent().User.Value
    $found = @()
    foreach ($root in @($wanted | ForEach-Object { [IO.Path]::GetPathRoot([string]$_) } | Sort-Object -Unique)) {
      $bin = Join-Path $root ('$Recycle.Bin\\' + $sid)
      foreach ($i in Get-ChildItem -LiteralPath $bin -Filter '$I*' -Force -ErrorAction SilentlyContinue) {
        try { $b = [IO.File]::ReadAllBytes($i.FullName) } catch { continue }
        if ($b.Length -lt 28) { continue }
        if ([BitConverter]::ToInt64($b, 0) -eq 2) { $len = [BitConverter]::ToInt32($b, 24); $p = [Text.Encoding]::Unicode.GetString($b, 28, [Math]::Max(0, $len - 1) * 2) }
        else { $p = [Text.Encoding]::Unicode.GetString($b, 24, [Math]::Min(520, $b.Length - 24)).TrimEnd([char]0) }
        if ($wanted -contains $p) { $found += $p }
      }
    }
    @($found) | ConvertTo-Json -Compress`,
    { input: JSON.stringify(originals) }
  );
  const arr = JSON.parse(out.trim() || '[]');
  const paths = Array.isArray(arr) ? arr : [arr];
  if (!paths.every((target) => typeof target === 'string')) throw new Error('Invalid Recycle Bin observation');
  return new Set(paths.map((target) => target.toLowerCase()));
}

const RECYCLE_BIN_INDEX = `
$ErrorActionPreference = 'Stop'
$wanted = @([Console]::In.ReadToEnd() | ConvertFrom-Json)
$records = @()
$sid = [Security.Principal.WindowsIdentity]::GetCurrent().User.Value
Add-Type -Namespace Purgeon -Name LongPath -MemberDefinition '[DllImport("kernel32.dll", CharSet = CharSet.Unicode)] public static extern uint GetLongPathName(string s, System.Text.StringBuilder b, uint n);'
function Get-LongPath([string]$p) {
  if ($p -notmatch '~') { return $p }
  $tail = ''; $head = $p
  while ($head -and -not (Test-Path -LiteralPath $head -ErrorAction Stop)) { $tail = '\\' + (Split-Path -Leaf $head) + $tail; $head = Split-Path -Parent $head }
  $sb = New-Object Text.StringBuilder 1024
  if ($head -and [Purgeon.LongPath]::GetLongPathName($head, $sb, 1024) -gt 0) { return $sb.ToString() + $tail }
  return $p
}
function Normalize-Path([string]$p) { return (Get-LongPath $p).TrimEnd('\\').ToLowerInvariant() }
foreach ($root in @($wanted | ForEach-Object { [IO.Path]::GetPathRoot([string]$_) } | Sort-Object -Unique)) {
  $bin = Join-Path $root ('$Recycle.Bin\\' + $sid)
  if (-not (Test-Path -LiteralPath $bin -PathType Container -ErrorAction Stop)) { continue }
  foreach ($i in Get-ChildItem -LiteralPath $bin -Filter '$I*' -Force -ErrorAction Stop) {
    $b = [IO.File]::ReadAllBytes($i.FullName)
    if ($b.Length -lt 28) { throw 'Recycle Bin metadata is incomplete' }
    $version = [BitConverter]::ToInt64($b, 0)
    if ($version -eq 2) {
      $length = [BitConverter]::ToInt32($b, 24)
      if ($length -lt 1 -or $length -gt 32768 -or 28 + ($length * 2) -ne $b.Length) { throw 'Recycle Bin path length is invalid' }
      $original = [Text.Encoding]::Unicode.GetString($b, 28, ($length - 1) * 2)
    } elseif ($version -eq 1 -and $b.Length -eq 544) {
      $original = [Text.Encoding]::Unicode.GetString($b, 24, 520).TrimEnd([char]0)
    } else { throw 'Recycle Bin metadata format is unsupported' }
    foreach ($target in $wanted) {
      if ((Normalize-Path ([string]$target)) -eq (Normalize-Path $original)) {
        $payload = Join-Path $bin ('$R' + $i.Name.Substring(2))
        if (Test-Path -LiteralPath $payload -ErrorAction Stop) {
          $records += [pscustomobject]@{ path = [string]$target; id = [string]$i.Name }
        }
      }
    }
  }
}
[pscustomobject]@{ complete = $true; records = @($records) } | ConvertTo-Json -Compress -Depth 4
`;

async function recycleBinIds(run, originals) {
  if (!originals.length) return Object.fromEntries(originals.map((target) => [target, []]));
  const out = await run(RECYCLE_BIN_INDEX, { input: JSON.stringify(originals) });
  const parsed = JSON.parse(out.trim() || '{}');
  if (parsed?.complete !== true || !Array.isArray(parsed.records)
    || !parsed.records.every((row) => isObject(row) && typeof row.path === 'string' && typeof row.id === 'string' && row.id.startsWith('$I') && validBackupFile(row.id))) {
    throw new Error('Recycle Bin identity inventory is incomplete');
  }
  const result = Object.fromEntries(originals.map((target) => [target, []]));
  for (const row of parsed.records) if (Object.hasOwn(result, row.path)) result[row.path].push(row.id);
  return result;
}

const safeReadinessName = (name) => validBackupFile(name) && /^[a-z0-9][a-z0-9._-]*$/i.test(name);
const regularBackupFile = (children, name) => children.some((file) => file.name === name && file.file && !file.link);
const digestValue = (value) => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);
const readinessStates = new Set(['checked', 'blocked', 'unknown']);
function readinessStatus(entries, problems) {
  if (problems.length || entries.some((row) => row.status === 'blocked')) return 'blocked';
  return !entries.length || entries.some((row) => row.status === 'unknown') ? 'unknown' : 'checked';
}
const validReadinessRecord = (record, manifest) => (
  record?.schema === 1 && digestValue(record.manifestDigest) && Number.isFinite(Date.parse(record.at))
  && Array.isArray(record.problems) && record.problems.every((problem) => typeof problem === 'string')
  && readinessStates.has(record.readiness?.status) && Array.isArray(record.readiness.entries)
  && record.readiness.entries.length === manifest.entries.length
  && record.readiness.entries.every((row, index) => row?.index === index && readinessStates.has(row.status) && typeof row.detail === 'string')
  && record.readiness.status === readinessStatus(record.readiness.entries, record.problems)
);
const localObservedPath = (p) => typeof p === 'string' && /^[a-z]:\\[^:<>"|?*\x00-\x1f]+$/i.test(p) && path.resolve(p) === p;

function readinessHashNames(manifest) {
  const names = manifest.entries.map((entry) => entry.file).filter(Boolean);
  const files = manifest.files;
  const valid = (name) => safeReadinessName(name) && !['manifest.json', 'verified.json'].includes(name.toLowerCase());
  const uniqueNames = new Set(names.map((name) => name.toLowerCase()));
  const referenced = new Set(names);
  if (uniqueNames.size !== names.length || !names.every(valid)) throw new Error('Invalid stored export names');
  if (files === undefined && manifest.fingerprint === undefined) return names;
  if (!digestValue(manifest.fingerprint) || !isObject(files) || Object.keys(files).length !== names.length
    || !Object.keys(files).every((name) => valid(name) && referenced.has(name) && digestValue(files[name]))) throw new Error('Invalid stored export hash table');
  return names;
}

// Readiness records the checks possible now. It never imports an export or writes a trial copy.
async function verifyPackage(id, shouldStop) {
  const at = new Date().toISOString();
  const problems = [];
  let entries = [];
  let exportsChecked = 0;
  let binChecked = 0;
  let dir, manifest, manifestDigest, children;
  const result = (cancelled = false) => ({
    ok: !cancelled && problems.length === 0, at, problems: cancelled ? ['The check was cancelled before it finished'] : problems, exportsChecked, binChecked,
    readiness: { status: cancelled ? 'unknown' : readinessStatus(entries, problems), entries }, recorded: false, ...(cancelled && { cancelled: true }),
  });
  const record = async () => {
    if (shouldStop?.()) return result(true);
    const verdict = result();
    if (!manifestDigest || (children.some((file) => file.name.toLowerCase() === 'verified.json') && !regularBackupFile(children, 'verified.json'))) return verdict;
    try {
      await sys.writeTextAtomic(path.join(dir, 'verified.json'), JSON.stringify({ schema: 1, manifestDigest, ...verdict, recorded: true }, null, 2));
      return { ...verdict, recorded: true };
    } catch { /* Live evidence remains available if the historical record could not be saved. */ }
    return verdict;
  };
  if (shouldStop?.()) return result(true);
  if (!safeReadinessName(id)) throw new Error('Invalid backup id');
  let raw;
  try {
    dir = backupDir(id);
    const folder = (await sys.readDir(backupRoot)).find((entry) => entry.name === id);
    if (!folder) return result();
    if (!folder.dir || folder.link) {
      problems.push('Backup directory is not an ordinary package folder.');
      return result();
    }
    children = await sys.readDir(dir);
    if (!regularBackupFile(children, 'manifest.json')) {
      if (children.some((entry) => entry.name === 'manifest.json')) problems.push('Backup manifest is not a regular package file.');
      return result();
    }
    raw = await readEncryptedText(path.join(dir, 'manifest.json'), { readOnly: true });
  } catch {
    return shouldStop?.() ? result(true) : result();
  }
  let names;
  try {
    manifest = JSON.parse(raw);
    validateRecoveryManifest(manifest, id);
    manifestDigest = await sha256Text(JSON.stringify(manifest));
    names = readinessHashNames(manifest);
    if (manifest.complete === false || manifest.inFlight || manifest.recovery) throw new Error('Backup is unavailable for an ordinary restore');
    if (manifest.fingerprint) {
      const { fingerprint, ...content } = manifest;
      if (await sha256Text(JSON.stringify(content)) !== fingerprint) throw new Error('Backup manifest fingerprint did not match');
    }
  } catch {
    const detail = 'Backup manifest, identity or seal could not be validated.';
    problems.push(detail);
    entries = manifestDigest ? manifest.entries.map((_, index) => ({ index, status: 'blocked', detail })) : [];
    return record();
  }
  if (shouldStop?.()) return result(true);
  const regular = names.filter((name) => regularBackupFile(children, name));
  const hashes = manifest.fingerprint && regular.length ? await sys.sha256Files(regular.map((name) => path.join(dir, name))).catch(() => []) : [];
  const byName = new Map(regular.map((name, index) => [name, hashes[index]]));
  if (shouldStop?.()) return result(true);
  const recycledPaths = [...new Set(manifest.entries.filter((entry) => entry.recycled && entry.recycleId && localObservedPath(entry.path)).map((entry) => entry.path))];
  const recycleIndex = recycledPaths.length
    ? await recycleBinIds((script, options) => sys.runPS(script, options.input, options.timeout), recycledPaths).catch(() => null)
    : null;
  if (recycleIndex) binChecked = recycledPaths.length;
  const add = (index, status, detail) => {
    entries.push({ index, status, detail });
    if (status === 'blocked') problems.push(detail);
  };
  for (const [index, entry] of manifest.entries.entries()) {
    if (shouldStop?.()) return result(true);
    if (entry.kind === 'task') {
      if (!/^[a-f0-9]{32}$/i.test(entry.nativeTaskJournalId || '')) {
        add(index, 'blocked', 'Legacy task XML requires manual review.');
        continue;
      }
      const native = await nativeTasks.recoveryStatus(entry.nativeTaskJournalId).catch(() => null);
      if (native?.completed === true && native.deleted === true && native.recoverable === true && native.path === entry.path) {
        exportsChecked++;
        add(index, 'checked', 'Matching completed native deletion journal observed.');
      } else add(index, 'unknown', 'Native task recovery evidence could not be confirmed.');
    } else if (entry.file) {
      if (!byName.has(entry.file) && children.some((file) => file.name === entry.file)) add(index, 'blocked', 'Stored export is not a regular package file.');
      else if (!byName.has(entry.file)) add(index, 'unknown', 'Stored export was not observed in the package directory.');
      else if (manifest.fingerprint && !digestValue(byName.get(entry.file))) add(index, 'unknown', 'Stored export could not be read for hashing.');
      else if (manifest.fingerprint && byName.get(entry.file) !== manifest.files[entry.file]) add(index, 'blocked', 'Stored export hash did not match.');
      else {
        const s = await sys.stat(path.join(dir, entry.file)).catch(() => null);
        if (s?.size === 0) add(index, 'blocked', 'Stored export is empty.');
        else if (!s || s.dir !== false || !Number.isFinite(s.size)) add(index, 'unknown', 'Stored export metadata could not be confirmed.');
        else {
          exportsChecked++;
          add(index, manifest.fingerprint ? 'checked' : 'unknown', manifest.fingerprint
            ? 'Stored export hash matched. Import behavior was not tested.'
            : 'Stored export is present. This legacy package has no integrity seal.');
        }
      }
    } else if (entry.recycled) {
      const exactObserved = !!entry.recycleId && recycleIndex?.[entry.path]?.includes(entry.recycleId);
      add(index, exactObserved ? 'checked' : 'unknown', exactObserved
        ? 'The exact Recycle Bin record and payload were observed. File contents were not checked.'
        : !entry.recycleId
          ? 'Exact Recycle Bin identity was not recorded; another copy will not be used.'
          : 'The exact Recycle Bin record and payload could not be confirmed.');
    } else {
      add(index, manifest.fingerprint ? 'checked' : 'unknown', manifest.fingerprint
        ? 'Inline recovery data passed manifest and seal checks.'
        : 'Inline recovery data is present. This legacy package has no integrity seal.');
    }
  }
  return record();
}

// Restores only the recorded $I/$R pair, never another Recycle Bin copy at the same path.
async function restoreManyFromRecycleBinLocked(leaseToken, originals) {
  const { runPS } = recoveryCommands(leaseToken);
  if (!originals.length) return {};
  const requests = originals.map((item) => typeof item === 'string' ? { path: item } : item);
  if (requests.some((item) => !isObject(item) || !nonblank(item.path)
    || (item.recycleId !== undefined && (!validBackupFile(item.recycleId) || !item.recycleId.startsWith('$I'))))) {
    throw new Error('Invalid exact Recycle Bin restore request');
  }
  const out = await runPS(
    `$ErrorActionPreference = 'Stop'
    $wanted = @([Console]::In.ReadToEnd() | ConvertFrom-Json)
    $sid = [Security.Principal.WindowsIdentity]::GetCurrent().User.Value
    Add-Type -Namespace Purgeon -Name LongPath -MemberDefinition '[DllImport("kernel32.dll", CharSet = CharSet.Unicode)] public static extern uint GetLongPathName(string s, System.Text.StringBuilder b, uint n);'
    function Get-LongPath([string]$p) {
      if ($p -notmatch '~') { return $p }
      $tail = ''; $head = $p
      while ($head -and -not (Test-Path -LiteralPath $head)) { $tail = '\\' + (Split-Path -Leaf $head) + $tail; $head = Split-Path -Parent $head }
      $sb = New-Object Text.StringBuilder 1024
      if ($head -and [Purgeon.LongPath]::GetLongPathName($head, $sb, 1024) -gt 0) { return $sb.ToString() + $tail }
      $p
    }
    function Normalize-Path([string]$p) { return (Get-LongPath $p).TrimEnd('\\').ToLowerInvariant() }
    $result = @{}
    foreach ($w in $wanted) {
      $orig = [string]$w.path
      $moved = $false
      try {
        if (Test-Path -LiteralPath $orig -ErrorAction Stop) { $result[$orig] = 'CONFLICT'; continue }
        $id = [string]$w.recycleId
        if (-not $id -or -not $id.StartsWith('$I') -or [IO.Path]::GetFileName($id) -ne $id) { $result[$orig] = 'NOIDENTITY'; continue }
        $bin = Join-Path ([IO.Path]::GetPathRoot($orig)) ('$Recycle.Bin\\' + $sid)
        $info = Join-Path $bin $id
        if (-not (Test-Path -LiteralPath $info -PathType Leaf -ErrorAction Stop)) { $result[$orig] = 'NOTFOUND'; continue }
        $b = [IO.File]::ReadAllBytes($info)
        if ($b.Length -lt 28) { $result[$orig] = 'IDENTITYMISMATCH'; continue }
        $version = [BitConverter]::ToInt64($b, 0)
        if ($version -eq 2) {
          $length = [BitConverter]::ToInt32($b, 24)
          if ($length -lt 1 -or $length -gt 32768 -or 28 + ($length * 2) -ne $b.Length) { $result[$orig] = 'IDENTITYMISMATCH'; continue }
          $recorded = [Text.Encoding]::Unicode.GetString($b, 28, ($length - 1) * 2)
        } elseif ($version -eq 1 -and $b.Length -eq 544) {
          $recorded = [Text.Encoding]::Unicode.GetString($b, 24, 520).TrimEnd([char]0)
        } else { $result[$orig] = 'IDENTITYMISMATCH'; continue }
        if ((Normalize-Path $recorded) -ne (Normalize-Path $orig)) { $result[$orig] = 'IDENTITYMISMATCH'; continue }
        $item = Join-Path $bin ('$R' + $id.Substring(2))
        if (-not (Test-Path -LiteralPath $item -ErrorAction Stop)) { $result[$orig] = 'NOTFOUND'; continue }
        $parent = Split-Path -Parent $orig
        if (-not (Test-Path -LiteralPath $parent)) { New-Item -ItemType Directory -Path $parent -Force | Out-Null }
        if (Test-Path -LiteralPath $orig -ErrorAction Stop) { $result[$orig] = 'CONFLICT'; continue }
        Move-Item -LiteralPath $item -Destination $orig -ErrorAction Stop
        $moved = $true
        Remove-Item -LiteralPath $info -Force -ErrorAction Stop
        $result[$orig] = if (Test-Path -LiteralPath $orig -ErrorAction Stop) { 'OK' } else { 'Could not move it back' }
      } catch {
        if ($moved -and (Test-Path -LiteralPath $orig -ErrorAction SilentlyContinue) -and -not (Test-Path -LiteralPath $item -ErrorAction SilentlyContinue)) { $result[$orig] = 'OK' }
        elseif (Test-Path -LiteralPath $orig -ErrorAction SilentlyContinue) { $result[$orig] = 'CONFLICT' }
        else { $result[$orig] = $_.Exception.Message }
      }
    }
    $result | ConvertTo-Json -Compress`,
    { input: JSON.stringify(requests) }
  );
  const result = JSON.parse(out.trim() || '{}');
  if (!isObject(result) || requests.some(({ path: original }) => !Object.hasOwn(result, original) || typeof result[original] !== 'string')) throw new Error('Recycle Bin helper returned invalid or missing outcome evidence');
  return result;
}

const restoreFromRecycleBin = async (original) => (await restoreManyFromRecycleBin([original]))[original] || 'NOTFOUND';

// Restores a backup. With `onlyIndexes` (an array of entry positions), only
// those entries are restored — the Recovery Packages tool's selective restore.
async function restoreLocked(leaseToken, id, onlyIndexes, shouldStop, internalToken, { includeReadback = false } = {}) {
  const cmd = recoveryCommands(leaseToken);
  const runPS = cmd.runPS;
  const dir = backupDir(id);
  if (!(await sys.exists(path.join(dir, 'manifest.json')))) throw new Error('This backup no longer exists. It may have been removed by the backup limits in Tools › Backup Settings.');
  const { manifest } = await readRecoveryManifest({ id }, true);
  if (manifest.inFlight) throw recoveryError('an uncertain mutation must be reviewed before restoring');
  if (manifest.recovery && internalToken !== recoveryRestoreToken) throw recoveryError('an interrupted rollback requires manual review before another restore');
  const changed = await verify(dir, manifest);
  const only = Array.isArray(onlyIndexes) ? new Set(onlyIndexes) : null;
  const results = [];
  const pushResult = (entryIndex, entry, result) => {
    const row = { ...entry, ...result, entryIndex, recovery: recoveryFor(entry) };
    row.outcome = classifyResult(row);
    results.push(row);
  };
  const reportReadback = (status, detail) => {
    if (includeReadback) results.at(-1).readback = { status, detail, at: new Date().toISOString() };
  };
  for (const [entryIndex, e] of manifest.entries.entries()) {
    if (only && !only.has(entryIndex)) continue;
    if (shouldStop && shouldStop()) {
      pushResult(entryIndex, e, { ok: false, detail: 'Left in place — the restore was cancelled' });
      continue;
    }
    if (e.file && changed.has(e.file)) {
      pushResult(entryIndex, e, { ok: false, detail: 'Its backup file was changed after it was made, so it was not restored' });
      continue;
    }
    if (e.kind === 'key') {
      const r = await cmd.importKey(e.path, path.join(dir, e.file));
      pushResult(entryIndex, e, { ok: r.ok, detail: r.ok ? 'Key restored' : r.stderr });
    } else if (e.kind === 'newvalue') {
      let r = await cmd.deleteValue(e.path, e.name);
      if (!r.ok && /unable to find/i.test(r.stderr)) r = { ok: true };
      pushResult(entryIndex, e, { kind: 'value', ok: r.ok, detail: r.ok ? 'Recreated value removed again' : r.stderr });
    } else if (e.kind === 'newkey') {
      // Only keys Purgeon itself created are removed again, and never a protected one.
      let r = isProtectedKey(e.path) ? { ok: false, stderr: 'Protected Windows key, left in place' } : await cmd.deleteKey(e.path);
      if (!r.ok && /unable to find/i.test(r.stderr)) r = { ok: true };
      pushResult(entryIndex, e, { kind: 'key', ok: r.ok, detail: r.ok ? 'Recreated key removed again' : r.stderr });
    } else if (e.kind === 'value') {
      const r = await cmd.setValue(e.path, e.name, REG_TYPE[e.valueKind] || 'REG_SZ', e.data);
      pushResult(entryIndex, e, { ok: r.ok, detail: r.ok ? 'Value restored' : r.stderr });
    } else if (e.kind === 'service' && e.file) {
      const r = await cmd.importKey(`HKLM\\SYSTEM\\CurrentControlSet\\Services\\${e.path}`, path.join(dir, e.file));
      pushResult(entryIndex, e, { ok: r.ok, detail: r.ok ? 'Service restored; restart Windows to start it' : r.stderr });
    } else if (e.kind === 'task') {
      if (!/^[a-f0-9]{32}$/i.test(e.nativeTaskJournalId || '')) { pushResult(entryIndex, e, { ok: false, detail: 'Legacy task XML requires manual review; it is not elevated recovery authority.' }); continue; }
      try {
        const native = await nativeTasks.recoveryStatus(e.nativeTaskJournalId);
        if (!native?.completed || native.deleted !== true || native.path !== e.path) throw new Error('Task backup does not reference a completed native deletion journal.');
        const restored = await nativeTasks.restoreDeleted(e.nativeTaskJournalId);
        pushResult(entryIndex, e, { ok: true, detail: 'Native task original restored disabled without overwriting another task' });
        const exact = restored.settled === true && restored.changed === true && restored.task?.path === e.path && restored.task.enabled === false;
        reportReadback(exact ? 'confirmed' : 'unknown', exact ? 'Native readback confirmed the exact task path and disabled state.' : 'The exact disabled task could not be confirmed.');
      }
      catch (error) { pushResult(entryIndex, e, { ok: false, detail: error.message }); }
    } else if (e.kind === 'firewall') {
      let confirmed = false;
      const out = await runPS(firewallRestoreScript(e.path, path.join(dir, e.file))).then((text) => {
        confirmed = text.trim() === 'OK';
        return text;
      }).catch((err) => err.message);
      pushResult(entryIndex, e, { ok: /^OK/.test(out.trim()), detail: /^OK/.test(out.trim()) ? 'Firewall rule restored' : out.trim() });
      if (confirmed) reportReadback('confirmed', 'Readback matched the supported firewall rule fields.');
    } else if (e.recycled) {
      if (!e.recycleId) {
        pushResult(entryIndex, e, { ok: false, uncertain: true, detail: 'The exact Recycle Bin copy was not recorded; no item was restored.' });
        continue;
      }
      let recycled;
      try { recycled = await restoreManyFromRecycleBinLocked(leaseToken, [{ path: e.path, recycleId: e.recycleId }]); }
      catch (error) {
        pushResult(entryIndex, e, { ok: false, uncertain: true, detail: `Restore outcome uncertain; inspect the original path before retrying: ${error.message}` });
        continue;
      }
      const out = String(recycled[e.path] || 'Restore outcome uncertain; helper returned no result').trim();
      const detail = {
        OK: 'Restored from the exact Recycle Bin copy',
        CONFLICT: 'Conflict: destination already exists; the Recycle Bin item was not restored.',
        NOTFOUND: 'The exact Recycle Bin copy is no longer available.',
        NOIDENTITY: 'The exact Recycle Bin copy was not recorded.',
        IDENTITYMISMATCH: 'The recorded Recycle Bin item does not match this original path.',
      }[out] || out.replace(/^ERR /, '');
      const uncertain = out === 'IDENTITYMISMATCH' || !recycled[e.path];
      pushResult(entryIndex, e, { ok: out === 'OK', ...(uncertain && { uncertain: true }), detail });
      if (includeReadback && out === 'CONFLICT') reportReadback('unknown', 'The destination exists; its identity was not checked.');
      if (includeReadback && out === 'OK' && !shouldStop?.() && localObservedPath(e.path)) {
        const s = await Promise.resolve().then(() => sys.stat(e.path)).catch(() => null);
        const confirmed = s?.dir === (e.kind === 'dir');
        reportReadback(confirmed ? 'confirmed' : 'unknown', confirmed
          ? 'The expected item type is present at the original path. Contents were not checked.'
          : 'The expected item type could not be observed at the original path.');
      }
    } else {
      pushResult(entryIndex, e, { ok: false, detail: 'Not restorable' });
    }
  }
  if (includeReadback) for (const item of results) if (item.ok && !item.uncertain && !item.readback) {
    item.readback = { status: 'unknown', detail: 'No supported readback was available for this result.', at: new Date().toISOString() };
  }
  return results;
}

// The folder for one backup id, validated. The id must be a single folder name
// inside the backup root.
function backupDir(id) {
  if (!id || typeof id !== 'string') throw new Error('Invalid backup id');
  // Reject path separators and traversal sequences.
  if (/[\\/]/.test(id)) throw new Error('Invalid backup id: path separators not allowed');
  if (id === '.' || /^\.\.(\.|[\\/]|$)/i.test(id)) throw new Error('Invalid backup id: traversal not allowed');
  // Reject Windows reserved device names.
  if (/^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\.|$)/i.test(id)) throw new Error('Invalid backup id: reserved device name');
  const target = path.resolve(path.join(backupRoot, id));
  const root = path.resolve(backupRoot);
  // The target must be a folder INSIDE the root: an id like "." resolves to
  // the root itself, and removing that would take every backup with it.
  if (!target.startsWith(root + path.sep)) {
    throw new Error('Invalid backup id: escapes backup root');
  }
  return target;
}

// Every deletion route respects the same recovery evidence, including pruning.
async function deletableBackup(id) {
  const dir = backupDir(id);
  const pending = await readPending();
  if (pending?.corrupt) throw new Error(pending.detail);
  if (pending?.id === id) throw recoveryError('this backup belongs to the active interrupted removal');
  const { manifest } = await readRecoveryManifest({ id });
  if (manifest.complete === false || manifest.inFlight || (manifest.recovery && manifest.recovery.status !== 'completed')) throw recoveryError('this backup contains unfinished recovery evidence');
  return dir;
}

// Manual deletion goes to the Recycle Bin; only limit pruning deletes permanently.
function remove(id) {
  backupDir(id); // Preserve immediate validation for existing callers.
  return withRecoveryLease(async () => sys.trash(await deletableBackup(id)));
}
async function destroyLocked(id) {
  return sys.removePath(await deletableBackup(id));
}

// Export a removal plan (the output of planRemoval) to HTML, CSV or JSON so it can be
// reviewed before anything is removed. Returns the file path written.
export async function exportPlan({ plan, format = 'html', fileName }) {
  const ext = format === 'csv' ? '.csv' : format === 'json' ? '.json' : '.html';
  const file = fileName || `purgeon-removal-plan-${new Date().toISOString().slice(0, 10)}${ext}`;
  const summary = plan.summary || summarizeResults(plan.results || [], true);
  const fullPlan = {
    ...plan,
    summary,
    results: (plan.results || []).map((row) => ({
      ...row,
      outcome: row.outcome || classifyResult(row, true),
      recovery: row.recovery || recoveryFor(row),
    })),
  };
  let content = '';
  if (format === 'csv') {
    const lines = ['Kind,Path,Name,Selection reason,Recovery,Outcome,Detail'];
    for (const r of fullPlan.results) {
      lines.push(`"${r.kind}","${(r.path || '').replace(/"/g, '""')}","${(r.name || '').replace(/"/g, '""')}","${(r.reason || r.evidence || '').replace(/"/g, '""')}","${(r.recovery?.detail || '').replace(/"/g, '""')}","${r.outcome}","${(r.detail || '').replace(/"/g, '""')}"`);
    }
    content = lines.join('\r\n');
  } else if (format === 'json') {
    content = JSON.stringify(fullPlan, null, 2);
  } else {
    const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    const rows = fullPlan.results.map((r) => `<tr><td>${esc(r.kind)}</td><td>${esc(r.path)}</td><td>${esc(r.name)}</td><td>${esc(r.reason || r.evidence)}</td><td>${esc(r.recovery?.detail)}</td><td>${esc(r.detail)}</td><td>${esc(r.outcome)}</td></tr>`).join('\n');
    content = `<!doctype html><meta charset="utf-8"><title>Purgeon Removal Plan</title>
<style>body{font:13px Segoe UI,sans-serif;margin:24px}table{border-collapse:collapse;width:100%}th,td{text-align:left;padding:4px 8px;border-bottom:1px solid #ddd}th{background:#2a2a2a;color:#fff}tr:nth-child(even){background:#1a1a1a}</style>
<h2>Purgeon Removal Plan</h2>
<p>Generated ${new Date().toLocaleString()}. Would remove ${summary.wouldRemove}; already gone ${summary.alreadyGone}; skipped ${summary.skipped}; failed ${summary.failed}; uncertain ${summary.uncertain}.</p>
<table><tr><th>Kind</th><th>Path</th><th>Name</th><th>Selection reason</th><th>Recovery</th><th>Detail</th><th>Outcome</th></tr>
${rows}
</table>
<p class="note">Review before approving. Nothing is changed until you confirm the removal in Purgeon.</p>`;
  }
  await sys.writeText(file, content);
  return { file, format, items: fullPlan.results.length };
}

export { setRoot, removeItems, planRemoval, interrupted, resolveInterrupted, prune, list, restore, remove, restoreFromRecycleBin, restoreManyFromRecycleBin, verifyPackage };

// The manifest encryption primitives, exposed for tests the way api.js
// exposes __handlers: the KDF migration (legacy 100k reads, 600k writes)
// can only be proven at this level.
export const __encryption = { encryptText, decryptText, isEncrypted, KDF_ITERATIONS, LEGACY_KDF_ITERATIONS };
