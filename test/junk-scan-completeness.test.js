import test from 'node:test';
import assert from 'node:assert/strict';
import { setSys } from '../src/backend/sys.js';
import { scan, cleanupItems, checkJunkItem, validateRootScan, scanIncomplete } from '../src/backend/junk.js';
import { junkScanFixture } from './junk-scan-fixture.js';

const local = 'C:\\CleanerFixture\\Local';
const temp = local + '\\Temp';
const old = Date.now() - 3 * 86400000;
const leaf = { path: temp + '\\valid.tmp', dir: false, bytes: 123, newest: old };
const selected = { categoryIds: ['usertemp'] };
const rootResult = (status, reason, entries = [], visited = entries.length) => ({ schema: 1, root: temp, scanId: 7, status, reason, visited, entries });
function fixture(reader) {
  setSys({
    info: { env: { LOCALAPPDATA: local, APPDATA: 'C:\\CleanerFixture\\Roaming', TEMP: temp, ProgramData: 'C:\\CleanerFixture\\ProgramData', SystemRoot: 'C:\\Windows' }, dataDir: 'C:\\CleanerFixture\\Data' },
    ...junkScanFixture(async root => { assert.equal(root, temp, 'only synthetic root is allowed'); return reader(root); }),
  });
}

test('strict typed response rejects legacy vectors, wrong root/id and impossible states', () => {
  for (const bad of [
    [], { ...rootResult('complete', null, [leaf]), scanId: 8 },
    { ...rootResult('complete', null, [leaf]), root: local },
    rootResult('missing', 'accessDenied'),
    rootResult('partial', 'entryBudget', [leaf]),
    rootResult('complete', null, [{ ...leaf, dir: true }]),
    rootResult('complete', null, [{ ...leaf, path: local + '\\outside.tmp' }]),
    rootResult('complete', null, [leaf, { ...leaf, path: leaf.path.toUpperCase() }]),
    rootResult('complete', null, [{ ...leaf, newest: 1.5 }]),
    { ...rootResult('complete', null, [leaf]), extra: true },
  ]) {
    const result = validateRootScan(bad, temp, 7);
    assert.equal(result.status, 'failed');
    assert.deepEqual(result.entries, []);
  }
  assert.equal(validateRootScan(rootResult('complete', null, [leaf]), temp, 7).status, 'complete');
  assert.equal(validateRootScan(rootResult('missing', 'missingRoot'), temp, 7).status, 'missing');
});

test('partial, failed, canceled and missing categories cannot make cleanup candidates', async () => {
  for (const [status, reason] of [['partial', 'entryBudget'], ['failed', 'accessDenied'], ['canceled', 'canceled'], ['missing', 'missingRoot']]) {
    fixture(() => ({ status, reason, visited: 0, entries: [] }));
    const cats = await scan(Date.now(), selected);
    assert.equal(cats[0].status, status);
    assert.equal(cats[0].bytes, null);
    assert.equal(scanIncomplete(cats[0]), status !== 'missing');
    assert.deepEqual(cleanupItems(cats), []);
    assert.equal((await checkJunkItem({ ...leaf, scanId: cats[0].scanId })).ok, false);
  }
  fixture(() => []);
  const empty = (await scan(Date.now(), selected))[0];
  assert.equal(empty.status, 'complete');
  assert.equal(empty.bytes, 0);
});

test('exact current membership is necessary and fresh changed metadata refuses', async () => {
  let currentLeaf = leaf;
  fixture(() => [currentLeaf]);
  const result = await scan(Date.now(), selected);
  const item = cleanupItems(result)[0];
  assert.equal((await checkJunkItem(item)).ok, true);
  assert.equal((await checkJunkItem({ ...item, bytes: 1 })).ok, false);
  currentLeaf = { ...leaf, newest: old + 500 };
  assert.equal((await checkJunkItem(item)).ok, false);
  await scan(Date.now(), selected);
  assert.equal((await checkJunkItem(item)).ok, false);
  assert.deepEqual(cleanupItems(result), []);
});

test('superseding a deferred scan invalidates older generation without selecting it', async () => {
  let entered, release;
  const enteredPromise = new Promise(resolve => { entered = resolve; });
  const wait = new Promise(resolve => { release = resolve; });
  let reads = 0;
  fixture(async () => {
    if (++reads === 1) { entered(); await wait; }
    return [leaf];
  });
  const first = scan(Date.now(), selected);
  await enteredPromise;
  const second = scan(Date.now(), selected);
  release();
  const a = await first;
  const b = await second;
  assert.equal(a[0].status, 'canceled');
  assert.deepEqual(cleanupItems(a), []);
  assert.equal(b[0].status, 'complete');
  assert.equal(cleanupItems(b).length, 1);
});

test('cancel before native token completes never reads a folder', async () => {
  let begin, called = 0, cancelToken, finishToken;
  const wait = new Promise(resolve => { begin = resolve; });
  let canceled = false;
  setSys({
    info: { env: { LOCALAPPDATA: local }, dataDir: 'C:\\CleanerFixture\\Data' },
    beginScans: () => wait,
    listJunk: async () => { called++; throw new Error('must not read'); },
    cancelScans: async id => { cancelToken = id; return true; },
    finishScans: async id => { finishToken = id; return true; },
  });
  const run = scan(Date.now(), { ...selected, shouldStop: () => canceled });
  await Promise.resolve();
  canceled = true;
  begin(777);
  const cats = await run;
  assert.equal(cats[0].status, 'canceled');
  assert.equal(called, 0);
  assert.equal(cancelToken, 777);
  assert.equal(finishToken, 777);
});
