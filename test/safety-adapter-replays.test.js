import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setSys } from '../src/backend/sys.js';
import { execFile } from '../packages/purgeon-core/src/internal/shell.js';
import * as monitor from '../src/backend/monitor.js';

test('generic exec adapter preserves error text without running a program', async () => {
  const calls = [];
  let result = { ok: true, stdout: 'result', stderr: 'ignored when successful' };
  setSys({
    exec: async (...args) => { calls.push(args); return result; },
  });
  assert.deepEqual(await execFile('synthetic.exe', ['argument with spaces']), { ok: true, out: 'result' });
  result = { ok: false, stdout: 'partial', stderr: ': refused' };
  assert.deepEqual(await execFile('synthetic.exe', ['argument with spaces']), { ok: false, out: 'partial: refused' });
  result = { ok: false };
  assert.deepEqual(await execFile('synthetic.exe', []), { ok: false, out: '' });
  assert.deepEqual(calls, [
    ['synthetic.exe', ['argument with spaces']],
    ['synthetic.exe', ['argument with spaces']],
    ['synthetic.exe', []],
  ]);
});

test('monitor progress distinguishes a missing session, stale tracking and unavailable counts', async () => {
  const started = '2026-01-01T00:00:00.000Z';
  const installer = 'C:\\Synthetic\\setup.exe';
  let session;
  let running = false;
  let peekMode = 'ok';
  const effects = [];
  setSys({
    makeDir: async () => {},
    exists: async () => session !== undefined,
    readText: async () => JSON.stringify(session),
    trackRunning: async () => running,
    trackPeek: async () => {
      if (peekMode === 'fail') throw Error('unavailable');
      return { processes: 3, events: 42 };
    },
    trackLaunch: async (file) => { effects.push(['tracked', file]); return 'tracked'; },
  });
  await monitor.setRoot('C:\\SyntheticMonitor');
  assert.equal(await monitor.poll(), null);
  session = { started, installer, live: false, attached: true, name: 'Fixture' };
  assert.deepEqual(await monitor.poll(), { started, live: false });
  assert.deepEqual(await monitor.status(), { started, installer, name: 'Fixture', attached: true, live: false });
  session.live = true;
  assert.deepEqual(await monitor.poll(), { started, live: false });
  running = true;
  assert.deepEqual(await monitor.poll(), { started, live: true, processes: 3, events: 42 });
  peekMode = 'fail';
  assert.deepEqual(await monitor.poll(), { started, live: true, processes: null, events: null });
  assert.equal(await monitor.launch(installer, () => { throw Error('Unexpected fallback'); }), 'tracked');
  running = false;
  assert.equal(await monitor.launch(installer, async (file) => { effects.push(['fallback', file]); return 'fallback'; }), 'fallback');
  assert.deepEqual(effects, [['tracked', installer], ['fallback', installer]]);
});

test('Cleaner and typed registry command boundaries preserve IDs, parameters and recovery-token absence', async (t) => {
  const { createTauriSys } = await import('../src/backend/tauri-sys.js');
  for (const key of ['window', '__APP_VERSION__']) {
    const previous = Object.getOwnPropertyDescriptor(globalThis, key);
    t.after(() => {
      if (previous) Object.defineProperty(globalThis, key, previous);
      else delete globalThis[key];
    });
  }
  const calls = [];
  const reply = { status: 'synthetic-refusal' };
  globalThis.__APP_VERSION__ = '1.8.0';
  globalThis.window = {
    __TAURI_INTERNALS__: {
      async invoke(command, args) {
        calls.push([command, args]);
        if (command === 'sys_info') return { env: {} };
        return reply;
      },
    },
  };
  const adapter = await createTauriSys();
  const root = 'C:\\Synthetic\\Temp';
  const request = { action: 'setValue', key: 'HKCU\\Software\\Synthetic', name: 'fixture', valueType: 'REG_SZ', data: 'value' };
  assert.equal(await adapter.registryQuery({ key: request.key, names: [] }), reply);
  assert.equal(await adapter.prepareRegistryWrite(request), reply);
  assert.equal(await adapter.executeRegistryWrite('synthetic-plan'), reply);
  assert.equal(await adapter.executeRegistryWrite('synthetic-plan', 'synthetic-lease'), reply);
  assert.equal(await adapter.prepareRegistryExport({ key: request.key, file: root + '\\fixture.reg' }), reply);
  assert.equal(await adapter.executeRegistryExport('synthetic-export'), reply);
  assert.equal(await adapter.prepareRegistryImport({ key: request.key, file: root + '\\fixture.reg' }), reply);
  assert.equal(await adapter.executeRegistryImport('synthetic-import'), reply);
  assert.equal(await adapter.executeRegistryImport('synthetic-import', 'synthetic-lease'), reply);
  assert.equal(await adapter.prepareServiceConfig({ name: 'SyntheticService', action: 'setStartMode', mode: 'demand' }), reply);
  assert.equal(await adapter.executeServiceConfig('synthetic-service'), reply);
  assert.equal(await adapter.executeServiceConfig('synthetic-service', 'synthetic-lease'), reply);
  assert.equal(await adapter.adminCheck(), reply);
  assert.equal(await adapter.beginScans(), reply);
  assert.equal(await adapter.listJunk(root, 100, 3, 42), reply);
  assert.equal(await adapter.cancelScans(3), reply);
  assert.equal(await adapter.finishScans(3), reply);
  assert.deepEqual(calls, [
    ['sys_info', {}],
    ['registry_query', { request: { key: request.key, names: [] } }],
    ['prepare_registry_write', { request }],
    ['execute_registry_write', { planId: 'synthetic-plan', recoveryToken: null }],
    ['execute_registry_write', { planId: 'synthetic-plan', recoveryToken: 'synthetic-lease' }],
    ['prepare_registry_export', { request: { key: request.key, file: root + '\\fixture.reg' } }],
    ['execute_registry_export', { planId: 'synthetic-export' }],
    ['prepare_registry_import', { request: { key: request.key, file: root + '\\fixture.reg' } }],
    ['execute_registry_import', { planId: 'synthetic-import', recoveryToken: null }],
    ['execute_registry_import', { planId: 'synthetic-import', recoveryToken: 'synthetic-lease' }],
    ['prepare_service_config', { request: { name: 'SyntheticService', action: 'setStartMode', mode: 'demand' } }],
    ['execute_service_config', { planId: 'synthetic-service', recoveryToken: null }],
    ['execute_service_config', { planId: 'synthetic-service', recoveryToken: 'synthetic-lease' }],
    ['admin_check', {}],
    ['begin_scans', {}],
    ['list_junk', { root, maxMs: 100, scanId: 3, maxEntries: 42 }],
    ['cancel_scans', { scanId: 3 }],
    ['finish_scans', { scanId: 3 }],
  ]);
});
