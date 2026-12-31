import { tx } from './backend/i18n.js';
import { useEffect, useMemo, useRef, useState } from 'react';
import { cleanupItems } from './backend/junk.js';
import { formatBytes } from './format.js';
import { Dialog } from './core-dialog.jsx';
import { CleanerReviewPanel } from './cleaner-review-panel.jsx';
import { createCleanerReviewController } from './cleaner-review-controller.js';
import { createCleanerReviewClient } from './cleaner-review-client.js';
import { reviewCategoryStatus, categoryPresentation, projectCleanerWorkspace } from './cleaner-workspace.js';

export { formatBytes };

const api = window.api;
const categoryStatusText = { complete: 'Completed', missing: 'Folder not found', partial: 'Incomplete scan', failed: 'Scan failed', unavailable: 'Unavailable', canceled: 'Cancelled' };
const categoryCountText = { complete: '{p0} completed', missing: '{p0} missing', partial: '{p0} incomplete', failed: '{p0} failed', unavailable: '{p0} unavailable', canceled: '{p0} cancelled' };
export function CleanerReviewPreviewDialog({ categories, state, onClose, scanScope = "all" }) {
  const counts = Object.fromEntries(Object.keys(categoryCountText).map(key => [key, 0]));
  for (const category of categories) counts[reviewCategoryStatus(category)]++;
  const summary = Object.keys(counts).filter(key => counts[key]).map(key => tx(categoryCountText[key], { p0: counts[key] })).join(' · ');
  const categoryStatus = (
      <section className="cleaner-review-category-status" aria-label={tx('Scan category status')}>
        <details>
          <summary tabIndex={0} style={{ cursor: 'pointer', overflowWrap: 'anywhere' }}><b>{tx('Scan categories (completed only)')}</b>: {summary || tx('No category results')}</summary>
          <p className="muted">{tx('Only completed categories contribute files to this preview.')}</p>
          <ul>{categories.map(c => <li key={c.id}>{tx(c.label)}: {tx(categoryStatusText[reviewCategoryStatus(c)])}</li>)}</ul>
        </details>
      </section>
  );
  return (
    <Dialog title={tx('Cleaner review preview')} width={760} onClose={onClose} buttons={<button type="button" className="primary" data-safe-default onClick={onClose}>{tx('Close review preview')}</button>}>
      <p>{tx("Scan scope")}: {scanScope === "usertemp" ? tx("Temporary files only") : tx("All supported categories")}</p>
      {state.phase !== 'ready' && categoryStatus}
      {state.phase === 'loading' && <p role="status">{tx('Preparing the review-only file inventory.')}</p>}
      {state.phase === 'failed' && <p role="alert">{tx('Could not open the current review. Close this preview and scan again. Nothing was cleaned.')}</p>}
      {state.phase === 'ready' && <CleanerReviewPanel controller={state.controller} categoryStatus={categoryStatus} />}
    </Dialog>
  );
}


// Junk Files: scans the known junk folders and cleans the chosen categories to the Recycle Bin.
export function JunkView({ filter, admin, onError, onStatus, onClean }) {
  const [cats, setCats] = useState(null);
  const [chosen, setChosen] = useState(new Set());
  const [open, setOpen] = useState(null);
  const [legacyOpen, setLegacyOpen] = useState(false);
  // Windows' own clean-ups: permanent, so never selected by default.
  const [system, setSystem] = useState(null);
  const [chosenSys, setChosenSys] = useState(new Set());
  const [scanRun, setScanRun] = useState(0);
  const [scanScope, setScanScope] = useState('all');
  const [scanCancelled, setScanCancelled] = useState(false);
  const [scanError, setScanError] = useState(false);
  const activeRun = useRef(null);
  const reviewSession = useRef(null);
  const [reviewState, setReviewState] = useState(null);
  const discardReviewSession = () => {
    const session = reviewSession.current;
    reviewSession.current = null;
    if (!session) return;
    if (session.client) session.client.cancelSession();
    else api.invoke('junk:reviewCancel', session.scope).catch(() => {});
  };
  const closeReview = () => { discardReviewSession(); setReviewState(null); };
  useEffect(() => () => discardReviewSession(), []);

  const openReview = async () => {
    const run = activeRun.current;
    const complete = (cats || []).filter(c => categoryPresentation(c, admin).available);
    const scanId = complete[0]?.scanId;
    if (!run || run.canceled || !Number.isSafeInteger(scanId) || complete.some(c => c.scanId !== scanId) || reviewSession.current) return;
    const scope = { requestId: run.requestId, scanId, sessionId: crypto.randomUUID() };
    const session = { scope, client: null };
    reviewSession.current = session;
    setReviewState({ phase: 'loading' });
    try {
      const inventory = await api.invoke('junk:reviewInventory', scope);
      if (reviewSession.current !== session || activeRun.current !== run || run.canceled) return;
      const client = createCleanerReviewClient({ invoke: api.invoke, scope, inventory });
      session.client = client;
      setReviewState({ phase: 'ready', controller: createCleanerReviewController({ store: client, scan: client.scan }) });
    } catch {
      if (reviewSession.current === session) { discardReviewSession(); setReviewState({ phase: 'failed' }); }
    }
  };

  // Scans only ever start from the Scan button (scanRun stays 0 until then);
  // selecting this view never scans by itself.
  useEffect(() => {
    if (scanRun === 0) return;
    closeReview();
    const run = { requestId: crypto.randomUUID(), scope: scanScope, canceled: false };
    activeRun.current = run;
    const live = () => activeRun.current === run && !run.canceled;
    setScanCancelled(false);
    setScanError(false);
    setCats(null);
    setSystem(null);
    setChosen(new Set());
    setChosenSys(new Set());
    setOpen(null);
    setLegacyOpen(false);
    api.invoke('junk:scan', { requestId: run.requestId, scope: run.scope })
      .then((c) => {
        if (!live()) return;
        setCats(c);
        // Nothing is selected automatically in the trust-first workspace.
        setChosen(new Set());
      })
      .catch((e) => {
        if (!live()) return;
        onError(e.message);
        setScanError(true);
        setCats([]);
      });
    if (run.scope === 'all') {
      api.invoke('junk:scanSystem')
        .then(c => { if (live()) setSystem(c); })
        .catch(() => { if (live()) setSystem([]); });
    } else setSystem([]);
    return () => {
      if (activeRun.current === run) discardReviewSession();
      if (!run.canceled) {
        run.canceled = true;
        api.invoke('junk:scanCancel', { requestId: run.requestId }).catch(() => {});
      }
      if (activeRun.current === run) activeRun.current = null;
    };
  }, [scanRun, scanScope]);

  const cancelScan = () => {
    closeReview();
    const run = activeRun.current;
    if (run) {
      run.canceled = true;
      api.invoke('junk:scanCancel', { requestId: run.requestId }).catch(() => {});
    }
    setScanCancelled(true);
    setCats([]);
    setSystem([]);
    setChosen(new Set());
    setChosenSys(new Set());
  };
  const chooseScope = scope => {
    if (!['all', 'usertemp'].includes(scope) || scope === scanScope) return;
    // Changing scope invalidates the prior review and selection. It never scans
    // until the user explicitly starts again.
    cancelScan();
    setScanRun(0);
    setScanCancelled(false);
    setScanError(false);
    setScanScope(scope);
    setCats(null);
    setSystem(null);
    setOpen(null);
    setLegacyOpen(false);
  };
  const scopeLabel = scanScope === 'usertemp' ? tx('Temporary files only') : tx('All supported categories');
  const scopeControl = (
    <label>{tx('Scan scope')} <select value={scanScope} onChange={event => chooseScope(event.target.value)}>
      <option value="all">{tx('All supported categories')}</option>
      <option value="usertemp">{tx('Temporary files only')}</option>
    </select></label>
  );
  const picked = (cats || []).filter((c) => chosen.has(c.id) && categoryPresentation(c, admin).available);
  const total = picked.reduce((n, c) => n + c.bytes, 0);
  const count = picked.reduce((n, c) => n + c.items.length, 0);
  const sysPicked = (system || []).filter((c) => chosenSys.has(c.id) && !c.unavailable && c.present && admin !== false);

  useEffect(() => {
    if (scanRun === 0) return onStatus('Cleaner');
    if (!cats) return onStatus('Scanning for junk files');
    const all = cats.filter(c => categoryPresentation(c, admin).available).reduce((n, c) => n + (c.bytes ?? 0), 0);
    if (!cats.length || cats.some(c => !c.unavailable && !['complete', 'missing'].includes(c.status))) return onStatus('Cleaner scan incomplete - unverified categories cannot be cleaned');
    onStatus(`${formatBytes(all)} logical file size, ${formatBytes(total)} selected; actual space recovered may differ`);
  }, [cats, total, scanRun, admin]);

  const shown = useMemo(() => {
    const q = filter.trim().toLowerCase();
    return (cats || []).filter((c) => !q || `${tx(c.label)} ${tx(c.detail)}`.toLowerCase().includes(q));
  }, [cats, filter]);
  const workspace = projectCleanerWorkspace(cats || [], chosen, shown.map(c => c.id), admin);
  const inspected = workspace.rows.find(row => row.category.id === open);
  const inspect = id => setOpen(id === open ? null : id);

  const toggle = (id) =>
    setChosen((s) => {
      const n = new Set(s);
      n.has(id) ? n.delete(id) : n.add(id);
      return n;
    });

  if (scanError) return (
    <div className="list-empty-actionable">
      <div>{tx("Cleaner scan failed. Nothing was cleaned.")}</div>
      {scopeControl}
      <button className="btn" onClick={() => setScanRun(n => n + 1)}>{tx("Scan Again")}</button>
    </div>
  );  if (scanCancelled) return (
    <div className="list-empty-actionable">
      <div>{tx("Scan cancelled — nothing was cleaned.")}</div>
      {scopeControl}
      <button className="btn" onClick={() => setScanRun((n) => n + 1)}>{tx("Scan Again")}</button>
    </div>
  );
  if (scanRun === 0 && !scanCancelled) return (
    <div className="list-empty-actionable">
      <div>{tx("Nothing is scanned until you start it. The scan only reads the known junk folders; existing cleanup actions still ask for confirmation.")}</div>
      {scopeControl}
      <button className="btn" onClick={() => setScanRun((n) => n + 1)}>{tx("Scan for junk files")}</button>
    </div>
  );
  if (!cats) return (
    <div className="list-empty-actionable">
      <div>{scanScope === "usertemp" ? tx("Scanning temporary files only.") : tx("Scanning temporary files, crash dumps and caches…")}</div>
      <button className="btn" onClick={cancelScan}>{tx("Cancel Scan")}</button>
    </div>
  );

  return (
    <div className="cleaner-workspace">
      <header className="cleaner-heading">
        <h2>{tx('Review cleanup')}</h2>
        <p>{tx('Scan scope')}: {scopeLabel}</p>
        {scanScope === 'usertemp' && <p>{tx('Other categories were not scanned.')}</p>}
        <p role="status">{workspace.incompleteCount ? tx('Scan incomplete; unverified categories are excluded.') : tx('Scan finished; review results before any cleanup.')}</p>
        <div className="cleaner-metrics" aria-label={tx('Scan summary')}>
          <span><b>{workspace.reviewableCount}</b> {tx('ready for file review')}</span>
          <span><b>{workspace.protectedCount}</b> {tx('protected categories')}</span>
          <span><b>{workspace.incompleteCount + workspace.unavailableCount}</b> {tx('incomplete or unavailable')}</span>
        </div>
      </header>
      <div className="cleaner-body">
        <section aria-label={tx('Cleanup categories')} className="cleaner-table-region">
          <div className="cleaner-tools">
            {scopeControl}
            <button className="btn" onClick={() => setScanRun(n => n + 1)}>{tx("Scan Again")}</button>
            <button type="button" className="btn primary" disabled={!workspace.reviewableCount || !!reviewState} onClick={openReview}>{tx('Review files (preview)')}</button>
          </div>
          {shown.length === 0 && <div className="list-empty">{tx("No categories match.")}</div>}
          <table className="cleaner-category-table">
            <thead><tr><th scope="col">{tx('Category')}</th><th scope="col">{tx('Logical size')}</th><th scope="col">{tx('Status')}</th></tr></thead>
            <tbody>{workspace.rows.filter(row => shown.includes(row.category)).map(row => <tr key={row.category.id} className={open === row.category.id ? 'cleaner-inspected' : undefined}>
              <td><button type="button" className="cleaner-detail-button" aria-pressed={open === row.category.id} onClick={() => inspect(row.category.id)}>{tx(row.category.label)}</button></td>
              <td className="cleaner-number">{row.logicalBytes == null ? '—' : formatBytes(row.logicalBytes)}</td>
              <td>{tx(row.text)}</td>
            </tr>)}</tbody>
          </table>
        </section>
        <aside className="cleaner-inspector" aria-label={tx('Category details')}>
          {inspected ? <>
            <h3>{tx(inspected.category.label)}</h3>
            <h4>{tx('Why this is listed')}</h4><p>{tx(inspected.category.detail)}</p>
            <h4>{tx('Review status')}</h4><p>{tx(inspected.text)}</p>
            {inspected.available && <details>
              <summary>{tx('{p0} matching files (largest first)', { p0: inspected.category.items.length.toLocaleString() })}</summary>
              <div className="cleaner-path-list">{[...inspected.category.items].sort((a,b) => b.bytes - a.bytes).slice(0,300).map(item => <p key={item.path}>{item.path}<br /><span className="muted">{formatBytes(item.bytes)}</span></p>)}</div>
              {inspected.category.items.length > 300 && <p>{tx('Only the first 300 files are shown here. Use Review files for the exact paged inventory.')}</p>}
            </details>}
          </> : <><h3>{tx('Category details')}</h3><p>{tx('Select a category name to see why it is listed.')}</p></>}
          <h4>{tx('What stays protected')}</h4>
          <p>{tx('Protected browser profile data and retained Store app data are excluded. Unknown or incomplete scans cannot authorize cleanup.')}</p>
          <h4>{tx('Recovery')}</h4>
          <p>{tx('The file review is read-only. Recovery for existing supported cleanup requires the exact Recycle Bin copy to remain available.')}</p>
        </aside>
      </div>
      <footer className="cleaner-status-strip">
        <span>{tx('Logical file sizes are not guaranteed reclaimed space.')}</span>
        <span>{tx('Review files opens a separate exact-file list. Nothing is selected automatically.')}</span>
      </footer>
      {reviewState && <CleanerReviewPreviewDialog categories={cats || []} state={reviewState} onClose={closeReview} scanScope={scanScope} />}
      <details className="cleaner-advanced" open={legacyOpen} onToggle={event => {
        const expanded = event.currentTarget.open;
        setLegacyOpen(expanded);
        if (!expanded) { setChosen(new Set()); setChosenSys(new Set()); }
      }}>
        <summary>{tx('Advanced: existing category cleanup')}</summary>
        <p className="muted">{tx('These existing category actions are separate from the read-only exact-file review. Marking a review complete does not grant cleanup permission.')}</p>
        <p role="status">{tx('{p0} categories selected; {p1} hidden by the filter.', { p0: workspace.selectedCount, p1: workspace.hiddenSelectedCount })} {tx('{p0} logical file size selected.', { p0: formatBytes(total) })}</p>
        {workspace.hiddenSelectedCount > 0 && <p role="alert">{tx('Clear the category filter or clear the selection before using the existing cleanup action.')}</p>}
        <section className="tweak-group">
          {workspace.rows.filter(row => shown.includes(row.category) && row.available).map(({ category: c }) => (
            <label key={c.id} className={`tweak junk-row ${chosen.has(c.id) ? 'on' : 'off'}`}>
              <input type="checkbox" checked={chosen.has(c.id)} onChange={() => toggle(c.id)} />
              <span className="tweak-text"><span className="tweak-title">{tx(c.label)}</span></span>
              <span>{formatBytes(c.bytes)}</span>
            </label>
          ))}
          <button className="btn" type="button" disabled={!workspace.selectedCount && !sysPicked.length} onClick={() => { setChosen(new Set()); setChosenSys(new Set()); }}>{tx('Clear selection')}</button>
          <button className="restart-explorer" disabled={!legacyOpen || workspace.hiddenSelectedCount > 0 || (!count && !sysPicked.length)} onClick={() => { if (!legacyOpen || workspace.hiddenSelectedCount > 0) return; const items = cleanupItems(picked); if (items.length !== count) { onError("Cleaner scan changed. Scan again before cleaning."); return; } onClean(items, picked, total, sysPicked); }}>{tx("Clean selected categories")}
            {sysPicked.length ? tx(" + {p0} Windows clean-up{p1}", { p0: sysPicked.length, p1: sysPicked.length === 1 ? '' : 's' }) : ''}
          </button>
        </section>
      {scanScope === "all" && <section className="tweak-group">
        <div className="tweak-group-head">
          <span>{tx("Windows clean-up · permanent")}</span>
          <span className="muted">{tx("done by Windows itself; cannot be undone")}</span>
        </div>
        {!system && <div className="list-empty">{tx("Checking Windows clean-up options…")}</div>}
        {(system || []).map((c) => {
          const usable = !c.unavailable && c.present && admin !== false;
          return (
            <label key={c.id} className={`tweak junk-row system ${chosenSys.has(c.id) ? 'on' : 'off'} ${usable ? '' : 'empty'}`}>
              <input
                type="checkbox"
                checked={chosenSys.has(c.id)}
                disabled={!usable}
                onChange={() =>
                  setChosenSys((s) => {
                    const n = new Set(s);
                    n.has(c.id) ? n.delete(c.id) : n.add(c.id);
                    return n;
                  })
                }
              />
              <span className="tweak-text">
                <span className="tweak-title">{tx(c.label)}</span>
                <span className="tweak-detail">{tx(c.detail)}</span>
              </span>
              <span className="tweak-tags">
                <span className="junk-size">{c.unavailable ? tx("Unavailable") : !c.present ? tx("Nothing to clean") : c.bytes != null ? formatBytes(c.bytes) : c.note}</span>
                <span className="fx fx-permanent">{tx("Permanent")}</span>
                {!c.unavailable && <span className={`fx fx-admin ${admin === false ? 'warn' : ''}`} title={admin === false ? tx("Restart as Administrator to use this") : undefined}>{tx("Admin")}</span>}
              </span>
            </label>
          );
        })}
      </section>}
      </details>
      <p className="footnote junk-note">{tx("Recovery requires the exact Recycle Bin copy to remain available. Review Change History before emptying it. No whole folders or protected browser data are eligible.")}</p>
    </div>
  );
}
