import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { removalOutcome } from '../src/removal-outcome.js';
const removed = { ok: true, detail: 'Moved to Recycle Bin; exact recovery copy recorded' };
const uncertain = { ok: true, uncertain: true, detail: 'Moved to Recycle Bin; exact recovery copy could not be confirmed' };
const failed = { ok: false, detail: 'Failed' };
const alreadyGone = { ok: true, detail: 'Already gone' };
test('confirmed outcomes allow completion, but no guarantee of recovery', () => {
  const p = removalOutcome({ results: [removed, alreadyGone], backupId: 'synthetic' });
  assert.equal(p.complete, true); assert.equal(p.attachBackup, true); assert.equal(p.offerUndo, true);
  assert.match(p.note, /depends/);
  const gone = removalOutcome({ results: [alreadyGone], backupId: null });
  assert.equal(gone.complete, true); assert.equal(gone.offerUndo, false); assert.match(gone.note, /No recovery package/);
});
test('interrupt, failed checkpoint and queue-retirement uncertainty cannot retire workflow or advertise Undo', () => {
  for (const flag of ['interrupted', 'recoveryRequired', 'queueRetirementUnconfirmed']) {
    const p = removalOutcome({ results: [removed], backupId: 'synthetic', [flag]: true });
    assert.equal(p.complete, false); assert.equal(p.attachBackup, false); assert.equal(p.offerUndo, false);
    assert.match(p.note, /review|Review/);
  }
});
test('cancelled, failed, or uncertain result keeps parent task open; never display false recovery success', () => {
  const cancelled = removalOutcome({ results: [removed], backupId: 'synthetic', cancelled: true });
  assert.equal(cancelled.complete, false); assert.match(cancelled.note, /cancelled/);
  const partial = removalOutcome({ results: [removed, failed], backupId: 'synthetic' });
  assert.equal(partial.complete, false); assert.equal(partial.offerUndo, true);
  const unknown = removalOutcome({ results: [removed, uncertain], backupId: 'synthetic' });
  assert.equal(unknown.complete, false); assert.equal(unknown.offerUndo, false); assert.equal(unknown.attachBackup, false); assert.match(unknown.note, /could not be confirmed/);
  assert.equal(removalOutcome({ results: [], backupId: null }).complete, false);
  assert.throws(() => removalOutcome({}), /review recovery records/);
  assert.throws(() => removalOutcome({results: [removed], interrupted: 'true'}), /review recovery records/);
  assert.throws(() => removalOutcome({results: [null]}), /review recovery records/);
});


test('actual App removal handler does not offer Undo or retire workflow after interrupted response', async () => {
  const source = readFileSync(new URL('../src/App.jsx', import.meta.url), 'utf8');
  const start = source.indexOf('const removeWithBackup = ');
  const end = source.indexOf('  const showLeftovers', start);
  assert.ok(start >= 0 && end > start);
  for (const response of [
    { results: [removed], backupId: 'synthetic', interrupted: true },
    { results: [removed, uncertain], backupId: 'synthetic' },
    { results: [removed], backupId: 'synthetic' }
  ]) {
    const calls = [], modals = [];
    const dependencies = {
      api: { invoke: async (channel) => { calls.push(channel); return channel === 'items:remove' ? response : undefined; } },
      setModal: modal => modals.push(modal), tx: text => text, setBusy: () => {},
      setError: error => { throw new Error(error); }, load: () => {}, undoRemoval: () => { throw new Error('No actual Undo'); }, removalOutcome
    };
    const handler = Function(...Object.keys(dependencies), `${source.slice(start,end)} return removeWithBackup;`)(...Object.values(dependencies));
    const result = await handler('Synthetic', [{}], null, ['owner']);
    const report = modals.at(-1);
    assert.equal(report.type, 'results');
    assert.equal(result, !response.interrupted && response.results.length === 1);
    assert.equal(typeof report.onUndo === 'function', result);
    assert.equal(calls.includes('archive:attachBackup'), result);
  }
  assert.match(source, /if \(!\(await removeWithBackup\(`Junk files/);
});
