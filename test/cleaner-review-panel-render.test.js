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
  if (id === './backend/i18n.js') return { tx: text => text };
  if (id.endsWith('/cleaner-review-plan.js')) return { REVIEW_LIMITS };
  throw new Error(`Unexpected fixture dependency ${id}`);
}, module, module.exports, { api: { invoke() { throw new Error('No native operation'); } } });
const render = controller => renderToStaticMarkup(React.createElement(module.exports.CleanerReviewPanel, { controller }));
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
  c.changeReviewPage(1); const second = render(c);
  assert.match(second, /21–22 of 22/); assert.match(second, /021&amp;\.tmp/); assert.equal(buttonDisabled(second, 'Mark review complete'), false);
  assert.doesNotMatch(second, /<button[^>]*>[^<]*(?:Delete|Clean files|Remove files)/i);
  c.acknowledge(); assert.match(render(c), /no cleanup permission was granted/);
});
test('cancelled review actual markup offers no approval and no removal action', async () => {
  const f = fixture(1); f.controller.toggle(f.scan.rows[0].id); const pending = f.controller.prepare();
  assert.match(render(f.controller), /Preparing the exact selected-file review/);
  f.controller.cancel(); await pending;
  const html = render(f.controller); assert.match(html, /Review cancelled\. Nothing was cleaned/); assert.doesNotMatch(html, /Mark review complete|Review selected files/);
});
