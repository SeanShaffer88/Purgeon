import { tx } from './backend/i18n.js';
import { useEffect, useMemo, useRef, useState } from 'react';
import { formatBytes } from './format.js';
import { crumbsOf, parentOf, shareText, sortEntries } from './backend/diskusage.js';

const api = window.api;

const signedBytes = (b) => (b > 0 ? `+${formatBytes(b)}` : b < 0 ? `-${formatBytes(-b)}` : '0 B');
const fileLabel = (p) => p.split(/[\\/]/).filter(Boolean).pop() || p;
const scanDate = (iso) => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleString();
};

// "What grew?": pick two PurgeonDiskGrowth snapshots, an older and a newer
// one, and see which folders grew. Read-only — nothing here changes anything.
export function WhatGrewPanel({ onError, onStatus }) {
  const [oldPath, setOldPath] = useState(null);
  const [newPath, setNewPath] = useState(null);
  const [report, setReport] = useState(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (report) return onStatus(`${report.root}: ${signedBytes(report.totalDeltaBytes)} between the two scans`);
    return onStatus('What grew?');
  }, [report]);

  const pick = async (which) => {
    try {
      const file = await api.invoke('disk:pickSnapshot');
      if (!file) return;
      if (which === 'old') setOldPath(file);
      else setNewPath(file);
    } catch (e) {
      onError(e.message);
    }
  };

  const compare = async () => {
    setBusy(true);
    try {
      // A failed compare keeps the current report on screen.
      setReport(await api.invoke('disk:compareGrowth', { oldPath, newPath }));
    } catch (e) {
      onError(e.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="growth-view">
      <p className="disk-note">{tx('Pick two snapshot files made by PurgeonDiskGrowth: an older scan and a newer scan of the same folder. This view only reads the files. It deletes nothing.')}</p>
      <div className="disk-nav">
        <button className="debloat-button" onClick={() => pick('old')} title={tx('Choose the older snapshot file')}>{tx('Older snapshot')}{oldPath ? `: ${fileLabel(oldPath)}` : ''}</button>
        <button className="debloat-button" onClick={() => pick('new')} title={tx('Choose the newer snapshot file')}>{tx('Newer snapshot')}{newPath ? `: ${fileLabel(newPath)}` : ''}</button>
        <button className="debloat-button" disabled={!oldPath || !newPath || busy} onClick={compare} title={tx('Compare the two snapshots')}>{tx('Compare')}</button>
      </div>
      {!report && <div className="list-empty">{tx('No comparison yet. Pick both snapshots, then choose Compare.')}</div>}
      {report && (
        <>
          <p className="disk-note">
            {report.root} · {scanDate(report.oldCreatedAt)} → {scanDate(report.newCreatedAt)} · {formatBytes(report.totalOldBytes)} → {formatBytes(report.totalNewBytes)} ({signedBytes(report.totalDeltaBytes)})
          </p>
          <table className="growth-table">
            <thead>
              <tr><th scope="col">{tx('Folder')}</th><th scope="col">{tx('Before')}</th><th scope="col">{tx('After')}</th><th scope="col">{tx('Change')}</th><th scope="col">{tx('Change %')}</th></tr>
            </thead>
            <tbody>
              {report.rows.map((r) => (
                <tr key={r.folder}>
                  <td>{r.folder}</td>
                  <td>{formatBytes(r.oldBytes)}</td>
                  <td>{formatBytes(r.newBytes)}</td>
                  <td>{signedBytes(r.deltaBytes)}</td>
                  <td>{r.percent == null ? '—' : `${r.percent >= 0 ? '+' : ''}${r.percent.toFixed(1)}%`}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {!report.rows.length && <div className="list-empty">{tx('No subfolders in these snapshots.')}</div>}
        </>
      )}
    </div>
  );
}

// Disk Usage: what's eating the disk, biggest first. Pick a drive, then open
// folders to drill down. Read-only — nothing here changes anything.
export function DiskUsageView({ filter, onError, onStatus }) {
  const [drives, setDrives] = useState(null);
  const [mode, setMode] = useState('browse');
  const [path, setPath] = useState(null);
  const [data, setData] = useState(null); // { entries, total, complete }
  const [scanning, setScanning] = useState(false);
  const run = useRef(0);

  // The folder's contents list at once; folder sizes are then measured in
  // small batches and filled in as they land, so a big drive shows results
  // immediately instead of after every folder has been measured.
  const scan = async (dir) => {
    const id = ++run.current;
    api.invoke('disk:measureCancel').catch(() => { /* Best effort: cancel signal; the scan reports its own outcome. */ });
    setPath(dir);
    setData(null);
    setScanning(true);
    try {
      const listed = await api.invoke('disk:list', dir);
      if (run.current !== id) return; // a newer scan took over
      let entries = listed.entries;
      const totalOf = (rows) => rows.reduce((n, e) => n + Math.max(0, e.bytes), 0);
      setData({ path: dir, entries, total: totalOf(entries), complete: false });
      const folders = entries.filter((e) => e.pending).map((e) => e.path);
      let allMeasured = true;
      for (let i = 0; i < folders.length; i += 3) {
        if (run.current !== id) return;
        const r = await api.invoke('disk:measure', folders.slice(i, i + 3));
        if (run.current !== id) return;
        const byPath = new Map(r.measured.map((m) => [m.path, m]));
        entries = sortEntries(entries.map((e) => (byPath.has(e.path) ? { ...e, bytes: byPath.get(e.path).bytes, partial: byPath.get(e.path).partial, pending: false } : e)));
        setData({ path: dir, entries, total: totalOf(entries), complete: false });
        if (!r.complete) {
          allMeasured = false;
          break;
        }
      }
      if (run.current !== id) return;
      setData({ path: dir, entries, total: totalOf(entries), complete: allMeasured });
    } catch (e) {
      if (run.current === id) onError(e.message);
    } finally {
      if (run.current === id) setScanning(false);
    }
  };

  useEffect(() => {
    let active = true;
    api
      .invoke('disk:drives')
      .then((d) => {
        if (!active) return;
        // Opening the view only lists the drives; a scan starts only when the
        // user picks a drive below.
        setDrives(d);
      })
      .catch((e) => {
        if (!active) return;
        onError(e.message);
        setDrives([]);
      });
    return () => {
      active = false;
      run.current++;
    };
  }, []);

  useEffect(() => {
    if (mode === 'grew') return;
    if (scanning) return onStatus(`Measuring ${path || ''}…`);
    if (data) return onStatus(`${formatBytes(data.total)} in ${data.entries.length} items${data.complete ? '' : ' (scan stopped early)'}`);
    return onStatus('Disk Usage');
  }, [data, scanning, path, mode]);

  const cancel = () => {
    run.current++;
    api.invoke('disk:measureCancel').catch(() => { /* Best effort: cancel signal; the scan reports its own outcome. */ });
    setScanning(false);
  };
  const up = parentOf(path || '');
  const crumbs = useMemo(() => crumbsOf(path || ''), [path]);
  const shown = useMemo(() => {
    const q = (filter || '').trim().toLowerCase();
    return (data?.entries || []).filter((e) => !q || e.name.toLowerCase().includes(q));
  }, [data, filter]);
  const max = shown.reduce((n, e) => Math.max(n, e.bytes), 0);

  return (
    <div className="disk-view">
      <div className="disk-drives" role="group" aria-label={tx('Disk views')}>
        <button className={`drive-chip ${mode === 'browse' ? 'on' : ''}`} aria-pressed={mode === 'browse'} onClick={() => setMode('browse')}>{tx('Browse folders')}</button>
        <button className={`drive-chip ${mode === 'grew' ? 'on' : ''}`} aria-pressed={mode === 'grew'} onClick={() => setMode('grew')}>{tx('What grew?')}</button>
      </div>
      {mode === 'grew' ? (
        <WhatGrewPanel onError={onError} onStatus={onStatus} />
      ) : (
        <>
      <div className="disk-drives" role="group" aria-label={tx("Drives")}>
        {(drives || []).map((d) => (
          <button key={d.root} className={`drive-chip ${path && path.toUpperCase().startsWith(d.root.toUpperCase()) ? 'on' : ''}`} onClick={() => scan(d.root)} title={tx("Show drive {p0} — {p1} free of {p2}", { p0: (d.root), p1: (formatBytes(d.free)), p2: (formatBytes(d.used + d.free)) })}>
            <span className="drive-letter">{d.root}</span>
            <span className="drive-meta">{formatBytes(d.free)}{tx(" free")}</span>
            <span className="drive-track"><span className="drive-fill" style={{ width: `${d.used + d.free > 0 ? Math.round((d.used / (d.used + d.free)) * 100) : 0}%` }} /></span>
          </button>
        ))}
        {drives && !drives.length && <span className="muted">{tx("No drives found.")}</span>}
      </div>

      <div className="disk-nav">
        <button className="debloat-button" disabled={!up || scanning} onClick={() => up && scan(up)} title={tx("Go up one folder")}>{tx("↑ Up")}</button>
        <nav className="disk-crumbs" aria-label={tx("Current folder")}>
          {crumbs.map((c, i) => (
            <span key={c.path}>
              {i > 0 && <span className="crumb-sep">›</span>}
              <button className="crumb" onClick={() => scan(c.path)} title={tx("Open {p0}", { p0: (c.path) })}>{tx(c.label)}</button>
            </span>
          ))}
        </nav>
        {scanning ? (
          <button className="debloat-button" onClick={cancel} title={tx("Stop measuring; what is already measured stays on screen")}>{tx("Cancel")}</button>
        ) : (
          <button className="debloat-button" disabled={!path} onClick={() => path && scan(path)} title={tx("Measure this folder again")}>{tx("Rescan")}</button>
        )}
      </div>

      {!scanning && !data && (
        <div className="list-empty-actionable">
          <div>{tx("Nothing is scanned until you choose a drive above.")}</div>
        </div>
      )}
      {scanning && !data && <div className="list-empty">{tx("Measuring… the biggest folders can take a while.")}</div>}
      {data && !shown.length && <div className="list-empty">{data.entries.length ? tx("Nothing here matches the search.") : tx("This folder is empty, or Purgeon cannot read it.")}</div>}
      {data && !scanning && !data.complete && <div className="disk-note">{tx("Scan stopped — sizes below are what was measured before it stopped.")}</div>}

      <div className="disk-list">
        {shown.map((e) => (
          <div key={e.path} className={`disk-row ${e.dir && !e.link ? 'openable' : ''}`}>
            <button
              className="disk-main"
              disabled={!e.dir || e.link}
              onClick={() => e.dir && !e.link && scan(e.path)}
              title={e.link ? tx("{p0} — a link to another folder; not counted, so nothing is double-counted", { p0: (e.path) }) : e.dir ? tx("Open {p0}", { p0: (e.path) }) : e.path}
            >
              <span className="disk-name">
                {e.name}
                {e.link && <span className="disk-tag">{tx("link · not counted")}</span>}
                {e.pending && <span className="disk-tag">{tx("measuring…")}</span>}
                {e.partial && <span className="disk-tag">{tx("counting stopped early")}</span>}
              </span>
              <span className="disk-bar">
                <span className="disk-fill" style={{ width: `${e.bytes > 0 && max > 0 ? Math.max(1.5, (e.bytes / max) * 100) : 0}%` }} />
              </span>
            </button>
            <span className="disk-size">
              {e.pending ? (
                '…'
              ) : (
                <>
                  {e.partial ? tx("at least ") : ''}
                  {formatBytes(e.bytes)}
                  <span className="disk-share">{shareText(e.bytes, data.total)}</span>
                </>
              )}
            </span>
            <button className="link" onClick={() => api.invoke('disk:open', e).catch((error) => onError(error.message))} title={tx("Open {p0} in Explorer", { p0: (e.dir ? 'this folder' : "this file's folder") })}>{tx("Open")}</button>
          </div>
        ))}
      </div>
        </>
      )}
    </div>
  );
}
