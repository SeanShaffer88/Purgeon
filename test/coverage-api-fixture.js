import { junkScanFixture } from './junk-scan-fixture.js';
import assert from 'node:assert/strict';
import { registerRuntime, initializeRuntime } from '../packages/purgeon-core/src/public-runtime.js';
import * as log from '../src/backend/log.js';
import { recoveryLeaseFixture } from './recovery-lease-fixture.js';

// One registered host per module graph. Every test gets new virtual storage;
// nothing here opens a file, process, registry key, or network connection.
export async function createCoverageApiFixture() {
  const root = 'C:\\CoverageApiFixture';
  const files = new Map(), present = new Set(), recycled = new Set(), recycleIds = new Map(), calls = [], approvals = [];
  const control = {};
  const lease = recoveryLeaseFixture();
  let held = false;
  const host = {
    info: { dataDir: root, home: root, env: { TEMP: 'C:\\CoverageApiTemp', LOCALAPPDATA: root + '\\Local', APPDATA: root + '\\Roaming' } },
    makeDir: async () => {}, readDir: async () => [], stat: async path => control.stat?.(path) ?? null,
    ...junkScanFixture(async () => []),
    readOptionalText: async path => files.get(path) ?? null,
    readText: async path => { assert.ok(files.has(path), `Missing virtual file ${path}`); return files.get(path); },
    writeTextAtomic: async (path, text) => {
      calls.push(['write', path]);
      await control.write?.(path, text);
      files.set(path, text);
    },
    appendText: async (path, text) => files.set(path, (files.get(path) || '') + text),
    exists: async path => files.has(path) || present.has(path),
    removePath: async path => {
      calls.push(['remove', path]);
      for (const key of files.keys()) if (key === path || key.startsWith(path + '\\')) files.delete(key);
    },
    secretGet: async () => '', secretKeys: async () => [],
    sha256Files: async paths => { assert.deepEqual(paths, [], 'File-export hashing must be explicitly implemented before use'); return []; },
    acquireRecoveryLease: async () => { const token = await lease.acquireRecoveryLease(); held = true; return token; },
    releaseRecoveryLease: async token => { await lease.releaseRecoveryLease(token); held = false; },
    trash: async path => {
      calls.push(['trash', path]);
      assert.ok(present.has(path), 'Only explicitly seeded virtual paths may be removed');
      await control.trash?.(path);
      present.delete(path); recycled.add(path);
      recycleIds.set(path, [...(recycleIds.get(path) || []), `$Ifixture${recycleIds.get(path)?.length || 0}`]);
    },
    runPS: async (script, input, _timeout, token) => {
      if (script.includes('Checkpoint-Computer')) { calls.push(['restorePoint']); return JSON.stringify({ ok: true, created: 'fixture', sequenceNumber: 1 }); }
      if (script.includes('$programs = @()') && script.includes('$shared = @()')) {
        calls.push(['inventory']);
        return JSON.stringify(control.inventory || { complete: true, programs: [], shared: [] });
      }
      if (script.includes('$wanted =') && script.includes('$result | ConvertTo-Json')) {
        lease.assertRecoveryToken(token);
        const requests = JSON.parse(input);
        calls.push(['restore', ...requests.map(({ path }) => path)]);
        if (control.restore) return control.restore(requests);
        return JSON.stringify(Object.fromEntries(requests.map(({ path, recycleId }) => {
          const ids = recycleIds.get(path) || [];
          const status = present.has(path) ? 'CONFLICT' : ids.includes(recycleId) ? 'OK' : 'NOTFOUND';
          if (status === 'OK') {
            ids.splice(ids.indexOf(recycleId), 1);
            if (!ids.length) { recycled.delete(path); recycleIds.delete(path); }
            present.add(path);
          }
          return [path, status];
        })));
      }
      if (script.includes('$records = @()') && script.includes('$Recycle.Bin') && input) {
        const paths = JSON.parse(input);
        const records = paths.flatMap(path => (recycleIds.get(path) || []).map(id => ({ path, id })));
        if (control.recycleListing) return control.recycleListing(paths, records);
        return JSON.stringify({ complete: true, records });
      }
      // Verification reads the virtual bin; it never restores anything.
      if (script.includes('$Recycle.Bin') && script.includes('@($found) | ConvertTo-Json -Compress') && input) {
        calls.push(['binPresence']);
        return JSON.stringify(JSON.parse(input).filter(path => recycled.has(path)));
      }
      throw new Error('Unexpected PowerShell request in inert API fixture');
    },
    exec: async () => { calls.push(['exec']); throw new Error('Unexpected native executable request'); },
  };
  const reset = async () => {
    await log.flushNow();
    assert.equal(held, false, 'Previous operation released the recovery lease');
    files.clear(); present.clear(); recycled.clear(); recycleIds.clear(); calls.length = 0; approvals.length = 0;
    for (const key of Object.keys(control)) delete control[key];
    files.set(root + '\\settings.json', JSON.stringify({ createRestorePoints: false }));
  };
  await reset();
  registerRuntime({ host, confirm: async request => {
    approvals.push(request);
    return control.approve ? control.approve(request) : true;
  } });
  await initializeRuntime();
  await log.flushNow();
  return {
    root, files, present, recycled, recycleIds, calls, approvals, control, reset,
    pendingPath: root + '\\backups\\pending.json',
    manifestPath: id => root + '\\backups\\' + id + '\\manifest.json',
    manifest: id => JSON.parse(files.get(root + '\\backups\\' + id + '\\manifest.json')),
    held: () => held,
    flush: () => log.flushNow(),
  };
}
