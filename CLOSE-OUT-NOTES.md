# Purgeon v1.7.0 Security Audit — Close-Out Notes

- **Session date:** 2026-12-22
- **Repository:** SeanShaffer88/Purgeon (formerly SweepUninstall)
- **Branch:** `arena/24474af4-purgeon`, branched from `850cdd8b7ebbf9e1900983e09791bf20036f0d29` of `main`
- **Deliverables produced:**
  - `SECURITY-AUDIT-v1.7.0.md` (full structured audit report)
  - `CLOSE-OUT-NOTES.md` (this document)
- **Repository modifications:** none to source code. No commit, no push, no PR, nothing published outside the session, per the audit scope. The two files above are untracked additions only.
- **Headline verdict:** **Use only in a VM / disposable test machine first.** Not "avoid" (no malicious indicators found in source), not yet "safe on a production host" (unsigned binaries, broad renderer bridge in whole-app elevated mode, runtime behaviour not independently observed).

---

## 1. Scope and rules I worked under

- Pin and record the exact commit/tag/release audited; verify from source/artifacts/runtime, not from README or release notes.
- Never execute Purgeon release binaries on the host — VM/sandbox only.
- Do not modify the repository or publish findings outside the session.
- Anything that could not be checked had to be marked **"Not performed"** with a reason, not silently skipped or assumed safe.
- Final report had to include: executive summary, pinned commit/hashes/signing, findings table with severity/category/evidence/reproduction/impact, checksum/signature results, privileged-operation review, dependency/supply-chain review, runtime/VM results and limitations, SweepUninstall history note, a clear recommendation, and residual risks/mitigations.

## 2. Work performed, in order

### 2.1 Pinning and inventory
- Confirmed checkout HEAD `850cdd8b7ebbf9e1900983e09791bf20036f0d29`, tag `v1.7.0` points at HEAD, branch `arena/24474af4-purgeon`.
- Inventoried the tree (React `src/`, JS core `packages/purgeon-core/src/internal/`, Rust/Tauri `src-tauri/src/`, packaging scripts, docs, coverage evidence).
- Read `package.json`, `src-tauri/Cargo.toml`, and `src-tauri/tauri.conf.json` for versions, identifiers, CSP, bundling, and dependencies.
- Queried the GitHub API for release `v1.7.0`: assets, sizes, download counts, and GitHub-recorded SHA-256 digests (see §4 for why the API, not the asset download, became the evidence path).
- Inspected `.github/workflows/release.yml`, `scripts/sign-windows.ps1`, `RELEASE_NOTES.md`, `docs/SECURITY.md`, and `docs/SUPPLYCHAIN.md` for signing, checksum generation, and action pinning.

### 2.2 Source review of privileged operations
Traced every high-risk category end-to-end (React → JS core → Tauri command → native layer):
- **Elevation model:** manifest is `asInvoker` (`src-tauri/app.manifest`, `build_support.rs`); elevation is explicit, either (a) per-operation elevated helper processes via `runas` on Purgeon's own exe with closed mode args (`broker.rs`), or (b) optional whole-app "Restart as Administrator" handoff (`api.js:146-151`, `broker.rs:1203ff`).
- **Broker hardening:** named pipe restricted by logon-SID SDDL, random nonce, client/server PID + image-name + elevation authentication, single-use 120-second plans, state re-checks at execution, journals, and a **native Win32 MessageBox confirmation inside the elevated helper** (`broker::confirm_native`, `broker.rs:325-340`) for debloat/boot/driver/task/restore/event-log domains.
- **Registry/services:** closed typed enums in `registry_native.rs` (`WriteRequest` :1039, `ServiceRequest` :1859), protected-key refusal, reparse/link refusal, post-write read-back verification, closed service start-mode set with `SERVICE_NO_CHANGE` for binary path (no service creation/repointing possible through this API).
- **File deletion:** Recycle Bin via `trash` crate as default; permanent `remove_path` confined to Purgeon's own data roots (`lib.rs:974-1021`); `security::checked_path` rejects roots, UNC/device/ADS spellings, `..`, DOS device names, `\Windows`, env-root aliases, and reparse ancestors.
- **Process spawning:** `windows_tools::system_file` resolves tools only under the OS-reported system directory (never env/CWD); generic `exec` allowlist at `lib.rs:714-735`; kill-on-close job containment in `security.rs`/`process_io.rs`.
- **Dry Run / Safe Mode:** confirmed `planRemoval` (`backups.js:318ff`) is read-only in source, and the tool-level Safe Mode filter (score ≥90, excluding service/task/firewall) is enforced again in the backend.
- **Persistence intentionally created by Purgeon:** scheduled tasks via native catalog (InteractiveToken + LeastPrivilege, created disabled, `task_platform.rs:690`), HKCU RunOnce for the uninstall queue, shell-menu entries — all opt-in, in-app visible, removed by the uninstaller hooks.

### 2.3 The two download-and-execute paths (deep dive)
- **Vendor AV removal** (`security_software_native.rs`, `download.ps1`, `verify.ps1`): closed hard-coded catalog (AVG/Avast/Norton via `honzik.avcdn.net`, McAfee via `download.mcafee.com`, ESET instructions-only); download helper enforces HTTPS + exact host on every redirect hop, ≤5 redirects, 128 MiB cap; payload written to a native pinned create-new placeholder; verification requires Authenticode `Valid` plus exact signer-subject hash and product/description match; launch passes no arguments via `shell_launch`, which also validates the HKLM `exefile\shell\runas` handler isn't hijacked.
- **Self-update** (`updatecheck.js`, `updater_native.rs`): check is off by default and only queries `api.github.com/.../releases/latest`; install is an explicit user action, refused for portable copies, requires a GitHub-recorded digest, downloads into a pinned `%TEMP%\Purgeon-Update-<random>` reservation, SHA-256+size verified on the pinned handle before `runas` launch. No Tauri auto-updater plugin exists.
- **Other network surface:** exhaustive grep for URLs/`fetch`/download verbs found no telemetry, analytics, accounts, or crash reporting — only GitHub (update), winget subprocess, optional DoH provider settings, and explicit browser opens.

### 2.4 Tauri/CSP/webview and import/plugin surfaces
- `capabilities/default.json` grants only core/window/dialog/notification — no fs/shell/http plugins. CSP in both `tauri.conf.json` and `index.html` is `default-src 'self'` with only inline styles allowed.
- Searched for `dangerouslySetInnerHTML`, `eval`, `innerHTML` — none found.
- Plugins are declarative-only (`plugins.js`: "legacy JavaScript never executes"; `script()` returns `null`; manifest hash approval required).
- Imports (registry text, saved cleanup plans, sync settings) are schema/path/target-validated and re-dry-run before use (`import-policy.js`, `saved-cleanup-plans.js`, `sync.js`).

### 2.5 Supply chain
- Read the release workflow: all actions SHA-pinned, `contents: read` by default, audit job (`npm audit` high/critical + `cargo audit`) gates publishing, build job re-downloads and re-verifies artifacts, `SHA256SUMS.txt` is generated in the publish job from the verified manifest.
- Checked run `49979166140` for the audited commit via `gh run view --json jobs`: all six jobs `success`.
- Ran `npm audit --audit-level=high --json` locally: **0 vulnerabilities** (160 deps).
- Ran the JS test suite locally: 722 tests — 668 pass / 10 fail / 44 skip (see Errors, §5).
- Documented floating inputs honestly noted in `docs/SUPPLYCHAIN.md` (Rust `stable`, Node selectors, runner images, WebView2/NSIS build-time downloads) and the absence of bit-for-bit reproducibility.

### 2.6 Historical SweepUninstall check
- In-tree rename/migration notes (`README.md:32-36`), retained legacy identifier `com.seanshaffer.sweepuninstall` and legacy data/task/shell names.
- `gh api repos/SeanShaffer88/SweepUninstall` resolves to `SeanShaffer88/Purgeon` — same repo, renamed.
- Web searches for malware/VirusTotal associations for both names found only the repos/releases; no flagged-file analyses tied to either name. Recorded as historical/unverified, absence-of-evidence only.

### 2.7 Report production
- Wrote `SECURITY-AUDIT-v1.7.0.md` with the required structure: executive summary, pin table, checksum/signing status, findings table F-1…F-10 with file:line evidence, privileged-operation review, download-path review, supply-chain review, "Not performed" runtime section, SweepUninstall note, recommendation, mitigations, VM test plan, and an evidence index.
- Re-verified key line numbers with `grep -n` immediately before writing (run_ps :660, exec allowlist :714, run_command_line :814, launch :846, track_launch :1577, erase :1793, vendor policy :231, check_signer :282, service prepare/execute :2053/:2095, etc.) so citations are exact at this commit.

## 3. Errors encountered (and how each was handled)

1. **Release asset downloads failed repeatedly — `EOF` from `release-assets.githubusercontent.com`.**
   - `gh release download v1.7.0` failed on the first combined attempt, then on 9 further per-file retries (SHA256SUMS.txt, Setup exe, Portable exe), and a direct `curl` via the API asset URL returned `302` with 0 bytes.
   - Cause: that host is outside this sandbox's egress allowlist. It is an environment limitation, not a checksum mismatch.
   - Handling: recorded checksum verification and Authenticode inspection as **Not performed (blocked)**; used the GitHub API asset `digest` fields as the hash evidence and the in-tree publish workflow (hash re-verification before `SHA256SUMS.txt` generation) as process evidence. No binary was ever obtained or executed.
2. **CI run logs also unreachable** — `gh run view --log` failed with `EOF` from `results-receiver.actions.githubusercontent.com`.
   - Handling: switched to `gh run view --json jobs`, which worked and showed all jobs `success` with matching `headSha`.
3. **No Rust toolchain in sandbox** — `cargo: command not found`, no `rustc`, no `signtool`/`osslsigncode`/`pwsh`.
   - Handling: local `cargo audit` and any source build marked **Not performed**; relied on the CI audit job's recorded success for the tag, clearly labelled as CI evidence, not independent verification.
4. **JS tests: 10 failures on Linux** (`npm test`: 668 pass / 10 fail / 44 skip).
   - The failures cluster in Windows-path/desktop-adapter suites (`audit-ui-render`, `security-software`, `services-view`, desktop marker/trace adapters, etc.).
   - Handling: re-ran once to enumerate the failing test names; assessed them as Linux-environment noise because the same suite passed on Windows runners in CI for this commit. Explicitly did **not** claim the suite passes universally from the Linux run.
5. **GitHub issue search API error** — `search/issues` without `is:issue`/`is:pull-request` returned 422.
   - Handling: dropped that query path; used repo/release API + web search instead. Low impact.
6. **Web search noise** — generic VirusTotal explainer articles dominated results for "SweepUninstall malware VirusTotal".
   - Handling: treated as no-signal; only the actual repo/release pages were cited, and the "no associations found" conclusion was downgraded to unverified/absent-in-sources-checked.

No errors were caused by the audited code during review; every failure above was sandbox/network/tooling, and each is disclosed in the report rather than smoothed over.

## 4. "Fixes" applied during the audit

No product code was fixed — the scope forbade modifying the repository, and the findings are reported, not patched. Fixes here means audit-process corrections:

- Switched evidence-gathering from direct downloads (blocked) to `gh api .../releases/tags/v1.7.0` digests + workflow source, and labelled the resulting gap honestly instead of inferring a pass.
- Switched CI evidence from log download (blocked) to the jobs JSON endpoint.
- Replaced the failed combined release download with per-pattern downloads and retries before concluding egress was the blocker (so the blocker claim is evidence-based, 9 attempts, all `EOF`).
- Ran `npm test` twice (full run, then failure-name extraction) to distinguish "10 failures" from "unknown failures".
- Verified every cited line number with targeted `grep -n`/`sed -n` reads immediately before writing the report, after several long truncated outputs.
- Narrowed several initially broad greps (e.g. `runPS`, `http`) into targeted reads of the actual call sites, quoting helpers (`psq`), and helper scripts, to avoid false-positive findings from test fixtures.

Suggested product fixes are listed as mitigations in the report (§9), notably: code-sign releases; gate/remove `run_ps`/`launch`/`run_command_line` in elevated mode or replace with typed ops; parse uninstall strings without `cmd`; add content-hash pins for vendor tools; publish SBOM/provenance.

## 5. Traps and pitfalls noticed (for whoever continues this)

1. **Two elevation models that look alike but aren't.** Per-operation broker helpers (no webview, native confirm — strong) vs whole-app "Restart as Administrator" (webview elevated — the F-1 risk). Conflating them overstates or understates safety depending on direction.
2. **`-EncodedCommand` looks like obfuscation; it isn't here.** Native code base64-encodes PowerShell for quoting safety, but the readable scripts live in the JS core and in `src-tauri/src/security_software/*.ps1` — audit those, not the encoding.
3. **Unsigned fallback is silent by design.** `sign-windows.ps1` proceeds unsigned when secrets are absent, and packaging only asserts a valid signature *if* cert env vars exist. Reading only the workflow's secret-passing line would wrongly imply releases are signed.
4. **`SHA256SUMS.txt` is generated at publish time**, deliberately outside `verified/release` (the package verifier requires exactly two assets in that directory). Looking for it as a build output misses the actual trust step.
5. **PE machine-type trap:** both outer exes are 32-bit NSIS stubs (0x14C) by design; the x64 guarantee applies to the payload `purgeon.exe` (0x8664), asserted separately. Flagging the stubs as "wrong architecture" would be a false positive.
6. **"Safe Mode" ambiguity:** Purgeon's tool-level Safe Mode (leftover filtering) vs Windows Safe Boot (broker-mediated, persistent, potentially boot-affecting) are different features with different risk. ESET removal touches neither boot setting.
7. **Vendor signer is shared:** AVG/Avast/Norton all pin the same Gen Digital cert hash; products are distinguished only by version-resource strings. "Signer pinned" alone overstates the guarantee — hence F-4.
8. **Update trust is circular without signing:** digest and URL come from the same GitHub API response. The native pinned-handle verification is excellent against truncation/replacement races, but cannot defend against a compromised release itself (F-5).
9. **Legacy JS helpers that look authoritative but aren't:** `taskXml` in `tasks.js` is display-only ("never registration authority"); the native task catalog is. Similarly `plugins.js` `script()` returning `null` is a deliberate kill-switch, not a stub bug.
10. **Single-commit clone:** this checkout has one squashed commit, so history/blame archaeology locally is impossible; tag/release facts had to come from the GitHub API. (Also: `git log --all | wc -l` returning "1" initially looks like a broken clone — it isn't.)
11. **Test-count trap:** 10 Linux test failures ≠ product defects, and CI green ≠ independent runtime verification. Both directions were called out explicitly.
12. **README/release-notes claims** (e.g. "never deletes…", dry-run descriptions) were treated as hypotheses and re-verified in code — several held up (dry-run read-only, protected-key refusals), which is noted as verified-in-source, not assumed.

## 6. Observances (things worth recording beyond the findings)

- The codebase is visibly mid-migration from generic shell-outs (`reg.exe`/`sc.exe`/PowerShell) to typed native operations — comments like "Batch 1 of the typed-operations migration" and the exec-allowlist rationale at `lib.rs:692-713` show deliberate intent. Residual generic commands (F-1/F-2) are the tail of that migration.
- Test fixtures are extensive and adversarial (reparse races, hardlink swaps, truncated downloads, signer/product mismatches, journal-lock contention) — the safety culture is real, though native tests could not be re-run in this sandbox.
- The publish pipeline's double verification (build-time manifest → artifact re-download → re-verify → checksum generation) is more rigorous than most unsigned OSS releases; the gap is authenticity (no signing key), not process sloppiness.
- Installer hooks (`hooks.nsh`) use `powershell -ExecutionPolicy Bypass` only with fixed, input-free command strings — normal for NSIS, but worth noting because the same flag appears in the much more concerning generic `run_ps` path.
- Whole-app elevation is presented in the UI as a normal menu item ("Restart as Administrator", status-bar button). Given F-1, surfacing a caution there would be a cheap risk reduction.
- Prior-installer pinning in CI (v1.4.2 Setup SHA-256 hard-coded in `release.yml`) is a nice supply-chain touch: upgrade-path testing against a known-good binary rather than "latest".

## 7. Limitations and open items

- **Runtime verification: entirely Not performed** (no Windows VM, no Rust toolchain, asset egress blocked). Required next step is the VM protocol in the report §10 before any production-host use.
- **Local cargo audit / Rust tests: Not performed.** CI evidence exists for the tag but is vendor-run.
- **Checksum/Authenticode direct inspection: Not performed** for the same egress reason; API digests recorded for users to verify with `Get-FileHash`.
- Search-based history checks are shallow by nature; "no malware associations found" should be re-checked with VirusTotal/hash lookups once binaries are obtainable in a proper lab.
- Findings F-1/F-4/F-5 are design/trust findings; none was demonstrated exploitable end-to-end within this audit's constraints.

## 8. Final state

- Branch `arena/24474af4-purgeon` at `850cdd8`; working tree clean except the two untracked documents (`SECURITY-AUDIT-v1.7.0.md`, `CLOSE-OUT-NOTES.md`).
- No commits made by me, nothing pushed, no PR opened, no release binary executed, no external publication — per scope. If these notes/report are to enter the repo history, that is a maintainer decision outside this audit.
- Recommendation stands: **VM/disposable-machine use only**, verify hashes before any run, avoid whole-app admin mode on real machines, and complete the §10 VM protocol before reconsidering.
