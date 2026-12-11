export function classifyResult(row, preview = false) {
  const detail = String(row.detail || '');
  if (row.uncertain || /outcome uncertain|identity could not be confirmed|could not check/i.test(detail)) return 'uncertain';
  if (/already gone/i.test(detail)) return 'alreadyGone';
  if (preview && row.ok) return 'wouldRemove';
  if (row.ok) return 'removed';
  if (/skip|left in place|protected|not deleted|could not check/i.test(detail)) return 'skipped';
  return 'failed';
}

export function summarizeResults(results = [], preview = false) {
  const summary = { total: results.length, removed: 0, wouldRemove: 0, alreadyGone: 0, skipped: 0, failed: 0, uncertain: 0 };
  for (const row of results) summary[classifyResult(row, preview)]++;
  return summary;
}
