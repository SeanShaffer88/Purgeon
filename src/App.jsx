import { optionalDialog } from './optional-dialog.jsx';
import { tx } from './backend/i18n.js';
import { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Busy } from './core-dialog.jsx';
import { ConfirmDialog } from './core-dialog.jsx';
import { planHtml } from './dialog-shared.jsx';
import { WelcomeDialog, FirstRunTips, FIRST_RUN_TIPS, SettingHelp, SHORTCUTS, ShortcutsDialog, UpdateAvailableDialog, UserGuide } from './onboarding.jsx';
import { setConfirmUI } from './backend/api.js';
import { iconPathFor } from './backend/programs.js';
import { CATEGORIES as JUNK_CATEGORIES, categoryUnavailable } from './backend/junk.js';
import { applyZoom, nextStep } from './zoom.js';
import { ACTION_TIPS, installTips } from './tips.js';
import { BUILTIN_GROUPS } from './builtins.js';
import * as updatecheck from './backend/updatecheck.js';
import { SnapshotTimeline } from './snapshot-timeline.jsx';
import { formatBytes } from './format.js';
import { nextWatchDelayMs } from './backend/installwatch.js';
import { useWindowedRows } from './useWindowedRows.js';
import { ActionToolbar } from './ActionToolbar.jsx';
import { SettingsSyncDialog } from './SettingsSyncDialog.jsx';
import { t } from './backend/i18n.js';
import { createIconLoader, iconIdentity } from './icon-loader.js';
import { recordingIndex } from './backend/installer-version-diff.js';

// The heavy views load only when first opened, keeping first paint light.
const DebloatView = lazy(() => import('./debloat.jsx').then((m) => ({ default: m.DebloatView })));
const DiskUsageView = lazy(() => import('./disk.jsx').then((m) => ({ default: m.DiskUsageView })));
const ProcessesView = lazy(() => import('./processes.jsx').then((m) => ({ default: m.ProcessesView })));
const StartupView = lazy(() => import('./startup.jsx').then((m) => ({ default: m.StartupView })));
const SecuritySoftwareView = lazy(() => import('./security-software.jsx').then((m) => ({ default: m.SecuritySoftwareView })));
const JunkView = lazy(() => import('./junk.jsx').then((m) => ({ default: m.JunkView })));



import { CommandPalette } from './command-dialogs.jsx';
import { ARCH_LABEL } from './dialog-shared.jsx';
import { CloseDialog } from './command-dialogs.jsx';

const AboutDialog = optionalDialog(() => import('./dialogs.jsx'), 'AboutDialog');
const LeftoversDialog = optionalDialog(() => import('./dialogs.jsx'), 'LeftoversDialog');
const MonitorWizard = optionalDialog(() => import('./dialogs.jsx'), 'MonitorWizard');
const InstallerVersionDiffDialog = optionalDialog(() => import('./installer-version-diff.jsx'), 'InstallerVersionDiffDialog');
const PropertiesDialog = optionalDialog(() => import('./dialogs.jsx'), 'PropertiesDialog');
const ResultsDialog = optionalDialog(() => import('./dialogs.jsx'), 'ResultsDialog');
const InterruptedDialog = optionalDialog(() => import('./dialogs.jsx'), 'InterruptedDialog');
const BackupSettingsDialog = optionalDialog(() => import('./dialogs.jsx'), 'BackupSettingsDialog');
const SystemInfoDialog = optionalDialog(() => import('./dialogs.jsx'), 'SystemInfoDialog');
const RecoveryDialog = optionalDialog(() => import('./dialogs.jsx'), 'RecoveryDialog');
const SharedDialog = optionalDialog(() => import('./dialogs.jsx'), 'SharedDialog');
const EraseDialog = optionalDialog(() => import('./dialogs.jsx'), 'EraseDialog');
const GamesDialog = optionalDialog(() => import('./dialogs.jsx'), 'GamesDialog');
const GraphDialog = optionalDialog(() => import('./dialogs.jsx'), 'GraphDialog');
const PowerDialog = optionalDialog(() => import('./dialogs.jsx'), 'PowerDialog');
const RestoreDialog = optionalDialog(() => import('./dialogs.jsx'), 'RestoreDialog');
const BootDialog = optionalDialog(() => import('./dialogs.jsx'), 'BootDialog');
const LogsDialog = optionalDialog(() => import('./dialogs.jsx'), 'LogsDialog');
const HealthDialog = optionalDialog(() => import('./dialogs.jsx'), 'HealthDialog');
const TasksDialog = optionalDialog(() => import('./dialogs.jsx'), 'TasksDialog');
const DriverRetirementAdvisorDialog = optionalDialog(() => import('./driver-retirement-advisor.jsx'), 'DriverRetirementAdvisorDialog');
const TakeSnapshotDialog = optionalDialog(() => import('./snapshots.jsx'), 'TakeSnapshotDialog');
const ComparisonDialog = optionalDialog(() => import('./snapshots.jsx'), 'ComparisonDialog');
const GroupDialog = optionalDialog(() => import('./groups.jsx'), 'GroupDialog');
const ProgramBackupDialog = optionalDialog(() => import('./transfer.jsx'), 'ProgramBackupDialog');
const ProgramRestoreDialog = optionalDialog(() => import('./transfer.jsx'), 'ProgramRestoreDialog');
const WhoOwnsDialog = optionalDialog(() => import('./tools.jsx'), 'WhoOwnsDialog');
const UpdatesDialog = optionalDialog(() => import('./tools.jsx'), 'UpdatesDialog');
const MaintenanceDialog = optionalDialog(() => import('./tools.jsx'), 'MaintenanceDialog');
const QueueDialog = optionalDialog(() => import('./more.jsx'), 'QueueDialog');
const OutsideDialog = optionalDialog(() => import('./more.jsx'), 'OutsideDialog');
const TrialsDialog = optionalDialog(() => import('./more.jsx'), 'TrialsDialog');
const DiskMapDialog = optionalDialog(() => import('./more.jsx'), 'DiskMapDialog');
const PromptDialog = optionalDialog(() => import('./more.jsx'), 'PromptDialog');
const StartupAlertDialog = optionalDialog(() => import('./more.jsx'), 'StartupAlertDialog');
const BrowsersDialog = optionalDialog(() => import('./more.jsx'), 'BrowsersDialog');
const MigratePcDialog = optionalDialog(() => import('./more.jsx'), 'MigratePcDialog');
const FolderRestoreDialog = optionalDialog(() => import('./more.jsx'), 'FolderRestoreDialog');
const SyncDialog = optionalDialog(() => import('./more.jsx'), 'SyncDialog');
const PortableDialog = optionalDialog(() => import('./more.jsx'), 'PortableDialog');
const TrustedPublishersDialog = optionalDialog(() => import('./more.jsx'), 'TrustedPublishersDialog');
const UpdateCheckDialog = optionalDialog(() => import('./more.jsx'), 'UpdateCheckDialog');
const ReportDialog = optionalDialog(() => import('./more.jsx'), 'ReportDialog');
const ContextMenuDialog = optionalDialog(() => import('./more.jsx'), 'ContextMenuDialog');
const InstallerFoundDialog = optionalDialog(() => import('./more.jsx'), 'InstallerFoundDialog');
const AnalysisDialog = optionalDialog(() => import('./more.jsx'), 'AnalysisDialog');
const ProgramDetailDialog = optionalDialog(() => import('./more.jsx'), 'ProgramDetailDialog');
const ConfirmationSettingsDialog = optionalDialog(() => import('./more.jsx'), 'ConfirmationSettingsDialog');
const DuplicatesDialog = optionalDialog(() => import('./dialogs.jsx'), 'DuplicatesDialog');
const DuplicateProgramsDialog = optionalDialog(() => import('./dialogs.jsx'), 'DuplicateProgramsDialog');
const SelfHealthDialog = optionalDialog(() => import('./dialogs.jsx'), 'SelfHealthDialog');
const SettingsDialog = optionalDialog(() => import('./more.jsx'), 'SettingsDialog');

const api = window.api;

// Starts background work (measuring, insights, the outside check) only once the
// list itself has had a chance to paint, so first paint is not competing with it.
const defer = (fn) => {
  if ('requestIdleCallback' in window) window.requestIdleCallback(fn, { timeout: 1200 });
  else setTimeout(fn, 400);
};

const VIEWS = {
  desktop: { label: 'Programs', noun: 'programs', cols: [['name', 'Name'], ['arch', 'Arch'], ['size', 'Size'], ['date', 'Installed On']] },
  store: { label: 'Apps', noun: 'apps', cols: [['name', 'Name'], ['size', 'Size'], ['version', 'Version'], ['publisher', 'Publisher']] },
  // Views below are opened from toolbar buttons or the Tools menu, not the view picker.
  monitored: { label: 'Monitored Programs', noun: 'monitored programs', cols: [['name', 'Name'], ['size', 'Changes'], ['date', 'Monitored On']], button: true },
  backups: { label: 'Backups', noun: 'backups', cols: [['name', 'Removed'], ['size', 'Entries'], ['date', 'Backed Up On']], button: true },
  snapshots: { label: 'Snapshots', noun: 'snapshots', cols: [['name', 'Snapshot'], ['size', 'Entries'], ['date', 'Taken On']], button: true },
  history: { label: 'Change History', noun: 'changes', cols: [['name', 'Change'], ['size', 'Type'], ['date', 'When']], button: true },
  securitySoftware: { label: 'Remove AV', noun: 'security products', cols: [], custom: true, button: true },
  startup: { label: 'Startup', noun: 'entries', cols: [], custom: true, button: true },
  services: { label: 'Services', noun: 'services', cols: [], custom: true, button: true },
  debloat: { label: 'Debloat', noun: 'tweaks', cols: [], button: true, custom: true },
  junk: { label: 'Cleaner', noun: 'categories', cols: [], button: true, custom: true },
  disk: { label: 'Disk Usage', noun: 'items', cols: [], button: true, custom: true },
  processes: { label: 'Processes', noun: 'processes', cols: [], button: true, custom: true },
  timeline: { label: 'Change Timeline', noun: 'events', cols: [['name', 'Event'], ['size', 'Type'], ['date', 'When']], button: true },
  archive: { label: 'Uninstall Archive', noun: 'removed programs', cols: [['name', 'Removed Program'], ['size', 'How'], ['date', 'Removed On']], button: true },
};

// The view chips under the command bar.
const VIEW_CHIPS = [
  ['desktop', 'Programs', 'Desktop programs installed on this PC (Ctrl+1)'],
  ['store', 'Apps', 'Windows Store apps from the Microsoft Store (Ctrl+2)'],
  ['monitored', 'Monitored', 'Monitored programs: programs recorded with Tools › Monitor an Installation (Ctrl+3)'],
  ['processes', 'Processes', 'Processes: what is running now, how much of the PC it uses, and controls to end, pause or prioritise it'],
  ['securitySoftware', 'Remove AV', 'Inspect installed security software and review vendor removal utilities'],
  ['startup', 'Startup', 'Startup programs and scheduled tasks that start with Windows (Ctrl+6)'],
  ['services', 'Services', 'Windows and application services: inspect automatic start and delayed start'],
  ['debloat', 'Debloat', 'Debloat Windows: safe, reversible tweaks that remove Windows ads, telemetry and clutter (Ctrl+5)'],
  ['junk', 'Cleaner', 'Cleaner: scan and review eligible files before any cleanup (Ctrl+8)'],
  ['disk', 'Disk Usage', 'Disk Usage: what is using the space on each drive, biggest first (Ctrl+Shift+0)'],
  ['snapshots', 'Snapshots', 'Take snapshots and compare them to see what changed (Ctrl+7)'],
  ['archive', 'Archives', 'Uninstall archive: programs removed so far, with how to get them back (Ctrl+9)'],
  ['timeline', 'History', 'Change timeline: everything that changed, newest first (Ctrl+T)'],
];

// Icons for the view bar on the left (18px, drawn with the text colour).
const PRIMARY_VIEW_IDS = ['desktop', 'store', 'junk', 'startup', 'timeline'];
const isAdvancedView = id => VIEW_CHIPS.some(([candidate]) => candidate === id) && !PRIMARY_VIEW_IDS.includes(id);

const VIEW_ICON_PATHS = {
  desktop: 'M3 4h14v10H3zM7 17h6M10 14v3',
  store: 'M4 7h12l-1 10H5zM7 7a3 3 0 0 1 6 0',
  monitored: 'M1.5 10s3-5.5 8.5-5.5S18.5 10 18.5 10 15.5 15.5 10 15.5 1.5 10 1.5 10zM10 7.5a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5z',
  securitySoftware: 'M10 2l7 3v5c0 4-3 6-7 8-4-2-7-4-7-8V5zM7 10h6',
  startup: 'M10 2.5v7M6.2 5.2a6 6 0 1 0 7.6 0',
  services: 'M3 5h14M3 10h14M3 15h14M6 3v4M13 8v4M8 13v4',
  debloat: 'M4 3v14M10 3v14M16 3v14M2 7h4M8 13h4M14 9h4',
  junk: 'M4 6h12M8 6V4h4v2M5.5 6l1 11h7l1-11M8.5 9v5M11.5 9v5',
  disk: 'M10 3.5V10h6.5A7 7 0 1 0 10 3.5zM13.2 2.9a7 7 0 0 1 3.9 3.9h-3.9z',
  processes: 'M4 15a8 8 0 1 1 12 0M10 15l3.8-5.8',
  snapshots: 'M3 6h3l1.5-2h5L14 6h3v10H3zM10 8.5a3 3 0 1 0 0 6 3 3 0 0 0 0-6z',
  archive: 'M2.5 4h15v4h-15zM4 8v9h12V8M8 11h4',
  timeline: 'M10 2.5a7.5 7.5 0 1 0 0 15 7.5 7.5 0 0 0 0-15zM10 6v4.5l3 2',
  backups: 'M10 2.5l6 2.5v5c0 4-2.5 6-6 7.5C6.5 16 4 14 4 10V5zM7.5 10l2 2 3.5-3.5',
  history: 'M3.5 10a6.5 6.5 0 1 1 2 4.6M3.5 10H7M3.5 10l.8-3.2M10 6.5V10l2.5 1.5',
};
// Each glyph's artwork was drawn at a different size and center inside the
// 20x20 frame (the eye is 17 wide, the power symbol sits high, the clock is
// 15 across), so the rail looked uneven even though the buttons are a fixed
// 40px on a 44px pitch. These transforms — computed from the measured
// bounding box of each path — center every glyph on (10, 10) and scale its
// larger side to 14.5, so all icons share one optical size and center.
const VIEW_ICON_TRANSFORMS = {
  desktop: 'translate(-0.36 -0.88) scale(1.036)',
  store: 'translate(-1.15 -1.71) scale(1.115)',
  monitored: 'translate(1.47 1.47) scale(0.853)',
  startup: 'translate(-0.87 0.03) scale(1.087)',
  debloat: 'translate(0.94 0.94) scale(0.906)',
  junk: 'translate(-1.15 -1.71) scale(1.115)',
  disk: 'translate(-0.36 -0.36) scale(1.036)',
  snapshots: 'translate(-0.36 -0.36) scale(1.036)',
  archive: 'translate(0.33 -0.15) scale(0.967)',
  timeline: 'translate(0.33 0.33) scale(0.967)',
  processes: 'translate(-2.08 -3.29) scale(1.208)',
  backups: 'translate(0.33 0.33) scale(0.967)',
  history: 'translate(-1.15 -1.15) scale(1.115)',
};

const ViewIcon = ({ id }) => (
  <svg viewBox="0 0 20 20" width="18" height="18" aria-hidden="true">
    <path d={VIEW_ICON_PATHS[id]} transform={VIEW_ICON_TRANSFORMS[id]} fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

// What the action bar says in views that have their own buttons.
const VIEW_NOTES = {
  securitySoftware: 'Remove AV · vendor utilities may remove protection and require a restart',
  startup: 'Startup · turn entries off and on; nothing is deleted',
  services: 'Services · turn services off and on; nothing is deleted',
  debloat: 'Debloat · every tweak can be undone',
  junk: 'Cleaner · scan and review exact files; recovery depends on the original Recycle Bin copy',
  disk: 'Disk Usage · biggest folders and files first; nothing is changed here',
};

// The action bar's buttons for a desktop program, in order.
const DESKTOP_BAR = ['uninstall', 'force', 'analyzeProgram', 'analyze', 'backupProgram', 'queueAdd', 'setGroup', 'hide', 'unhide', 'folder', 'registry', 'search', 'properties'];
const shortLabel = (label) => label.replace(/\.\.\.$/, '').replace('Migrate / Back Up Program', 'Migrate').replace('Analyze Leftovers', 'Leftovers').replace(/^Analyze Program$/, 'Analyze').replace('Add to Uninstall Queue', 'Queue').replace('Compare the Two Selected', 'Compare Selected').replace(/^Set Group$/, 'Group').replace('Hide From List', 'Hide').replace('Installation Folder', 'Folder').replace('Registry Entry', 'Registry');

// Group-picker entries that filter by insight rather than by group.


// Group filter values besides a group's name.
const ALL_GROUPS = '';
const UNGROUPED = '\u0000ungrouped';

// Compact PC specs for the status bar: the processor name without its trademark
// marks and core-count suffix, and memory as a whole number of gigabytes.
const shortCpu = (cpu) => (cpu || '').replace(/\(R\)|\(TM\)|™/gi, '').replace(/\s+\d+-Core Processor/i, '').replace(/\s+Processor$/i, '').replace(/\s+/g, ' ').trim();
const ramTextOf = (bytes) => (bytes > 0 ? `${Math.round(bytes / 1073741824)} GB RAM` : '');

const formatSize = (kb) => {
  if (!kb) return '';
  if (kb < 1024) return `${kb} KB`;
  if (kb < 1024 * 1024) return `${(kb / 1024).toFixed(1)} MB`;
  return `${(kb / 1024 / 1024).toFixed(2)} GB`;
};

// "2026-10-24 14:05" in local time.
const localTime = (iso) => {
  const t = new Date(iso);
  return `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, '0')}-${String(t.getDate()).padStart(2, '0')} ${t.toTimeString().slice(0, 5)}`;
};

const normKey = (k) => (k || '').replace(/^HKEY_LOCAL_MACHINE\\/i, 'HKLM\\').replace(/^HKEY_CURRENT_USER\\/i, 'HKCU\\').toLowerCase();

// Shape every view's records into one row type for the list.
function toRow(view, r) {
  if (view === 'monitored') {
    const items = Array.isArray(r.items) ? r.items : undefined;
    return { ...r, items, key: r.id, sizeText: items ? `${items.length} items` : tx("Unknown"), sortSize: items?.length ?? 0, date: typeof r.finished === 'string' ? r.finished.slice(0, 10) : '' };
  }
  if (view === 'backups') return { ...r, key: r.id, name: r.title, sizeText: `${r.entries.length}`, sortSize: r.entries.length, date: r.created.slice(0, 10) };
  if (view === 'snapshots') {
    const n = r.stats.dirs + r.stats.files + r.stats.keys + r.stats.values;
    return { ...r, key: r.id, sizeText: n.toLocaleString(), sortSize: n, date: localTime(r.created), sortDate: r.created };
  }
  if (view === 'timeline') return { ...r, key: r.id, name: r.title, sizeText: r.type, sortSize: r.type, date: localTime(r.time), sortDate: r.time };
  if (view === 'archive') {
    const how = { uninstalled: 'Uninstalled', forced: 'Force removed', store: 'Store app removed' }[r.how] || r.how;
    return { ...r, key: r.id, name: r.version ? `${r.name} ${r.version}` : r.name, sizeText: how, sortSize: how, date: localTime(r.removed), sortDate: r.removed };
  }
  if (view === 'history') {
    return { ...r, key: r.id, name: r.undone ? `${r.title}  (undone)` : r.title, sizeText: r.type, sortSize: r.type, date: localTime(r.time), sortDate: r.time };
  }
  return { ...r, sizeText: formatSize(r.sizeKB), sortSize: r.sizeKB || 0, date: r.installDate };
}

// Small tags after a program's name for what the insights found.
function InsightTags({ i }) {
  if (!i) return null;
  return (
    <>
      {i.signature && i.signature !== 'Valid' && (
        <span className="insight-tag bad" title={i.signature === 'NotSigned' ? tx("Its program file is not digitally signed") : tx("Signature problem: {p0}", { p0: (i.signature) })}>
          {i.signature === 'NotSigned' ? tx("unsigned") : tx("bad signature")}
        </span>
      )}
      {i.offer && (
        <span className="insight-tag offer" title={tx("Its name matches a type of program often installed as a bundled offer")}>{tx("possible offer")}</span>
      )}
      {i.together && (
        <span className="insight-tag together" title={tx("Installed or updated at the same time as: {p0}", { p0: (i.together.join(', ')) })}>{tx("installed with ")}{i.together[0]}
          {i.together.length > 1 ? ` +${i.together.length - 1}` : ''}
        </span>
      )}
      {i.growth && (
        <span className="insight-tag growing" title={tx("Grew from {p0} MB to {p1} MB since {p2}", { p0: ((i.growth.fromKB / 1024).toFixed(0)), p1: ((i.growth.toKB / 1024).toFixed(0)), p2: (i.growth.since) })}>{tx("growing")}</span>
      )}
      {i.duplicate && (
        <span className="insight-tag offer" title={`${i.duplicate} installed entries share this name, version and location — one is usually a stale leftover. Right-click a copy and choose Remove Entry... to delete the stale listing; the program itself is not uninstalled.`}>
          duplicate entry
        </span>
      )}
      {i.oldVersion && (
        <span className="insight-tag offer" title={`An older copy — version ${i.oldVersion} of this program is also installed. Tools › Advanced Tools › Duplicate Programs shows both together; uninstall the old one from the main list if you don't need it.`}>
          old version
        </span>
      )}
    </>
  );
}

// Empty-state messages and actions for each view.
// Actions are passed in from the component so they can call setState.
const emptyStateMessage = (v, f) => {
  if (v === 'timeline') return 'Nothing recorded yet.';
  if (v === 'archive') return 'No programs removed yet. Every program you uninstall is recorded here.';
  if (v === 'monitored') return 'No monitored programs yet.';
  if (v === 'backups') return 'No backups yet.';
  if (v === 'history') return 'No changes yet. Everything Purgeon changes will be listed here.';
  if (v === 'desktop') return 'No programs found.';
  if (v === 'store') return 'No store apps found.';
  if (v === 'snapshots') return 'No snapshots yet.';
  if (f) return 'No matches.';
  return 'Nothing found.';
};

const emptyStateActions = (v, onMonitor, onSnapshot, onRefresh) => {
  const actions = [];
  if (v === 'monitored' && onMonitor)
    actions.push({ label: 'Monitor an Installation…', onClick: onMonitor, title: 'Start monitoring an installer' });
  if (v === 'backups' && onSnapshot)
    actions.push({ label: 'Take a Snapshot', onClick: onSnapshot, title: 'Take a new snapshot' });
  if ((v === 'desktop' || v === 'store') && onRefresh)
    actions.push({ label: 'Refresh List', onClick: onRefresh, title: 'Reload the program list from Windows' });
  return actions;
};

// What each menu holds, for the menu bar's tooltips.
const MENU_TIPS = {
  File: 'Export and reports, moving programs to another PC, settings sync, and restarting as administrator (Alt+F)',
  Action: 'What to do with the selected program: uninstall, force, leftovers, groups, hiding and more (Alt+A)',
  View: 'Which list to show, the disk space map, zoom, themes, and window and tray options (Alt+V)',
  Tools: 'Monitoring installations, snapshots, backups, clean-up tools and safety options (Alt+T)',
  Help: 'The command palette and information about Purgeon (Alt+H)',
};

// The menu bar. The shortcuts shown here are handled by the keydown listener in App.
// A menu entry is [action, label, shortcut?], null (a separator line), or a
// group { group, tip, items } whose items open in a flyout to the side — the
// groups keep each menu short enough to take in at a glance.
const MENUS = [
  [
    'File',
    [
      ['export', 'Export to HTML...', 'Ctrl+S'],
      ['report', 'Monthly Report...'],
      null,
      { group: 'Move & Sync', tip: 'Move Purgeon or its programs to another PC, and keep settings in step', items: [
        ['migratePc', 'Migrate This PC...'],
        ['restoreFolder', 'Restore Programs From Folder...'],
        ['sync', 'Settings Sync...'],
      ] },
      null,
      ['elevate', 'Restart as Administrator'],
      null,
      ['quit', 'Exit'],
    ],
  ],
  [
    'Action',
    [
      ['uninstall', 'Uninstall...', 'Del'],
      ['force', 'Force...', 'Shift+Del'],
      ['analyze', 'Analyze Leftovers...', 'Ctrl+L'],
      ['queueAdd', 'Add to Uninstall Queue', 'Ctrl+Q'],
      null,
      { group: 'Repair', tip: 'Fix a removal that went wrong', items: [
        ['rescue', 'Rescue Broken Uninstall...'],
        ['removeEntry', 'Remove Entry...'],
      ] },
      { group: 'Program', tip: 'Look at, label, back up or hide the selected program', items: [
        ['analyzeProgram', 'Analyze Program...', 'Ctrl+I'],
        ['setGroup', 'Set Group...', 'Ctrl+G'],
        ['backupProgram', 'Migrate / Back Up Program...'],
        ['hide', 'Hide From List'],
        ['unhide', 'Unhide'],
      ] },
      { group: 'Open', tip: 'Open something that belongs to the selected program', items: [
        ['registry', 'Registry Entry'],
        ['folder', 'Installation Folder'],
        ['search', 'Search Online'],
      ] },
      null,
      ['properties', 'Properties', 'Alt+Enter'],
    ],
  ],
  [
    'View',
    [
      { group: 'Go to', tip: 'Switch to another part of Purgeon', items: [
        ['view:desktop', 'Programs', 'Ctrl+1'],
        ['view:store', 'Apps', 'Ctrl+2'],
        ['view:monitored', 'Monitored Programs', 'Ctrl+3'],
        ['view:processes', 'Processes'],
        ['view:debloat', 'Debloat', 'Ctrl+5'],
        ['view:startup', 'Startup', 'Ctrl+6'],
        ['view:services', 'Services'],
        ['view:junk', 'Cleaner', 'Ctrl+8'],
        ['view:disk', 'Disk Usage', 'Ctrl+Shift+0'],
        ['view:archive', 'Uninstall Archive', 'Ctrl+9'],
        ['view:timeline', 'Change Timeline', 'Ctrl+T'],
        ['diskMap', 'Disk Space Map...'],
      ] },
      null,
      ['palette', 'Command Palette...', 'Ctrl+K'],
      ['find', 'Find...', 'Ctrl+F'],
      ['refresh', 'Refresh', 'F5'],
      null,
      { group: 'Zoom', tip: 'Make the text bigger or smaller', items: [
        ['zoomIn', 'Zoom In', 'Ctrl++'],
        ['zoomOut', 'Zoom Out', 'Ctrl+-'],
        ['zoomReset', 'Reset Zoom', 'Ctrl+0'],
      ] },
      { group: 'Appearance', tip: 'How the window and the list look', items: [
        ['toggleGrid', 'Grid Lines'],
        ['toggleHidden', 'Show Hidden Programs'],
        ['theme:dark', 'Dark Theme'],
        ['theme:light', 'Light Theme'],
        ['theme:contrast', 'High Contrast'],
      ] },
      { group: 'Window', tip: 'How the window itself behaves', items: [
        ['toggleOnTop', 'Always on Top'],
        ['toggleMinTray', 'Minimize to Tray'],
        ['close:ask', 'Close Button Asks'],
        ['close:tray', 'Close Button Hides to Tray'],
        ['close:exit', 'Close Button Exits'],
        ['toggleStartTray', 'Start Minimized to Tray'],
        ['toggleAutostart', 'Start with Windows'],
      ] },
      { group: 'Background', tip: 'What Purgeon does while it sits in the tray', items: [
        ['schedule', 'Background Monitoring...'],
        ['syncFolder', 'Choose Sync Folder...'],
        ['settingsSync', 'Review Preference Sync...'],
      ] },
      null,
    ],
  ],
  [
    'Tools',
    [
      ['monitor', 'Monitor an Installation...', 'Ctrl+M'],
      ['toggleDetect', 'Setup Monitor (Detect Installations)'],
      ['toggleWatchStartup', 'Startup Monitor (New Startup Entries)'],
      ['toggleResourceAlerts', 'Resource Alerts'],
      ['toggleSizeHistory', 'Record Program Size History'],
      ['trials', 'Trial Installs...'],
      ['queue', 'Uninstall Queue...'],
      null,
      { group: 'Records', tip: 'Backups, snapshots and the history of changes', items: [
        ['view:backups', 'Backups', 'Ctrl+4'],
        ['view:history', 'Change History', 'Ctrl+H'],
        ['view:snapshots', 'Snapshots', 'Ctrl+7'],
        ['takeSnapshot', 'Take a Snapshot...'],
      ] },
      { group: 'Find & Fix', tip: 'Track down leftovers and put things back', items: [
        ['restoreProgram', 'Restore a Program Backup...'],
        ['whoOwns', 'Who Owns This...'],
        ['orphans', 'Find Orphaned Leftovers...'],
        ['regSearch', 'Search Registry...'],
        ['browsers', 'Browser Clean-up...'],
      ] },
      ['sysinfo', 'System Info...'],
      null,
      { group: 'Lists & Portable', tip: 'Program lists, updates and portable apps.', items: [
        ['updates', 'Program Updates (winget)...'],
        ['exportWinget', 'Export Program List (winget)...'],
        ['portable', 'Portable Apps...'],
      ] },
      ['maintenance', 'Scheduled Maintenance...'],
      null,
      ['settings', 'Settings...', 'Ctrl+,'],
      { group: 'Advanced Tools', tip: 'Powerful tools, kept out of the main window', items: [
        ['recoveryPackages', 'Recovery Packages...'],
        ['sharedComponents', 'Shared Components...'],
        ['secureErase', 'Secure Erase...'],
        ['duplicateFiles', 'Duplicate Files...'],
        ['duplicatePrograms', 'Duplicate Programs...'],
        ['gamesLibrary', 'Games...'],
        ['relationshipGraph', 'Relationship Graph...'],
      ] },
      { group: 'System Tools', tip: 'Power, booting, restore points, logs, health and scheduled tasks', items: [
        ['powerOptions', 'Power Options...'],
        ['systemRestore', 'System Restore...'],
        ['bootOptions', 'Boot Options...'],
        ['eventLogs', 'Event Logs...'],
        ['healthCheck', 'Health Check...'],
        ['selfHealth', 'Purgeon Health...'],
        ['scheduledTasks', 'Scheduled Tasks...'],
        ['driverRetirementAdvisor', 'Driver Retirement Advisor...'],
      ] },
    ],
  ],
  ['Help', [['palette', 'Command Palette...', 'Ctrl+K'], ['guide', 'User Guide'], ['shortcuts', 'Keyboard Shortcuts'], ['welcome', 'Welcome Back'], null, ['updates', 'Check for Updates...'], ['about', 'About']]],
];

// Every command in a menu's entries, with flyout groups opened out flat —
// for the command palette and the command list, which search across menus.
export const flattenMenuEntries = (entries) =>
  entries.flatMap((it) => (!it ? [] : Array.isArray(it) ? [it] : flattenMenuEntries(it.items)));

// Mouse or keyboard: Alt plus a menu's first letter opens it; arrow keys move between items and
// menus, Enter chooses, Escape closes.
// Purgeon draws its own title bar (the menu bar), so it can hold the always-on-top pin.
const appWindow = () => import('@tauri-apps/api/window').then(({ getCurrentWindow }) => getCurrentWindow());

// The empty part of the title bar: drag to move the window, double-click to maximize or restore.
function TitleSpace() {
  return (
    <div
      className="title-space"
      title={tx("Drag to move the window; double-click to maximize or restore it")}
      onMouseDown={(e) => {
        if (e.button !== 0) return;
        appWindow()
          .then((w) => (e.detail === 2 ? w.toggleMaximize() : w.startDragging()))
          .catch(() => { /* Best effort: window drag/maximize only. */ });
      }}
    >
      <span>{tx("Purgeon")}</span>
    </div>
  );
}

const PinIcon = ({ on }) => (
  <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true" style={{ transform: on ? 'none' : 'rotate(45deg)' }}>
    <path d="M10.2 1.3 14.7 5.8 13.6 6.9 12.7 6.6 10 9.3 10.5 12.4 9.4 13.5 6.6 10.7 2.4 14.9 1.1 14.9 1.1 13.6 5.3 9.4 2.5 6.6 3.6 5.5 6.7 6 9.4 3.3 9.1 2.4Z" fill={on ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="1.2" strokeLinejoin="round" />
  </svg>
);

// Pin, minimize, maximize and close, in that order at the right end of the title bar.
function WindowControls({ pinned, onPin, toTray }) {
  const [max, setMax] = useState(false);
  useEffect(() => {
    let off = null;
    appWindow()
      .then(async (w) => {
        setMax(await w.isMaximized());
        off = await w.onResized(async () => setMax(await w.isMaximized()));
      })
      .catch(() => { /* Best effort: window chrome only. */ });
    return () => off?.();
  }, []);
  const run = (fn) => () => appWindow().then(fn).catch(() => { /* Best effort: window chrome only. */ });
  return (
    <div className="win-controls">
      <button
        className={`win-btn pin ${pinned ? 'on' : ''}`}
        onClick={onPin}
        aria-pressed={pinned}
        title={pinned ? tx("Always on top is on: Purgeon stays in front of other windows. Click to turn it off.") : tx("Always on top: keep Purgeon in front of other windows, even when you click elsewhere (View › Always on Top).")}
      >
        <PinIcon on={pinned} />
      </button>
      <button className="win-btn glyph" onClick={toTray ? () => api.invoke('app:hideToTray') : run((w) => w.minimize())} title={toTray ? tx("Minimize to the tray: the window and its taskbar button go away; left-click the tray icon to bring it back (View › Minimize to Tray)") : tx("Minimize to the taskbar (View › Minimize to Tray sends it to the tray instead)")} aria-label={tx("Minimize")}>
        {''}
      </button>
      <button className="win-btn glyph" onClick={run((w) => w.toggleMaximize())} title={max ? tx("Restore the window to its earlier size") : tx("Maximize the window")} aria-label={max ? tx("Restore") : tx("Maximize")}>
        {max ? '' : ''}
      </button>
      <button className="win-btn glyph close" onClick={run((w) => w.close())} title={tx("Close Purgeon (it keeps running in the tray with View › Close to Tray)")} aria-label={tx("Close")}>
        {''}
      </button>
    </div>
  );
}

function MenuBar({ onAction, checked = {}, right = null, controls = null, menus = MENUS }) {
  const [open, setOpen] = useState(null);
  const [sub, setSub] = useState(null); // the open flyout group, by entry index
  useEffect(() => setSub(null), [open ]);
  const bar = useRef(null);
  const focusItem = (step) => {
    const items = [...(bar.current?.querySelectorAll('.dropdown button') || [])];
    if (!items.length) return;
    const at = items.indexOf(document.activeElement);
    items[(at + step + items.length) % items.length].focus();
  };
  useEffect(() => {
    if (open === null) return;
    const close = () => setOpen(null);
    window.addEventListener('mousedown', close);
    window.addEventListener('blur', close);
    return () => {
      window.removeEventListener('mousedown', close);
      window.removeEventListener('blur', close);
    };
  }, [open]);
  useEffect(() => {
    const onKey = (e) => {
      if (e.altKey && !e.ctrlKey && /^[a-z]$/i.test(e.key)) {
        const i = menus.findIndex(([label]) => label[0].toLowerCase() === e.key.toLowerCase());
        if (i >= 0 && !document.querySelector('.overlay')) {
          e.preventDefault();
          setOpen(i);
          setTimeout(() => focusItem(1), 0);
        }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
  const onMenuKey = (e, i) => {
    if (e.key === 'ArrowDown') (e.preventDefault(), focusItem(1));
    else if (e.key === 'ArrowUp') (e.preventDefault(), focusItem(-1));
    else if (e.key === 'ArrowRight' && e.target.closest?.('[data-sub]')) {
      // Right arrow on a group opens its flyout and moves into it.
      e.preventDefault();
      const g = e.target.closest('[data-sub]');
      setSub(Number(g.dataset.sub));
      setTimeout(() => g.parentElement.querySelector('.submenu button')?.focus(), 0);
    } else if (e.key === 'ArrowLeft' && e.target.closest?.('.submenu')) {
      // Left arrow inside a flyout closes it and returns to its group.
      e.preventDefault();
      const fly = e.target.closest('.submenu');
      setSub(null);
      fly.parentElement.querySelector('[data-sub]')?.focus();
    } else if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
      e.preventDefault();
      setOpen((i + (e.key === 'ArrowRight' ? 1 : menus.length - 1)) % menus.length);
      setTimeout(() => focusItem(1), 0);
    } else if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      setOpen(null);
    }
  };
  return (
    <div className="menubar" role="menubar" ref={bar} onMouseDown={(e) => e.stopPropagation()}>
      {menus.map(([label, entries], i) => (
        <div key={tx(label)} className="menubar-item">
          <button
            className={open === i ? 'open' : ''}
            aria-haspopup="menu"
            aria-expanded={open === i}
            title={tx(MENU_TIPS[label] || '')}
            aria-keyshortcuts={`Alt+${label[0]}`}
            onClick={() => setOpen(open === i ? null : i)}
            onMouseEnter={() => open !== null && setOpen(i)}
            onKeyDown={(e) => e.key === 'ArrowDown' && (e.preventDefault(), setOpen(i), setTimeout(() => focusItem(1), 0))}
          >
            <span>{tx(label)}</span><span className="menu-mnemonic"> ({label[0]})</span>
          </button>
          {open === i && (
            <div className="context-menu dropdown" role="menu" onKeyDown={(e) => onMenuKey(e, i)}>
              {entries.map((it, j) => {
                if (!it) return <div key={j} className="sep" role="separator" />;
                const itemButton = (item, key, inFlyout) => (
                  <button
                    key={key}
                    role={item[0] in checked ? 'menuitemcheckbox' : 'menuitem'}
                    aria-checked={item[0] in checked ? !!checked[item[0]] : undefined}
                    title={tx(ACTION_TIPS[item[0]] || '')}
                    onMouseEnter={inFlyout ? undefined : () => setSub(null)}
                    onClick={() => {
                      setOpen(null);
                      onAction(item[0]);
                    }}
                  >
                    <span>
                      {item[0] in checked && <span className="check">{checked[item[0]] ? '✓' : ''}</span>}
                      {tx(item[1])}
                    </span>
                    <span className="accel">{item[2]}</span>
                  </button>
                );
                if (Array.isArray(it)) return itemButton(it, j, false);
                // A group: its items live in a flyout to the side.
                return (
                  <div key={j} className="submenu-wrap">
                    <button
                      data-sub={j}
                      aria-haspopup="menu"
                      aria-expanded={sub === j}
                      title={tx(it.tip || '')}
                      onMouseEnter={() => setSub(j)}
                      onClick={() => setSub(sub === j ? null : j)}
                    >
                      <span>{tx(it.group)}</span>
                      <span className="accel">›</span>
                    </button>
                    {sub === j && (
                      <div className="context-menu submenu" role="menu" onMouseEnter={() => setSub(j)}>
                        {it.items.map((item, k) => itemButton(item, k, true))}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      ))}
      <TitleSpace />
      {right && <div className="menubar-right">{right}</div>}
      {controls}
    </div>
  );
}

export default function App() {
  const [view, setView] = useState('desktop');
  const [advancedNavOpen, setAdvancedNavOpen] = useState(false);
  useEffect(() => { if (isAdvancedView(view)) setAdvancedNavOpen(true); }, [view]);
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [filter, setFilter] = useState('');
  const [quickFilter, setQuickFilter] = useState('all');
  const [sort, setSort] = useState({ col: 'name', dir: 1 });
  const [selected, setSelected] = useState(null);
  const [icons, setIcons] = useState({});
  const [admin, setAdmin] = useState(null);
  const [specs, setSpecs] = useState(null);
  const [modal, setModal] = useState(null);
const [busy, setBusy] = useState(null); // { message, progress, current, total, canPause, canCancel, onPause, onCancel }
const [menu, setMenu] = useState(null);
  // Multi-selection (keys); `selected` is the focused row and the range anchor moves with plain clicks.
  const [marked, setMarked] = useState(() => new Set());
  const anchor = useRef(null);
  const [busyStop, setBusyStop] = useState(null);
  const stopBatch = useRef(false);
  const pausedBatch = useRef(false);
  const [notice, setNotice] = useState(null);
// Undo toast: last removal/change can be undone within 30 seconds.
const [undoStack, setUndoStack] = useState([]);
const undoTimerRef = useRef(null);
// View history for back/forward navigation.
const viewNavigation = useRef({ entries: ['desktop'], index: 0 });
// Recently viewed/acted-on programs (most recent first, max 10).
const [recentPrograms, setRecentPrograms] = useState([]);

// Ref-owned navigation avoids an effect updating its own dependency forever.
useEffect(() => {
  const navigation = viewNavigation.current;
  if (navigation.entries[navigation.index] === view) return;
  const entries = [...navigation.entries.slice(0, navigation.index + 1), view].slice(-50);
  viewNavigation.current = { entries, index: entries.length - 1 };
}, [view]);
const goBack = useCallback(() => {
  const navigation = viewNavigation.current;
  if (navigation.index > 0) { navigation.index -= 1; setView(navigation.entries[navigation.index]); }
}, []);
const goForward = useCallback(() => {
  const navigation = viewNavigation.current;
  if (navigation.index < navigation.entries.length - 1) { navigation.index += 1; setView(navigation.entries[navigation.index]); }
}, []);

// Add a program to recent programs.
const addRecent = useCallback((program) => {
  setRecentPrograms((prev) => {
    const filtered = prev.filter((p) => p.key !== program.key);
    return [program, ...filtered].slice(0, 10);
  });
}, []);

  const [restoreOn, setRestoreOn] = useState(true);
  const [silentOn, setSilentOn] = useState(false);
  const [safeOn, setSafeOn] = useState(false);
  const [gridOn, setGridOn] = useState(true);
  const [theme, setTheme] = useState('dark');
  const [syncOn, setSyncOn] = useState(false);
  const [syncFolder, setSyncFolder] = useState('');
  const [scheduleOn, setScheduleOn] = useState(false);
  // What the close button does: 'ask', 'tray' (keep running in the tray) or 'exit'.
const [closeAction, setCloseAction] = useState('ask');
const [closeAsk, setCloseAsk] = useState(false);
// First-run onboarding state.
const [hasSeenWelcome, setHasSeenWelcome] = useState(null); // null = not yet loaded from settings
const [welcomeOpen, setWelcomeOpen] = useState(false);
const [updateShown, setUpdateShown] = useState(false);
const [firstRunTipDismissed, setFirstRunTipDismissed] = useState(() => new Set());
const [tipsActive, setTipsActive] = useState(false);
  // Window options (View menu); Start with Windows is read from Task Scheduler.
  const [win, setWin] = useState({ alwaysOnTop: false, minimizeToTray: false, startInTray: false });
  const [autostartOn, setAutostartOn] = useState(false);
  const [detectOn, setDetectOn] = useState(false);
  const [watchStartupOn, setWatchStartupOn] = useState(true);
  const watchStartupRef = useRef(true);
  const [startupMonitoring, setStartupMonitoring] = useState(false);
  const [resourceAlerts, setResourceAlerts] = useState(false);
  const [recordSizeHistory, setRecordSizeHistory] = useState(false);
  const [settingsReady, setSettingsReady] = useState(false);
  const sizeHistoryEnabled = useRef(false);
  sizeHistoryEnabled.current = settingsReady && recordSizeHistory;
  // Programs hidden from the lists ({ programKey: name }); View › Show Hidden Programs shows them dimmed.
  const [hidden, setHidden] = useState({});
  const [showHidden, setShowHidden] = useState(false);
  const [shellOn, setShellOn] = useState(false);
  const [palette, setPalette] = useState(false);
  const outsideChecked = useRef(false);
const [zoom, setZoom] = useState(1);
const [textScale, setTextScale] = useState(1);
const [reducedMotion, setReducedMotion] = useState(false);
// Program groups ({ programKey: group }) and the group the program lists are filtered to.
  const [groups, setGroups] = useState({});
  const [groupFilter, setGroupFilter] = useState(ALL_GROUPS);
  // Per-program insights (signature, installed together, offers, growth), loaded after the list.
  const [insight, setInsight] = useState({});
  const sizeTimer = useRef(null);
  // Measured sizes/dates waiting to be applied to the list (see the onMeasured effect).
  const measuredPending = useRef(new Map());
  const measuredTimer = useRef(null);
  const groupNames = useMemo(() => [...new Set(Object.values(groups))].sort((a, b) => a.localeCompare(b)), [groups]);
  const debloatGatePassed = useRef(false);
  const searchRef = useRef(null);
  const [cmdOpen, setCmdOpen] = useState(false);
  const [cmdIdx, setCmdIdx] = useState(-1);
  const listRef = useRef(null);
  const actionBarRef = useRef(null);
  const desktopCache = useRef([]);
  const lastListView = useRef('desktop');
  // Debloat and Startup views load their own data; their status text and remount key live here.
  const [customStatus, setCustomStatus] = useState('');
  const [customKey, setCustomKey] = useState(0);
  // The program list to go back to when a toolbar view is closed.
  if (!VIEWS[view].button) lastListView.current = view;
  const toggleView = (v) => setView(view === v ? lastListView.current : v);
  const loadGeneration = useRef(0);
  const currentView = useRef(view);
  currentView.current = view;
  const mounted = useRef(true);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; loadGeneration.current++; }; }, []);

  const load = useCallback(async (v = view) => {
    if (!mounted.current || v !== currentView.current) return;
    const generation = ++loadGeneration.current;
    const current = () => mounted.current && generation === loadGeneration.current && v === currentView.current;
    if (VIEWS[v].custom) { setLoading(false); return setCustomKey((k) => k + 1); }
    setLoading(true);
    setError('');
    try {
      let data;
      if (v === 'monitored') data = await api.invoke('monitor:list');
      else if (v === 'backups') data = await api.invoke('backups:list');
      else if (v === 'history') data = await api.invoke('history:list');
      else if (v === 'snapshots') data = await api.invoke('snapshots:list');
      else if (v === 'archive') data = await api.invoke('archive:list');
      else if (v === 'timeline') data = await api.invoke('explore:timeline', desktopCache.current);
      else data = await api.invoke('programs:list', v);
      if (!current()) return;
      if (v === 'desktop') {
        desktopCache.current = data;
        defer(() => {
          if (!current()) return;
          api.invoke('programs:measure', data).catch(() => { /* Best effort: enrichment only; the loaded list stands. */ });
          api.invoke('programs:insights', data).then((value) => { if (current()) setInsight(value); }).catch(() => { /* Best effort: enrichment only; the loaded list stands. */ });
        });
        if (!outsideChecked.current) {
          outsideChecked.current = true;
          defer(() => {
            if (!current()) { outsideChecked.current = false; return; }
            api.invoke('programs:outside', data).then((gone) => current() && gone.length && setModal((m) => m || { type: 'outside', programs: gone })).catch(() => { /* Best effort: one-time prompt check; no prompt if it fails. */ });
          });
        }
      }
      if (v === 'store') {
        defer(() => {
          if (!current()) return;
          api.invoke('programs:measureStore', data).catch(() => { /* Best effort: enrichment only; the loaded list stands. */ });
        });
      }
      setRows(data.map((r) => toRow(v, r)));
    } catch (e) {
      if (!current()) return;
      setError(e.message);
      setRows([]);
    } finally {
      if (current()) setLoading(false);
    }
  }, [view]);

  useEffect(() => {
    setSelected(null);
    setMarked(new Set());
    // Change History reads newest first; every other list starts alphabetical.
    setSort(view === 'history' || view === 'timeline' ? { col: 'date', dir: -1 } : { col: 'name', dir: 1 });
    anchor.current = null;
    if (!VIEWS[view].custom) load(view);
    else { loadGeneration.current++; setLoading(false); setCustomStatus(''); }
    // The Startup view names the program each entry belongs to, so it needs the program list.
    let active = true;
    if (['startup', 'services'].includes(view) && !desktopCache.current.length) api.invoke('programs:list', 'desktop').then((d) => { if (active && mounted.current) desktopCache.current = d; }).catch(() => { /* Best effort: program-name cache only. */ });
    return () => { active = false; loadGeneration.current++; };
  }, [view]);

  useEffect(() => {
    api.invoke('app:isAdmin').then(setAdmin);
    api.invoke('app:specs').then(setSpecs).catch(() => { /* Best effort: defaults apply if this read fails. */ });
    api.invoke('settings:get').then((s) => {
      setRestoreOn(s.createRestorePoints);
      setSilentOn(!!s.silentUninstall);
      setSafeOn(!!s.safeMode);
      setGridOn(s.gridLines !== false);
      setTheme(s.theme || 'dark');
      setSyncOn(!!s.syncOn);
      setSyncFolder(s.syncFolder || '');
      setHasSeenWelcome(!!s.hasSeenWelcome);
      applyWindow(s);
      setSettingsReady(true);
      api.invoke('backups:prune').catch(() => { /* Best effort: housekeeping. */ });
      setZoom(s.zoom || 1);
      applyZoom(s.zoom || 1);
      setTextScale(s.textScale || 1);
      setReducedMotion(!!s.reducedMotion);
      // Update notification: checked once on startup, never nagging.
      updatecheck.check().then(({ enabled, update, error }) => {
        if (enabled && update && update.newer && !updateShown) {
          setUpdateShown(true);
          setModal({ type: 'updateAvailable', version: update.version });
        }
      }).catch(() => { /* Best effort: the startup update check never nags. */ });
    });
    api.invoke('schedule:status').then((s) => s && setScheduleOn(!!s.registered)).catch(() => { /* Best effort: defaults apply if this read fails. */ });
    api.invoke('monitor:status').then((s) => s && setModal({ type: 'monitor', resume: s }));
    // A removal cut off by a crash or power cut comes first.
    api.invoke('backups:interrupted').then((p) => p && setModal({ type: 'interrupted', pending: p })).catch(() => { /* Best effort: the removal path re-checks before any new cleanup. */ });
    // Both reads are best effort: on failure the defaults apply and the
    // damaged-file note is simply not shown.
    api.invoke('groups:get').then(setGroups).catch(() => { /* Best effort: see the note above. */ }).then(() =>
      // A damaged data file (kept as a ".damaged" copy) is worth one clear note.
      api.invoke('app:dataDamage').then((list) => {
        if (list && list.length) setError(tx("A Purgeon data file was damaged and could not be read ({p0}). A copy of each was kept beside it with \".damaged\" in the name, and Purgeon is continuing with safe defaults.", { p0: (list.map((d) => d.file).join(', ')) }));
      }).catch(() => { /* Best effort: see the note above. */ })
    );
    api.invoke('shell:enabled').then(setShellOn).catch(() => { /* Best effort: defaults apply if this read fails. */ });
    api.invoke('autostart:enabled').then(setAutostartOn).catch(() => { /* Best effort: defaults apply if this read fails. */ });
    // Requests from the command line, the Explorer right-click menu and the RunOnce entry.
    const launch = window.__sweepLaunch || [];
    const arg = (name) => {
      const i = launch.findIndex((a) => a.toLowerCase() === name);
      return i >= 0 ? launch[i + 1] || '' : null;
    };
    if (launch.some((a) => a.toLowerCase() === '--resume-queue')) setTimeout(() => openQueue(true), 1500);
    else
      api.invoke('queue:get').then((q) => (q?.intent || q?.restartNeeded) && setModal({ type: 'queue', queue: q })).catch(() => { /* Best effort: the queue is re-read when it is opened. */ });
    if (arg('--who-owns')) setModal({ type: 'whoOwns', target: arg('--who-owns') });
    if (arg('--uninstall-target')) setTimeout(() => uninstallTarget(arg('--uninstall-target')), 2500);
    // The page is alive and about to listen for the close question: from here on the
    // native side may intercept a close and ask; before this it must let it through.
    api.invoke('app:ready').catch(() => { /* Best effort: readiness handshake. */ });
    // Tray menu choices.
    let unlisten = null;
    let unlistenClose = null;
    import('@tauri-apps/api/event')
      .then(({ listen }) => listen('close-requested', () => setCloseAsk(true)))
      .then((u) => (unlistenClose = u))
      .catch(() => { /* Best effort: listener setup; the close flow has a native fallback. */ });
    import('@tauri-apps/api/event')
      .then(({ listen }) => listen('tray', (e) => (e.payload === 'junk' ? setView('junk') : e.payload === 'startup' ? setView('startup') : e.payload === 'updates' ? setModal({ type: 'updates' }) : e.payload === 'monitor' ? setModal((m) => m || { type: 'monitor' }) : null)))
      .then((u) => (unlisten = u))
      .catch(() => { /* Best effort: listener setup; tray actions are a shortcut, not the only path. */ });
    return () => {
      unlisten?.();
      unlistenClose?.();
    };
  }, []);

  useEffect(() => {
    if (!settingsReady || !startupMonitoring) return undefined;
    let active = true;
    const first = setTimeout(() => checkStartup(true, () => active), 8000);
    const every = setInterval(() => checkStartup(true, () => active), 10 * 60 * 1000);
    return () => { active = false; clearTimeout(first); clearInterval(every); };
  }, [settingsReady, startupMonitoring]);

  useEffect(() => {
    if (!settingsReady || !resourceAlerts) return undefined;
    let active = true;
    const first = setTimeout(() => checkAlerts(() => active), 30000);
    const every = setInterval(() => checkAlerts(() => active), 60 * 1000);
    return () => { active = false; clearTimeout(first); clearInterval(every); };
  }, [settingsReady, resourceAlerts]);

  useEffect(() => {
    if (!settingsReady || !recordSizeHistory) clearTimeout(sizeTimer.current);
    return () => clearTimeout(sizeTimer.current);
  }, [settingsReady, recordSizeHistory]);

    // Show the welcome dialog on first launch, after settings are loaded.
    useEffect(() => {
      if (hasSeenWelcome === null) return; // settings not loaded yet
      if (!hasSeenWelcome) {
        setWelcomeOpen(true);
      }
    }, [hasSeenWelcome]);

    // Store the welcome-seen flag so it doesn't show again.
    const markWelcomeSeen = useCallback(async () => {
      await api.invoke('settings:set', { hasSeenWelcome: true }).catch(() => { /* Best effort: worst case the welcome shows once more. */ });
      setHasSeenWelcome(true);
    }, []);

    // The theme lives on the root element so dialogs and menus follow it too.
    useEffect(() => {
      document.documentElement.dataset.theme = theme;
      document.documentElement.style.setProperty('--text-scale', textScale);
      document.documentElement.dataset.reducedMotion = reducedMotion;
    }, [theme, textScale, reducedMotion]);

  // Icons arrive in one batch after the list is shown; programs without one keep a placeholder.
  const iconLoader = useRef(null);
  if (!iconLoader.current) iconLoader.current = createIconLoader((list) => api.invoke('icons:get', list));
  const iconSources = useRef(new Map());
  useEffect(() => {
    if (view !== 'desktop') return;
    let cancelled = false;
    const source = new Map(rows.map((row) => [row.key, iconIdentity(row)]));
    const old = iconSources.current;
    iconSources.current = source;
    iconLoader.current.retain(rows);
    setIcons((values) => Object.fromEntries(Object.entries(values).filter(([key]) => source.has(key) && source.get(key) === old.get(key))));
    iconLoader.current.load(rows)
      .then((found) => {
        if (!cancelled) setIcons((m) => ({ ...m, ...Object.fromEntries(rows.filter((r) => iconSources.current.get(r.key) === source.get(r.key)).map((r) => [r.key, found?.[r.key] || null])) }));
      })
      .catch(() => { /* Best effort: icons are decoration; placeholders stay. */ });
    return () => {
      cancelled = true;
    };
  }, [rows, view]);

  // A program's architecture: from its program file when known, otherwise from where Windows lists it.
  const archOf = (r) => {
    const a = insight[r.key]?.arch;
    if (a) return { text: { x64: '64-bit', x86: '32-bit', arm64: 'ARM64', arm: 'ARM' }[a] || a, how: `${ARCH_LABEL[a] || a}, read from its program file ${insight[r.key].exe}.${a === 'x86' ? ' (.NET programs built for “Any CPU” show as 32-bit but run as 64-bit.)' : ''}` };
    if (r.arch === 'x86') return { text: '32-bit', how: 'Listed in the 32-bit part of the registry (WOW6432Node); its program file could not be checked.' };
    if (r.arch === 'x64') return { text: '64-bit', how: 'Listed in the 64-bit part of the registry; its program file could not be checked.' };
    return { text: '', how: 'Installed for your user only; its program file could not be checked.' };
  };
  const visible = useMemo(() => {
    const q = filter.trim().toLowerCase();
    const programs = view === 'desktop' || view === 'store';
    const builtin = BUILTIN_GROUPS.find(([id]) => id === groupFilter);
    const inGroup = (r) =>
      !programs || groupFilter === ALL_GROUPS || (builtin ? !!builtin[2](r, insight[r.key]) : groupFilter === UNGROUPED ? !groups[r.key] : groups[r.key] === groupFilter);
    const shown = (r) => !programs || showHidden || !hidden[r.key];
    const thirtyDaysAgo = Date.now() - 30 * 86400000;
    const list = rows.filter((r) => {
      if (!shown(r) || !inGroup(r)) return false;
      if (q && !`${r.name} ${r.publisher || ''} ${(programs && groups[r.key]) || ''}`.toLowerCase().includes(q)) return false;
      if (quickFilter !== 'all') {
        if (quickFilter === 'desktop' && r.store) return false;
        if (quickFilter === 'store' && !r.store) return false;
        if (quickFilter === 'recent') {
          const d = r.date ? new Date(r.date).getTime() : 0;
          if (!d || d < thirtyDaysAgo) return false;
        }
        if (quickFilter === 'large') {
          const kb = r.sizeKB || r.sortSize || 0;
          if (kb < 100 * 1024) return false;
        }
        if (quickFilter === 'unsigned') {
          const sig = insight[r.key]?.signature;
          if (!sig || sig === 'Valid') return false;
        }
        if (quickFilter === 'used') {
          const t = insight[r.key]?.written;
          if (!t || new Date(t).getTime() < thirtyDaysAgo) return false;
        }
      }
      return true;
    });
    const val = (r) => (sort.col === 'size' ? r.sortSize : sort.col === 'arch' ? archOf(r).text : sort.col === 'date' && r.sortDate ? r.sortDate : sort.col === 'used' ? (insight[r.key]?.written || '').toString().toLowerCase() : (r[sort.col] || '').toString().toLowerCase());
    return [...list].sort((a, b) => {
      const x = val(a);
      const y = val(b);
      return (x < y ? -1 : x > y ? 1 : 0) * sort.dir;
    });
  }, [rows, filter, sort, groups, groupFilter, view, insight, hidden, showHidden]);
  const hiddenCount = view === 'desktop' || view === 'store' ? rows.filter((r) => hidden[r.key]).length : 0;

  const current = visible.find((r) => r.key === selected) || null;
  const monitoredIndex = useMemo(() => recordingIndex(view === 'monitored' ? rows : []), [view, rows]);
  const canCompareRecording = !loading && current && monitoredIndex.get(current.id) === current
    && [...monitoredIndex].some(([id, item]) => id !== current.id && item);
  const markedRows = visible.filter((r) => marked.has(r.key));
  const batchable = view === 'desktop' || view === 'store';
  // Lists where several rows can be selected: programs (batch uninstall) and snapshots (compare two).
  const multi = batchable || view === 'snapshots';
  const isBatch = batchable && markedRows.length > 1;

  // ---- selection -----------------------------------------------------------

  const selectRow = (key, { ctrl = false, shift = false } = {}) => {
    const keys = visible.map((r) => r.key);
    if (shift && anchor.current && keys.includes(anchor.current)) {
      const [a, b] = [keys.indexOf(anchor.current), keys.indexOf(key)].sort((x, y) => x - y);
      setMarked(new Set(keys.slice(a, b + 1)));
      setSelected(key);
    } else if (ctrl) {
      setMarked((m) => {
        const n = new Set(m);
        n.has(key) ? n.delete(key) : n.add(key);
        return n;
      });
      anchor.current = key;
      setSelected(key);
    } else {
      // Clicking the same already-selected row again deselects it.
      if (marked.size === 1 && marked.has(key)) {
        setMarked(new Set());
        setSelected(null);
        anchor.current = null;
      } else {
        const program = visible.find((r) => r.key === key);
        if (program) addRecent(program);
        setMarked(new Set([key]));
        anchor.current = key;
        setSelected(key);
      }
    }
  };

  // ---- restore points ------------------------------------------------------

  const confirmWithRestore = (message, detail, confirmId) =>
    api.invoke('dialog:confirm', { message, detail, confirmId, checkboxLabel: 'Create a restore point first', checkboxChecked: restoreOn });

  const makeRestorePoint = async (description, kind) => {
    setBusy(tx("Creating a restore point…\nThis can take a minute."));
    try {
      const r = await api.invoke('restore:create', { description, kind });
      setNotice(r.created ? { tone: 'ok', text: `Restore point created: "${description}".` } : { tone: 'warn', text: `${r.reason} Continuing without one.` });
    } catch (e) {
      setNotice({ tone: 'warn', text: tx("No restore point was made: {p0} Continuing without one.", { p0: (e.message) }) });
    } finally {
      setBusy('');
    }
  };

  // Called by the Debloat view before a change; asks once per session.
  const beforeDebloatChange = async (title) => {
    if (debloatGatePassed.current || !restoreOn) return true;
    const r = await confirmWithRestore('Change Windows settings?', `Purgeon will apply "${title}". This question appears only before your first debloat change of this session.`, 'confirmDebloat');
    if (!r.ok) return false;
    if (r.checked) await makeRestorePoint('Purgeon: before Windows debloat changes', 'settings');
    debloatGatePassed.current = true;
    return true;
  };

  // ---- actions -------------------------------------------------------------

  // Zoom steps are remembered between sessions.
  const changeZoom = async (direction) => {
    const next = nextStep(zoom, direction);
    setZoom(next);
    await api.invoke('settings:set', { zoom: next });
    await applyZoom(next);
    setNotice({ tone: 'ok', text: tx("Zoom {p0}%", { p0: (Math.round(next * 100)) }) });
  };

  // Reverses one Change History entry and reports what happened.
  const runUndo = async (historyId, title) => {
    setModal(null);
    setBusy({ message: tx("Undoing…"), canCancel: true, onCancel: () => api.invoke('backups:restoreCancel').catch(() => { /* Best effort: cancel signal; the operation reports its own outcome. */ }) });
    try {
      const result = await api.invoke('history:undo', historyId);
      if (Array.isArray(result)) setModal({ type: 'results', title: tx("Undo Report"), results: result });
      else setNotice({ tone: 'ok', text: tx("Undone: {p0}", { p0: (title) }) });
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy('');
      api.invoke('groups:get').then(setGroups).catch(() => { /* Best effort: defaults apply if this read fails. */ });
      load();
    }
  };

  // The Removal Report's Undo button: restore that backup through its history entry.
  const undoRemoval = async (backupId) => {
    const entry = (await api.invoke('history:list')).find((e) => e.undo?.channel === 'backups:restore'
      && (typeof e.undo.arg === 'string' ? e.undo.arg === backupId : e.undo.arg?.id === backupId) && !e.undone);
    if (entry) return runUndo(entry.id, entry.title);
    setModal(null);
    setBusy({ message: tx("Restoring…"), canCancel: true, onCancel: () => api.invoke('backups:restoreCancel').catch(() => { /* Best effort: cancel signal; the operation reports its own outcome. */ }) });
    try {
      setModal({ type: 'results', title: tx("Undo Report"), results: await api.invoke('backups:restore', backupId) });
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy('');
      load();
    }
  };

  // Reads what must be known before uninstalling: installer type, silent switches, the files the
  // installer recorded and what depends on each program. One entry per program, in order.
  const prepare = async (list) => {
    if (!list.length) return [];
    const cancelFlag = { v: false };
    setBusy({ message: list.length === 1 ? tx("Checking {p0}…", { p0: (list[0].name) }) : tx("Checking {p0} programs…", { p0: (list.length) }), canCancel: true, onCancel: () => { cancelFlag.v = true; } });
    try {
      const out = await Promise.all(list.map((p) => api.invoke('program:prepare', p).catch(() => null)));
      return cancelFlag.v ? null : out; // null means: the check was cancelled, stop the whole action
    } finally {
      setBusy('');
    }
  };
  const prepNote = (info, uninstalling = true) => {
    if (!info) return '';
    const parts = [];
    if (info.dependencies?.note) parts.push(`⚠ ${info.dependencies.note}`);
    if (uninstalling && info.installer.label) parts.push(`Installer: ${info.installer.label}${silentOn ? (info.installer.silent ? ' (runs silently)' : ' (no known silent mode, its window will appear)') : ''}.`);
    if (info.installerItems?.length) parts.push(`Its installer recorded ${info.installerItems.length} files, folders or settings; they are included in the leftover scan.`);
    return parts.length ? `\n\n${parts.join('\n\n')}` : '';
  };

  // `owners`: uninstall keys of the programs being removed; anything another installed program still uses is skipped.
  const removeWithBackup = async (title, items, location, owners = [], queueRevision) => {
    setModal(null);
    const locations = [].concat(location || []).filter(Boolean);
    if (locations.length) {
      const procs = (await Promise.all(locations.map((l) => api.invoke('program:processes', l).catch(() => [])))).flat();
      if (procs.length) {
        const ok = await api.invoke('dialog:confirm', {
          confirmId: 'closeRunningPrograms',
          message: 'Close running programs?',
          detail: `These are running from the install folder and would block deletion:\n\n${procs.map((p) => p.ProcessName).join('\n')}`,
        });
        if (ok) await api.invoke('program:killProcesses', procs.map((p) => p.Id));
      }
    }
    setBusy({ message: tx("Backing up and removing selected items…"), canCancel: true, onCancel: () => api.invoke('items:removeCancel').catch(() => { /* Best effort: cancel signal; the operation reports its own outcome. */ }) });
    try {
      const { results, backupId, queueRetirementUnconfirmed } = queueRevision === undefined
        ? await api.invoke('items:remove', { title, items, owners })
        : await api.invoke('queue:removeLeftovers', { revision: queueRevision, items });
      if (backupId && owners.length) api.invoke('archive:attachBackup', { keys: owners, backupId }).catch(() => { /* Best effort: bookkeeping; the reported result stands. */ });
      setModal({
        type: 'results',
        title: tx("Removal Report"),
        results,
        note: queueRetirementUnconfirmed
          ? tx("The removal report is available, but the queue update was not confirmed. Reopen the queue and review remaining items before trying again.")
          : tx("Recovery records were saved. Undo can restore supported changes while their backup payloads and Recycle Bin copies remain available."),
        ...(backupId && { onUndo: () => undoRemoval(backupId) }),
      });
      return true;
    } catch (e) {
      setError(e.message);
      return false;
    } finally {
      setBusy('');
      load();
    }
  };

  const showLeftovers = (p, title, heading, items) =>
    setModal({
      type: 'leftovers',
      title,
      heading,
      items,
      owners: [p.key],
      onRemove: async (sel) => {
        // A force removal that deletes the uninstall entry removes the program: record it in the archive.
        if (/^Force – /.test(title) && sel.some((i) => i.kind === 'key' && i.path.toLowerCase().endsWith(p.key.split('\\').pop().toLowerCase()))) {
          await api.invoke('archive:add', { program: p, how: 'forced' }).catch(() => { /* Best effort: bookkeeping; the reported result stands. */ });
        }
        return removeWithBackup(p.name, sel, p.location, [p.key]);
      },
    });

  const scanFor = async (p, title, headingFn) => {
    setBusy(tx("Scanning for leftovers of {p0}…", { p0: (p.name) }));
    try {
      const items = await api.invoke('program:scan', p);
      showLeftovers(p, title, headingFn(items), items);
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy('');
    }
  };

  const uninstallMonitored = async (rec) => {
    if (!Array.isArray(rec.items) || !Array.isArray(rec.uninstallKeys)) {
      setNotice({ tone: 'warn', text: tx("This recording does not contain the data needed for cleanup.") });
      return;
    }
    const keys = new Set(rec.uninstallKeys.map(normKey));
    const registered = desktopCache.current.find((p) => keys.has(normKey(p.key)));
    const run = registered && (await confirmWithRestore(`Run ${registered.name}'s own uninstaller first?`, 'Recommended. Afterwards Purgeon removes everything else the installation created.', 'confirmRunUninstaller'));
    if (run?.ok) {
      if (run.checked) await makeRestorePoint(`Purgeon: before uninstalling ${registered.name}`, 'uninstall');
      setBusy(tx("Running the uninstaller for {p0}…", { p0: (registered.name) }));
      await api.invoke('program:runUninstaller', registered);
      setBusy('');
    }
    setModal({
      type: 'leftovers',
      title: tx("Uninstall – {p0}", { p0: (rec.name) }),
      heading: tx("This installation created {p0} items. Items already removed are skipped.", { p0: (rec.items.length) }),
      items: rec.items,
      owners: [...rec.uninstallKeys, registered?.key].filter(Boolean),
      onRemove: async (sel) => {
        if (await removeWithBackup(rec.name, sel, null, [...rec.uninstallKeys, registered?.key].filter(Boolean))) {
          await api.invoke('monitor:remove', rec.id);
          load();
        }
      },
    });
  };

  // Runs each program's own uninstaller in turn, then shows one combined leftover list.
  const batchUninstall = async (all) => {
    const lockedOut = all.filter((p) => p.store && p.locked);
    const list = all.filter((p) => !(p.store && p.locked));
    if (!list.length) {
      return setNotice({ tone: 'warn', text: tx("Everything selected is a system component, which Purgeon will not remove.") });
    }
    const prep = await prepare(list.filter((p) => !p.store));
    if (!prep) return setNotice({ tone: 'warn', text: tx("Uninstall cancelled — the pre-uninstall check was stopped.") });
    const infoFor = (p) => prep[list.filter((x) => !x.store).indexOf(p)];
    const line = (p) => {
      const info = infoFor(p);
      const tags = [info?.installer.label, silentOn && info?.installer.silent ? 'silent' : '', info?.dependencies?.kind === 'runtime' ? '\u26a0 shared runtime' : info?.dependencies?.kind === 'driver' ? '\u26a0 driver' : '', info?.dependencies?.dependents?.length ? `\u26a0 needed by ${info.dependencies.dependents.join(', ')}` : ''].filter(Boolean);
      return `\u2022 ${p.name}${tags.length ? `  (${tags.join(', ')})` : ''}`;
    };
    const go = await confirmWithRestore(
      `Uninstall ${list.length} programs?`,
      `${list.map(line).join('\n')}\n\nEach program's own uninstaller runs in turn${silentOn ? '; ones marked silent run without their windows' : ', so finish each uninstaller\'s window'}. Afterwards Purgeon scans all of them for leftovers.${lockedOut.length ? `\n\n${lockedOut.length} selected item(s) are system components and will be left in place.` : ''}`,
      'confirmBatchUninstall'
    );
    if (!go.ok) return;
    if (go.checked) await makeRestorePoint(`Purgeon: before uninstalling ${list.length} programs`, 'uninstall');

    // Provisioned copies: offered once for the whole batch when any app has one.
    const provTargets = list.filter((p) => p.store && p.provisioned);
    let removeProv = false;
    if (provTargets.length) {
      const prov = await api.invoke('dialog:confirm', {
        message: `Also remove ${provTargets.length} provisioned cop${provTargets.length === 1 ? 'y' : 'ies'}?`,
        detail: 'Provisioned copies are built into Windows, so new user accounts would get these apps back. Removing them needs administrator rights and cannot be undone from Purgeon.',
        checkboxLabel: 'Remove the provisioned copies too',
        checkboxChecked: false,
      });
      removeProv = !!(prov?.ok && prov.checked);
    }
    const provNotes = [];

    stopBatch.current = false;
    pausedBatch.current = false;
    setBusyStop(() => () => {
      stopBatch.current = true;
    });
    const outcomes = [];
    for (const [i, p] of list.entries()) {
      if (stopBatch.current) {
        outcomes.push({ p, skipped: true });
        continue;
      }
      while (pausedBatch.current) {
        await new Promise((r) => setTimeout(r, 200));
        if (stopBatch.current) break;
      }
      if (stopBatch.current) {
        outcomes.push({ p, skipped: true });
        continue;
      }
      setBusy({ message: tx("Uninstalling {p0} of {p1}: {p2}", { p0: (i + 1), p1: (list.length), p2: (p.name) }), current: i + 1, total: list.length, canPause: true, canCancel: true, onPause: (paused) => { pausedBatch.current = paused; }, onCancel: () => { stopBatch.current = true; } });
      try {
        const result = await api.invoke('program:runUninstaller', p);
        outcomes.push({ p, result });
        if (result?.ok && removeProv && p.store && p.provisioned) {
          try {
            await api.invoke('programs:removeProvisioned', p.pkgName);
          } catch (e) {
            provNotes.push(`${p.name}: provisioned copy not removed (${e.message})`);
          }
        }
      } catch (e) {
        outcomes.push({ p, result: { ok: false, error: e.message } });
      }
    }
    setBusyStop(null);

    const ran = outcomes.filter((o) => !o.skipped && !o.p.store);
    const items = [];
    for (const [i, { p }] of ran.entries()) {
      if (stopBatch.current) break;
      while (pausedBatch.current) {
        await new Promise((r) => setTimeout(r, 200));
        if (stopBatch.current) break;
      }
      if (stopBatch.current) break;
      setBusy({ message: tx("Scanning for leftovers of {p0}", { p0: (p.name) }), current: i + 1, total: ran.length, canPause: true, canCancel: true, onPause: (paused) => { pausedBatch.current = paused; }, onCancel: () => { stopBatch.current = true; } });
      const found = await api.invoke('program:scan', { ...p, installerItems: infoFor(p)?.installerItems || [] }).catch(() => []);
      items.push(...found.map((it) => ({ ...it, program: p.name })));
    }
    setBusy('');
    load();

    const ok = outcomes.filter((o) => o.result?.ok).length;
    const problems = outcomes
      .filter((o) => !o.result?.ok)
      .map((o) => (o.skipped ? `${o.p.name}: skipped` : o.result.error ? `${o.p.name}: ${o.result.error}` : `${o.p.name}: uninstaller exited with code ${o.result.code}`));
    problems.push(...provNotes);
    const heading = `Uninstalled ${ok} of ${list.length} programs.${problems.length ? ` ${problems.join('; ')}.` : ''} Purgeon found ${items.length} leftover items.`;
    setModal({
      type: 'leftovers',
      title: tx("Batch Uninstall – {p0} programs", { p0: (list.length) }),
      heading,
      items,
      owners: list.map((p) => p.key),
      onRemove: (sel) => removeWithBackup(`Batch uninstall (${list.length} programs)`, sel, ran.map((o) => o.p.location), list.map((p) => p.key)),
    });
  };

  // ---- snapshots -----------------------------------------------------------

  const takeSnapshot = async (name, preset) => {
    setModal(null);
    setBusy({ message: tx("Taking snapshot \"{p0}\"…\nThis takes about {p1}.", { p0: (name), p1: ({ quick: 'a few seconds', standard: '10–20 seconds', deep: 'a minute or more' }[preset]) }), canCancel: true, onCancel: () => api.invoke('snapshots:cancel').catch(() => { /* Best effort: cancel signal; the operation reports its own outcome. */ }) });
    try {
      const meta = await api.invoke('snapshots:take', { name, preset });
      if (meta.cancelled) {
        setNotice({ tone: 'ok', text: tx("Snapshot cancelled — nothing was saved.") });
        return;
      }
      const s = meta.stats;
      setNotice({ tone: 'ok', text: tx("Snapshot \"{p0}\" taken: {p1} files and folders, {p2} registry entries in {p3} s.", { p0: (meta.name), p1: ((s.dirs + s.files).toLocaleString()), p2: ((s.keys + s.values).toLocaleString()), p3: ((s.ms / 1000).toFixed(1)) }) });
      if (view !== 'snapshots') setView('snapshots');
      else load();
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy('');
    }
  };

  // Compares `before` with `after`, or with the system now when `after` is null.
  const runCompare = async (before, after) => {
    const [a, b] = after && after.created < before.created ? [after, before] : [before, after];
    setBusy({ message: b ? tx("Comparing \"{p0}\" with \"{p1}\"…", { p0: (a.name), p1: (b.name) }) : tx("Comparing \"{p0}\" with the system now…\nA fresh snapshot is taken first.", { p0: (a.name) }), canCancel: true, onCancel: () => api.invoke('snapshots:cancel').catch(() => { /* Best effort: cancel signal; the operation reports its own outcome. */ }) });
    try {
      const comparison = await api.invoke('snapshots:compare', { before: a.id, after: b ? b.id : 'now' });
      if (comparison.cancelled) {
        setNotice({ tone: 'ok', text: tx("Comparison cancelled.") });
        return;
      }
      setModal({ type: 'compare', comparison, beforeName: a.name, afterName: b ? b.name : 'Now' });
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy('');
    }
  };

  const cleanupComparison = async (comparison, beforeName, chosen) => {
    const go = await confirmWithRestore(
      `Clean up ${chosen.length} selected difference${chosen.length === 1 ? '' : 's'}?`,
      'Added items are removed, and changed or removed registry values and keys are put back from the earlier snapshot. Review recovery options first and can be undone.',
      'confirmSnapshotCleanup'
    );
    if (!go.ok) return;
    if (go.checked) await makeRestorePoint(`Purgeon: before cleaning up changes since ${beforeName}`, 'settings');
    setBusy(tx("Preparing the cleanup…"));
    let items;
    try {
      items = await api.invoke('snapshots:cleanupItems', { before: comparison.beforeId, selected: chosen });
    } catch (e) {
      setBusy('');
      return setError(e.message);
    }
    setBusy('');
    removeWithBackup(`Cleanup since ${beforeName}`, items);
  };

  // ---- junk files and groups -----------------------------------------------

  const cleanJunk = async (items, categories, bytes, system = []) => {
    if (items.length) {
      const ok = await api.invoke('dialog:confirm', {
        confirmId: 'cleanJunk',
        message: `Attempt cleanup of ${items.length.toLocaleString()} selected files?`,
        detail: `${categories.map((c) => `• ${tx(c.label)}: ${formatBytes(c.bytes)}`).join('\n')}\n\nSelected logical file size: ${formatBytes(bytes)}; actual space recovered may differ. Purgeon will attempt to move eligible files to the Recycle Bin. Recovery is available only if Purgeon records the exact Recycle Bin copy and it remains available. Check Tools > Change History for the result.`,
      });
      if (!ok) return;
      await removeWithBackup(`Junk files (${categories.map((c) => c.label).join(', ')})`, items);
    }
    if (!system.length) return;
    // Windows' own clean-ups are permanent, so they get their own, explicit confirmation.
    const go = await api.invoke('dialog:confirm', {
      confirmId: 'cleanSystemWindows',
      message: `Run ${system.length} permanent Windows clean-up${system.length === 1 ? '' : 's'}?`,
      detail: `${system.map((c) => `• ${tx(c.label)}: ${tx(c.detail)}`).join('\n')}\n\nWindows does these itself. They cannot be undone, and some take several minutes.`,
    });
    if (!go) return;
    setModal(null);
    setBusy({ message: tx("Running Windows clean-up…\nThis can take several minutes."), canCancel: true, onCancel: () => api.invoke('junk:cleanSystemCancel').catch(() => { /* Best effort: cancel signal; the operation reports its own outcome. */ }) });
    try {
      const results = await api.invoke('junk:cleanSystem', system.map((c) => c.id));
      setModal({
        type: 'results',
        title: tx("Windows Clean-up Report"),
        results: results.map((r) => ({ kind: 'junk', path: r.label, ok: r.ok, detail: `${tx(r.detail)}${r.freed ? ` · ${formatBytes(r.freed)} freed` : ''}` })),
      });
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy('');
      load();
    }
  };

  // ---- tools: who owns, orphans, updates, maintenance ----------------------------

  const findOrphans = async () => {
    setBusy({ message: tx("Looking for leftovers of programs that are no longer installed…\nThis can take a minute."), canCancel: true, onCancel: () => api.invoke('orphans:scanCancel').catch(() => { /* Best effort: cancel signal; the operation reports its own outcome. */ }) });
    try {
      const items = await api.invoke('orphans:scan');
      setModal({
        type: 'leftovers',
        title: tx("Orphaned Leftovers"),
        heading: items.cancelled ? tx("Scan cancelled: {p0} folders, registry keys and services found so far match no installed program. Nothing is selected: check each one (Tools › Who Owns This helps) before removing it.", { p0: (items.length) }) : tx("{p0} folders, registry keys and services match no installed program. Nothing is selected: check each one (Tools › Who Owns This helps) before removing it.", { p0: (items.length) }),
        items,
        owners: [],
        onRemove: (sel) => removeWithBackup('Orphaned leftovers', sel),
      });
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy('');
    }
  };
  const runUpdates = async (list) => {
    setModal(null);
    const go = await confirmWithRestore(`Update ${list.length} program${list.length === 1 ? '' : 's'}?`, `${list.map((u) => `• ${u.name}: ${u.version} → ${u.available}`).join('\n')}\n\nwinget updates them one after another, silently.`, 'confirmUpdate');
    if (!go.ok) return;
    if (go.checked) await makeRestorePoint(`Purgeon: before updating ${list.length} programs`, 'install');
    const results = [];
    for (const [i, u] of list.entries()) {
      setBusy(tx("Updating {p0} of {p1}: {p2}…", { p0: (i + 1), p1: (list.length), p2: (u.name) }));
      const r = await api.invoke('winget:upgrade', u.id).catch((e) => ({ ok: false, detail: e.message }));
      results.push({ kind: 'file', path: `${u.name} ${u.available}`, ok: r.ok, detail: r.detail });
    }
    setBusy('');
    setModal({ type: 'results', title: tx("Update Report"), results });
    load();
  };
  const exportWinget = async () => {
    setBusy(tx("Exporting the program list with winget…"));
    try {
      const out = await api.invoke('winget:export');
      if (out) setNotice({ tone: 'ok', text: tx("{p0} programs exported to {p1}. On another PC, run: winget import -i \"{p2}\"", { p0: (out.packages), p1: (out.file), p2: (out.file.split('\\').pop()) }) });
    } catch (e) {
      setError(tx("winget could not export the list: {p0}", { p0: (e.message) }));
    } finally {
      setBusy('');
    }
  };
  const openMaintenance = async () => {
    setBusy(tx("Reading the maintenance schedule…"));
    try {
      // The category list is static; opening this dialog never starts a scan.
      const [s, status] = await Promise.all([api.invoke('settings:get'), api.invoke('maintenance:status')]);
      const defaults = { enabled: false, day: 'Sunday', time: '10:00', snapshot: true, junk: ['usertemp', 'dumps', 'wer', 'thumbs', 'shaders'] };
      setModal({ type: 'maintenance', settings: { ...defaults, ...(s.maintenance || {}) }, status, categories: JUNK_CATEGORIES.map((c) => ({ id: c.id, label: c.label, unavailable: categoryUnavailable(c.id) })) });
    } finally {
      setBusy('');
    }
  };

  const openGroupDialog = (list) => list.length && setModal({ type: 'group', programs: list });

  const saveGroup = async (list, group) => {
    setModal(null);
    try {
      await api.invoke('groups:set', { keys: list.map((p) => p.key), group, label: list.length === 1 ? list[0].name : undefined });
      setGroups(await api.invoke('groups:get'));
      const who = list.length === 1 ? list[0].name : `${list.length} programs`;
      setNotice({ tone: 'ok', text: group ? tx("{p0} put in the group \"{p1}\".", { p0: (who), p1: (group) }) : tx("{p0} taken out of {p1}.", { p0: (who), p1: (list.length === 1 ? 'its group' : 'their groups') }) });
    } catch (e) {
      setError(e.message);
    }
  };

  // ---- program backup and transfer -------------------------------------------

  const backupProgram = async (p) => {
    setBusy(tx("Finding {p0}'s files and settings…", { p0: (p.name) }));
    try {
      const items = await api.invoke('program:scan', p);
      const wanted = items.filter((i) => ['dir', 'file', 'key', 'value'].includes(i.kind));
      setModal({ type: 'backupProgram', program: p, items: wanted, settings: await api.invoke('transfer:classify', wanted) });
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy('');
    }
  };
  const saveProgramBackup = async (p, items, contents) => {
    const file = await api.invoke('transfer:pickSave', p);
    if (!file) return;
    setModal(null);
    setBusy(tx("Backing up {p0}…\nLarge programs can take a few minutes.", { p0: (p.name) }));
    try {
      const out = await api.invoke('transfer:export', { program: p, items, file, contents });
      const files = out.items.reduce((n, i) => n + (i.files || 0), 0);
      const skipped = out.items.reduce((n, i) => n + (i.skipped || 0), 0);
      const bytes = out.items.reduce((n, i) => n + (i.bytes || 0), 0);
      setNotice({ tone: skipped ? 'warn' : 'ok', text: tx("{p0} backed up to {p1}: {p2} files ({p3}) and {p4} registry entries.{p5}", { p0: (p.name), p1: (out.file), p2: (files.toLocaleString()), p3: (formatBytes(bytes)), p4: (out.items.filter((i) => i.kind === 'key' || i.kind === 'value').length), p5: (skipped ? ` ${skipped} files in use were skipped; close the program and back up again to include them.` : '') }) });
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy('');
    }
  };
  const restoreProgramBackup = async () => {
    const file = await api.invoke('transfer:pickOpen');
    if (!file) return;
    setBusy(tx("Reading the backup…"));
    try {
      setModal({ type: 'restoreProgram', backup: await api.invoke('transfer:read', file) });
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy('');
    }
  };
  const runProgramRestore = async (backup, numbers) => {
    setModal(null);
    setBusy(tx("Restoring {p0}…", { p0: (backup.program.name) }));
    try {
      const out = await api.invoke('transfer:restore', { file: backup.file, numbers });
      const entry = (await api.invoke('history:list')).find((e) => e.undo?.channel === 'transfer:undo' && e.undo.arg === out.id);
      setModal({
        type: 'results',
        title: tx("Restore Report"),
        results: out.results,
        note: tx("Undo removes what was restored and puts back any registry settings it changed. You can also undo it later from Tools › Change History."),
        ...(entry && { onUndo: () => runUndo(entry.id, entry.title) }),
      });
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy('');
      load();
    }
  };

  // ---- 1. uninstall queue --------------------------------------------------------------------

  const openQueue = async (resume = false) => {
    try {
      let q = await api.invoke('queue:get');
      if (resume) q = await api.invoke('queue:acknowledgeRestart', q?.restartToken ?? null);
      setModal({ type: 'queue', queue: q });
    } catch (error) {
      setError(error.message);
    }
  };
  const queueAdd = async (list) => {
    const q = await api.invoke('queue:add', list.filter((p) => !p.store));
    setNotice({ tone: 'ok', text: tx("{p0} added to the uninstall queue ({p1} waiting). Tools › Uninstall Queue starts it.", { p0: (list.length === 1 ? list[0].name : `${list.length} programs`), p1: (q.programs.filter((p) => p.status === 'pending').length) }) });
  };
  const showQueueLeftovers = (q) => setModal({
    type: 'leftovers',
    title: tx("Uninstall Queue – {p0} programs", { p0: q.programs.length }),
    heading: tx("{p0} of {p1} uninstalled. {p2} leftover items found.", { p0: q.programs.filter((p) => p.status === 'done').length, p1: q.programs.length, p2: q.leftovers.length }),
    items: q.leftovers,
    owners: q.programs.map((p) => p.key),
    onRemove: (sel) => removeWithBackup('Uninstall queue', sel, q.programs.map((p) => p.location), q.programs.map((p) => p.key), q.revision ?? 0),
  });
  const promptQueueRestart = async (q, name = 'The uninstall queue') => {
    await api.invoke('queue:armRestart', q.restartToken ?? null);
    setBusy('');
    setBusyStop(null);
    const now = await api.invoke('dialog:confirm', { confirmId: 'queueRestart', message: `${name} needs a restart to finish.`, detail: 'Restart now? Purgeon continues the queue after you sign back in. Choose No to restart later yourself.' });
    if (now) await api.invoke('queue:restartNow');
    else setNotice({ tone: 'warn', text: tx("The uninstall queue continues after your next restart.") });
  };
  // Each launch and its result are written before the next effect. A resumed
  // cleanup handles only the current item and cannot start another uninstaller.
  const runQueue = async () => {
    setModal(null);
    try {
      let q = await api.invoke('queue:get');
      if (!q) return;
      if (q.restartNeeded) return await promptQueueRestart(q);
      if (q.intent) {
        const { token, key } = q.intent;
        const name = q.programs.find((p) => p.key === key)?.name || key;
        if (!q.intent.outcome) {
          const reviewed = await api.invoke('dialog:confirm', {
            message: tx("Has the interrupted uninstaller finished?"),
            detail: tx("Check whether the uninstaller is still running and verify the program in Windows Settings. Continue only when no uninstaller is running. Purgeon will scan for leftovers without launching it again or counting it as uninstalled."),
          });
          if (!reviewed) return setModal({ type: 'queue', queue: q });
          q = await api.invoke('queue:reviewInterrupted', token);
        }
        const restart = q.intent.outcome.restartNeeded;
        setBusy(tx("Scanning for leftovers of {p0}", { p0: name }));
        q = await api.invoke('queue:scanStep', token);
        if (restart) return await promptQueueRestart(q, name);
        if (q.programs.some((p) => p.status === 'pending')) return setModal({ type: 'queue', queue: q });
        await api.invoke('queue:disarm');
        return showQueueLeftovers(q);
      }
      const pending = q.programs.filter((p) => p.status === 'pending');
      if (!pending.length) return showQueueLeftovers(q);
      const go = await confirmWithRestore(`Uninstall ${pending.length} programs from the queue?`, 'They run one after another, silently where possible. If one needs a restart, Purgeon asks, then continues after you sign back in. Leftovers are shown at the end.', 'confirmQueueUninstall');
      if (!go.ok) return setModal({ type: 'queue', queue: q });
      if (go.checked) await makeRestorePoint('Purgeon: before the uninstall queue', 'uninstall');
      stopBatch.current = false;
      const stop = () => { stopBatch.current = true; };
      setBusyStop(() => stop);
      for (const [i, p] of pending.entries()) {
        if (stopBatch.current) break;
        const progress = { current: i + 1, total: pending.length, canCancel: true, onCancel: stop };
        setBusy({ ...progress, message: tx("Uninstalling {p0}", { p0: p.name }) });
        const info = await api.invoke('program:prepare', p).catch(() => null);
        if (stopBatch.current) break;
        q = await api.invoke('queue:runStep', { key: p.key, revision: q.revision ?? 0, installerItems: info?.installerItems || [] });
        const { token, outcome } = q.intent;
        setBusy({ ...progress, message: tx("Scanning for leftovers of {p0}", { p0: p.name }) });
        q = await api.invoke('queue:scanStep', token);
        if (outcome.restartNeeded) return await promptQueueRestart(q, p.name);
      }
      q = await api.invoke('queue:get');
      if (!q || q.intent || q.programs.some((p) => p.status === 'pending')) return setModal({ type: 'queue', queue: q });
      await api.invoke('queue:disarm');
      showQueueLeftovers(q);
    } catch (error) {
      setError(error.message);
      const q = await api.invoke('queue:get').catch(() => null);
      if (q) setModal({ type: 'queue', queue: q });
    } finally {
      setBusy('');
      setBusyStop(null);
      load();
    }
  };

  // ---- 2. removed outside Purgeon ------------------------------------------------------------

  const scanRemoved = async (list) => {
    setModal(null);
    const items = [];
    stopBatch.current = false;
    let scanned = 0;
    for (const [i, p] of list.entries()) {
      if (stopBatch.current) break;
      setBusy({ message: tx("Scanning for leftovers of {p0}", { p0: (p.name) }), current: i + 1, total: list.length, canCancel: true, onCancel: () => { stopBatch.current = true; } });
      items.push(...(await api.invoke('program:scan', { ...p, installerItems: [] }).catch(() => [])).map((x) => ({ ...x, program: p.name })));
      scanned = i + 1;
    }
    setBusy('');
    if (stopBatch.current && !items.length) return setNotice({ tone: 'warn', text: tx("Leftover scan cancelled.") });
    setModal({ type: 'leftovers', title: tx("Leftovers of Removed Programs"), heading: stopBatch.current ? tx("Scan cancelled after {p0} of {p1} programs: {p2} leftover items found so far.", { p0: (scanned), p1: (list.length), p2: (items.length) }) : tx("{p0} leftover items of {p1} program{p2} removed elsewhere.", { p0: (items.length), p1: (list.length), p2: (list.length === 1 ? '' : 's') }), items, owners: list.map((p) => p.key), onRemove: (sel) => removeWithBackup('Leftovers of programs removed elsewhere', sel, null, list.map((p) => p.key)) });
  };

  // ---- 3. trial installs -----------------------------------------------------------------------

  const openTrials = async () => setModal({ type: 'trials', trials: await api.invoke('trials:list') });
  const newTrial = async () => {
    const installer = await api.invoke('monitor:pickInstaller');
    if (!installer) return;
    const name = installer.split('\\').pop().replace(/\.(exe|msi|msix|bat|cmd)$/i, '');
    setModal(null);
    setBusy(tx("Taking a snapshot before the trial of {p0}…", { p0: (name) }));
    try {
      await api.invoke('trials:start', { installer, name });
      await api.invoke('trials:launch', installer);
      setNotice({ tone: 'ok', text: tx("Trial of {p0} started. Install and try it; Tools › Trial Installs › Try Over offers the recorded changes for review.", { p0: (name) }) });
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy('');
    }
  };
  const tryOver = async (t) => {
    setModal(null);
    setBusy(tx("Comparing with the snapshot taken before {p0}…", { p0: (t.name) }));
    try {
      const r = await api.invoke('trials:tryOver', t.id);
      setModal({
        type: 'leftovers',
        title: tx("Try Over – {p0}", { p0: (t.name) }),
        heading: tx("{p0} changes since the trial started ({p1} added, {p2} changed, {p3} removed). Everything added is removed and changed settings are put back. Changes by other programs are listed too, so review before removing.", { p0: (r.items.length), p1: (r.added), p2: (r.changed), p3: (r.removed) }),
        items: r.items,
        owners: [],
        onRemove: async (sel) => {
          if (await removeWithBackup(`Try over: ${t.name}`, sel)) await api.invoke('trials:finish', t.id);
        },
      });
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy('');
    }
  };

  // ---- 4. rescue a broken uninstaller -------------------------------------------------------------------

  const rescue = async (p) => {
    setBusy(tx("Looking up {p0} in winget…", { p0: (p.name) }));
    let id = null;
    try {
      if (await api.invoke('winget:available')) id = await api.invoke('winget:find', p.name.replace(/\s+\(?(x64|x86|64-bit|32-bit)\)?$/i, '').replace(/\s+v?\d[\w.\-]*$/, ''));
    } finally {
      setBusy('');
    }
    if (!id) return setNotice({ tone: 'warn', text: tx("winget has no package for {p0}, so it can't be repaired that way. Use Force instead.", { p0: (p.name) }) });
    if (!(await api.invoke('dialog:confirm', { confirmId: 'repairUninstaller', message: `Repair ${p.name}'s uninstaller?`, detail: `winget reinstalls the package "${id}" over the existing copy, which puts a working uninstaller back. Then the normal uninstall runs. Reinstalling accepts the package's license terms.` }))) return;
    setBusy(tx("Reinstalling {p0}…", { p0: (id) }));
    const r = await api.invoke('winget:repair', id).catch((e) => ({ ok: false, detail: e.message }));
    setBusy('');
    if (!r.ok) return setError(tx("winget could not reinstall {p0}: {p1}. Use Force instead.", { p0: (id), p1: (r.detail) }));
    const fresh = (await api.invoke('programs:list', 'desktop')).find((x) => x.name === p.name || x.key === p.key);
    await load();
    if (fresh) actions.uninstall(fresh);
    else setNotice({ tone: 'warn', text: tx("{p0} was reinstalled under a different name; uninstall it from the list.", { p0: (id) }) });
  };

  // ---- 5-8. disk map, sheet, registry search ---------------------------------------------------------------

  const openDiskMap = async () => {
    setBusy({ message: tx("Measuring programs and their data folders…\nThis can take a minute."), canCancel: true, onCancel: () => api.invoke('explore:diskMapCancel').catch(() => { /* Best effort: cancel signal; the operation reports its own outcome. */ }) });
    try {
      setModal({ type: 'diskmap', data: await api.invoke('explore:diskMap', desktopCache.current) });
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy('');
    }
  };
  const searchRegistry = async (term) => {
    setModal(null);
    setBusy(tx("Searching the registry for \"{p0}\"…", { p0: (term) }));
    try {
      const r = await api.invoke('registry:search', term);
      setModal({
        type: 'leftovers',
        title: tx("Registry Search – {p0}", { p0: (term) }),
        heading: tx("{p0} keys and values{p1}{p2}. Nothing is selected; Windows' own keys are never listed.", { p0: (r.items.length), p1: (r.full ? ' (the first 400)' : ''), p2: (r.timedOut ? ' found before the search time ran out' : '') }),
        items: r.items,
        owners: [],
        onRemove: (sel) => removeWithBackup(`Registry search: ${term}`, sel),
      });
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy('');
    }
  };

  // ---- 10. new startup entries; 18. notifications ---------------------------------------------------

  const notify = async (title, body, isCurrent = () => true) => {
    try {
      if (!isCurrent()) return;
      const n = await import('@tauri-apps/plugin-notification');
      if (!isCurrent()) return;
      const granted = await n.isPermissionGranted();
      if (!isCurrent()) return;
      if (!granted && (await n.requestPermission()) !== 'granted') return;
      if (!isCurrent()) return;
      n.sendNotification({ title, body });
    } catch { /* Intentional: notifications are best effort; a failed notification must not break the flow that raised it. */ }
  };
  const checkStartup = async (quietIfNone = true, isCurrent = () => true) => {
    if (!isCurrent()) return;
    const found = await api.invoke('startup:newEntries').catch(() => []);
    if (!isCurrent()) return;
    if (!found.length) return !quietIfNone && setNotice({ tone: 'ok', text: tx("No new startup entries.") });
    notify('New startup entry', `${found.map((e) => e.name).join(', ')} added ${found.length === 1 ? 'itself' : 'themselves'} to what starts with Windows.`, isCurrent);
    setModal((m) => m || { type: 'startupAlert', entries: found });
  };

  // Resource alerts (Processes): the backend reports only newly fired
  // alerts, so this stays quiet until a threshold is crossed.
  const checkAlerts = async (isCurrent = () => true) => {
    if (!isCurrent()) return;
    const r = await api.invoke('processes:sample').catch(() => null);
    if (!isCurrent()) return;
    if (!r?.alerts?.length) return;
    notify('Your PC is busy', r.alerts[0], isCurrent);
    setError(r.alerts[0]);
  };

  // ---- 11. browsers --------------------------------------------------------------------------------

  const openBrowsers = async () => {
    setBusy(tx("Reading browser extensions…"));
    try {
      const [data, running] = await Promise.all([api.invoke('browsers:list'), api.invoke('browsers:running')]);
      setModal({ type: 'browsers', data, running });
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy('');
    }
  };

  // ---- 13-14. whole-PC migration, folder restore, sync ---------------------------------------------------

  const packagePrograms = async (list, contents, folder, label) => {
    const done = [];
    for (const [i, p] of list.entries()) {
      setBusy(tx("{p0} {p1} of {p2}: {p3}…", { p0: (label), p1: (i + 1), p2: (list.length), p3: (p.name) }));
      try {
        const items = (await api.invoke('program:scan', p)).filter((x) => ['dir', 'file', 'key', 'value'].includes(x.kind) && x.score >= 70);
        const name = `${String(p.name).replace(/[\\/:*?"<>|]+/g, ' ').trim()}.swpkg`;
        const out = await api.invoke('transfer:export', { program: p, items, file: `${folder}\\${name}`, contents });
        done.push({ kind: 'file', path: p.name, ok: true, detail: `${out.items.reduce((n, x) => n + (x.files || 0), 0)} files, ${out.items.filter((x) => x.kind === 'key' || x.kind === 'value').length} registry entries` });
      } catch (e) {
        done.push({ kind: 'file', path: p.name, ok: false, detail: e.message });
      }
    }
    return done;
  };
  const migratePc = async (list, mode) => {
    const folder = await api.invoke('transfer:pickFolder', 'Choose an empty folder for the migration');
    if (!folder) return;
    setModal(null);
    try {
      const results = await packagePrograms(list, mode, folder, 'Packaging');
      setBusy(tx("Saving the winget list of all programs…"));
      let w = null;
      if (await api.invoke('winget:available')) {
        try { w = await api.invoke('winget:exportTo', `${folder}\\all-programs.winget.json`); }
        catch (e) { results.push({ kind: 'file', path: 'all-programs.winget.json', ok: false, detail: e.message }); }
      }
      if (w) results.push({ kind: 'file', path: 'all-programs.winget.json', ok: true, detail: `${w.packages} programs for "winget import"` });
      setModal({ type: 'results', title: tx("Migration Package"), results, note: tx("Saved in {p0}. On the new PC: File › Restore Programs From Folder, then winget import -i all-programs.winget.json for the rest.", { p0: (folder) }) });
    } finally {
      setBusy('');
    }
  };
  const restoreFolder = async () => {
    const folder = await api.invoke('transfer:pickFolder', 'Choose the folder with program packages');
    if (!folder) return;
    const packages = await api.invoke('transfer:folder', folder);
    if (!packages.length) return setNotice({ tone: 'warn', text: tx("That folder has no program packages (.swpkg).") });
    setModal({ type: 'restoreFolder', folder, packages });
  };
  const restorePackages = async (packages, replace = false) => {
    setModal(null);
    const results = [];
    for (const [i, p] of packages.entries()) {
      setBusy(tx("Restoring {p0} of {p1}: {p2}…", { p0: (i + 1), p1: (packages.length), p2: (p.name) }));
      try {
        const b = await api.invoke('transfer:read', { file: p.file, replace });
        const out = await api.invoke('transfer:restore', { file: p.file, numbers: b.items.filter((x) => !x.blocked).map((x) => x.n), replace });
        const ok = out.results.filter((r) => r.ok).length;
        results.push({ kind: 'file', path: p.name, ok: ok > 0 || !out.results.length, detail: `${ok} of ${out.results.length} items restored` });
      } catch (e) {
        results.push({ kind: 'file', path: p.name, ok: false, detail: e.message });
      }
    }
    setBusy('');
    load();
    return results;
  };
  const openSync = async () => setModal({ type: 'sync', settings: await api.invoke('settings:get') });
  const syncPush = async (s) => {
    await api.invoke('settings:set', s);
    setModal(null);
    const list = desktopCache.current.filter((p) => s.syncKeys.includes(p.key));
    try {
      const results = await packagePrograms(list, 'settings', s.syncFolder, 'Sending settings');
      const lastPull = { ...((await api.invoke('settings:get')).lastPull || {}) };
      for (const p of await api.invoke('transfer:folder', s.syncFolder)) lastPull[p.name] = p.mtime; // our own copies don't need pulling back
      await api.invoke('settings:set', { lastPull });
      setModal({ type: 'results', title: tx("Settings Sent"), results, note: tx("Saved in {p0}.", { p0: (s.syncFolder) }) });
    } finally {
      setBusy('');
    }
  };
  const syncPull = async (s) => {
    await api.invoke('settings:set', s);
    const lastPull = { ...((await api.invoke('settings:get')).lastPull || {}) };
    const newer = (await api.invoke('transfer:folder', s.syncFolder)).filter((p) => p.mtime > (lastPull[p.name] || 0));
    if (!newer.length) return setNotice({ tone: 'ok', text: tx("Your settings are up to date.") });
    if (!(await api.invoke('dialog:confirm', { confirmId: 'getNewerSettings', message: `Get newer settings for ${newer.length} program${newer.length === 1 ? '' : 's'}?`, detail: `${newer.map((p) => `• ${p.name}`).join('\n')}\n\nTheir current settings go to the Recycle Bin first, and each change can be undone from Change History. Close these programs first.` }))) return;
    const results = await restorePackages(newer, true);
    for (const p of newer) lastPull[p.name] = p.mtime;
    await api.invoke('settings:set', { lastPull });
    setModal({ type: 'results', title: tx("Settings Received"), results });
  };

  // ---- 15. portable apps --------------------------------------------------------------------------------

  const openPortable = async () => {
    setBusy(tx("Looking for portable apps…"));
    try {
      const { apps, folders } = await api.invoke('portable:find');
      setModal({ type: 'portable', apps, folders, updates: null });
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy('');
    }
  };

  // ---- 16. Explorer right-click requests (from the command line) -----------------------------------------------

  const uninstallTarget = async (target) => {
    const p = await api.invoke('shell:resolve', target);
    const lower = p.toLowerCase();
    const list = desktopCache.current.length ? desktopCache.current : await api.invoke('programs:list', 'desktop');
    const owner = list
      .map((x) => ({ x, loc: String(x.location || '').replace(/^"|"$/g, '').replace(/\\+$/, '').toLowerCase() }))
      .filter(({ loc }) => loc.length > 3 && (lower === loc || lower.startsWith(loc + '\\')))
      .sort((a, b) => b.loc.length - a.loc.length)[0]?.x;
    if (!owner) return setModal({ type: 'whoOwns', target: p });
    setView('desktop');
    setSelected(owner.key);
    setMarked(new Set([owner.key]));
    actions.uninstall(owner);
  };

  const actions = {
    backupProgram: (p) => view === 'desktop' && backupProgram(p),
    rescue: (p) => view === 'desktop' && rescue(p),
    analyzeProgram: async (p) => {
      if (view !== 'desktop') return;
      const cancelFlag = { v: false };
      setBusy({ message: tx("Analyzing {p0}: measuring its folders and finding what it hooks into Windows…", { p0: (p.name) }), canCancel: true, onCancel: () => { cancelFlag.v = true; api.invoke('explore:diskMapCancel').catch(() => { /* Best effort: cancel signal; the operation reports its own outcome. */ }); } });
      try {
        const data = await api.invoke('program:analyze', p);
        if (cancelFlag.v) return setNotice({ tone: 'warn', text: tx("Analysis of {p0} cancelled.", { p0: (p.name) }) });
        setModal({ type: 'analysis', program: p, data });
      } catch (e) {
        setError(e.message);
      } finally {
        setBusy('');
      }
    },
    compareNow: (p) => view === 'snapshots' && runCompare(p, null),
    deleteSnapshot: async (p) => {
      if (view !== 'snapshots') return;
      if (!(await api.invoke('dialog:confirm', { confirmId: 'deleteSnapshot', message: `Delete the snapshot "${p.name}"?`, detail: 'The snapshot files go to the Recycle Bin. Your files and settings are not affected.' }))) return;
      await api.invoke('snapshots:remove', p.id);
      load();
    },
    undoChange: async (p) => {
      if (view !== 'history') return;
      if (p.undone) return setNotice({ tone: 'warn', text: tx("This change was already undone.") });
      if (!p.undo) {
        return setNotice({
          tone: 'warn',
          text: p.type === 'Uninstall' ? tx("An uninstall cannot be undone here. Reinstall the program, or use the restore point made before it.") : tx("This change cannot be undone here."),
        });
      }
      if (!(await api.invoke('dialog:confirm', { confirmId: 'undoChange', message: `Undo this change?`, detail: p.title }))) return;
      await runUndo(p.id, p.title);
    },
    uninstall: async (p) => {
      if (view === 'history') return actions.undoChange(p);
      if (view === 'archive') return actions.deleteRecord(p);
      if (p.store && p.locked) {
        return setNotice({ tone: 'warn', text: tx("{p0} cannot be removed: {p1}. Purgeon lists it so you can see everything installed, but leaves it in place.", { p0: (p.name), p1: (p.lockReason || 'system component') }) });
      }
      if (p.portable) {
        if (!(await confirmWithRestore(`Remove the portable app ${p.name}?`, 'It has no uninstaller: Purgeon removes its folder, its entry and the files and settings it left, after you review them. Review recovery options first.', 'confirmRemovePortable')).ok) return;
        return scanFor(p, `Remove Portable App – ${p.name}`, (items) => `Purgeon found ${items.length} items belonging to ${p.name}.`);
      }
      if (view === 'snapshots') return actions.deleteSnapshot(p);
      if (view === 'monitored') return uninstallMonitored(p);
      if (view === 'backups') return actions.deleteBackup(p);
      // Signature verification when required by settings.
      if (!p.store && (await api.invoke('settings:get')).requireSignature) {
        const exe = iconPathFor(p);
        if (exe) {
          const sig = await api.invoke('security:verifySignature', { path: exe });
          if (sig.status !== 'Valid') {
            const go = await api.invoke('dialog:confirm', {
              confirmId: 'uninstallUnsigned',
              message: `Uninstall ${p.name} without a valid signature?`,
              detail: `The program's main executable (${exe}) is not digitally signed (status: ${sig.status}). Uninstalling an unsigned program carries a higher risk of removing the wrong thing. Proceed anyway?`,
            });
            if (!go) return;
          }
        }
      }
      const prep = p.store ? null : await prepare([p]);
      if (!p.store && prep === null) return setNotice({ tone: 'warn', text: tx("Uninstall cancelled — the pre-uninstall check was stopped.") });
      const info = prep?.[0];
      const go = await confirmWithRestore(
        `Uninstall ${p.name}?`,
        (p.store ? 'The app package will be removed.' : "The program's own uninstaller will run first, then Purgeon scans for leftovers.") + (info ? prepNote(info) : ''),
        'confirmUninstall'
      );
      if (!go.ok) return;
      if (go.checked) await makeRestorePoint(`Purgeon: before uninstalling ${p.name}`, 'uninstall');
      setBusy(info && silentOn && info.installer.silent ? tx("Uninstalling {p0} silently…", { p0: (p.name) }) : tx("Running the uninstaller for {p0}…\nFinish the uninstaller's window if one appears.", { p0: (p.name) }));
      let result;
      try {
        result = await api.invoke('program:runUninstaller', p);
      } catch (e) {
        result = { ok: false, error: e.message };
      }
      setBusy('');
      if (p.store) {
        if (result.ok) {
          setModal({ type: 'results', title: tx("Uninstall"), results: [{ kind: 'file', path: p.name, ok: true, detail: 'App removed' }] });
          if (p.provisioned) {
            const prov = await api.invoke('dialog:confirm', {
              message: `Also remove the provisioned copy of ${p.name}?`,
              detail: 'A provisioned copy is built into Windows, so new user accounts would get this app. Removing it needs administrator rights and cannot be undone from Purgeon.',
              checkboxLabel: 'Remove the provisioned copy too',
              checkboxChecked: false,
            });
            if (prov?.ok && prov.checked) {
              try {
                await api.invoke('programs:removeProvisioned', p.pkgName);
                setNotice({ tone: 'ok', text: tx("Provisioned copy of {p0} removed.", { p0: (p.name) }) });
              } catch (e) {
                setNotice({ tone: 'warn', text: tx("The provisioned copy could not be removed: {p0}", { p0: (e.message) }) });
              }
            }
          }
        }
        return load();
      }
      load();
      await scanFor({ ...p, installerItems: info?.installerItems || [] }, `Uninstall – ${p.name}`, (items) =>
        result.error
          ? `${result.error} Purgeon found ${items.length} items.`
          : result.ok
            ? `Uninstall finished. Purgeon found ${items.length} leftover items.`
            : `The uninstaller exited with code ${result.code}. It may have been cancelled. Purgeon found ${items.length} items.`
      );
    },
    force: async (p) => {
      if (view !== 'desktop') return actions.uninstall(p);
      const prepF = await prepare([p]);
      if (!prepF) return setNotice({ tone: 'warn', text: tx("Force removal cancelled — the pre-removal check was stopped.") });
      const [info] = prepF;
      // Signature verification when required by settings.
      if ((await api.invoke('settings:get')).requireSignature) {
        const exe = iconPathFor(p);
        if (exe) {
          const sig = await api.invoke('security:verifySignature', { path: exe });
          if (sig.status !== 'Valid') {
            const go = await api.invoke('dialog:confirm', {
              confirmId: 'forceUnsigned',
              message: `Force removal of ${p.name} without a valid signature?`,
              detail: `The program's main executable (${exe}) is not digitally signed (status: ${sig.status}). Force removal skips the uninstaller entirely. Proceed anyway?`,
            });
            if (!go) return;
          }
        }
      }
      const go = await confirmWithRestore(
        `Force removal of ${p.name}?`,
        "This skips the program's uninstaller and deletes its files and registry entries directly. Use it for programs whose uninstaller is broken or missing. Review recovery options first." + prepNote(info, false),
        'confirmForce'
      );
      if (!go.ok) return;
      if (go.checked) await makeRestorePoint(`Purgeon: before force removal of ${p.name}`, 'uninstall');
      scanFor(p, `Force – ${p.name}`, (items) => `Purgeon found ${items.length} items belonging to ${p.name}.`);
    },
    analyze: (p) => {
      if (view === 'desktop') scanFor(p, `Analysis – ${p.name}`, (items) => `${items.length} files, folders and registry entries are associated with ${p.name}.`);
      else if (view === 'monitored') setModal({ type: 'properties', program: p });
    },
    removeEntry: async (p) => {
      if (view !== 'desktop') return;
      if (await api.invoke('dialog:confirm', { message: `Remove ${p.name} from the list?`, detail: 'Only the uninstall entry is deleted (with a backup). Program files are not touched.' })) {
        removeWithBackup(`${p.name} (entry)`, [{ kind: 'key', path: p.key, confidence: 'high', reason: 'Uninstall entry' }], null, [p.key]);
      }
    },
    registry: (p) => view === 'desktop' && api.invoke('program:openRegistry', p.key),
    folder: async (p) => {
      const r = await api.invoke('program:openFolder', p.location);
      if (r) setError(tx("{p0}: install folder is unknown or missing.", { p0: (p.name) }));
    },
    search: (p) => api.invoke('program:search', p.name),
    compareRecording: (p) => {
      if (view === 'monitored' && canCompareRecording) setModal({ type: 'installerVersionDiff', recordId: p.id });
    },
    properties: async (p) => {
      if (view === 'backups') return setModal({ type: 'results', title: tx("Backup – {p0}", { p0: (p.name) }), results: p.entries.map((e) => ({ ...e, ok: true, detail: e.kind === 'key' ? 'Exported .reg' : e.recycled ? 'In Recycle Bin' : '' })) });
      const sizes = view === 'desktop' ? (await api.invoke('programs:sizeHistory').catch(() => ({})))[p.key] : null;
      setModal({ type: 'properties', program: { ...p, insight: insight[p.key], sizes } });
    },
    programDetail: async (p) => {
      const sizes = view === 'desktop' ? (await api.invoke('programs:sizeHistory').catch(() => ({})))[p.key] : null;
      setModal({ type: 'programDetail', program: p, insight: insight[p.key], sizes });
    },
    reinstall: async (p) => {
      if (view !== 'archive') return;
      if (p.store) {
        // A removed Store app comes back by re-registering a copy that is still
        // on the PC; when none remains, its Microsoft Store page is the way back.
        setBusy(tx("Checking for a copy of {p0} still on this PC…", { p0: (p.name) }));
        try {
          const r = await api.invoke('programs:restoreStore', { pkgName: p.pkgName || '', family: p.family || '' });
          if (r.restored) {
            setNotice({ tone: 'ok', text: tx("{p0} was restored from the copy still on this PC.", { p0: (p.name) }) });
          } else if (p.family) {
            const opened = await api.invoke('open:url', r.storeUrl).then(() => true).catch(() => false);
            setNotice({ tone: 'warn', text: opened ? tx("No copy of {p0} remains on this PC, so its Microsoft Store page was opened instead.", { p0: (p.name) }) : tx("No copy of {p0} remains on this PC, and its Microsoft Store page could not be opened.", { p0: (p.name) }) });
          } else {
            setNotice({ tone: 'warn', text: tx("No copy of {p0} remains on this PC, and no Store link was recorded for it.", { p0: (p.name) }) });
          }
        } catch (e) {
          setNotice({ tone: 'warn', text: tx("Could not restore {p0}: {p1}", { p0: (p.name), p1: (e.message) }) });
        } finally {
          setBusy('');
        }
        return;
      }
      setBusy(tx("Looking up {p0} in winget…", { p0: (p.name) }));
      let id = p.wingetId;
      try {
        if (!id && (await api.invoke('winget:available'))) id = await api.invoke('winget:find', p.name.replace(/\s+\d[\w.\-]*$/, ''));
      } finally {
        setBusy('');
      }
      if (!id) return setNotice({ tone: 'warn', text: tx("winget has no package named \"{p0}\".{p1}", { p0: (p.name), p1: (p.url ? ' Use Publisher Website instead.' : '') }) });
      await api.invoke('archive:setPackage', { id: p.id, wingetId: id });
      if (!(await api.invoke('dialog:confirm', { confirmId: 'reinstallArchive', message: `Reinstall ${p.name}?`, detail: `winget installs the package "${id}". Its installer may show its own window. Installing accepts the package's license terms.` }))) return;
      setBusy(tx("Installing {p0}…", { p0: (id) }));
      try {
        const r = await api.invoke('winget:install', id);
        setNotice({ tone: r.ok ? 'ok' : 'warn', text: r.ok ? tx("{p0} was reinstalled.", { p0: (p.name) }) : tx("winget could not install {p0}: {p1}", { p0: (id), p1: (r.detail) }) });
      } finally {
        setBusy('');
      }
    },
    openSite: (p) => (p.url ? api.invoke('open:url', p.url).catch((e) => setError(e.message)) : setNotice({ tone: 'warn', text: tx("No website was recorded for this program.") })),
    restoreRemoval: async (p) => {
      if (!p.backups?.length) return setNotice({ tone: 'warn', text: tx("No removal backup is linked to this entry.") });
      if (!(await api.invoke('dialog:confirm', { confirmId: 'putBackLeftovers', message: `Put back what was removed for ${p.name}?`, detail: 'Its leftover files and settings are restored from the removal backup. This does not reinstall the program itself.' }))) return;
      setBusy(tx("Restoring…"));
      try {
        const results = (await Promise.all(p.backups.map((b) => api.invoke('backups:restore', b).catch((e) => [{ kind: 'file', path: b, ok: false, detail: e.message }])))).flat();
        setModal({ type: 'results', title: tx("Restore Report"), results });
      } finally {
        setBusy('');
      }
    },
    deleteRecord: async (p) => {
      if (!(await api.invoke('dialog:confirm', { confirmId: 'deleteFromArchive', message: `Delete ${p.name} from the archive?`, detail: 'Only this record is deleted. Backups stay in Tools › Backups.' }))) return;
      await api.invoke('archive:remove', p.id);
      load();
    },
    restore: async (p) => {
      if (!(await api.invoke('dialog:confirm', { confirmId: 'restoreBackup', message: `Restore the backup of ${p.name}?`, detail: 'Registry keys and values are re-imported. Files must be restored from the Recycle Bin.' }))) return;
      setBusy(tx("Restoring…"));
      const results = await api.invoke('backups:restore', p.id).finally(() => setBusy(''));
      setModal({ type: 'results', title: tx("Restore Report"), results });
    },
    deleteBackup: async (p) => {
      if (await api.invoke('dialog:confirm', { confirmId: 'deleteBackup', message: `Delete the backup of ${p.name}?`, detail: 'The backup folder goes to the Recycle Bin, so you can bring it back from there.' })) {
        await api.invoke('backups:remove', p.id);
        load();
      }
    },
  };

  // Applies settings that live outside the page: tray, always on top, detection, hidden programs.
  function applyWindow(s) {
    // Before this choice existed, View › Keep Running in the Tray stored tray: true.
    const close = ['ask', 'tray', 'exit'].includes(s.closeAction) ? s.closeAction : s.tray ? 'tray' : 'ask';
    setCloseAction(close);
    const w = { alwaysOnTop: !!s.alwaysOnTop, minimizeToTray: !!s.minimizeToTray, startInTray: !!s.startInTray };
    setWin(w);
    setDetectOn(s.detectInstallers === true);
    setWatchStartupOn(s.watchStartupEntries === true);
    watchStartupRef.current = s.watchStartupEntries === true;
    setStartupMonitoring(s.watchStartupEntries === true);
    setResourceAlerts(s.resourceAlerts === true);
    setRecordSizeHistory(s.recordSizeHistory === true);
    setHidden(s.hiddenPrograms || {});
    api.invoke('app:setTray', { close, minimize: w.minimizeToTray, visible: w.startInTray }).catch(() => { /* Best effort: native window sync. */ });
    api.invoke('app:setOnTop', w.alwaysOnTop).catch(() => { /* Best effort: native window sync. */ });
  }
  const CLOSE_TEXT = {
    ask: 'The close button now asks whether to exit or keep Purgeon running in the tray.',
    tray: 'The close button now keeps Purgeon running in the notification area (tray), where it keeps watching for installers and new startup entries. Left-click the tray icon to open it; exit from its right-click menu.',
    exit: 'The close button now exits Purgeon.',
  };
  const setCloseChoice = (choice) => setOption({ closeAction: choice, tray: choice === 'tray' }, CLOSE_TEXT[choice]);
  // The close button was pressed and the question is due (see the close-requested event).
  const answerClose = async (choice, remember) => {
    setCloseAsk(false);
    if (remember && choice) {
      // The remembered choice must land even if another operation is briefly
      // holding the mutation slot: retry once, and never let a failed write
      // block the close answer itself.
      const patch = { closeAction: choice, tray: choice === 'tray' };
      try {
        applyWindow(await api.invoke('settings:set', patch));
      } catch {
        await new Promise((r) => setTimeout(r, 400));
        await api.invoke('settings:set', patch).then(applyWindow).catch(() => {});
      }
    }
    await api.invoke('app:closeAnswered').catch(() => { /* Best effort: the close answer must not block on this. */ });
    if (choice === 'tray') api.invoke('app:hideToTray');
    else if (choice === 'exit') api.invoke('app:quit');
  };

  const setOption = async (patch, text) => {
    applyWindow(await api.invoke('settings:set', patch));
    setNotice({ tone: 'ok', text });
  };
  const setHiddenFor = async (list, hide) => {
    if (!list.length) return;
    const next = { ...hidden };
    for (const r of list) hide ? (next[r.key] = r.name) : delete next[r.key];
    applyWindow(await api.invoke('settings:set', { hiddenPrograms: next }));
    const who = list.length === 1 ? list[0].name : `${list.length} programs`;
    setNotice({
      tone: 'ok',
      text: hide
        ? tx("{p0} {p1} hidden from the list. {p2} still installed, and Windows still lists {p3}. View › Show Hidden Programs shows hidden programs so you can unhide them.", { p0: (who), p1: (list.length === 1 ? 'is' : 'are'), p2: (list.length === 1 ? 'It is' : 'They are'), p3: (list.length === 1 ? 'it' : 'them') })
        : tx("{p0} {p1} shown in the list again.", { p0: (who), p1: (list.length === 1 ? 'is' : 'are') }),
    });
  };

  const global = {
    toggleOnTop: () => setOption({ alwaysOnTop: !win.alwaysOnTop }, !win.alwaysOnTop ? 'The window now stays in front of other windows (View › Always on Top).' : 'The window no longer stays in front of other windows.'),
    toggleMinTray: () =>
      setOption(
        { minimizeToTray: !win.minimizeToTray },
        !win.minimizeToTray ? 'Minimizing now hides the window in the notification area (tray). Left-click the tray icon to bring it back; right-click it for its menu.' : 'Minimizing keeps the window on the taskbar again.'
      ),
    toggleStartTray: () =>
      setOption(
        { startInTray: !win.startInTray },
        !win.startInTray ? 'Purgeon will start hidden in the notification area (tray). Left-click the tray icon to open the window.' : 'Purgeon will open its window when it starts.'
      ),
    toggleDetect: () =>
      setOption(
        { detectInstallers: !detectOn },
        !detectOn ? 'Setup monitor is on: Purgeon watches for installers starting, and asks whether to record them.' : 'Setup monitor is off. Tools › Monitor an Installation still records installations.'
      ),
    toggleWatchStartup: () =>
      setOption(
        { watchStartupEntries: !watchStartupOn },
        !watchStartupOn ? 'Startup monitor is on: Purgeon tells you when a program adds itself to startup.' : 'Startup monitor is off: new startup entries are no longer watched for. Startup & Services still lists everything that starts with Windows.'
      ),
    toggleStartupMonitoring: () => { setWatchStartupOn(!startupMonitoring); watchStartupRef.current = !startupMonitoring; setStartupMonitoring(!startupMonitoring); setOption({ watchStartupEntries: !startupMonitoring }, !startupMonitoring ? 'New startup entry monitoring is on.' : 'New startup entry monitoring is off.'); },
    toggleResourceAlerts: () => setOption({ resourceAlerts: !resourceAlerts }, !resourceAlerts ? 'Resource alerts are on.' : 'Resource alerts are off. Open Processes to inspect current usage.'),
    toggleSizeHistory: () => setOption({ recordSizeHistory: !recordSizeHistory }, !recordSizeHistory ? 'Program size history recording is on.' : 'Program size history recording is off. Current sizes remain available.'),
    toggleAutostart: async () => {
      try {
        const on = await api.invoke('autostart:set', !autostartOn);
        setAutostartOn(on);
        setNotice({
          tone: 'ok',
          text: on
            ? tx("Purgeon now starts when you sign in to Windows (a task in Task Scheduler › Purgeon).{p0}", { p0: (win.startInTray ? ' It starts hidden in the tray.' : ' Turn on View › Start Minimized to Tray to start it hidden in the tray.') })
            : tx("Purgeon no longer starts with Windows; its sign-in task was deleted."),
        });
      } catch (e) {
        setError(admin === false ? tx("Start with Windows needs administrator rights, to create its sign-in task. Use File › Restart as Administrator.") : e.message);
      }
    },
    toggleHidden: () => setShowHidden((v) => !v),
    takeSnapshot: () => setModal({ type: 'takeSnapshot' }),
    restoreProgram: () => restoreProgramBackup(),
    queue: () => openQueue(),
    queueAdd: () => (view === 'desktop' || view === 'store') && (markedRows.length || current) && queueAdd(markedRows.length ? markedRows : [current]),
    trials: () => openTrials(),
    diskMap: () => openDiskMap(),
    regSearch: () => setModal({ type: 'regSearch' }),
    browsers: () => openBrowsers(),
    portable: () => openPortable(),
    migratePc: () => setModal({ type: 'migratePc' }),
    restoreFolder: () => restoreFolder(),
    sync: () => openSync(),
    report: () => setModal({ type: 'report' }),
    ctxmenu: async () => {
      setBusy(tx("Reading Explorer’s right-click entries…"));
      try {
        setModal({ type: 'ctxmenu', entries: await api.invoke('ctxmenu:list') });
      } catch (e) {
        setError(e.message);
      } finally {
        setBusy('');
      }
    },
    palette: () => setPalette(true),

    toggleShell: async () => {
      try {
        setShellOn(await api.invoke(shellOn ? 'shell:disable' : 'shell:enable'));
        setNotice({ tone: 'ok', text: shellOn ? tx("Purgeon was removed from Explorer’s right-click menu.") : tx("Explorer’s right-click menu now has \"Who owns this?\" on files and folders, and \"Uninstall with Purgeon\" on shortcuts and programs (under Show more options on Windows 11).") });
      } catch (e) {
        setError(e.message);
      }
    },
    whoOwns: () => setModal({ type: 'whoOwns' }),
    orphans: () => findOrphans(),
    updates: () => setModal({ type: 'updates' }),
    exportWinget: () => exportWinget(),
    maintenance: () => openMaintenance(),
    compareSelected: () => {
      if (view !== 'snapshots' || markedRows.length !== 2) return setNotice({ tone: 'warn', text: tx("Select exactly two snapshots (Ctrl+click) to compare them.") });
      runCompare(markedRows[0], markedRows[1]);
    },
    export: () => {
      const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
      const html = `<!doctype html><meta charset="utf-8"><title>${VIEWS[view].label}</title>
<style>body{font:13px Segoe UI,sans-serif;margin:24px}table{border-collapse:collapse;width:100%}th,td{text-align:left;padding:4px 8px;border-bottom:1px solid #ddd}th{background:#f3f3f3}</style>
<h2>${VIEWS[view].label} (${visible.length})</h2><p>Exported ${new Date().toLocaleString()}</p>
<table><tr><th>Name</th><th>Version</th><th>Publisher</th><th>Size</th><th>Date</th><th>Location</th></tr>
${visible.map((r) => `<tr><td>${esc(r.name)}</td><td>${esc(r.version)}</td><td>${esc(r.publisher)}</td><td>${esc(r.sizeText)}</td><td>${esc(r.date)}</td><td>${esc(r.location)}</td></tr>`).join('\n')}
</table>`;
      api.invoke('export:html', { title: 'Export to HTML', html });
    },
    elevate: () => api.invoke('app:elevate'),
    quit: () => api.invoke('app:quit'),
    find: () => searchRef.current?.focus(),
    refresh: () => load(),
    monitor: () => setModal({ type: 'monitor' }),
    about: () => setModal({ type: 'about' }),
    sysinfo: async () => {
      setModal({ type: 'sysinfo', data: null });
      const data = await api.invoke('app:sysinfo').catch(() => null);
      setModal((m) => (m?.type === 'sysinfo' ? { type: 'sysinfo', data: data || { sections: [] } } : m));
    },
    updates: () => setModal({ type: 'updates' }),
    zoomIn: () => changeZoom(1),
    zoomOut: () => changeZoom(-1),
    zoomReset: () => changeZoom(0),
    toggleGrid: async () => {
      const s = await api.invoke('settings:set', { gridLines: !gridOn });
      setGridOn(s.gridLines !== false);
      setTheme(s.theme || 'dark');
      applyWindow(s);
    },
    toggleSafe: async () => {
      const s = await api.invoke('settings:set', { safeMode: !safeOn });
      setSafeOn(s.safeMode);
      setNotice({ tone: 'ok', text: s.safeMode ? tx("Safe Mode is on: cleanup requires strong ownership evidence and excludes services, scheduled tasks, and firewall rules. Internal rule scores are not probabilities.") : tx("Safe mode is off: every finding can be selected.") });
    },
    settings: async () => setModal({ type: 'settings', settings: await api.invoke('settings:get') }),
    duplicateFiles: () => setModal({ type: 'duplicates' }),
    duplicatePrograms: () => setModal({ type: 'duplicatePrograms' }),
    selfHealth: () => setModal({ type: 'selfHealth' }),
    backupSettings: async () => setModal({ type: 'backupSettings', settings: await api.invoke('settings:get') }),
    recoveryPackages: () => setModal({ type: 'recovery' }),
    powerOptions: () => setModal({ type: 'power' }),
    systemRestore: () => setModal({ type: 'restore' }),
    bootOptions: () => setModal({ type: 'boot' }),
    eventLogs: () => setModal({ type: 'logs' }),
    healthCheck: () => setModal({ type: 'health' }),
    scheduledTasks: () => setModal({ type: 'tasks' }),
    driverRetirementAdvisor: () => setModal({ type: 'driverRetirementAdvisor' }),
    sharedComponents: () => setModal({ type: 'shared' }),
    secureErase: () => setModal({ type: 'erase' }),
    gamesLibrary: () => setModal({ type: 'games' }),
    relationshipGraph: () => setModal({ type: 'graph' }),
    confirmationPrompts: async () => setModal({ type: 'confirmationPrompts', settings: await api.invoke('settings:get') }),
    openLog: () => api.invoke('log:open'),
    trustedPublishers: async () => {
      const list = await api.invoke('trusted:list');
      setModal({ type: 'trustedPublishers', publishers: list });
    },
    updateCheck: async () => {
      const s = await api.invoke('update:settings');
      setModal({ type: 'updateCheck', enabled: s.enabled, lastCheck: s.lastCheck });
    },
    toggleSilent: async () => {
      const s = await api.invoke('settings:set', { silentUninstall: !silentOn });
      setSilentOn(s.silentUninstall);
      setNotice({ tone: 'ok', text: s.silentUninstall ? tx("Silent uninstall is on: Windows Installer, Inno Setup, NSIS and WiX uninstallers run without their windows. Others run normally.") : tx("Silent uninstall is off: every uninstaller shows its own window.") });
    },
    toggleRestore: async () => {
      const s = await api.invoke('settings:set', { createRestorePoints: !restoreOn });
      setRestoreOn(s.createRestorePoints);
      setSilentOn(!!s.silentUninstall);
      setSafeOn(!!s.safeMode);
      setGridOn(s.gridLines !== false);
      setTheme(s.theme || 'dark');
      applyWindow(s);
      api.invoke('backups:prune').catch(() => { /* Best effort: housekeeping. */ });
      setNotice({ tone: 'ok', text: s.createRestorePoints ? tx("Restore points are on: confirmations offer to create one first.") : tx("Restore points are off: the checkbox starts unticked.") });
    },

    toggleSync: async () => {
      const next = !syncOn;
      const status = await api.invoke('sync:apply', { folder: syncFolder || undefined, on: next });
      setSyncOn(next);
      setNotice({ tone: 'ok', text: next ? tx("Settings sync is on.") : tx("Settings sync is off.") });
      if (status.conflict || status.firstConnection || status.error) setModal({ type: 'settingsSync' });
    },
    pickSyncFolder: async () => {
      const { open: openDialog } = await import('@tauri-apps/plugin-dialog');
      const folder = await openDialog({ title: 'Choose the sync folder', directory: true, multiple: false });
      if (typeof folder === 'string') {
        setSyncFolder(folder);
        const status = await api.invoke('sync:apply', { folder, on: syncOn });
        setNotice({ tone: 'ok', text: tx("Sync folder chosen.") });
        if (status.conflict || status.firstConnection || status.error) setModal({ type: 'settingsSync' });
      }
    },
    toggleSchedule: async () => {
      const next = !scheduleOn;
      await api.invoke('schedule:apply', { enabled: next, scanLeftovers: true, checkStartup: true });
      setScheduleOn(next);
      setNotice({ tone: 'ok', text: next ? tx("Background monitoring is on: Purgeon scans for leftovers while the PC is idle.") : tx("Background monitoring is off.") });
    },
    schedule: async () => { await dispatch('toggleSchedule'); },
    syncFolder: async () => { await dispatch('pickSyncFolder'); },
    settingsSync: () => setModal({ type: 'settingsSync' }),

  };

  const dispatch = (action) => {
    setMenu(null);
    if (action.startsWith('view:')) return setView(action.slice(5));
    if (action.startsWith('close:')) return setCloseChoice(action.slice(6));
    if (action === 'welcome') return setWelcomeOpen(true);
    if (action === 'shortcuts') return setModal({ type: 'shortcuts' });
    if (action === 'guide') return setModal({ type: 'guide' });
    if (action.startsWith('theme:')) {
      const th = action.slice(6);
      setTheme(th);
      return api.invoke('settings:set', { theme: th });
    }
    if (action.startsWith('filter:')) return setQuickFilter(action.slice(7));
    if (action === 'navBack') return goBack();
    if (action === 'navForward') return goForward();
    if (action.startsWith('recent:')) {
      const p = recentPrograms.find((r) => r.key === action.slice(7));
      if (p) {
        setView('desktop');
        setSelected(p.key);
      }
      return;
    }
    if (global[action]) return global[action]();
    if (busy || modal) return;
    if (action === 'clearSelection') return setMarked(new Set(current ? [current.key] : []));
    if (action === 'uninstall' && isBatch) return batchUninstall(markedRows);
    if (action === 'setGroup') return batchable && openGroupDialog(markedRows.length ? markedRows : [current].filter(Boolean));
    if (action === 'hide' || action === 'unhide') return batchable && setHiddenFor(markedRows.length ? markedRows : [current].filter(Boolean), action === 'hide');
    if (current && actions[action]) actions[action](current);
  };
  const dispatchRef = useRef(dispatch);
  dispatchRef.current = dispatch;

  // Undo stack: records the last removable action so it can be undone within 30 seconds.
  const addUndo = useCallback(async (label, undoFn) => {
    setUndoStack((prev) => [...prev.slice(-4), { label, undoFn, time: Date.now() }]);
    if (undoTimerRef.current) clearTimeout(undoTimerRef.current);
    const t = setTimeout(() => setUndoStack([]), 30000);
    undoTimerRef.current = t;
  }, []);

  const clearUndo = useCallback(() => {
    if (undoTimerRef.current) clearTimeout(undoTimerRef.current);
    setUndoStack([]);
    undoTimerRef.current = null;
  }, []);

  useEffect(() => installTips(), []);

  // Installers starting: checked every 3 seconds while Purgeon runs, backing off to
  // every 10 seconds while the window is hidden (in the tray too). Not while Purgeon
  // itself is busy (program updates run installers) or already monitoring, or during
  // the first half hour of a trial install (that installation is the trial's).
  const busyRef = useRef('');
  busyRef.current = busy;
  useEffect(() => {
    if (!settingsReady || !detectOn) return undefined;
    let stopped = false;
    let timer = null;
    api.invoke('installers:check').catch(() => { /* Best effort: the watch timer re-checks. */ });
    const tick = async () => {
      const found = await api.invoke('installers:check').catch(() => []);
      if (!stopped && found.length && !busyRef.current) {
        if (!(await api.invoke('monitor:status').catch(() => null))) {
          if (stopped) return;
          const trials = await api.invoke('trials:list').catch(() => []);
          if (stopped) return;
          if (!trials.some((t) => Date.now() - new Date(t.started).getTime() < 30 * 60 * 1000)) {
            const inst = found[0];
            notify('Installer started', `${inst.name} is being installed. Purgeon can record what it installs.`, () => !stopped);
            api.invoke('app:show').catch(() => { /* Best effort: the installer modal is set regardless. */ });
            setModal((m) => m || { type: 'installerFound', installer: inst });
          }
        }
      }
      if (!stopped) timer = setTimeout(tick, nextWatchDelayMs(document.hidden));
    };
    timer = setTimeout(tick, nextWatchDelayMs(document.hidden));
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [settingsReady, detectOn]);

  const monitorDetected = async (inst) => {
    setModal(null);
    setBusy(tx("Taking a snapshot before {p0} installs… Leave its installer on the first page until this is done.", { p0: (inst.name) }));
    try {
      const attached = await api.invoke('monitor:attach', { installer: inst.path, name: inst.name });
      if (attached.cancelled) return;
      setModal({ type: 'monitor', resume: await api.invoke('monitor:status') });
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy('');
    }
  };
  // Keyboard shortcuts (they match the accelerators shown in the menus).
  useEffect(() => {
    const onKey = (e) => {
      const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName);
      const key = e.key.length === 1 ? e.key.toLowerCase() : e.key;
      let action = null;
      if (e.ctrlKey && !e.altKey && /^[1-9]$/.test(key)) action = `view:${['desktop', 'store', 'monitored', 'backups', 'debloat', 'startup', 'snapshots', 'junk', 'archive'][Number(key) - 1]}`;
      else if (e.ctrlKey && !e.altKey && (key === '0' || e.code === 'Digit0')) action = e.shiftKey ? 'view:disk' : 'zoomReset';
      else if (e.ctrlKey && key === 'g') action = 'setGroup';
      else if (e.ctrlKey && key === 't') action = 'view:timeline';
      else if (e.ctrlKey && key === 'k') action = 'palette';
      else if (e.ctrlKey && key === 'q') action = 'queueAdd';
      else if (e.ctrlKey && key === 'i') action = 'analyzeProgram';
      else if (e.ctrlKey && key === 'f') action = 'find';
      else if (e.ctrlKey && key === 's') action = 'export';
      else if (e.ctrlKey && key === 'm') action = 'monitor';
      else if (e.ctrlKey && key === 'h') action = 'view:history';
      else if (e.ctrlKey && (key === '=' || key === '+')) action = 'zoomIn';
      else if (e.ctrlKey && key === '-') action = 'zoomOut';
      else if (e.ctrlKey && key === 'l') action = 'analyze';
      else if (key === 'F5') action = 'refresh';
      else if (e.altKey && key === 'Enter') action = 'properties';
      else if (!typing && key === 'Delete') action = e.shiftKey ? 'force' : 'uninstall';
      else if (e.altKey && key === 'ArrowLeft') { e.preventDefault(); goBack(); }
      else if (e.altKey && key === 'ArrowRight') { e.preventDefault(); goForward(); }
      if (!action || document.querySelector('.overlay')) return;
      e.preventDefault();
      dispatchRef.current(action);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  // Confirmations are shown in the app's own dialog.
  const [confirm, setConfirm] = useState(null);
  useEffect(() => setConfirmUI((options) => new Promise((resolve) => setConfirm({ ...options, resolve }))), []);
  // Sizes and dates measured from install folders arrive one program at a time.
  // They are applied to the list in batches (at most one pass every 250 ms), so a
  // long measuring run does not re-render the list once per program.
  useEffect(() => {
    const flushMeasured = () => {
      measuredTimer.current = null;
      if (!measuredPending.current.size) return;
      const byKey = measuredPending.current;
      measuredPending.current = new Map();
      const merge = (p) => (byKey.has(p.key) ? { ...p, ...byKey.get(p.key) } : p);
      desktopCache.current = desktopCache.current.map(merge);
      setRows((rs) => rs.map((r) => (byKey.has(r.key) ? toRow('desktop', merge(r)) : r)));
    };
    const off = api.onMeasured((m) => {
      // Sizes measured this session go into the size history once the measuring settles.
      clearTimeout(sizeTimer.current);
      if (sizeHistoryEnabled.current) sizeTimer.current = setTimeout(() => {
        if (sizeHistoryEnabled.current) api.invoke('programs:recordSizes', desktopCache.current).catch(() => { /* Best effort: bookkeeping; the reported result stands. */ });
      }, 15000);
      const prev = measuredPending.current.get(m.key);
      measuredPending.current.set(m.key, prev ? { ...prev, ...m } : m);
      if (!measuredTimer.current) measuredTimer.current = setTimeout(flushMeasured, 250);
    });
    return () => {
      off();
      if (measuredTimer.current) clearTimeout(measuredTimer.current);
      measuredTimer.current = null;
      clearTimeout(sizeTimer.current);
    };
  }, []);

  // ---- keyboard navigation ---------------------------------------------------

  const onListKey = (e) => {
    if (!visible.length) return;
    const i = visible.findIndex((r) => r.key === selected);
    let next = i;
    if (e.key === 'ArrowDown') next = Math.min(visible.length - 1, i + 1);
    else if (e.key === 'ArrowUp') next = Math.max(0, i - 1);
    else if (e.key === 'Home') next = 0;
    else if (e.key === 'End') next = visible.length - 1;
    else if (e.key === 'PageDown') next = Math.min(visible.length - 1, i + 15);
    else if (e.key === 'PageUp') next = Math.max(0, i - 15);
    else if (e.key === 'Enter') return dispatch('properties');
    else if (e.ctrlKey && e.key.toLowerCase() === 'a') {
      e.preventDefault();
      if (multi) setMarked(new Set(visible.map((r) => r.key)));
      return;
    } else if (e.key.length === 1 && /\S/.test(e.key) && !e.ctrlKey && !e.altKey) {
      const ch = e.key.toLowerCase();
      const after = [...visible.slice(i + 1), ...visible.slice(0, i + 1)];
      const hit = after.find((r) => r.name.toLowerCase().startsWith(ch));
      if (hit) selectRow(hit.key);
      return;
    } else return;
    e.preventDefault();
    selectRow(visible[next].key, { shift: e.shiftKey && multi });
    listRef.current?.querySelector(`[data-idx="${next}"]`)?.scrollIntoView({ block: 'nearest' });
  };

  const contextItems = isBatch
    ? [['uninstall', `Uninstall ${markedRows.length} Programs...`, 'Del'], ['queueAdd', `Add ${markedRows.length} Programs to the Queue`, 'Ctrl+Q'], ['setGroup', `Set Group for ${markedRows.length} Programs...`, 'Ctrl+G'], ['hide', `Hide ${markedRows.length} Programs From List`], ['unhide', `Unhide ${markedRows.length} Programs`], null, ['clearSelection', 'Clear Selection']]
    : view === 'history'
      ? [['undoChange', 'Undo This Change', 'Del']]
    : view === 'archive'
      ? [['reinstall', 'Reinstall with winget...'], ['openSite', 'Publisher Website'], ['restoreRemoval', 'Put Back Removed Leftovers...'], null, ['deleteRecord', 'Delete From Archive', 'Del']]
    : view === 'snapshots'
      ? [['compareNow', 'Compare with Now'], ['compareSelected', 'Compare the Two Selected'], null, ['deleteSnapshot', 'Delete Snapshot', 'Del']]
    : view === 'backups'
      ? [['restore', 'Restore'], ['properties', 'Show Contents'], null, ['deleteBackup', 'Delete Backup']]
      : view === 'monitored'
        ? [['uninstall', 'Uninstall...'], null, ['properties', 'Recorded Changes'], ['compareRecording', 'Compare Recording…'], ['search', 'Search Online']]
        : view === 'store'
          ? [['uninstall', 'Uninstall...'], ['setGroup', 'Set Group...', 'Ctrl+G'], null, ['folder', 'Installation Folder'], ['search', 'Search Online'], null, ['properties', 'Properties']]
          : [
              ['uninstall', 'Uninstall...', 'Del'],
              ['force', 'Force...', 'Shift+Del'],
              ['analyze', 'Analyze Leftovers...', 'Ctrl+L'],
              ['removeEntry', 'Remove Entry...'],
              ['setGroup', 'Set Group...', 'Ctrl+G'],
              ['backupProgram', 'Migrate / Back Up Program...'],
              ['queueAdd', 'Add to Uninstall Queue', 'Ctrl+Q'],
              current && hidden[current.key] ? ['unhide', 'Unhide'] : ['hide', 'Hide From List'],
              ['analyzeProgram', 'Analyze Program...', 'Ctrl+I'],
              ['rescue', 'Rescue Broken Uninstall...'],
              null,
              ['registry', 'Registry Entry'],
              ['folder', 'Installation Folder'],
              ['search', 'Search Online'],
              null,
              ['properties', 'Properties', 'Alt+Enter'],
              ['programDetail', 'Show Details...'],
            ];

  const totalKB = view === 'desktop' ? visible.reduce((s, r) => s + (r.sizeKB || 0), 0) : 0;
  const cols = VIEWS[view].cols;
  // A row's tooltip: what it is, and what clicking it does.
  const rowTip = (r) => {
    if (view === 'desktop' || view === 'store') {
      const lines = [
        `${r.name}${r.version ? ` ${r.version}` : ''}`,
        r.publisher && `Publisher: ${r.publisher}`,
        r.date && `Installed on: ${r.date}`,
        r.location && `Folder: ${r.location}`,
        hidden[r.key] && 'Hidden from the list (Action › Unhide shows it normally again)',
        '',
        t('rowInspectHint'),
      ];
      return lines.filter((l) => l !== false && l !== undefined && l !== null).join('\n');
    }
    if (view === 'monitored') return `${r.name}\n${t('rowInspectHint')}`;
    if (view === 'snapshots') return `${r.name}\nClick to select; Ctrl+click a second snapshot to compare the two. Double-click: compare with the system now.`;
    if (view === 'backups' || view === 'history' || view === 'archive') return `${r.name}\n${t('rowInspectHint')}`;
    if (view === 'timeline') return r.detail ? `${r.name}\n${tx(r.detail)}` : r.name;
    return r.name;
  };
  const cellFor = (r, c) => (c === 'size' ? r.sizeText : c === 'date' ? r.date : c === 'arch' ? archOf(r).text : r[c]);

  // Commands whose menu label contains what is typed in the search box.
  const cmdText = filter.trim().toLowerCase();
  const cmdSeen = new Set();
  const cmdMatches = cmdText.length < 2 ? [] : MENUS.flatMap(([menu, entries]) => flattenMenuEntries(entries).map(([action, label, accel]) => ({ action, label: tx(label).replace(/\.\.\.$/, ''), accel, menu: tx(menu) })))
      .filter((c) => c.label.toLowerCase().includes(cmdText) && !cmdSeen.has(c.action) && cmdSeen.add(c.action))
      .slice(0, 6);
  const cmdShown = cmdOpen && cmdMatches.length > 0;
  const runCmd = (c) => {
    setFilter('');
    setCmdIdx(-1);
    searchRef.current?.blur();
    setTimeout(() => dispatch(c.action), 0);
  };

  // The action bar: the main actions for the selection in the open list view.
  const barItems = isBatch
    ? contextItems.filter(Boolean)
    : view === 'desktop'
      ? [...DESKTOP_BAR.map((id) => contextItems.find((i) => i && i[0] === id)).filter(Boolean), ['sysinfo', 'System Info']]
      : view === 'snapshots'
        ? [['takeSnapshot', 'Take Snapshot'], ...contextItems.filter(Boolean)]
        : view === 'timeline' || VIEW_NOTES[view]
          ? []
          : view === 'store'
            ? [...contextItems.filter(Boolean), ['sysinfo', 'System Info']]
            : contextItems.filter(Boolean);
  const windowed = useWindowedRows(visible, listRef, selected, `${view}|${loading}|${filter}|${quickFilter}|${groupFilter}|${sort.col}|${sort.dir}`);
  // Row 2: what is selected, or what to do in this view.
  const HINTS = {
    desktop: 'Select a program to inspect it. Double-click opens details.',
    store: 'Nothing selected: click an app to see what you can do with it.',
    monitored: 'Select a recorded installation. Double-click opens details; review ownership before cleanup.',
    snapshots: 'Click a snapshot, then Ctrl+click a second to compare the two, or double-click one to compare it with now.',
    backups: 'Double-click a backup to inspect its contents. Choose Restore explicitly to put items back.',
    history: 'Double-click to inspect a change. Choose Undo explicitly to reverse it.',
    archive: 'Programs removed so far. Double-click opens details; Reinstall is an explicit action.',
    timeline: 'Everything that changed on this PC that Purgeon knows of, newest first.',
  };
  const details = (() => {
    if (VIEW_NOTES[view]) return { main: VIEW_NOTES[view], more: '' };
    if (isBatch) return { main: t('selectedCount', { count: markedRows.length }), more: `${formatSize(markedRows.reduce((n, r) => n + (r.sizeKB || 0), 0)) || tx('size unknown')} · ${tx('The actions below apply to every selected program.')}` };
    if (!current) return { main: HINTS[view] || '', more: '', none: true };
    if (!batchable) return { main: current.name, more: HINTS[view] || '' };
    return {
      main: `${current.name}${current.version && !current.name.includes(current.version) ? ` ${current.version}` : ''}`,
      more: [current.publisher, current.sizeText, view === 'desktop' && archOf(current).text, current.date && `installed ${current.date}`, groups[current.key] && `group ${groups[current.key]}`, hidden[current.key] && 'hidden'].filter(Boolean).join(' · '),
    };
  })();
  const barReady = (id) => {
    if (id === 'compareRecording') return !!canCompareRecording;
    return id === 'sysinfo' || id === 'takeSnapshot' ? true : id === 'compareSelected' ? markedRows.length === 2 : isBatch || !!current;
  };

  // The main window keeps the layout of the README screenshot — menu bar, command bar,
  // selection bar, action bar, list, status bar, and nothing else — so the quick list
  // filters, Back/Forward and the recent programs live in the View menu instead of in
  // extra bars and rails on the window. Safe Mode likewise lives in the Tools menu.
  const filterItems = [
    ['filter:all', 'Show All Programs'],
    ['filter:desktop', 'Show Desktop Programs Only'],
    ['filter:store', 'Show Store Apps Only'],
    ['filter:recent', 'Show Recently Installed'],
    ['filter:large', 'Show Large Programs (over 100 MB)'],
    ['filter:unsigned', 'Show Unsigned Programs'],
    ['filter:used', 'Show Recently Used Programs'],
  ];
  // Balanced action-bar rows: as many columns as fit at a width where the longest
  // label ("Search Online") still fits whole, then the column count is rounded so
  // every row holds the same number of buttons (13 actions lay out 7 + 6 at a wide
  // window, 5 + 5 + 3 at a narrow one — never 10 + 3), for any view's actions.
  const menus = MENUS.map(([label, entries]) => {
    if (label !== 'View') return [label, entries];
    const out = [];
    for (const it of entries) {
      out.push(it);
      if (Array.isArray(it) && it[0] === 'refresh')
        out.push(null, ['navBack', 'Back', 'Alt+Left'], ['navForward', 'Forward', 'Alt+Right'], null, { group: 'Filter Programs', tip: 'Show only some of the programs in the list', items: filterItems });
    }
    if (recentPrograms.length)
      out.push(null, { group: 'Recent Programs', tip: 'Programs you opened not long ago', items: recentPrograms.map((p) => [`recent:${p.key}`, `Recent: ${p.name.length > 42 ? `${p.name.slice(0, 42)}…` : p.name}`]) });
    return [label, out];
  });

  return (
    <div className={`app ${gridOn ? 'grid' : ''}`} onClick={() => menu && setMenu(null)}>
      <a href="#main-content" className="skip-to-content">{tx("Skip to main content")}</a>
      <MenuBar menus={menus} onAction={dispatch} controls={<WindowControls pinned={win.alwaysOnTop} toTray={win.minimizeToTray} onPin={() => dispatch('toggleOnTop')} />} right={
          admin === false ? (
            <button className="link elevate" onClick={() => api.invoke('app:elevate')} title={tx("Needed to remove programs installed for all users, and for machine-wide changes")}>{tx("Not Elevated – Restart as Administrator")}</button>
          ) : admin ? (
            <span className="elevated">{tx("Administrator")}</span>
          ) : null
        }
        checked={{ toggleRestore: restoreOn, toggleSilent: silentOn, toggleSafe: safeOn, toggleGrid: gridOn, 'theme:dark': theme === 'dark', 'theme:light': theme === 'light', 'theme:contrast': theme === 'contrast', 'filter:all': quickFilter === 'all', 'filter:desktop': quickFilter === 'desktop', 'filter:store': quickFilter === 'store', 'filter:recent': quickFilter === 'recent', 'filter:large': quickFilter === 'large', 'filter:unsigned': quickFilter === 'unsigned', 'filter:used': quickFilter === 'used', 'close:ask': closeAction === 'ask', 'close:tray': closeAction === 'tray', 'close:exit': closeAction === 'exit', toggleShell: shellOn, toggleOnTop: win.alwaysOnTop, toggleMinTray: win.minimizeToTray, toggleStartTray: win.startInTray, toggleAutostart: autostartOn, toggleDetect: detectOn, toggleResourceAlerts: resourceAlerts, toggleSizeHistory: recordSizeHistory, toggleWatchStartup: watchStartupOn, toggleHidden: showHidden, toggleSync: syncOn, toggleSchedule: scheduleOn }} />
      {/* Premium header band: the open view's name, a one-line summary, and its headline number. */}
      <div className="view-band">
        <div className="band-logo"><ViewIcon id={view} /></div>
        <div>
          <div className="band-title">{view === 'desktop' ? tx("Purgeon") : tx(VIEWS[view].label)}</div>
          <div className="band-sub">
            {view === 'desktop' || view === 'store' ? (
              <span className="band-pill"><span className="band-dot" />{loading ? tx("Loading…") : tx("{p0} {p1} installed{p2}", { p0: (rows.length), p1: (VIEWS[view].noun), p2: (view === 'store' && rows.some((r) => r.locked) ? ` · ${rows.filter((r) => r.locked).length} system components, shown locked` : '') })}</span>
            ) : view === 'debloat' ? (
              tx("Safe, reversible Windows tweaks. Every tweak can be undone here.")
            ) : view === 'junk' ? (
              tx("Scan known folders, review exact files and exclude protected or incomplete results.")
            ) : view === 'disk' ? (
              tx("What is using the space on each drive, biggest first. Open a folder to look inside it.")
            ) : view === 'securitySoftware' ? (
              tx("Inspect installed security software and review its matched vendor removal utility.")
            ) : view === 'processes' ? (
              tx("What is running right now, and what it is costing. Windows critical processes are protected.")
            ) : (
              `${visible.length} ${VIEWS[view].noun}`
            )}
          </div>
        </div>
        {(view === 'desktop' || view === 'store') && totalKB > 0 && (
          <div className="band-stat"><b>{formatSize(totalKB)}</b><span>{tx("total size of installed ")}{VIEWS[view].noun}</span></div>
        )}
      </div>
      <div className="workspace">
      {/* Named routine destinations; specialized and higher-risk views stay one disclosure away. */}
      <nav className="view-bar-side" aria-label={t('viewsLabel')}>
        {[
          ...PRIMARY_VIEW_IDS.map(id => VIEW_CHIPS.find(([candidate]) => candidate === id)),
          ['advanced-toggle', 'Advanced tools', 'Show specialized and higher-risk views'],
          ...(advancedNavOpen ? VIEW_CHIPS.filter(([id]) => isAdvancedView(id)) : []),
        ].map(([id, label, title]) => id === 'advanced-toggle' ? (
          <button key={id} type="button" className="view-chip advanced-nav-toggle" onClick={() => setAdvancedNavOpen(open => !open)} aria-expanded={advancedNavOpen} title={tx(title)}>
            <svg viewBox="0 0 20 20" width="18" height="18" aria-hidden="true"><path fill="none" stroke="currentColor" strokeWidth="1.5" d="M3 7h14M3 13h14M7 3v8M13 9v8" /></svg>
            <span className="view-chip-label">{tx(label)}</span>
          </button>
        ) : (
          <button key={id} className={`view-chip ${view === id ? 'on' : ''}`} onClick={() => (VIEWS[id].button ? toggleView(id) : setView(id))} aria-pressed={view === id} title={`${tx(label)}: ${title}`}>
            <ViewIcon id={id} />
            <span className="view-chip-label">{({ desktop: t('viewPrograms'), store: t('viewApps'), monitored: t('viewMonitored'), startup: t('viewStartup'), services: t('viewServices'), debloat: t('viewDebloat'), junk: t('viewJunk'), snapshots: t('viewSnapshots'), timeline: t('viewTimeline'), archive: t('viewArchive') })[id] || label}</span>
          </button>
        ))}
      </nav>
      <main className="workspace-main" id="main-content">
      {/* Row 1: one box that searches the list and finds commands. */}
      <div className="cmdbar">
        <div className="search">
          <input
            ref={searchRef}
            value={filter}
            onChange={(e) => {
              setFilter(e.target.value);
              setCmdIdx(-1);
              setCmdOpen(true);
            }}
            onFocus={() => setCmdOpen(true)}
            onBlur={() => setCmdOpen(false)}
            placeholder={t('searchCommand', { items: VIEWS[view].noun })}
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                setFilter('');
                setCmdIdx(-1);
              } else if (cmdShown && e.key === 'ArrowDown') {
                e.preventDefault();
                setCmdIdx((i) => Math.min(cmdMatches.length - 1, i + 1));
              } else if (cmdShown && e.key === 'ArrowUp') {
                e.preventDefault();
                setCmdIdx((i) => Math.max(-1, i - 1));
              } else if (cmdShown && e.key === 'Enter' && cmdIdx >= 0) {
                e.preventDefault();
                runCmd(cmdMatches[cmdIdx]);
              }
            }}
            aria-label={tx("Search or run a command")}
            title={tx("Type to filter the list by name, publisher or group. Matching menu commands appear below: press Down, then Enter to run one. Esc clears.")}
            aria-expanded={cmdShown}
          />
          {filter && (
            <button className="clear" onClick={() => setFilter('')} aria-label={tx("Clear search")}>
              ✕
            </button>
          )}
          {cmdShown && (
            <div className="cmd-list" role="listbox">
              <div className="cmd-head">{tx("Commands · ↓ to choose, Enter to run")}</div>
              {cmdMatches.map((c, i) => (
                <div key={c.action} role="option" aria-selected={i === cmdIdx} className={`cmd-item ${i === cmdIdx ? 'on' : ''}`} onMouseDown={(e) => (e.preventDefault(), runCmd(c))}>
                  <span>{tx(c.label)}</span>
                  <span className="cmd-where">{c.menu}{c.accel ? ` · ${c.accel}` : ''}</span>
                </div>
              ))}
            </div>
          )}
        </div>
        <button className="palette-hint" onClick={() => dispatch('palette')} title={tx("Every command and program in one list")}>{tx("All commands ")}<kbd>{tx("Ctrl+K")}</kbd>
        </button>
      </div>
      {/* Row 2: what is selected (or what this view is for), and the group filter. */}
      <div className="toolbar details-bar" role="group" aria-label={tx("Selection and view controls")}>
        <span className={`details-main ${details.none ? 'none' : ''}`} title={details.more ? `${details.main} · ${details.more}` : details.main}>
          {tx(details.main)}
        </span>
        {details.more && <span className="details-more">{tx(details.more)}</span>}
        <div className="group-controls">
        <select
          className={`group-picker ${groupFilter !== ALL_GROUPS && batchable ? 'active' : ''}`}
          value={groupFilter}
          disabled={!batchable}
          onChange={(e) => setGroupFilter(e.target.value)}
          aria-label={tx("Program group")}
          title={batchable ? tx("Show one group of programs. Right-click a program › Set Group to add it to one (Ctrl+G).") : tx("Groups apply to the program lists")}
        >
          <option value={ALL_GROUPS}>{tx("All Groups")}</option>
          {batchable && (
            <optgroup label={tx("Built-in groups")}>
              {BUILTIN_GROUPS.map(([id, label, test]) => (
                <option key={id} value={id}>
                  {tx(label)} ({rows.filter((r) => test(r, insight[r.key])).length})
                </option>
              ))}
            </optgroup>
          )}
          {groupNames.map((g) => (
            <option key={g} value={g}>
              {g} ({Object.values(groups).filter((x) => x === g).length})
            </option>
          ))}
          <option value={UNGROUPED}>{tx("Ungrouped")}</option>
        </select>
        </div>
      </div>
      {/* Row 3: the actions for the selection, in balanced rows of equal-width buttons. */}
      {barItems.length > 0 && (
        <ActionToolbar items={barItems} ready={barReady} dispatch={dispatch} tips={ACTION_TIPS} shortLabel={shortLabel} barRef={actionBarRef} compact={!isBatch && (view === 'desktop' || view === 'store')} />
      )}
      {view === 'snapshots' && !loading && (
        <SnapshotTimeline snapshots={rows.filter((r) => r.stats && r.created)} marked={marked} onSelect={(key, ctrl) => selectRow(key, { ctrl })} onCompare={(a, b) => runCompare(a, b)} onCompareNow={(s) => runCompare(s, null)} />
      )}

      {view === 'securitySoftware' ? (
        <Suspense fallback={<div className="list-empty">Loading…</div>}>
          <SecuritySoftwareView key={customKey} filter={filter} onError={setError} onStatus={setCustomStatus} />
        </Suspense>
      ) : view === 'debloat' ? (
        <Suspense fallback={<div className="list-empty">{tx("Loading…")}</div>}>
          <DebloatView key={customKey} filter={filter} admin={admin} onError={setError} onStatus={setCustomStatus} beforeChange={beforeDebloatChange} />
        </Suspense>
      ) : (view === 'startup' || view === 'services') ? (
        <Suspense fallback={<div className="list-empty">{tx("Loading…")}</div>}>
        <StartupView
          key={`${view}:${customKey}`}
          mode={view}
          filter={filter}
          admin={admin}
          programs={desktopCache.current}
          onError={setError}
          onStatus={setCustomStatus}
          onRemoveRule={async (r) => {
            if (!(await api.invoke('dialog:confirm', { confirmId: 'removeFirewallRules', message: `Remove ${r.names.length === 1 ? 'the firewall rule' : `${r.names.length} firewall rules`} for "${r.display}"?`, detail: `${r.program} will no longer accept incoming connections through ${r.names.length === 1 ? 'this rule' : 'these rules'}. Each rule is backed up first and can be restored from Change History.` }))) return;
            removeWithBackup(`Firewall rules for ${r.display}`, r.names.map((n) => ({ kind: 'firewall', path: n, name: r.display, confidence: 'high', reason: 'Inbound rule' })));
          }}
        />
        </Suspense>
      ) : view === 'junk' ? (
        <Suspense fallback={<div className="list-empty">{tx("Loading…")}</div>}>
          <JunkView key={customKey} filter={filter} admin={admin} onError={setError} onStatus={setCustomStatus} onClean={cleanJunk} />
        </Suspense>
      ) : view === 'disk' ? (
        <Suspense fallback={<div className="list-empty">{tx("Loading…")}</div>}>
          <DiskUsageView key={customKey} filter={filter} onError={setError} onStatus={setCustomStatus} />
        </Suspense>
      ) : view === 'processes' ? (
        <Suspense fallback={<div className="list-empty">{tx("Loading…")}</div>}>
          <ProcessesView key={customKey} filter={filter} onError={setError} onStatus={setCustomStatus} />
        </Suspense>
      ) : (
      <div className="list-panel">
        <div className="list-header">
          {cols.map(([id, label]) => (
            <div key={id} role="button" tabIndex={0} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setSort((s) => ({ col: id, dir: s.col === id ? -s.dir : 1 })); } }} className={`col col-${id}`} onClick={() => setSort((s) => ({ col: id, dir: s.col === id ? -s.dir : 1 }))} title={t('sortColumn', { column: tx(label) })}>
              {tx(label)}
              {sort.col === id && <span className="sort">{sort.dir > 0 ? '▲' : '▼'}</span>}
            </div>
          ))}
        </div>
        {loading ? (
          <div className="list-empty">{tx("Loading…")}</div>
        ) : visible.length === 0 ? (
          <div className="list-empty list-empty-actionable">
            <span>{emptyStateMessage(view, filter)}</span>
            {emptyStateActions(view, () => setModal({ type: 'monitor' }), () => setModal({ type: 'snapshot' }), () => load()).map((a, i) => (
              <button key={i} className="list-empty-action" onClick={a.onClick} title={a.title}>
                {a.label}
              </button>
            ))}
          </div>
        ) : (
          <div className={`list view-${view}`} role="listbox" aria-label={VIEWS[view].noun} aria-multiselectable={multi} aria-activedescendant={windowed.selectedIndex >= 0 ? `entry-${windowed.selectedIndex}` : undefined} tabIndex={0} ref={listRef} onKeyDown={onListKey}>
          {windowed.offscreenSelection && <div className="sr-only" role="option" id={`entry-${windowed.selectedIndex}`} aria-selected="true" aria-posinset={windowed.selectedIndex + 1} aria-setsize={visible.length}>{windowed.offscreenSelection.name}</div>}
          {[<div key="before" role="presentation" aria-hidden="true" style={{ height: windowed.before }} />, ...windowed.rows.map((r, localIndex) => {
            const idx = windowed.first + localIndex;
            return (
            <div
              key={r.key}
              id={`entry-${idx}`}
              role="option"
              aria-selected={marked.has(r.key) || r.key === selected}
              aria-posinset={idx + 1}
              aria-setsize={visible.length}
              data-idx={idx}
              className={`row ${marked.has(r.key) ? 'selected' : ''} ${r.key === selected ? 'focused' : ''} ${r.arch === 'user' ? 'user' : ''} ${batchable && hidden[r.key] ? 'hidden-row' : ''}`}
              title={rowTip(r)}
              onMouseDown={(e) => e.button === 0 && e.detail < 2 && selectRow(r.key, { ctrl: multi && e.ctrlKey, shift: multi && e.shiftKey })}
              onDoubleClick={(e) => { if (!e.ctrlKey && !e.shiftKey) { if (view === 'snapshots') dispatch('compareNow'); else actions.properties(r).catch((reason) => setError(reason.message)); } }}
              onContextMenu={(e) => {
                e.preventDefault();
                if (!marked.has(r.key)) selectRow(r.key);
                else setSelected(r.key);
                setMenu({ x: Math.min(e.clientX, window.innerWidth - 220), y: Math.min(e.clientY, window.innerHeight - contextItems.length * 24 - 10) });
              }}
            >
              {cols.map(([id]) => (
                <div key={id} className={`col col-${id}`}>
                  {id === 'name' && (
                    <span className="icon">{icons[r.key] ? <img src={icons[r.key]} alt="" /> : <span className={`generic-icon ${view}`} />}</span>
                  )}
                  <span
                    className={`cell-text ${(id === 'size' && r.sizeMeasured) || (id === 'date' && r.dateMeasured) ? 'measured' : ''}`}
                    title={
                      id === 'size' && r.sizeMeasured
                        ? tx("Measured from {p0}{p1}", { p0: (r.folder), p1: (r.sizeTruncated ? ' (stopped early; at least this size)' : '') })
                        : id === 'date' && r.dateMeasured
                          ? tx("Date the folder {p0} was created", { p0: (r.folder) })
                          : id === 'arch'
                            ? archOf(r).how
                            : undefined
                    }
                  >
                    {cellFor(r, id)}
                    {id === 'size' && r.sizeTruncated ? '+' : ''}
                  </span>
                  {id === 'name' && ((batchable && (hidden[r.key] || groups[r.key])) || (view === 'desktop' && insight[r.key]) || (view === 'store' && (r.locked || r.provisioned))) && (
                    <span className="cell-tags">
                      {view === 'store' && r.locked && (
                        <span className="hidden-tag" title={tx("{p0}. It is listed so you can see everything that is installed, but Purgeon will not remove it.", { p0: (r.lockReason) })}>{tx("system component")}</span>
                      )}
                      {view === 'store' && r.provisioned && (
                        <span className="group-tag" title={tx("A provisioned copy is built into Windows: new user accounts get this app. When you remove the app, Purgeon offers to remove the provisioned copy too.")}>{tx("provisioned")}</span>
                      )}
                      {batchable && hidden[r.key] && (
                        <span className="hidden-tag" title={tx("Hidden from the list (Action › Hide From List). It is still installed; Action › Unhide shows it normally again.")}>{tx("hidden")}</span>
                      )}
                      {batchable && groups[r.key] && (
                        <span className="group-tag" title={tx("In the group \"{p0}\". Pick it in the group list to show only this group; Set Group (Ctrl+G) changes it.", { p0: (groups[r.key]) })}>
                          {groups[r.key]}
                        </span>
                      )}
                      {view === 'desktop' && <InsightTags i={insight[r.key]} />}
                    </span>
                  )}
                </div>
              ))}
            </div>
          ); }), <div key="after" role="presentation" aria-hidden="true" style={{ height: windowed.after }} />]}
          </div>
        )}
      </div>
      )}

      {/* Messages sit at the bottom, just above the status bar. */}
      {error && (
        <div className="error-bar" aria-live="polite" aria-label={tx("Error")}>
          <span>{tx(error.msg || error)}</span>
          {error.retry && (
            <button onClick={error.retry} title={tx("Try again")}>{tx("↻ Retry")}</button>
          )}
          <button onClick={() => setError('')} aria-label={tx("Dismiss error")}>✕</button>
        </div>
      )}
      {notice && (
        <div className={`notice-bar ${notice.tone}`} aria-live="polite" aria-label={tx("Notice")}>
          <span>{tx(notice.text)}</span>
          <button onClick={() => setNotice(null)} aria-label={tx("Dismiss")}>
            ✕
          </button>
        </div>
      )}
      {undoStack.length > 0 && (
        <div className="undo-toast" aria-live="polite" aria-label={tx("Undo available")}>
          <span>{tx("Undo: ")}{undoStack[undoStack.length - 1].label}</span>
          <button className="primary" onClick={() => {
            const u = undoStack[undoStack.length - 1];
            u.undoFn().then(() => clearUndo()).catch(() => setError(tx("Undo failed.")));
          }}>{tx("Undo")}</button>
          <button onClick={clearUndo} aria-label={tx("Dismiss undo notification")}>✕</button>
        </div>
      )}
      </main>
      </div>

      <div className="statusbar">
        {VIEWS[view].custom ? (
          <span>{customStatus}</span>
        ) : (
          <span title={tx("How many entries the list shows, and their total size where it is known")}>
            {loading ? tx("Loading") : visible.length} {VIEWS[view].noun}
            {totalKB ? tx(", total size {p0}", { p0: (formatSize(totalKB)) }) : ''}
            {filter && rows.length !== visible.length ? tx(" (of {p0})", { p0: (rows.length) }) : ''}
            {isBatch ? tx(", {p0} selected", { p0: (markedRows.length) }) : ''}
            {hiddenCount > 0 && (
              <button className="link hidden-count" onClick={() => dispatch('toggleHidden')} title={showHidden ? tx("Hidden programs are shown dimmed. Click to hide them again.") : tx("Programs you hid with Action › Hide From List. Click to show them dimmed, so you can unhide them.")}>
                {tx(", {p0} hidden{p1}", { p0: (hiddenCount), p1: (showHidden ? ' (shown)' : '') })}
              </button>
            )}
          </span>
        )}
        <span className="status-right">
          {specs && (specs.osName || specs.cpu || specs.ramBytes > 0) && (
            <span
              className="pc-specs"
              title={[specs.osName && `Operating system: ${specs.osName}${specs.osVersion ? ` ${specs.osVersion}` : ''}${specs.osBuild ? ` (build ${specs.osBuild})` : ''}`, specs.cpu && `Processor: ${specs.cpu}`, specs.ramBytes > 0 && `Memory: ${ramTextOf(specs.ramBytes)}`].filter(Boolean).join('\n')}
            >
              {[specs.osName, shortCpu(specs.cpu), ramTextOf(specs.ramBytes)].filter(Boolean).join(' · ')}
            </span>
          )}
          {current && view === 'desktop' && <span className="muted" title={tx("Publisher of the selected program, as its uninstall entry reports it")}>{current.publisher}</span>}

        </span>
      </div>

      {menu && current && (
        <div className="context-menu" style={{ left: menu.x, top: menu.y }} onClick={(e) => e.stopPropagation()} role="menu">
          {contextItems.map((it, i) =>
            it ? (
              <button key={i} className={i === 0 ? 'bold' : ''} role="menuitem" disabled={it[0] === 'compareRecording' && !canCompareRecording} onClick={() => dispatch(it[0])} title={tx(ACTION_TIPS[it[0]] || '')} aria-label={tx(it[1])}>
                <span>{tx(it[1])}</span>
                <span className="accel">{it[2]}</span>
              </button>
            ) : (
              <div key={i} className="sep" role="separator" />
            )
          )}
        </div>
      )}

      {busy && <Busy busy={busy} onStop={busyStop} onPause={busy?.onPause} onCancel={busy?.onCancel} />}
      {modal?.type === 'settingsSync' && <SettingsSyncDialog onClose={() => setModal(null)} onApplied={(settings) => { setTheme(settings.theme || 'dark'); setGridOn(settings.gridLines !== false); document.documentElement.style.setProperty('--text-scale', String(settings.textScale || 1)); }} />}
      {welcomeOpen && (
        <WelcomeDialog
          onClose={() => {
            setWelcomeOpen(false);
            if (hasSeenWelcome === false) setTipsActive(true);
            markWelcomeSeen();
          }}
          onGetStarted={(path) => {
            setWelcomeOpen(false);
            if (hasSeenWelcome === false) setTipsActive(true);
            markWelcomeSeen();
            if (path === 'programs') setView('desktop');
            else if (path === 'monitor') setModal({ type: 'monitor' });
            else if (path === 'junk') setView('junk');
          }}
        />
      )}
      {tipsActive && !welcomeOpen && (
        <FirstRunTips
          visible={true}
          dismissed={firstRunTipDismissed}
          onTipAction={(tipId) => {
            setFirstRunTipDismissed((d) => new Set([...d, tipId]));
            if (tipId === 'find-anything') setPalette(true);
          }}
          onClose={() => {
            setFirstRunTipDismissed((d) => new Set([...d, ...FIRST_RUN_TIPS.map((t) => t.id)]));
          }}
        />
      )}
      {confirm && (
        <ConfirmDialog
          {...confirm}
          onAnswer={(answer) => {
            setConfirm(null);
            confirm.resolve(confirm.checkboxLabel ? answer : answer.ok);
          }}
        />
      )}
      {modal?.type === 'leftovers' && (
        <LeftoversDialog
          {...modal}
          safeMode={safeOn}
          onDryRun={(sel) => api.invoke('backups:plan', { items: sel, owners: modal.owners || [], includeImpact: true })}
          onReviewSavedPlan={(items) => api.invoke('backups:plan', { items, owners: modal.owners || [] })}
          onSavePlan={(results) => api.invoke('backups:savePlan', { title: modal.title, results })}
          onExportPlan={(results) => api.invoke('export:html', { title: 'Export Dry Run', fileName: 'dry-run.html', html: planHtml(modal.title, results) })}
          onClose={() => setModal(null)}
        />
      )}
      {modal?.type === 'confirmationPrompts' && (
        <ConfirmationSettingsDialog
          settings={modal.settings}
          onSave={async (patch) => {
            await api.invoke('settings:set', patch);
            setNotice({ tone: 'ok', text: tx("Confirmation prompt settings saved.") });
          }}
          onClose={() => setModal(null)}
        />
      )}
      {modal?.type === 'interrupted' && (
        <InterruptedDialog
          pending={modal.pending}
          onChoose={async (action) => {
            setModal(null);
            setBusy(action === 'rollback' ? tx("Rolling back the interrupted removal…") : action === 'finish' ? tx("Finishing the interrupted removal…") : tx("Saving…"));
            try {
              const out = await api.invoke('backups:resolveInterrupted', action);
              if (out.results.length) setModal({ type: 'results', title: action === 'rollback' ? tx("Rollback Report") : tx("Removal Report"), results: out.results });
            } catch (e) {
              setError(e.message);
            } finally {
              setBusy('');
              load();
            }
          }}
        />
      )}
      {modal?.type === 'recovery' && <RecoveryDialog onClose={() => setModal(null)} />}
      {modal?.type === 'power' && <PowerDialog onClose={() => setModal(null)} />}
      {modal?.type === 'restore' && <RestoreDialog onClose={() => setModal(null)} />}
      {modal?.type === 'boot' && <BootDialog onClose={() => setModal(null)} />}
      {modal?.type === 'logs' && <LogsDialog onClose={() => setModal(null)} />}
      {modal?.type === 'health' && <HealthDialog onClose={() => setModal(null)} />}
      {modal?.type === 'tasks' && <TasksDialog onClose={() => setModal(null)} />}
      {modal?.type === 'driverRetirementAdvisor' && <DriverRetirementAdvisorDialog onClose={() => setModal(null)} />}
      {modal?.type === 'shared' && <SharedDialog onClose={() => setModal(null)} />}
      {modal?.type === 'erase' && <EraseDialog onClose={() => setModal(null)} />}
      {modal?.type === 'games' && <GamesDialog onClose={() => setModal(null)} />}
      {modal?.type === 'duplicates' && <DuplicatesDialog onClose={() => setModal(null)} />}
      {modal?.type === 'duplicatePrograms' && <DuplicateProgramsDialog onClose={() => setModal(null)} />}
      {modal?.type === 'selfHealth' && <SelfHealthDialog onClose={() => setModal(null)} />}
      {modal?.type === 'settings' && (
        <SettingsDialog
          initial={modal.settings}
          shellOn={shellOn}
          onToggleShell={() => dispatch('toggleShell')}
          onCheckUpdates={() => dispatch('updateCheck')}
          onApply={async (patch) => {
            const s = await api.invoke('settings:set', patch);
            setRestoreOn(s.createRestorePoints);
            setSilentOn(!!s.silentUninstall);
            setSafeOn(!!s.safeMode);
            setGridOn(s.gridLines !== false);
            setTheme(s.theme || 'dark');
            setTextScale(s.textScale || 1);
            setReducedMotion(!!s.reducedMotion);
            setSyncOn(!!s.syncOn);
            applyWindow(s);
            return s;
          }}
          onClose={() => setModal(null)}
        />
      )}
      {modal?.type === 'graph' && <GraphDialog onClose={() => setModal(null)} />}
      {modal?.type === 'backupSettings' && (
        <BackupSettingsDialog
          settings={modal.settings}
          onSave={async (patch) => {
            setModal(null);
            await api.invoke('settings:set', patch);
            const removed = await api.invoke('backups:prune');
            setNotice({ tone: 'ok', text: tx("Backup limits saved.{p0}", { p0: (removed.length ? ` ${removed.length} old backup${removed.length === 1 ? ' was' : 's were'} removed.` : '') }) });
            if (view === 'backups') load();
          }}
          onClose={() => setModal(null)}
        />
      )}
      {modal?.type === 'results' && <ResultsDialog {...modal} onClose={() => setModal(null)} />}
      {modal?.type === 'properties' && <PropertiesDialog program={modal.program} onClose={() => setModal(null)} />}
      {modal?.type === 'installerVersionDiff' && (
        <InstallerVersionDiffDialog index={monitoredIndex} recordId={modal.recordId} loading={loading} onClose={() => {
          setModal(null);
          requestAnimationFrame(() => {
            const trigger = actionBarRef.current?.querySelector('[data-action="compareRecording"]:not(:disabled)');
            (trigger || listRef.current)?.focus();
          });
        }} />
      )}
      {modal?.type === 'sysinfo' && <SystemInfoDialog data={modal.data} onClose={() => setModal(null)} />}
      {modal?.type === 'about' && <AboutDialog onClose={() => setModal(null)} />}
      {modal?.type === 'shortcuts' && <ShortcutsDialog onClose={() => setModal(null)} />}
      {modal?.type === 'guide' && <UserGuide onClose={() => setModal(null)} />}
      {modal?.type === 'updateAvailable' && (
        <UpdateAvailableDialog
          version={modal.version}
          onClose={() => setModal(null)}
          onDownload={() => {
            setModal(null);
            api.invoke('program:openUrl', 'https://github.com/SeanShaffer88/Purgeon/releases').catch((e) => setError(e.message));
          }}
        />
      )}
      {modal?.type === 'group' && (
        <GroupDialog programs={modal.programs} current={groups[modal.programs[0].key] || ''} grouped={modal.programs.some((p) => groups[p.key])} names={groupNames} onSave={(g) => saveGroup(modal.programs, g)} onClose={() => setModal(null)} />
      )}
      {modal?.type === 'whoOwns' && <WhoOwnsDialog initial={modal.target} onClose={() => setModal(null)} />}
      {modal?.type === 'queue' && (
        <QueueDialog
          queue={modal.queue}
          onStart={runQueue}
          onRemove={async (key) => setModal({ type: 'queue', queue: await api.invoke('queue:remove', key) })}
          onClear={async () => {
            await api.invoke('queue:clear');
            setModal({ type: 'queue', queue: null });
          }}
          onClose={() => setModal(null)}
        />
      )}
      {modal?.type === 'outside' && <OutsideDialog programs={modal.programs} onScan={scanRemoved} onClose={() => setModal(null)} />}
      {modal?.type === 'trials' && (
        <TrialsDialog
          trials={modal.trials}
          onNew={newTrial}
          onTryOver={tryOver}
          onKeep={async (t) => {
            if (!(await api.invoke('dialog:confirm', { confirmId: 'keepTrial', message: `Keep ${t.name}?`, detail: 'The trial ends and its snapshot is deleted. The program stays installed; you can still uninstall it normally later.' }))) return;
            await api.invoke('trials:finish', t.id);
            openTrials();
          }}
          onClose={() => setModal(null)}
        />
      )}
      {modal?.type === 'diskmap' && (
        <DiskMapDialog
          data={modal.data}
          onAnalyze={(key) => {
            const p = desktopCache.current.find((x) => x.key === key);
            setModal(null);
            if (p) scanFor(p, `Analysis – ${p.name}`, (items) => `${items.length} files, folders and registry entries are associated with ${p.name}.`);
          }}
          onClose={() => setModal(null)}
        />
      )}
      {modal?.type === 'regSearch' && (
        <PromptDialog
          title={tx("Search Registry")}
          heading={tx("Find registry keys named after something, and values that mention it, in the software part of the registry.")}
          label={tx("Search for")}
          placeholder={tx("e.g. a program or publisher name")}
          action="Search"
          note={tx("Results start unselected and go through the same protection rules as leftovers; anything removed is backed up first.")}
          onSubmit={searchRegistry}
          onClose={() => setModal(null)}
        />
      )}
      {modal?.type === 'startupAlert' && (
        <StartupAlertDialog
          entries={modal.entries}
          onAllow={async (list) => {
            await api.invoke('startup:accept', list);
            const left = modal.entries.filter((e) => !list.some((x) => x.id === e.id));
            setModal(left.length ? { type: 'startupAlert', entries: left } : null);
          }}
          onDisable={async (e) => {
            try {
              await api.invoke('startup:set', { entry: e, enable: false });
              await api.invoke('startup:accept', [e]);
              const left = modal.entries.filter((x) => x.id !== e.id);
              setModal(left.length ? { type: 'startupAlert', entries: left } : null);
              setNotice({ tone: 'ok', text: tx("\"{p0}\" no longer starts with Windows. Turn it back on in Startup or Services.", { p0: (e.name) }) });
            } catch (err) {
              setError(err.message);
            }
          }}
          onClose={() => setModal(null)}
        />
      )}
      {modal?.type === 'browsers' && (
        <BrowsersDialog
          {...modal}
          onRemove={async (list) => {
            if (!list.length) return;
            const items = list.flatMap((e) => e.removable);
            const owners = desktopCache.current
              .filter((p) => items.some((i) => (i.kind === 'dir' || i.kind === 'file') && p.location && i.path.toLowerCase().startsWith(String(p.location).replace(/\\+$/, '').toLowerCase() + '\\')))
              .map((p) => p.key);
            setModal(null);
            await removeWithBackup(`Browser extensions (${list.map((e) => e.name).join(', ')})`, items, null, owners);
          }}
          onClose={() => setModal(null)}
        />
      )}
      {modal?.type === 'migratePc' && <MigratePcDialog programs={desktopCache.current} onSave={migratePc} onClose={() => setModal(null)} />}
      {modal?.type === 'restoreFolder' && (
        <FolderRestoreDialog
          {...modal}
          onRestore={async (list) => {
            const results = await restorePackages(list);
            setModal({ type: 'results', title: tx("Restore Report"), results, note: tx("Each restore can be undone from Tools › Change History.") });
          }}
          onClose={() => setModal(null)}
        />
      )}
      {modal?.type === 'sync' && (
        <SyncDialog
          settings={modal.settings}
          programs={desktopCache.current}
          onPickFolder={() => api.invoke('transfer:pickFolder', 'Choose the shared folder for settings sync')}
          onSave={async (s) => {
            await api.invoke('settings:set', s);
            setModal(null);
            setNotice({ tone: 'ok', text: tx("Settings sync saved.") });
          }}
          onPush={syncPush}
          onPull={syncPull}
          onClose={() => setModal(null)}
        />
      )}
      {modal?.type === 'portable' && (
        <PortableDialog
          apps={modal.apps}
          folders={modal.folders}
          updates={modal.updates}
          checking={modal.checking}
          onRegister={async (a) => {
            try {
              await api.invoke('portable:register', a);
              setNotice({ tone: 'ok', text: tx("{p0} is now in the program list.", { p0: (a.name) }) });
              load();
              openPortable();
            } catch (e) {
              setError(e.message);
            }
          }}
          onUnregister={async (a) => {
            const p = desktopCache.current.find((x) => x.portable && String(x.location).toLowerCase() === a.folder.toLowerCase());
            if (p) await api.invoke('portable:unregister', p.key.replace(/^HKCU/, 'HKEY_CURRENT_USER')).catch((e) => setError(e.message));
            load();
            openPortable();
          }}
          onAddFolder={async () => {
            const f = await api.invoke('transfer:pickFolder', 'Choose the folder that holds your portable apps');
            if (!f) return;
            await api.invoke('portable:addFolder', f);
            openPortable();
          }}
          onRemoveFolder={async (f) => {
            await api.invoke('portable:removeFolder', f);
            openPortable();
          }}
          onCheckUpdates={async () => {
            const apps = modal.apps;
            setModal((m) => ({ ...m, checking: true }));
            try {
              const updates = await api.invoke('portable:checkUpdates', apps.map((a) => ({ folder: a.folder, name: a.name, version: a.version })));
              setModal((m) => (m?.type === 'portable' ? { ...m, updates, checking: false } : m));
            } catch (e) {
              setModal((m) => (m?.type === 'portable' ? { ...m, checking: false } : m));
              setError(e.message);
            }
          }}
          onOpenUrl={(url) => /^https?:\/\//i.test(url) && api.invoke('open:url', url)}
          onClose={() => setModal(null)}
        />
      )}
      {modal?.type === 'programDetail' && (
        <ProgramDetailDialog
          program={modal.program}
          insight={modal.insight}
          sizes={modal.sizes}
          onClose={() => setModal(null)}
        />
      )}
      {modal?.type === 'trustedPublishers' && (
        <TrustedPublishersDialog
          publishers={modal.publishers}
          onClose={() => setModal(null)}
        />
      )}
      {modal?.type === 'updateCheck' && (
        <UpdateCheckDialog
          enabled={modal.enabled}
          lastCheck={modal.lastCheck}
          onClose={() => setModal(null)}
        />
      )}
      {modal?.type === 'ctxmenu' && (
        <ContextMenuDialog
          entries={modal.entries}
          admin={admin}
          onToggle={async (e) => {
            if (e.admin && admin === false) return setError(tx("\"{p0}\" needs administrator rights. Use File › Restart as Administrator.", { p0: (e.name) }));
            if (e.enabled && e.windows && !(await api.invoke('dialog:confirm', { confirmId: 'turnOffCtxMenu', message: `Turn off "${e.name}"?`, detail: 'This entry is part of Windows or a Microsoft product (such as the virus scan entry). Turning it off is reversible.' }))) return;
            try {
              const now = await api.invoke('ctxmenu:set', { entry: e, enable: !e.enabled });
              setModal((m) => m?.type === 'ctxmenu' ? { ...m, entries: m.entries.map((x) => (x.id === now.id ? now : x)) } : m);
            } catch (err) {
              setError(err.message);
            }
          }}
          onRestartExplorer={() => api.invoke('debloat:restartExplorer').catch((e) => setError(e.message))}
          onClose={() => setModal(null)}
        />
      )}
      {modal?.type === 'report' && (
        <ReportDialog
          onMake={async (month) => {
            setModal(null);
            try {
              const html = await api.invoke('report:monthly', { month, programs: desktopCache.current, insight });
              await api.invoke('export:html', { title: 'Save Monthly Report', fileName: `purgeon-report-${month}.html`, html });
            } catch (e) {
              setError(e.message);
            }
          }}
          onClose={() => setModal(null)}
        />
      )}
      {palette && (
        <CommandPalette
          commands={[
            ...MENUS.flatMap(([menuLabel, entries]) => flattenMenuEntries(entries).map(([action, label, accel]) => ({ id: `${menuLabel}|${action}|${tx(label)}`, text: `${label.replace(/\.\.\.$/, '')} (${menuLabel})`, hint: accel, action }))),
            ...desktopCache.current.map((p) => ({ id: `p|${p.key}`, text: `Program: ${p.name}`, program: p })),
          ]}
          onRun={(c) => {
            setPalette(false);
            if (c.program) {
              setView('desktop');
              setFilter('');
              setSelected(c.program.key);
              setMarked(new Set([c.program.key]));
              setTimeout(() => listRef.current?.querySelector('.row.focused')?.scrollIntoView({ block: 'center' }), 300);
            } else setTimeout(() => dispatch(c.action), 0);
          }}
          onClose={() => setPalette(false)}
        />
      )}
      {closeAsk && <CloseDialog onAnswer={answerClose} />}
      {modal?.type === 'analysis' && (
        <AnalysisDialog
          program={modal.program}
          data={modal.data}
          insight={insight[modal.program.key]}
          onLeftovers={() => {
            const p = modal.program;
            setModal(null);
            setTimeout(() => actions.analyze(p), 0);
          }}
          onUninstall={() => {
            const p = modal.program;
            setModal(null);
            setTimeout(() => actions.uninstall(p), 0);
          }}
          onClose={() => setModal(null)}
        />
      )}
      {modal?.type === 'installerFound' && (
        <InstallerFoundDialog
          installer={modal.installer}
          onMonitor={() => monitorDetected(modal.installer)}
          onStop={() => {
            setModal(null);
            dispatch('toggleDetect');
          }}
          onClose={() => setModal(null)}
        />
      )}
      {modal?.type === 'updates' && <UpdatesDialog onUpdate={runUpdates} onClose={() => setModal(null)} />}
      {modal?.type === 'maintenance' && (
        <MaintenanceDialog
          {...modal}
          onPreview={(m) => api.invoke('maintenance:preview', m)}
          onSave={async (m) => {
            setModal(null);
            try {
              const st = await api.invoke('maintenance:apply', m);
              setNotice({ tone: 'ok', text: st.registered ? tx("Weekly maintenance scheduled: {p0} at {p1}.", { p0: (m.day), p1: (m.time) }) : tx("Scheduled maintenance is off.") });
            } catch (e) {
              setError(/access is denied|0x80070005/i.test(e.message) ? tx("Scheduling needs administrator rights. Use File › Restart as Administrator.") : e.message);
            }
          }}
          onRunNow={async () => {
            setModal(null);
            setBusy(tx("Running maintenance…"));
            try {
              const out = await api.invoke('maintenance:runNow');
              setModal({
                type: 'results',
                title: tx("Maintenance Report"),
                results: out.results || [],
                note: `${tx("Saved to {p0}", { p0: (out.report) })}\n${out.lines.slice(2).join('\n')}`,
              });
            } catch (e) {
              setError(e.message);
            } finally {
              setBusy('');
            }
          }}
          onClose={() => setModal(null)}
        />
      )}
      {modal?.type === 'backupProgram' && <ProgramBackupDialog {...modal} onSave={(items, contents) => saveProgramBackup(modal.program, items, contents)} onClose={() => setModal(null)} />}
      {modal?.type === 'restoreProgram' && <ProgramRestoreDialog backup={modal.backup} onRestore={(numbers) => runProgramRestore(modal.backup, numbers)} onClose={() => setModal(null)} />}
      {modal?.type === 'takeSnapshot' && <TakeSnapshotDialog onTake={takeSnapshot} onClose={() => setModal(null)} />}
      {modal?.type === 'compare' && (
        <ComparisonDialog
          {...modal}
          onClose={() => setModal(null)}
          onExport={async (all) => api.invoke('export:html', { title: 'Export Comparison', fileName: 'snapshot-comparison.html', html: (await import('./snapshots.jsx')).comparisonHtml(all, modal.beforeName, modal.afterName) })}
          onDryRun={async (chosen) => {
            const items = await api.invoke('snapshots:cleanupItems', { before: modal.comparison.beforeId, selected: chosen });
            return (await api.invoke('backups:plan', { items, owners: [] })).results;
          }}
          onExportPlan={(results) => api.invoke('export:html', { title: 'Export Dry Run', fileName: 'dry-run.html', html: planHtml(`Cleanup since ${modal.beforeName}`, results) })}
          onCleanup={(chosen) => {
            setModal(null);
            cleanupComparison(modal.comparison, modal.beforeName, chosen);
          }}
        />
      )}
      {modal?.type === 'monitor' && (
        <MonitorWizard
          resume={modal.resume}
          onClose={() => setModal(null)}
          onRecorded={(rec) => {
            setModal({ type: 'properties', program: rec });
            setView('monitored');
            load('monitored');
          }}
        />
      )}
    </div>
  );
}
