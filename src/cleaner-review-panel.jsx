import { useId, useLayoutEffect, useRef, useSyncExternalStore } from 'react';
import { REVIEW_LIMITS } from '../packages/purgeon-core/src/internal/cleaner-review-plan.js';

// Local presentation only. The future adapter may translate literal templates,
// but never receives file paths, counts or other dynamic review data. If a
// template drops or duplicates a required placeholder, retain the source text.
function reviewText(translate) {
  const placeholders = value => [...value.matchAll(/\{p\d+\}/g)].map(match => match[0]).sort().join(',');
  return (message, ...values) => {
    let translated;
    try { translated = typeof translate === 'function' ? translate(message) : message; } catch { translated = message; }
    const template = typeof translated === 'string' && translated.trim() && placeholders(translated) === placeholders(message) ? translated : message;
    return template.replace(/\{p(\d+)\}/g, (match, index) => Number(index) < values.length ? String(values[Number(index)]) : match);
  };
}

function Pagination({ page, onChange, label, tx }) {
  const previous = useRef(null), next = useRef(null), status = useRef(null);
  const lastFocused = useRef(null), priorPage = useRef({ index: page.index, pages: page.pages });
  useLayoutEffect(() => {
    const changed = priorPage.current.index !== page.index || priorPage.current.pages !== page.pages;
    priorPage.current = { index: page.index, pages: page.pages };
    if (!changed) return;
    const prior = lastFocused.current, active = document.activeElement;
    if (!prior?.disabled || (active && active !== prior && active !== document.body && active !== document.documentElement)) return;
    const alternative = prior === previous.current ? next.current : previous.current;
    if (alternative && !alternative.disabled) alternative.focus();
    else status.current?.focus();
  }, [page.index, page.pages]);
  return <nav className="cleaner-review-pagination" aria-label={label} onFocusCapture={event => { lastFocused.current = event.target; }}>
    <button ref={previous} type="button" className="btn" disabled={page.index === 0} onClick={() => onChange(page.index - 1)}>{tx('Previous page')}</button>
    <span ref={status} role="status" tabIndex={-1}>{page.total ? tx('{p0}–{p1} of {p2}', page.first, page.last, page.total) : tx('No items')} · {tx('Page {p0} of {p1}', page.index + 1, page.pages)}</span>
    <button ref={next} type="button" className="btn" disabled={page.index + 1 === page.pages} onClick={() => onChange(page.index + 1)}>{tx('Next page')}</button>
  </nav>;
}
function Rows({ page, selectedIds, onToggle, tx }) {
  const selectable = typeof onToggle === 'function';
  const selected = new Set(selectedIds);
  return <div className="tree" style={{ maxWidth: '100%', overflowX: 'auto' }}>
    <table style={{ width: '100%' }}><colgroup>{selectable && <col style={{ width: '56px' }} />}<col /><col style={{ width: '112px' }} /></colgroup>
      <thead><tr>{selectable && <th scope="col">{tx('Select')}</th>}<th scope="col">{tx('Exact file path')}</th><th scope="col">{tx('Logical size')}</th></tr></thead>
      <tbody>{page.rows.map(row => <tr key={row.id}>
        {selectable && <td><input type="checkbox" aria-label={tx('Select file: {p0}', row.path)} checked={selected.has(row.id)} disabled={!selected.has(row.id) && selected.size >= REVIEW_LIMITS.selectedRows} onChange={() => onToggle(row.id)} /></td>}
        <td style={{ overflowWrap: 'anywhere', whiteSpace: 'normal' }}><div className="muted">{row.categoryId}</div>{row.path}</td>
        <td style={{ overflowWrap: 'anywhere', whiteSpace: 'normal' }}>{tx('{p0} bytes', row.bytes.toLocaleString())}</td>
      </tr>)}</tbody>
    </table>
  </div>;
}
const messages = {
  preparing: 'Preparing the exact selected-file review. Nothing is being cleaned.',
  acknowledging: 'Recording the review only. Nothing is being cleaned.',
  acknowledged: 'Review marked complete. Nothing was cleaned and no cleanup permission was granted.',
  expired: 'This review expired. Prepare a fresh review before marking it complete.',
  failed: 'Could not prepare the review. Nothing was cleaned.',
  invalidated: 'The scan or policy changed. This review is no longer current.',
  cancelled: 'Review cancelled. Nothing was cleaned.',
};

// Intentionally unconnected: no window.api, callbacks to cleanup, or action IPC.
// The owner supplies a local review-only controller; unmount unsubscribes and
// discards pending/active review state. No native operation is enabled here.
export function CleanerReviewPanel({ controller, translate, categoryStatus }) {
  const tx = reviewText(translate);
  const state = useSyncExternalStore(controller.subscribe, controller.getSnapshot, controller.getSnapshot);
  const titleId = useId(), filterId = useId(), reviewProgressId = useId();
  const { phase, candidatePage, reviewPage, selectedIds, selectedCount, selectedBytes, hiddenSelectedCount } = state;
  const lastFocused = useRef(null), focusTarget = useRef(null), previousPhase = useRef(phase);
  useLayoutEffect(() => {
    const changed = previousPhase.current !== phase;
    previousPhase.current = phase;
    // A focused review button may be removed/disabled by an asynchronous phase
    // transition. Restore meaningful local focus only if the browser lost it;
    // do not steal focus from the modal Close button or another live control.
    const active = document.activeElement, prior = lastFocused.current;
    if (changed && prior && (!prior.isConnected || prior.disabled) && (!active || active === document.body || active === document.documentElement)) focusTarget.current?.focus();
  }, [phase]);
  return <section className="saved-plan cleaner-review-panel" data-phase={phase} aria-labelledby={titleId} onFocusCapture={event => { lastFocused.current = event.target; }}>
    {phase !== 'ready' && categoryStatus}
    <h3 className={phase === 'ready' ? 'sr-only' : undefined} id={titleId} tabIndex={-1} ref={phase === 'selection' ? focusTarget : undefined}>{tx('Cleaner file review')}</h3>
    <p className={phase === 'ready' ? 'cleaner-review-safety' : 'impact-note'}>{phase === 'ready'
      ? tx('Review only. No files will be moved or deleted.')
      : tx('Review only. Cleanup is unavailable in this preview. No files will be moved or deleted.')}</p>
    {phase !== 'ready' && <p>{tx('Logical size means file length, not the disk space you would recover.')}</p>}
    {(phase === 'selection' || phase === 'preparing' || phase === 'ready' || phase === 'acknowledging') && <p role="status">
      <b>{tx('{p0} selected files', selectedCount)}</b> · {tx('{p0} logical bytes', selectedBytes.toLocaleString())} · {tx('{p0} selected files hidden by the filter', hiddenSelectedCount)}
      {phase === 'ready' && <span className="cleaner-review-size-explanation"> {tx('(Logical size is file length, not recovered space.)')}</span>}
    </p>}
    {phase === 'selection' && <>
      <p className="muted">{tx('Select individual files. Nothing is selected automatically. The review includes every selected file, even if the filter hides it.')}</p>
      <label htmlFor={filterId}>{tx('Filter candidate files')}</label>{' '}
      <input id={filterId} type="search" value={state.filter} maxLength={256} onChange={event => controller.setFilter(event.target.value)} />
      <Pagination page={candidatePage} onChange={controller.changeCandidatePage} label={tx('Candidate file pages')} tx={tx} />
      <Rows page={candidatePage} selectedIds={selectedIds} onToggle={controller.toggle} tx={tx} />
      <p className="muted">{tx('Select up to {p0} files per review.', REVIEW_LIMITS.selectedRows)}</p>
      <div className="dialog-buttons" style={{ flexWrap: 'wrap' }}>
        <button type="button" disabled={!selectedCount} onClick={controller.clearSelection}>{tx('Clear selection')}</button>
        <button type="button" disabled={!state.canPrepare} onClick={controller.prepare}>{tx('Review selected files')}</button>
        <button type="button" className="primary" data-safe-default onClick={controller.cancel}>{tx('Cancel')}</button>
      </div>
    </>}
    {(phase === 'preparing' || phase === 'acknowledging') && <>
      <p role="status" tabIndex={-1} ref={focusTarget}>{tx(messages[phase])}</p>
      <button type="button" className="primary" data-safe-default onClick={controller.cancel}>{tx('Cancel review')}</button>
    </>}
    {phase === 'ready' && <>
      <h4 tabIndex={-1} ref={focusTarget}>{tx('Exact selected files — all pages')}</h4>
      <p>{tx('Completed categories only. Includes hidden selections. Review expires after two minutes.')}</p>
      <p id={reviewProgressId} role="status" aria-atomic="true">{tx('Review pages opened: {p0} of {p1}.', state.openedReviewPageCount, reviewPage.pages)}{' '}{state.canAcknowledge ? (reviewPage.pages === 1 ? tx('Mark review complete when ready.') : tx('Every page has been opened. Mark the review complete when you are ready.')) : tx('Open all pages to mark review complete.')}</p>
      {reviewPage.pages > 1 && <Pagination page={reviewPage} onChange={controller.changeReviewPage} label={tx('Selected file review pages')} tx={tx} />}
      <Rows page={reviewPage} selectedIds={selectedIds} tx={tx} />
      {categoryStatus}
      <div className="dialog-buttons" style={{ flexWrap: 'wrap' }}>
        <button type="button" onClick={controller.returnToSelection}>{tx('Back to selection')}</button>
        <button type="button" aria-describedby={reviewProgressId} disabled={!state.canAcknowledge} onClick={controller.acknowledge}>{tx('Mark review complete')}</button>
        <button type="button" className="primary" data-safe-default onClick={controller.cancel}>{tx('Cancel review')}</button>
      </div>
    </>}
    {Object.hasOwn(messages, phase) && phase !== 'preparing' && phase !== 'acknowledging' && <>
      <p role={phase === 'failed' || phase === 'invalidated' || phase === 'expired' ? 'alert' : 'status'} tabIndex={-1} ref={focusTarget}>{tx(messages[phase])}</p>
      {phase !== 'invalidated' && <button type="button" onClick={controller.returnToSelection}>{tx('Back to selection')}</button>}
      {phase === 'invalidated' && <p className="muted">{tx('A new verified scan is needed before selection can continue.')}</p>}
    </>}
  </section>;
}
