import { tx } from './backend/i18n.js';
import { useEffect, useMemo, useRef, useState } from 'react';
import { cleanupItems } from './backend/junk.js';
import { formatBytes } from './format.js';
import { Dialog } from './core-dialog.jsx';
import { CleanerReviewPanel } from './cleaner-review-panel.jsx';
import { createCleanerReviewController } from './cleaner-review-controller.js';
import { createCleanerReviewClient } from './cleaner-review-client.js';

export { formatBytes };

const api = window.api;
const reviewCategoryStatus = c => c.unavailable ? 'unavailable' : ['complete', 'missing', 'partial', 'canceled'].includes(c.status) ? c.status : 'failed';
const categoryStatusText = { complete: 'Completed', missing: 'Folder not found', partial: 'Incomplete scan', failed: 'Scan failed', unavailable: 'Unavailable', canceled: 'Cancelled' };
const categoryCountText = { complete: '{p0} completed', missing: '{p0} missing', partial: '{p0} incomplete', failed: '{p0} failed', unavailable: '{p0} unavailable', canceled: '{p0} cancelled' };
export function CleanerReviewPreviewDialog({ categories, state, onClose }) {
  const counts = Object.fromEntries(Object.keys(categoryCountText).map(key => [key, 0]));
  for (const category of categories) counts[reviewCategoryStatus(category)]++;
  const summary = Object.keys(counts).filter(key => counts[key]).map(key => tx(categoryCountText[key], { p0: counts[key] })).join(' · ');
  return (
    <Dialog title={tx('Cleaner review preview')} width={760} onClose={onClose} buttons={<button type="button" className="primary" data-safe-default onClick={onClose}>{tx('Close review preview')}</button>}>
      <section aria-label={tx('Scan category status')} style={{ marginBottom: 12 }}>
        <details>
          <summary tabIndex={0} style={{ cursor: 'pointer', overflowWrap: 'anywhere' }}><b>{tx('Scan categories')}</b>: {summary || tx('No category results')}</summary>
          <ul>{categories.map(c => <li key={c.id}>{tx(c.label)}: {tx(categoryStatusText[reviewCategoryStatus(c)])}</li>)}</ul>
        </details>
        <p className="muted" style={{ margin: '4px 0 0' }}>{tx('Only completed categories contribute files to this preview.')}</p>
      </section>
      {state.phase === 'loading' && <p role="status">{tx('Preparing the review-only file inventory.')}</p>}
      {state.phase === 'failed' && <p role="alert">{tx('Could not open the current review. Close this preview and scan again. Nothing was cleaned.')}</p>}
      {state.phase === 'ready' && <CleanerReviewPanel controller={state.controller} />}
    </Dialog>
  );
}


// Junk Files: scans the known junk folders and cleans the chosen categories to the Recycle Bin.
export function JunkView({ filter, admin, onError, onStatus, onClean }) {
  const [cats, setCats] = useState(null);
  const [chosen, setChosen] = useState(new Set());
  const [open, setOpen] = useState(null);
  // Windows' own clean-ups: permanent, so never selected by default.
  const [system, setSystem] = useState(null);
  const [chosenSys, setChosenSys] = useState(new Set());
  const [scanRun, setScanRun] = useState(0);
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
    const complete = (cats || []).filter(c => !c.unavailable && c.status === 'complete' && c.items.length);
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
    const run = { requestId: crypto.randomUUID(), canceled: false };
    activeRun.current = run;
    const live = () => activeRun.current === run && !run.canceled;
    setScanCancelled(false);
    setScanError(false);
    setCats(null);
    setSystem(null);
    setChosen(new Set());
    setChosenSys(new Set());
    setOpen(null);
    api.invoke('junk:scan', { requestId: run.requestId })
      .then((c) => {
        if (!live()) return;
        setCats(c);
        setChosen(new Set(c.filter(x => x.status === 'complete' && x.items.length && !x.unavailable && !x.privacy && !(x.admin && admin === false)).map(x => x.id)));
      })
      .catch((e) => {
        if (!live()) return;
        onError(e.message);
        setScanError(true);
        setCats([]);
      });
    api.invoke('junk:scanSystem')
      .then(c => { if (live()) setSystem(c); })
      .catch(() => { if (live()) setSystem([]); });
    return () => {
      if (activeRun.current === run) discardReviewSession();
      run.canceled = true;
      api.invoke('junk:scanCancel', { requestId: run.requestId }).catch(() => {});
      if (activeRun.current === run) activeRun.current = null;
    };
  }, [scanRun]);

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
  const picked = (cats || []).filter((c) => c.status === 'complete' && !c.unavailable && chosen.has(c.id));
  const total = picked.reduce((n, c) => n + c.bytes, 0);
  const count = picked.reduce((n, c) => n + c.items.length, 0);
  const sysPicked = (system || []).filter((c) => chosenSys.has(c.id));

  useEffect(() => {
    if (scanRun === 0) return onStatus('Cleaner');
    if (!cats) return onStatus('Scanning for junk files');
    const all = cats.reduce((n, c) => n + (c.bytes ?? 0), 0);
    if (!cats.length || cats.some(c => !c.unavailable && !['complete', 'missing'].includes(c.status))) return onStatus('Cleaner scan incomplete - unverified categories cannot be cleaned');
    onStatus(`${formatBytes(all)} of junk files found, ${formatBytes(total)} selected`);
  }, [cats, total, scanRun]);

  const shown = useMemo(() => {
    const q = filter.trim().toLowerCase();
    return (cats || []).filter((c) => !q || `${tx(c.label)} ${tx(c.detail)}`.toLowerCase().includes(q));
  }, [cats, filter]);

  const toggle = (id) =>
    setChosen((s) => {
      const n = new Set(s);
      n.has(id) ? n.delete(id) : n.add(id);
      return n;
    });

  if (scanError) return (
    <div className="list-empty-actionable">
      <div>{tx("Cleaner scan failed. Nothing was cleaned.")}</div>
      <button className="btn" onClick={() => setScanRun(n => n + 1)}>{tx("Scan Again")}</button>
    </div>
  );  if (scanCancelled) return (
    <div className="list-empty-actionable">
      <div>{tx("Scan cancelled — nothing was cleaned.")}</div>
      <button className="btn" onClick={() => setScanRun((n) => n + 1)}>{tx("Scan Again")}</button>
    </div>
  );
  if (scanRun === 0 && !scanCancelled) return (
    <div className="list-empty-actionable">
      <div>{tx("Nothing is scanned until you start it. The scan only reads the known junk folders; cleaning still asks for confirmation.")}</div>
      <button className="btn" onClick={() => setScanRun((n) => n + 1)}>{tx("Scan for junk files")}</button>
    </div>
  );
  if (!cats) return (
    <div className="list-empty-actionable">
      <div>{tx("Scanning temporary files, crash dumps and caches…")}</div>
      <button className="btn" onClick={cancelScan}>{tx("Cancel Scan")}</button>
    </div>
  );

  return (
    <div className="debloat junk">
      <div className="debloat-bar">
        <span className="legend">{tx("Temporary files, crash dumps, error reports and caches that Windows and programs recreate when needed. The registry is not touched.")}</span>
        <span className="debloat-actions">
          <button className="btn" onClick={() => setScanRun(n => n + 1)}>{tx("Scan Again")}</button>
          <button type="button" className="btn" disabled={!(cats || []).some(c => !c.unavailable && c.status === 'complete' && c.items.length) || !!reviewState} onClick={openReview}>{tx('Review files (preview)')}</button>
          <button className="restart-explorer" disabled={!count && !sysPicked.length} onClick={() => { const items = cleanupItems(picked); if (items.length !== count) { onError("Cleaner scan changed. Scan again before cleaning."); return; } onClean(items, picked, total, sysPicked); }}>{tx("Clean ")}{count ? `${formatBytes(total)}` : tx("Selected")}
            {sysPicked.length ? tx(" + {p0} Windows clean-up{p1}", { p0: (sysPicked.length), p1: (sysPicked.length === 1 ? '' : 's') }) : ''}
          </button>
        </span>
      </div>
      <p className="muted">{tx('Review files is a read-only preview. The existing Clean action is separate and unchanged.')}</p>
      {reviewState && <CleanerReviewPreviewDialog categories={cats || []} state={reviewState} onClose={closeReview} />}
      {shown.length === 0 && <div className="list-empty">{tx("No categories match.")}</div>}
      <section className="tweak-group">
        {shown.map((c) => {
          const needsAdmin = c.admin && admin === false;
          return (
            <div key={c.id}>
              <label className={`tweak junk-row ${chosen.has(c.id) ? 'on' : 'off'} ${c.items.length ? '' : 'empty'}`}>
                <input type="checkbox" checked={chosen.has(c.id)} disabled={c.unavailable || c.status !== 'complete' || !c.items.length} onChange={() => toggle(c.id)} />
                <span className="tweak-text">
                  <span className="tweak-title">{tx(c.label)}</span>
                  <span className="tweak-detail">{tx(c.detail)}</span>
                </span>
                <span className="tweak-tags">
                  <span className="junk-size">{c.unavailable ? tx("Unavailable") : c.status === "missing" ? tx("Folder not found") : c.status === "partial" ? tx("Incomplete scan") : c.status === "canceled" ? tx("Cancelled") : c.status !== "complete" ? tx("Scan failed") : c.items.length ? formatBytes(c.bytes) : tx("No eligible files")}</span>
                  {c.items.length > 0 && (
                    <button
                      className="link junk-count"
                      onClick={(e) => {
                        e.preventDefault();
                        setOpen(open === c.id ? null : c.id);
                      }}
                    >
                      {c.items.length.toLocaleString()}{tx(" item")}{c.items.length === 1 ? '' : tx("s")} {open === c.id ? '▴' : '▾'}
                    </button>
                  )}
                  {c.admin && !c.unavailable && <span className={`fx fx-admin ${needsAdmin ? 'warn' : ''}`} title={needsAdmin ? tx("Restart as Administrator to clean this") : undefined}>{tx("Admin")}</span>}
                </span>
              </label>
              {open === c.id && (
                <div className="junk-items">
                  {[...c.items]
                    .sort((a, b) => b.bytes - a.bytes)
                    .slice(0, 300)
                    .map((i) => (
                      <div key={i.path} className="junk-item">
                        <span className="path">{i.path}</span>
                        <span className="muted">{formatBytes(i.bytes)}</span>
                      </div>
                    ))}
                  {c.items.length > 300 && <div className="muted junk-item">{tx("…and ")}{(c.items.length - 300).toLocaleString()}{tx(" more")}</div>}
                </div>
              )}
            </div>
          );
        })}
      </section>
      <section className="tweak-group">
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
      </section>
      <p className="footnote junk-note">{tx("Recovery requires the exact Recycle Bin copy to remain available. Review Change History before emptying it. No whole folders or protected browser data are eligible.")}</p>
    </div>
  );
}
