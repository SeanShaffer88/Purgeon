# Purgeon — Features

Purgeon is a Windows uninstaller that removes a program and then finds the files, folders, registry keys, startup entries and services it left behind. Supported cleanup changes retain recovery records where possible. Cleanup stops if recovery information cannot be saved; its pending backup and uncertain operation are retained for review before more items are removed. Undo depends on the operation, an intact backup, and (for recycled files) continued Recycle Bin availability; irreversible actions and uncertain outcomes need separate review.

It runs on Windows 10 and 11 (64-bit). The full app is a **4.0 MB** executable in a **1.5 MB** installer, built with Tauri and React on Windows' built-in WebView2.

## Core uninstall and leftovers

**Uninstall** — Purgeon runs the program's own uninstaller and waits for it to finish, including Inno Setup and NSIS uninstallers that relaunch themselves from `%TEMP%`. It recognises Windows Installer, Inno Setup, NSIS, WiX bundle and InstallShield installers.

**Installer records** — before uninstalling, Purgeon reads the exact list of files and settings the installer recorded (the Windows Installer package cache, or the Inno Setup uninstall log). Anything listed that is left behind is offered with a 95–100% match score.

**Silent uninstall** — Windows Installer, Inno Setup, NSIS and WiX uninstallers run without their windows when "Silent Uninstall When Possible" is on. Unknown uninstallers are never given guessed switches.

**Leftover scan** — after uninstalling, Purgeon scans:
- the install folder;
- folders named after the program or its publisher in Program Files, ProgramData and AppData;
- Start Menu and desktop shortcuts;
- `Software` registry keys, App Paths and startup Run entries;
- services, scheduled tasks and firewall rules;
- Explorer right-click entries, shell extensions, file types and URL handlers;
- data and cache folders named after the program's own executables.

**Choosing what to remove** — every item gets a match score from 0 to 100%. Items scoring 70% or more start ticked; weaker guesses start unticked, and name-only matches and unattributed snapshot changes start unticked too. Publisher folders count only when named exactly after the publisher, so removing one Google program never offers another's folders. Above the list, an **impact summary** follows your ticks: how many files or folders, registry entries and other items are selected, about how much space removing them frees (the removal backup's own size forecast), and a warning when the selection includes a service, scheduled task or driver that may need a restart to finish removing.

**Force** (`Shift+Del`) handles programs whose uninstaller is broken or missing. **Rescue Broken Uninstall** reinstalls the program through winget over the existing copy, then uninstalls it normally. **Analyze Leftovers** (`Ctrl+L`) shows what belongs to a program without uninstalling it.

**Dependency warnings** — Purgeon warns before removing a shared runtime (Visual C++, .NET, Java, DirectX), a hardware driver, or a program that other installed programs registered a need for.

## Batch uninstall and uninstall queue

**Batch uninstall** — select several programs with `Ctrl+click`, `Shift+click`, `Shift+arrows` or `Ctrl+A`, then press `Del`. Each uninstaller runs in turn. Afterwards one combined leftover list shows every program's items, grouped by program. **Stop After This One** cancels the rest of the batch.

**Uninstall queue** — programs uninstall one after another, silently where possible, so you don't have to watch. If an uninstaller needs a restart, the queue is saved and Purgeon resumes after you sign back in. All leftovers are reviewed together at the end.

## Installation monitor and disposable test installs

**Monitor an installation** (`Ctrl+M`) — takes a snapshot before, runs your installer, takes a snapshot after, and records detected changes in supported file, folder, registry and service locations. Live tracking with Windows Event Tracing follows the installer and its child processes when running as administrator; capture completeness is not guaranteed.

**Monitored Programs** (`Ctrl+3`) — lists recordings and compares them against a fresh snapshot before removal. Known program matches and unattributed snapshot changes remain distinct; unattributed changes start unticked for review. Capture cannot attribute every external or unsupported change to the installer.

**Detecting installations** — with the setup monitor on (it is off by default; Settings › Active monitoring), while Purgeon runs (including from the tray), it notices installers starting and offers to record them. **Monitor It** takes the "before" snapshot while the installer waits on its first page, then you install as usual and click **Installation Finished**.

**Disposable test install** — runs an installer and retains before/after snapshot evidence for review and supported recovery:
- `--monitor test-install-start --installer setup.exe` — takes the before snapshot and launches the installer.
- `--monitor test-install-finish` — compares before/after and classifies for portable suitability.
- `--monitor revert-test-install` — reviews captured changes for removal using supported backup and recovery operations. External, unattributed or unsupported changes can remain; recovery cannot guarantee the system returns exactly to its earlier state.

Captured changes can be reviewed for supported recovery. A disposable test install is snapshot-based capture and recovery, not system isolation.

## Portable apps and heuristic assessment

**Portable apps** — finds programs that run from a folder without being installed, remembers your own portable-app folders, and checks for updates through winget.

**Heuristic portable suitability assessment** — `classifyForPortable()` checks captured items for:
- services — not portable (system-wide);
- drivers (.sys) — not portable (kernel-level);
- scheduled tasks — not portable (run outside the app folder);
- licensing/activation data — not portable (machine-tied);
- files outside the app folder — not self-contained;
- App Paths registry keys — allowed (not licensing).

The assessment reports reasons for exclusions; it does not prove runtime portability.

## Trial installs

Try a program and review and undo its recorded changes where recovery data is available — a snapshot is taken, the installer runs, and you use the program as long as you like. **Try Over** removes everything added since the snapshot, including what the program created during the trial, and puts changed settings back. **Keep It** ends the trial and keeps the program installed.

## Advanced Tools

Tools › Advanced Tools holds the powerful tools, deliberately kept out of the main window:

- **Recovery Packages**: review dated Restore Readiness evidence for each backup entry. The checks cover the manifest seal, stored export hashes, matching native task journals and observed Recycle Bin paths where available. Recovery reports distinguish the operation result from supported Windows readback. Permissions, destination contents and later changes can still affect recovery.
- **Duplicate Files**: files with identical contents under a folder you pick — grouped by exact size, then confirmed by SHA-256. A review tool: nothing is ticked for you, at least one copy of each file is always kept, and removed copies go to the Recycle Bin. Protected locations are not scanned.
- **Duplicate Programs**: the same program installed more than once (names compared with version numbers and edition words removed) — different versions side by side, or the same version in two places. Review only; uninstall from the main list.
- **Duplicate entries**: installed entries that share the exact same name, version and location are tagged "duplicate entry" in the main list — two listings for one install, where one is usually stale. Remove the stale listing with Remove Entry…; the program itself is not uninstalled.
- **Old versions**: when a newer copy of a program is installed beside an older one, the older copy is tagged "old version" in the main list, naming the newer version; Duplicate Programs shows both together.
- **Purgeon Health** (in System Tools): a health check for Purgeon itself — settings file, data folder, removal backups, monitoring records, command log, the startup and setup monitor states, the Background Monitoring and Weekly Maintenance Windows tasks (present, matching their settings, last run and result), and the update checker — when update checks are on it runs the real check, so "reachable" means GitHub answered. Each line is Pass / Warning / Fail with the evidence. Nothing is repaired.
- **Shared Components**: the shared runtimes, shared install folders and shared files Purgeon keeps during removals.
- **Secure Erase**: overwrites files (zeros, random data, or three passes)
- **Games**: the games Steam, Epic and GOG report
- **Relationship Graph**: each program's connections — the services, scheduled tasks and startup entries that run its files, the installed programs that depend on it, and the shared files in its folder — plus an orphans list: entries pointing at files that no longer exist. Orphaned services and tasks can be removed from the window through the standard backed-up removal; startup entries are listed but turned off in Startup & Services instead, since a startup entry is one value inside a shared registry key. — Steam library files, Epic manifests and GOG registry entries — with each game's folder size and a total. A game whose files are already gone can have its leftover launcher entry cleaned up; the cleanup uses the standard backed-up removal, so it can be undone from the Archive. The program list also gains a Games built-in group (launcher install folders). and then deletes them so they cannot be undeleted. Files only — folders are expanded first, links and protected Windows locations are refused, and there is no backup or undo by design: the list is reviewed and the erase confirmed every time, with the SSD limitation stated in the window. Shared files come from the SharedDLLs counts Windows itself maintains; where Windows records how many programs use a file but not which ones, the window says so instead of guessing.

## Snapshots

**Snapshots** (`Ctrl+7`) — named records of Program Files, ProgramData, AppData, Start Menu and desktops, and the software and services parts of the registry. Temporary files and caches are left out. Depths: Quick, Standard, Deep.

**Timeline comparison** — click one snapshot, then Ctrl+click a second to compare them, or compare one with **Now**. A comparison shows what was added, removed and changed, with old and new registry values side by side. Filter by files or registry, search, export to HTML.

**Clean Up Selected** — removes added items and puts changed or removed registry values and keys back. Supported items retain recovery metadata; changed file contents are not captured, and Recycle Bin recovery is conditional. **Dry Run** shows the proposed operation.

## Change timeline

**Timeline** (`Ctrl+T`) — joins installs and updates Windows recorded, monitored installs, trials and snapshots, removals (including programs removed outside Purgeon), and everything in Change History, newest first.

## Analyze a program

**Analyze** (`Ctrl+I`) — one read-only report: removal verdict (own uninstaller, silent or Force), whether it is running, whether other programs need it, signature status, whether it has gone unused for half a year, architecture, disk space (install folder plus data folders), last-used date from Prefetch, how it was installed, and what it hooks into Windows with counts per category.

## What grew?

**What grew?** — a mode in the Disk Usage view. Pick an older and a newer snapshot file made by PurgeonDiskGrowth. The view ranks the folders by growth and shows the size before, the size after, and the change for each one. Both scans must be complete and must cover the same folder. An incomplete scan is never ranked. The view only reads the files. It deletes nothing.

## Disk space map

**Disk Space Map** — draws each program as a block sized by its install folder plus data folders named after it in ProgramData and AppData. Click a block to see its biggest folders, then open Analyze Leftovers.

## Program migration and settings sync

**Packaging** — right-click a program and choose **Migrate / Back Up Program** to pack it into one `.swpkg` file:
- **Program and my settings** — everything, to carry on where you left off;
- **Program only** — a clean copy without settings, history or sign-ins;
- **My settings only** — for a PC where the program is already installed.

Items are marked as part of the program (install folders, shortcuts, machine-wide settings, uninstall entry) or as your settings (AppData, documents, per-user registry). Nothing on this PC changes.

**Whole PC** — `File › Migrate This PC` packs chosen programs into one folder, one package each, plus a winget list of all programs. `File › Restore Programs From Folder` restores packages on another PC.

**Settings sync** — `File › Settings Sync` keeps chosen programs' settings the same on your PCs through a shared folder such as OneDrive. **Send My Settings** saves there; **Get Settings** brings in newer ones. Settings being replaced go to the Recycle Bin first and can be undone.

**Undo a program restore** — new restores save a versioned per-item plan with the imported file identity/content or raw registry fingerprint and bound original recovery evidence. Undo holds an exclusive native journal lease, saves intent before each phase, verifies the result and saves completion before moving on. Conflicts, failed writes and uncertain outcomes stop later items. Retrying reads durable progress, reconciles only proven phase outcomes and leaves completed items untouched, including newer user edits at completed paths. Settings replacements still restore the exact original native Recycle Bin receipt rather than the newest same-path entry. Imported files/directories are moved without overwrite to a same-volume `.purgeon-undo-<restore id>-<item ordinal>` sibling and retained for recovery; no automatic staging cleanup is performed. Regular-file staging holds its matching handle against writers; Windows directory staging requires releasing child handles before the root rename, so concurrent child changes can require manual recovery after post-move verification. Registry fingerprint guards/readback narrow races but are not atomic against external registry writers. Before any undo mutation, every unfinished key recovery export is pinned under its journal lease and its native-held decoded text is scope/evidence validated. A native-owned UTF-16LE image preserves those exact Unicode contents; original/image files and their ancestors stay pinned against writes and replacement through the fixed System32 reg.exe /reg:64 importer's confirmed exit. There is no path-based undo-import fallback. Unknown child termination retains the child/job, pins and journal lock until native reaping proves exit, including reaper-start failure; normal release cleans only identity-owned images. Pin/lease retention is a live-process guarantee; abrupt application termination does not prove the importer has already exited. Per-lease pin limits are 64 exports/64 MiB combined source-image bytes, with an 8 MiB source limit. Missing, changed, overlapping, unsupported or legacy journals without trustworthy expected state require manual review before undo mutation. Snapshot/extraction bounds are 10,000 nodes including the selected root/implicit directories, 512 MiB and depth 64 per item; native hashing has a 30-second budget. These local records are not authenticated native authority. Scratch/fake tests cover progress, conflicts, crash windows and exact identity; live Recycle Bin/registry integration remains unverified.

## Uninstall Archive

**Uninstall Archive** (`Ctrl+9`) — keeps a record of every program removed: when, how (uninstalled, force removed, Store app) and its removal backups. Right-click an entry to reinstall with winget, open its website, or put back removed leftovers.

## Who owns this?

**Tools › Who Owns This** — tells you which installed program a file, folder or registry key belongs to, and how sure it is. It checks install folders, uninstall entries, monitored installations, and names along the path. Windows' and hardware vendors' shared folders are recognised.

## Orphaned leftovers and registry search

**Find Orphaned Leftovers** — looks for folders, registry keys and services of programs no longer installed. Nothing is pre-selected. Windows' own folders, anything an installed program uses, anything used in the last 30 days, game saves in `AppData\LocalLow`, AppData folders (possibly settings/saved games), and folders containing programs (possibly portable) are excluded or flagged.

**Dry Run** — shows exactly what a removal would do, item by item, without changing anything. In the results of a removal or a dry run, a failed item also gets a plain **next step** matched to why it failed (a file in use, permission refused, already gone, kept on purpose) — and no suggestion at all when the wording matches nothing known.

**Search Registry** — finds registry keys named after a word, and values mentioning it, in the Software branches of your user and the machine. Results follow the same protection rules, start unticked, and are backed up before removal.

## Program updates

**Program Updates** — lists newer versions available through winget and updates the ones you choose, silently, one after another, with a restore point offered first.

**Export Program List** — saves your programs as a winget list. On a new PC, `winget import -i <file>` installs them all.

## Portable apps (registration)

**Portable Apps** — finds programs that run from a folder without being installed, so Windows doesn't list them. Looks in Program Files, `C:\PortableApps`, `C:\Tools`, `C:\Apps` and the same names in your user folder.

**Your own folders** — `Add a Folder` remembers a folder holding your portable apps, such as `D:\PortableApps`, and looks at it every time.

**Updates** — `Check for Updates` looks each app up in winget's catalogue and shows up to date, newer version available, or not in winget.

**Register** — adds one to the program list with its icon through a per-user uninstall entry marked as Purgeon's. It then gets groups, leftover scans and clean removal like any installed program. **Unregister** removes only that entry.

## Cleaner

**Cleaner** (`Ctrl+8`) — finds files Windows and programs recreate when needed, with sizes:
- temporary files (yours and Windows'), keeping anything used in the last day;
- crash dumps and Windows error reports;
- Explorer thumbnail cache and DirectX shader caches;
- downloaded Windows Update files and the Delivery Optimization cache;
- data folders of Microsoft Store apps no longer installed.

**Privacy traces** — offered too, but never selected for you: recent-files list, jump lists, icon cache. Only shortcuts and caches are removed, never the files they point to.

**Windows clean-up** — uses Windows' own tools for outdated WinSxS libraries, Windows.old, Windows Update clean-up, demo content, older system restore points (newest always kept). Permanent, never selected for you, needs administrator rights, own confirmation.

**How cleaning works** — cleaned items go to the Recycle Bin, files in use are skipped, the registry is never touched, only the contents of known folders are cleaned.

## Browser clean-up

**Browser Clean-up** — lists extensions, search engine and home page of Chrome, Edge, Brave and Firefox. Each extension also shows its author and what it can access (permissions and reachable sites), read from its manifest when it states them. Extensions a program added on its own (through the registry or into Firefox's shared folders) are flagged and can be removed with a backup. Extensions you added yourself are listed for reference only. Nothing is changed while the browser is running. The same window carries **cookie rules per site**: Blocked and Allowed lists combine Chrome and Edge policies, which may already differ. Changes made here apply to both browsers across their profiles; unrelated existing differences are preserved. Adding a block warns that it signs you out of that site. Firefox is not covered. The same listing and removal are available headlessly: `Purgeon --browsers list [--json]` and `Purgeon --browsers remove <browser> <extension-id>...` (program-added extensions only, with a backup, and never while that browser is running).

## Startup & Services

**Startup & Services** (`Ctrl+6`) — everything that runs without you starting it:
- Run entries and Startup-folder shortcuts;
- scheduled tasks outside Windows' own `\Microsoft\` folder;
- third-party services that start automatically;
- programs allowed incoming connections through the firewall.

For each entry: publisher, command, program it belongs to, digital signature, updater status, and seconds Windows measured adding to start-up.

**Turning an entry off never deletes it** — Run entries use Windows' own switch, tasks are disabled, services are set from Automatic to Manual with the original mode remembered. Microsoft entries are tagged **Windows** and ask before being turned off.

**Trust check** — entries worth a second look are tagged: running from a temporary/download/oddly-named user folder, unsigned, or added recently.

**New-entry alerts** — when a program adds itself to startup, Purgeon tells you with a Windows notification and offers Allow or Turn Off.

## Processes and resource alerts

**Processes** — a live view of everything running: processor, memory and system-disk meters with rolling graphs, and a list of processes with each one's processor and memory use and its priority. Select one to **End** it (with a confirmation — unsaved work in it is lost), **Suspend** it (frozen where it stands) and **Resume** it, change its **Priority** (Idle to High; Realtime is never offered because it can starve the mouse and keyboard), or choose which **processor cores** it may run on. Windows' critical processes and Purgeon itself are protected in the backend: their buttons are disabled and the backend refuses the action too. Actions are recorded in Change History, with an undo where one exists (a priority change can be put back; ending a process cannot).

**Resource alerts** — while Purgeon runs, including minimized to the tray, it checks once a minute and warns you once per condition when the processor or memory stays over the level you set, or the system disk's free space drops below it, until things calm down. Levels live in the Processes view; 0 turns an alert off. Alerts cannot run while Purgeon is closed.

## System Tools

Tools › System Tools holds a second set of windows beside Advanced Tools, kept out of the main window:

**Power Options** — the PC's power plans (the one in use is badged Active) with one-click switching; screen-off, sleep and hibernate timings for On battery and Plugged in; the battery-saver turn-on level; whether scheduled work may wake the PC; and whether idle USB devices are powered down. Everything goes through Windows' own powercfg, every change lands in Change History, and every change there has an undo that restores the previous value.

**Scheduled Tasks** — paged native inventory includes state, author, last/next run and result. Unsupported, foreign, elevated or known interpreter tasks remain read-only with a reason; supported actions require a current-user least-privilege native EXE identity. Run now acknowledges a start request, Stop targets captured running instances, and Windows tasks are never deleted. Delete requires disabled/nonrunning state and a private native definition/permissions backup. Journal recovery recreates a deleted task disabled without overwriting a replacement; enabling is separately reviewed. New sign-in/daily/weekly tasks require the native EXE picker and are created disabled. Legacy caller XML/name recovery is refused. Native uncertainty retains evidence and blocks further changes. These source paths have isolated fake tests; live Scheduler/UAC/recovery behavior remains unverified.

**Health Check** — a plain-words once-over with Pass / Warning / Fail / Couldn't check per line: drive health and free space, system-file integrity (quick store check, or a full verification that takes a few minutes), a restore point no older than 30 days, waiting Windows updates, program crashes in the last week, startup load, and battery wear. Nothing is repaired — each line names the tool that fixes it. The run can be cancelled between checks, the report can be saved as a text file, and the check can be added to the Weekly Maintenance run.

**Event Logs** — every Windows event log, searchable, with record counts and sizes. Any log can be saved to an .evtx file; clearing one always saves a copy first into Purgeon's log-backups folder and keeps it (the copy is the only way back); recording can be turned off and on. The Security log is view-and-save only — never cleared, never turned off — and that guard is in the backend too.

**Boot Options** — Normal start, persistent Safe Mode, or persistent Safe Mode with networking, the boot-menu wait in seconds, and Windows loaders listed read-only. Nothing here restarts the PC. An optional restore point is offered before a start-mode change; it is not a BCD backup. A native confirmation names the exact current loader and previous/target setting. Specialist or alternate-shell start modes are refused. Reading BCD may request a read-only native administrator helper; cancelling leaves settings unchanged. An absent timeout means indefinite waiting, not an assumed 30 seconds.

Boot mutations use closed native requests and fixed structured Windows BCD provider operations. Original element presence and values are recorded in protected machine journals before any write; success requires readback and a saved completion. Change History undo references that native journal, checks the exact owned poststate, and requires fresh confirmation. Old renderer-only undo records are refused. A failed or uncertain transaction retains its evidence and blocks further Boot changes until reviewed; there is no automatic retry or rollback. Use Windows Recovery to inspect the correct loader if Windows cannot start. The transaction engine is exercised with fake BCD/storage/consent backends and script parsing tests; live BCD, UAC and reboot behavior remain unverified.

**System Restore** — per-drive restore storage: how much space restore points are using and the most they may use (adjustable, including No limit), protection on or off per drive (turning it off deletes that drive's points and asks first, saying there is no undo), the points themselves with their dates, creating a point, and deleting one when it can be matched exactly to its stored copy. The roll-back itself is Windows' job: an Open System Restore button starts its wizard. Windows gives programs no per-drive "protection on" reading, so drives are described by their storage, not a guessed state.

**Native driver package backend** — structured native inventory issues opaque identities only for verified unused, non-inbox, non-boot-critical packages. Device-associated/running packages and unknown safety metadata are refused. Removal first captures and verifies the complete package in protected native storage, records intent, then requests plain package deletion without forcing removal, uninstalling devices or restarting Windows. Success requires fresh absence and saved completion; uncertain results retain evidence and block further driver changes. Change History recovery uses the owned native journal to stage the verified package only, without reinstalling/binding devices. Raw INF deletion is refused. No driver UI or CLI surface was added. Fake APIs and scratch fixtures validate the source paths; live driver-store/export/removal/recovery behavior remains unverified.

## Explorer context menu

**Explorer Context Menu Items** — lists right-click entries programs added to Explorer for files, folders, folder and desktop background, and drives. Windows' own entries are left out. Turn any one off or on; nothing is deleted (uses Windows' own `LegacyDisable` switch or shell-extension blocked list). Changes show in new Explorer windows or everywhere after **Restart Explorer**. Each is in Change History and can be undone.

**Purgeon's own entries** — adds **Uninstall with Purgeon** for shortcuts and programs, and **Who owns this?** for files and folders, for your user only.

## Debloat

**Debloat** (`Ctrl+5`) — 137 safe, reversible tweaks in ten groups: Privacy & telemetry, Start, search & taskbar, Ads & suggestions, Explorer & UI, Windows Update, App Privacy, Settings sync, Microsoft Edge, Performance (Game Mode, game recording, GPU scheduling, power throttling, background apps, visual effects, menu delay — each mapping checked against Microsoft documentation or the Group Policy / Policy CSP references), and Storage & cleanup (Storage Sense, the Settings switch itself). Each is ENABLED or DISABLED; turning one off puts back exactly the previous value. Each says when it takes effect: Applies immediately, Needs Explorer restart, or Needs reboot. No service removal, no app removal, no security features turned off. Machine-wide policies are tagged Admin. A **DNS & encrypted lookups** section at the top chooses, per network adapter, which DNS servers answer name lookups: automatic (whatever the router or network assigns), Cloudflare, Google or Quad9 — and on Windows 11 whether lookups are encrypted (DNS over HTTPS): off, encrypted when possible, or encrypted only. Changes need administrator rights and take a restore point first when that setting is on; automatic always hands the adapter back. Each adapter also has a Nagle's algorithm choice — Windows default, or off (small packets sent immediately, which can shave delay in some online games; most programs see no difference). The same controls are on the command line as `--dns list`, `--dns set`, `--dns reset` and `--dns nagle`.

DNS changes affect the selected adapter's IPv4 configuration and preserve IPv6 settings. Encrypted modes require the Windows DoH commands before any settings change; "encrypted only" configures the chosen IPv4 provider registrations without UDP fallback, rather than guaranteeing that every system lookup is encrypted. DoH registrations are shared across Windows: Purgeon refuses a conflicting change when another adapter uses the same server, and reuses compatible registrations. DNS and Nagle changes stop on errors, verify their result, and attempt to restore the original settings after a synchronous failure. An incomplete rollback is reported for review. This rollback does not provide crash or power-loss recovery. These paths are tested with isolated simulated Windows commands; live adapter changes remain unverified.

## Program groups

**Set Group** (`Ctrl+G`) — right-click programs and file them under a name such as Games, Work or Media. The group shows as a tag. The group list shows one group at a time, or only ungrouped programs, and searching matches group names. Group changes can be undone from Change History.

## Scheduled maintenance, tray and reports

**Scheduled Maintenance** — runs Purgeon once a week through Windows Task Scheduler: takes a Quick snapshot, cleans junk categories you choose to the Recycle Bin, applies backup limits. Never uninstalls anything and never runs permanent Windows clean-ups. Each run writes a short report and appears in Change History.

**Window and tray** (all in the View menu):
- **Always on Top** or the 📌 thumbtack keeps the window in front;
- **Minimize to Tray** hides the window in the notification area;
- **the close button** asks whether to Minimize to Tray or Exit, with a Remember my choice option;
- **Start Minimized to Tray** starts hidden;
- **Start with Windows** starts Purgeon at sign-in through Task Scheduler (runs as administrator without a UAC prompt).

**Tray icon** — left click shows the window; right click opens Show Purgeon, Monitor an Installation, Cleaner, Startup & Services, Program Updates and Exit. Reports finished maintenance runs, available updates, new startup entries and interrupted removals.

**Purgeon updates** — optional checks and portable-copy behavior are unchanged. Installing an update reserves a fresh native temporary file, then native code verifies that same file's SHA-256 and size while holding its identity and ancestor paths through synchronous installer process creation. The launch uses the checked machine executable elevation class, not a per-user association. Expected release metadata still comes from the application's GitHub response; this does not isolate a compromised renderer. Pins end after process creation, so installer lifetime and later extracted payloads are not certified. Failed verification or unconfirmed cleanup may retain the native download for review. Tests use neutral scratch files and fake launches; live installer/UAC behavior remains unverified.

**Monthly Report** (`File › Monthly Report`) — saves an HTML page for a month: programs installed and removed, space freed, startup changes, updates, clean-ups, and programs flagged by the insights.

## Settings window and organization policies

**Settings** (Tools › Settings…, `Ctrl+,`) — every Purgeon option in one standalone window with a category rail: Uninstalling, Appearance, Window & tray, **Active monitoring**, **Startup & exit**, Explorer (Purgeon's right-click entry plus every other program's context-menu items), Backups (limits, and exporting/importing the settings file), Prompts & trust (every confirmation prompt, and trusted publishers), Updates, and Data & logs (the command log). Nothing hides in submenus any more — if it is a setting, it is in this window. Changes apply at once, so the window can stay open while several options are changed.

**Active monitoring, off by default, each half its own switch** — the *setup monitor* watches for installers starting and offers to record them; the *startup monitor* checks every 10 minutes whether a program added itself to startup and tells you when one does. Both are **off** until turned on: in Settings (Active monitoring), in the Tools menu, from the command line (`--setup-monitor on`, `--startup-monitor on`), or on the installer's last screen, which offers a separate unticked box for each. Turning one off never affects the other or the manual tools.

**Organization policies** — an administrator can restrict Purgeon for every user of a PC with DWORD values under `HKLM\SOFTWARE\Policies\Purgeon`: `DisableBatchUninstall` (the uninstall queue refuses new programs), `DisableForceRemove` (Force removals are refused), and `DisableSecureErase` (Secure Erase is refused). A refusal names the policy. Policies in effect are listed in About and by `Purgeon --policy`.

**Monitored installations remember more** — each recording keeps the installer's source path and the product, company, and version stamped in the installer file, plus your own notes (in the recording's Properties) for where the installer came from and the options you chose in it — the parts a recording cannot know by itself.

## Themes and accessibility

- **View** offers Dark terminal theme, Light theme and High Contrast.
- Every menu works from the keyboard: `Alt` plus a menu's underlined letter, arrow keys, `Enter`, `Esc`. Everything with focus shows a clear outline.
- Dialogs, menus, toolbars and lists carry roles and labels for screen readers.
- Skip-to-content link for keyboard users.
- Reduced-motion option respects `prefers-reduced-motion`.
- Font-size scaling in Settings.

## Safety, backups and undo

**Recovery varies by operation:** registry keys exported to `.reg` files, values recorded with type and data; scheduled tasks exported to XML; firewall rules and service definitions saved; files go to the Recycle Bin.

**Undo** — `Tools › Change History` (`Ctrl+H`) lists every change and undoes it with a double-click. `Tools › Backups` (`Ctrl+4`) restores any removal. After a removal, the report has an Undo button.

**Checks before anything is deleted** — Purgeon never offers drive roots, the Windows folder, your profile folder, install roots, or generic folders such as Microsoft or Common Files. It refuses to delete registry keys Windows depends on, Windows' own services, and scheduled tasks under `\Microsoft\`.

**Right before deleting** it checks again, and skips anything another installed program still uses, any file Windows counts as shared, and anything that changed after the scan. If that check can't run, nothing is deleted.

**Dry Run** shows exactly what a removal would do. **Safe Mode** offers only near-certain matches (90%+ confidence) and never services, tasks or firewall rules.

**Restore points** — before an uninstall, a batch or the first Debloat change, the confirmation offers to create one.

**Crash-safe removals** — each item is in the backup before the next one is removed. After a crash or power cut, the next start offers to roll back, finish or leave the removal.

**Fingerprinted backups** — backups are sealed with SHA-256 fingerprints; a changed backup is not restored. Backup Settings limits backups by age or size, always keeping each program's newest.

**Command log** — `Tools › Open Command Log` shows operation identity, duration and outcome for 14 days. Arguments, script bodies, paths and exception text are omitted; recognized system tools retain their names.

## Confirmation management

- **Disable confirmations** — any confirmation prompt can be dismissed with a "Don't show again" checkbox and is added to Settings › Confirmation Prompts.
- **Restore disabled confirmations** — re-enable any previously disabled prompt so it asks again before acting.
- **Confirmation prompts** — each shows what it does and how to undo it.

## Toggle selection

Clicking a program in the list selects it; clicking again deselects it. Works alongside Ctrl+click, Shift+click and Shift+arrows for multi-selection.

## Navigation

- **Back/Forward navigation** — View › Back and View › Forward move through the views you opened (Alt+Left / Alt+Right do the same).
- **View history** — Alt+Left/Right move back and forward through recently opened views.
- **Recent programs** — the last 10 programs you viewed or acted on are listed at the bottom of the View menu; picking one jumps back to it.
- **Command palette** (`Ctrl+K`) — fuzzy-search every command and program; prefix matches score highest.

## Progress feedback

Long operations (batch uninstall, leftover scanning, snapshot comparison) show a progress bar with percentage, items processed (X of Y), elapsed time, and pause/resume or cancel where supported.

## Error recovery

- **Error bar** — shows errors with a Retry button for recoverable failures.
- **Undo toast** — the last removal can be undone within 30 seconds.
- **Auto-retry** — backend calls retry up to 3 times on transient failures (file busy, registry locked, access denied, timeout).
- **Safe Mode** — Tools › Safe Mode turns safe mode on or off (only high-confidence matches are offered while it is on).
- **Batch uninstall pause/resume** — pause a batch uninstall mid-flight and resume later.

## Documentation and help

**Local state recovery** — missing settings, queue and trial files still support first use; other read errors stop changes and preserve the existing files. Damaged settings are replaced with defaults only after a saved copy is read back and verified. Invalid queue/trial data requires recovery instead of being reset. Settings writes reread current data, and ending a trial saves the updated list before attempting snapshot cleanup. These checks preserve local evidence; they do not authenticate it or lock out other processes.

- **Welcome dialog** — 3-step welcome on first launch explaining what Purgeon does, safety guarantees (backups, undo), and guided starting paths; reopen with Help › Welcome Back.
- **First-run tips** — dismissible contextual tips (Ctrl+K, right-click, backups) with action buttons.
- **User Guide** (`Help › User Guide`) — common workflows: uninstall, monitor installation, clean junk, turn off startup entries.
- **Keyboard Shortcuts** (`Help › Keyboard Shortcuts`) — shortcuts organized by group.
- **What's New** — shown when a newer version is available, with a download link to releases.
- **Settings explanations** — plain-language descriptions for every setting in dialogs.
- **Settings export/import** — backup settings to JSON and restore from JSON.

## Command line

```bash
Purgeon --snapshot "Before installing X" [--preset quick|standard|deep]
Purgeon --compare <before> <after|now> [--report file.html|.json|.txt]
Purgeon --list-snapshots
Purgeon --timeline [--json]
Purgeon --history [--json]
Purgeon --archive [--json]
Purgeon --maintenance
Purgeon --monitor "<installer>" [--name "<program name>"]
Purgeon --monitor list [--json]
Purgeon --monitor notes --id <id> [--notes "<text>"]
Purgeon --policy [--json]
Purgeon --duplicates apps [--json]
Purgeon --selfcheck [--json]
Purgeon --setup-monitor on|off
Purgeon --startup-monitor on|off
Purgeon --duplicates scan --folder "<path>" [--json]
Purgeon --duplicates remove "<path>" ["<path>"...]
Purgeon --monitor test-install-start --installer "<path>" [--name "<name>"]
Purgeon --monitor test-install-finish [--name "<name>"]
Purgeon --monitor revert-test-install
Purgeon --autostart on|off
Purgeon --background-scan
Purgeon --restore-point "<description>"
Purgeon --associations [--json]
Purgeon --associations-for "<program>" [--json]
Purgeon --schedule on|off [--scan-leftovers] [--check-startup] [--missed]
Purgeon --startup list|on|off|delayed|notdelayed --id <id>
Purgeon --trusted list|add|remove --name <publisher>
Purgeon --update settings|enable|disable|check|install
Purgeon --sync status|apply|now [--files settings.json]
Purgeon --plugins list|enable|disable|validate <id> [--json]
Purgeon --uninstall "<program name>"
Purgeon --language <code> [--json]
Purgeon --settings [--json]
Purgeon --help
```

**Options:** `--preset` is quick, standard (default) or deep. `--report` saves a comparison as HTML, JSON or plain text depending on extension. Exit code 0 on success, 1 on error.

## Limitations

- Snapshots record to a fixed depth (six levels for Standard, ten for Deep); live tracking covers any depth during monitored installs.
- Snapshots don't store file contents, so changed files are listed but can't be put back.
- Changes made by other programs during monitoring, or between snapshots, are listed too. Review before cleaning up.
- Files can be restored only while still in the Recycle Bin.
- A restored service comes back after a restart.

## Keyboard shortcuts

| Key | Action |
|-----|--------|
| `Del` | Uninstall (all selected programs when several are selected) |
| `Shift+Del` | Force removal |
| `Ctrl+L` | Analyze leftovers |
| `Ctrl+click` / `Shift+click` / `Shift+arrows` / `Ctrl+A` | Select several programs |
| `Alt+Enter` / `Enter` | Properties |
| `Ctrl+F` | Search, or type a command |
| `Ctrl+K` | Command palette |
| `Ctrl+G` | Set group |
| `Ctrl+Q` | Add to the uninstall queue |
| `Ctrl+I` | Analyze the selected program |
| `Ctrl+1` / `Ctrl+2` | Programs / Apps |
| `Ctrl+3` | Monitored Programs |
| `Ctrl+4` | Backups |
| `Ctrl+5` | Debloat |
| `Ctrl+6` | Startup & Services |
| `Ctrl+7` | Snapshots |
| `Ctrl+8` | Cleaner |
| `Ctrl+9` | Uninstall Archive |
| `Ctrl+T` | Change timeline |
| `Alt` + underlined letter | Open a menu |
| `Ctrl+M` | Monitor an installation |
| `Ctrl+H` | Change History |
| `Ctrl++` / `Ctrl+-` / `Ctrl+0` | Zoom in / out / reset |
| `Ctrl+Shift+0` | Disk Usage |
| `Ctrl+S` | Export the list to HTML |
| `F5` | Refresh |

## Roadmap

Planned enhancements are listed in [docs/ROADMAP.md](ROADMAP.md).

## License

[MIT](https://github.com/SeanShaffer88/Purgeon/blob/main/LICENSE)
