import { useId, useSyncExternalStore } from 'react';
import { tx } from './backend/i18n.js';
import { REVIEW_LIMITS } from '../packages/purgeon-core/src/internal/cleaner-review-plan.js';

function Pagination({ page, onChange, label }) {
  return <nav aria-label={label} style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8, margin: '8px 0' }}>
    <button type="button" className="btn" disabled={page.index === 0} onClick={() => onChange(page.index - 1)}>{tx('Previous page')}</button>
    <span role="status">{page.total ? `${page.first}–${page.last} of ${page.total}` : tx('No items')} · {tx('Page')} {page.index + 1} {tx('of')} {page.pages}</span>
    <button type="button" className="btn" disabled={page.index + 1 === page.pages} onClick={() => onChange(page.index + 1)}>{tx('Next page')}</button>
  </nav>;
}
function Rows({ page, selectedIds, onToggle }) {
  const selectable = typeof onToggle === 'function';
  const selected = new Set(selectedIds);
  return <div className="tree" style={{ maxWidth: '100%', overflowX: 'auto' }}>
    <table style={{ width: '100%' }}>
      <thead><tr>{selectable && <th scope="col">{tx('Select')}</th>}<th scope="col">{tx('Exact file path')}</th><th scope="col">{tx('Logical size')}</th></tr></thead>
      <tbody>{page.rows.map(row => <tr key={row.id}>
        {selectable && <td><input type="checkbox" aria-label={`${tx('Select file')}: ${row.path}`} checked={selected.has(row.id)} disabled={!selected.has(row.id) && selected.size >= REVIEW_LIMITS.selectedRows} onChange={() => onToggle(row.id)} /></td>}
        <td style={{ overflowWrap: 'anywhere', whiteSpace: 'normal' }}><div className="muted">{row.categoryId}</div>{row.path}</td>
        <td style={{ whiteSpace: 'nowrap' }}>{row.bytes.toLocaleString()} {tx('bytes')}</td>
      </tr>)}</tbody>
    </table>
  </div>;
}
const messages = {
  preparing: 'Preparing the exact selected-file review. Nothing is being cleaned.',
  acknowledged: 'Review marked complete. Nothing was cleaned and no cleanup permission was granted.',
  expired: 'This review expired. Prepare a fresh review before marking it complete.',
  failed: 'Could not prepare the review. Nothing was cleaned.',
  invalidated: 'The scan or policy changed. This review is no longer current.',
  cancelled: 'Review cancelled. Nothing was cleaned.',
};

// Intentionally unconnected: no window.api, callbacks to cleanup, or action IPC.
// The owner supplies a local review-only controller; unmount unsubscribes and
// discards pending/active review state. No native operation is enabled here.
export function CleanerReviewPanel({ controller }) {
  const state = useSyncExternalStore(controller.subscribe, controller.getSnapshot, controller.getSnapshot);
  const titleId = useId(), filterId = useId();
  const { phase, candidatePage, reviewPage, selectedIds, selectedCount, selectedBytes, hiddenSelectedCount } = state;
  return <section className="saved-plan" aria-labelledby={titleId}>
    <h3 id={titleId}>{tx('Cleaner file review')}</h3>
    <p className="impact-note">{tx('Review only. Cleanup is unavailable in this preview. No files will be moved or deleted.')}</p>
    {(phase === 'selection' || phase === 'preparing' || phase === 'ready') && <p role="status">
      <b>{selectedCount} {tx('selected files')}</b> · {selectedBytes.toLocaleString()} {tx('logical bytes')} · {hiddenSelectedCount} {tx('selected files hidden by the filter')}
    </p>}
    {phase === 'selection' && <>
      <p className="muted">{tx('Select individual files. Nothing is selected automatically. The review includes every selected file, even if the filter hides it.')}</p>
      <label htmlFor={filterId}>{tx('Filter candidate files')}</label>{' '}
      <input id={filterId} type="search" value={state.filter} maxLength={256} onChange={event => controller.setFilter(event.target.value)} />
      <Pagination page={candidatePage} onChange={controller.changeCandidatePage} label={tx('Candidate file pages')} />
      <Rows page={candidatePage} selectedIds={selectedIds} onToggle={controller.toggle} />
      <p className="muted">{tx('Select up to')} {REVIEW_LIMITS.selectedRows} {tx('files per review.')}</p>
      <div className="dialog-buttons">
        <button type="button" disabled={!selectedCount} onClick={controller.clearSelection}>{tx('Clear selection')}</button>
        <button type="button" disabled={!state.canPrepare} onClick={controller.prepare}>{tx('Review selected files')}</button>
        <button type="button" className="primary" data-safe-default onClick={controller.cancel}>{tx('Cancel')}</button>
      </div>
    </>}
    {phase === 'preparing' && <>
      <p role="status">{tx(messages.preparing)}</p>
      <button type="button" className="primary" data-safe-default onClick={controller.cancel}>{tx('Cancel review')}</button>
    </>}
    {phase === 'ready' && <>
      <h4>{tx('Exact selected files — all pages')}</h4>
      <p>{tx('The list includes every selected file, including files hidden by the filter. View every page before marking the review complete. This review expires automatically after two minutes.')}</p>
      <Pagination page={reviewPage} onChange={controller.changeReviewPage} label={tx('Selected file review pages')} />
      <Rows page={reviewPage} selectedIds={selectedIds} />
      <div className="dialog-buttons">
        <button type="button" onClick={controller.returnToSelection}>{tx('Back to selection')}</button>
        <button type="button" disabled={!state.canAcknowledge} onClick={controller.acknowledge}>{tx('Mark review complete')}</button>
        <button type="button" className="primary" data-safe-default onClick={controller.cancel}>{tx('Cancel review')}</button>
      </div>
    </>}
    {Object.hasOwn(messages, phase) && phase !== 'preparing' && <>
      <p role={phase === 'failed' || phase === 'invalidated' || phase === 'expired' ? 'alert' : 'status'}>{tx(messages[phase])}</p>
      {phase !== 'invalidated' && <button type="button" onClick={controller.returnToSelection}>{tx('Back to selection')}</button>}
      {phase === 'invalidated' && <p className="muted">{tx('A new verified scan is needed before selection can continue.')}</p>}
    </>}
  </section>;
}
