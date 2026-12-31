import { claim } from './ownership.js';
import { summarizeResults } from './result-summary.js';
// Canonical channel dispatcher used by the application and guarded feature facades.
import { sys } from './sys.js';
import * as path from './winpath.js';
import { runCommandLine, runPS, psq } from './shell.js';
import * as registry from './registry.js';
import * as programs from './programs.js';
import * as leftovers from './leftovers.js';
import * as backups from './backups.js';
import { saveCleanupPlan } from './saved-cleanup-plans.js';
import * as shared from './shared.js';
import * as erase from './erase.js';
import * as games from './games.js';
import * as graph from './graph.js';
import * as monitor from './monitor.js';
import * as debloat from './debloat.js';
import * as dns from './dns.js';
import * as restore from './restore.js';
import * as measure from './measure.js';
import * as startup from './startup.js';
import { traceStartup, traceTask } from './persistence-trace.js';
import * as history from './history.js';
import * as snapshots from './snapshots.js';
import * as junk from './junk.js';
import { createCleanerReviewService } from './cleaner-review-service.js';
import * as groups from './groups.js';
import * as installers from './installers.js';
import * as safety from './safety.js';
import * as log from './log.js';
import * as datadamage from './datadamage.js';
import * as owners from './owners.js';
import * as winget from './winget.js';
import * as trusted from './trusted.js';
import * as updatecheck from './updatecheck.js';
import * as duplicates from './duplicates.js';
import * as appdupes from './appdupes.js';
import * as selfhealth from './selfhealth.js';
import * as policy from './policy.js';
import { readSettings, writeSettings, DEFAULT_SETTINGS } from './settings.js';
import { createLazyModule } from './lazy-module.js';
// Cold-path modules are loaded on first use (lazy) to speed up startup:
// transfer, archive, insights, maintenance, queue, explore, browsers, portable,
// shellmenu, report, ctxmenu, installwatch, trials.
const lazyModule = (name) => createLazyModule(() => import(`./${name}.js`));
const lazyNamespace = (loader) => new Proxy({}, { get: (_target, key) => key === 'then' ? undefined : async (...args) => (await loader.get())[key](...args) });
const lazyTransfer = lazyModule('transfer');
const lazyArchive = lazyModule('archive');
const lazyInsights = lazyModule('insights');
const lazyExplore = lazyModule('explore');
const lazyBrowsers = lazyModule('browsers');
const lazyPortable = lazyModule('portable');
const lazyShellmenu = lazyModule('shellmenu');
const lazyReport = lazyModule('report');
const lazyCtxmenu = lazyModule('ctxmenu');
import * as running from './running.js';
import * as maintenance from './maintenance.js';
import * as queue from './queue.js';
import * as drivers from './drivers.js';
import { driverRetirementAdvice } from './driver-retirement-advisor.js';
import * as trials from './trials.js';
const explore = lazyNamespace(lazyExplore);
import * as diskusage from './diskusage.js';
import { compareSnapshotTexts } from './disk-growth.js';
import * as processes from './processes.js';
import * as power from './power.js';
import * as restoremgr from './restoremgr.js';
import * as boot from './boot.js';
import * as eventlogs from './eventlogs.js';
import * as securitySoftware from './security-software.js';
import * as health from './health.js';
import * as tasks from './tasks.js';
import * as cookierules from './cookierules.js';
const browsers = lazyNamespace(lazyBrowsers);
const portable = lazyNamespace(lazyPortable);
import { classifyForPortable } from './portable-classification.js';
const shellmenu = lazyNamespace(lazyShellmenu);
const report = lazyNamespace(lazyReport);
const ctxmenu = lazyNamespace(lazyCtxmenu);
import * as autostart from './autostart.js';
import * as installwatch from './installwatch.js';
// New modules (enhancements): i18n, schedule, associations, restorepoint, plugins, sync, profiler.
const lazyI18n = lazyModule('i18n');
const i18n = lazyNamespace(lazyI18n);
import * as schedule from './schedule.js';
const lazyAssociations = lazyModule('associations');
const associations = lazyNamespace(lazyAssociations);
import * as restorepoint from './restorepoint.js';
import * as plugins from './plugins.js';
import * as sync from './sync.js';
import * as profiler from './profiler.js';
import { collectSysInfo } from './sysinfo.js';
import { canRememberConfirmation } from './confirmation-policy.js';

const isAdmin = () => registry.adminCheck();

// Explorer opens folders, documents, programs and web links with the user's defaults.
const open = (target) => sys.launch('explorer.exe', [target]);

const measuredListeners = new Set();
let confirmUI = null;

// Cancellation for the long operations the window can cancel: each run gets a
// fresh stop flag, the matching cancel request flips it, and the operation
// polls it between steps.
let cleanerRun = null;
const cleanerCategoryIds = scope => scope === 'usertemp' ? ['usertemp'] : junk.CATEGORIES.map(c => c.id);
const cleanerReview = createCleanerReviewService({
  capture: scanId => {
    const run = cleanerRun;
    const observation = junk.captureCleanerReview(scanId);
    const expected = run && cleanerCategoryIds(run.scope);
    if (!run || run.canceled || run.token !== scanId || expected.length !== observation.categoryIds.length
      || expected.some((id, index) => id !== observation.categoryIds[index])
      || observation.candidates.some(row => !expected.includes(row.categoryId))) {
      throw new Error('Current Cleaner review scope unavailable');
    }
    return observation;
  },
  currentScope: (requestId, scanId) => cleanerRun?.requestId === requestId && !cleanerRun.canceled && cleanerRun.token === scanId });
const opStops = { measure: null, removeItems: null, cleanSystem: null, diskMap: null, diskScan: null, eraseRun: null, orphanScan: null, restoreRun: null, gamesLoad: null, graphLoad: null, verifyRun: null, healthRun: null };
const newStop = (name) => (opStops[name] = { stopped: false });
const stopOp = (name) => {
  if (opStops[name]) opStops[name].stopped = true;
};

// Inno Setup, NSIS and similar uninstallers keep running from %TEMP% under these names.
async function uninstallerStillRunning() {
  const out = await runPS(
    `@(Get-Process | Where-Object { $_.Path -and ($_.Path -like "$env:TEMP*" -or $_.ProcessName -match '^(unins\\d+|uninst|uninstall|un_a|au_|_iu14D2N|Au_)') }).Count`
  ).catch(() => '0');
  return Number(out.trim()) > 0;
}

// Before a destructive operation, create a Windows restore point when createRestorePoints is on.
// Returns { created, skipped, ...restorepoint fields }.
const maybeCreateRestorePoint = async (kind, description) => {
  const s = await readSettings();
  if (!s.createRestorePoints) return { created: false, skipped: true };
  return restorepoint.create(description);
};

// A confirmation the user disabled is auto-approved. Returns true when the confirmation id
// is in settings.disabledConfirmations.
const isConfirmationDisabled = async (id) => {
  const s = await readSettings();
  return Array.isArray(s.disabledConfirmations) && s.disabledConfirmations.includes(id);
};

let procAlertActive = new Set();
const handlers = {
  'app:isAdmin': isAdmin,
  // Basic PC specs for the status bar's right side, gathered once by the native layer.
  'app:specs': () => ({ cpu: sys.info.cpu || '', ramBytes: sys.info.ramBytes || 0, osName: sys.info.osName || '', osVersion: sys.info.osVersion || '', osBuild: sys.info.osBuild || 0 }),
  'app:sysinfo': () => collectSysInfo(),
  'app:ready': () => (sys.frontendReady ? sys.frontendReady() : undefined),
  // Data files that were found damaged this run (copies kept beside the originals).
  'app:dataDamage': () => datadamage.list(),
  'app:quit': async () => {
    await log.flushNow().catch(() => { /* Best effort: exit path; a failed flush must not block quitting. */ });
    return sys.quit();
  },
  'app:elevate': async () => {
    if (!sys.elevateHandoff) throw new Error('Native elevation handoff is unavailable');
    await sys.elevateHandoff();
    await log.flushNow();
    await sys.quit();
  },
  'settings:get': readSettings,
  'settings:set': async (patch) => writeSettings(patch),
  'restore:create': async ({ description, kind }) => restore.create(description, kind, await isAdmin()),
  'programs:list': (kind) => (kind === 'store' ? programs.listStore() : programs.listDesktop()),
  'programs:removeProvisioned': (pkgName) => programs.removeProvisionedPackage(pkgName),
  'programs:restoreStore': async ({ pkgName, family }) => ({ restored: await programs.restoreStoreApp(pkgName), storeUrl: `ms-windows-store://pdp/?PFN=${family || ''}` }),
  // Each result is delivered to onMeasured listeners as soon as it is ready.
  'programs:measure': (arg) => {
    const list = Array.isArray(arg) ? arg : arg?.list || [];
    const stop = !Array.isArray(arg) && arg?.manual ? newStop('measure') : null;
    return measure.measure(list, (result) => measuredListeners.forEach((fn) => fn(result)), stop ? () => stop.stopped : undefined);
  },
  'programs:measureCancel': () => stopOp('measure'),
  'programs:measureStore': (list) => measure.measureStoreApps(Array.isArray(list) ? list : [], (result) => measuredListeners.forEach((fn) => fn(result))),
  'icons:get': (list) => programs.iconsFor(list),
  'program:runUninstaller': async (program) => {
    // Resolve commands again at action time; never execute a renderer-supplied command.
    const inventory = program.store ? await programs.listStore() : await programs.listDesktop();
    const fresh = inventory.find((p) => p.key === program.key);
    if (!fresh) throw new Error('The selected program is no longer installed. Refresh the list.');
    program = fresh;
    const rp = await maybeCreateRestorePoint('uninstall', `Purgeon: before uninstalling ${program.name}`);
    if (program.store) {
      await programs.removeStoreApp(program.key);
      await (await lazyArchive.get()).add(program, 'store').catch(() => { /* Best effort: bookkeeping; the uninstall result already stands. */ });
      return { ok: true, restorePoint: rp };
    }
    // With Tools › Silent Uninstall turned on, uninstallers whose silent switches are known run without their windows.
    const silent = (await readSettings()).silentUninstall ? (await installers.describe(program)).silent : '';
    const cmd = silent || program.uninstall || program.quiet;
    if (!cmd) return { ok: false, error: 'This program has no uninstall command. Use Action › Force.' };
    const result = { ...(await runCommandLine(cmd)), silent: !!silent };
    // Recorded in the uninstall archive once the program's entry is gone (checked below).
    // Many uninstallers relaunch themselves from %TEMP% and exit at once; wait for the
    // registry entry to disappear for a while before scanning.
    for (let i = 0; i < 120; i++) {
      const q = await registry.queryKey(program.key);
      if (!q.ok) break;
      await new Promise((r) => setTimeout(r, 1000));
      if (i > 3 && !(await uninstallerStillRunning())) break;
    }
    if (!(await registry.queryKey(program.key)).ok) await (await lazyArchive.get()).add(program, 'uninstalled').catch(() => { /* Best effort: bookkeeping; the uninstall result already stands. */ });
    return { ...result, restorePoint: rp };
  },
  'program:scan': (program) => leftovers.scan(program),
  // Read before uninstalling: the installer type and silent switches, the files its installer
  // recorded (these records go away with the uninstall), and what depends on the program.
  'program:prepare': async (program) => {
    const [installer, installerItems, dependencies] = await Promise.all([installers.describe(program), installers.installerItems(program).catch(() => []), safety.dependencyInfo(program).catch(() => null)]);
    return { installer, installerItems, dependencies };
  },
  'program:processes': (location) => leftovers.processesIn(location),
  'program:killProcesses': (ids) => runPS(`Stop-Process -Id ${ids.map(Number).join(',')} -Force -ErrorAction SilentlyContinue`),
  'items:remove': async ({ title, items, owners }) => {
    // Force removals arrive here with the Force flow's title; the policy check is in
    // the operation, so no window path can bypass it.
    if (/^Force\s*[–-]/i.test(String(title || ''))) {
      const blocked = policy.blockedBy(await policy.readPolicy(), 'force');
      if (blocked) throw new Error(blocked);
    }
    const refused = await backups.preflightBlockedFileCleanup(items);
    if (refused) return { ...refused, restorePoint: { created: false, skipped: true } };
    const rp = await maybeCreateRestorePoint('removal', `Purgeon: before removing ${title}`);
    const stop = newStop('removeItems');
    const result = await backups.removeItems({ title, items, owners, shouldStop: () => stop.stopped });
    return { ...result, restorePoint: rp };
  },
  'items:removeCancel': () => stopOp('removeItems'),
  'program:openFolder': async (location) => (location && (await sys.exists(location)) ? (await open(location), '') : 'Folder not found'),
  'program:openRegistry': async (key) => {
    const full = key.replace(/^HKLM\\/i, 'HKEY_LOCAL_MACHINE\\').replace(/^HKCU\\/i, 'HKEY_CURRENT_USER\\');
    await registry.setValue('HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Applets\\Regedit', 'LastKey', 'REG_SZ', `Computer\\${full}`);
    await sys.launch('regedit.exe', ['/m']);
  },
  'program:search': (name) => open(`https://www.google.com/search?q=${encodeURIComponent(name)}`),
  'monitor:status': () => monitor.status(),
  'monitor:pickInstaller': async () => {
    const openDialog = sys.openDialog;
    const file = await openDialog({ title: 'Choose the installer to monitor', multiple: false, filters: [{ name: 'Installers', extensions: ['exe', 'msi', 'msix', 'bat', 'cmd'] }] });
    return typeof file === 'string' ? file : null;
  },
  'monitor:start': (installer) => monitor.start(installer),
  'monitor:launch': (installer) => monitor.launch(installer, open),
  'monitor:finish': (name) => monitor.finish(name),
  'monitor:poll': () => monitor.poll(),
  'monitor:list': () => monitor.list(),
  'monitor:remove': (id) => monitor.remove(id),
  'monitor:setNotes': (args) => monitor.setNotes(args?.id ?? args, args?.notes ?? ''),
  // Disposable snapshot capture with heuristic portable assessment.
  // Records installation changes for assessment and supported recovery.
  'monitor:test-install-start': async ({ installer, name }) => monitor.testInstallStart(installer, name),
  'monitor:test-install-finish': async (name) => {
    const result = await monitor.testInstallFinish(name);
    if (result.cancelled) return result;
    // Classify for portable suitability using the captured items.
    const suitability = await classifyForPortable(result.items);
    return { ...result, portable: suitability.portable, reasons: suitability.reasons };
  },
  'monitor:revert-test-install': async (items) => monitor.revertTestInstall(items),
  'backups:list': () => backups.list(),
  'backups:plan': ({ items, owners, includeImpact }) => backups.planRemoval({ items, owners, includeImpact: includeImpact === true }),
  'backups:savePlan': saveCleanupPlan,
  'backups:forecast': ({ items }) => backups.forecastSize(items),
  'backups:interrupted': () => backups.interrupted(),
  'backups:resolveInterrupted': (action) => backups.resolveInterrupted(action),
  'backups:prune': async () => {
    // The restore point is created only if a backup is really about to be removed:
    // pruning with nothing to remove must not cost a system restore point.
    let rp = { created: false, skipped: true };
    const result = await backups.prune(
      { maxDays: Number((await readSettings()).backupMaxDays) || 0, maxMB: Number((await readSettings()).backupMaxMB) || 0 },
      Date.now(),
      { beforeFirstRemove: async () => { rp = await maybeCreateRestorePoint('prune', 'Purgeon: before pruning old backups under backup limits'); } }
    );
    return { ...result, restorePoint: rp };
  },
  'log:open': () => open(log.folder()),
  'backups:restore': (request) => {
    const stop = newStop('restoreRun');
    const id = typeof request === 'string' ? request : request?.id;
    return backups.restore(id, request?.indexes, () => stop.stopped, { includeReadback: request?.includeReadback === true });
  },
  'backups:restoreCancel': () => stopOp('restoreRun'),
  'backups:restoreEntries': ({ id, indexes, includeReadback }) => {
    const stop = newStop('restoreRun');
    return backups.restore(id, indexes, () => stop.stopped, { includeReadback: includeReadback === true });
  },
  'backups:verifyPackage': (id) => {
    const stop = newStop('verifyRun');
    return backups.verifyPackage(id, () => stop.stopped);
  },
  'backups:verifyCancel': () => stopOp('verifyRun'),
  'shared:components': () => shared.components(),
  'erase:pick': async (folder) => {
    const openDialog = sys.openDialog;
    const picked = await openDialog({ title: folder ? 'Choose a folder to erase the files inside' : 'Choose files to erase', directory: !!folder, multiple: !folder });
    if (!picked) return [];
    return Array.isArray(picked) ? picked : [picked];
  },
  'erase:collect': (paths) => erase.collect(paths),
  'erase:run': async ({ files, pattern }) => {
    const blocked = policy.blockedBy(await policy.readPolicy(), 'erase');
    if (blocked) throw new Error(blocked);
    const stop = newStop('eraseRun');
    return erase.erase({ files, pattern, shouldStop: () => stop.stopped });
  },
  'erase:runCancel': () => {
    stopOp('eraseRun');
    return sys.cancelErase ? sys.cancelErase() : undefined;
  },
  'policy:get': async () => {
    const p = await policy.readPolicy();
    return { ...p, restrictions: policy.activeRestrictions(p) };
  },
  'duplicates:pick': async () => {
    const openDialog = sys.openDialog;
    const picked = await openDialog({ title: 'Choose a folder to scan for duplicate files', directory: true, multiple: false });
    return picked ? [picked] : [];
  },
  'duplicates:scan': (roots) => {
    const stop = newStop('duplicatesScan');
    return duplicates.scan(roots, () => stop.stopped);
  },
  'duplicates:scanCancel': () => stopOp('duplicatesScan'),
  'duplicates:remove': (paths) => duplicates.remove(paths),
  'programs:duplicates': () => appdupes.scan(),
  'selfhealth:check': () => selfhealth.check(),
  'games:list': () => {
    const stop = newStop('gamesLoad');
    return games.list(() => stop.stopped);
  },
  'games:listCancel': () => stopOp('gamesLoad'),
  'graph:graph': () => {
    const stop = newStop('graphLoad');
    return graph.graph(() => stop.stopped);
  },
  'graph:graphCancel': () => stopOp('graphLoad'),
  'graph:program': (program) => graph.programLinks(program),
  // Orphan cleanup is limited to the kinds the standard removal can back up
  // and restore: services and scheduled tasks. Startup entries are shown
  // but not removed here (a Run value is not a whole key).
  'graph:removeOrphan': async (orphan) => {
    const item = orphan.type === 'service' ? { kind: 'service', path: orphan.serviceName || orphan.label } : { kind: 'task', path: orphan.taskPath };
    return backups.removeItems({ title: `Orphaned entry: ${orphan.label}`, items: [item], owners: [] });
  },
  // Cleaning up a gone game's entry goes through the standard backed-up
  // removal: the launcher manifest (or GOG key) is copied into a backup
  // package first, so the cleanup itself can be undone.
  'games:cleanup': async (game) => {
    const item = game.entryKind === 'key' ? { kind: 'key', path: game.entryPath } : { kind: 'file', path: game.entryPath };
    const result = await backups.removeItems({ title: `Leftover entry: ${game.name}`, items: [item], owners: [] });
    return result;
  },
  'backups:remove': (id) => backups.remove(id),
  'snapshots:list': () => snapshots.list(),
  'snapshots:take': ({ name, preset }) => snapshots.take(name, preset),
  'snapshots:remove': (id) => snapshots.remove(id),
  'snapshots:rename': ({ id, name }) => snapshots.rename(id, name),
  'snapshots:compare': ({ before, after }) => snapshots.compare(before, after),
  'snapshots:cancel': () => (sys.cancelSnapshot ? sys.cancelSnapshot() : undefined),
  'snapshots:cleanupItems': ({ before, selected }) => snapshots.cleanupItems(before, selected),
  'junk:scan': async (arg = {}) => {
    if (arg === null || typeof arg !== 'object' || Array.isArray(arg)
      || Object.keys(arg).some(key => !['requestId', 'scope'].includes(key))) throw new Error('Invalid Cleaner scan request');
    const requestId = Object.hasOwn(arg, 'requestId') ? arg.requestId : crypto.randomUUID();
    const scope = Object.hasOwn(arg, 'scope') ? arg.scope : 'all';
    if (typeof requestId !== 'string' || !/^[a-zA-Z0-9-]{1,64}$/.test(requestId)
      || !['all', 'usertemp'].includes(scope)) throw new Error('Invalid Cleaner scan request');
    // Validate the entire fixed scope before invalidating or starting any scan.
    cleanerReview.invalidate();
    const previous = cleanerRun;
    const run = { requestId, scope, canceled: false, token: null };
    cleanerRun = run;
    if (previous) {
      previous.canceled = true;
      if (previous.token) {
        junk.invalidateScan(previous.token);
        sys.cancelScans(previous.token).catch(() => {});
      }
    }
    return junk.scan(Date.now(), {
      categoryIds: cleanerCategoryIds(scope),
      shouldStop: () => run.canceled || cleanerRun !== run,
      onToken: token => { run.token = token; },
    });
  },
  'junk:scanCancel': async ({ requestId } = {}) => {
    const run = cleanerRun;
    if (!run || run.requestId !== requestId) return false;
    cleanerReview.invalidate();
    run.canceled = true;
    if (!run.token) return true;
    junk.invalidateScan(run.token);
    return sys.cancelScans(run.token);
  },
  'junk:reviewInventory': request => cleanerReview.inventory(request),
  'junk:reviewPrepare': request => cleanerReview.prepare(request),
  'junk:reviewDiscard': request => cleanerReview.discard(request),
  'junk:reviewCancel': request => cleanerReview.cancel(request),
  'junk:reviewAcknowledge': request => cleanerReview.acknowledge(request),
  'junk:scanSystem': () => junk.scanSystem(),
  'junk:cleanSystem': async (ids) => {
    // Permanent Windows cleanup is unavailable; no restore point or native work.
    const rp = { created: false, skipped: true };
    const stop = newStop('cleanSystem');
    const result = await junk.cleanSystem(ids, () => stop.stopped);
    // The result is an array; attach the restore point without breaking it
    // (spreading an array into an object would strip its array methods).
    return Object.assign(result, { restorePoint: rp });
  },
  'junk:cleanSystemCancel': () => stopOp('cleanSystem'),
  'drivers:list': () => drivers.listDrivers(),
  'drivers:advisor': driverRetirementAdvice,
  'drivers:candidates': () => drivers.oldDriverCandidates(),
  'drivers:delete': async ({ driverId, inf }) => {
    if (inf !== undefined) throw new Error('Raw INF removal is no longer supported. Refresh the driver inventory and review the native package identity.');
    return drivers.deleteDriver(driverId);
  },
  'drivers:recover': ({ journalId }) => drivers.recoverDriver(journalId),
  'drivers:recovery': ({ journalId }) => drivers.driverRecovery(journalId),
  'programs:insights': async (list) => (await lazyInsights.get()).programInsights(list),
  'programs:recordSizes': async (list) => {
    if ((await readSettings()).recordSizeHistory !== true) return false;
    await (await lazyInsights.get()).recordSizes(list);
    return (await readSettings()).recordSizeHistory === true;
  },
  'programs:sizeHistory': async () => (await lazyInsights.get()).sizeHistory(),
  'files:signatures': async (paths) => Object.fromEntries(await (await lazyInsights.get()).signatures(paths)),
  'security:verifySignature': async ({ path }) => {
    const sigs = await (await lazyInsights.get()).signatures([path]);
    const sig = sigs.get(String(path).toLowerCase());
    return sig ? { status: sig.status, signer: sig.signer } : { status: 'Unknown', signer: '' };
  },
  'owners:who': (target) => owners.whoOwns(target),
  'owners:pick': async (folder) => {
    const openDialog = sys.openDialog;
    const file = await openDialog({ title: folder ? 'Choose a folder' : 'Choose a file', directory: !!folder, multiple: false });
    return typeof file === 'string' ? file : null;
  },
  'orphans:scan': () => {
    const stop = newStop('orphanScan');
    return owners.orphans(Date.now(), () => stop.stopped);
  },
  'orphans:scanCancel': () => stopOp('orphanScan'),
  'winget:available': () => winget.available(),
  'winget:upgrades': () => winget.upgrades(),
  'winget:upgrade': (id) => winget.upgrade(id),
  'winget:find': (name) => winget.find(name),
  'winget:install': (id) => winget.install(id),
  'winget:export': async () => {
    const save = sys.saveDialog;
    const file = await save({ title: 'Export program list for winget', defaultPath: 'my-programs.winget.json', filters: [{ name: 'winget package list', extensions: ['json'] }] });
    return file ? winget.exportList(file) : null;
  },
  'archive:list': async () => (await lazyArchive.get()).list(),
  'archive:add': async ({ program, how }) => (await lazyArchive.get()).add(program, how),
  'archive:attachBackup': async ({ keys, backupId }) => (await lazyArchive.get()).attachBackup(keys, backupId),
  'archive:setPackage': async ({ id, wingetId }) => (await lazyArchive.get()).setPackage(id, wingetId),
  'archive:remove': async (id) => (await lazyArchive.get()).remove(id),
  'running:bootImpact': () => running.bootImpact(),
  'running:inbound': () => running.inboundRules(),
  'maintenance:status': () => maintenance.status(),
  'maintenance:apply': async (m) => {
    const next = { ...(await readSettings()), maintenance: { ...maintenance.DEFAULTS, ...m } };
    await writeSettings(next);
    return maintenance.apply(next.maintenance);
  },
  'maintenance:runNow': async () => {
    const s = await readSettings();
    return maintenance.run(s.maintenance || {}, s);
  },
  'maintenance:preview': async (settings = {}) => {
    const s = await readSettings();
    return maintenance.preview({ ...maintenance.DEFAULTS, ...settings }, s);
  },
  // 1. uninstall queue
  'queue:get': () => queue.get(),
  'queue:add': async (programs) => {
    const blocked = policy.blockedBy(await policy.readPolicy(), 'batch');
    if (blocked) throw new Error(blocked);
    return queue.add(programs);
  },
  'queue:remove': (key) => queue.remove(key),
  'queue:save': (q) => queue.save(q),
  'queue:runStep': (request) => queue.runStep(request, handlers['program:runUninstaller']),
  'queue:reviewInterrupted': (token) => queue.reviewInterrupted(token),
  'queue:acknowledgeRestart': (token) => queue.acknowledgeRestart(token),
  'queue:armRestart': (token) => queue.armRestart(token),
  'queue:scanStep': (token) => queue.scanStep(token, handlers['program:scan']),
  'queue:removeLeftovers': (request) => queue.removeLeftovers(request, (items, owners) => handlers['items:remove']({ title: 'Uninstall queue', items, owners })),
  'queue:clear': () => queue.clear(),
  'queue:arm': () => queue.arm(),
  'queue:disarm': () => queue.disarm(),
  'queue:restartPending': () => queue.restartPending(),
  'queue:restartNow': () => queue.restartNow(),
  // 2. programs removed outside Purgeon
  'programs:outside': async (list) => (await lazyArchive.get()).outside(list),
  // 3. trial installs
  'trials:list': () => trials.list(),
  'trials:start': ({ installer, name }) => trials.start(installer, name),
  'trials:launch': (installer) => open(installer),
  'trials:tryOver': async (id) => {
    const rp = await maybeCreateRestorePoint('trial', `Purgeon: before ending trial ${id}`);
    const result = await trials.tryOver(id);
    return { ...result, restorePoint: rp };
  },
  'trials:finish': (id) => trials.finish(id),
  // 4. rescue a broken uninstaller
  'winget:repair': (id) => winget.repair(id),
  'winget:exportTo': (file) => winget.exportList(file),
  // 5-8. exploring
  'explore:diskMap': (list) => {
    const stop = newStop('diskMap');
    return explore.diskMap(list, () => stop.stopped);
  },
  'explore:diskMapCancel': () => stopOp('diskMap'),
  'disk:drives': () => diskusage.drives(),
  'disk:scan': (dir) => {
    const stop = newStop('diskScan');
    return diskusage.scan(dir, () => stop.stopped);
  },
  'disk:scanCancel': () => stopOp('diskScan'),
  // The Disk Usage view lists first (instant) and measures folders in
  // batches, filling sizes in as they land.
  'disk:list': (dir) => diskusage.list(dir),
  'disk:measure': (paths) => {
    const stop = newStop('diskMeasure');
    return diskusage.measureFolders(Array.isArray(paths) ? paths : [], () => stop.stopped);
  },
  'disk:measureCancel': () => stopOp('diskMeasure'),
  // "What grew?": pick one PurgeonDiskGrowth snapshot file. Read-only.
  'disk:pickSnapshot': async () => {
    const openDialog = sys.openDialog;
    const file = await openDialog({ title: 'Choose a PurgeonDiskGrowth snapshot', multiple: false, filters: [{ name: 'Snapshot', extensions: ['json'] }] });
    return typeof file === 'string' ? file : null;
  },
  // Compare two snapshot files and rank folder growth. The pure compare
  // refuses incomplete scans, wrong formats and mismatched roots.
  'disk:compareGrowth': async ({ oldPath, newPath }) => {
    const [oldText, newText] = await Promise.all([sys.readText(oldPath), sys.readText(newPath)]);
    return compareSnapshotTexts(oldText, newText);
  },
  // Opens a folder (or a file's folder) in Explorer, from the Disk Usage view.
  'disk:open': async (entry) => {
    const target = entry?.dir ? entry.path : entry?.path ? entry.path.replace(/[\\/][^\\/]*$/, '') : '';
    if (target) await open(target);
    return '';
  },
  // Processes view: live monitoring, control, and resource alerts. The
  // alert state lives here so both the view's polling and the app-wide
  // check share one set of already-fired alerts.
  'processes:sample': async () => {
    const r = await processes.sample();
    const s = await readSettings();
    if (s.resourceAlerts !== true) { procAlertActive = new Set(); return { ...r, alerts: [] }; }
    const th = { cpu: 90, mem: 90, diskFreeGB: 20, ...(s.alertThresholds || {}) };
    const before = procAlertActive;
    procAlertActive = processes.alertStates(r.totals, th, procAlertActive);
    const fired = [...procAlertActive].filter((k) => !before.has(k)).map((k) => processes.alertText(k, r.totals, th));
    return { ...r, alerts: fired };
  },
  'processes:end': (proc) => processes.end(proc.pid, proc),
  'processes:suspend': (proc) => processes.suspend(proc.pid, proc),
  'processes:resume': (proc) => processes.resume(proc.pid, proc),
  'processes:setPriority': (proc) => processes.setPriority(proc.pid, proc.level, { ...proc, priority: proc.previous }),
  'processes:setAffinity': (proc) => processes.setAffinity(proc.pid, proc.cores, proc),
  'processes:alertThresholds': async () => ({ cpu: 90, mem: 90, diskFreeGB: 20, ...((await readSettings()).alertThresholds || {}) }),
  'processes:setAlertThresholds': async (v) => {
    const clean = {
      cpu: Math.max(0, Math.min(100, Number(v?.cpu) || 0)),
      mem: Math.max(0, Math.min(100, Number(v?.mem) || 0)),
      diskFreeGB: Math.max(0, Math.min(10000, Number(v?.diskFreeGB) || 0)),
    };
    await writeSettings({ alertThresholds: clean });
    return clean;
  },
  'processes:openFolder': async (file) => {
    const dir = String(file || '').replace(/[\\/][^\\/]*$/, '');
    if (dir) await open(dir);
    return '';
  },
  // Power Options (Tools > System Tools).
  'power:state': () => power.state(),
  'power:setPlan': ({ guid, name }) => power.setPlan(guid, name),
  'power:setTimeout': ({ kind, acMin, dcMin, previous }) => power.setTimeout(kind, acMin, dcMin, previous),
  'power:setBatterySaver': ({ pct, previous }) => power.setBatterySaver(pct, previous),
  'power:setWakeTimers': ({ on, previous }) => power.setWakeTimers(on, previous),
  'power:setUsbSuspend': ({ on, previous }) => power.setUsbSuspend(on, previous),
  // System Restore (Tools > System Tools).
  'restore:state': () => restoremgr.state(),
  'restore:setProtection': ({ drive, on }) => restoremgr.setProtection(drive, on),
  'restore:setMax': ({ drive, pct, unbounded, previous }) => (unbounded || pct === null ? restoremgr.setMaxUnbounded(drive, previous) : restoremgr.setMaxPct(drive, pct, previous)),
  'restore:removePoint': (point) => restoremgr.removePoint(point),
  'restore:createPoint': ({ description }) => restoremgr.createPoint(description),
  'restore:openUi': () => restoremgr.openRestoreUi(),
  // Boot Options (Tools > System Tools).
  'boot:state': () => boot.state(),
  'boot:setSafeBoot': ({ mode, previous, withRestorePoint }) => boot.setSafeBoot(mode, previous, withRestorePoint),
  'boot:setTimeout': ({ seconds, previous }) => boot.setTimeout(seconds, previous),
  'boot:undo': (request) => boot.undo(request),
  // Event Logs (Tools > System Tools).
  'logs:channels': () => eventlogs.channels(),
  'securitySoftware:list': (request) => securitySoftware.list(request),
  'securitySoftware:prepare': (request) => securitySoftware.prepare(request),
  'securitySoftware:acknowledge': (request) => securitySoftware.acknowledge(request),
  'securitySoftware:checkHandoff': (request) => securitySoftware.checkHandoff(request),
  'securitySoftware:launch': (request) => securitySoftware.launch(request),
  'securitySoftware:cancel': (request) => securitySoftware.cancel(request),
  'securitySoftware:status': (request) => securitySoftware.status(request),
  'logs:exportPick': ({ channelId }) => eventlogs.exportLog(channelId),
  'logs:clear': ({ channelId }) => eventlogs.clearLog(channelId),
  'logs:setEnabled': ({ channelId, on }) => eventlogs.setEnabled(channelId, on),
  'logs:undoEnabled': (request) => eventlogs.undoEnabled(request),
  // Health Check (Tools > System Tools).
  'health:run': async ({ runSfc } = {}) => {
    const stop = newStop('healthRun');
    const startupCount = await startup.list().then((l) => l.length).catch(() => null);
    return health.runChecks({ runSfc: !!runSfc, startupCount, shouldStop: () => stop.stopped });
  },
  'health:cancel': () => stopOp('healthRun'),
  'health:weekly': async () => !!((await readSettings()).maintenance || {}).health,
  'health:setWeekly': async ({ on }) => {
    const s = await readSettings();
    const next = { ...s, maintenance: { ...maintenance.DEFAULTS, ...(s.maintenance || {}), health: !!on } };
    await writeSettings(next);
    return maintenance.apply(next.maintenance);
  },
  'health:saveReport': async ({ result }) => {
    const save = sys.saveDialog;
    const file = await save({ title: 'Save the health report', defaultPath: 'purgeon-health-report.txt', filters: [{ name: 'Text', extensions: ['txt'] }] });
    if (!file) return null;
    const lines = [`Purgeon health check, ${new Date().toLocaleString()}`, '', result.summary.text, '', ...result.checks.map((c) => `${c.label}: ${c.status.toUpperCase()} - ${c.detail}`)];
    await sys.writeText(file, lines.join('\r\n') + '\r\n');
    return { path: file };
  },
  // Scheduled Tasks (Tools > System Tools).
  'tasks:list': () => tasks.list(),
  'tasks:trace': traceTask,
  'tasks:setEnabled': ({ task, on }) => tasks.setEnabled(task, on),
  'tasks:runNow': ({ task }) => tasks.runNow(task),
  'tasks:stop': ({ task }) => tasks.stop(task),
  'tasks:remove': ({ task }) => tasks.remove(task),
  'tasks:restore': ({ journalId, file, name }) => {
    if (file !== undefined || name !== undefined) throw new Error('Legacy task XML/name recovery requires manual review; choose a native journal.');
    return tasks.restoreFromBackup(journalId);
  },
  'tasks:create': (spec) => tasks.create(spec),
  'tasks:pickProgram': async () => {
    return tasks.pickProgram();
  },
  // Per-site cookie rules (Browser Clean-up).
  'cookies:rules': () => cookierules.rules(),
  'cookies:addRule': ({ kind, pattern }) => cookierules.addRule(kind, pattern),
  'cookies:removeRule': ({ kind, pattern }) => cookierules.removeRule(kind, pattern),
  'explore:timeline': async (list) => explore.timeline(list, sys.uninstallKeyTimes ? await sys.uninstallKeyTimes().catch(() => ({})) : {}),
  'program:analyze': (program) => explore.analyze(program),
  'registry:search': (term) => explore.searchRegistry(term),
  // 9-10. startup trust and new entries
  'startup:trust': async (entries) => {
    const exe = (cmd) => ((String(cmd || '').match(/^\s*"([^"]+)"|^\s*(\S+?\.exe)\b/i) || [])[1] || (String(cmd || '').match(/^\s*(\S+?\.exe)\b/i) || [])[1] || '').replace(/%([^%]+)%/g, (_, v) => sys.info.env[v] || `%${v}%`);
    const files = entries.map((e) => exe(e.command));
    const sigs = await (await lazyInsights.get()).signatures(files.filter(Boolean));
    const out = {};
    for (const [i, e] of entries.entries()) {
      const f = files[i];
      const st = f ? await sys.stat(f).catch(() => null) : null;
      const reasons = running.trustReasons(e.command, f ? sigs.get(f.toLowerCase()) : null, st?.created);
      if (reasons.length) out[e.id] = reasons;
    }
    return out;
  },
  'startup:newEntries': async () => running.newEntries(await startup.list()),
  'startup:accept': (entries) => running.accept(entries),
  // 11. browsers
  'browsers:list': () => browsers.list(),
  'browsers:running': () => browsers.running(),
  // 13-14. whole-PC migration and settings sync
  'transfer:pickFolder': async (title) => {
    const openDialog = sys.openDialog;
    const dir = await openDialog({ title: title || 'Choose a folder', directory: true, multiple: false });
    return typeof dir === 'string' ? dir : null;
  },
  'transfer:folder': async (folder) => (await lazyTransfer.get()).folderPackages(folder),
  // 15. portable apps
  // The folders you added are kept in the settings and looked at every time.
  'portable:find': async () => {
    const folders = (await readSettings()).portableFolders || [];
    return { folders, apps: await portable.find(folders) };
  },
  'portable:addFolder': async (folder) => {
    const s = await readSettings();
    const folders = [...new Set([...(s.portableFolders || []), folder])];
    await writeSettings({ portableFolders: folders });
    return folders;
  },
  'portable:removeFolder': async (folder) => {
    const s = await readSettings();
    const folders = (s.portableFolders || []).filter((f) => f.toLowerCase() !== String(folder).toLowerCase());
    await writeSettings({ portableFolders: folders });
    return folders;
  },
  'portable:checkUpdates': (apps) => portable.checkUpdates(apps),
  'portable:register': (app) => portable.register(app),
  'portable:unregister': (key) => portable.unregister(key),
  // 16. Explorer right-click menu
  'shell:enabled': () => shellmenu.enabled(),
  'shell:enable': () => shellmenu.enable(),
  'shell:disable': () => shellmenu.disable(),
  'shell:resolve': (p) => shellmenu.resolveTarget(p),
  // 18. tray
  'app:setTray': (o) => (sys.setTray ? sys.setTray(o) : null),
  // Window options
  'app:setOnTop': (on) => (sys.setOnTop ? sys.setOnTop(on) : null),
  'app:show': () => (sys.showWindow ? sys.showWindow() : null),
  'app:hideToTray': () => (sys.hideToTray ? sys.hideToTray() : null),
  'app:closeAnswered': () => (sys.closeAnswered ? sys.closeAnswered() : null),
  'autostart:enabled': () => autostart.enabled(),
  'autostart:set': (on) => autostart.set(on),
  // Enhancement 1: localization
  'i18n:languages': () => i18n.languages(),
  'i18n:current': () => i18n.language(),
  'i18n:set': (code) => i18n.setLanguage(code),
  // Enhancement 3: scheduled background monitoring
  'schedule:status': () => schedule.status(),
  'schedule:apply': (settings) => schedule.apply(settings),
  'schedule:backgroundScan': () => schedule.backgroundScan(),
  // Enhancement 4: file association / extension ownership lookup
  'associations:extensions': () => associations.extensions(),
  'associations:ownerFor': (extension) => associations.ownerFor(extension),
  'associations:extensionsForProgram': (nameOrExe) => associations.extensionsForProgram(nameOrExe),
  // Enhancement 5: System Restore point integration
  'restorepoint:create': (description) => restorepoint.create(description),
  'restorepoint:list': () => restorepoint.list(),
  // Enhancement 6: plugin / user-script architecture
  'plugins:list': () => plugins.list(),
  'plugins:setEnabled': ({ id, enabled }) => plugins.setEnabled(id, enabled),
  'plugins:runLeftoverRules': (id) => plugins.runLeftoverRules(id),
  // Enhancement 9: cloud-synced settings and backup index
  'sync:status': () => sync.status(),
  'sync:apply': (options) => sync.apply(options),
  'sync:syncNow': (options) => sync.syncNow(options),
  // Enhancement 10: startup profiler
  'profiler:report': () => profiler.report(),
  'profiler:baseline': () => profiler.saveBaseline(),
  'profiler:regressions': () => profiler.detectRegressions(),
  // Enhancement 3: mark a scheduled scan as missed (PC was offline/asleep)
  'schedule:markMissed': () => schedule.markMissed(),
  // Enhancement 3: plugin integrity validation (compute and store script hashes)
  'plugins:validate': () => plugins.validate(),
  // Installers spotted as they start, and monitoring one that is already running
  'installers:check': () => installwatch.check(),
  'monitor:attach': ({ installer, name }) => monitor.attach(installer, name),
  // 21. Explorer context menu items
  'ctxmenu:list': () => ctxmenu.list(),
  'ctxmenu:set': ({ entry, enable }) => ctxmenu.set(entry, enable),
  // 19. reports
  'report:monthly': ({ month, programs: list, insight }) => report.monthly(month, list, insight),
  'open:url': (url) => {
    if (!/^https?:\/\/[^\s"]+$/i.test(url || '')) throw new Error('Not a web address');
    return open(url);
  },
  'groups:get': () => groups.get(),
  'groups:set': ({ keys, group }) => groups.set(keys, group),
  'groups:restore': (previous) => groups.restore(previous),
  'transfer:pickSave': async (program) => {
    const save = sys.saveDialog;
    return save({ title: `Back up ${program.name}`, defaultPath: (await lazyTransfer.get()).defaultFileName(program), filters: [{ name: 'Purgeon program backup', extensions: ['swpkg'] }] });
  },
  'transfer:pickOpen': async () => {
    const openDialog = sys.openDialog;
    const file = await openDialog({ title: 'Restore a program backup', multiple: false, filters: [{ name: 'Purgeon program backup', extensions: ['swpkg'] }] });
    return typeof file === 'string' ? file : null;
  },
  'transfer:export': async ({ program, items, file, contents }) => (await lazyTransfer.get()).exportProgram(program, items, file, contents),
  'transfer:classify': async (items) => { const t = await lazyTransfer.get(); return items.map((i) => t.isSettings(i)); },
  'transfer:read': async (arg) => { const t = await lazyTransfer.get(); return typeof arg === 'string' ? t.read(arg) : t.read(arg.file, { replace: !!arg.replace }); },
  'transfer:restore': async ({ file, numbers, replace }) => (await lazyTransfer.get()).restore(file, numbers, { replace: !!replace }),
  'transfer:undo': async (id) => (await lazyTransfer.get()).undo(id),
  'startup:list': () => startup.list(),
  'startup:set': ({ entry, enable }) => startup.setEnabled(entry, enable),
  'startup:trace': traceStartup,
  'startup:delayed': ({ entry, delayed }) => startup.setDelayed(entry, delayed),
  // Trusted publisher allowlist (Enhancement 5)
  'trusted:list': () => trusted.list(),
  'trusted:add': (name) => trusted.add(name),
  'trusted:remove': (name) => trusted.remove(name),
  'trusted:isTrusted': (signer) => trusted.isTrusted(signer),
  'trusted:filterInsights': (insights) => trusted.filterInsights(insights),
  // Opt-in update checker (Enhancement 6)
  'update:settings': () => updatecheck.settings(),
  'update:enable': (on) => updatecheck.enable(on),
  'update:check': () => updatecheck.check(),
  'update:install': () => updatecheck.downloadAndInstall(),
  // Backup removal plan export (Enhancement 7)
  'backups:exportPlan': ({ plan, format, fileName }) => backups.exportPlan({ plan, format, fileName }),
  'dns:status': () => dns.status(),
  'dns:apply': async (request) => {
    const p = dns.PROVIDERS[request?.provider];
    const rp = await maybeCreateRestorePoint('dns', `Purgeon: before changing DNS to ${p?.name || 'custom'}`);
    const result = await dns.apply(request);
    return { ...result, restorePoint: rp };
  },
  'dns:setNagle': async (request) => {
    const rp = await maybeCreateRestorePoint('dns', 'Purgeon: before changing TCP latency settings');
    const result = await dns.setNagle(request);
    return { ...result, restorePoint: rp };
  },
  'dns:reset': async ({ index }) => {
    const rp = await maybeCreateRestorePoint('dns', 'Purgeon: before resetting DNS to automatic');
    const result = await dns.reset({ index });
    return { ...result, restorePoint: rp };
  },
  'debloat:list': () => debloat.list(),
  'debloat:previousDamaged': () => debloat.previousDamaged(),
  'debloat:recover': (request) => debloat.recover(request),
  'debloat:set': async ({ id, enable }) => {
    const t = debloat.TWEAKS?.find((x) => x.id === id);
    const rp = await maybeCreateRestorePoint('debloat', `Purgeon: before debloat tweak ${t?.title || id}`);
    const result = await debloat.set(id, enable);
    return { ...result, restorePoint: rp };
  },
  'debloat:restartExplorer': () => debloat.restartExplorer(),
  'export:html': async ({ title, html, fileName = 'installed-programs.html' }) => {
    const save = sys.saveDialog;
    const file = await save({ title, defaultPath: fileName, filters: [{ name: 'HTML', extensions: ['html'] }] });
    if (!file) return null;
    await sys.writeText(file, html);
    await open(file);
    return file;
  },
  // Shown by the app's own dialog (see setConfirmUI). With checkboxLabel it resolves to
  // { ok, checked }, otherwise to a boolean.
  'dialog:confirm': async (options) => {
    // A confirmation that the user disabled is auto-approved with a warning notice.
    if (canRememberConfirmation(options.confirmId) && await isConfirmationDisabled(options.confirmId)) {
      api.notify?.({ tone: 'warn', text: `Confirmation “${options.message || options.confirmId}” was skipped (disabled in settings).` });
      return options.checkboxLabel ? { ok: true, checked: false } : true;
    }
    return confirmUI ? confirmUI(options) : Promise.resolve(options.checkboxLabel ? { ok: false, checked: false } : false);
  },
};

// Change History: what each change-making request records, with the request that undoes it.
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
const recorders = {
  'debloat:set': ({ id, enable }, result) => {
    const t = debloat.TWEAKS.find((x) => x.id === id);
    const action = result?.restoredOriginal ? 'Restored original values for' : result?.appliedDefaults ? 'Applied catalog defaults for' : enable ? 'Applied' : 'Updated';
    return { type: 'Debloat', title: `${action} "${t?.title || id}"`, undo: { channel: 'debloat:set', arg: { id, enable: !enable } } };
  },
  'debloat:recover': ({ tweakId }, result) => ({ type: 'Debloat recovery', title: `${tweakId}: ${result?.outcome || 'unknown outcome'}` }),
  'startup:set': ({ entry, enable }) => ({
    type: entry.type === 'service' ? 'Service' : 'Startup',
    title: `${enable ? 'Turned on' : 'Turned off'} "${entry.name}"`,
    detail: entry.where,
    undo: { channel: 'startup:set', arg: { entry: { ...entry, enabled: enable }, enable: !enable } },
  }),
  'items:remove': ({ title }, result) => {
    if (result.interrupted || result.recoveryRequired || !result.backupId) return null;
    const { removed, uncertain } = summarizeResults(result.results);
    if (uncertain) return {
      type: 'Removal review', title: `Removal needs review: ${title}`,
      detail: `${removed} confirmed; ${uncertain} uncertain. Recovery package ${result.backupId}`,
    };
    return removed ? { type: 'Removal', title: `Removed ${plural(removed, 'item')}: ${title}`, detail: `Backup ${result.backupId}`, undo: { channel: 'backups:restore', arg: result.backupId } } : null;
  },
  'program:runUninstaller': (program, result) => ({
    type: 'Uninstall',
    title: `Ran the uninstaller for ${program.name}`,
    detail: result.ok ? 'Finished' : result.error || `Exit code ${result.code}`,
  }),
  'restore:create': ({ description }, result) =>
    result.created ? { type: 'Restore point', title: `Created restore point "${description}"`, detail: 'Use Windows System Restore to go back to it' } : null,
  'backups:restore': (request, results) => ({
    type: 'Restore',
    title: `Restored the backup of ${String(typeof request === 'string' ? request : request?.id).replace(/^[^_]*_/, '').replace(/-/g, ' ') || 'removed items'}`,
    detail: `${results.filter((r) => r.ok).length} of ${results.length} entries restored`,
  }),
  'graph:removeOrphan': (orphan, out) => ({
    type: 'Orphan cleanup',
    title: `Removed the orphaned ${orphan.kind.toLowerCase()}: ${orphan.label}`,
    detail: out && out.backupId ? 'Backed up first — restore it from the Archive if needed' : 'The entry could not be removed',
  }),
  'games:cleanup': (game, out) => ({
    type: 'Game entry cleanup',
    title: `Removed the leftover launcher entry for ${game.name}`,
    detail: out && out.backupId ? 'The entry was backed up first — restore it from the Archive if needed' : 'The entry could not be removed',
  }),
  'erase:run': (_arg, out) => ({
    type: 'Secure erase',
    title: `Securely erased ${out.results.filter((r) => r.ok).length} of ${out.results.length} files`,
    detail: out.cancelled ? 'The erase was cancelled partway' : 'Overwritten before deletion — not recoverable',
  }),
  'duplicates:remove': (_arg, out) => (out?.removed ? {
    type: 'Duplicate cleanup',
    title: `Sent ${plural(out.removed, 'duplicate file')} to the Recycle Bin`,
    detail: 'At least one copy of each file was kept. Restore from the Recycle Bin to undo.',
  } : null),
  'backups:restoreEntries': ({ id }, results) => ({
    type: 'Restore',
    title: `Restored selected items from the backup of ${String(id).replace(/^[^_]*_/, '').replace(/-/g, ' ') || 'removed items'}`,
    detail: `${results.filter((r) => r.ok).length} of ${results.length} entries restored`,
  }),
  'snapshots:take': ({ preset }, meta) => ({
    type: 'Snapshot',
    title: `Took snapshot "${meta.name}"`,
    detail: `${(meta.stats.dirs + meta.stats.files + meta.stats.keys + meta.stats.values).toLocaleString()} entries (${preset})`,
  }),
  'groups:set': ({ keys, group, label }, previous) => ({
    type: 'Groups',
    title: group ? `Put ${label || plural(keys.length, 'program')} in the group "${group}"` : `Took ${label || plural(keys.length, 'program')} out of ${keys.length === 1 ? 'its group' : 'their groups'}`,
    undo: { channel: 'groups:restore', arg: previous },
  }),
  'junk:cleanSystem': (_ids, results) =>
    results.some((r) => r.ok)
      ? { type: 'Clean-up', title: `Windows clean-up: ${results.filter((r) => r.ok).map((r) => r.label).join(', ')}`, detail: `${(results.reduce((n, r) => n + (r.freed || 0), 0) / 1048576).toFixed(1)} MB freed · done by Windows itself; cannot be undone` }
      : null,
  'winget:upgrade': (id, r) => (r.ok ? { type: 'Update', title: `Updated ${id} with winget` } : null),
  'winget:install': (id, r) => (r.ok ? { type: 'Install', title: `Reinstalled ${id} with winget` } : null),
  'maintenance:apply': (_m, s) => ({ type: 'Settings', title: s.registered ? 'Scheduled weekly maintenance' : 'Turned off scheduled maintenance' }),
  'ctxmenu:set': ({ entry, enable }) => ({ type: 'Context menu', title: `Turned ${enable ? 'on' : 'off'} "${entry.name}" in Explorer's right-click menu`, detail: entry.place, undo: { channel: 'ctxmenu:set', arg: { entry: { ...entry, enabled: enable }, enable: !enable } } }),
  'trials:start': ({ name }) => ({ type: 'Trial', title: `Started a trial install of ${name}` }),
  'trials:finish': (id) => ({ type: 'Trial', title: 'Ended a trial install' }),
  'winget:repair': (id, r) => (r.ok ? { type: 'Install', title: `Reinstalled ${id} to repair its uninstaller` } : null),
  'portable:register': (app, out) => ({ type: 'Portable', title: `Registered the portable app ${out.name}`, detail: app.folder, undo: { channel: 'portable:unregister', arg: out.key } }),
  'shell:enable': () => ({ type: 'Settings', title: 'Added Purgeon to Explorer’s right-click menu', undo: { channel: 'shell:disable', arg: null } }),
  'shell:disable': () => ({ type: 'Settings', title: 'Removed Purgeon from Explorer’s right-click menu', undo: { channel: 'shell:enable', arg: null } }),
  'transfer:export': ({ program, contents }, out) => ({ type: 'Backup', title: `Packaged ${program.name}${contents === 'program' ? ' (program only)' : contents === 'settings' ? ' (settings only)' : ''}`, detail: out.file }),
  'transfer:restore': (_arg, out) =>
    out.results.some((r) => r.ok) ? { type: 'Restore', title: `Restored ${out.name} from a program backup`, detail: `${out.results.filter((r) => r.ok).length} of ${out.results.length} items`, undo: { channel: 'transfer:undo', arg: out.id } } : null,
  'backups:resolveInterrupted': (action, out) =>
    action === 'rollback'
      ? { type: 'Restore', title: 'Rolled back an interrupted removal', detail: `${out.results.filter((r) => r.ok).length} of ${out.results.length} entries restored` }
      : action === 'finish' && out.backupId
        ? { type: 'Removal', title: 'Finished an interrupted removal', detail: `Backup ${out.backupId}`, undo: { channel: 'backups:restore', arg: out.backupId } }
        : null,
  'backups:prune': (_arg, removed) => (removed.length ? { type: 'Backups', title: `Removed ${plural(removed.length, 'old backup')} under the backup limits` } : null),
  'monitor:finish': (_name, record) => record.cancelled ? null : ({ type: 'Monitor', title: `Recorded the installation of ${record.name}`, detail: plural(record.items.length, 'change') }),
};
for (const [channel, describe] of Object.entries(recorders)) {
  const run = handlers[channel];
  handlers[channel] = async (arg) => {
    const result = await run(arg);
    const entry = describe(arg, result);
    if (entry) await history.record(entry).catch(() => { /* Best effort: bookkeeping; the reported result stands. */ });
    return result;
  };
}
handlers['installers:describe'] = (program) => installers.describe(program);
handlers['installers:items'] = (program) => installers.installerItems(program);
handlers['safety:dependencies'] = (program) => safety.dependencyInfo(program);
handlers['safety:classify'] = ({ program, dependents, unknown }) => safety.classify(program, dependents, unknown);
handlers['deepscan:scan'] = async ({ program, nameKey, location }) => (await import('./deepscan.js')).scanDeep(program, { nameKey, location });
handlers['log:flush'] = () => log.flushNow();
handlers['history:list'] = () => history.list();
handlers['history:undo'] = async (id) => {
  const entry = (await history.list()).find((e) => e.id === id);
  if (!entry) throw new Error('That change is no longer in the history.');
  if (entry.undone) throw new Error('This change was already undone.');
  if (!entry.undo) throw new Error(entry.type === 'Uninstall' ? 'An uninstall cannot be undone here. Reinstall the program, or use the restore point made before it.' : 'This change cannot be undone here.');
  if (entry.undo.channel === 'backups:restore') {
    const progress = entry.undo.recovery;
    const request = typeof entry.undo.arg === 'string' ? { id: entry.undo.arg } : { ...entry.undo.arg };
    if (progress) request.indexes = Array.from({ length: progress.total }, (_, index) => index).filter((index) => !progress.completed.includes(index));
    request.includeReadback = true;
    const result = await handlers['backups:restore'](request);
    if (!Array.isArray(result)) return result;
    const total = progress?.total ?? Math.max(0, ...result.map((row) => Number.isInteger(row.entryIndex) ? row.entryIndex + 1 : 0));
    const completed = [...new Set([
      ...(progress?.completed || []),
      ...result.filter((row) => row.ok === true && row.uncertain !== true && Number.isInteger(row.entryIndex)).map((row) => row.entryIndex),
    ])];
    await history.updateUndoProgress(id, total, completed);
    if (total === 0 || completed.length !== total) return result;
    await history.markUndone(id);
    return result;
  }
  const result = await handlers[entry.undo.channel](entry.undo.arg);
  if (entry.undo.channel === 'transfer:undo' && (!Array.isArray(result) || result.some((row) => row.ok !== true || row.undoComplete !== true))) return result;
  await history.markUndone(id);
  return result;
};

export const setConfirmUI = (fn) => {
  confirmUI = fn;
};

// Folders under the app's data directory, created on start.
export async function initBackend(owner = 'app') {
  claim(owner);
  const data = sys.info.dataDir;
  lazyTransfer.configureRoot(path.join(data, 'transfers'));
  lazyInsights.configureRoot(path.join(data, 'insights'));
  lazyArchive.configureRoot(path.join(data, 'archive'));
  await sys.makeDir(data);
  // Every command Purgeon runs from here on is written to the command log.
  await log.setRoot(path.join(data, 'logs'));
  log.wrap(sys);
  log.write('---- Purgeon started');
  await Promise.all([
    backups.setRoot(path.join(data, 'backups')),
    programs.setRoot(path.join(data, 'programs')),
    monitor.setRoot(path.join(data, 'monitor')),
    startup.setRoot(path.join(data, 'startup')),
    debloat.setRoot(path.join(data, 'debloat')),
    history.setRoot(path.join(data, 'history')),
    snapshots.setRoot(path.join(data, 'snapshots')),
    groups.setRoot(path.join(data, 'groups')),
    maintenance.setRoot(path.join(data, 'reports')),
    queue.setRoot(path.join(data, 'queue')),
    trials.setRoot(path.join(data, 'trials')),
    running.setRoot(path.join(data, 'startup')),
    schedule.setRoot(path.join(data, 'schedule')),
    plugins.setRoot(path.join(data, 'plugins')),
    sync.setRoot(path.join(data, 'sync')),
    profiler.setRoot(path.join(data, 'profiles')),
  ]);
  // Settings sync keeps its folder and on/off in the settings file; reload
  // them so a configured sync survives restarts.
  await sync.restore().catch(() => { /* Best effort: sync state stays visible and fixable in Settings. */ });
  // The installer drops an exit marker next to the program when it needs
  // this copy closed for an upgrade; watch for it from here on.

  // Record that the core modules loaded; cold modules are loaded on first use below.
  profiler.mark('backend:init');
}


let activeMutation = null;
// Only reviewed queries and cancellation/UI controls bypass serialization.
// Unclassified handlers are guarded, including newly added handlers.
const concurrentChannels = new Set(`
securitySoftware:list securitySoftware:prepare securitySoftware:status securitySoftware:cancel securitySoftware:checkHandoff
app:isAdmin app:specs app:sysinfo app:ready app:dataDamage app:quit
app:setTray app:setOnTop app:show app:hideToTray app:closeAnswered
settings:get programs:list programs:measure programs:measureStore icons:get
program:scan program:processes program:openFolder program:search
monitor:status monitor:pickInstaller monitor:list
backups:list backups:plan backups:forecast backups:interrupted backups:verifyPackage
log:open shared:components erase:pick erase:collect policy:get
duplicates:pick duplicates:scan programs:duplicates selfhealth:check
games:list graph:graph graph:program snapshots:list snapshots:compare
junk:scan junk:scanSystem junk:reviewInventory junk:reviewPrepare junk:reviewDiscard junk:reviewCancel junk:reviewAcknowledge drivers:list drivers:advisor drivers:candidates drivers:recovery
programs:insights programs:sizeHistory files:signatures security:verifySignature
owners:who owners:pick orphans:scan winget:available winget:upgrades winget:find
archive:list running:bootImpact running:inbound maintenance:status maintenance:preview
queue:get queue:restartPending trials:list
explore:diskMap disk:drives disk:scan disk:list disk:measure disk:open
processes:sample processes:alertThresholds processes:openFolder power:state
restore:state restore:openUi boot:state logs:channels health:weekly
tasks:list tasks:trace tasks:pickProgram cookies:rules explore:timeline program:analyze
registry:search browsers:list browsers:running
transfer:pickFolder transfer:folder portable:find portable:checkUpdates
shell:enabled shell:resolve autostart:enabled
i18n:languages i18n:current schedule:status associations:extensions
associations:ownerFor associations:extensionsForProgram restorepoint:list
plugins:list plugins:validate sync:status
profiler:report profiler:regressions installers:check ctxmenu:list
open:url groups:get transfer:pickSave transfer:pickOpen transfer:classify
startup:list startup:trace trusted:list trusted:isTrusted trusted:filterInsights
update:settings dns:status debloat:list debloat:previousDamaged dialog:confirm history:list
programs:measureCancel items:removeCancel backups:restoreCancel backups:verifyCancel
erase:runCancel duplicates:scanCancel games:listCancel graph:graphCancel
snapshots:cancel junk:scanCancel junk:cleanSystemCancel orphans:scanCancel
explore:diskMapCancel disk:scanCancel disk:measureCancel health:cancel
`.trim().split(/\s+/));
export const mutates = (channel) => !concurrentChannels.has(channel);

export const api = {
  async invoke(channel, arg, admission) {
    const fn = handlers[channel];
    if (!Object.hasOwn(handlers, channel) || typeof fn !== 'function') throw new Error(`Unknown request ${channel}`);
    if (['securitySoftware:launch', 'securitySoftware:acknowledge'].includes(channel) && (admission?.requiresApproval !== true || typeof admission.approve !== 'function')) throw new Error(`Explicit approval admission required for ${channel}`);
    const mutation = mutates(channel) || !!admission?.requiresApproval;
    if (mutation && activeMutation) throw new Error(`Another operation (${activeMutation}) is in progress. Wait for it to finish before starting ${channel}.`);
    if (mutation) activeMutation = channel;
    try {
    if (channel === 'securitySoftware:launch') arg = securitySoftware.launchRequest(arg);
    if (channel === 'securitySoftware:acknowledge') arg = securitySoftware.acknowledgeRequest(arg);
    if (admission?.requiresApproval) await admission.approve();
    // Mutations never retry automatically: a failed response may follow a commit.
    const retryRead = /^(programs:list|settings:get|app:specs|groups:list|backups:list|history:list|snapshots:list)$/.test(channel);
    const RETRYABLE = /(file.*busy|registry.*locked)/i;
    let lastErr;
    for (let attempt = 1; attempt <= 3; attempt++) {
      try {
        return await fn(arg);
      } catch (e) {
        lastErr = e instanceof Error ? e : new Error(String(e));
        if (!mutation && retryRead && attempt < 3 && RETRYABLE.test(lastErr.message)) {
          await new Promise((r) => setTimeout(r, 300 * attempt));
          continue;
        }
        throw lastErr;
      }
    }
    throw lastErr;
    } finally { if (mutation) activeMutation = null; }
  },
  onMeasured(fn) {
    measuredListeners.add(fn);
    return () => measuredListeners.delete(fn);
  },
};

// Exposed for the screenshot/demo harness, which swaps handlers for made-up data.
export const __handlers = handlers;

// CLI entry point: run a program's own uninstaller, wait for it to finish, then archive it.
// Called directly by the CLI (not via api.invoke), so it does not need confirmUI.
export async function runUninstaller(program) {
  return handlers['program:runUninstaller'](program);
}
