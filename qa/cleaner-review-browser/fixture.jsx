import React, { useState } from 'react';
import { createRoot } from 'react-dom/client';
import { __handlers } from '../../packages/purgeon-core/src/internal/api.js';
import { setSys } from '../../packages/purgeon-core/src/internal/sys.js';
import { junkScanFixture } from '../../test/junk-scan-fixture.js';

// Entirely synthetic Windows-looking metadata. No filesystem/system host exists.
const base = 'C:\\CleanerBrowserFixture\\Local', temp = `${base}\\Temp`;
const paths = Array.from({ length: 45 }, (_, i) => `${temp}\\${String(i).padStart(3, '0')}_${i === 0 ? 'longsegment'.repeat(19) : 'fixture'}.tmp`);
const files = paths.map((path, i) => ({ path, dir: false, bytes: i + 1, newest: Date.now() - 4 * 86400000 }));
const calls = [], denied = []; let nativeScans = 0, held = null, pending = null;
const scanHost = junkScanFixture(async root => {
  nativeScans++;
  if (root === temp) return files.map(row => ({ ...row }));
  if (root.endsWith('CrashDumps')) return { status: 'partial', reason: 'entryReadFailed', visited: 1, entries: [] };
  if (root.endsWith('D3DSCache')) return { status: 'failed', reason: 'accessDenied', visited: 0, entries: [] };
  return { status: 'missing', reason: 'missingRoot', visited: 0, entries: [] };
});
function policyRoot(local = base) {
  setSys({ info: { env: { LOCALAPPDATA: local, APPDATA: 'C:\\CleanerBrowserFixture\\Roaming', ProgramData: 'C:\\CleanerBrowserFixture\\ProgramData', SystemRoot: 'C:\\Windows' }, dataDir: 'C:\\CleanerBrowserFixture\\Data' }, ...scanHost });
}
policyRoot();
const allowed = new Set(['junk:scan', 'junk:scanCancel', 'junk:scanSystem', 'junk:reviewInventory', 'junk:reviewPrepare', 'junk:reviewAcknowledge', 'junk:reviewDiscard', 'junk:reviewCancel']);
window.api = Object.freeze({ invoke: async (channel, arg) => {
  if (!allowed.has(channel)) { denied.push(channel); throw new Error('Synthetic fixture refuses every unreviewed operation'); }
  calls.push(channel);
  const result = await __handlers[channel](arg);
  if (held === channel) {
    held = null;
    await new Promise(resolve => { pending = { channel, resolve }; });
  }
  return result;
} });
window.__cleanerFixture = Object.freeze({
  stats: () => ({ calls: [...calls], denied: [...denied], nativeScans, pending: pending?.channel ?? null }),
  holdNext(channel) { if (pending || held || !['junk:reviewPrepare','junk:reviewAcknowledge','junk:reviewInventory'].includes(channel)) throw new Error('Invalid fixture hold'); held = channel; },
  release() { if (!pending) throw new Error('No held fixture reply'); const old = pending; pending = null; old.resolve(); },
  changePolicy() { policyRoot('C:\\CleanerBrowserFixture\\Changed'); },
  restorePolicy() { policyRoot(); },
});
const { JunkView } = await import('../../src/junk.jsx');
function Fixture() {
  const [filter, setFilter] = useState('');
  const [status, setStatus] = useState('');
  const [error, setError] = useState('');
  return <main style={{ height: '100%', overflow: 'auto', padding: 12 }}>
    <h1>Cleaner synthetic review fixture</h1>
    <label htmlFor="fixture-category-filter">Filter categories</label>{' '}
    <input id="fixture-category-filter" value={filter} onChange={event => setFilter(event.target.value)} />
    <JunkView filter={filter} admin={false} onError={setError} onStatus={setStatus} onClean={() => { denied.push('onClean'); throw new Error('Fixture never cleans'); }} />
    <p role="status">{status}</p>{error && <p role="alert">{error}</p>}
  </main>;
}
createRoot(document.getElementById('root')).render(<Fixture />);
