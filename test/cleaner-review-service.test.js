import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { createCleanerReviewService } from '../packages/purgeon-core/src/internal/cleaner-review-service.js';
import { captureCleanerReview, scan } from '../packages/purgeon-core/src/internal/junk.js';
import { __handlers, mutates } from '../packages/purgeon-core/src/internal/api.js';
import { setSys } from '../src/backend/sys.js';
import { junkScanFixture } from './junk-scan-fixture.js';
const sha = text => createHash('sha256').update(text).digest('hex');
const leaf = { categoryId: 'usertemp', path: 'C:\\Fixture\\Temp\\a.tmp', bytes: 123, newest: Date.now() - 3 * 86400000 };
const scope = { requestId: 'scan-request', scanId: 3, sessionId: 'review-session' };
function fixture() {
  let current = true;
  const observation = { scanId: 3, ruleProjection: '{"schema":"rules"}', exclusionProjection: '{"customExclusions":false}', candidates: [leaf], isCurrent: () => current };
  const service = createCleanerReviewService({ capture: scanId => { assert.equal(scanId, 3); return observation; }, currentScope: (requestId, scanId) => current && requestId === scope.requestId && scanId === scope.scanId });
  return { service, observation, stale: () => { current = false; } };
}
test('review-only routes bind issued rows, actual policy digests, exact attempt and one-shot receipt', async () => {
  const { service, observation } = fixture();
  const inventory = await service.inventory(scope);
  assert.deepEqual(inventory.policy, { ruleRevision: sha(observation.ruleProjection), exclusionRevision: sha(observation.exclusionProjection) });
  assert.deepEqual(inventory.rows.map(({ id: unused, ...row }) => row), [leaf]);
  for (const input of [{ ...scope, selectedIds: ['x'] }, { ...scope, reviewRequestId: 'a', selectedIds: [leaf.path] }, { ...scope, reviewRequestId: 'b', selectedIds: [inventory.rows[0].id], bytes: 1 }]) await assert.rejects(service.prepare(input), /invalid|refused/);
  const attempt = { ...scope, reviewRequestId: 'c' };
  const review = await service.prepare({ ...attempt, selectedIds: [inventory.rows[0].id] });
  assert.equal(review.reviewOnly, true); assert.equal(review.selectedCount, 1); assert.equal(review.selectedBytes, 123);
  const ack = { ...attempt, token: review.token, reviewDigest: review.reviewDigest };
  assert.equal(service.acknowledge(ack).executionAuthorized, false); assert.throws(() => service.acknowledge(ack), /stale/);
  await assert.rejects(service.prepare({ ...attempt, selectedIds: [inventory.rows[0].id] }), /stale/);
  assert.equal(Object.hasOwn(service, 'execute'), false);
});
test('old close cannot cancel new inventory, pending discard or cancel never revives a token', async () => {
  const { service } = fixture();
  const opening = service.inventory(scope); assert.equal(service.cancel(scope), true); await assert.rejects(opening, /stale/);
  await assert.rejects(service.inventory(scope), /stale/);
  const next = { ...scope, sessionId: 'new-session' };
  const inventory = await service.inventory(next); assert.equal(service.cancel(scope), false);
  const first = { ...next, reviewRequestId: 'first' };
  const pending = service.prepare({ ...first, selectedIds: [inventory.rows[0].id] }); assert.equal(service.discard(first), true); await assert.rejects(pending, /stale|changed/);
  const second = { ...next, reviewRequestId: 'second' };
  const review = await service.prepare({ ...second, selectedIds: [inventory.rows[0].id] }); assert.equal(service.discard(first), false);
  assert.equal(service.acknowledge({ ...second, token: review.token, reviewDigest: review.reviewDigest }).executionAuthorized, false);
});
test('scope/current policy loss and mismatched confirmation cannot acknowledge or resume', async () => {
  const f = fixture(); const inv = await f.service.inventory(scope); const a = { ...scope, reviewRequestId: 'id' };
  const review = await f.service.prepare({ ...a, selectedIds: [inv.rows[0].id] });
  assert.throws(() => f.service.acknowledge({ ...a, token: review.token, reviewDigest: 'f'.repeat(64) }), /refused/);
  assert.throws(() => f.service.acknowledge({ ...a, token: review.token, reviewDigest: review.reviewDigest }), /stale/);
  const b = { ...scope, reviewRequestId: 'fresh' }; const pending = f.service.prepare({ ...b, selectedIds: [inv.rows[0].id] }); f.stale(); await assert.rejects(pending, /stale/);
  await assert.rejects(f.service.prepare({ ...b, selectedIds: [inv.rows[0].id] }), /stale/);
});
const temp = 'C:\\Fixture\\Local\\Temp';
function host(local = 'C:\\Fixture\\Local', reader) {
  setSys({ info: { env: { LOCALAPPDATA: local, APPDATA: 'C:\\Fixture\\Roaming', ProgramData: 'C:\\Fixture\\ProgramData', SystemRoot: 'C:\\Windows' }, dataDir: 'C:\\Fixture\\Data' },
    ...junkScanFixture(async root => reader ? reader(root) : root === temp ? [{ path: temp + '\\keep.tmp', bytes: 42, newest: leaf.newest, dir: false }] : { status: 'missing', reason: 'missingRoot', visited: 0, entries: [] }) });
}
test('actual private handlers issue only complete private scan members and never use renderer-mutated scan rows', async () => {
  host(); const requestId = 'actual-1'; const cats = await __handlers['junk:scan']({ requestId });
  const category = cats.find(c => c.id === 'usertemp'); assert.equal(category.status, 'complete');
  category.items[0].path = 'C:\\tampered.tmp'; category.items[0].bytes = 9999;
  const context = { requestId, scanId: category.scanId, sessionId: 'actual-review' };
  const issued = await __handlers['junk:reviewInventory'](context);
  assert.equal(issued.rows.length, 1); assert.equal(issued.rows[0].path, temp + '\\keep.tmp'); assert.equal(issued.rows[0].bytes, 42);
  const capture = captureCleanerReview(context.scanId); assert.equal(issued.policy.ruleRevision, sha(capture.ruleProjection));
  const review = await __handlers['junk:reviewPrepare']({ ...context, reviewRequestId: 'prepare1', selectedIds: [issued.rows[0].id] });
  const result = __handlers['junk:reviewAcknowledge']({ ...context, reviewRequestId: 'prepare1', token: review.token, reviewDigest: review.reviewDigest });
  assert.equal(result.executionAuthorized, false);
  assert.equal(Object.hasOwn(__handlers, 'junk:reviewExecute'), false);
  for (const name of ['reviewInventory', 'reviewPrepare', 'reviewAcknowledge', 'reviewDiscard', 'reviewCancel']) assert.equal(mutates('junk:' + name), false);
  // A maintenance-style direct core scan changes the private current object.
  await scan(Date.now(), { categoryIds: ['usertemp'] });
  await assert.rejects(__handlers['junk:reviewPrepare']({ ...context, reviewRequestId: 'prepare2', selectedIds: [issued.rows[0].id] }), /stale/);
});
test('actual scan cancellation rejects pending issue and old scope', async () => {
  host(); const requestId = 'actual-2'; const cats = await __handlers['junk:scan']({ requestId });
  const scanId = cats.find(c => c.id === 'usertemp').scanId; const context = { requestId, scanId, sessionId: 'cancelled-review' };
  const opening = __handlers['junk:reviewInventory'](context); await __handlers['junk:scanCancel']({ requestId }); await assert.rejects(opening, /stale/);
  await assert.rejects(__handlers['junk:reviewInventory'](context), /stale/);
});

test('mixed complete/partial observation admits only complete rows; observed policy loss cannot revive same scan', async () => {
  host('C:\\Fixture\\Local', root => root === temp ? [{ path: temp + '\\keep.tmp', bytes: 42, newest: leaf.newest, dir: false }] : root.endsWith('CrashDumps') ? { status: 'partial', reason: 'entryReadFailed', visited: 1, entries: [] } : { status: 'missing', reason: 'missingRoot', visited: 0, entries: [] });
  const requestId = 'actual-mixed'; const cats = await __handlers['junk:scan']({ requestId });
  const complete = cats.find(c => c.id === 'usertemp'), partial = cats.find(c => c.id === 'dumps');
  assert.equal(complete.status, 'complete'); assert.equal(partial.status, 'partial');
  const context = { requestId, scanId: complete.scanId, sessionId: 'mixed' };
  const inv = await __handlers['junk:reviewInventory'](context);
  assert.deepEqual(inv.rows.map(row => row.categoryId), ['usertemp']);
  host('C:\\Changed\\Local');
  await assert.rejects(__handlers['junk:reviewPrepare']({ ...context, reviewRequestId: 'changed', selectedIds: [inv.rows[0].id] }), /stale/);
  host();
  await assert.rejects(__handlers['junk:reviewInventory']({ ...context, sessionId: 'new-session' }), /unavailable|stale/);
  const fresh = await __handlers['junk:scan']({ requestId: 'actual-fresh' });
  const next = await __handlers['junk:reviewInventory']({ requestId: 'actual-fresh', scanId: fresh.find(c => c.id === 'usertemp').scanId, sessionId: 'fresh-session' });
  assert.equal(next.rows.length, 1);
});

test('old interactive scan cancel cannot invalidate newer uniquely requested review', async () => {
  host(); const first = await __handlers['junk:scan']({ requestId: 'older' });
  const oldScope = { requestId: 'older', scanId: first.find(c => c.id === 'usertemp').scanId, sessionId: 'older-session' };
  await __handlers['junk:reviewInventory'](oldScope);
  const second = await __handlers['junk:scan']({ requestId: 'newer' });
  const next = { requestId: 'newer', scanId: second.find(c => c.id === 'usertemp').scanId, sessionId: 'newer-session' };
  const issued = await __handlers['junk:reviewInventory'](next);
  assert.equal(await __handlers['junk:scanCancel']({ requestId: 'older' }), false);
  assert.equal(__handlers['junk:reviewCancel'](oldScope), false);
  const review = await __handlers['junk:reviewPrepare']({ ...next, reviewRequestId: 'fresh', selectedIds: [issued.rows[0].id] });
  assert.equal(review.reviewOnly, true);
});

test('explicit temporary-only scan reads exactly the fixed local Temp root and binds review membership', async () => {
  const roots = [];
  host('C:\\Fixture\\Local', root => {
    roots.push(root);
    assert.equal(root, temp);
    return [{ path: temp + '\\keep.tmp', bytes: 42, newest: leaf.newest, dir: false }];
  });
  const requestId = 'temp-only';
  const cats = await __handlers['junk:scan']({ requestId, scope: 'usertemp' });
  assert.deepEqual(roots, [temp]);
  assert.deepEqual(cats.map(c => c.id), ['usertemp']);
  assert.equal(cats[0].status, 'complete');
  const context = { requestId, scanId: cats[0].scanId, sessionId: 'temp-only-review' };
  const capture = captureCleanerReview(context.scanId);
  assert.deepEqual(capture.categoryIds, ['usertemp']);
  const inv = await __handlers['junk:reviewInventory'](context);
  assert.deepEqual(inv.rows.map(row => row.categoryId), ['usertemp']);
  assert.equal(inv.rows[0].path, temp + '\\keep.tmp');
  const review = await __handlers['junk:reviewPrepare']({ ...context, reviewRequestId: 'scope-attempt', selectedIds: [inv.rows[0].id] });
  assert.equal(review.reviewOnly, true);
  assert.equal(__handlers['junk:reviewAcknowledge']({ ...context, reviewRequestId: 'scope-attempt', token: review.token, reviewDigest: review.reviewDigest }).executionAuthorized, false);
});

test('invalid scope or extra root is refused before reading, canceling or invalidating current review', async () => {
  const roots = [];
  host('C:\\Fixture\\Local', root => {
    roots.push(root);
    return [{ path: temp + '\\keep.tmp', bytes: 42, newest: leaf.newest, dir: false }];
  });
  const requestId = 'valid-before-invalid';
  const cats = await __handlers['junk:scan']({ requestId, scope: 'usertemp' });
  const context = { requestId, scanId: cats[0].scanId, sessionId: 'valid-inventory' };
  const inv = await __handlers['junk:reviewInventory'](context);
  for (const bad of [
    { requestId: 'bad', scope: 'unknown' }, { requestId: 'bad', scope: ['usertemp'] },
    { requestId: 'bad', scope: null }, { requestId: 'bad', scope: true },
    { requestId: 'bad', scope: 'usertemp', roots: ['C:\\Other'] },
    { requestId: 'bad', scope: 'usertemp', categoryIds: ['dumps'] },
    { requestId: 'bad', scope: 'usertemp', path: 'C:\\Other' },
    { requestId: 'bad request', scope: 'usertemp' }, null, []
  ]) await assert.rejects(__handlers['junk:scan'](bad), /Invalid Cleaner scan request/);
  assert.deepEqual(roots, [temp]);
  const review = await __handlers['junk:reviewPrepare']({ ...context, reviewRequestId: 'still-current', selectedIds: [inv.rows[0].id] });
  assert.equal(review.reviewOnly, true);
});

test('legacy all scan and explicit all retain same roots; scope change invalidates old review and cancel cannot revive it', async () => {
  const missing = { status: 'missing', reason: 'missingRoot', visited: 0, entries: [] };
  const reads = [];
  host('C:\\Fixture\\Local', root => {
    reads.push(root);
    return root === temp ? [{ path: temp + '\\keep.tmp', bytes: 42, newest: leaf.newest, dir: false }] : missing;
  });
  const legacy = await __handlers['junk:scan']({ requestId: 'compat-default' });
  const legacyRoots = reads.splice(0);
  assert.ok(legacyRoots.length > 1);
  assert.ok(legacy.some(c => c.id === 'dumps'));
  const all = await __handlers['junk:scan']({ requestId: 'compat-all', scope: 'all' });
  assert.deepEqual(reads.splice(0), legacyRoots);
  assert.deepEqual(all.map(c => c.id), legacy.map(c => c.id));
  const old = { requestId: 'compat-all', scanId: all.find(c => c.id === 'usertemp').scanId, sessionId: 'old-all-review' };
  const issued = await __handlers['junk:reviewInventory'](old);
  const tempOnly = await __handlers['junk:scan']({ requestId: 'new-temp', scope: 'usertemp' });
  assert.deepEqual(reads, [temp]);
  await assert.rejects(__handlers['junk:reviewPrepare']({ ...old, reviewRequestId: 'stale-all', selectedIds: [issued.rows[0].id] }), /stale/);
  assert.equal(await __handlers['junk:scanCancel']({ requestId: 'compat-all' }), false);
  const next = { requestId: 'new-temp', scanId: tempOnly[0].scanId, sessionId: 'new-temp-review' };
  const opening = __handlers['junk:reviewInventory'](next);
  // The backend scanner already finished; native cancel returns false, but the interactive generation is retired.
  assert.equal(await __handlers['junk:scanCancel']({ requestId: 'new-temp' }), false);
  await assert.rejects(opening, /stale/);
  await assert.rejects(__handlers['junk:reviewInventory'](next), /stale/);
});
