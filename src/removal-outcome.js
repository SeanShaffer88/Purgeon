import { classifyResult } from '../packages/purgeon-core/src/internal/result-summary.js';

// Presentation and workflow completion only. Never authorizes a removal, replay,
// recovery or backup state. Unknown backend results cannot complete a trial.
export function removalOutcome(response) {
  if (!response || !Array.isArray(response.results)) throw new Error('Removal report unavailable; review recovery records before retrying.');
  const { results, backupId, interrupted, recoveryRequired, cancelled, queueRetirementUnconfirmed } = response;
  if ([interrupted, recoveryRequired, cancelled, queueRetirementUnconfirmed].some(flag => flag !== undefined && typeof flag !== 'boolean') || results.some(row => !row || typeof row !== 'object' || typeof row.ok !== 'boolean')) throw new Error('Removal report unavailable; review recovery records before retrying.');
  const unresolved = interrupted === true || recoveryRequired === true || queueRetirementUnconfirmed === true;
  const classifications = results.map(row => classifyResult(row));
  const confirmed = classifications.includes('removed');
  const allSettled = classifications.length > 0 && classifications.every(value => value === 'removed' || value === 'alreadyGone');
  const hasBackup = typeof backupId === 'string' && backupId.length > 0;
  const hasUncertain = classifications.includes('uncertain');
  let note;
  if (interrupted || recoveryRequired) note = 'Removal was interrupted or its recovery checkpoint could not be confirmed. Review the retained recovery records before another cleanup. Do not retry or undo automatically.';
  else if (queueRetirementUnconfirmed) note = 'The removal report is available, but the queue update was not confirmed. Reopen the queue and review remaining items before trying again.';
  else if (cancelled) note = 'Removal was cancelled. Review confirmed and uncertain results separately. Recovery depends on the retained backup and exact Recycle Bin copies.';
  else if (hasUncertain) note = 'Some outcomes or recovery copies could not be confirmed. Review the results and recovery records before retrying.';
  else if (hasBackup) note = 'A recovery package was recorded. Recovery depends on supported changes and the exact retained backup or Recycle Bin copies.';
  else note = 'No recovery package was created for this report. Review the results before deciding what to do next.';
  return { results, note, complete: allSettled && !unresolved && !cancelled, attachBackup: hasBackup && !unresolved && !hasUncertain, offerUndo: hasBackup && confirmed && !unresolved && !hasUncertain };
}
