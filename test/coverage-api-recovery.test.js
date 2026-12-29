import test, { before, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import * as leftovers from '../packages/purgeon-core/src/features/leftovers.js';
import * as backups from '../packages/purgeon-core/src/features/backups.js';
import * as history from '../packages/purgeon-core/src/features/history.js';
import * as maintenance from '../packages/purgeon-core/src/features/maintenance.js';
import { api } from '../src/backend/api.js';
import { createCoverageApiFixture } from './coverage-api-fixture.js';
import { reviewSavedCleanupPlan, serializeSavedCleanupPlan } from '../packages/purgeon-core/src/internal/saved-cleanup-plans.js';

let f;
before(async () => { f = await createCoverageApiFixture(); });
beforeEach(async () => { await f.reset(); });
afterEach(async () => { await f.flush(); assert.equal(f.held(), false); });
const item = name => ({ kind: 'file', path: `C:\\CoverageApiTemp\\${name}` });
const remove = items => leftovers.remove({ title: 'Coverage API removal', items, owners: [] });
const seed = (...items) => items.forEach(value => f.present.add(value.path));
const mutations = () => f.calls.filter(([kind]) => ['trash', 'restore'].includes(kind));
const deferred = () => {
  let resolve;
  const promise = new Promise(done => { resolve = done; });
  return { promise, resolve };
};
const interruptCompleted = id => {
  const manifest = f.manifest(id);
  manifest.complete = false; delete manifest.fingerprint;
  f.files.set(f.manifestPath(id), JSON.stringify(manifest));
  f.files.set(f.pendingPath, JSON.stringify({ id, title: manifest.title, started: manifest.created,
    items: manifest.entries.map(({ kind, path }) => ({ kind, path })), owners: [] }));
};

test('approved application removal persists a sealed package and history, then restores through the public facade', async () => {
  const selected = item('round-trip'); seed(selected);
  const result = await remove([selected]);
  assert.equal(result.results[0].ok, true);
  assert.deepEqual(result.restorePoint, { created: false, skipped: true });
  assert.equal(f.present.has(selected.path), false);
  assert.equal(f.recycled.has(selected.path), true);
  assert.equal(f.files.has(f.pendingPath), false);
  const manifest = f.manifest(result.backupId);
  assert.equal(manifest.complete, true);
  assert.equal(manifest.intents[0].status, 'completed');
  assert.equal(manifest.entries[0].path, selected.path);
  assert.match(manifest.fingerprint, /^[a-f0-9]{64}$/);
  const recorded = await history.list();
  assert.equal(recorded.length, 1);
  assert.deepEqual(recorded[0].undo, { channel: 'backups:restore', arg: result.backupId });
  const restored = await backups.restore(result.backupId);
  assert.equal(restored[0].ok, true);
  assert.equal(f.present.has(selected.path), true);
  assert.equal((await history.list())[0].detail, '1 of 1 entries restored');
  assert.deepEqual(f.approvals.map(request => request.channel), ['items:remove', 'history:list', 'backups:restore', 'history:list']);
});

test('undo restores the exact recorded Recycle Bin copy when a newer copy shares the path', async () => {
  const target = item('same-path');
  seed(target);
  const removed = await remove([target]);
  const originalId = f.manifest(removed.backupId).entries[0].recycleId;
  f.recycleIds.set(target.path, [originalId, '$Inewer']);
  const result = await backups.restore(removed.backupId);
  assert.equal(result[0].ok, true);
  assert.equal(f.present.has(target.path), true);
  assert.deepEqual(f.recycleIds.get(target.path), ['$Inewer']);
});

test('failed initial checkpoint admits no deletion or success history and releases both guards', async () => {
  const selected = item('backup-denied'); seed(selected);
  f.control.write = path => { if (path.endsWith('manifest.json')) throw Error('fixture write denied'); };
  await assert.rejects(remove([selected]), /Recovery checkpoint.*fixture write denied/);
  assert.deepEqual(mutations(), []);
  assert.equal(f.present.has(selected.path), true);
  assert.deepEqual(await history.list(), []);
  delete f.control.write;
  assert.equal((await remove([selected])).results[0].ok, true);
});

test('corrupt pending evidence blocks real removal before storage writes and is retained byte-for-byte', async () => {
  const selected = item('pending'); seed(selected);
  f.files.set(f.pendingPath, '{retained damaged evidence');
  const before = [...f.files];
  await assert.rejects(remove([selected]), /Recovery needs review/);
  assert.deepEqual([...f.files], before);
  assert.deepEqual(mutations(), []);
  assert.equal((await backups.interrupted()).reviewRequired, true);
  assert.deepEqual(await history.list(), []);
});

test('fresh ownership and modification checks reject stale scan selections without deleting them', async () => {
  const owned = item('owned'), changed = { ...item('changed'), seen: 10 };
  seed(owned, changed);
  f.control.inventory = { complete: true, programs: [{ key: 'HKCU\\Software\\Other', name: 'Other program', location: owned.path }], shared: [] };
  f.control.stat = path => path === changed.path ? { modified: 3011 } : null;
  const result = await remove([owned, changed]);
  assert.equal(result.backupId, null);
  assert.match(result.results[0].detail, /Used by Other program/);
  assert.match(result.results[1].detail, /Changed since the scan/);
  assert.deepEqual(mutations(), []);
  assert.equal(f.present.size, 2);
  assert.deepEqual(await history.list(), []);
});

test('cancellation remains available while real removal holds admission and seals only completed items', async () => {
  const first = item('cancel-first'), second = item('cancel-second'); seed(first, second);
  const entered = deferred(), release = deferred();
  f.control.trash = async () => { entered.resolve(); await release.promise; };
  const running = remove([first, second]);
  try {
    await entered.promise;
    await assert.rejects(backups.remove('other'), /in progress/);
    assert.equal((await api.invoke('settings:get')).createRestorePoints, false);
    assert.equal((await api.invoke('backups:interrupted')).reviewRequired, true);
    await leftovers.removeCancel();
  } finally { release.resolve(); }
  const result = await running;
  assert.equal(result.cancelled, true);
  assert.equal(result.results[0].ok, true);
  assert.match(result.results[1].detail, /cancelled/);
  assert.equal(f.present.has(second.path), true);
  assert.equal(f.manifest(result.backupId).entries.length, 1);
  assert.equal(f.manifest(result.backupId).complete, true);
  assert.equal(f.files.has(f.pendingPath), false);
  assert.equal((await history.list())[0].title, 'Removed 1 item: Coverage API removal');
});

test('uncertain completion never retries deletion or records success and blocks later removal', async () => {
  const first = item('uncertain-first'), second = item('uncertain-second'); seed(first, second);
  let writes = 0;
  f.control.write = path => { if (path.endsWith('manifest.json') && ++writes === 3) throw Error('registry locked after dispatch'); };
  const result = await remove([first, second]);
  assert.equal(result.interrupted, true);
  assert.equal(result.recoveryRequired, true);
  assert.equal(writes, 3, 'No automatic checkpoint retry');
  assert.deepEqual(mutations(), [['trash', first.path]]);
  assert.equal(f.present.has(second.path), true);
  assert.equal(f.manifest(result.backupId).inFlight.path, first.path);
  assert.deepEqual(await history.list(), []);
  const retained = [...f.files];
  await assert.rejects(remove([second]), /interrupted removal requires review/);
  await assert.rejects(backups.resolveInterrupted('finish'), /uncertain file/);
  await assert.rejects(backups.restore(result.backupId), /uncertain mutation/);
  assert.deepEqual([...f.files], retained);
  assert.deepEqual(mutations(), [['trash', first.path]]);
});

test('explicit keep resolves an interrupted package without replaying its original selection', async () => {
  const selected = item('keep'); seed(selected);
  const removed = await remove([selected]); interruptCompleted(removed.backupId);
  const snapshot = await backups.interrupted();
  assert.equal(snapshot.done, 1); assert.equal(snapshot.total, 1);
  await assert.rejects(backups.resolveInterrupted('finish'), /cannot prove.*identities/);
  assert.equal((await backups.resolveInterrupted('dismiss')).retained, true);
  assert.equal(f.files.has(f.pendingPath), true);
  const result = await backups.resolveInterrupted('keep');
  assert.deepEqual(result, { action: 'keep', results: [] });
  assert.equal(f.files.has(f.pendingPath), false);
  assert.equal(f.manifest(removed.backupId).complete, true);
  assert.deepEqual(mutations(), [['trash', selected.path]]);
  assert.equal((await history.list()).length, 1, 'Keep and dismiss do not invent mutation history');
});

test('interrupted rollback persists completion before clearing pending evidence', async () => {
  const selected = item('rollback'); seed(selected);
  const removed = await remove([selected]); interruptCompleted(removed.backupId);
  const result = await backups.resolveInterrupted('rollback');
  assert.equal(result.results[0].ok, true);
  assert.equal(f.present.has(selected.path), true);
  assert.equal(f.files.has(f.pendingPath), false);
  assert.equal(f.manifest(removed.backupId).recovery.status, 'completed');
  assert.equal((await history.list())[0].title, 'Rolled back an interrupted removal');
  assert.deepEqual((await backups.resolveInterrupted('rollback')).results, []);
  assert.deepEqual(mutations(), [['trash', selected.path], ['restore', selected.path]]);
});

test('partial selected restore reports exact outcomes and leaves unselected virtual files untouched', async () => {
  const first = item('restore-first'), missing = item('restore-missing'), untouched = item('restore-unselected');
  seed(first, missing, untouched);
  const removed = await remove([first, missing, untouched]);
  f.recycled.delete(missing.path);
  f.recycleIds.delete(missing.path);
  const result = await backups.restoreEntries({ id: removed.backupId, indexes: [0, 1] });
  assert.deepEqual(result.map(row => row.ok), [true, false]);
  assert.match(result[1].detail, /exact Recycle Bin copy is no longer available/);
  assert.equal(f.present.has(first.path), true);
  assert.equal(f.recycled.has(untouched.path), true);
  assert.equal((await history.list())[0].detail, '1 of 2 entries restored');
  assert.equal(f.manifest(removed.backupId).entries.length, 3);
});

test('partial interrupted rollback retains durable progress and refuses automatic replay or new cleanup', async () => {
  const first = item('partial-first'), missing = item('partial-missing'); seed(first, missing);
  const removed = await remove([first, missing]); interruptCompleted(removed.backupId);
  f.recycled.delete(missing.path);
  f.recycleIds.delete(missing.path);
  const result = await backups.resolveInterrupted('rollback');
  assert.equal(result.retained, true); assert.equal(result.reviewRequired, true);
  assert.deepEqual(result.results.map(row => row.ok), [true, false]);
  assert.equal(f.files.has(f.pendingPath), true);
  assert.equal(f.manifest(removed.backupId).recovery.status, 'in-progress');
  const evidence = f.files.get(f.manifestPath(removed.backupId)), calls = mutations();
  await assert.rejects(backups.resolveInterrupted('rollback'), /partially restored.*retry is refused/);
  await assert.rejects(backups.restore(removed.backupId), /interrupted rollback requires manual review/);
  await assert.rejects(remove([missing]), /interrupted removal requires review/);
  assert.deepEqual(mutations(), calls);
  assert.equal(f.files.get(f.manifestPath(removed.backupId)), evidence);
});

test('restore cancellation stops between entries while retaining the sealed recovery package', async () => {
  const first = item('restore-cancel-first'), second = item('restore-cancel-second'); seed(first, second);
  const removed = await remove([first, second]);
  f.control.restore = async requests => {
    await backups.restoreCancel();
    const target = requests[0].path;
    f.present.add(target); f.recycled.delete(target);
    return JSON.stringify({ [target]: 'OK' });
  };
  const result = await backups.restore(removed.backupId);
  assert.equal(result[0].ok, true);
  assert.equal(result[1].ok, false); assert.match(result[1].detail, /cancelled/);
  assert.equal(f.recycled.has(second.path), true);
  assert.equal(f.manifest(removed.backupId).complete, true);
  assert.equal(f.calls.filter(([kind]) => kind === 'restore').length, 1);
});

test('maintenance preview returns the shared summary without snapshots or mutations', async () => {
  const result = await maintenance.preview({ snapshot: true, junk: [] });
  assert.equal(result.readOnly, true);
  assert.equal(result.snapshot.selected, true);
  assert.deepEqual(result.summary, {
    total: 0, removed: 0, wouldRemove: 0, alreadyGone: 0, skipped: 0, failed: 0, uncertain: 0,
    wouldRecycle: 0, wouldPrune: 0,
  });
  assert.equal(f.calls.some(([kind]) => ['write', 'trash', 'remove'].includes(kind)), false);
});

test('prototype and unknown requests reject without invoking inherited functions or acquiring recovery admission', async () => {
  for (const channel of ['toString', '__proto__', 'constructor', 'fixture:missing']) {
    await assert.rejects(api.invoke(channel), /Unknown request/);
  }
  assert.deepEqual(f.calls, []);
  assert.deepEqual(f.approvals, []);
  assert.deepEqual(await backups.resolveInterrupted('keep'), { action: 'keep', results: [] });
});

test('rejected and thrown approvals release serialized admission before any handler effects', async () => {
  const selected = item('approval'); seed(selected);
  for (const outcome of [false, Error('approval provider failed'), 'approval non-error']) {
    f.control.approve = () => { if (outcome !== false) throw outcome; return false; };
    await assert.rejects(remove([selected]), error => outcome === false ? /Explicit approval/.test(error.message) : error === outcome);
    assert.deepEqual(f.calls, []);
  }
  delete f.control.approve;
  assert.equal((await remove([selected])).results[0].ok, true);
});

test('real invalid recovery handler and non-Error host failures release admission without retry', async () => {
  await assert.rejects(backups.resolveInterrupted('unknown'), /Invalid recovery action/);
  const selected = item('non-error'); seed(selected);
  f.control.write = path => { if (path.endsWith('pending.json')) throw 'non-Error fixture failure'; };
  await assert.rejects(remove([selected]), /non-Error fixture failure/);
  assert.equal(f.calls.filter(([kind, path]) => kind === 'write' && path.endsWith('pending.json')).length, 1);
  assert.deepEqual(mutations(), []);
  delete f.control.write;
  assert.equal((await remove([selected])).results[0].ok, true);
});

test('disabled Windows cleanup is a no-op even with automatic restore points enabled', async () => {
  f.files.set(f.root + '\\settings.json', JSON.stringify({ createRestorePoints: true }));
  const result = await api.invoke('junk:cleanSystem', ['winsxs', 'windowsold', 'updatecleanup', 'retaildemo', 'restorepoints']);
  assert.equal(result.length, 5);
  assert.ok(result.every(row => !row.ok && row.freed === 0));
  assert.deepEqual(result.restorePoint, { created: false, skipped: true });
  assert.equal(f.calls.some(([kind]) => ['restorePoint', 'exec', 'trash'].includes(kind)), false);
});

test('generic file and dir cleanup cannot bypass protected profile scope via stale or forged items', async () => {
  f.files.set(f.root + '\\settings.json', JSON.stringify({ createRestorePoints: true }));
  const local = f.root + '\\Local';
  const browser = local + '\\Google\\Chrome\\User Data';
  const chosen = [
    { kind: 'file', path: browser + '\\Default\\Login Data' },
    { kind: 'file', path: browser + '\\Default\\Cache\\data_0' },
    { kind: 'dir', path: browser + '\\Default\\Extensions' },
    { kind: 'dir', path: local + '\\Google\\Chrome' },
    { kind: 'file', path: local + '\\Google' },
    { kind: 'dir', path: local + '\\Packages\\Test_0123456789abc' },
    { kind: 'file', path: local + '\\Packages\\Test_0123456789abc\\LocalState\\data.db' },
    { kind: 'dir', path: local + '\\Packages' },
    { kind: 'file', path: f.root + '\\Roaming\\Mozilla\\Firefox\\Profiles\\profile\\places.sqlite' },
    { kind: 'file', path: local + '\\Google\\Chrome\\User Data\\Default\\..\\Login Data' },
    { kind: 'file', path: local + '\\GOOGLE~1\\payload' },
    { kind: 'junk', dir: false, path: browser + '\\Default\\Web Data' },
  ];
  seed(...chosen);
  const preview = await backups.plan({ items: chosen, owners: [] });
  assert.equal(preview.results.length, chosen.length);
  assert.ok(preview.results.every(row => !row.ok));
  const result = await remove(chosen);
  assert.equal(result.results.length, chosen.length);
  assert.ok(result.results.every(row => !row.ok));
  assert.equal(result.backupId, null);
  assert.deepEqual(result.restorePoint, { created: false, skipped: true });
  assert.equal(f.calls.some(([kind]) => ['restorePoint', 'exec', 'trash'].includes(kind)), false);
  assert.ok(chosen.every(item => f.present.has(item.path)));
});

test('mixed cleanup only removes the legitimate non-profile leftover and seals recovery', async () => {
  const selected = item('legitimate');
  const profile = { kind: 'dir', path: f.root + '\\Local\\Google\\Chrome' };
  const retained = { kind: 'file', path: f.root + '\\Local\\Packages\\Example_0123456789abc\\LocalState\\save.dat' };
  seed(selected, profile, retained);
  const result = await remove([selected, profile, retained]);
  assert.equal(result.results.find(row => row.path === selected.path).ok, true);
  assert.ok(result.results.filter(row => row.path !== selected.path).every(row => !row.ok));
  assert.deepEqual(mutations(), [['trash', selected.path]]);
  assert.deepEqual(f.manifest(result.backupId).entries.map(row => row.path), [selected.path]);
  assert.ok(f.present.has(profile.path) && f.present.has(retained.path));
});

test('a stale saved-plan row matching protected data is blocked by fresh review', async () => {
  const target = { kind: 'file', path: f.root + '\\Roaming\\Mozilla\\Firefox\\Profiles\\alpha\\places.sqlite' };
  seed(target);
  const old = JSON.parse(serializeSavedCleanupPlan({ title: 'old review', results: [{ ...target, ok: true, detail: 'Would move to the Recycle Bin' }] }));
  const rows = await reviewSavedCleanupPlan(old, [target], { isAllowed: () => true, check: items => backups.plan({ items, owners: [] }) });
  assert.equal(rows.length, 1);
  assert.equal(rows[0].status, 'blocked');
  assert.ok(f.present.has(target.path));
  assert.equal(mutations().length, 0);
});

test('sealed report with unconfirmed Recycle Bin identity has review history, no successful removal or Undo claim', async () => {
  const selected = item('uncertain-identity'); seed(selected);
  f.control.recycleListing = () => JSON.stringify({ complete: true, records: [] });
  const result = await remove([selected]);
  assert.equal(result.summary.removed, 0);
  assert.equal(result.summary.uncertain, 1);
  assert.equal(f.manifest(result.backupId).entries[0].recycleIdentityUncertain, true);
  const entries = await history.list();
  assert.equal(entries.length, 1);
  assert.equal(entries[0].type, 'Removal review');
  assert.match(entries[0].title, /needs review/);
  assert.match(entries[0].detail, /0 confirmed; 1 uncertain/);
  assert.equal(entries[0].undo, null);
});
