import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { createCleanerReviewStore, REVIEW_LIMITS } from '../packages/purgeon-core/src/internal/cleaner-review-plan.js';
const policy = Object.freeze({ ruleRevision: 'a'.repeat(64), exclusionRevision: 'b'.repeat(64) });
const leaf = (path, bytes = 1, categoryId = 'usertemp', newest = 100) => ({ categoryId, path, bytes, newest });
const rows = [leaf('C:\\Fixture\\b.tmp', 20), leaf('C:\\Fixture\\A.tmp', 10), leaf('C:\\Cache\\z.bin', 30, 'shaders')];
function fixture(candidates = rows) {
  let time = 10, sequence = 0;
  const store = createCleanerReviewStore({ policy, now: () => time, nonce: () => (++sequence).toString(16).padStart(32, '0') });
  const scan = store.replaceScan({ scanId: 3, policy, candidates });
  const ids = scan.rows.map(row => row.id);
  const prepare = selectedIds => store.prepareReview({ scanId: 3, selectedIds });
  const acknowledge = review => store.acknowledgeReview({ scanId: review.scanId, token: review.token, reviewDigest: review.reviewDigest });
  return { store, scan, ids, prepare, acknowledge, time: value => { time = value; } };
}
test('issued IDs map to exact sorted frozen rows and never default-select', () => {
  const f = fixture();
  assert.deepEqual(f.scan.rows.map(x => x.path), ['C:\\Cache\\z.bin', 'C:\\Fixture\\A.tmp', 'C:\\Fixture\\b.tmp']);
  assert.equal(new Set(f.ids).size, 3);
  const p = f.store.projectSelection({ scanId: 3, selectedIds: [], visibleIds: f.ids });
  assert.deepEqual(p.selectedRows, []); assert.equal(p.selectedCount, 0); assert.equal(p.selectedBytes, 0);
  assert.equal(p.visibleRows.length, 3); assert.equal(p.reviewOnly, true);
  assert.throws(() => { f.scan.rows[0].bytes = 99; }, TypeError);
  assert.throws(() => f.scan.rows.push({}), TypeError);
});
test('selection projection keeps every hidden selected row and excludes unselected visible rows', () => {
  const f = fixture();
  const p = f.store.projectSelection({ scanId: 3, selectedIds: [f.ids[2], f.ids[0]], visibleIds: [f.ids[1]] });
  assert.deepEqual(p.selectedRows.map(x => x.id), [f.ids[0], f.ids[2]]);
  assert.deepEqual(p.visibleRows.map(x => x.id), [f.ids[1]]);
  assert.equal(p.hiddenSelectedCount, 2); assert.equal(p.selectedBytes, 50);
  assert.equal(f.store.projectSelection({ scanId: 3, selectedIds: [f.ids[0]], visibleIds: [] }).hiddenSelectedCount, 1);
});
test('review digest binds exact immutable snapshot and independent SHA-256 agrees', async () => {
  const input = rows.map(x => ({ ...x })); const f = fixture(input);
  const selected = [f.ids[2], f.ids[0]], pending = f.prepare(selected);
  input[0].bytes = 999; selected.push(f.ids[1]);
  const r = await pending;
  assert.deepEqual(r.selectedRows.map(x => x.id), [f.ids[0], f.ids[2]]);
  assert.equal(r.selectedBytes, 50); assert.equal(r.expiresAt, 120010);
  const { reviewDigest, ...payload } = r;
  assert.equal(reviewDigest, createHash('sha256').update(JSON.stringify(payload)).digest('hex'));
  assert.throws(() => { r.selectedRows[0].path = 'C:\\Other\\unexpected'; }, TypeError);
  assert.throws(() => { r.policy.ruleRevision = 'c'.repeat(64); }, TypeError);
  const result = f.acknowledge(r);
  assert.deepEqual(result, { schema: 1, scanId: 3, reviewDigest, selectedCount: 2, status: 'reviewed', reviewOnly: true, executionAuthorized: false });
  assert.throws(() => f.acknowledge(r), /absent/);
});
test('deterministic projection and distinct new review token/digest', async () => {
  const f = fixture(); const a = await f.prepare([f.ids[2], f.ids[0]]);
  const b = await f.prepare([f.ids[0], f.ids[2]]);
  assert.deepEqual(a.selectedRows, b.selectedRows); assert.notEqual(a.token, b.token); assert.notEqual(a.reviewDigest, b.reviewDigest);
  assert.throws(() => f.acknowledge(a), /mismatched/); assert.equal(f.acknowledge(b).executionAuthorized, false);
});
test('strict selection refuses zero, unknown, duplicate, stale, bad type, raw path and extra field', async () => {
  const f = fixture();
  for (const ids of [[], [f.ids[0], f.ids[0]], ['unknown'], [rows[0].path], [null], [1], [{ id: f.ids[0] }], [f.ids[0],,], 'ids']) {
    await assert.rejects(f.prepare(ids), /refused/);
  }
  await assert.rejects(f.store.prepareReview({ scanId: 2, selectedIds: f.ids }), /stale/);
  await assert.rejects(f.store.prepareReview({ scanId: 3, selectedIds: f.ids, path: rows[0].path }), /invalid review/);
  assert.throws(() => f.store.projectSelection({ scanId: 3, selectedIds: [], visibleIds: ['unknown'] }), /unknown/);
  assert.throws(() => f.store.projectSelection({ scanId: 3, selectedIds: [], visibleIds: f.ids, hidden: [] }), /invalid projection/);
});
test('selection bounds enforced and sum overflow refused', async () => {
  const many = Array.from({length: REVIEW_LIMITS.selectedRows + 1}, (_, i) => leaf(`C:\\Fixture\\${i}.tmp`));
  const f = fixture(many); await assert.rejects(f.prepare(f.ids), /invalid selection/);
  assert.equal((await f.prepare(f.ids.slice(0, REVIEW_LIMITS.selectedRows))).selectedCount, REVIEW_LIMITS.selectedRows);
  const overflow = fixture([leaf('C:\\Fixture\\a.tmp', Number.MAX_SAFE_INTEGER), leaf('C:\\Fixture\\b.tmp', 1)]);
  await assert.rejects(overflow.prepare(overflow.ids), /safe range/);
});
test('scan candidate validation refuses ambiguous, malformed, unsafe display and oversized metadata', () => {
  for (const candidates of [[rows[0], leaf(rows[0].path.toUpperCase())], [leaf('C:\\Fixture\\..\\x')], [leaf('\\\\host\\share\\x')], [leaf('C:\\Fixture\\a:stream')], [leaf('C:\\Fixture\\a.')], [leaf('C:\\Fixture\\a~1')], [leaf('C:\\Fixture\\x\0')], [leaf('C:\\Fixture\\x', -1)], [leaf('C:\\Fixture\\x', 1, 'X')], [leaf('C:\\Fixture\\x', 1, 'x', 0)], [{ ...rows[0], extra: true }], Array(REVIEW_LIMITS.scanRows + 1), Array(1), [leaf('C:\\'+ 'x'.repeat(REVIEW_LIMITS.pathChars))], Array.from({ length: 1100 }, (_, i) => leaf(`C:\\Fixture\\${i}\\${'x'.repeat(2000)}`))]) {
    assert.throws(() => fixture(candidates), /refused/);
  }
  const f = fixture([]); assert.deepEqual(f.scan.rows, []);
});
test('strict policy validation rejects unknowns, unsafe coercion, old digest and stale scan', () => {
  for (const invalid of [null, {}, { ...policy, extra: true }, { ...policy, ruleRevision: 'A'.repeat(64) }, { ...policy, ruleRevision: { toString() { throw new Error('should not coerce'); } } }]) {
    assert.throws(() => createCleanerReviewStore({ policy: invalid }), /invalid policy/);
  }
  const f = fixture();
  assert.throws(() => f.store.replaceScan({ scanId: 3, policy, candidates: rows }), /stale/);
  assert.throws(() => f.store.projectSelection({ scanId: 3, selectedIds: [], visibleIds: f.ids }), /missing/);
  assert.throws(() => f.store.replaceScan({ scanId: 4, policy: { ...policy, exclusionRevision: 'c'.repeat(64) }, candidates: rows }), /stale policy/);
  const newer = f.store.replaceScan({ scanId: 5, policy, candidates: rows });
  assert.throws(() => f.store.projectSelection({ scanId: 5, selectedIds: f.ids, visibleIds: [] }), /unknown/);
  assert.notDeepEqual(newer.rows.map(x => x.id), f.ids);
});
test('policy change invalidates pending and reviewed state; unchanged policy does not', async () => {
  const f = fixture(); const r = await f.prepare([f.ids[0]]);
  f.store.updatePolicy({ ...policy }); assert.equal(f.acknowledge(r).executionAuthorized, false);
  const pending = f.prepare([f.ids[0]]); const next = { ...policy, exclusionRevision: 'd'.repeat(64) };
  f.store.updatePolicy(next); await assert.rejects(pending, /changed/);
  assert.throws(() => f.acknowledge(r), /missing/);
  assert.throws(() => f.store.replaceScan({ scanId: 4, policy, candidates: rows }), /stale policy/);
  const s = f.store.replaceScan({ scanId: 5, policy: next, candidates: rows });
  const b = await f.store.prepareReview({ scanId: 5, selectedIds: [s.rows[0].id] });
  assert.equal(b.policy.exclusionRevision, next.exclusionRevision);
  assert.throws(() => f.store.updatePolicy(null), /invalid policy/); assert.throws(() => f.acknowledge(b), /missing/);
});
test('cancel, discard, invalidation and new scan reject stale review; wrong cancel does not affect current', async () => {
  const f = fixture(); let r = await f.prepare([f.ids[0]]);
  assert.equal(f.store.cancelReview({ token: 'unknown' }), false);
  assert.throws(() => f.store.cancelReview({ token: r.token, path: 'raw' }), /invalid cancellation/);
  assert.equal(f.store.cancelReview({ token: r.token }), true); assert.equal(f.store.cancelReview({ token: r.token }), false);
  assert.throws(() => f.acknowledge(r), /absent/);
  let pending = f.prepare([f.ids[0]]); f.store.discardReview(); await assert.rejects(pending, /changed/);
  pending = f.prepare([f.ids[0]]); const later = f.prepare([f.ids[1]]); await assert.rejects(pending, /changed/);
  r = await later; assert.equal(r.selectedRows[0].id, f.ids[1]);
  f.store.invalidateScan(); assert.throws(() => f.acknowledge(r), /missing/);
  const s = f.store.replaceScan({ scanId: 4, policy, candidates: rows });
  assert.throws(() => f.acknowledge(r), /stale/);
  assert.equal((await f.store.prepareReview({ scanId: 4, selectedIds: [s.rows[0].id] })).scanId, 4);
});
test('exact expiry, monotonic clock loss and new process cannot reuse review', async () => {
  const f = fixture(); let r = await f.prepare([f.ids[0]]);
  f.time(r.expiresAt - 1); assert.equal(f.acknowledge(r).executionAuthorized, false);
  r = await f.prepare([f.ids[0]]); f.time(r.expiresAt); assert.throws(() => f.acknowledge(r), /expired/); assert.throws(() => f.acknowledge(r), /absent/);
  r = await f.prepare([f.ids[0]]); f.time(-1); assert.throws(() => f.acknowledge(r), /clock/);
  const fresh = fixture(); assert.throws(() => fresh.acknowledge(r), /absent/);
  const x = fixture(); const pending = x.prepare([x.ids[0]]); x.time(120010); await assert.rejects(pending, /expired/);
});
test('strict acknowledgement has no raw execution authority, malformed requests and replay refused', async () => {
  const f = fixture(); const r = await f.prepare([f.ids[0]]);
  for (const bad of [{}, { scanId: 3, token: r.token, reviewDigest: r.reviewDigest, execute: true }, { scanId: 3, token: r.token, reviewDigest: 'bad' }, { scanId: 3, token: 'x', reviewDigest: r.reviewDigest }, { scanId: 3, token: r.token, reviewDigest: 'f'.repeat(64) }]) assert.throws(() => f.store.acknowledgeReview(bad), /refused/);
  assert.equal(f.acknowledge(r).executionAuthorized, false); assert.throws(() => f.acknowledge(r), /absent/);
  assert.equal(Object.hasOwn(f.store, 'execute'), false);
});

test('strict plain-data shapes reject accessors, symbols, custom arrays and extra own properties without evaluating values', async () => {
  const f = fixture(); let touched = false;
  const accessor = { scanId: 3, get selectedIds() { touched = true; return f.ids; } };
  await assert.rejects(f.store.prepareReview(accessor), /invalid review/);
  const a = f.ids.slice(); a.extra = true; await assert.rejects(f.prepare(a), /invalid selection/);
  class OtherArray extends Array {}
  await assert.rejects(f.prepare(OtherArray.from(f.ids)), /invalid selection/);
  const hidden = { scanId: 3, selectedIds: f.ids, [Symbol('extra')]: true }; await assert.rejects(f.store.prepareReview(hidden), /invalid review/);
  assert.equal(touched, false);
  const invalidNonce = createCleanerReviewStore({ policy, nonce: () => 'bad' });
  assert.throws(() => invalidNonce.replaceScan({ scanId: 3, policy, candidates: rows }), /invalid token source/);
});

test('nonfinite or backward clock refuses; unchanged display filter does not widen reviewed selection', async () => {
  const f = fixture(); const review = await f.prepare([f.ids[0]]);
  const projection = f.store.projectSelection({ scanId: 3, selectedIds: [f.ids[0]], visibleIds: [f.ids[1]] });
  assert.equal(projection.hiddenSelectedCount, 1);
  assert.deepEqual(review.selectedRows.map(x => x.id), [f.ids[0]]);
  f.time(9); assert.throws(() => f.acknowledge(review), /clock/);
  const g = fixture(); g.time(Infinity); await assert.rejects(g.prepare([g.ids[0]]), /clock/);
  g.time(10); const r = await g.prepare([g.ids[1]]); assert.equal(g.acknowledge(r).executionAuthorized, false);
});

test('malformed newer observation advances high-water mark and older completion cannot revive', async () => {
  const f = fixture(); const pending = f.prepare([f.ids[0]]);
  assert.throws(() => f.store.replaceScan({ scanId: 8, policy, candidates: [{ ...rows[0], malformed: true }] }), /invalid candidate/);
  await assert.rejects(pending, /changed/);
  assert.throws(() => f.store.replaceScan({ scanId: 7, policy, candidates: rows }), /stale/);
  assert.throws(() => f.store.replaceScan({ scanId: 8, policy, candidates: rows }), /stale/);
  assert.throws(() => f.store.replaceScan({ scanId: 10, policy, candidates: rows, extra: true }), /invalid scan observation/);
  assert.throws(() => f.store.replaceScan({ scanId: 9, policy, candidates: rows }), /stale/);
  const next = f.store.replaceScan({ scanId: 11, policy, candidates: rows });
  assert.equal(next.scanId, 11);
  assert.equal((await f.store.prepareReview({ scanId: 11, selectedIds: [next.rows[0].id] })).scanId, 11);
});

test('malformed, inherited, accessor and nonenumerable IDs cannot poison the scan high-water mark', () => {
  const f = fixture(); let accessed = false;
  for (const value of [null, {}, { scanId: Infinity }, { scanId: Number.MAX_SAFE_INTEGER + 1 }, { scanId: '1000' }, Object.create({ scanId: 999 }), { get scanId() { accessed = true; return 999; } }, Object.defineProperty({}, 'scanId', { value: 999 })]) {
    assert.throws(() => f.store.replaceScan(value), /invalid or stale scan/);
  }
  assert.equal(accessed, false);
  assert.equal(f.store.replaceScan({ scanId: 4, policy, candidates: rows }).scanId, 4);
});

test('selection change, close or cancel discard pending preparation explicitly; token cancel only after review exists', async () => {
  for (const action of ['selection change', 'close', 'cancel']) {
    const f = fixture(); const old = await f.prepare([f.ids[0]]);
    const pending = f.prepare([f.ids[1]]);
    assert.equal(f.store.cancelReview({ token: old.token }), false, `${action}: no active review token while preparing`);
    f.store.discardReview();
    await assert.rejects(pending, /changed/, action);
    assert.throws(() => f.acknowledge(old), /absent/);
    const fresh = await f.prepare([f.ids[2]]);
    assert.equal(f.store.cancelReview({ token: fresh.token }), true);
  }
});
