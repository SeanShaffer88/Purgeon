<p align="center"><img src="build/icon.png" width="96" alt="Purgeon icon"></p>

<h1 align="center">Purgeon</h1>
<p align="center"><strong>Review and remove unwanted Windows apps and leftovers.</strong></p>
<p align="center">Conservative cleanup previews, backup-aware recovery, and portable or installed use.</p>

<div align="center">

[English](README.md) · [Español](docs/i18n/README.es.md) · [Français](docs/i18n/README.fr.md) · [Deutsch](docs/i18n/README.de.md) · [Italiano](docs/i18n/README.it.md) · [Português (Brasil)](docs/i18n/README.pt-BR.md) · [Polski](docs/i18n/README.pl.md) · [日本語](docs/i18n/README.ja.md) · [简体中文](docs/i18n/README.zh-Hans.md)

[![Release](https://img.shields.io/github/v/release/SeanShaffer88/Purgeon?label=release)](https://github.com/SeanShaffer88/Purgeon/releases/latest) · [![Platform](https://img.shields.io/badge/platform-Windows%20x64-blue)](README.md) · [![License](https://img.shields.io/badge/license-MIT-blue)](LICENSE)

[Setup EXE](https://github.com/SeanShaffer88/Purgeon/releases/download/v1.7.0/Purgeon-Setup-x64.exe) · [PortableApps](https://github.com/SeanShaffer88/Purgeon/releases/download/v1.7.0/PurgeonPortable_1.7.0.paf.exe) · [SHA-256](https://github.com/SeanShaffer88/Purgeon/releases/download/v1.7.0/SHA256SUMS.txt) · [Release notes](https://github.com/SeanShaffer88/Purgeon/releases/tag/v1.7.0)

</div>

Current stable **1.7.0**. Always review **Dry Run** first. Recovery depends on the operation and retained backup or recycled file; not every change can be undone. Release executables request administrator rights, require WebView2 and are currently unsigned. If upgrading from SweepUninstall, follow the [existing migration instructions](#download) and preserve shared data.

The linked localized quick guides are machine-assisted and await native-language review. The English documentation remains the detailed reference; translated documentation does not promise a localized application interface.

Uninstall Windows apps and review the files and settings they leave behind. Undo is available for supported changes.

**On this page:** [Start here](#start-here) · [Screenshots](#screenshots) · [Guide](#help-and-reference)

## Start here

Choose Windows x64 setup or PortableApps. Preview removals first. Recovery depends on the action and on whether its backup or recycled file is still available.

[Downloads](https://github.com/SeanShaffer88/Purgeon/releases)


**First safe step:** Review a proposed cleanup with **Dry Run** before allowing any removal.

## Download

Get published versions from [Releases](https://github.com/SeanShaffer88/Purgeon/releases/latest).
Releases from v1.0.4 on use the two files below. Earlier releases retain their
original files. Purgeon is 64-bit only: it needs 64-bit Windows 10 or 11.

- **`Purgeon-Setup-x64.exe`** is the native x64 installer. It installs for all
  users, with a Start Menu shortcut. Its last page offers to start Purgeon with
  Windows (unticked). Silent installation uses `/S`; an optional
  `/D=C:\Your Folder` must be last and unquoted.
- **`PurgeonPortable_1.7.0.paf.exe`** is the portable package
  (PortableApps.com format). Run it and it places Purgeon in a folder you
  choose; start it with `PurgeonPortable.exe` there. Settings, backups and
  WebView2 data live in the package's `Data` folder, travel with the folder,
  and are kept when a newer package replaces the program files.

**Upgrading from SweepUninstall:** Purgeon is the same program under a new name.
- Your settings, backups, snapshots, groups and Change History carry over: Purgeon uses the same data folder.
- The installer puts Purgeon in its own `Program Files\Purgeon` folder. Afterwards, uninstall SweepUninstall from Windows Settings and leave **Delete the application data** unticked, because that folder is now Purgeon's.
- A portable copy keeps using its `SweepUninstall Data` folder until you rename it to `Purgeon Data`.
- Scheduled maintenance and Start with Windows tasks from SweepUninstall are replaced the next time you save those options.

**Requirements and notes:**
- **Administrator rights:** release executables ask for them when they start. Removing programs installed for all users, creating restore points, machine-wide tweaks and live install tracking need them. Development and default test builds run with the caller's existing rights.
- **WebView2:** Microsoft Edge WebView2 must be installed. Setup packages include its bootstrapper, which downloads the runtime if missing; that step needs internet access. Portable copies require an existing runtime.
- **Platform coverage:** Windows 10/11 x64 is the existing target. Native ARM64 builds are not included; Windows 11 has no x86 edition.
- **Lightweight:** while idle, Purgeon uses about 125–135 MB of memory, counting WebView2's helper processes.
- **SmartScreen:** the exes are not code-signed yet, so Windows SmartScreen may show "Windows protected your PC". Verify the release source and SHA-256 value before deciding whether to run an unsigned executable.

## Screenshots

Previously published screenshots illustrate the app; they are not a newly verified v1.7.0 capture.

![Purgeon program list](docs/screenshots/main.png)

<details>
<summary>More screenshots</summary>

![Purgeon: archive](docs/screenshots/archive.png)

![Purgeon: context menu](docs/screenshots/context-menu.png)

![Purgeon: dry run](docs/screenshots/dry-run.png)

![Purgeon: leftovers](docs/screenshots/leftovers.png)

</details>

## Help and reference

<details>
<summary>Usage and troubleshooting</summary>

## TL;DR

Purgeon helps you remove Windows programs and inspect what they leave behind.
Review the proposed changes and backups before deleting anything.

A Windows uninstaller that removes a program and then finds the files, folders, registry keys, startup entries and services it left behind.

It can also:
- notice installers as they start, and record what they install;
- monitor installations and compare before-and-after snapshots;
- let you try a program and then review and undo its recorded changes where recovery data is available;
- analyze any program: what it hooks into Windows, its disk use, when it was last used, and what needs it;
- find leftovers of programs you removed long ago;
- show where your disk space goes, program by program;
- move programs, or a whole PC's worth, to another PC;
- clean junk files and privacy traces;
- update programs with winget;
- review programs and services that start with Windows, and Explorer's right-click menu.

Supported cleanup changes retain recovery records where possible. Undo depends on the operation, an intact backup, and (for recycled files) continued Recycle Bin availability; irreversible actions and uncertain outcomes need separate review.

It has a compact single-list window with a dark terminal theme. It is built with [Tauri](https://tauri.app/) and React on Microsoft Edge WebView2.

![Purgeon main window](docs/screenshots/main.png)

**Contents:**
- [Toolbars and commands](#toolbars-and-commands)
- [Program list](#program-list)
- [Uninstall and leftover scan](#uninstall-and-leftover-scan)
- [Batch uninstall and the uninstall queue](#batch-uninstall-and-the-uninstall-queue)
- [Remove AV](#remove-av)
- [Installation monitor](#installation-monitor)
- [Trial installs](#trial-installs)
- [Snapshots](#snapshots)
- [Change timeline](#change-timeline)
- [Analyze a program](#analyze-a-program)
- [Analyze a program](#analyze-a-program)
- [Disk space map](#disk-space-map)
- [Program migration and settings sync](#program-migration-and-settings-sync)
- [Uninstall Archive](#uninstall-archive)
- [Who owns this?](#who-owns-this)
- [Orphaned leftovers and registry search](#orphaned-leftovers-and-registry-search)
- [Program updates](#program-updates)
- [Portable apps](#portable-apps)
- [Cleaner](#cleaner)
- [Browser clean-up](#browser-clean-up)
- [Startup & Services](#startup--services)
- [Explorer context menu](#explorer-context-menu)
- [Debloat](#debloat)
- [Program groups](#program-groups)
- [Scheduled maintenance, tray and reports](#scheduled-maintenance-tray-and-reports)
- [Themes and accessibility](#themes-and-accessibility)
- [Safety, backups and undo](#safety-backups-and-undo)
- [Command line](#command-line)
- [Download](#download)

Screenshots use demo data. QuickPDF Free, SearchBoost Toolbar and OldPhotoTool are made-up examples.

## Toolbars and commands

**Views** are a column of icons on the left: **Programs**, **Apps**, **Monitored**, **Startup**, **Debloat**, **Cleaner**, **Snapshots**, **Archive** and **Timeline**. Hover over one for its name, what it shows and its shortcut. Click an open tool view again to go back to the program list.

Under the menu bar are three rows:
- **Search and commands:** one box searches the open list as you type. It also lists menu commands whose names match; press `↓` and `Enter` to run one, or `Esc` to clear the box. **All commands** (`Ctrl+K`) opens the command palette with every command and program.
- **Details:** the selected program with its version, publisher, size, architecture, install date and group, or what to do in the open view when nothing is selected. The group picker sits at the end of this row.
- **Actions:** buttons only: Uninstall, Force, Analyze, Leftovers, Migrate, Queue, Group, Hide, Folder, Registry, Search Online and Properties. When they don’t fit on one row, they continue on the next instead of being cut off. With several programs selected it shows the batch actions, and other views show their own (Take Snapshot and Compare in Snapshots, for example).

The menu bar is also the window’s title bar: drag its empty middle to move the window, and double-click it to maximize. At its right end are the elevation status (**Not Elevated – Restart as Administrator**, or **Administrator**), then a 📌 thumbtack that keeps Purgeon on top of other windows (green while on), and the minimize, maximize and close buttons. Messages (👍 for done, ⚠️ for warnings, ⛔ for errors) appear at the bottom, just above the status bar.

**Tooltips everywhere:** hover over any menu item, button, view icon, field, column header or list row to see what it is and what it does, including what it changes and how to undo it.

![Searching for "queue" lists the matching commands](docs/screenshots/command-bar.png)

![The command palette](docs/screenshots/palette.png)

## Program list

![Program insights: two programs installed together, one a possible bundled offer](docs/screenshots/insights.png)

- **Lists:** desktop programs from all three registry uninstall locations (64-bit, 32-bit and per-user) with icons, size and install date, plus Windows Store apps. Programs installed only for the current user are shown in amber.
- **Measured values:** when a program doesn't report its size or install date, Purgeon measures its folder in the background. Measured values are in italics; hover one to see which folder it came from.
- **Finding programs:** sort by any column, search instantly, or type the first letters to jump.
- **Architecture:** the **Arch** column shows whether each program is 64-bit, 32-bit or ARM64, read from its program file’s header. When the file can’t be found, it falls back to the part of the registry Windows lists it in, and the tooltip says which. (.NET programs built for “Any CPU” show as 32-bit there but run as 64-bit.)
- **Insight tags** after a program's name show:
  - **unsigned** or **bad signature**: the program's own file isn't digitally signed, or its signature is broken;
  - **installed with …**: it was installed or updated within two minutes of a program from another publisher, which is how bundled offers usually arrive;
  - **possible offer**: its name matches a type of program often installed as a bundled offer (toolbars, "PC optimizers", search helpers);
  - **growing**: it grew by a fifth and at least 50 MB over the last 90 days.
- **Filters and details:** the group picker also filters by each insight. **Properties** (`Alt+Enter`) shows the signer, what it was installed with, and its size history.
- **Hiding entries:** **Action › Hide From List** hides programs you never want to see in the list, such as runtimes and drivers. They stay installed and Windows still lists them; only Purgeon's list hides them. The status bar counts them. **View › Show Hidden Programs** (or a click on that count) shows them dimmed and tagged **hidden**, and **Action › Unhide** brings one back.
- **Removed elsewhere:** when a program disappears through Windows Settings, its own uninstaller or another tool, Purgeon notices on the next start and offers a leftover scan.
- **Display:** the window fits your screen and respects Windows' display scale. Zoom with `Ctrl++` / `Ctrl+-` / `Ctrl+0`. **View › Grid Lines** (on by default) separates rows and columns.

![Windows Store apps](docs/screenshots/store-apps.png)

## Uninstall and leftover scan

![Leftover scan after uninstalling a program](docs/screenshots/leftovers.png)

**Running the uninstaller**
- Purgeon runs the program's own uninstaller and waits for it to finish, including Inno Setup and NSIS uninstallers that relaunch themselves from `%TEMP%`.
- It recognises how the program was installed: Windows Installer, Inno Setup, NSIS, WiX bundle or InstallShield.
- **Installer records:** before uninstalling, it reads the exact list of files and settings the installer recorded (the Windows Installer package cached for the program, or the Inno Setup uninstall log). Those records disappear during the uninstall. Anything they list that is left behind is offered with a 95–100% match.
- **Tools › Silent Uninstall When Possible** runs Windows Installer, Inno Setup, NSIS and WiX uninstallers without their windows. Other uninstallers show their window as usual, because Purgeon never guesses switches.
- **Dependency warnings:** the confirmation warns before you remove a shared runtime (Visual C++, .NET, Java, DirectX and others), a hardware driver, or a program that other installed programs registered a need for.

**Then it scans for leftovers:**
- the install folder;
- folders named after the program or its publisher in Program Files, ProgramData and AppData;
- Start Menu and desktop shortcuts;
- `Software` registry keys, App Paths and startup Run entries;
- services, scheduled tasks and firewall rules;
- Explorer right-click entries, shell extensions, file types and URL handlers;
- data and cache folders named after the program's own executables.
- files and registry values listed by Windows Installer. An MSI component path identifies the recorded file or value, so folder cleanup needs separate evidence.

**Choosing what to remove**
- Every item shows its **ownership evidence**. Name-only matches and unattributed snapshot changes start unchecked. Internal ranking scores are selection heuristics, not measured probabilities.
- Publisher-folder matches require an exact name. Review ownership before removing a shared folder.
- **Force** (`Shift+Del`) handles programs whose uninstaller is broken or missing.
- **Rescue Broken Uninstall** reinstalls the program through winget over the existing copy, which puts a working uninstaller back, then uninstalls it normally.
- **Analyze Leftovers** (`Ctrl+L`) shows what belongs to a program without uninstalling it.
- Running processes in the install folder are detected and can be closed first.

![Right-click menu](docs/screenshots/context-menu.png)

## Batch uninstall and the uninstall queue

![Three programs selected](docs/screenshots/multi-select.png)

- **Selecting:** use `Ctrl+click`, `Shift+click`, `Shift+arrows` or `Ctrl+A`, then press `Del`. This works for desktop programs and Store apps.
- **Confirmation:** it shows each program's installer type and any dependency warning.
- **Running:** each uninstaller runs in turn, silently where possible. **Stop After This One** cancels the rest of the batch.
- **Afterwards:** one combined leftover list shows every program's files, folders, registry entries and services, grouped by program.

![Combined leftover list after a batch uninstall](docs/screenshots/batch-uninstall.png)

**Uninstall queue** (**Tools › Uninstall Queue**, add programs with `Ctrl+Q`):
- Programs are uninstalled one after another, silently where possible, so you don't have to watch.
- If an uninstaller needs a restart, the queue is saved and Purgeon starts once after you sign back in to continue. It uses a RunOnce entry, which Windows removes after using it.
- At the end, every program's leftovers are shown together for you to review.

![Uninstall queue, two done and two waiting](docs/screenshots/queue.png)

## Remove AV

Use **Remove AV** to inspect registered security products and, for supported consumer products, run the official vendor removal utility. Try the product's normal uninstaller first.

Inventory combines Windows `SecurityCenter2` antivirus, antispyware and firewall registrations with HKLM and HKCU uninstall entries in both 64-bit and 32-bit registry views. You can inspect each source's status; failed or unavailable sources produce an incomplete inventory. Security Center/WMI registrations can remain after uninstalling a product. An entry does not prove that the product remains installed or actively protects your PC.

After closing the vendor utility and any elevation prompt, choose **Check now** in the previous-attempt panel. Purgeon compares fresh registration metadata with the product recorded at launch and shows Windows Security Center's aggregate antivirus health separately. Registration is unknown when the checkpoint belongs to a different Windows installation or user, or when the checkpoint lacks enough metadata. These observations do not establish removal success or confirm the utility is closed. Acknowledge the previous attempt separately after your review.

Single-click a product to select it. Double-click it, press Enter on its name, or choose **Run vendor removal utility** to review a supported utility. Every launch requires a confirmation that you cannot suppress. Purgeon downloads the utility on demand from a fixed official vendor endpoint and checks Windows Authenticode, the exact reviewed publisher identity and product metadata. It keeps the verified payload pinned through launch and refuses mismatches.

Supported tools and official procedures:

- [AVG Clear](https://www.avg.com/en-us/avg-remover).
- [Avast Clear](https://support.avast.com/avast/en/us/home/current/solutions/uninstall-antivirus-utility) for matched standard Avast consumer products. Generic Avast One entries are unsupported.
- [Norton 360 Remover](https://support.norton.com/sp/en/us/home/current/solutions/v20240301142500636).
- [McAfee Consumer Product Removal (MCPR)](https://www.mcafee.com/support/s/article/000001616?language=en_US).
- [ESET's manual uninstall procedure](https://support.eset.com/en/kb2289-uninstall-eset-manually-using-the-eset-uninstaller-tool) is instructions only; follow the vendor's Safe Mode procedure yourself.

Unsupported, enterprise and unknown products stay visible with their availability reason. Microsoft Defender is built into Windows and cannot be removed here. This view does not bundle a third-party removal tool or claim support for every vendor.

Purgeon allows one vendor utility at a time. You can cancel before launch. It must save an exclusive recovery checkpoint before launching; a persistence failure stops the operation. After an attempt, review the vendor windows and elevation prompt, ensure the utility has closed, then explicitly acknowledge the previous attempt before preparing another launch. An uncertain launch never triggers an automatic retry. A launch result reports only whether the utility started: it does not establish successful removal, and Purgeon cannot undo the utility's changes.

Follow the vendor's interactive instructions. Purgeon supplies no silent or forced-removal switches, changes no boot settings and initiates no reboot. Downloaded payloads may remain after review until a future explicit cleanup of owned files; acknowledgment does not silently delete them.

**Validation limits:** no antivirus remover has been executed for this feature's qualification. Live UAC prompts, vendor interfaces, Safe Mode and utilities that outlive Purgeon remain unverified. These flows require manual vendor-procedure testing in a disposable Windows VM; source checks and unit fixtures do not establish runtime qualification.

## Installation monitor

![Installation monitor](docs/screenshots/monitor.png)

- **Tools › Monitor an Installation** (`Ctrl+M`) works in four steps:
  1. takes a snapshot of the file system and registry;
  2. runs your installer;
  3. takes a second snapshot;
  4. records additions in the monitored folders and registry locations.
- **Live tracking:** run as administrator, it also follows the installer with Windows' own event tracing. It records file and registry changes that the live scan can observe and attribute to the installer or its related processes. Temporary files and Windows' bookkeeping are left out.
- **Changed settings:** existing settings the installer changed (a file association, a replaced Run entry) are recorded and put back when you uninstall.
- **Monitored Programs** (`Ctrl+3`) lists the recordings. Uninstalling one removes exactly what its installation created.
- Select one recording and choose **Compare Recording…** to review it alongside another saved session. The comparison shows targets observed in each recording, metadata differences and changed-file counts. The version stamp describes the installer file. Installed versions and capture completeness are unknown. Very large recordings and result groups show their comparison limits.
- **Command line:** `Purgeon --monitor "setup.exe"` records an installation without the window.

![Monitored programs](docs/screenshots/monitored.png)

**Detecting installations:** off by default. Opt in with **Tools › Detect Installations** to have Purgeon notice installers starting while it runs, including from the tray, and ask whether to record them. It brings its window forward and shows a Windows notification.
- **Monitor It** takes the "before" snapshot while the installer waits on its first page, then you install as usual and click **Installation Finished**.
- It looks only at new programs started in your own Windows session, named like an installer (`setup`, `install`) or Windows Installer opening an `.msi`. Uninstallers, Windows' own servicing, its own program updates and trial installs are left out.
- An installer that was already running is recorded with snapshots only; live tracking follows installers Purgeon starts itself.
- **Tools › Detect Installations** turns detection on or off. Saved explicit opt-ins are preserved.

**Other automatic monitoring:** **Tools › Monitor New Startup Entries**, **Resource Alerts**, and **Record Program Size History** also default off. Each can be enabled separately. Turning history recording off keeps existing history and current size measurements. Manual Processes inspection and **Monitor an Installation** remain available. These defaults do not unregister existing scheduled tasks or overwrite saved explicit preferences.

![Purgeon asking to monitor an installer that just started](docs/screenshots/installer-detected.png)

## Trial installs

![Two trials running](docs/screenshots/trials.png)

- **Tools › Trial Installs** lets you try a program and review and undo its recorded changes where recovery data is available.
- A snapshot is taken, the installer runs, and you use the program for as long as you like.
- **Try Over** shows items the snapshot can identify for cleanup and settings it can restore. Review the list and the available recovery option for each item before you continue.
- **Keep It** ends the trial and keeps the program.
- Close other programs during a trial: anything else that changes is part of the trial too.

## Snapshots

![Saved snapshots with the timeline](docs/screenshots/snapshots.png)

- **What a snapshot records:** **Snapshots** (`Ctrl+7`) keeps named records of Program Files, ProgramData, AppData, the Start Menu and desktops, and the software and services parts of the registry. Temporary files and caches are left out.
- **Depths:** **Quick** (a few seconds), **Standard** or **Deep**.
- **Timeline:** it shows your snapshots in order. Click one, then Ctrl+click a second to compare them, or click **Now**.
- **Comparing:** a comparison shows what was **added**, **removed** and **changed**, with old and new registry values side by side. You can filter by files or registry, search, and export to HTML.
- **Clean Up Selected** removes added items, and puts changed or removed registry values and keys back from the earlier snapshot. Supported items retain recovery metadata; changed file contents are not captured, and Recycle Bin recovery is conditional. **Dry Run** shows the proposed operation.

![Comparing a snapshot with the system now](docs/screenshots/snapshot-compare.png)

## Change timeline

![Change timeline](docs/screenshots/timeline.png)

**Timeline** (`Ctrl+T`) answers "what changed on this PC last Tuesday?". It joins, newest first:
- installs and updates Windows recorded;
- monitored installs, trials and snapshots;
- removals, including programs removed outside Purgeon;
- everything in Change History, such as startup changes and clean-ups.

## Analyze a program

![Analyzing a program](docs/screenshots/analyze.png)

**Analyze** (`Ctrl+I`) gives one read-only report on the selected program:
- a short verdict: how it will be removed (its own uninstaller, silently or not, or Force when it has none), whether it is running now, whether other programs need it, whether it is signed, and whether it has gone unused for half a year;
- its architecture and main program file;
- disk space: its install folder plus the data folders named after it;
- when it was last used, from Windows' Prefetch records (as administrator);
- how it was installed;
- what it hooks into Windows, with a count for each kind; click one to see them.

From there, **Uninstall** and **Analyze Leftovers** are one click away.

## Disk space map

![Disk space map with Steam selected](docs/screenshots/disk-map.png)

- **View › Disk Space Map** draws each program as a block sized by its install folder plus the data folders named after it in ProgramData and AppData.
- Click a block to see its biggest folders, then open **Analyze Leftovers** for that program.

## Program migration and settings sync

![Migrating a program with or without its settings](docs/screenshots/migrate.png)

- **Packaging:** right-click a program and choose **Migrate / Back Up Program** to pack it into one `.swpkg` file. Choose one of:
  - **Program and my settings**: everything, to carry on where you left off;
  - **Program only**: a clean copy without your settings, history or sign-ins;
  - **My settings only**: for a PC where the program is already installed.
- **What counts as what:** each item is marked as part of the program (install folders, shortcuts, machine-wide settings, the uninstall entry) or as your settings (AppData, documents, per-user registry). Nothing on this PC changes.
- **Restoring:** **Tools › Restore a Program Backup** restores it on any PC. Paths in the old user profile and the old user's registry settings are moved to the new user.
- **Safety:** a restore never overwrites existing folders or files. Existing registry keys are saved before anything is merged into them, and Undo is available only for supported changes.
- **Limits:**
  - Services, scheduled tasks and drivers are not included.
  - Programs installed by Windows Installer run after a restore, but need their installer to repair or update them later; the restore says so.

**A whole PC:** **File › Migrate This PC** packs the programs you choose into one folder, one package each, plus a winget list of all your programs. On the new PC, **File › Restore Programs From Folder** restores the packages with the same checks, and `winget import` installs the rest.

**Settings sync:** **File › Settings Sync** keeps chosen programs' settings the same on your PCs through a shared folder, such as one in OneDrive. **Send My Settings** saves this PC's settings there, and **Get Settings** brings in newer ones from another PC. The settings being replaced go to the Recycle Bin first, and the change can be undone from Change History.

## Uninstall Archive

![Uninstall archive](docs/screenshots/archive.png)

- **View › Uninstall Archive** (`Ctrl+9`) keeps a record of every program you removed: when, how (uninstalled, force removed, Store app) and its removal backups.
- Right-click an entry to reinstall it with winget, open its website, or put back the leftovers that were removed.

## Who owns this?

![Who owns this lookup](docs/screenshots/who-owns.png)

- **Tools › Who Owns This** tells you which installed program a file, folder or registry key belongs to, and how sure it is.
- It checks install folders, uninstall entries, monitored installations, and names along the path.
- Windows' and hardware vendors' shared folders are recognised as such.

## Orphaned leftovers and registry search

![Orphaned leftovers](docs/screenshots/orphans.png)

**Tools › Find Orphaned Leftovers** looks for folders, registry keys and services of programs that are no longer installed. It is careful:
- nothing is selected for you;
- Windows' own folders, anything an installed program uses and anything used in the last 30 days are left out;
- game saves in `AppData\LocalLow` are left out;
- AppData folders are marked as possibly holding settings or saved games;
- folders that contain programs are marked as possibly portable apps;
- a registry key is only offered next to a leftover folder of the same name;
- services whose program file no longer exists are offered too.

**Dry Run** previews the selected cleanup without changing anything. In the leftovers dialog, **Cleanup Impact Lab** shows why an item was selected, observed installed-application and shared-file references, and service, task or startup targets visible in Startup Manager. It also describes the recovery method that would be attempted. Unavailable inventories and omitted matches are marked. Removal checks the current system again, and recovery depends on the recorded backup or Recycle Bin entry.

**Save Plan…** saves up to 800 dry-run rows as a UTF-8 JSON file of up to 1 MiB. **Open Saved Plan…** compares that file with the current leftover scan and runs a fresh dry run for uniquely matched items. The review leaves your selection unchanged. Matching rows show what Purgeon observed, and the saved file never authorizes cleanup. **Export HTML…** remains available for a readable report.

![Dry run](docs/screenshots/dry-run.png)

**Tools › Search Registry** finds registry keys named after a word, and values that mention it, in the `Software` branches of your user and the machine. Results go through the same protection rules as leftovers, start unticked, and are backed up before removal.

## Program updates

![Program updates through winget](docs/screenshots/updates.png)

- **Tools › Program Updates** lists newer versions available through winget (the Windows Package Manager). It updates the ones you choose, silently, one after another, with a restore point offered first.
- **Tools › Export Program List** saves your programs as a winget list. On a new PC, `winget import -i <file>` installs them all.

## Portable apps

![Portable apps](docs/screenshots/portable.png)

- **Tools › Portable Apps** finds programs that run from a folder without being installed, so Windows doesn't list them. It looks in Program Files, `C:\PortableApps`, `C:\Tools`, `C:\Apps` and the same names in your user folder.
- **Your own folders:** **Add a Folder** adds a folder that holds your portable apps, such as `D:\PortableApps`. It is remembered and looked at every time, both the folder itself and each folder inside it. The ✕ next to it stops looking there.
- **Updates:** **Check for Updates** looks each app up in winget's catalogue and shows **up to date**, the newer version available, or **not in winget**. For a newer version, **Download Page** opens the publisher's page. Purgeon doesn't replace a portable app's files itself: download the new version and unpack it over the folder, after backing the folder up.
- **Register** adds one to the program list with its icon, through a per-user uninstall entry marked as Purgeon's. It then gets groups, leftover scans and a clean removal like any installed program. **Unregister** removes only that entry.

## Cleaner

The cleaner is deliberately constrained while its safety and recovery contracts are being strengthened. It scans only when requested. It offers individual direct files in named, known cleanup locations, not whole folders or arbitrary descendants. The local AppData Temp directory is used rather than trusting a custom TEMP path. Recent temporary files are kept. Chrome and Edge cache locations are limited to the known default profiles; browser credential, history, bookmark and other raw privacy databases are not eligible. Firefox cache cleaning, retained Store app data, direct Windows-root cleanup and permanent Windows cleanup are unavailable pending separate safety qualification.

Recent-file shortcuts, jump lists and icon-cache options remain explicit, unselected choices. Jump lists may include pinned entries. Review the exact candidate list before confirming. A fresh file-type, name, location and age check is shared by preview and apply; this does not yet establish held-file identity, complete scan status or protection against every concurrent filesystem change. The native Recycle Bin operation applies its own protected-path and reparse checks. Recovery depends on the exact copy remaining available; it is not a guarantee that every change can be undone. The cleaner no longer invokes permanent Windows cleanup tools or writes shared Disk Cleanup flags. Older saved category IDs remain recognized but unavailable categories cannot authorize removal through maintenance or the cleaner. Generic leftover and recorded-file cleanup also refuses intersections with known standard browser profile and retained Store package roots, including their enclosing directories; relabeling an item as a file or directory cannot authorize cleaning those paths. Exact protected-profile cache leaves can only be considered by the dedicated cleaner rule, not by the generic cleanup route. This lexical containment does not identify arbitrary relocated or portable browser profiles, prove held-file identity or safe hardlink behavior, or establish a complete immutable selection receipt. Those are required before broader safety claims. A wholly refused file cleanup and disabled permanent Windows cleanup do not create a system restore point.

## Browser clean-up

![Browser clean-up with two extensions added by programs](docs/screenshots/browsers.png)

- **Tools › Browser Clean-up** lists the extensions, search engine and home page of Chrome, Edge, Brave and Firefox.
- Extensions that a **program added on its own** (through the registry, or into Firefox's shared folders) are flagged. That is how bundled offers arrive, and these can be removed here with a backup.
- Extensions you added yourself are listed for reference only; remove those in the browser, which keeps its own records right.
- Nothing is changed while that browser is running.
- **Cookie rules per site:** Blocked and Allowed lists for Chrome and Edge, written to the browsers' own policy keys so they hold in every profile. Adding a block warns that it signs you out of that site. Firefox is not covered, because it does not read these policies — and the window says so plainly.

## Driver Retirement Advisor

Open **Tools › System Tools › Driver Retirement Advisor** and choose **Check driver bindings**. The read-only check compares two DISM driver-package inventories around a bounded sample of present and non-present Windows device records. A package that changes, disappears, or has duplicate inventory entries has unknown binding evidence. Windows access limits or partial device data can limit the result. No binding observed is an observation from that scan and cannot establish safe removal. Recovery guidance is prospective and the advisor creates no backup or removal grant. The Windows driver inventory requires Purgeon to already be running as administrator. If Windows requires elevation, the advisor can show OEM INF names reported by device records, separately from package identity and recovery advice. It does not request elevation or transmit the inventory. DISM may write its normal Windows diagnostic logs. [DISM permissions and logging](https://learn.microsoft.com/en-us/windows-hardware/manufacture/desktop/dism/disminitialize-function) · [SetupAPI enumeration](https://learn.microsoft.com/en-us/windows/win32/api/setupapi/nf-setupapi-setupdigetclassdevsw) · [Driver INF property](https://learn.microsoft.com/en-us/windows-hardware/drivers/install/devpkey-device-driverinfpath)

## Startup & Services

**Persistence Trace** checks up to seven days of existing Windows events for the selected Run entry or scheduled task. A Run creation can show the process and PID recorded at event time. Task events show the recorded account where available, while the creator process remains unknown. A matching machine Run disable entry provides an earlier timestamp with unverified computer identity. Current enabled state and gaps in logging remain unknown. The trace reads existing logs without changing logging settings or requesting elevation. [Registry event fields](https://learn.microsoft.com/en-us/previous-versions/windows/it-pro/windows-10/security/threat-protection/auditing/event-4657) · [Event logging process fields](https://learn.microsoft.com/en-us/windows/win32/wes/eventschema-execution-systempropertiestype-element)

![Startup and services](docs/screenshots/startup.png)

**Startup & Services** (`Ctrl+6`) shows everything that runs without you starting it:
- Run entries and Startup-folder shortcuts;
- scheduled tasks outside Windows' own `\Microsoft\` folder;
- third-party services that start automatically (only ones that can actually be changed);
- programs allowed to accept incoming connections through the firewall, each removable with a backup.

**For each entry it shows** its publisher, its command, the installed program it belongs to, whether it is digitally signed, whether it is an updater, and how many seconds Windows measured it adding to start-up (with administrator rights).

**Turning an entry off never deletes it:**
- Run entries and shortcuts use Windows' own switch, the same one Task Manager uses.
- Tasks are disabled.
- Services are set from Automatic to Manual, and their original mode is remembered.

Entries from Microsoft are tagged **Windows** and ask before being turned off.

**Trust check:** entries worth a second look are tagged, with the reasons on hover: running from a temporary, download or oddly named user folder, being unsigned, or being added recently.

**New-entry alerts:** when a program adds itself to what starts with Windows, Purgeon tells you with a Windows notification and offers **Allow** or **Turn Off**.

## System Tools

**Tools › System Tools** opens a set of small windows over Windows' own machinery. Nothing in them repairs or changes anything silently: changes are recorded in Change History, with an undo where one exists.

- **Processes** (also a rail view, **View › Go to › Processes**): live processor, memory and system-disk meters with rolling graphs; per-process use and priority; End, Suspend and Resume; priority and processor-core changes. Windows' critical processes and Purgeon itself are protected — their actions are disabled. **Resource alerts** can warn you once per condition while Purgeon runs, tray included, when processor or memory stays over a level you set or the system disk runs low.
- **Power Options:** power plans, screen, sleep and hibernate timings, the battery-saver level, wake timers and USB power-down, all through Windows' own `powercfg`.
- **System Restore:** restore storage per drive (view and resize), protection on or off, creating and deleting individual points, and a button for Windows' own roll-back wizard.
- **Boot Options:** choose the next start — Normal, Safe Mode, or Safe Mode with networking — with a restore point offered first and a second confirmation; the boot-menu wait time; and the Windows versions on the PC, read-only. Reading the boot settings needs administrator rights, and without them the window says so plainly.
- **Event Logs:** every Windows log with its record count and size, searchable; save any log to a file; clearing a log always saves a copy first. The Security log is view-and-save only.
- **Health Check:** a plain-words once-over — drive health and space, system-file check, recent restore point, waiting updates, recent crashes, startup load, battery wear — each line Pass, Warning, Fail or Couldn't check with the reason. Nothing is repaired automatically; the run can be cancelled, the report saved, and the check can join the Weekly Maintenance run.
- **Scheduled Tasks:** all scheduled tasks including Windows' own (badged, never deletable here); run, stop, turn off or on; deleting a task saves its definition first so Change History can undo it; and creating simple tasks.

## Explorer context menu

![Explorer context menu items](docs/screenshots/context-menu-items.png)

- **Tools › Explorer Context Menu Items** lists the right-click entries that programs added to Explorer, for files, folders, the folder and desktop background, and drives. Windows' own entries are left out.
- Click one to turn it off or on. Nothing is deleted: menu commands use Windows' own `LegacyDisable` switch, and shell extensions go on Windows' blocked list (that needs administrator rights).
- Changes show in new Explorer windows, or everywhere after **Restart Explorer**. Each one is in Change History and can be undone.

**Purgeon's own entries:** **Tools › Explorer Right-Click Menu** adds **Uninstall with Purgeon** for shortcuts and programs, and **Who owns this?** for files and folders. They are added for your user only, and turning the option off deletes exactly those keys again.

## Debloat

![Debloat, privacy and taskbar tweaks](docs/screenshots/debloat-top.png)

- **Tweaks:** **Debloat** (`Ctrl+5`) lists 137 safe, reversible tweaks in ten groups — including Privacy & telemetry, Start/search/taskbar, Ads & suggestions, Explorer & UI, Windows Update, Microsoft Edge, and Performance.
- **On and off:** each is either **ENABLED** (green, applied) or **DISABLED** (red, Windows default). Turning one off puts back exactly the value you had before.
- **Timing:** each says when it takes effect: **Applies immediately**, **Needs Explorer restart** or **Needs reboot**.
- **What's left out:** no service removal, no app removal, and no security features turned off. Machine-wide policies are tagged **Admin**.

![Debloat, Explorer and Windows Update tweaks](docs/screenshots/debloat-bottom.png)

## Program groups

![Program list filtered to one group](docs/screenshots/groups.png)

- **Setting a group:** right-click programs and choose **Set Group** (`Ctrl+G`) to file them under a name such as Games, Work or Media. The group shows as a tag.
- **Filtering:** the group list shows one group at a time, or only ungrouped programs, and searching matches group names.
- **Undo:** group changes can be undone from Change History.

## Scheduled maintenance, tray and reports

![Scheduled maintenance](docs/screenshots/maintenance.png)

**Tools › Scheduled Maintenance** runs Purgeon once a week through Windows Task Scheduler. Each run:
- takes a Quick snapshot;
- cleans the junk categories you choose, to the Recycle Bin;
- applies your backup limits.

Use **Preview Changes** before enabling the schedule to see selected junk, backup pruning, reasons and recovery limits. A failed or cancelled requested snapshot skips cleanup and backup pruning for that run. It never uninstalls anything or runs permanent Windows clean-ups. Each run writes a short report and appears in Change History.

**Window and tray** (all in the View menu):
- **Always on Top**, or the 📌 thumbtack in the title bar, keeps the window in front of other windows.
- **Minimize to Tray** hides the window in the notification area when you minimize it: the window and its taskbar button go away, and only the tray icon remains.
- **The close button** asks whether to **Minimize to Tray** (keep running there, with only the monitoring options you enabled) or **Exit**, with a **Remember my choice** box. **Close Button Asks**, **Close Button Hides to Tray** and **Close Button Exits** change the choice later.
- **Start Minimized to Tray** starts it hidden there.
- **Start with Windows** starts it when you sign in. New registrations use a Limited-privilege task in **Task Scheduler › Purgeon**. Normal startup does not request administrator rights. Existing older Highest-privilege tasks may require administrator-assisted replacement; migration is not assumed to have succeeded. Turning the option off deletes the task, and uninstalling Purgeon removes it too. The installer's last page offers it as well, unticked.

![The close button asks whether to exit or keep running in the tray](docs/screenshots/close-question.png)

**The tray icon:** a left click shows the window. A right click opens its navigation and action menu. Notifications for new startup entries require monitoring to be enabled; the icon also reports requested maintenance, enabled update checks, and interrupted removals.

![Window and tray options in the View menu](docs/screenshots/window-options.png)

**Monthly report:** **File › Monthly Report** saves an HTML page for a month: programs installed and removed, space freed, startup changes, updates, clean-ups, and programs flagged by the insights.

## Themes and accessibility

![Light theme](docs/screenshots/light-theme.png)

- **View** offers the **Dark** terminal theme, a **Light** theme and **High Contrast**.
- Every menu works from the keyboard: `Alt` plus a menu's underlined letter opens it, arrow keys move, `Enter` chooses and `Esc` closes. Everything that has focus shows a clear outline.
- Dialogs, menus, toolbars and lists carry roles and labels for screen readers.

## Safety, backups and undo

**Recovery varies by operation:**
- registry keys are exported to `.reg` files, and values are recorded with their type and data;
- scheduled tasks are exported to XML, and firewall rules and service definitions are saved;
- files go to the Recycle Bin. Undo tracks the exact Recycle Bin item; if it is missing or the original path is occupied, Purgeon reports that item and leaves it retryable.

**Undo:** **Tools › Change History** (`Ctrl+H`) lists recorded changes and offers Undo for supported items. **Tools › Backups** (`Ctrl+4`) can restore supported removals when the backup is still available. After a removal, the report has an **Undo** button.

**Checks before anything is deleted:**
- Purgeon never offers drive roots, the Windows folder, your profile folder, install roots, or generic folders such as `Microsoft` or `Common Files`.
- It refuses to delete registry keys Windows depends on, Windows' own services, and scheduled tasks under `\Microsoft\`.
- **Right before deleting** it checks again, and skips anything another installed program still uses, any file Windows counts as shared, and anything that changed after the scan. If that check can't run, nothing is deleted.
- If ownership inventory cannot be read completely, Purgeon marks the check uncertain and leaves the affected item alone.

**Seeing and limiting what happens:**
- **Dry Run** previews the selected removal using current checks. **Tools › Safe Mode** limits selection to items that meet stricter evidence rules.
- **Restore points:** before an uninstall, a batch or the first Debloat change, the confirmation offers to create one (**Tools › Create Restore Points** sets the default).
- **Crash-safe removals:** each item is in the backup before the next one is removed. After an interruption, the next start offers recovery review. Valid completed changes can be rolled back or kept; unreadable or uncertain evidence is retained. Automatic Finish is refused: run a fresh scan and preview before deleting more items.
- **Fingerprinted backups:** backups are sealed with SHA-256 fingerprints, and a changed backup is not restored. **Tools › Backup Settings** can limit backups by age or size, always keeping each program's newest.
- **Command log:** **Tools › Open Command Log** shows every command Purgeon ran, with its result, for 14 days.
- **Tests:** an automated safety test suite runs on every build and blocks a release if it fails.

## Keyboard shortcuts

| Key | Action |
| --- | --- |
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
| `Ctrl+S` | Export the list to HTML |
| `F5` | Refresh |

## Run from source

Requirements: Windows 10 or 11, [Node.js](https://nodejs.org/) 24, [Rust](https://rustup.rs/) (stable), and the MSVC desktop C++ build tools. Packaging also needs PowerShell 7 and the Windows VBScript optional component for WiX validation.

```bash
git clone https://github.com/SeanShaffer88/Purgeon.git
cd Purgeon
npm install
npm run dev
```

`npm test` runs the JavaScript safety tests. Tests that exercise real Windows
tools (PowerShell cmdlets, WMI, PE fixtures, Windows environment variables and
drive-letter paths) declare `{ skip: process.platform !== 'win32' }`, so they
are skipped automatically on non-Windows hosts and run in full on the Windows
CI runners; the suite is green on every platform and fully enforced on
Windows. Native check commands are in [AGENTS.md](AGENTS.md). Windows releases
are x64-only: `npm run dist:windows` builds exactly `Purgeon-Setup-x64.exe` and
`PurgeonPortable_<version>.paf.exe`. The output directory must be empty; existing files
are never silently removed. CI runs the full gate (lint, typecheck, safety
tests, native fmt/clippy/tests for `x86_64-pc-windows-msvc`), builds the two
assets, tests silent install/uninstall on its disposable x64 runner, then
downloads and verifies the artifacts again. Tags no longer trigger a build or
publication. After all release gates and independent review pass, an explicitly
authorized controller promotes the exact tested files and SHA256SUMS.txt through
the [draft-first release procedure](docs/RELEASE-PROMOTION.md). The internal hash
manifest remains CI evidence and is not a separate release asset.

## How it works

| File | Role |
| --- | --- |
| `src-tauri/src/lib.rs` | Small Rust core: runs PowerShell and system tools, reads folders and sizes, Recycle Bin moves, hashing, portable mode and command-line output |
| `src-tauri/src/snapshot.rs` | Snapshot engine: records files, folders, registry keys and values into a compressed file, and compares two snapshots |
| `src-tauri/src/tracker.rs` | Live installation tracking with Event Tracing for Windows |
| `src/backend/programs.js` | Installed programs and Store apps, and their icons |
| `src/backend/leftovers.js`, `deepscan.js` | Leftover scan and match scores |
| `src/backend/installers.js` | Installer types, silent uninstall, and files listed by Windows Installer and Inno Setup |
| `src/backend/backups.js` | Backup, removal, dry run, crash recovery, fingerprints, limits and restore |
| `src/backend/safety.js` | The check right before deleting, and dependency warnings |
| `src/backend/monitor.js`, `snapshots.js` | Installation monitor and snapshots |
| `src/backend/transfer.js` | Program migration packages |
| `src/backend/insights.js` | Signatures, programs installed together, bundled-offer names and size history |
| `src/backend/owners.js` | Who owns a path or key, and the orphan finder |
| `src/backend/winget.js`, `archive.js` | Program updates and the uninstall archive |
| `src/backend/junk.js` | Junk files and Windows clean-up |
| `src/backend/startup.js`, `running.js` | Startup & Services, boot delays and inbound firewall rules |
| `src/backend/debloat.js`, `restore.js` | Debloat tweaks and restore points |
| `src/backend/maintenance.js`, `log.js`, `history.js`, `groups.js` | Scheduled maintenance, command log, Change History and groups |
| `src/backend/queue.js`, `trials.js` | Uninstall queue with restart resume, and trial installs |
| `src/backend/explore.js` | Disk space map, change timeline, "what it does" sheet and registry search |
| `src/backend/browsers.js`, `portable.js` | Browser clean-up and portable apps |
| `src/backend/ctxmenu.js`, `shellmenu.js` | Explorer context menu items, and Purgeon's own right-click entries |
| `src/backend/report.js` | Monthly report |
| `src/backend/installwatch.js`, `autostart.js` | Spotting installers as they start, and Start with Windows |
| `src/tips.js` | Tooltip text for every command and button |
| `src-tauri/windows/installer.nsi`, `hooks.nsh` | Tauri's installer template with the Start with Windows box, and removing the scheduled tasks on uninstall |
| `src/backend/paths.js` | Install roots, and guards that refuse to touch system folders |
| `src/*.jsx`, `src/cli.js` | React UI and the command line |
| `test/` | Safety tests (`node --test`) against the same backend code |

## Limitations

- **Snapshot depth:** snapshots record to a fixed depth (six levels for Standard, ten for Deep); live tracking covers any depth during monitored installs.
- **File contents:** snapshots don't store file contents, so changed files are listed but can't be put back.
- **Other activity:** changes made by other programs during monitoring, or between snapshots, are listed too. Review before cleaning up.
- **Recycle Bin:** files can be restored only while they are still in the Recycle Bin, and files the Cleaner moved there take space until it is emptied.
- **Trials:** Try Over removes what changed since the trial's snapshot, so changes made by other programs during a trial are listed too.
- **Services:** a restored service comes back after a restart.

## Disclaimer

Purgeon is an independent project, written from scratch using documented Windows APIs.
It is not affiliated with any other uninstaller and contains no code from one.
Uninstalling software changes your system, so review what is selected before deleting.

## Documentation

- [Feature list](docs/FEATURES.md) · [Roadmap](docs/ROADMAP.md) · [Changelog](docs/CHANGELOG.md)
- [Install](docs/INSTALL.md) · [Compatibility](docs/COMPATIBILITY.md) · [Troubleshooting](docs/TROUBLESHOOTING.md) · [Migration](docs/MIGRATION.md)
- [Security and privacy](docs/SECURITY.md) · [Audit notes](docs/AUDIT.md) · [Support](docs/SUPPORT.md)
- [Architecture](docs/ARCHITECTURE.md) · [Contributing](docs/CONTRIBUTING.md) · [Development notes](docs/DEVELOPMENT.md)
- [Credits](docs/CREDITS.md) · [Maintainers](docs/MAINTAINERS.md) · [Governance](docs/GOVERNANCE.md) · [Code of conduct](docs/CODE_OF_CONDUCT.md)

## License

[MIT](LICENSE)

</details>

<details>
<summary>Versions and roadmap</summary>

## Roadmap

Planned enhancements are listed in [docs/ROADMAP.md](docs/ROADMAP.md).

</details>

<details>
<summary>Build, tests and automation</summary>

## Command line

```bash
Purgeon --snapshot "Before installing X" --preset quick
Purgeon --compare "Before installing X" now --report changes.html
Purgeon --list-snapshots
Purgeon --monitor "C:\Downloads\setup.exe" --name "Foo Editor"
Purgeon --maintenance --preview --json
Purgeon --maintenance
Purgeon --autostart on
Purgeon --help
```

**Options:**
- `--preset` is `quick`, `standard` (the default) or `deep`.
- Use --list-snapshots --json for a list of saved snapshots that scripts and local AI can read. It returns IDs, names, dates and depth settings, not the files or registry entries inside the snapshots.
- A snapshot is named by its id, its name, or `latest`. Compare two snapshots, or one with `now`.
- `--report` saves a comparison as HTML, JSON or plain text, depending on the file extension.
- `--monitor` runs an installer, waits for it and saves the recording under Monitored Programs, with live tracking as administrator.
- `--maintenance` runs the weekly maintenance set up in Tools › Scheduled Maintenance.
- `--maintenance --preview` shows a read-only plan; add `--json` for the same categorized summary and item details as JSON.
- `--autostart on` or `off` turns View › Start with Windows on or off.
- `--tray` starts Purgeon hidden in the tray.

The exit code is 0 on success and 1 on an error. Run from an administrator terminal to see the output there.

Use one command at a time. Put quotes around names and paths that contain spaces, and
put the command before its options. Unknown options, repeated options, extra values,
and missing values are errors; Purgeon checks the whole request before starting the
operation. For example, `--maintenance --dry-run` is rejected; use
`--maintenance --preview` for its read-only plan. `--help` (also `-h` or `/?`) must
be used on its own.
Names and other values cannot begin with a dash (`-`); use a full path for such a file.

Development validation and outstanding build checks are recorded in
[docs/DEVELOPMENT.md](docs/DEVELOPMENT.md).

</details>
