import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseSnapshot, compareSnapshots, compareSnapshotTexts } from '../src/backend/disk-growth.js';

const snap = (folders, extra = {}) => JSON.stringify({
  complete: true, created_at: '2026-12-01T09:00:00+00:00', errors: 0, file_count: 3,
  folders, root: '/example/Data', schema_version: 2, tool: 'purgeondiskgrowth',
  total_bytes: folders['.'], version: '1.1.0', ...extra,
});

// The shipped PurgeonDiskGrowth examples: games grows, docs stays equal.
const before = snap({ '.': 1000, docs: 400, games: 600 });
const after = snap({ '.': 1600, docs: 400, games: 1200 }, { created_at: '2026-12-08T09:00:00+00:00', file_count: 4 });

test('ranks folders by growth, biggest first, with totals and dates', () => {
  const report = compareSnapshotTexts(before, after);
  assert.equal(report.root, '/example/Data');
  assert.equal(report.oldCreatedAt, '2026-12-01T09:00:00+00:00');
  assert.equal(report.newCreatedAt, '2026-12-08T09:00:00+00:00');
  assert.equal(report.totalDeltaBytes, 600);
  assert.deepEqual(report.rows.map((r) => r.folder), ['games', 'docs']);
  assert.deepEqual(report.rows[0], { folder: 'games', oldBytes: 600, newBytes: 1200, deltaBytes: 600, percent: 100 });
  assert.equal(report.rows[1].deltaBytes, 0);
});

test('an incomplete scan on either side is refused and never ranked', () => {
  const incomplete = snap({ '.': 1000, docs: 400, games: 600 }, { complete: false, errors: 2 });
  assert.throws(() => compareSnapshotTexts(incomplete, after), /incomplete/);
  assert.throws(() => compareSnapshotTexts(before, incomplete), /incomplete/);
  assert.throws(() => parseSnapshot(snap({ '.': 5 }, { complete: true, errors: 1 })), /incomplete/);
});

test('a wrong schema or a wrong tool is refused', () => {
  assert.throws(() => compareSnapshotTexts(snap({ '.': 5 }, { schema_version: 1 }), after), /cannot verify growth/);
  assert.throws(() => parseSnapshot(snap({ '.': 5 }, { tool: 'other' })), /not a PurgeonDiskGrowth snapshot/);
  assert.throws(() => parseSnapshot('not json'), /not a PurgeonDiskGrowth snapshot/);
  assert.throws(() => parseSnapshot(snap({ '.': 5, games: 9 }, { total_bytes: 99 })), /not a PurgeonDiskGrowth snapshot/);
});

test('snapshots of different roots are refused', () => {
  const other = snap({ '.': 1600, docs: 400, games: 1200 }, { root: '/example/Other' });
  assert.throws(() => compareSnapshotTexts(before, other), /same folder/);
});

test('a folder present in only one snapshot counts the missing side as zero', () => {
  const grown = snap({ '.': 2000, docs: 400, games: 1200, video: 400 }, { created_at: '2026-12-08T09:00:00+00:00' });
  const report = compareSnapshotTexts(before, grown);
  const video = report.rows.find((r) => r.folder === 'video');
  assert.deepEqual(video, { folder: 'video', oldBytes: 0, newBytes: 400, deltaBytes: 400, percent: null });
  const shrunk = snap({ '.': 400, docs: 400 }, { created_at: '2026-12-08T09:00:00+00:00' });
  const removed = compareSnapshotTexts(before, shrunk).rows.find((r) => r.folder === 'games');
  assert.deepEqual(removed, { folder: 'games', oldBytes: 600, newBytes: 0, deltaBytes: -600, percent: -100 });
});

test('folders that shrank sort below folders that grew', () => {
  const mixed = snap({ '.': 1500, docs: 100, games: 1400 }, { created_at: '2026-12-08T09:00:00+00:00' });
  const report = compareSnapshotTexts(before, mixed);
  assert.deepEqual(report.rows.map((r) => [r.folder, r.deltaBytes]), [['games', 800], ['docs', -300]]);
});

test('equal snapshots report no change', () => {
  const report = compareSnapshotTexts(before, before);
  assert.equal(report.totalDeltaBytes, 0);
  assert.ok(report.rows.every((r) => r.deltaBytes === 0 && r.percent === 0));
});

test('nested paths are not direct folders, and root files have their own delta', () => {
  const a = snap({ '.': 1000, games: 600, 'games/saves': 250, docs: 400 });
  const b = snap({ '.': 1300, games: 600, 'games/saves': 250, docs: 400 }, { created_at: '2026-12-08T09:00:00+00:00' });
  const report = compareSnapshots(parseSnapshot(a), parseSnapshot(b));
  assert.deepEqual(report.rows.map((r) => r.folder), ['docs', 'games']);
  assert.equal(report.rootFilesDeltaBytes, 300);
});

test('ordinary folder names never resolve to inherited JavaScript properties', () => {
  const old = snap({ '.': 5, constructor: 5 });
  const next = snap({ '.': 12, ['__proto__']: 9, toString: 3 });
  const report = compareSnapshotTexts(old, next);
  assert.deepEqual(report.rows, [
    { folder: '__proto__', oldBytes: 0, newBytes: 9, deltaBytes: 9, percent: null },
    { folder: 'toString', oldBytes: 0, newBytes: 3, deltaBytes: 3, percent: null },
    { folder: 'constructor', oldBytes: 5, newBytes: 0, deltaBytes: -5, percent: -100 },
  ]);
});
