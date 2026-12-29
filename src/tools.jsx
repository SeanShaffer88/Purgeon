import { tx } from './backend/i18n.js';
import { useEffect, useState } from 'react';
import { Dialog } from './core-dialog.jsx';

const api = window.api;

// Tools › Who Owns This: which installed program a file, folder or registry key belongs to.
export function WhoOwnsDialog({ initial = '', onClose }) {
  const [target, setTarget] = useState(initial);
  const [results, setResults] = useState(null);
  const [busy, setBusy] = useState(false);
  const check = async (t = target) => {
    if (!t.trim()) return;
    setBusy(true);
    try {
      setResults(await api.invoke('owners:who', t.trim()));
    } finally {
      setBusy(false);
    }
  };
  useEffect(() => {
    if (initial) check(initial);
  }, []);
  const browse = async (folder) => {
    const p = await api.invoke('owners:pick', folder);
    if (p) {
      setTarget(p);
      check(p);
    }
  };
  return (
    <Dialog
      title={tx("Who Owns This?")}
      onClose={onClose}
      width={680}
      buttons={
        <>
          <button className="primary" disabled={!target.trim() || busy} onClick={() => check()}>
            {busy ? tx("Checking…") : tx("Check")}
          </button>
          <button onClick={onClose}>{tx("Close")}</button>
        </>
      }
    >
      <p className="heading">{tx("Find out which installed program a file, folder or registry key belongs to.")}</p>
      <div className="field-row">
        <input autoFocus title={tx("A file or folder path, or a registry key such as HKEY_CURRENT_USER\\Software\\Something")} value={target} placeholder={tx("C:\\ProgramData\\Something  or  HKEY_CURRENT_USER\\Software\\Something")} onChange={(e) => setTarget(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && check()} />
        <button onClick={() => browse(true)}>{tx("Folder…")}</button>
        <button onClick={() => browse(false)}>{tx("File…")}</button>
      </div>
      {results && (
        <div className="tree owners">
          {results.length === 0 && <div className="empty-box">{tx("No installed program matches it. It may be a leftover; Tools › Find Orphaned Leftovers looks for these.")}</div>}
          {results.map((r) => (
            <div key={r.name} className="tree-item">
              <span className={`score ${r.score >= 90 ? 'hi' : r.score >= 60 ? 'mid' : 'lo'}`}>{r.score ? `${r.score}%` : '—'}</span>
              <b>{r.name}</b>
              <span className="muted">{r.why}</span>
            </div>
          ))}
        </div>
      )}
    </Dialog>
  );
}

// Tools › Program Updates: newer versions available through winget, updated silently.
export function UpdatesDialog({ onUpdate, onClose }) {
  const [state, setState] = useState({ loading: true, version: '', list: [], error: '' });
  const [chosen, setChosen] = useState(new Set());
  useEffect(() => {
    (async () => {
      const version = await api.invoke('winget:available').catch(() => '');
      if (!version) return setState({ loading: false, version: '', list: [], error: 'winget (Windows Package Manager) is not installed. It comes with the App Installer app from the Microsoft Store.' });
      try {
        const list = await api.invoke('winget:upgrades');
        setState({ loading: false, version, list, error: '' });
        setChosen(new Set(list.map((u) => u.id)));
      } catch (e) {
        setState({ loading: false, version, list: [], error: e.message });
      }
    })();
  }, []);
  const toggle = (id) =>
    setChosen((s) => {
      const n = new Set(s);
      n.has(id) ? n.delete(id) : n.add(id);
      return n;
    });
  return (
    <Dialog
      title={tx("Program Updates")}
      onClose={onClose}
      width={720}
      buttons={
        <>
          <span className="button-hint">{chosen.size}{tx(" selected")}</span>
          <button className="primary" disabled={!chosen.size} onClick={() => onUpdate(state.list.filter((u) => chosen.has(u.id)))}>{tx("Update Selected")}</button>
          <button onClick={onClose}>{tx("Close")}</button>
        </>
      }
    >
      <p className="heading">{tx("Newer versions available through winget, the Windows Package Manager")}{state.version ? ` (${state.version})` : ''}.</p>
      {state.loading && <div className="empty-box">{tx("Checking for updates…")}</div>}
      {state.error && <div className="error-box">{state.error}</div>}
      {!state.loading && !state.error && !state.list.length && <div className="empty-box">{tx("Everything winget knows about is up to date.")}</div>}
      {state.list.length > 0 && (
        <div className="tree">
          {state.list.map((u) => (
            <label key={u.id} className="tree-item">
              <input type="checkbox" checked={chosen.has(u.id)} onChange={() => toggle(u.id)} />
              <span className="path">
                <b>{u.name}</b> <span className="muted">{u.id}</span>
              </span>
              <span className="compare-extra">
                {u.version === 'Unknown' ? tx("version unknown") : u.version} → {u.available}
              </span>
            </label>
          ))}
        </div>
      )}
      <p className="footnote">{tx("Updates run silently one after another. Updating accepts each package's license terms. A restore point is offered first if Create Restore Points is on.")}</p>
    </Dialog>
  );
}

// Tools › Scheduled Maintenance: a weekly snapshot, junk clean-up and backup limits.
export function MaintenanceDialog({ settings, categories, status, onSave, onRunNow, onPreview, onClose }) {
  const [m, setM] = useState(settings);
  const [preview, setPreview] = useState(null);
  const [previewBusy, setPreviewBusy] = useState(false);
  const [previewError, setPreviewError] = useState('');
  const [needsPreview, setNeedsPreview] = useState(!settings.enabled);
  const set = (patch, { invalidatePreview = true } = {}) => {
    setM((x) => ({ ...x, ...patch }));
    if (invalidatePreview) {
      setPreview(null);
      setNeedsPreview(true);
    }
    setPreviewError('');
  };
  const toggleJunk = (id) => set({ junk: m.junk.includes(id) ? m.junk.filter((x) => x !== id) : [...m.junk, id] });
  const showPreview = async () => {
    setPreviewBusy(true);
    setPreviewError('');
    try {
      const result = await onPreview(m);
      if (!result?.readOnly || !Array.isArray(result.results) || !result.summary) throw new Error('Preview could not be confirmed.');
      setPreview(result);
      setNeedsPreview(false);
    }
    catch (error) { setPreviewError(error?.message || 'Preview could not be loaded.'); }
    finally { setPreviewBusy(false); }
  };
  const save = () => {
    if (m.enabled && needsPreview) {
      setPreviewError('Preview the selected changes before enabling weekly maintenance.');
      return;
    }
    onSave(m);
  };
  return (
    <Dialog
      title={tx("Scheduled Maintenance")}
      onClose={onClose}
      width={600}
      buttons={
        <>
          <button onClick={showPreview} disabled={previewBusy}>{previewBusy ? tx("Previewing…") : tx("Preview Changes")}</button>
          <button onClick={onRunNow} disabled={previewBusy}>{tx("Run Now")}</button>
          <button className="primary" onClick={save} disabled={previewBusy || (m.enabled && needsPreview)}>{tx("Save")}</button>
          <button onClick={onClose}>{tx("Cancel")}</button>
        </>
      }
    >
      <p className="heading">{tx("Once a week, Windows runs Purgeon in the background to keep things tidy. Programs are never uninstalled. Cleanup recovery depends on retained records and Recycle Bin copies.")}</p>
      <label className="check-row">
        <input type="checkbox" checked={m.enabled} disabled={previewBusy} onChange={(e) => set({ enabled: e.target.checked }, { invalidatePreview: false })} />{tx(" Run weekly maintenance")}</label>
      <div className="field-row maintenance-when">
        <select title={tx("The day of the week maintenance runs")} value={m.day} disabled={previewBusy} onChange={(e) => set({ day: e.target.value }, { invalidatePreview: false })}>
          {['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'].map((d) => (
            <option key={d}>{d}</option>
          ))}
        </select>
        <input title={tx("The time of day maintenance runs, like 10:00. If the PC is off then, it runs when it is next on.")} value={m.time} disabled={previewBusy} onChange={(e) => set({ time: e.target.value.trim() }, { invalidatePreview: false })} placeholder="10:00" />
      </div>
      <label className="check-row">
        <input type="checkbox" checked={m.snapshot} disabled={previewBusy} onChange={(e) => set({ snapshot: e.target.checked })} />{tx(" Take a Quick snapshot")}</label>
      <div className="field">{tx("Clean these junk files (to the Recycle Bin)")}</div>
      <div className="maintenance-junk">
        {categories.map((c) => (
          <label key={c.id} className="check-row">
            <input type="checkbox" checked={!c.unavailable && m.junk.includes(c.id)} disabled={previewBusy || c.unavailable} onChange={() => toggleJunk(c.id)} /> {tx(c.label)} {c.unavailable && tx("(Unavailable)")}
          </label>
        ))}
      </div>
      <p className="footnote">
        {status?.registered ? tx("Scheduled. Next run: {p0}{p1}.", { p0: (status.nextRun ? new Date(status.nextRun).toLocaleString() : 'not set'), p1: (status.lastRun ? ` · last run ${new Date(status.lastRun).toLocaleString()}` : '') }) : tx("Not scheduled.")}{tx(" Backup limits from Tools › Backup Settings are applied too. Windows' own permanent clean-ups are never run automatically.")}</p>
      {m.enabled && needsPreview && <p className="footnote" role="status">{tx("Preview the selected changes before enabling weekly maintenance.")}</p>}
      {previewError && <p role="alert" className="footnote">{tx(previewError)}</p>}
      {preview && (
        <section aria-label={tx("Maintenance preview")} aria-live="polite" style={{ borderTop: '1px solid var(--line)', marginTop: 12, paddingTop: 10 }}>
          <h3>{tx("Preview only · nothing changed")}</h3>
          <p>{tx(preview.snapshot?.detail || '')}</p>
          {!!preview.unavailableCategories?.length && <p role="status">{tx("Unavailable categories:")} {preview.unavailableCategories.map(c => c.label).join(', ')}</p>}
          <p>{tx("Would recycle {p0}; permanently prune {p1}; already gone {p2}; skipped {p3}; failed {p4}; uncertain {p5}.", {
            p0: preview.summary?.wouldRecycle || 0,
            p1: preview.summary?.wouldPrune || 0,
            p2: preview.summary?.alreadyGone || 0,
            p3: preview.summary?.skipped || 0,
            p4: preview.summary?.failed || 0,
            p5: preview.summary?.uncertain || 0,
          })}</p>
          <div style={{ maxHeight: 240, overflow: 'auto' }}>
            {preview.results?.map((row, index) => (
              <div key={`${row.kind}-${row.path}-${index}`} className="result">
                <strong>{row.name || row.path}</strong>
                <div className="muted">{tx(row.detail)}</div>
                <div className="muted">{tx("Why selected: {p0}", { p0: row.reason || 'Selection reason not recorded.' })}</div>
                <div className="muted">{tx("Recovery: {p0}", { p0: row.recovery?.detail || 'Recovery information not recorded.' })}</div>
              </div>
            ))}
            {!preview.results?.length && <p className="muted">{tx("Nothing selected would be recycled or pruned.")}</p>}
          </div>
        </section>
      )}
    </Dialog>
  );
}
