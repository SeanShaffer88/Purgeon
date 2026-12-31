export const reviewCategoryStatus = c => c.unavailable ? 'unavailable' : ['complete', 'missing', 'partial', 'canceled'].includes(c.status) ? c.status : 'failed';

const protectedIds = new Set(['appdata', 'chrome-cookies', 'edge-cookies', 'firefox-cookies']);

// Display only. These labels cannot authorize a cleanup operation.
export function categoryPresentation(category, admin) {
  const state = reviewCategoryStatus(category);
  const protectedData = protectedIds.has(category.id);
  const available = state === 'complete' && !protectedData && !(category.admin && admin === false) && category.items.length > 0;
  return {
    state,
    protectedData,
    available,
    logicalBytes: available ? category.bytes : null,
    text: protectedData ? 'Protected' : state === 'unavailable' ? 'Unavailable' :
      state === 'missing' ? 'Folder not found' : state === 'partial' ? 'Incomplete scan' :
      state === 'canceled' ? 'Cancelled' : state === 'failed' ? 'Scan failed' :
      category.admin && admin === false ? 'Unavailable to current user' :
      available ? 'Ready for file review' : 'No eligible files',
  };
}

export function projectCleanerWorkspace(categories, selectedIds, visibleIds, admin) {
  const visible = new Set(visibleIds);
  const rows = categories.map(category => ({
    category,
    ...categoryPresentation(category, admin),
  }));
  const selected = rows.filter(row => row.available && selectedIds.has(row.category.id));
  return {
    rows,
    selectedCount: selected.length,
    selectedItems: selected.reduce((sum, row) => sum + row.category.items.length, 0),
    selectedBytes: selected.reduce((sum, row) => sum + row.logicalBytes, 0),
    hiddenSelectedCount: selected.filter(row => !visible.has(row.category.id)).length,
    protectedCount: rows.filter(row => row.protectedData).length,
    reviewableCount: rows.filter(row => row.available).length,
    incompleteCount: rows.filter(row => ['partial', 'failed', 'canceled'].includes(row.state)).length,
    unavailableCount: rows.filter(row => row.state === 'unavailable' && !row.protectedData).length,
  };
}
