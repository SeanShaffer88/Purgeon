import test from 'node:test';
import assert from 'node:assert/strict';
import { projectCleanerWorkspace, categoryPresentation } from '../src/cleaner-workspace.js';
const row = (id, fields = {}) => ({ id, status: 'complete', items: [{path: 'synthetic'}], bytes: 11, ...fields });

test('empty selection is explicit; protected, blocked, partial and inaccessible records have no claimed size', () => {
  const categories = [
    row('temp'), row('appdata'), row('chrome-cookies', {unavailable: true}),
    row('other', {status: 'partial'}), row('failed', {status: 'failed'}),
    row('system', {admin: true}), row('missing', {status: 'missing'}),
    row('blocked', {unavailable: true}), row('empty', {items: [], bytes: 0}),
  ];
  const p = projectCleanerWorkspace(categories, new Set(), categories.map(c => c.id), false);
  assert.equal(p.selectedCount, 0);
  assert.equal(p.reviewableCount, 1);
  assert.equal(p.protectedCount, 2);
  assert.equal(p.incompleteCount, 2);
  assert.equal(p.unavailableCount, 1);
  for (const r of p.rows.slice(1)) {
    assert.equal(r.available, false);
    assert.equal(r.logicalBytes, null);
  }
  assert.equal(categoryPresentation(row('chrome-cookies'), true).text, 'Protected');
});

test('hidden selected count remains based on all selected eligible categories, not filtered rows', () => {
  const categories = [row('a', {bytes: 19}), row('b'), row('partial', {status: 'partial'}), row('restricted', {admin: true})];
  const p = projectCleanerWorkspace(categories, new Set(['a','b','partial','restricted']), ['b'], false);
  assert.equal(p.selectedCount, 2);
  assert.equal(p.hiddenSelectedCount, 1);
  assert.equal(p.selectedItems, 2);
  assert.equal(p.selectedBytes, 30);
  assert.equal(projectCleanerWorkspace(categories, new Set(['restricted']), [], false).selectedCount, 0);
});
