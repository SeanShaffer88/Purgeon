import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { rolldown } from 'rolldown';
import React from 'react';
import * as workspace from '../src/cleaner-workspace.js';
import * as jsxRuntime from 'react/jsx-runtime';
import { renderToStaticMarkup } from 'react-dom/server';
const entry = 'fixture:junk.jsx';
const compile = await rolldown({ input: entry, transform: { jsx: 'react-jsx' }, plugins: [{ name: 'cleaner-integration-fixture',
  resolveId(id) { return id === entry ? id : { id, external: true }; },
  load(id) { if (id === entry) return readFileSync(new URL('../src/junk.jsx', import.meta.url), 'utf8'); } }] });
let output;
try { output = (await compile.generate({ format: 'cjs' })).output[0].code; } finally { await compile.close(); }
const module = { exports: {} }; const noop = () => {};
Function('require', 'module', 'exports', 'window', output)(id => {
  if (id === 'react') return React;
  if (id === 'react/jsx-runtime') return jsxRuntime;
  if (id === './backend/i18n.js') return { tx: (text, params = {}) => text.replace(/\{(p\d+)\}/g, (placeholder, key) => params[key] ?? placeholder) };
  if (id === './backend/junk.js') return { cleanupItems() { throw new Error('Fixture cannot clean'); } };
  if (id === './cleaner-workspace.js') return workspace;
  if (id === './format.js') return { formatBytes: String };
  if (id === './core-dialog.jsx') return { Dialog: ({ title, children, buttons }) => React.createElement('section', { role: 'dialog', 'aria-label': title }, children, buttons) };
  if (id === './cleaner-review-panel.jsx') return { CleanerReviewPanel: ({ categoryStatus }) => React.createElement('div', null, categoryStatus, 'Review-only panel seam') };
  if (id === './cleaner-review-controller.js' || id === './cleaner-review-client.js') return {};
  throw new Error(`Unexpected fixture import: ${id}`);
}, module, module.exports, { api: { invoke() { throw new Error('SSR fixture must not scan or invoke API'); } } });
const markup = (Component, props) => renderToStaticMarkup(React.createElement(Component, props));
test('actual Cleaner initial render offers scan but no auto scan, review or cleanup controls', () => {
  const html = markup(module.exports.JunkView, { filter: '', admin: false, onError: noop, onStatus: noop, onClean: noop });
  assert.match(html, /Nothing is scanned until you start it/); assert.match(html, /Scan for junk files/);
  assert.match(html, /Scan scope/); assert.match(html, /All supported categories/); assert.match(html, /Temporary files only/);
  assert.doesNotMatch(html, /Review files \(preview\)|Clean Selected|Review-only panel seam/);
});
test('actual integrated review dialog retains unavailable/incomplete/missing/failed/canceled category states and explicit close', () => {
  const categories = [ { id: 'ok', label: 'Completed', status: 'complete' }, { id: 'miss', label: 'Missing', status: 'missing' }, { id: 'partial', label: 'Partial', status: 'partial' }, { id: 'blocked', label: 'Blocked', unavailable: true, status: 'unavailable' }, { id: 'failed', label: 'Failed', status: 'failed' }, { id: 'stop', label: 'Stopped', status: 'canceled' } ];
  const props = { categories, onClose: noop };
  const ready = markup(module.exports.CleanerReviewPreviewDialog, { ...props, state: { phase: 'ready', controller: {} } });
  for (const label of ['Missing: Folder not found', 'Partial: Incomplete scan', 'Blocked: Unavailable', 'Failed: Scan failed', 'Stopped: Cancelled']) assert.ok(ready.includes(label), label);
  assert.match(ready, /Completed: Completed/); assert.match(ready, /<details><summary tabindex="0"/); assert.doesNotMatch(ready, /<details[^>]*open/); assert.match(ready, /1 completed · 1 missing · 1 incomplete · 1 failed · 1 unavailable · 1 cancelled/); assert.match(ready, /Review-only panel seam/);
  assert.match(ready, /data-safe-default="true">Close review preview/); assert.doesNotMatch(ready, /<button[^>]*>(?:Clean|Remove|Delete)/);
  const scoped = markup(module.exports.CleanerReviewPreviewDialog, { ...props, scanScope: 'usertemp', state: { phase: 'ready', controller: {} } });
  assert.match(scoped, /Scan scope: Temporary files only/);
  const opening = markup(module.exports.CleanerReviewPreviewDialog, { ...props, state: { phase: 'loading' } });
  assert.match(opening, /role="status">Preparing the review-only file inventory/);
  const failed = markup(module.exports.CleanerReviewPreviewDialog, { ...props, state: { phase: 'failed' } });
  assert.match(failed, /role="alert">Could not open the current review/); assert.doesNotMatch(failed, /Review-only panel seam/);
});
