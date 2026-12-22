# Purgeon v1.7.0 — Independent Security Audit Report

**Auditor role:** independent source/artifact review (this session only; nothing published, no source files modified)
**Audit date:** 2026-12-22
**Method:** source review of the pinned checkout, GitHub API release metadata, CI run evidence for the tag, local `npm audit` / JS test run on a Linux host. **No Purgeon binary was executed, and none was even downloaded** (see §7 — sandbox egress blocks the release-asset host, and no Windows VM exists in this environment).

---

## 1. Executive summary and overall trust assessment

**Recommendation: USE ONLY IN A VM / DISPOSABLE TEST MACHINE FIRST — do not treat as “safe to run elevated on a production host” yet.**

Purgeon at v1.7.0 is **not shaped like malware** in source: there is no telemetry/account code, no obfuscated payloads, no hidden download-and-execute (the only download-and-execute paths are the user-invoked vendor-removal utilities and the user-invoked, digest-verified self-updater, both pinned below), no persistence is created by default, and the privileged native layer is unusually defensive (typed prepare/execute plans, state re-checks, reparse/hardlink pinning, a separate elevated helper with a *native* confirmation dialog, journals/backups before destructive changes). Release binaries are built by a pinned-action GitHub workflow whose run for this exact commit succeeded end-to-end, including dependency-audit gates and install/uninstall lifecycle tests.

However, three facts keep this from a clean “safe to use”:

1. **Both release binaries are unsigned** (vendor-admitted, see §3). Publisher identity rests solely on a SHA-256 digest served from the same GitHub release page as the binaries. SmartScreen will warn. This is the single largest trust gap.
2. **The renderer→native bridge is very broad.** The webview can invoke arbitrary PowerShell (`run_ps`), arbitrary program launch (`launch`), verbatim `cmd` command lines (`run_command_line`), file overwrite/erase, and an `exec` allowlist with unrestricted arguments (§4, F-1/F-2). In the app’s “Restart as Administrator” whole-app elevated mode that bridge is an **administrator code-execution surface for any renderer compromise**. No concrete XSS was found in this audit (CSP is `default-src 'self'`, no `dangerouslySetInnerHTML`, plugins are declarative-only), so this is a design/attack-surface finding, not a demonstrated exploit — but it must be understood before elevating the whole app.
3. **Runtime behaviour was not independently observed.** §8 lists every runtime check as *Not performed* (Linux sandbox, no Windows VM, release-asset egress blocked, no Rust toolchain). Source-level dry-run is read-only (§4.9), but that is not a substitute for Process Monitor / registry-diff evidence.

No evidence of malicious intent was found in the audited source. The residual risks are (a) authenticity (unsigned), (b) the power of the tool itself in untrained hands / consent fatigue, and (c) the broad renderer bridge if the webview is ever compromised.

---

## 2. Audited pin

| Item | Value |
|---|---|
| Repository | `SeanShaffer88/Purgeon` (GitHub API: created 2026-10-24, default branch `main`) |
| Commit | `850cdd8b7ebbf9e1900983e09791bf20036f0d29` (“Merge pull request #133 from SeanShaffer88/release/v1.7.0”, 2026-12-16) |
| Tag at HEAD | `v1.7.0` (`git tag --points-at HEAD`) |
| Version strings | `package.json` 1.7.0; `src-tauri/Cargo.toml` 1.7.0; `src-tauri/tauri.conf.json` 1.7.0 / identifier `com.seanshaffer.sweepuninstall` |
| Release URL | https://github.com/SeanShaffer88/Purgeon/releases/tag/v1.7.0 (published 2026-12-17T05:09:19Z, not draft/prerelease) |
| CI run for this commit | Actions run `49979166140` (event `push`, `headSha` = audited commit): jobs “Packaged PE worker panic”, “test (windows-2022)”, “test (windows-latest)”, “Dependency audit”, “build”, “publish” — **all `success`** (via `gh run view … --json jobs`) |
| Local checkout caveat | This clone has a single squashed commit (`git rev-list --count HEAD` = 1), so local history archaeology is limited; tag/release evidence comes from the GitHub API. |

## 3. Release inventory, checksums, signing (§Task 1)

Release assets per GitHub API (`gh api repos/SeanShaffer88/Purgeon/releases/tags/v1.7.0`):

| Asset | Size (bytes) | GitHub-recorded SHA-256 (`digest` field) | Download count at audit time |
|---|---|---|---|
| `Purgeon-Setup-x64.exe` | 4,444,554 | `1b8bf04c10927026947ffd6036ed08d11cc9a4629f66f6b474a1442c544d0399` | 3 |
| `PurgeonPortable_1.7.0.paf.exe` | 2,602,041 | `45f52a65b6d7f93aace805201e01491d3b1ab03544a4511faa159c0e4ed588f4` | 3 |
| `SHA256SUMS.txt` | 184 | `b0d00a6a9b8f2d6bd6bd3841cddd4d35113787c3bff8ecede8d8a190c9430e33` | 2 |

### 3.1 Checksum verification — **Not performed (blocked)**

`gh release download v1.7.0` and `curl` via the API asset endpoint were attempted repeatedly (9 attempts). Every attempt fails with `EOF` connecting to `release-assets.githubusercontent.com` — that host is outside this sandbox’s egress allowlist (github.com / api.github.com / codeload / npm / pypi only). **Therefore no artifact bytes were obtained and `sha256sum -c SHA256SUMS.txt` could not be executed.** This is an environment limitation, not a mismatch finding.

What *was* verified from source/CI instead:

- The publish job in `.github/workflows/release.yml` re-downloads the build artifact, re-runs `scripts/verify-windows-package.ps1`, then **generates `SHA256SUMS.txt` from the verified `release-manifest.json`** after re-hashing each asset and failing on mismatch; a comment in that step documents the deliberate placement of the file outside `verified/release`.
- `scripts/package-windows.ps1` binds build inputs by hash, asserts the Tauri CLI is exactly 2.12.4, captures the installer payload identity, rejects changed inputs mid-build, and self-verifies with `verify-windows-package.ps1` (exactly-two-assets check, hash vs manifest, PE machine types 0x8664 for the app / 0x14C stubs, evidence receipt binding).
- Users should independently run, on Windows:
  `Get-FileHash .\Purgeon-Setup-x64.exe -Algorithm SHA256` and compare to the table above / `SHA256SUMS.txt` from the release page. Any mismatch ⇒ do not run.

### 3.2 Authenticode signing — **unsigned (confirmed by three independent sources)**

- `RELEASE_NOTES.md`: “The installers are unsigned. Windows can show a publisher warning.”
- `docs/SECURITY.md`: “Releases are not code-signed, so Windows shows a SmartScreen warning on first run”.
- `scripts/sign-windows.ps1:5-9`: if `CODE_SIGN_CERT`/`CODE_SIGN_PASSWORD` secrets are absent it prints “Unsigned development artifact” and returns; `scripts/package-windows.ps1` only asserts `Get-AuthenticodeSignature … Status -eq 'Valid'` **if** signing env vars exist. The release workflow passes secrets through but does not require them.
- Direct `Get-AuthenticodeSignature`/`signtool` inspection: **Not performed** — no binary bytes available in this sandbox ( §3.1) and no Windows tooling on Linux. The vendor’s own statements plus the signing-script fallback are, however, unambiguous.

**Impact:** SmartScreen “Windows protected your PC” on first run per-machine; no publisher identity; a trojanised file with the same name is indistinguishable except by the SHA-256 digest above. Users must click through SmartScreen deliberately and verify the hash — training users to “Run anyway” is itself a risk this audit flags.

### 3.3 Historical “SweepUninstall” association

- **Rename is documented in-tree:** `README.md:32-36` (“Upgrading from SweepUninstall: Purgeon is the same program under a new name”), with migration notes for data folder/tasks.
- **Legacy identifiers intentionally retained:** Tauri identifier `com.seanshaffer.sweepuninstall` (`src-tauri/tauri.conf.json:5`); legacy portable data folder `SweepUninstall Data` (`src-tauri/src/lib.rs:1979-1980`); legacy scheduled-task names deleted on uninstall (`src-tauri/windows/hooks.nsh:63-65`); legacy shell-menu keys / queue value / portable registry flag in `packages/purgeon-core/src/internal/{shellmenu,queue,portable,programs}.js`.
- **Old slug resolves to the same repo:** `gh api repos/SeanShaffer88/SweepUninstall` returns `full_name: SeanShaffer88/Purgeon` — i.e. a GitHub rename/redirect of the same repository (created 2026-10-24), not a separate codebase.
- **Malware/flagged-file history:** web searches for “SweepUninstall malware / VirusTotal flagged” and “Purgeon uninstaller review” (2026-12-22) surfaced only the GitHub repos/releases and the old README, whose snippet itself disclosed the then-unsigned SmartScreen warning. **No public analysis, VirusTotal report, or malware flag tied to either name was found.** Label: *historical/unverified — none found in the sources checked*; absence of search hits is not proof of absence, and nothing found ties to the audited commit either way.

---

## 4. Source review of high-risk functionality (§Task 2)

Codebase shape: React frontend (`src/`, `packages/purgeon-core/src/internal/*.js` “core”) → Tauri commands (`src-tauri/src/lib.rs` registers ~180 commands) → native helpers. Two privilege patterns coexist and must not be conflated:

- **(A) In-process typed native ops** (registry/service in `registry_native.rs`, process control in `broker.rs` non-elevated path): run with the app token; the OS ACL is the boundary.
- **(B) Elevated helper processes**: the same exe re-launched via `ShellExecuteExW` verb `runas` with a closed mode argument (`--broker`, `--debloat-broker`, `--restore-broker`, `--task-broker`, `--driver-broker`, `--boot-broker`, `--operation-broker` — `broker.rs:908-923,1224ff`), speaking length-prefixed JSON over a named pipe. The helper has **no webview** (`broker.rs:1-3`).
- **(C) Whole-app elevation**: “Restart as Administrator” (`packages/purgeon-core/src/internal/api.js:146-151` → `broker::elevate_handoff`, `broker.rs:1203ff`) relaunches the full app (webview included) elevated. Optional, user-invoked.

### 4.1 UAC / privilege boundaries — strong in (B), see F-1 for (C)

- Manifest is **`asInvoker`** for all profiles (`src-tauri/app.manifest`, `requestedExecutionLevel level="asInvoker"`; `src-tauri/build_support.rs` comment: “Elevation is an explicit operation, never a requirement merely for opening the program”). Nothing self-elevates at startup.
- Helper launch is only of **its own exe** (`std::env::current_exe()`, `broker.rs:875-902`), with a fixed mode string + pipe name; there is no parameter by which the renderer can ask the helper to run an arbitrary program/script.
- Pipe security: `pipe_security()` builds an SDDL from the caller’s logon SID (`broker.rs:677-717ff`, S-1-5-5-*), single-instance pipe; client authenticates server by PID + image-name equality (`client_pipe`, `broker.rs:975ff`), server authenticates client by PID == launched helper PID **and** helper token elevated (`authenticate_client`, `broker.rs:963-973` logic at 975).
- Helper domains require elevated token (`is_elevated()` checks at e.g. `boot_native.rs:537-538,716`, `driver_native.rs:931-932,1078-1079`, `debloat_native.rs:1206-1207`, `task_native.rs:1325-1326`, `restore_native.rs:537-538,624-625`, `native_operations.rs:1557-1558`).
- **Native consent in the helper:** debloat/boot/driver/task/restore/event-log mutations call `broker::confirm_native` (`broker.rs:325-340` — a Win32 `MessageBox` in the *elevated helper*, showing the exact summary) before committing. A compromised renderer cannot spoof this click. This is materially better than a JS confirm.
- Plans are single-use, expire in 120 s (`broker.rs:207-225` `reserve_plan`/`consume_plan` ≤32 pending; `registry_native.rs:896-920` same TTL), and execution **re-checks captured state** (registry value/tree hash `registry_native.rs:1195-1225ff`; service mode `2095ff`; task definition ACL/principal in `task_platform.rs:974-1006`).

### 4.2 Registry reads/writes/deletes — typed, closed, protected-key aware

- `WriteRequest` is a closed `deny_unknown_fields` enum: `SetValue/DeleteValue/DeleteKey/CreateKey` (`registry_native.rs:1039-1075`); prepare captures prior value/tree-hash (`1092ff`), execute re-reads and refuses if changed, writes, then **reads back and verifies equality** (`1228ff`).
- `DeleteKey` on protected keys is refused in native code (`is_protected_key` gate, `registry_native.rs:1096-1098`); JS mirror in `paths.js:82-110` (HKLM non-Software, HKCC, shared Classes roots, `Software\Microsoft\Windows*` carve-outs). Registry symbolic-link values are refused for privileged ops (`registry_native.rs:52-58`), traversal goes through `REG_OPTION_OPEN_LINK` + per-component checks (`110-145`).
- Registry **import** is constrained: JS `validateRegistryText` (`import-policy.js:15-40`) requires a 5.00 header, forbids `[-key]` deletions, requires every header ⊆ approved target key, caps 8 MiB; native side re-validates via typed prepare/import (`registry_native.rs:1759ff`) under Purgeon’s own data root. Saved cleanup plans are re-validated and re-dry-run against current scan before execution (`saved-cleanup-plans.js`, `saved-plan-review.jsx`) — imported JSON does not become instructions directly.
- GAP (by design): registry/service execute runs in-process (pattern A) **without** a native MessageBox — consent is the JS dialog (which users can partially disable via `disabledConfirmations`, `api.js:130ff`). The native broker domains above do not have this gap.

### 4.3 Services — closed enum, no arbitrary binary path

- `ServiceRequest::{SetStartMode, Delete}` only (`registry_native.rs:1859-1865`); start modes mapped from a closed set {boot, system, auto, delayed-auto, demand, disabled} (`2017-2051`); `ChangeServiceConfigW` is called with `SERVICE_NO_CHANGE` for type/binary/errors etc. (`2143ff`) — **Purgeon cannot create a service or repoint a binary path through this API**. `DeleteService` at `2188`.
- Service name validation (non-empty, ≤256, no `\0/\`) at `open_service` (`registry_native.rs:1965ff`). Prepare records prior mode; execute refuses if mode/existence changed (`2113ff`).
- JS additionally refuses to delete protected/Windows-hosted services (`serviceGuard`, `backups.js:283ff` — read-only CIM + `sc.exe qprotection`).

### 4.4 Startup / persistence manipulation — opt-in, least-privilege, removable

- Purgeon’s own tasks (“Start at Sign-in”, “Weekly Maintenance”, background scan) are created only when the user enables them, through the native task catalog: `InteractiveToken` + **`LeastPrivilege`** (`task_platform.rs:690`), created **disabled**, no-overwrite, caller-SID-bound with post-hoc definition verification (`task_platform.rs:977-1006`). Legacy XML builder in JS (`tasks.js:56ff`) is explicitly “never registration authority”.
- Uninstaller removes `\Purgeon\…` and legacy `\SweepUninstall\…` tasks (`hooks.nsh:55-67`).
- Uninstall-queue continuation uses an HKCU `RunOnce` value (`queue.js:17-18`) only when the user runs a queued multi-reboot uninstall — same-user, own exe. Flagged here for completeness; not hidden persistence.
- Startup *management of other programs* (Run keys, Startup folders, StartupApproved) is a headline feature (`startup.js:3-21`) and goes through the same typed registry/task ops with backups — powerful but user-confirmed per change.

### 4.5 File/folder deletion and path handling — Recycle Bin by default; strict native path policy

- Leftover removal moves items to the **Recycle Bin** (`move_to_trash` → `trash` crate, `lib.rs:1070ff`); permanent deletion `remove_path` is restricted to Purgeon’s own data roots and refuses the updater exit-marker tree (`lib.rs:974-1021`, with a dedicated regression test at `1025ff`).
- `security::checked_path` (`security.rs:26-95`) rejects: non-drive/UNC/device spellings, `..`/`.` components, ADS (`:` after drive), drive roots, DOS device names (CON/PRN/AUX/NUL/COMn/LPTn), trailing dot/space segments, look-alike env-var tricks, anything under `\Windows`, env-root equalities (SystemRoot/ProgramFiles/AppData/…), and **any reparse-point ancestor**. `verify_handle_path` re-validates the opened handle’s final path (`security.rs:97-127`).
- JS mirrors with protected-location lists (`paths.js:48-80`: profile, SystemRoot tree, roots, generic vendor folders).
- `erase_file` (secure overwrite) requires the same checked path (via `verify_handle_path`), refuses symlinks/hardlinks/reparse, pins the parent (`lib.rs:1793-1924`). Weakness: its “random” passes use a time/PID-seeded xorshift PRNG (`lib.rs:1833-1845`) — fine for casual erase, **not cryptographic**; users needing forensic erasure should use BitLocker/Eraser-class tools. (Low)
- Residual TOCTOU: path checks run at open; the pinning code (parent pins, identity checks in `atomic_file.rs`/`updater_native.rs`) mitigates the high-value paths. A determined local attacker racing the user’s own Purgeon process is largely out of scope (same user).

### 4.6 Process spawning / command construction — the principal finding (F-1/F-2)

Positive: privileged tool resolution never trusts environment or CWD — `windows_tools::system_file` rejects separators and resolves under the OS-reported `GetSystemDirectoryW` (`windows_tools.rs:29-48`); generic `exec` is allowlisted to bare basenames {cleanmgr, dism, powercfg, sfc, vssadmin, winget} with path/colon/NUL refused (`lib.rs:714-735`, tested `737-768`); child processes run in kill-on-close jobs with timeouts/output bounds (`security.rs:220ff`, `process_io.rs`).

Negative — these Tauri commands are callable by **any script running in the main webview** with renderer-supplied strings:

| Command | Evidence | Effect |
|---|---|---|
| `run_ps(script)` | `lib.rs:660-690`: wraps input verbatim, runs `powershell.exe -ExecutionPolicy Bypass -EncodedCommand <base64(script)>` | **Arbitrary PowerShell** as the app user — or as **administrator** in whole-app elevated mode (C). |
| `launch(file,args)` | `lib.rs:846-854` | Spawn any file path with any args. |
| `run_command_line(cmd)` | `lib.rs:814-843`: `cmd.exe /d /s /c "{cmd}"` via `raw_arg` | Verbatim shell line. Primary caller passes registry `UninstallString` (`api.js:170-184`), mitigated by re-resolving the program fresh from inventory by key at action time (“never execute a renderer-supplied command”, `api.js:171`) — but the uninstall string itself is data written by the (possibly malicious) program being removed, and `cmd` quoting with embedded `"` is not further validated. |
| `track_launch(file)` | `lib.rs:1577-1600` | Arbitrary file; `.bat/.cmd` via `cmd /c`. |
| `exec(file,args)` | `lib.rs:771-810` | Allowlisted exe, **unrestricted args** (e.g. `winget install …`, `vssadmin delete …`, `dism …`). Winget IDs are regex-validated in JS (`winget.js:58,74`) but the native layer does not re-validate. |
| `write_text` / `erase_file` / `copy_file_checked` | `lib.rs:917ff,1793ff,592ff` | Arbitrary checked-path writes/overwrite (subject to §4.5 policy). |

**Assessment:** This is the standard Tauri “frontend is trusted” model taken to its maximum: the frontend *is* a full local API. It is safe **iff** the bundled JS is never compromised. Mitigations present: strict CSP (`tauri.conf.json` CSP + `index.html`: `default-src 'self'`, only `style-src 'unsafe-inline'`; JSON/meta CSP matches), no remote scripts, no `dangerouslySetInnerHTML`/`eval` found, declarative-only plugins (§4.8), validated imports (§4.2). Mitigations absent: no per-command capability split (single window holds `core:default` + all custom commands, `capabilities/default.json`), no elevated-mode command gating. **In mode (C) (restarted as admin), a single webview XSS would be full admin compromise.** Recommendation: prefer per-operation helper elevation (B) over whole-app elevation; long-term, remove/gate `run_ps`/`launch`/`run_command_line` behind typed native ops (the codebase is visibly migrating that way — registry/service already moved).

Many JS `runPS` call sites interpolate values; spot-checks show disciplined quoting (`psq()` single-quote escaping, `shell.js:32`; `Number()` coercion for PIDs, `api.js:204`) and stdin-JSON patterns for the security-software scripts (§5.1). No concrete injection from *remote* data was found; inventory-derived strings (program names, service names, paths) reaching `runPS`/`runCommandLine` are the residual surface, exercised only on explicit user action.

### 4.7 Tauri capabilities / CSP / webview

- `capabilities/default.json`: `core:default`, `core:event:default`, window min/max/close/drag, `dialog:allow-open/save`, `notification:default` — **no** `shell`, `fs`, `http`, `process`, or updater plugins. All fs/process power is via custom commands (§4.6), which Tauri capabilities do not further restrict beyond “main window”.
- CSP (both `tauri.conf.json` and `index.html`): `default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; connect-src ipc: http://ipc.localhost; object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'` — appropriately tight for a local app. `additionalBrowserArgs` disables PDF/OOUI (`tauri.conf.json`).
- No auto-updater plugin: no `tauri-plugin-updater` in `Cargo.toml`, no `createUpdater` in bundle config. Updates are the hand-rolled flow in §5.2.

### 4.8 Plugins / imports / sync (remote-data → privileged op review)

- **Plugins:** declarative leftover rules only; “legacy JavaScript never executes in the renderer” (`plugins.js:1`); manifests ≤256 KiB, ≤128 rules, protected paths refused, enablement requires a settings-stored SHA-256 approval of the exact manifest (`plugins.js:14-44`); `script()` always returns `null`. Good.
- **Settings sync:** only five validated preference fields cross machines via a user-chosen local folder (`sync.js:12-20`); no code/data files sync.
- **Saved cleanup plans / transfer packages:** schema-validated, protected-path and registry-target validation (`import-policy.js:5-40`), re-dry-run review before applying (§4.2). No path found where a file dropped into Purgeon directly becomes a command without the confirmation/plan machinery — **except** via the generic renderer commands in §4.6 if the *renderer* is the attacker.

### 4.9 Dry Run / Safe Mode (source-level)

- “Dry Run” = `planRemoval` (`backups.js:318ff`): reads state/queries services, logs “would …” outcomes; no delete/write calls in that path. Safe Mode (tool-level, distinct from Windows Safe Boot) filters removable items to score ≥90 excluding service/task/firewall (`dialog-shared.jsx:22`, enforced again in backend `backups.js:390-394`, default **off** in `settings.js:12`).
- **Windows Safe Boot** changes (persistent `safeboot` minimal/network, timeout) exist via the boot broker with exact-change native confirmation and recovery journal (`boot_native.rs:278-305`, `dialogs.jsx:1497` warns recovery needs WinRE). Powerful and potentially boot-breaking if misused — but broker-gated (§4.1). ESET removal explicitly does **not** touch boot settings (§5.1).

---

## 5. Download-and-execute paths (vendor tools + self-update) (§Task 2 cont.)

### 5.1 Security-software (antivirus) vendor removal — well pinned, with one residual

Catalog is **closed and hard-coded** (`security_software_native.rs:231-281`): AVG Clear, Avast Clear, Norton 360 Remover → `https://honzik.avcdn.net/…`; McAfee MCPR → `https://download.mcafee.com/…`; ESET is instructions-only (help URL, no download). Product matching requires exact display-name + publisher matches (`match_tool`, `:288ff`). Flow: prepare (plan, 300 s TTL) → download → verify → checkpoint → launch (`run_with_setup`, `:1440ff`), with inventory re-validation at launch (`:3392ff` tests).

- **Download:** fixed PowerShell helper reads a JSON request from stdin (`download.ps1`): HTTPS-only, host must equal the policy host on **every** hop, no userinfo/fragment/non-default port, ≤5 redirects, `AllowAutoRedirect=$false`, 180 s timeout, 128 MiB cap enforced both on Content-Length and while streaming, destination must be the native-created empty placeholder. Native side pins the file identity (create-new placeholder, no hardlink/reparse, parent pins — `updater_native.rs` `Pin`, reused here) and re-checks before/after (`security_software_native.rs:1313-1344,1419-1424`).
- **Authenticode:** `verify.ps1:4-9` requires `Get-AuthenticodeSignature` Status `Valid` **and** the signer certificate, then returns SHA-256 of the cert SubjectName DER + FileVersionInfo product/description. Native `check_signer` (`:282-288`) requires exact equality with the policy pin: Gen Digital subject hash `4d39e593…3b191edb1063e75` (shared by AVG/Avast/Norton) or McAfee `c4e73ead…a19`, **plus** exact product/description strings (e.g. “AVG Installer”/“AVG Self-Extract Package”). Failure ⇒ no launch, payload cleaned up (unless launch may have crossed, in which case state is `reviewRequired` and retry is blocked — `:1468-1490`).
- **Launch:** no arguments; via `updater_native::shell_launch` (§5.2), which validates the HKLM `exefile\shell\runas` handler is the stock direct-launch (`" %1"` template, no DelegateExecute/DDE/custom handlers — `updater_native.rs:624-728`) and verifies the returned process image path equals the pinned payload path. This closes the classic “hijacked .exe verb” hole. UAC will prompt (vendor tools request elevation themselves).
- **Residual (F-4, Medium-Low): verification pins signer+metadata, not content hash.** The vendor URLs are rolling “release” URLs; a future tool signed by the same cert with the same version-resource strings would pass even if behaviour changed. Product/description come from the (signed) version resource, so cross-product substitution needs that vendor’s signing key — defence is real but weaker than a SHA-256 pin. There is also no Purgeon-side sandboxing of the launched vendor exe (by design; it runs with user/UAC consent).

### 5.2 Self-update — opt-in check, explicit install, digest-verified launch

- Check: **off by default** (`settings.js` grep: `checkForUpdates` must be `=== true`; `updatecheck.js:83-99` returns early otherwise). When on, one HTTPS `Invoke-RestMethod` to the fixed `https://api.github.com/repos/SeanShaffer88/Purgeon/releases/latest` (`updatecheck.js:15-16,66-79`). No silent download, no silent install; portable copies refused (`planInstall`, `:107-113`; native `reserve` also refuses portable layouts, `updater_native.rs:560ff`).
- Install: explicit user action → native reservation creates `%TEMP%\Purgeon-Update-<random32hex>\Purgeon-Setup-x64.exe` as a pinned create-new placeholder (`updater_native.rs:404-470`, 15 min TTL, ≤512 MiB, ≤4 pending) → JS downloads with `Invoke-WebRequest` to that exact path (`updatecheck.js:138`, values `psq`-quoted) → native `verified_launch` re-opens the pinned handle, checks size (if stated) and **SHA-256 equality with the GitHub-recorded digest**, re-verifies identity, then `shell_launch` (runas) while pins are held (`updater_native.rs:471-530,582-590`). Mismatch ⇒ retained for review, nothing run; cancel removes by identity.
- **Residual (F-5, Medium-Low):** asset URL is taken from the API JSON without host validation in JS (`pickSetupAsset`, `updatecheck.js:49-53` — any truthy `url`), and the reference digest comes from the same API response. TLS to api.github.com (+ GitHub redirect to release-assets over HTTPS) is the sole integrity root; Purgeon’s own installer is unsigned so no Authenticode backstop exists. A compromised GitHub release/account defeats this path — inherent to the unsigned model (§3.2), not an implementation bug. Within that model, the implementation is exemplary (handle pinning, no pathname reopen race).

### 5.3 Other network surfaces

Exhaustive grep of `http(s)://`, `fetch(`, download verbs in `src/`, `packages/`, `src-tauri/src/`: GitHub API (update check, above), vendor hosts (above), `winget` subprocess (user-invoked update/install/search; IDs validated), DNS-over-HTTPS *provider settings* written to the OS (user-invoked debloat setting, `dns.js:14-16` templates), Google search opened in the user’s browser (`api.js:224`, explicit), and the fixed releases-page links. **No telemetry, analytics, account, crash-reporting, or third-party endpoints were found.** WebView2 itself is fetched by the Tauri bootstrapper at install (`webviewInstallMode: embedBootstrapper, silent` in `tauri.conf.json`) — standard, Microsoft-signed bootstrapper.

---

## 6. Supply chain and dependencies (§Task 3)

| Check | Result |
|---|---|
| Lockfiles present | `package-lock.json` (npm), `src-tauri/Cargo.lock` (496 crates). CI uses `npm ci` + `cargo … --locked`. |
| `npm audit` (local, 2026-12-22) | **0 vulnerabilities** (info/low/moderate/high/critical all 0; 160 total deps: 4 prod / 157 dev / 60 optional). Command: `npm audit --audit-level=high --json` ⇒ exit/template clean. |
| `cargo audit` (local) | **Not performed** — no `cargo`/`rustc` toolchain in this Linux sandbox and crates.io is outside egress allowlist. CI gate exists and passed for the tag (§6.1). |
| Direct Rust deps | `src-tauri/Cargo.toml`: tauri 2, tauri-plugin-dialog 2, tauri-plugin-notification 2.7.0, serde/serde_json, base64 0.22, trash 5, winreg 0.56, flate2, ferrisetw 1.2.0, sha2 0.11.1. No first-party `build.rs` code execution beyond manifest selection (`build.rs`, `build_support.rs`). |
| Direct npm deps | `@tauri-apps/api ~2.12.4`, plugin-dialog ~2.8.3, plugin-notification ^2.7.0; dev: vite 8, react 19, eslint 10, tauri-cli **2.12.4 pinned & asserted at packaging time**. |
| GitHub Actions pinning | All `uses:` pinned to full commit SHAs (`release.yml`; provenance table in `docs/SUPPLYCHAIN.md`). Top-level `permissions: contents: read`; only the `publish` job gets `contents: write`. |
| Audit gates in CI | `audit` job: `npm audit --audit-level=high` (fails build) + `cargo audit` (any RUSTSEC fails; warnings printed) with `cargo-audit 0.23.0 --locked`. Job is a `needs:` of `publish`, so a red audit blocks release. For run `49979166140`: **Dependency audit = success**. |
| Floating inputs (acknowledged) | Rust `stable` toolchain via pinned action commit but floating toolchain; Node 22/24 selectors; runner images; `makensis.exe` and WebView2 bootstrapper fetched into caches at build time. `docs/SUPPLYCHAIN.md` states this honestly (“not a complete supply-chain security audit, an SBOM”). |
| Reproducibility | **Not reproducible bit-for-bit by an outside party** (no SOURCE_DATE_EPOCH/reproducible-build claim; Windows SDK/NSIS/WebView2 inputs float). Mitigation is process-based: input-hash binding during build, payload capture/identity assertion, artifact re-download + re-verify in the same workflow, lifecycle tests (install→upgrade from pinned v1.4.2 installer SHA-256 `b8ab269d…`→reinstall→uninstall), and manifest→`SHA256SUMS.txt` generation (§3.1). This attests “the published bytes are the bytes CI built and tested from this SHA”, which is meaningful, but it is **not** independent reproducibility. |
| Tests run locally | `npm test` on this Linux host: 722 tests, **668 pass / 10 fail / 44 skipped**. The 10 failures are in Windows-path/desktop-adapter-oriented suites (e.g. `audit-ui-render`, `security-software`, `services-view`, desktop trace/marker adapters) and are consistent with running a Windows-targeted suite on Linux; the same suite on Windows runners in CI (run `49979166140`) was green. Treat local failures as environment noise, not product findings — but note native (Rust) tests could not be run at all here (no toolchain): **Not performed**. |

---

## 7. Isolated runtime verification (§Task 4) — **Not performed**

Every runtime item is **Not performed**, for concrete environmental reasons (not skipped by choice):

| Required check | Status | Why |
|---|---|---|
| Build from source in VM; compare with release artifact | **Not performed** | Host is Debian 12 Linux; no Windows VM/snapshot facility in this environment; no Rust toolchain; crates.io/Windows SDK/NSIS inputs unreachable from sandbox egress. |
| Run release binaries in Dry Run; confirm no registry/file/service/startup changes | **Not performed** | Release-asset host egress blocked (§3.1) — no bytes obtained; also policy for this audit forbids executing Purgeon on the host. Source-level evidence only (§4.9). |
| Network / FS / registry / service / process monitoring (ProcMon, Wireshark, ETW) | **Not performed** | No Windows guest to instrument. |
| Vendor download-and-execute path under observation; confirm Authenticode enforcement live | **Not performed** | As above. Code-path evidence in §5.1 (fixed helper scripts are in-tree and unit-tested with inert HTTP fixtures, `security_software_native.rs:2632ff`). |
| UAC prompts, Safe Mode behaviour, removal flows as documented | **Not performed** | As above. Documented behaviour traced in source (§4.1, §4.9); CI lifecycle/NSIS/panic-probe jobs (disposable Windows runners) passed for this tag, which is vendor/CI evidence, not independent runtime evidence. |

**Explicit safety statement:** no Purgeon executable was run at any point in this audit; the only code executed was `node --test` / `npm audit` against the JS sources on Linux.

---

## 8. Findings table

Severity is contextual: the app is *intended* to be a powerful local system tool, so “can delete a service when the user confirms” is a feature; severity reflects risk to a user using it as documented.

| ID | Severity | Category | Finding (evidence) | Impact | Reproduction / verification |
|---|---|---|---|---|---|
| F-1 | **High** (design) | Privilege boundary / renderer trust | Generic commands expose arbitrary execution to the webview: `run_ps` (`lib.rs:660-690`), `launch` (`846-854`), `run_command_line` (`814-843`), `track_launch` (`1577-1600`), unrestricted-arg `exec` (`771-810`). In whole-app elevated mode (`api.js:146-151`, `broker::elevate_handoff`) these run as administrator. Single capability file grants all custom commands to the main window (`capabilities/default.json`). | Any future XSS/frontend supply-chain compromise ⇒ code execution as user, or **admin** if the user restarted as administrator. Contrast with the excellent broker pattern (§4.1) which this bypasses. | Code inspection (above). No concrete XSS found: CSP `default-src 'self'` (both `tauri.conf.json` & `index.html`), no `dangerouslySetInnerHTML`/`eval`, declarative plugins (`plugins.js:1-44`). |
| F-2 | Medium | Command injection (latent) | `run_command_line` wraps a registry-supplied uninstall string in `cmd /d /s /c "…"` via `raw_arg` (`lib.rs:816-820`) with no quote-breakout validation. Caller re-resolves inventory by key (`api.js:171-184`), but the string originates from the target program’s installer. | A malicious/low-integrity program’s `UninstallString` containing `"` could alter the executed command line when the victim uninstalls it with Purgeon (as user; as admin in mode C). | By inspection. Exploitability depends on `cmd` parsing of the wrapped string; recommend native parsing (split exe/args, `CreateProcess` without shell) or strict reject-on-quote. |
| F-3 | Medium | Authenticity / signing | Release binaries unsigned (§3.2). Signing script silently falls back when secrets absent (`sign-windows.ps1:5-9`); packaging only *optionally* asserts validity. | SmartScreen click-through conditioning; no publisher identity; tampered same-name binary distinguishable only by digest (§3.1, which itself was not independently verified in this sandbox). | `RELEASE_NOTES.md`, `docs/SECURITY.md`, scripts cited; CI inputs cited. Verify hash per §3.1 before any run. |
| F-4 | Medium-Low | Vendor-tool verification depth | Vendor removal verifies Authenticode `Valid` + pinned signer-subject hash + product/description, but **no content SHA-256 pin**; URLs are rolling vendor “release” endpoints (`security_software_native.rs:231-281`, `verify.ps1:4-9`, `check_signer:282-288`). Gen Digital signer is shared across AVG/Avast/Norton, distinguished only by version-resource strings. | A future/different vendor binary genuinely signed by the same cert with matching metadata would be launched with UAC consent. Requires vendor key/CDN compromise — real but bounded. | Code inspection; unit tests at `:4853ff` confirm exact-match logic (and that mismatch ⇒ refuse). |
| F-5 | Medium-Low | Update-channel trust | Self-update trusts GitHub API digest+URL from one TLS response; asset URL host not validated in JS (`updatecheck.js:49-53`); no Authenticode check possible (unsigned). Native side correctly size+SHA-256-verifies on a pinned handle before runas launch (`updater_native.rs:471-530`). | GitHub account/release compromise or TLS-to-github compromise ⇒ malicious “update” would verify against its own attacker digest and be offered for UAC install. User gesture still required. | Code inspection (§5.2). Mitigation: code-sign releases (removes this class). |
| F-6 | Medium (impact) / Low (likelihood) | Destructive capability | By design: registry key/value delete, service delete & start-mode (incl. boot/system) (`registry_native.rs:1859-1865,2017-2188`), driver removal via `pnputil` (`driver_native.rs:717`), restore-point deletion (`restore_native.rs:440`), event-log clearing, persistent SafeBoot/timeout (`boot_native.rs:278-305`), debloat incl. provisioned apps, firewall rules. Backups/journals + confirmations (native MessageBox for broker domains) mitigate; JS confirmations can be partly disabled by the user. | Misclick/consent fatigue ⇒ service/driver/boot breakage; some ops explicitly irreversible (restore-point deletion, vendor removal “Purgeon cannot undo” `security_software_native.rs:19`). | Source trace (§4.2-4.4). Runtime confirmation behaviour Not performed (§7). |
| F-7 | Low | Crypto hygiene (erase) | File erase “random” passes use time/PID-seeded xorshift, not a CSPRNG (`lib.rs:1833-1845`). Path handling itself is strict (§4.5). | “Random” erase passes are predictable; zero pass unaffected. | Code inspection. |
| F-8 | Low | Secret exposure to renderer | Backup-encryption secret ring is DPAPI-protected at rest (`security.rs:139ff`, `lib.rs:513-590`) but `secret_get` returns the current secret to the renderer by design. | Renderer compromise ⇒ backup passwords ⇒ encrypted backups decryptable. Same root as F-1. | Code inspection. |
| F-9 | Info | Supply chain residuals | Floating Rust/Node/runner/WebView2/NSIS inputs; 496-crate transitive tree; non-reproducible builds (§6). Actions are SHA-pinned, audit gates block publish, and the v1.7.0 pipeline re-verified artifacts before publishing. | Standard residual risk for unsigned open-source Windows apps; no specific vulnerable dependency found (`npm audit` clean; CI `cargo audit` green for the tag). | §6 evidence. Local `cargo audit` Not performed (no toolchain/egress). |
| F-10 | Info | Persistence by design | Scheduled tasks (opt-in, LeastPrivilege, created disabled — `task_platform.rs:690`), HKCU RunOnce for uninstall queue, shell extensions (`shellmenu.js`). All user-enabled, visible in-app, removed by the uninstaller (`hooks.nsh`). | None identified beyond ordinary opt-in persistence. | Code inspection (§4.4). |

**Positive findings (verified in source, not taken from README):** asInvoker manifest; elevated helpers with no webview, typed pipe protocol, logon-SID ACL, PID/image/elevation authentication, random nonces, 120 s single-use plans with state re-check; native (non-spoofable) confirmation for broker domains; closed service/registry enums with protected-key refusal and post-write verification; `checked_path` reparse/ADS/device protections applied to mutations; Recycle-Bin-first deletions and permanent-delete confined to Purgeon’s own data; DPAPI secret storage; download helpers with per-hop host pinning, size caps, placeholder identity pinning; HKLM exe-verb hijack defence in `shell_launch`; pinned CI actions + audit-gated publish + artifact re-verification; no telemetry/account/remote-code surfaces found; plugins cannot execute JS.

---

## 9. Recommendation and required mitigations

**Verdict: USE ONLY IN A VM (or a disposable/non-production Windows machine) until the runtime checks in §10 are completed by someone with a Windows lab. Do not run the whole-app “Restart as Administrator” mode on a production host.** This is a “promising, defensively-built, unsigned power tool” assessment — not an “avoid” (no malicious indicators in source, §8 positives), and not a “safe to use” (unsigned, broad renderer bridge in elevated mode, runtime behaviour unobserved).

If you proceed (VM first):

1. Verify SHA-256 against §3.1 **before** running; expect and deliberately accept the SmartScreen warning (unsigned).
2. Prefer the portable build in the VM for evaluation; never mount host documents/shares into the guest.
3. Stay in non-elevated mode; let per-operation UAC/broker prompts do elevation. Avoid “Restart as Administrator” (mode C) on anything containing real data.
4. Leave update-check off unless you specifically want it (it is off by default); if you use in-app update, understand F-5.
5. Use Dry Run (§4.9) and Safe Mode (tool-level) for first removals; create a VM snapshot/restore point; treat vendor-removal and SafeBoot features as VM-only until personally exercised.
6. For the maintainer (required mitigations for a future “safe” verdict): code-sign releases (EV cert ⇒ SmartScreen reputation + enables Authenticode verification of the self-updater); gate `run_ps`/`launch`/`run_command_line` in elevated mode or eliminate them in favour of typed ops; parse uninstall strings without `cmd`; add SHA-256 pins (in addition to signer pins) for vendor tools with a documented rotation process; publish reproducible-build instructions or at least a full SBOM + build provenance (SLSA-style) for the release workflow.

**Residual risks even after VM validation:** unsigned-binary trust (single-channel hash), consent fatigue on a tool whose purpose is system destruction, vendor-tool trust inheritance (F-4), and the standing renderer-bridge risk (F-1) if upstream frontend code ever regresses.

---

## 10. Test plan required to close §7 (for a Windows lab)

1. Snapshot a clean Windows 11 VM (no host shares). Hash-verify artifacts (§3.1), record `Get-AuthenticodeSignature` output for both exes (expected: NotSigned).
2. Install portable build; ProcMon + Wireshark/Fiddler + registry/service/task baselining. Exercise: scan-only views, Dry Run on a seeded leftover set, one benign program uninstall, Safe Mode on/off — diff registry/FS/services/tasks/network after each; assert Dry Run = zero mutations.
3. Attempt each broker domain once (debloat toggle, driver advisory, boot SafeBoot+undo, task create/delete, restore-point create/delete) and confirm: UAC prompt, native MessageBox text matches plan, journal created, undo works.
4. Vendor path: in VM with a fake/old AVG entry, run removal with network capture; confirm only `honzik.avcdn.net` contacted, payload signature enforced by tampering a copy (bit-flip ⇒ “Authenticode trust verification failed”, no launch).
5. Updater: enable check, confirm single api.github.com request, then install path against a locally-served wrong-hash installer ⇒ native refusal, nothing launched.
6. Elevated whole-app mode: confirm admin badge, then (VM only) confirm §4.6 commands’ reachability from the renderer — to size F-1 empirically.
7. Uninstall Purgeon; confirm tasks/shell extensions/RunOnce remnants = none; confirm `\Purgeon\` and legacy `\SweepUninstall\` cleanup.

---

### Appendix — key evidence index (all line numbers at commit `850cdd8`)

- Privilege: `src-tauri/app.manifest`; `src-tauri/build_support.rs`; `src-tauri/src/broker.rs:207-225,325-340,662-717,875-923,963-975,1203-1291`; `src-tauri/src/windows_tools.rs:29-48`.
- Generic exec surface (F-1/F-2): `src-tauri/src/lib.rs:660-690,714-768,771-810,814-854,1577-1600,1793-1924`; capability file `src-tauri/capabilities/default.json`; CSP in `src-tauri/tauri.conf.json` + `index.html`.
- Registry/services: `src-tauri/src/registry_native.rs:1039-1098,1186-1259,1859-1965,2017-2195`; JS `packages/purgeon-core/src/internal/{registry,paths,import-policy}.js`.
- Paths/deletion: `src-tauri/src/security.rs:26-127`; `lib.rs:592-640,917-1021,1070-1077`; `packages/purgeon-core/src/internal/backups.js:283-420,723-780`.
- Vendor removal: `src-tauri/src/security_software_native.rs:19,231-288,1300-1490`; `src-tauri/src/security_software/{download,verify,inventory}.ps1`.
- Updater: `packages/purgeon-core/src/internal/updatecheck.js:15-151`; `src-tauri/src/updater_native.rs:404-590,624-785`.
- Dry run / Safe Mode: `packages/purgeon-core/src/internal/backups.js:318-420`; `src/dialog-shared.jsx:21-22`; `src-tauri/src/boot_native.rs:278-305`.
- Supply chain / release: `.github/workflows/release.yml` (SHA-pinned actions, audit job, publish-job SHA256SUMS generation); `scripts/{sign-windows,package-windows,verify-windows-package}.ps1`; `docs/{SECURITY,SUPPLYCHAIN}.md`; `RELEASE_NOTES.md`.
- History/rename: `README.md:32-36`; `src-tauri/tauri.conf.json:5`; `src-tauri/windows/hooks.nsh:55-67`; GitHub API repo-rename resolution (§3.3).

*End of report. Original audit constraints honoured: pinned commit used throughout; no release binary executed anywhere; no repository source modified (this report is the sole added file); findings not published outside this session.*
