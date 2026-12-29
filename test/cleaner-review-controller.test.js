import test from 'node:test';
import assert from 'node:assert/strict';
import { createCleanerReviewController, REVIEW_PAGE_SIZE } from '../src/cleaner-review-controller.js';
import { createCleanerReviewStore } from '../packages/purgeon-core/src/internal/cleaner-review-plan.js';
const policy = { ruleRevision: 'a'.repeat(64), exclusionRevision: 'b'.repeat(64) };
function fixture(count = 45) {
  let time = 10, nonce = 0, serial = 0;
  const timers = new Map();
  const store = createCleanerReviewStore({ policy, now: () => time, nonce: () => (++nonce).toString(16).padStart(32, '0') });
  const candidates = Array.from({ length: count }, (_, i) => ({ categoryId: 'usertemp', path: `C:\\Fixture\\${String(i).padStart(3, '0')}.tmp`, bytes: i + 1, newest: 1 }));
  const scan = store.replaceScan({ scanId: 1, policy, candidates });
  const controller = createCleanerReviewController({ store, scan, now: () => time, schedule(fn, delay) { const id = ++serial; timers.set(id, { fn, delay }); return id; }, unschedule(id) { timers.delete(id); } });
  const state = controller.getSnapshot;
  function selectAll() {
    for (let i = 0; i < state().candidatePage.pages; i++) {
      controller.changeCandidatePage(i);
      for (const row of state().candidatePage.rows) controller.toggle(row.id);
    }
  }
  return { controller, store, scan, candidates, state, timers, time: value => { time = value; }, selectAll };
}
test('candidate pagination and filter are independent of selected review; all selected pages must be seen', async () => {
  const f = fixture(); const c = f.controller;
  assert.equal(f.state().selectedCount, 0); assert.equal(f.state().canPrepare, false);
  assert.equal(f.state().candidatePage.rows.length, REVIEW_PAGE_SIZE);
  c.toggle(f.scan.rows[25].id); assert.equal(f.state().selectedCount, 0); // inaccessible candidate not clicked
  f.selectAll(); assert.equal(f.state().selectedCount, 45); assert.equal(f.state().selectedBytes, 1035);
  c.setFilter('044'); assert.equal(f.state().candidatePage.total, 1); assert.equal(f.state().hiddenSelectedCount, 44);
  await c.prepare(); assert.equal(f.state().phase, 'ready'); assert.equal(f.state().reviewPage.total, 45); assert.equal(f.state().reviewPage.pages, 3);
  assert.equal(f.state().openedReviewPageCount, 1);
  assert.equal(f.state().canAcknowledge, false); c.acknowledge(); assert.equal(f.state().phase, 'ready');
  c.changeReviewPage(2); assert.equal(f.state().reviewPage.rows.length, 5); assert.equal(f.state().canAcknowledge, false);
  assert.equal(f.state().openedReviewPageCount, 2);
  c.changeReviewPage(0); c.changeReviewPage(2); assert.equal(f.state().openedReviewPageCount, 2);
  c.changeReviewPage(1); assert.equal(f.state().canAcknowledge, true); assert.equal(f.state().openedReviewPageCount, 3);
  const exact = f.state().review.selectedRows.map(row => row.id); assert.deepEqual(exact, f.scan.rows.map(row => row.id));
  c.acknowledge(); assert.equal(f.state().phase, 'acknowledged'); assert.equal(f.state().receipt.executionAuthorized, false); assert.equal(f.timers.size, 0);
  assert.equal(f.state().openedReviewPageCount, 0);
  c.acknowledge(); assert.equal(f.state().phase, 'acknowledged');
});
test('back, changes, clear, cancel, and unmount discard prepared or pending state', async () => {
  const f = fixture(3); const c = f.controller;
  c.toggle(f.scan.rows[0].id); await c.prepare(); const stale = f.state().review;
  c.returnToSelection(); assert.equal(f.state().openedReviewPageCount, 0); c.toggle(f.scan.rows[1].id);
  assert.throws(() => f.store.acknowledgeReview({ scanId: stale.scanId, token: stale.token, reviewDigest: stale.reviewDigest }), /absent/);
  c.clearSelection(); assert.equal(f.state().selectedCount, 0);
  c.toggle(f.scan.rows[2].id); const pending = c.prepare(); c.cancel(); await pending;
  assert.equal(f.state().phase, 'cancelled'); assert.equal(f.state().selectedCount, 0); assert.equal(f.timers.size, 0);
  c.returnToSelection(); c.toggle(f.scan.rows[1].id); const unsub = c.subscribe(() => {}); const waiting = c.prepare(); unsub(); await waiting;
  assert.equal(f.state().phase, 'selection'); assert.equal(f.state().selectedCount, 0); assert.equal(f.state().review, null);
});
test('expiry disables review with no acknowledgement; stale timer cannot affect replacement', async () => {
  const f = fixture(2); const c = f.controller; c.toggle(f.scan.rows[0].id); await c.prepare();
  const { fn } = [...f.timers.values()][0]; f.time(f.state().review.expiresAt); fn(); assert.equal(f.state().phase, 'expired'); assert.equal(f.state().canAcknowledge, false);
  c.acknowledge(); assert.equal(f.state().receipt, null); assert.equal(f.state().openedReviewPageCount, 0);
  c.returnToSelection(); await c.prepare(); assert.equal(f.state().phase, 'ready'); assert.equal(f.state().openedReviewPageCount, 1); fn(); assert.equal(f.state().phase, 'ready');
  f.time(f.state().review.expiresAt); c.acknowledge(); assert.equal(f.state().phase, 'expired');
});
test('scan or policy change invalidates through scope replacement and refuses old acknowledgement', async () => {
  const f = fixture(3); const c = f.controller; c.toggle(f.scan.rows[0].id); const pending = c.prepare();
  const replacement = f.store.replaceScan({ scanId: 2, policy, candidates: f.candidates }); c.replaceScope(f.store, replacement); await pending;
  assert.equal(f.state().phase, 'selection'); assert.equal(f.state().selectedCount, 0);
  c.toggle(replacement.rows[0].id); await c.prepare(); f.store.updatePolicy({ ...policy, exclusionRevision: 'd'.repeat(64) }); c.acknowledge();
  assert.equal(f.state().phase, 'invalidated'); assert.equal(f.state().receipt, null); assert.equal(f.state().canAcknowledge, false);
});
test('early timer rechecks monotonic expiry; boundary acknowledgement refuses bad clock', async () => {
  const f = fixture(2); const c = f.controller; c.toggle(f.scan.rows[0].id); await c.prepare();
  const first = [...f.timers.values()][0]; f.time(100); first.fn(); assert.equal(f.state().phase, 'ready');
  f.time(NaN); c.acknowledge(); assert.equal(f.state().phase, 'expired'); assert.equal(f.state().receipt, null);
});
test('selection bounded to 128 and read-only controller has no execution command', () => {
  const f = fixture(130); f.selectAll(); assert.equal(f.state().selectedCount, 128); assert.equal(Object.hasOwn(f.controller, 'execute'), false);
  assert.equal(Object.isFrozen(f.state()), true); assert.equal(Object.isFrozen(f.state().selectedIds), true);
});
