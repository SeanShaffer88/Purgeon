// The typed registry, service and elevation operations the core now calls
// (registry.js), exercised against the in-memory fixture at the same
// boundary the native commands expose.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { setSys } from '../src/backend/sys.js';
import * as registry from '../src/backend/registry.js';
import { registryFixture } from './registry-fixture.js';

const KEY = 'HKCU\\Software\\TypedOpsFixture';

function host(t) {
  const fixture = registryFixture();
  setSys({ info: { dataDir: 'C:\\TypedOpsFixture', env: {} }, ...fixture.sys });
  t.after(() => setSys({ info: { dataDir: '', env: {} } }));
  return fixture;
}

test('typed writes and queries round-trip in the core text forms', async (t) => {
  host(t);
  assert.equal((await registry.queryKey(KEY)).ok, false);
  assert.match((await registry.queryKey(KEY)).stderr, /unable to find/i);
  assert.equal(await registry.queryValues(KEY), null);

  assert.equal((await registry.setValue(KEY, 'Name', 'REG_SZ', 'Purgeon')).ok, true);
  assert.equal((await registry.setValue(KEY, 'Count', 'REG_DWORD', '-1')).ok, true);
  assert.equal((await registry.setValue(KEY, 'Big', 'REG_QWORD', '18446744073709551615')).ok, true);
  assert.equal((await registry.setValue(KEY, 'Blob', 'REG_BINARY', '00abff')).ok, true);
  assert.equal((await registry.setValue(KEY, 'List', 'REG_MULTI_SZ', 'one\\0two')).ok, true);
  assert.equal((await registry.setValue(KEY, null, 'REG_SZ', 'default text')).ok, true);

  const rows = await registry.queryValues(KEY);
  const byName = Object.fromEntries(rows.map((r) => [r.name, r]));
  assert.deepEqual(byName.Name, { name: 'Name', valueKind: 'String', data: 'Purgeon' });
  assert.deepEqual(byName.Count, { name: 'Count', valueKind: 'DWord', data: '-1' });
  assert.deepEqual(byName.Big, { name: 'Big', valueKind: 'QWord', data: '18446744073709551615' });
  assert.deepEqual(byName.Blob, { name: 'Blob', valueKind: 'Binary', data: '00abff' });
  assert.deepEqual(byName.List, { name: 'List', valueKind: 'MultiString', data: 'one\\0two' });
  assert.deepEqual(byName[''], { name: '', valueKind: 'String', data: 'default text' });

  const named = await registry.queryValues(KEY, ['Count', 'Missing', 'Name']);
  assert.deepEqual(named.map((r) => r.name), ['Count', 'Name'], 'named queries keep request order and skip absent values');

  assert.equal((await registry.deleteValue(KEY, 'Count')).ok, true);
  const missing = await registry.deleteValue(KEY, 'Count');
  assert.equal(missing.ok, false);
  assert.match(missing.stderr, /unable to find/i, 'a missing value reports the reg.exe not-found text');

  assert.equal((await registry.createKey(`${KEY}\\Child`)).ok, true);
  assert.equal((await registry.queryKey(`${KEY}\\Child`)).ok, true);
  assert.equal((await registry.deleteKey(KEY)).ok, true);
  assert.equal((await registry.queryKey(`${KEY}\\Child`)).ok, false, 'key deletion removes the whole tree');
  assert.equal((await registry.deleteKey(KEY)).ok, false);
});

test('typed export and import round-trip through a .reg file', async (t) => {
  host(t);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'purgeon-typed-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, 'export.reg');
  await registry.setValue(KEY, 'Name', 'REG_SZ', 'va"l\\ue');
  await registry.setValue(KEY, 'Count', 'REG_DWORD', '42');
  await registry.setValue(`${KEY}\\Child`, 'List', 'REG_MULTI_SZ', 'one\\0two');
  assert.equal((await registry.exportKey(KEY, file)).ok, true);
  const text = fs.readFileSync(file, 'utf8');
  assert.match(text, /^Windows Registry Editor Version 5\.00/);
  assert.match(text, /"Count"=dword:0000002a/);

  assert.equal((await registry.deleteKey(KEY)).ok, true);
  assert.equal((await registry.queryKey(KEY)).ok, false);
  assert.equal((await registry.importKey(KEY, file)).ok, true);
  const rows = await registry.queryValues(KEY);
  assert.deepEqual(Object.fromEntries(rows.map((r) => [r.name, r.data])), { Name: 'va"l\\ue', Count: '42' });
  const child = await registry.queryValues(`${KEY}\\Child`);
  assert.deepEqual(child, [{ name: 'List', valueKind: 'MultiString', data: 'one\\0two' }]);

  const missing = await registry.exportKey('HKCU\\Software\\NoSuchTypedKey', file);
  assert.equal(missing.ok, false);
  assert.match(missing.stderr, /unable to find/i);
});

test('service config and admin check use the typed boundary', async (t) => {
  const fixture = host(t);
  fixture.services.set('FixtureSvc', 'demand');
  assert.equal((await registry.setServiceStartMode('FixtureSvc', 'delayed-auto')).ok, true);
  assert.equal(fixture.services.get('FixtureSvc'), 'delayed-auto');
  const missing = await registry.setServiceStartMode('NoSuchService', 'auto');
  assert.equal(missing.ok, false);
  assert.match(missing.out, /1060/, 'a missing service reports the SCM error in the execFile shape');
  assert.equal((await registry.deleteService('FixtureSvc')).ok, true);
  assert.equal(fixture.services.has('FixtureSvc'), false);
  assert.equal(await registry.adminCheck(), false, 'the fixture is never elevated');
});
