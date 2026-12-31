import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { rolldown } from 'rolldown';
import React from 'react';
import * as jsxRuntime from 'react/jsx-runtime';
import { renderToStaticMarkup } from 'react-dom/server';
import { createCleanerReviewController } from '../src/cleaner-review-controller.js';
import { createCleanerReviewStore, REVIEW_LIMITS } from '../packages/purgeon-core/src/internal/cleaner-review-plan.js';

// Same inert actual-React rendering approach as audit-ui-render.test.js.
// Only the new JSX is compiled; no production backend or window.api exists.
const entry = 'fixture:cleaner-review-panel.jsx';
const bundle = await rolldown({ input: entry, transform: { jsx: 'react-jsx' }, plugins: [{
  name: 'cleaner-review-fixture',
  resolveId(id) { return id === entry ? id : { id, external: true }; },
  load(id) { if (id === entry) return readFileSync(new URL('../src/cleaner-review-panel.jsx', import.meta.url), 'utf8'); },
}] });
let output;
try { output = (await bundle.generate({ format: 'cjs' })).output[0].code; } finally { await bundle.close(); }
const module = { exports: {} };
Function('require', 'module', 'exports', 'window', output)(id => {
  if (id === 'react') return React;
  if (id === 'react/jsx-runtime') return jsxRuntime;
  if (id.endsWith('/cleaner-review-plan.js')) return { REVIEW_LIMITS };
  throw new Error(`Unexpected fixture dependency ${id}`);
}, module, module.exports, { api: { invoke() { throw new Error('No native operation'); } } });
const render = (controller, translate) => renderToStaticMarkup(React.createElement(module.exports.CleanerReviewPanel, { controller, translate }));
function fixture(count = 22) {
  const policy = { ruleRevision: 'a'.repeat(64), exclusionRevision: 'b'.repeat(64) };
  const store = createCleanerReviewStore({ policy, now: () => 10 });
  const scan = store.replaceScan({ scanId: 1, policy, candidates: Array.from({ length: count }, (_, i) => ({ categoryId: 'usertemp', path: `C:\\Fixture\\${String(i).padStart(3, '0')}&.tmp`, bytes: i + 1, newest: 1 })) });
  const controller = createCleanerReviewController({ store, scan, now: () => 10, schedule: () => 1, unschedule: () => {} });
  return { controller, scan };
}
const buttonDisabled = (html, label) => new RegExp(`<button[^>]*disabled=""[^>]*>${label}</button>`).test(html);
test('actual review markup begins empty, labels checkbox and filter, uses text paths and bounded paging', () => {
  const f = fixture(); const html = render(f.controller);
  assert.match(html, /Review only\. Cleanup is unavailable/);
  assert.match(html, /Logical size means file length, not the disk space you would recover\./);
  assert.match(html, /0 selected files/);
  assert.equal([...html.matchAll(/type="checkbox"/g)].length, 20);
  assert.doesNotMatch(html, /checked=""/);
  assert.match(html, /aria-label="Select file: C:\\Fixture\\000&amp;\.tmp"/);
  assert.match(html, /<th scope="col">Exact file path<\/th>/);
  assert.match(html, /aria-label="Candidate file pages"/);
  assert.match(html, /1–20 of 22/);
  const label = html.match(/<label for="([^"]+)">Filter candidate files<\/label>/)?.[1];
  assert.ok(label && html.includes(`id="${label}"`));
  assert.equal(buttonDisabled(html, 'Review selected files'), true);
  assert.equal(buttonDisabled(html, 'Previous page'), true);
  assert.doesNotMatch(html, /<button[^>]*>[^<]*(?:Delete|Clean files|Remove files)/i);
});
test('actual review keeps hidden selection, traverses every selected row and never enables cleanup', async () => {
  const f = fixture(); const c = f.controller;
  for (let i = 0; i < 2; i++) { c.changeCandidatePage(i); for (const row of c.getSnapshot().candidatePage.rows) c.toggle(row.id); }
  c.setFilter('021'); const filtered = render(c);
  assert.match(filtered, /22 selected files/); assert.match(filtered, /21 selected files hidden by the filter/);
  assert.equal([...filtered.matchAll(/type="checkbox"/g)].length, 1);
  await c.prepare(); const first = render(c);
  assert.match(first, /Exact selected files — all pages/); assert.match(first, /1–20 of 22/); assert.match(first, /000&amp;\.tmp/); assert.doesNotMatch(first, /021&amp;\.tmp/);
  assert.equal(buttonDisabled(first, 'Mark review complete'), true);
  assert.match(first, /Review pages opened: 1 of 2\. Open all pages to mark review complete\./);
  const progress = first.match(/<p id="([^"]+)" role="status" aria-atomic="true">Review pages opened:/)?.[1];
  const reviewButton = first.match(/<button[^>]*>Mark review complete<\/button>/)?.[0];
  assert.ok(progress && reviewButton?.includes('aria-describedby="' + progress + '"'));
  c.changeReviewPage(1); const second = render(c);
  assert.match(second, /21–22 of 22/); assert.match(second, /021&amp;\.tmp/); assert.equal(buttonDisabled(second, 'Mark review complete'), false);
  assert.match(second, /Review pages opened: 2 of 2\. Every page has been opened\. Mark the review complete when you are ready\./);
  assert.doesNotMatch(second, /<button[^>]*>[^<]*(?:Delete|Clean files|Remove files)/i);
  c.acknowledge(); assert.match(render(c), /no cleanup permission was granted/);
});
test('cancelled review actual markup offers no approval and no removal action', async () => {
  const f = fixture(1); f.controller.toggle(f.scan.rows[0].id); const pending = f.controller.prepare();
  assert.match(render(f.controller), /Preparing the exact selected-file review/);
  f.controller.cancel(); await pending;
  const html = render(f.controller); assert.match(html, /Review cancelled\. Nothing was cleaned/); assert.doesNotMatch(html, /Mark review complete|Review selected files/);
});

test('translation adapter receives only literal templates; exact values are interpolated locally and may be reordered', () => {
  const f = fixture(2); f.controller.toggle(f.scan.rows[0].id);
  const received = [];
  const html = render(f.controller, message => {
    received.push(message);
    if (message === 'Cleaner file review') return 'Fixture translation';
    if (message === '{p0}–{p1} of {p2}') return '{p2} total; {p0} through {p1}';
    if (message === 'Select file: {p0}') return '{p0} — select';
    return message;
  });
  assert.match(html, /Fixture translation/);
  assert.match(html, /2 total; 1 through 2/);
  assert.match(html, /aria-label="C:\\Fixture\\000&amp;\.tmp — select"/);
  assert.match(html, /1 selected files/);
  assert.ok(received.includes('Select file: {p0}'));
  assert.ok(received.every(message => !message.includes('C:\\Fixture') && !message.includes('000&.tmp')));
});

test('broken translation placeholders, blank/nonstring values or thrown adapter preserve exact source text', () => {
  const f = fixture(1); f.controller.toggle(f.scan.rows[0].id);
  const html = render(f.controller, message => {
    if (message === 'Select file: {p0}') return 'select';
    if (message === '{p0} selected files') return '{p0} {p0} selected';
    if (message === '{p0} logical bytes') return 'wrong {p1}';
    if (message === 'Cleaner file review') return '';
    if (message === 'Logical size') return null;
    if (message === 'Review selected files') throw new Error('Translation unavailable');
    return message;
  });
  assert.match(html, /Cleaner file review/);
  assert.match(html, /aria-label="Select file: C:\\Fixture\\000&amp;\.tmp"/);
  assert.match(html, /1 selected files/);
  assert.match(html, /1 logical bytes/);
  assert.match(html, /Logical size/);
  assert.match(html, /Review selected files/);
});

test('review progress translates literal templates without sharing counts or paths', async () => {
  const f = fixture(1); f.controller.toggle(f.scan.rows[0].id); await f.controller.prepare();
  const calls = [];
  const html = render(f.controller, message => {
    calls.push(message);
    if (message === 'Review pages opened: {p0} of {p1}.') return '{p1} pages total; {p0} opened.';
    return message;
  });
  assert.match(html, /1 pages total; 1 opened\./);
  assert.ok(calls.includes('Review pages opened: {p0} of {p1}.'));
  assert.ok(calls.every(message => !message.includes('C:\\Fixture') && !message.includes('Review pages opened: 1 of 1.')));
  assert.match(render(f.controller, message => message === 'Review pages opened: {p0} of {p1}.' ? '{p0} only' : message), /Review pages opened: 1 of 1\./);
});


test('single-page exact review retains critical facts and stable heading without redundant pagination', async () => {
  const f = fixture(1); f.controller.toggle(f.scan.rows[0].id); await f.controller.prepare();
  const html = render(f.controller);
  assert.match(html, /data-phase="ready"/);
  assert.match(html, /Review only\. No files will be moved or deleted\./);
  assert.match(html, /1 selected files/);
  assert.match(html, /1 logical bytes/);
  assert.match(html, /0 selected files hidden by the filter/);
  assert.match(html, /Logical size is file length, not recovered space/);
  assert.match(html, /Completed categories only\. Includes hidden selections\. Review expires after two minutes\./);
  assert.match(html, /Exact selected files — all pages/);
  assert.match(html, /Review pages opened: 1 of 1\. Mark review complete when ready\./);
  assert.doesNotMatch(html, /Previous page|Next page/);
  assert.match(html, /000&amp;\.tmp/);
  assert.equal(buttonDisabled(html, 'Mark review complete'), false);
  assert.doesNotMatch(html, /<button[^>]*>[^<]*(?:Delete|Clean files|Remove files)/i);
});


test('the full category status remains accessible after ready rows and before actions', async () => {
  const f = fixture(1);
  const categoryStatus = React.createElement('details', null, React.createElement('summary', null, 'Full scan status fixture'), React.createElement('p', null, 'Incomplete category fixture'));
  const renderStatus = () => renderToStaticMarkup(React.createElement(module.exports.CleanerReviewPanel,{controller:f.controller,categoryStatus}));
  const selection=renderStatus();
  assert.ok(selection.indexOf('Full scan status fixture')<selection.indexOf('Cleaner file review'));
  f.controller.toggle(f.scan.rows[0].id);await f.controller.prepare();
  const ready=renderStatus();
  assert.ok(ready.indexOf('000&amp;')<ready.indexOf('Full scan status fixture'));
  assert.ok(ready.indexOf('Full scan status fixture')<ready.indexOf('Back to selection'));
  assert.match(ready,/Incomplete category fixture/);
  assert.match(ready,/Completed categories only/);
});
