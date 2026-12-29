import { junkScanFixture } from './junk-scan-fixture.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { setSys } from '../src/backend/sys.js';
import { isJunkPath, scan, cleanupItems, checkJunkItem, scanSystem, cleanSystem } from '../src/backend/junk.js';

const root = 'C:\\SyntheticPurgeon';
const local = `${root}\\Local`;
const temp = `${local}\\Temp`;
const cache = `${local}\\Google\\Chrome\\User Data\\Default\\Cache`;
const profile = `${local}\\Google\\Chrome\\User Data\\Default`;
const old = Date.now() - 3 * 86400000;
let systemCalls = 0;
const item = (p, dir = false) => ({ path: p, dir, bytes: 10, newest: old });
const entries = new Map([[temp, [item(`${temp}\\old.tmp`), item(`${temp}\\folder`, true)]], [cache, [item(`${cache}\\data_0`), item(`${cache}\\Login Data`)]], [profile, [item(`${profile}\\Login Data`), item(`${profile}\\Web Data`)]]]);
setSys({ info: { dataDir: `${root}\\PurgeonData`, env: { TEMP: `${root}\\Documents`, LOCALAPPDATA: local, SystemRoot: 'C:\\Windows', USERPROFILE: root } }, ...junkScanFixture(async p => entries.get(p) || []), readDir: async p => (entries.get(p) || []).map(e => ({ name: e.path.split('\\').pop(), file: !e.dir, dir: e.dir, link: false })), stat: async () => ({ dir: false, size: 10, modified: old }), runPS: async () => { systemCalls++; throw new Error('unexpected command'); }, exec: async () => { systemCalls++; throw new Error('unexpected command'); } });

test('cleaner path admission is exact, rejects sensitive data and aliases', () => {
  assert.equal(isJunkPath(`${temp}\\old.tmp`), true);
  assert.equal(isJunkPath(`${cache}\\data_0`), true);
  for (const p of [`${root}\\Documents\\work.tmp`, `${temp}\\folder\\nested.tmp`, `${profile}\\Login Data`, `${profile}\\Web Data`, `${cache}\\Login Data`, `${local}\\Packages\\Example_0123456789abc`, `${local}\\Microsoft\\Windows\\Explorer\\not-cache.db`, 'C:\\Windows\\Temp\\old.tmp', 'C:\\Windows\\MEMORY.DMP', `${temp}\\x.tmp.`, `${temp}\\short~1.tmp`, `${temp}\\.\\x.tmp`, `${temp}\\x.tmp:stream`]) assert.equal(isJunkPath(p), false, p);
});

test('scan and cleanup selection keep browser privacy, whole folders and retained AppData unavailable', async () => {
  const categories = await scan();
  for (const id of ['chrome-cookies', 'edge-cookies', 'firefox-cookies', 'appdata']) {
    const category = categories.find(c => c.id === id);
    assert.equal(category.unavailable, true, id);
    assert.deepEqual(category.items, [], id);
  }
  assert.deepEqual(categories.find(c => c.id === 'usertemp').items.map(i => i.path), [`${temp}\\old.tmp`]);
  assert.deepEqual(categories.find(c => c.id === 'chrome-cache').items.map(i => i.path), [`${cache}\\data_0`]);
  assert.deepEqual(cleanupItems(categories).map(i => i.path), [`${temp}\\old.tmp`, `${cache}\\data_0`]);
});

test('fresh admission rejects forged directories and sensitive names even with an eligible looking stat', async () => {
  const categories = await scan();
  const valid = cleanupItems(categories).find(i => i.path === `${temp}\\old.tmp`);
  assert.ok(valid);
  assert.equal((await checkJunkItem(valid)).ok, true);
  assert.equal((await checkJunkItem({ path: valid.path, dir: false })).ok, false);
  const previous = valid;
  await scan();
  assert.equal((await checkJunkItem(previous)).ok, false);
  assert.equal((await checkJunkItem({ path: `${temp}\\old.tmp`, dir: true })).ok, false);
  assert.equal((await checkJunkItem({ path: `${profile}\\Login Data`, dir: false })).ok, false);
  assert.equal((await checkJunkItem({ path: `${local}\\Packages\\SomeFamily_0123456789abc`, dir: false })).ok, false);
  assert.equal((await checkJunkItem({ path: `${temp}\\old.tmp`, dir: false }, old + 1000)).ok, false);
});

test('permanent Windows cleanup returns unavailable for every legacy ID without a system call', async () => {
  const categories = await scanSystem();
  assert.equal(categories.length, 5);
  assert.ok(categories.every(c => c.unavailable && !c.present && c.bytes === null));
  const result = await cleanSystem(categories.map(c => c.id));
  assert.equal(result.length, 5);
  assert.ok(result.every(c => !c.ok && c.freed === 0 && c.detail.includes('Unavailable')));
  assert.equal(systemCalls, 0);
});