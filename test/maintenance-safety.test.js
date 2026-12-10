import test from 'node:test';
import assert from 'node:assert/strict';
import { setSys } from '../src/backend/sys.js';
import * as backups from '../src/backend/backups.js';
import * as history from '../src/backend/history.js';
import * as maintenance from '../src/backend/maintenance.js';
import { recoveryLeaseFixture } from './recovery-lease-fixture.js';

function host({ failSnapshot = false, cancelSnapshot = false, listJunk = async () => [], backupManifests = [], allowRemovePath = false } = {}) {
  const calls = [];
  const files = new Map();
  const backupRoot = 'C:\\MaintenanceSafety\\backups';
  for (const manifest of backupManifests) {
    files.set(`${backupRoot}\\${manifest.id}\\manifest.json`, JSON.stringify(manifest));
  }
  setSys({
    ...recoveryLeaseFixture(),
    info: { dataDir: 'C:\\PurgeonData', env: { TEMP: 'C:\\MaintenanceSafety\\temp' } },
    makeDir: async () => {},
    readDir: async (path) => {
      calls.push(['readDir', path]);
      if (path === backupRoot) return backupManifests.map(({ id }) => ({ name: id, dir: true, file: false, link: false }));
      const match = backupManifests.find(({ id }) => path === `${backupRoot}\\${id}`);
      return match ? [{ name: 'manifest.json', dir: false, file: true, link: false }] : [];
    },
    readOptionalText: async (path) => files.get(path) ?? null,
    readText: async (path) => files.get(path) ?? (() => { throw new Error(`Missing fixture file ${path}`); })(),
    writeTextAtomic: async (path, text) => { calls.push(['write', path]); files.set(path, text); },
    writeText: async (path, text) => { calls.push(['write', path]); files.set(path, text); },
    exists: async () => true,
    stat: async () => ({ modified: 1, dir: false, size: 10 }),
    listJunk: async (path) => { calls.push(['junk', path]); return listJunk(path); },
    takeSnapshot: async () => { calls.push(['snapshot']); if (failSnapshot) throw new Error('snapshot unavailable'); return cancelSnapshot ? { cancelled: true } : {}; },
    trash: async () => { calls.push(['trash']); throw new Error('unexpected trash'); },
    removePath: async (path) => {
      calls.push(['remove', path]);
      if (!allowRemovePath) throw new Error('unexpected removal');
      for (const file of [...files.keys()]) if (file === path || file.startsWith(`${path}\\`)) files.delete(file);
    },
    runPS: async (script) => {
      if (script.includes('Get-AppxPackage')) return 'FixtureApp';
      if (script.includes('SharedDLLs')) return JSON.stringify({ complete: true, programs: [], shared: [] });
      throw new Error('Unexpected PowerShell request');
    },
    folderSize: async () => ({ bytes: 0, entries: 0, truncated: false }),
    dataDir: backupRoot,
  });
  return { calls, files, backupRoot };
}

async function prepare() {
  await maintenance.setRoot('C:\\MaintenanceSafety\\reports');
  await history.setRoot('C:\\MaintenanceSafety\\history');
  await backups.setRoot('C:\\MaintenanceSafety\\backups');
}

test('failed requested snapshot skips junk cleanup and backup pruning', async () => {
  const f = host({ failSnapshot: true });
  await prepare();
  const result = await maintenance.run({ snapshot: true, junk: ['usertemp'] }, { backupMaxDays: 1 });
  assert.ok(result.lines.some((line) => /Cleanup and backup pruning skipped because the requested snapshot failed/.test(line)));
  assert.equal(f.calls.some(([kind]) => kind === 'junk'), false);
  assert.equal(f.calls.some(([kind, path]) => kind === 'readDir' && path === f.backupRoot), false);
  assert.equal(f.calls.some(([kind]) => kind === 'trash' || kind === 'remove'), false);
});

test('cancelled requested snapshot also skips cleanup and pruning', async () => {
  const f = host({ cancelSnapshot: true });
  await prepare();
  const result = await maintenance.run({ snapshot: true, junk: ['usertemp'] }, { backupMaxDays: 1 });
  assert.ok(result.lines.some((line) => /Cleanup and backup pruning skipped/.test(line)));
  assert.equal(f.calls.some(([kind]) => kind === 'junk' || kind === 'trash' || kind === 'remove'), false);
});

test('maintenance preview shows selected junk and recovery without side effects', async () => {
  const temp = 'C:\\MaintenanceSafety\\temp\\old.tmp';
  const f = host({
    listJunk: async (root) => root === 'C:\\MaintenanceSafety\\temp'
      ? [{ path: temp, dir: false, bytes: 12, newest: Date.now() - 3 * 86400000 }]
      : [],
  });
  await prepare();
  const result = await maintenance.preview({ snapshot: true, junk: ['usertemp'] }, {});
  assert.equal(result.readOnly, true);
  assert.equal(result.snapshot.selected, true);
  assert.equal(result.results.length, 1);
  assert.equal(result.results[0].path, temp);
  assert.equal(result.results[0].reason, 'Temporary files');
  assert.equal(result.results[0].recovery.kind, 'recycle-bin');
  assert.equal(result.summary.wouldRecycle, 1);
  assert.equal(f.calls.some(([kind]) => ['write', 'snapshot', 'trash', 'remove'].includes(kind)), false);
});

test('maintenance preview identifies old backup pruning and says it cannot be undone', async () => {
  const f = host({
    backupManifests: [
      { id: 'older', title: 'Cleanup', created: '2020-01-01T00:00:00.000Z', complete: true, entries: [] },
      { id: 'newer', title: 'Cleanup', created: '2026-12-09T00:00:00.000Z', complete: true, entries: [] },
    ],
  });
  await prepare();
  const result = await maintenance.preview({ snapshot: false, junk: [] }, { backupMaxDays: 1 });
  assert.equal(result.summary.wouldPrune, 1);
  assert.equal(result.results[0].backupId, 'older');
  assert.match(result.results[0].reason, /day backup limit/);
  assert.equal(result.results[0].recovery.kind, 'none');
  assert.match(result.results[0].recovery.detail, /permanent/i);
  assert.equal(f.calls.some(([kind]) => ['write', 'snapshot', 'trash', 'remove'].includes(kind)), false);
});

test('maintenance records confirmed permanent pruning and reports it in the shared summary', async () => {
  const f = host({
    allowRemovePath: true,
    backupManifests: [
      { id: 'older', title: 'Cleanup', created: '2020-01-01T00:00:00.000Z', complete: true, entries: [] },
      { id: 'newer', title: 'Cleanup', created: '2026-12-09T00:00:00.000Z', complete: true, entries: [] },
    ],
  });
  await prepare();
  const result = await maintenance.run({ snapshot: false, junk: [] }, { backupMaxDays: 1 });
  assert.equal(result.summary.removed, 1);
  assert.equal(result.summary.uncertain, 0);
  assert.ok(result.lines.some((line) => /1 old backups permanently pruned/.test(line)));
  assert.ok(result.results.some((row) => row.backupId === 'older' && row.outcome === 'removed' && row.ok));
});

test('maintenance reports failed pruning as uncertain rather than removed', async () => {
  const f = host({
    backupManifests: [
      { id: 'older', title: 'Cleanup', created: '2020-01-01T00:00:00.000Z', complete: true, entries: [] },
      { id: 'newer', title: 'Cleanup', created: '2026-12-09T00:00:00.000Z', complete: true, entries: [] },
    ],
  });
  await prepare();
  const result = await maintenance.run({ snapshot: false, junk: [] }, { backupMaxDays: 1 });
  assert.equal(result.summary.removed, 0);
  assert.equal(result.summary.uncertain, 1);
  assert.ok(result.lines.some((line) => /pruning outcome could not be confirmed/.test(line)));
  assert.ok(result.results.some((row) => row.path === 'Backup limits' && row.ok === false && row.uncertain));
  assert.ok(f.files.has(`${f.backupRoot}\\older\\manifest.json`));
});
