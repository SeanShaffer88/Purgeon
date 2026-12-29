import test from 'node:test';
import assert from 'node:assert/strict';
import { createCleanerReviewClient } from '../src/cleaner-review-client.js';
import { createCleanerReviewController } from '../src/cleaner-review-controller.js';
import { createCleanerReviewService } from '../packages/purgeon-core/src/internal/cleaner-review-service.js';
const scope = { requestId: 'request', scanId: 1, sessionId: 'session' };
const deferred = () => { let resolve; const promise = new Promise(r => { resolve = r; }); return { promise, resolve }; };
async function fixture(transform = async (_name, result) => result) {
  let nonce = 0; const calls = [];
  const service = createCleanerReviewService({ currentScope: (requestId, scanId) => requestId === scope.requestId && scanId === scope.scanId,
    capture: scanId => ({ scanId, ruleProjection: '{"rules":1}', exclusionProjection: '{"none":true}', candidates: [{ categoryId: 'usertemp', path: 'C:\\Fixture\\a.tmp', bytes: 42, newest: 1 }, { categoryId: 'dumps', path: 'C:\\Fixture\\b.tmp', bytes: 11, newest: 1 }], isCurrent: () => true }) });
  const methods = { reviewPrepare: service.prepare, reviewDiscard: service.discard, reviewCancel: service.cancel, reviewAcknowledge: service.acknowledge };
  const invoke = async (channel, request) => {
    calls.push({ channel, request }); const name = channel.split(':')[1];
    return transform(name, await methods[name](request));
  };
  const inventory = await service.inventory(scope);
  const client = createCleanerReviewClient({ invoke, scope, inventory, nonce: () => 'attempt-' + ++nonce });
  const controller = createCleanerReviewController({ store: client, scan: client.scan, schedule: () => 1, unschedule: () => {} });
  return { client, controller, service, calls, inventory };
}
test('backend-issued UI bridge prepares only IDs and acknowledges exact one-use digest without a mutation route', async () => {
  const f = await fixture(); const c = f.controller;
  c.toggle(f.client.scan.rows[0].id); await c.prepare(); assert.equal(c.getSnapshot().phase, 'ready');
  assert.equal(c.getSnapshot().review.selectedCount, 1);
  const prepare = f.calls.find(x => x.channel === 'junk:reviewPrepare');
  assert.deepEqual(Object.keys(prepare.request), ['requestId', 'scanId', 'sessionId', 'reviewRequestId', 'selectedIds']);
  assert.deepEqual(prepare.request.selectedIds, [f.client.scan.rows[0].id]);
  const pending = c.acknowledge(); assert.equal(c.getSnapshot().phase, 'acknowledging'); await pending;
  assert.equal(c.getSnapshot().phase, 'acknowledged'); assert.equal(c.getSnapshot().receipt.executionAuthorized, false);
  assert.equal(f.calls.some(x => /execute|remove|trash/i.test(x.channel)), false);
});
for (const change of [result => ({ ...result, selectedBytes: 99 }), result => ({ ...result, reviewDigest: 'f'.repeat(64) }), result => ({ ...result, policy: { ...result.policy, ruleRevision: 'e'.repeat(64) } }), result => ({ ...result, selectedRows: [{ ...result.selectedRows[0], path: 'C:\\Changed\\x' }] }), result => ({ ...result, sessionId: 'other' })]) {
  test('bridge refuses tampered prepared DTO, never enables acknowledgement', async () => {
    const f = await fixture(async (name, result) => name === 'reviewPrepare' ? change(result) : result);
    f.controller.toggle(f.client.scan.rows[0].id); await f.controller.prepare(); assert.equal(f.controller.getSnapshot().phase, 'failed'); assert.equal(f.controller.getSnapshot().canAcknowledge, false);
    assert.equal(f.calls.some(x => x.channel === 'junk:reviewAcknowledge'), false);
  });
}
test('cancel during delayed preparation or acknowledgement discards late reply and exact attempt', async () => {
  for (const phase of ['reviewPrepare', 'reviewAcknowledge']) {
    const hold = deferred(), entered = deferred();
    const f = await fixture(async (name, result) => { if (name === phase) { entered.resolve(); await hold.promise; } return result; });
    const c = f.controller; c.toggle(f.client.scan.rows[0].id);
    let pending;
    if (phase === 'reviewPrepare') pending = c.prepare(); else { await c.prepare(); pending = c.acknowledge(); }
    await entered.promise; c.cancel(); f.client.cancelSession(); hold.resolve(); await pending;
    assert.notEqual(c.getSnapshot().phase, 'acknowledged'); assert.equal(c.getSnapshot().receipt, null);
    assert.ok(f.calls.some(x => x.channel === 'junk:reviewCancel'));
  }
});
test('lost or altered acknowledgement never grants action authority', async () => {
  const f = await fixture(async (name, result) => name === 'reviewAcknowledge' ? { ...result, executionAuthorized: true } : result);
  f.controller.toggle(f.client.scan.rows[0].id); await f.controller.prepare(); await f.controller.acknowledge();
  assert.equal(f.controller.getSnapshot().phase, 'invalidated'); assert.equal(f.controller.getSnapshot().receipt, null);
});
