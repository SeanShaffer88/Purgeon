// Scheduled maintenance: a weekly Windows scheduled task that runs "Purgeon --maintenance".
// Each run takes a snapshot, cleans the chosen junk categories (Recycle Bin ones only, never the
// permanent Windows clean-ups), applies the backup limits and writes a short report. It never
// uninstalls anything, and its cleanups are undoable from Change History like any other.
import { sys } from './sys.js';
import * as path from './winpath.js';
import * as tasks from './tasks.js';
import * as junk from './junk.js';
import * as snapshots from './snapshots.js';
import * as backups from './backups.js';
import * as history from './history.js';
import { summarizeResults } from './result-summary.js';

export const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
export const DEFAULTS = { enabled: false, day: 'Sunday', time: '10:00', snapshot: true, junk: ['usertemp', 'dumps', 'wer', 'thumbs', 'shaders'], health: false };

let dir = '';
export const setRoot = async (d) => {
  dir = d;
  await sys.makeDir(dir);
};

// The task as Windows has it: { registered, nextRun, lastRun, lastResult }.
export async function status() {
  return tasks.ownedStatus('maintenance');
}

// Creates or removes the weekly task to match the settings.
export async function apply(settings) {
  const m = { ...DEFAULTS, ...settings };
  if (!DAYS.includes(m.day) || !/^([01]\d|2[0-3]):[0-5]\d$/.test(m.time)) throw new Error('Choose a day and a time like 10:00.');
  return tasks.configureOwned('maintenance', m.enabled, { day: m.day, time: m.time });
}

const fmt = (b) => (b < 1048576 ? `${(b / 1024).toFixed(0)} KB` : b < 1073741824 ? `${(b / 1048576).toFixed(1)} MB` : `${(b / 1073741824).toFixed(2)} GB`);

// One maintenance run. `limits` are the backup limits from the settings.
export async function run(settings, limits = {}) {
  const m = { ...DEFAULTS, ...settings };
  const lines = [`Purgeon maintenance, ${new Date().toLocaleString()}`, ''];
  const operationResults = [];
  const wanted = (m.junk || []).filter(id => junk.CATEGORIES.some(c => c.id === id));
  const scanned = wanted.length ? await junk.scan(Date.now(), { categoryIds: wanted }) : [];
  const unavailable = scanned.filter(c => c.unavailable);
  if (unavailable.length) lines.push("Junk categories unavailable: " + unavailable.map(c => c.label).join(", ") + ".");
  const incomplete = scanned.filter(junk.scanIncomplete);
  const cats = incomplete.length ? [] : scanned.filter(c => !c.unavailable && c.status === 'complete' && c.items.length);
  const count = cats.reduce((n, c) => n + c.items.length, 0);
  let scanComplete = incomplete.length === 0;
  let blocked = !scanComplete;
  const blockScan = detail => {
    lines.push(detail + ". Junk removal and backup pruning skipped.");
    operationResults.push({ kind: 'junk', path: 'Cleaner scan', ok: false, uncertain: true, detail });
    blocked = true;
    scanComplete = false;
  };
  if (blocked) blockScan("Cleaner scan incomplete: " + incomplete.map(c => c.label + " (" + c.status + ")").join(", "));
  else if (junk.cleanupItems(cats).length !== count) blockScan("Cleaner scan changed before maintenance");
  if (m.snapshot && !blocked) {
    const meta = await snapshots.take("Weekly maintenance " + new Date().toISOString().slice(0, 10), 'quick').catch(e => ({ error: e.message }));
    lines.push(meta.error ? "Snapshot failed: " + meta.error : meta.cancelled ? 'Snapshot cancelled.' : "Snapshot taken: " + meta.name);
    blocked = !!meta.error || meta.cancelled === true;
    if (blocked) lines.push('Cleanup and backup pruning skipped because the requested snapshot failed.');
  }
  if (!blocked && wanted.length) {
    const items = junk.cleanupItems(cats);
    if (items.length !== count) blockScan("Cleaner scan changed before cleanup");
    else if (items.length) {
      const bytes = cats.reduce((n, c) => n + c.bytes, 0);
      const title = "Weekly maintenance junk (" + cats.map(c => c.label).join(", ") + ")";
      const { backupId, results: cleanupResults, summary: cleanupSummary } = await backups.removeItems({ title, items });
      operationResults.push(...cleanupResults);
      if (cleanupResults.some(row => !row.ok)) { blocked = true; scanComplete = false; lines.push('Backup pruning skipped because some junk files could not be rechecked or removed.'); }
      lines.push("Junk files: removed " + (cleanupSummary?.removed ?? cleanupResults.filter(r => r.ok && !/already gone/i.test(r.detail)).length) + ", already gone " + (cleanupSummary?.alreadyGone ?? 0) + ", skipped " + (cleanupSummary?.skipped ?? 0) + ", failed " + (cleanupSummary?.failed ?? 0) + ", uncertain " + (cleanupSummary?.uncertain ?? 0) + " (about " + fmt(bytes) + " selected).");
      if (backupId) await history.record({ type: 'Removal', title: "Removed items: " + title, detail: "Recovery Package " + backupId, undo: { channel: 'backups:restore', arg: backupId } });
    } else lines.push(scanned.some(c => c.status === 'complete') ? 'Junk files: no eligible files found in completed categories.' : 'Junk files: no selected folders were available.');
  }  if (m.health) {
    const { runChecks } = await import('./health.js');
    const { list: startupList } = await import('./startup.js');
    const startupCount = await startupList().then((l) => l.length).catch(() => null);
    const health = await runChecks({ startupCount }).catch(() => null);
    if (health) {
      lines.push(`Health check: ${health.summary.text}`);
      for (const c of health.checks.filter((x) => x.status === 'warn' || x.status === 'fail')) lines.push(`  - ${c.label}: ${c.detail}`);
    } else lines.push('Health check: could not run.');
  }
  if (!blocked) {
    const pruneLimits = { maxDays: Number(limits.backupMaxDays) || 0, maxMB: Number(limits.backupMaxMB) || 0 };
    try {
      const plan = await backups.planPrune(pruneLimits);
      const removed = await backups.prune(pruneLimits);
      const removedIds = new Set(removed);
      for (const row of plan.results) {
        if (removedIds.has(row.backupId)) operationResults.push({ ...row, ok: true, outcome: 'removed', detail: `Permanently pruned “${row.name}” (${row.backupId}).` });
        else operationResults.push({ ...row, ok: false, uncertain: true, outcome: 'uncertain', detail: `Could not confirm whether “${row.name}” was pruned.` });
      }
      if (removed.length) lines.push(`Backup limits: ${removed.length} old backups permanently pruned.`);
    } catch (error) {
      operationResults.push({ kind: 'backup', path: 'Backup limits', ok: false, uncertain: true, detail: `Could not confirm backup pruning: ${error?.message || error}` });
      lines.push('Backup limits: pruning outcome could not be confirmed.');
    }
  }
  const summary = summarizeResults(operationResults);
  lines.push(`Maintenance results: removed ${summary.removed}, already gone ${summary.alreadyGone}, skipped ${summary.skipped}, failed ${summary.failed}, uncertain ${summary.uncertain}.`);
  const report = path.join(dir, `${new Date().toISOString().slice(0, 10)}.txt`);
  await sys.writeText(report, lines.join('\r\n') + '\r\n');
  await history.record({ type: 'Maintenance', title: 'Weekly maintenance ran', detail: lines.slice(2).join(' ') || 'Nothing to do' });
  return { report, lines, results: operationResults, summary, scanComplete };
}

// Read-only preview for the selected weekly maintenance settings. It never snapshots,
// removes files, prunes backups, writes a report, or records history.
export async function preview(settings, limits = {}) {
  const m = { ...DEFAULTS, ...settings };
  const wanted = new Set((m.junk || []).filter((id) => junk.CATEGORIES.some((category) => category.id === id)));
  const scanned = await junk.scan(Date.now(), { categoryIds: [...wanted] });
  const unavailableCategories = scanned.filter(c => c.unavailable).map(c => ({ id: c.id, label: c.label, detail: c.detail }));
  const incomplete = scanned.filter(junk.scanIncomplete);
  const categories = incomplete.length ? [] : scanned.filter(category => !category.unavailable && category.status === 'complete' && category.items.length);
  const items = junk.cleanupItems(categories);
  const stale = items.length !== categories.reduce((n, c) => n + c.items.length, 0);
  const junkPlan = !stale && categories.length
    ? await backups.planRemoval({ items })
    : { results: [], summary: summarizeResults([], true) };
  const recheckFailed = junkPlan.results.some(row => !row.ok);
  const prunePlan = incomplete.length || stale || recheckFailed ? { results: [], summary: summarizeResults([], true) } : await backups.planPrune({
    maxDays: Number(limits.backupMaxDays) || 0,
    maxMB: Number(limits.backupMaxMB) || 0,
  });
  const results = [
    ...incomplete.map(c => ({ kind: 'junk', path: c.label, ok: false, uncertain: true, detail: 'Cleaner scan incomplete (' + c.status + '); no cleanup or backup pruning planned.' })),
    ...(stale ? [{ kind: 'junk', path: 'Cleaner scan', ok: false, uncertain: true, detail: 'Cleaner scan changed; no cleanup or backup pruning planned.' }] : []),
    ...junkPlan.results,
    ...prunePlan.results,
  ];
  const summary = summarizeResults(results, true);
  return {
    readOnly: true,
    unavailableCategories,
    scanComplete: incomplete.length === 0 && !stale && !recheckFailed,
    scanCategories: scanned.map(({ id, status, roots }) => ({ id, status, roots })),
    snapshot: m.snapshot ? { selected: true, detail: incomplete.length || stale || recheckFailed ? 'Snapshot held because Cleaner scan is incomplete.' : 'Would take a Quick snapshot before cleanup.' } : { selected: false, detail: 'No snapshot selected.' },
    summary: {
      ...summary,
      wouldRecycle: junkPlan.summary?.wouldRemove || 0,
      wouldPrune: prunePlan.summary?.wouldRemove || 0,
    },
    results,
  };
}
