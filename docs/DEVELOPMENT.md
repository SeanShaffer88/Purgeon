# Development record

## 2026-12-30: Historical exact latest-stable upgrade qualification

The one-time workflow introduced at e2345224bb430dbf64590eb26c53953a9be546c8
qualified only the already-built c18520540de6482e942f1e1d6b9ffbaa30ee0f9e
candidate (tree 1dd6ee1420419bc3def1d7336d15eaae92c4692f). The workflow
is retired from later candidates so unrelated PR updates do not repeat the
same historical qualification. Its successful
[run 52779603154](https://github.com/SeanShaffer88/Purgeon/actions/runs/52779603154)
and existing artifact are unchanged.

- Original successful Build run 52774998114, Purgeon-windows artifact
  18250959364, archive SHA-256
  56d6606339c73a1760f290de1a25a73507fabc5b9f24157764f335aa385197ae.
  Archived package inputs matched the exact candidate source.
- Prior published v1.7.0 Setup SHA-256
  1b8bf04c10927026947ffd6036ed08d11cc9a4629f66f6b474a1442c544d0399.
- Tested v1.8.0 Setup SHA-256
  c0f2f831143d37af9b11f3758b6ddd132a7f978df8c11e76749d98e518a2aadb;
  installed payload SHA-256
  039cd6662c99c30a3ca60cd129124c1fa19d48868ce89f6bad178246bc79a924.
  Verified companion PAF SHA-256
  67236491912f400fcb17223f95ed706daf37142f1d5ee2caaf2d356cca4f69d8.
- Sanitized qualification evidence artifact 18252489762, archive SHA-256
  5d92d857f4c60367a20ac818ec45fdd75857a6be38e7d56c548050fe401dd909.
  Its provenance.json SHA-256
  fc11c8862bee2f040c3d9a9287a4879c80b2edfaafabdbf1fa6ec44cf756e5a7
  and result.json SHA-256
  2853bb13c66750633b956dea5f5981a84cfb5aba4deccbd5c21f1f72a4c69251
  were independently checked against the downloaded evidence.

The disposable GitHub-hosted runner passed prior installation, exact
installed identity, candidate upgrade, reinstall and uninstall, with all
ten installed CLI checks and four inert preservation sentinels. This is
silent installer lifecycle evidence only; no GUI, live backup/recovery,
running-instance upgrade, PAF upgrade, or physical Windows-client/VM
qualification is claimed. It does not qualify any subsequently rebuilt
package or current successor bytes. Fresh exact package verification and
applicable full gates remain required under
[RELEASE-PROMOTION.md](RELEASE-PROMOTION.md).


## 2026-12-30: Hold supplied recovery lease through native execution

Registry write, registry import and service configuration used to validate an
optional recovery lease under the lease store lock, then release that lock
before their synchronous native work. A concurrent release could retire the
exclusive root handle and parent pins while the admitted operation still ran.

A private single-owner guard now borrows the existing lease under the same
admission lock and keeps it busy until the operation returns, including
rechecks, readback and normal error exits. Competing release, validation and
named-child admission refuse during that interval. The global mutex is not
held across backend calls. Unknown/colliding tokens and a poisoned store fail
closed. The no-token route and existing named-child durable marker protocol
are unchanged. The in-process guard is not a crash journal, transaction,
rollback mechanism, provider-level identity lock or atomicity guarantee.

Planned regressions use fresh owned scratch leases and the existing private
scripted registry/service backends: cross-thread release refusal, independent
roots, normal exit/error/unwind, mutual exclusion with the named-child marker,
token retirement, unchanged inert journal, and actual dispatch rechecks and
readback while held. The original tokenless dispatch success cases remain.
No predefined Registry or SCM effects are performed by these fixtures. The
source-only preparation does not claim test execution, native recovery
qualification or a release.



## 2026-12-30: Registry grammar and admission regressions

Additional test-only cases check the exact exported hive spelling without
conflating CurrentControlSet and a numbered ControlSet; export public
refusal for invalid extension and unsupported hive; round-trip escaped
quoted value names containing an equals sign and long multi-line hex
without retargeting a following key; compiled-value second-read failures
with the original preparation warning; and an actual scripted DeleteValue
plan retaining the existing raw value and refusing a changed observation.

The established fresh process-locked private application-hive fixture also
checks that an owned value containing a line break cannot be exported, then
removes only that fixture value and verifies the original tree output.
No predefined registry keys or SCM are used. Production guards, parser,
caps, deletion primitives and native scope are unchanged. These are planned
regression assertions until the exact hosted run; no coverage or release
claim follows from source changes alone.


## 2026-12-30: Registry and service plan boundary evidence

The private write and service prepare/execute seams retain real plan
reservation, caller binding, single-use consumption, optional recovery lease,
read rechecks and native access ordering. Only their existing IO boundaries
are substituted. The existing admission fixture checks cross-kind dispatch,
invalid supplied leases, a foreign-caller inert record, changed prepared
state, changed held state, exact scripted success and consumed-plan refusal.
Each test holds one uniquely identified plan at a time and retires only its
own record; it does not reset shared broker state or change plan expiry.

The export test now uses actual preparation, substituting only the read
observation. It checks containment, extension, existing leaf, invalid key,
observation refusal, the encoded import-size limit, exact synthetic UTF-16
output and a late destination collision. Output is a fresh checkout-owned
fixture and both success and collision consume their plans. No predefined
Windows registry keys, production files or SCM services are accessed by
these tests. Native provider behavior and full release qualification remain
separate, including the existing recursive deletion limitation.


## 2026-12-30: Cleaner scan command and refusal evidence

The existing single global-batch test exercises the actual begin, cancel,
finish and asynchronous list command functions with checkout-owned fixtures.
It checks the serialized v1 scan envelope, stale and busy IDs, canceled
scans, per-root and batch budgets, missing and complete scans, the exact
direct-file row, and untouched fixture bytes.

The private scan decision function also accepts mapping observations and a
budget predicate. Production still measures elapsed time from the original
start and uses the same clamped limit and drive-mapping probes. Synthetic
observations test the actual refusal checkpoints, including after rows have
been accumulated and a changed mapping during a missing-root observation.
Every refusal discards rows. Tests do not remap a real drive, simulate a
preemptible filesystem call, or establish native device identity, atomic
snapshot, full Tauri IPC, or release qualification.


## 2026-12-30: Registry import dispatch admission

The private effect seam exercises the actual import execute path, retaining
single-use plan consumption, caller binding, optional recovery lease check,
and bounded held-file digest verification before any registry effect. The
checkout-owned fixture checks wrong-kind, invalid supplied lease, same-size
changed file, oversized file and missing file refusal, and confirms consumed
plans cannot be reused. An unchanged fresh plan reaches only a scripted
registry backend, with the exact parsed value and caller, not a real key.
This is not live registry, SCM or native provider qualification.

Recursive key deletion remains a separate release limitation. The previous
tree observation walks held child handles and refuses observed links and
incomplete reads, but deletion still calls the recursive API by name under
a reopened parent. A fresh held-parent/leaf observation could narrow the
check-to-delete window; it cannot establish that the API will recursively
act only on the objects observed, or that no link or subtree was introduced
after the check. No deletion primitive, access rights, or atomicity claim
has been changed in this slice. Independent isolated Windows evidence and
a verified identity-preserving deletion design are still required.

References:
- https://learn.microsoft.com/windows/win32/api/winreg/nf-winreg-regdeletetreew
- https://learn.microsoft.com/windows/win32/api/winreg/nf-winreg-regdeletekeyexw


## 2026-12-30: Typed service status and ordered observations

Service absence and an already-marked-for-deletion result now depend on the
actual SCM error code (1060 and 1072), not digits in a localized message.
Other errors remain errors. Single-use plan consumption, the recovery lease,
SCM access rights, and the query/change order are unchanged.

The private scripted service checks require exact read and mutation handle
identities, ordering, and close operations. They test refusal of changed
state, ambiguous errors, failed observations, and unverified configuration.
A successful deletion request or true marked-for-deletion status means SCM
accepted or previously accepted the request, not that final removal occurred.
The tests open no real SCM handle and change no service or registry key.
Native Windows behaviour and release eligibility remain separate gates.

## 2026-12-30: Bounded registry value enumeration

An indexed Windows registry enumeration obtains metadata, then reads the value
data. A changed name, type, size or second-call failure now aborts the whole
read rather than returning a truncated name or a partial list. Exact duplicate
names, invalid UTF-16 names and excessive cumulative data also fail closed.
The cumulative raw UTF-16 name plus value-data budget is 64 MiB per enumeration;
the existing 1 MiB per-value limit remains. This bounds the raw data retained,
not total process memory. Named and unnamed values retain their original order.

The scripted tests exercise the production decision function without opening or
changing the Windows registry. They do not prove native API behavior, detect
every possible concurrent edit (including equal-size data changes), or provide
an atomic registry snapshot. Native read-only and release qualification remain
separate requirements.


Registry value names containing an embedded NUL are also rejected. Windows
uses a NUL-terminated name; the supplied name must not refer to a different
value than the one displayed for review. The default (empty) name remains
valid. Preparation rejects invalid names before reading an actual key; the
single-write and whole-import preflight reassert this rule before effects.
The synthetic tests verify that a late invalid import name cannot allow an
earlier effect through the decision function.


For direct native API coverage, a separate test creates an entirely new private
Windows application hive in a fresh checkout-owned directory. It passes only
the returned process-locked handle to the readers/writers, with no HKCU/HKLM
key path or real installed data. It checks unnamed and named raw values,
missing values, rejected ambiguous names, exact enumeration and deletion,
and persistence after closing/reopening read-only. A failed fixture never
falls back to a system key. This is a test-only mechanism: no installed or
production registry operation, privilege change, or full guest qualification
is implied. The test must run on Windows and retain its actual results.


The compiled and inventory single-value readers now share their bounded
two-call logic while retaining their distinct size and raw-type policy.
A conflicting observed type or byte count, including a smaller second
result, refuses the read rather than being accepted as the verified state.
The tests distinguish missing values, first/second failures and valid empty
data. The native application-hive fixture also exercises the 32 KiB compiled
reader limit and direct subkey enumeration. This is not an atomic snapshot.

Reference: https://learn.microsoft.com/windows/win32/api/winreg/nf-winreg-regloadappkeyw

Reference: https://learn.microsoft.com/windows/win32/api/winreg/nf-winreg-regenumvaluew

## 2026-12-08: Typed registry, service and elevation operations (migration Batch 1)

The core's reg.exe, sc.exe and net.exe call sites now use typed native
operations in `registry_native.rs`: `registry_query`, `registry_write`,
`registry_export`, `registry_import`, `service_config` and `admin_check`.
The core side lives in `packages/purgeon-core/src/internal/registry.js` and
keeps the old result shapes, so callers keep their error text checks.
Mutations run through single-use prepare/execute plans. A plan captures the
prior state. Execute checks the caller SID and the captured state again
before it writes, then reads the result back. Key deletion also passes a
native copy of the core's protected-key test. Export and import files must
stay inside the app data folder. The import target binds every file section
to the approved key. The generic exec allowlist no longer holds reg.exe,
sc.exe or net.exe. PowerShell scripts that name those tools stay unchanged;
they are a later batch. The uninstall command line path stays dynamic by
design.

## 2026-11-05: Uninstall queue recovery

The queue writes a per-item launch intent and installer evidence before starting
an uninstaller. A confirmed result is written before the leftover scan. An
interrupted launch requires user review and can proceed to a scan only. A failed
scan can be retried without launching the uninstaller again. Queue writes check
the current revision. A saved restart requirement blocks subsequent launches
until the sign-in resume request acknowledges it. Cleanup retires only selected
items with confirmed
removal results.

## 2026-11-05: Updater exit marker identity

The desktop watch uses a no-argument native command to inspect the installer
marker beside the running executable. Freshness and retirement use the same
validated regular-file handle, with the directory ancestors pinned. A valid
fresh marker can still request the normal log flush and quit when the
installation allows reading but denies deletion. The fallback leaves the file
in place. Generic state deletion refuses the updater marker, including a
directory with that name.

## 2026-11-05: Isolated PE architecture reads

Program Insights and Explore use the same native architecture command. A bounded
batch goes to an inert current-executable worker through an authenticated named
pipe. The parent assigns its kill-on-close job before sending a versioned request.
Only read-only PE header inspection is supported. A file that cannot be read
returns an unknown entry in place. A worker failure returns a redacted diagnostic
and leaves the batch uncached so the next ordinary request can retry.

The separate release-profile `packaged-panic-probe` fixture injects a panic only
after worker authentication. Its headless parent checks the authenticated marker,
Windows abort status and confirmed worker termination, then reads its own x64
header through the same adapter. Default packages refuse the fixture command.

## 2026-11-05: Remove AV plan retention

The native manager retains up to 64 in-memory plans. When a valid plan is ready
to publish at capacity, it replaces the oldest failed, cancelled or acknowledged
plan that has no held review or in-flight reference. Active plans and plans
requiring review still block publication. Recent retained plans remain available
for status; retired IDs cannot launch again. Retirement leaves checkpoints and
payloads untouched, and status for an evicted ID uses the existing checkpoint
fallback. The launch reference stays live until native effect handles close so
cleanup cannot overlap retirement of its plan.

## 2026-11-04: 1.6.0 checkpoint ownership

`NativeEffects` owns the exclusive launch-intent file immediately after creation,
including write/sync failures. Windows `FILE_SHARE_READ` permits reading while denying
writes and DELETE-capable review pins through launch and cleanup/status finalization.
The public launch call's bounded effects lifetime releases the handle; process exit
also releases it. The marker is never automatically removed or retried. Valid metadata
becomes explicitly acknowledgeable after release; physically partial/invalid JSON
remains unreadable and requires manual review. Existing manager-to-state lock order
and native/core/UI boundaries are unchanged; a separate lock module is unnecessary.

Regressions use inert payloads, an independent manager, bounded owner coordination
and an owned child process; no utility, installer, UAC or VM is executed. Partial-write
coverage simulates truncation after actual native persistence, rather than claiming
an OS write/sync failure was induced. Post-release ancestor validation requires the
controller context because this worker's sandbox denies user-profile ancestor pins.

Metadata and package examples target stable `1.6.0`; PR98's refresh-admission fix is
already included. Full gates, fresh manual coverage review, independent audit and
release artifact verification remain controller work. Live vendor removal, UAC,
Safe Mode and utilities outliving Purgeon remain **UNVERIFIED**. Existing Windows CI
and installer checks do not qualify those flows. Earlier beta/alpha and canceled-work
records below remain historical. See [release notes](../RELEASE_NOTES.md).

## 2026-11-04: beta preparation and deferred Remove AV race

Current metadata and package consumption examples target `1.5.0-beta.1`.
PR91–96 merged with successful final-head Windows tests/builds (publish skipped),
as shown by the controller's captured GitHub records. PR91's independently audited
manual coverage baseline is activated by its merge; subsequent review records
retain their historical wording and require their own independent review evidence.
Fresh beta gates and exact identity proof for all 296 measured files remain pending;
no fresh coverage result, installer qualification or publication is claimed here.

The refresh-completion invalidation described below does not cover refresh admission:
a concurrent plan can still use the previous inventory while its replacement helper
runs. That stale-eligibility race is the next implementation slice, without a fix in
this preparation. Live vendor execution, UAC, Safe Mode and utilities outliving the
app remain UNVERIFIED; disposable CI installer tests do not qualify those AV flows.
See [release notes](../RELEASE_NOTES.md) for unsigned-beta limits and rollback to
1.4.3 while retaining data/backups/checkpoints/reviews. Earlier version, candidate,
no-release and canceled-beta records remain historical.
## 2026-11-04: Remove AV implementation and qualification limits

The current Remove AV slice adds a dedicated inventory and vendor-utility workflow;
see [the user guide](../README.md#remove-av) for supported products and official
procedures. Native inventory reads SecurityCenter2 antivirus, antispyware and
firewall registrations plus HKLM/HKCU uninstall entries in both registry views.
Source failures remain visible, and stale WMI evidence does not prove installation
or active protection. Unsupported and enterprise products remain visible; Defender
has no removal action and ESET remains instructions only.

Every native inventory refresh invalidates cached preparation eligibility before
processing helper results. A rejected snapshot or recovery-discovery failure leaves
no products eligible for new plans; existing operations and retained reviews remain.
Successful refreshes preserve stable product IDs and partial-source behavior.

The native policy uses fixed official AVG Clear, standard Avast Clear, Norton 360
Remover and McAfee MCPR consumer downloads. Generic Avast One is unsupported.
Publisher policy was observed from official downloaded payloads on 2026-11-04 by
static inspection, without execution. Windows Authenticode trust, exact signer
subject DER identity and product metadata must match; leaf certificate thumbprints
are not pinned. A vendor identity or metadata change fails closed pending review.
The verified payload remains pinned through launch.

One native utility may run at a time. Each launch has a nonsuppressible confirmation,
prelaunch cancellation and an exclusive persisted checkpoint; persistence failure
halts launch. Previous attempts block fresh plans until explicit acknowledgment
that the user reviewed the attempt and the utility, including any elevation prompt,
has closed. Uncertain launches have no automatic retry. Launch status never means
removal completed and provides no undo. Retained payloads may remain after review
until future explicit cleanup of owned files. No silent/forced-removal switches,
automatic boot changes or reboot are supplied.

[Antivirus Removal Tool](https://antivirus-removal-tool.com/) is background reference
for the inventory workflow and stale-WMI caveat, not a bundled dependency or a
27-vendor support catalog. Archived local checks passed: 682 JavaScript tests,
222 native library tests plus 2 manifest tests (2 existing ignored), lint, types,
build, packed-consumer, formatting and strict x64 Clippy (exit 0 each). The
[qualification candidate](../coverage/reviews/security-software-removal.json) binds
all 296 measured files to source commit `a310361985bee098e88995b73047766d7b59ccd4`
and retains passing manual policy comparisons and the historical floor failure.
The candidate activates only after independent qualification review, passing
final-head checks and PR merge. No AV remover was executed. Live UAC, vendor UI, Safe Mode and
utilities outliving the app require manual vendor-flow testing in a disposable
Windows VM; source/unit fixtures cannot prove these behaviors. No version tag or
release is prepared for this slice.

## 2026-11-04: bounded coverage policy transition

[CONSTRAINTS.md](../CONSTRAINTS.md) and [coverage/policy.json](../coverage/policy.json)
record the owner-approved manual review gate. Review existing v2 source reports
against the last reviewed baseline; retain baseline/report comparisons and explicit
failure-path evidence for future changes. See [the procedure](../coverage/README.md).
Automated CI ratchet enforcement and new browser instrumentation are deferred;
existing collectors, reporters, CI checks and dependencies are unchanged.

The [measured baseline candidate](../coverage/baseline.json) binds complete matching
Node/native evidence to source commit 448ad8f2b51f163f35f34e99fc5e16ab65b01b73.
Independent review approved the evidence. Adoption requires PR91's merge after
all required checks pass for its final head; local gates passed as
recorded in [reliability validation](RELIABILITY_VALIDATION.md).
The one-time PR91 legacy transition does not claim historical floors or 85%
pre-transition changed-line coverage passed. No baseline is fabricated or reset.

## Reusable feature package

See [ADR 001](adr/001-reusable-feature-package.md) and the
[core consumption guide](../packages/purgeon-core/README.md). Canonical backend
code and the pure CLI parser live in `packages/purgeon-core/src/internal`;
application paths are compatibility wrappers. Public feature facades expose fixed
channels through explicit runtime ownership and serialized approval. Tauri dialog
methods, the update-exit watcher, DOM language application and CLI dispatch stay
app-owned. No UI design change is included.

Run `npm run test:package` to pack and install the actual dependency-free artifact
offline with scripts disabled into a temporary consumer outside the repository. It retains the
verified tarball and SHA256 under `out/core`; CI also runs this gate. Existing app
tests continue to test compatibility wrappers; static source assertions inspect
canonical files. Package sources are included in lint, incremental type checks
and coverage inventory. Coverage floors and live Windows qualification remain
unestablished for this extraction. App and core metadata are aligned at
`1.5.0-alpha.1`; the controller must verify real NSIS filename behavior before release preparation.

## 2026-10-29: resource and latest UI/defaults validation

All 25 approved resource source changes passed independent review. The latest
Services-tab and Groups-row navigation-toggle revision passed the full safe
JavaScript suite (326/326, zero skipped), ESLint, TypeScript and production build
(all exit 0). Native formatting, strict x64 Clippy and tests passed earlier on the
unchanged native source: 55 unit and 2 manifest tests; two read-only probes were
ignored by default. The Event Logs read-only probe separately passed with 1,186
rows, 361 readable metadata results and 825 unknown results. No mutation was run.

Installer detection, startup monitoring, resource alerts and automatic size
history default off. Saved explicit opt-ins and manual inspection remain. Startup
and Services are separate views; the navigation-label toggle sits beside Groups.

Native coverage collection then actually exited 0 using the installed versioned
Rust 1.99.0/LLVM 23.1.1 toolchain, a fresh separate target directory, serial builds,
and only default safe tests (55 unit + 2 manifest passed, two probes ignored).
JSON and LCOV exports both exited 0 and include all 19 native source/build files;
native source hashes stayed unchanged. Eight actual export objects, the merged
profile and raw exports are hashed in native-coverage-provenance.json under the
recorded resource-implementation evidence directory. Accounting exited 1:
atomic_file.rs reports JSON/header LF/LH 585/545 but only 546 unique LCOV DA rows,
524 positive. This discrepancy is unresolved. No native percentage or coverage
floor pass is claimed; the formal coverage gate remains incomplete. No reporter
or product behavior was changed to force a passing result.
The all-source Node diagnostic includes all 106 production JS/JSX files and
28 unloaded files as zero: 3,490/12,380 lines overall (28.19%) and 3,207/6,038
core lines (53.11%). Production source hashes matched before and after collection.
This is incomplete diagnostic evidence, not production WebView or native coverage;
the 70% overall and 85% core floors remain unproven. Loaded-file percentages in
older entries do not establish application coverage.

The resource-only comparison predates later UI/default changes: help became faster,
but measured idle CPU increased. No causal or general resource-gain claim is made.
A later native UI/defaults snapshot verified dark disabled buttons, the earlier
four sidebar names and unchecked monitoring options. The user then stopped
Computer Use; later Services/layout, enabled/light/narrow/scaled UI checks remain
unverified. No further Computer Use was performed. Final headless shipping build
and native coverage evidence are recorded separately when available.

VM checks, hypervisor installation and VM boot are prohibited and were not run.
Live ETW, privileged mutation/runtime checks, complete privilege isolation and
other release gates remain incomplete. No merge or release readiness is claimed.
Historical entries below describe their own snapshots.


## 2026-10-29: approved resource improvements in progress

The user approved all 25 resource proposals. The first five are applied and
independently reviewed: relevant 65-test subset, lint, incremental typecheck and
production build exited 0. All 17 JavaScript resource items are now applied, with a 141-test relevant subset,
lint, incremental typecheck and production build exiting 0. Independent review
accepted the source; the final dialog gate confirmation, full current-tree product
gates and final measurements are pending native coordination.
Historical results below describe their recorded snapshots, not this evolving tree.

The user explicitly prohibited VM checks, hypervisor installation and VM boot.
Those checks remain UNTESTED; no host mutation substitutes are authorized.
Isolated fake systems, scratch fixtures and read-only measurements remain available.
Existing coverage, runtime and release blockers are not waived. No release, merge,
full security completion or measured optimization gain is claimed here.


## 2026-10-29: authorized correctness and reliability review

The current user authorization supersedes the earlier validation deferral.
The review retains the Rust/Tauri/React stack and x64 target. Task backups now
use terminating export/write errors and compare parsed saved XML before removal.
Firewall backups collect every filter family and refuse constraints the narrow
versioned format cannot restore. Supported rules are recreated disabled, checked,
then enabled; older incomplete firewall records require manual review rather than
a potentially broader replacement. Description and group metadata round-trip.

Change History distinguishes truly missing files from read/parse/schema errors
and refuses to overwrite damaged evidence. Export builds an exclusive sibling ZIP,
closes and reads it back, then uses native staged-file replacement. A failed
replacement preserves the old output and reports the retained temporary path for
inspection or manual cleanup. Provider-normalized paths prevent self-inclusion
and preserve relative names when Windows expands short path aliases.

Event logs use one Windows clear-with-backup operation instead of export followed
by clear; success requires a nonempty saved file, and uncertain results are not
automatically retried. Real task/firewall/event-log mutations were not run.
Tests mock registry commands instead of touching fixed live registry keys.

The native slices improve typed restore-point identity and atomic file handling;
full generic privileged-operation migration remains unfinished. Held handles and
atomic replacement are not a universal power-loss or media-sanitization guarantee.
Current local frontend gates passed 274 JavaScript tests, lint, incremental
typecheck and build. Native formatting, strict x64 Clippy and all-target tests
passed (19 unit + 2 manifest); the separate read probe passed exact AccessDenied
classification only. Admin-required System Restore inventory may request UAC.
Elevated inventory contents/helper cancellation/deletion remain disposable-VM
checks. Other unverified release requirements are recorded in QUALITY.md.


## 2026-10-29: interrupted recovery retains uncertain evidence

Recovery actions are validated before reading disk. Dismiss keeps the journal.
Unreadable, encrypted, corrupt, mismatched or structurally invalid recovery
records fail closed and remain available for review. Recovery validates the backup
identifier before reading its manifest and validates stored export names.
Rollback seals and restores before clearing the journal; partial restore results
retain it. Only a validated empty backup with no unresolved intents can be cleared.
Automatic Finish now refuses replay because the original scan cannot establish
which remaining items still have the same identity. Keep or roll back, then run a
fresh scan and preview. This trades automatic crash continuation for conservative
recovery without repeating a potentially stale deletion.

Validation: 21 isolated recovery/audit tests and the frontend production build
passed locally. The full product gate is still incomplete; these checks do not
certify destructive Windows runtime behavior.


## 2026-10-29: broad hardening implementation, validation deferred

Implements the source changes tracked in IMPLEMENTATION-STATUS.md. Native process
controls are the first typed privilege-broker slice; the other system-operation
families remain pending in PRIVILEGE-BROKER.md. No full isolation claim is made.
The UI source is being updated against a supplied mockup with safer inspection,
ownership evidence, focus handling and localization.

The user specifically requested no further testing at this time. None of the
new application, native, lint, type, packaging, signing, penetration or performance
gates have run. Existing main-branch test results do not validate this work.
Regression test source and a manual VM matrix were added for future execution.
The current state is local-only/incomplete: no push, PR, merge, tag or release
until the applicable user-authorized validation and publication gates allow it.
Any future tag or release requires explicit user approval.

## 2026-10-26: native gate repair and Windows distribution

Scope: repair the reported formatter, four Clippy findings and elevated test
harness, audit branding, and implement the requested three-file release layout.
No removal operation or persisted data format changes. This is a development
milestone, not whole-product release certification.

- Default development/test manifests use `asInvoker`. Cargo release profiles keep
  the original manifest exactly. Manifest tests check both cases and preservation
  of DPI, common-controls and OS compatibility declarations.
- Registry string decoding now shares one implementation using fixed-size chunks;
  malformed UTF-16 retains the prior lossy/trailing-byte behavior. Named snapshot
  tuple types remove type-complexity findings without changing storage. Tests cover
  Unicode, embedded NULs, malformed input and gzip snapshot comparison/truncation.
- The new x86 build exposed WOW64 redirection in the old bare system-tool lookup.
  `windows_tools.rs` selects Sysnative helpers from x86 on x64 Windows, System32
  helpers otherwise, and preserves explicit/custom executable paths. Backend
  Program Files roots include the native folder and the x86 folder. Native registry
  reads select the 64-bit view explicitly, matching the existing snapshot reader;
  Windows ignores that flag on a 32-bit OS. Desktop program labels use OS bitness.
- Repository-wide Rust formatting is applied. The large native diff includes
  formatting-only changes in existing modules.
- Current branding is Purgeon. Two stale npm lockfile package names were corrected.
  Legacy SweepUninstall identifiers remain only for existing data, package identity,
  task cleanup, shell integration and documented migration compatibility.
- `npm run dist:windows` builds the x64 NSIS installer, then emits exactly
  `Purgeon-Setup-x64.exe` and `PurgeonPortable_<version>.paf.exe`. Purgeon is x64-only:
  there is no x86 build and no MSI.
- The portable package is a PortableApps.com installer built by
  `scripts/build-paf.ps1` from the payload (`purgeon.exe`, the `portable`
  marker and PORTABLE.txt). Package data lives in the package's `Data`
  folder, which upgrades preserve. The package script rejects a
  nonempty output folder and verifies PE architecture, archive membership and
  hashes. Hash evidence is internal to CI, outside the two assets.
- Tauri bundles the WebView2 bootstrapper rather than generating a PowerShell
  download action. Missing WebView2 still requires network access at installation.
  No runtime Rust/JavaScript dependency was added; NSIS and WiX are Tauri build tools.
- CI runs formatting, strict native lint and all-target tests for x86_64,
  builds the packages, tests install/uninstall on a disposable
  x64 runner, uploads/downloads the packages and verifies their original hashes.
  Installer mutation tests refuse to run outside GitHub-hosted runners.

### Current evidence

- **Verified locally:** 91/91 JavaScript tests, production frontend build, Rust
  formatting, strict all-target Clippy, and all 10 native tests on x86 and x64.
  The binary test harness now launches without administrator rights on both targets.
- **Verified locally:** the new native-helper test actually starts PowerShell and
  checks that its process bitness matches Windows. An x86 reproduction of the old
  bare lookup fails this assertion on the x64 host. Pure tests cover tool paths,
  custom-program preservation and native/32-bit Program Files roots.
- **Verified locally:** 3 harmless installer dispatcher probes cover architecture
  selection, failure code propagation, quoted arguments, silent mode and default/
  explicit installation paths. Four negative package checks reject nonempty output,
  extra assets, altered archives and altered archive entries.
- **Verified locally:** packaged development x86 and x64 portable copies return help
  with exit 0 and reject `--maintenance --dry-run` with exit 1. No maintenance
  operation runs. Startup creates WebView runtime data, including Crashpad settings.
- **Verified in CI:** [run 40364098101](https://github.com/SeanShaffer88/Purgeon/actions/runs/40364098101)
  on code commit `28a2f65` passed 91 JavaScript tests, formatting, strict Clippy and
  all 10 native tests per architecture. It built all three files with full MSI
  validation, passed the dispatcher/integrity probes, installed and uninstalled
  the x86 MSI and native x64 EXE on the x64 runner, verified paths with spaces and
  removal of all four scheduled tasks, then re-downloaded the artifacts and
  verified original contents and hashes. The test harness now preserves native
  exit codes across repeated task queries; a local shadow variable had caused
  a false cleanup failure and was reproduced before correction.
- **Local packaging limitation:** local WiX validation
  failed because the machine lacks its VBScript validation prerequisite (2738).
  An assembly-only local MSI was used to exercise package metadata/archive/hash
  checks without claiming ICE validation. Validation is not disabled in CI.
- **Unverified:** native 32-bit Windows 10 runtime behavior, upgrade/downgrade matrix,
  missing-WebView2 installation, full GUI/accessibility/performance coverage and
  broader quality requirements. Full x86 filesystem/ETW behavior under WOW64 is
  not certified by the helper tests. No new release is tagged or declared shipped.

### Review and sources

The integrator's adversarial reread covers manifest privilege changes, shared
decoder equivalence, fixed package names, portable activation, architecture
selection, silent argument forwarding, child exit codes, MSI upgrade conditions,
output preservation and CI permissions. One issue found and fixed: NSIS removes
`/D=` from `$CMDLINE`, so the wrapper must forward its saved `$INSTDIR` separately.
Private profile instructions and local paths are excluded from the repository.

Sources checked: [Cargo profile environment](https://doc.rust-lang.org/cargo/reference/environment-variables.html),
[Tauri Windows packaging](https://v2.tauri.app/distribute/windows-installer/),
[NSIS command-line variables](https://nsis.sourceforge.io/Docs/Chapter4.html), and
[MSI platform constraints](https://learn.microsoft.com/en-us/windows/win32/msi/template-summary).
Native-helper selection follows [Microsoft's Sysnative guidance](https://learn.microsoft.com/en-us/windows/win32/winprog64/file-system-redirector).
The earlier record below is historical; its native blockers are repaired above.

## 2026-10-26: command-line validation

Scope: a focused safety fix on the existing Rust/Tauri/React application, based on
commit `496e30e`. Purgeon serves Windows users managing programs, leftovers,
snapshots, and recovery. This change improves the existing command-line workflow;
it does not add removal commands, change backup formats, or change release privileges.
The existing Windows 10/11 x64 support claims are not re-certified by this slice.
License and distribution remain MIT and GitHub Releases.

Estimate before implementation: 30–45 minutes for parsing, dispatch wiring, tests,
and documentation, subject to native build checks. Implementation and local
validation took about 11 minutes after checkout (initial inspection and publishing
excluded). Reusing the existing backend and test harness reduced the implementation
effort; full release readiness remains blocked as described below.

### Contract and decisions

- Parse all arguments before backend initialization or operation dispatch. Exactly
  one documented command is accepted. Its allowed options may appear once each;
  every required value must be nonblank and cannot begin with a dash. Command and
  option names remain case-insensitive; preset names remain lowercase.
- Reject `--help` mixed with an operation. This makes an ambiguous request fail
  without executing it. Previously only the first recognized switch was used.
- Keep existing snapshot, monitor, maintenance, and autostart operation implementations.
  No new dependency, persisted format, system action, or network feature is introduced.
- Native launch classification recognizes complete window launch requests. It
  preserves `--tray`, `--resume-queue`, `--started-by-windows`, `--who-owns <path>`,
  and `--uninstall-target <path>`. Other arguments reach CLI validation.
- The pure parser is in `src/cli-args.js`; `src/cli.js` dispatches only its validated
  result; `src/main.jsx` supplies backend initialization after validation. Native
  window/CLI routing is in `src-tauri/src/launch_args.rs`.
- CLI help and errors still use the existing console output and exit codes. There
  are no new graphical controls. Native startup still requires WebView2 and the
  existing elevation manifest, even for help; its runtime data may be created.

### Risk and test boundary

Purgeon is system-changing software (Tier 2). The threat addressed here is an
ambiguous or mistyped command accidentally reaching a valid operation. For example,
`--maintenance --dry-run` previously ran maintenance because the unknown switch was
ignored. Every invalid-request regression substitutes a system layer that records
and rejects calls, including backend initialization. No real maintenance, installer,
or autostart action is performed by these new tests.

The parser's blast radius is which existing operation is called and with which
arguments. Tests cover every command's grammar, extra/missing values, mixed commands,
case handling, duplicate options, prototype-property names, help-only behavior,
initialization failure, and dispatch to snapshot/list/comparison operations. A
deterministic generated corpus inserts unknown options at every position of each
valid command. Rust tests cover native routing and recognized window launches.

This is not a complete application threat model or safety audit. Existing GUI
removal, recovery, privilege boundaries, all-command CLI coverage, and release
verification need separate work before a new release can be called ready.

### Checks and known limitations

Baseline: 52/52 JavaScript safety tests passed; `npm ci --ignore-scripts` reported
zero vulnerabilities; the Vite production build passed with two existing dynamic
import warnings. Dependencies and lockfiles are unchanged.

The repository has no configured JavaScript formatter, linter, or strict type
checker. Rust formatting already fails across existing sources. Baseline
`cargo test --locked --all-targets` compiled but Windows refused to execute the
binary test harness because its embedded manifest requests administrator rights
(OS error 740). The baseline library harness had no tests. These are full-gate
blockers, not passing checks or waived requirements.

Validation after the change (Windows x64, Node 24.22.1, Rust/Cargo 1.99.0):

- **Verified:** `npm test`: 91/91 tests pass, including 39 new CLI tests. The old
  dispatcher fails 31 of those 39 tests when substituted into the same harness.
- **Verified:** `node --test --experimental-test-coverage
  --test-coverage-include=src/cli-args.js test/cli.test.js`: parser line, branch,
  and function coverage are each 100%. This is parser coverage only.
- **Verified:** `npm run build`, `node --check` on the changed JavaScript modules
  and test, `rustfmt --check --edition 2021 src-tauri/src/launch_args.rs`, and
  `git diff --check` pass. The two existing Vite import warnings remain.
- **Partially Verified:** `cargo test --locked --all-targets`: both new library
  tests pass (25 routing cases), then the binary harness is blocked by OS error 740,
  as on the baseline. The full command fails; no elevated test run was attempted.
- **Fail:** `cargo clippy --locked --all-targets -- -D warnings` reports four
  findings in unchanged code: fixed-size `chunks_exact` in `snapshot.rs` and
  `lib.rs`, and two complex tuple types in `snapshot.rs`.
- **Fail:** `cargo fmt --all --check` remains blocked by existing formatting across
  the native sources. These findings are not suppressed or waived.
- **Unverified:** real packaged CLI/window execution, OS/version matrix, full
  application coverage and performance budgets. No new release was built or tagged.

Before release, the existing workflow also needs to package the portable executable
with LICENSE and a PORTABLE note in one ZIP; it currently emits a loose portable EXE.

### Adversarial reread

The integrator separately reread the finished diff, dispatch/startup paths, native
launch callers, tests, and documentation against all 15 anti-patterns. A sign-in
compatibility gap found during review was fixed by retaining `--started-by-windows`
and adding a native routing case. No private profile files or machine paths are
included in the change.

- Patterns 1–5: no stub behavior; invalid input and initialization failures covered;
  scope and sources explicit; complete test commands run with failures reported.
- Pattern 6: this was an explicit adversarial reread, not an independent reviewer.
  The scorecard keeps unverified areas below the release bar.
- Patterns 7–9: no GUI-only operation introduced; parser and native routing are
  small separate modules. Existing operation dispatch is preserved rather than
  duplicated. Existing large modules remain a recorded maintainability gap.
- Patterns 10–12: no new persistence/migration; parse errors exit visibly; argument
  traversal is finite and linear. Existing swallowed errors inside backend operations
  were not broadened or audited as part of this change.
- Patterns 13–15: no credentials or personal data added; no dependency added; no
  custom graphical control or new visual treatment.

### References checked

- [Node.js test runner](https://nodejs.org/api/test.html): existing test infrastructure.
- [Tauri CLI](https://v2.tauri.app/reference/cli/): native build tooling.
- [Windows application launching](https://learn.microsoft.com/en-us/windows/win32/shell/launch):
  context for preserving Explorer launch requests; no new Shell API is introduced.

### Security software inventory refresh qualification

`coverage/reviews/security-software-inventory-refresh.json` records candidate evidence at source commit `521208baeba281dc639804c41660ee2bfc4dd34b`, compared with the LAST reviewed security-software-removal baseline. Manual replacement coverage passes (Rust changed-critical 11/11); historical blanket-floor reporting remains exit 1 below floor. The record preserves the earlier instrumented containment failure, three passing targeted reruns and the fresh full passing run, plus seven synthetic refresh tests and isolated public-entry child confinement. Read-only host CIM/registry discovery does not qualify vendor GUI, UAC, Safe Mode, removal, live downloads or utilities outliving Purgeon. This candidate activates only after independent qualification review, passing final-head PR checks and merge; until those conditions are met it does not replace the reviewed baseline. Original baseline, policy and collectors remain unchanged. Beta testing is canceled; no release or tag is qualified by this record.

### Cleanup and installer reliability qualification

`coverage/reviews/cleanup-installer-reliability.json` binds candidate evidence to source
`760873d6103218ae77d45ef60c9fbd18b4b4271f` and the LAST reviewed PR95
inventory-refresh baseline. Panic cleanup has confirmed RED 1 / GREEN 0 evidence
and a nonpanicking guard correction. The final tests preserve the original
`execute_authorized` internally owned `None` job path, with a separate supplied
`Some` exact-membership proof. Both sample immediate `Wait(0)` before logging or
cleanup, then assert the captured result. Thirty fresh primary and thirty fresh instrumented
original-path probes pass; replay profiles are separate from qualifying coverage.
The historical ten-suite/ten supplied-job probes remain historical evidence.
The original timing cause remains UNKNOWN; no proven OS race fix is claimed.

Fresh Node-4 evidence records 688 JavaScript passes. Native-3 evidence is reused:
238 native passes (236 library, two manifest; two existing ignored), six
instrumented objects and complete coverage, with identical native inputs. No new
native rerun is claimed. Historical b098 JS-2 lint/types/build/packed gates are
reused for unchanged production JavaScript/config/tool inputs. The current source
changes only two fixture inputs from 6b650f2. Replacement
coverage passes Rust changed-critical 38/40; historical blanket reporting remains
exit 1. All 296 measured files have eight-field records and Git proof (13 byte
identical, 283 CRLF normalizations, zero unexplained); eight changed files and
three frozen AV PowerShell scripts have current source proof. Baseline, policy
and collectors remain unchanged; NSIS/PowerShell receive no v2 coverage credit.

The fresh unsigned package-3 compiled at this source with process/runner exit 0,
hashed assets, receipt and documented post-build NSIS input captures. Missing
plugin provenance remains UNKNOWN; no host installer ran. Package-1/package-2 and old
native/report evidence are historical, with no current binary binding claimed.
Eighteen strict shared-production NSIS fixtures compile/preprocess; post-fix runtime assertions and
installer lifecycle remain UNRUN pending disposable CI. The unchanged installer
source has prior independent approval; the historical CI exit 2 remains
UNATTRIBUTED, with different installer hashes. Actual AV/protection, vendor GUI,
UAC and Safe Mode behavior remain unverified.

CI run 41943654918 at 6b650f2 passed both Windows matrix jobs and package build,
but the shared missing-child fixture returned 0 instead of strict expected 2.
The launch-failed/null trace, with no exit-consumed event, confirms the production
guard worked. Fixture SetErrorLevel 73 then 0 contaminated default Abort behavior.
The approved fixture-only correction removes setters from ordinary paths, adds
three explicit preservation cases expecting 73, and uses 74 then Quit for every
assertion failure. Ordinary 0/2 expectations remain strict. Static RED 1, focused
14/full 688 passes and 18 compile/preprocess successes do not prove post-fix runtime.
The historical installer exit 2 and original timing cause remain unattributed.

This record remains CANDIDATE and has never activated. PR96 exists; current
combined qualification awaits independent C review, NEW passing final-head CI and
merge before activation. The historical 1aa0 record was approved by
004324Z-525484df699e; the fixture-only 760873d source fix was approved by
011014Z-186a154506f4. Neither approval activates this candidate. Beta testing is
canceled; this evidence qualifies no release or tag.

## RemoveAV refresh admission follow-up

The published beta.1 refresh invalidation fix cleared eligibility only after the
inventory helper returned; concurrent preparation could still use the old cache.
This follow-up clears eligibility at refresh admission, before invoking the helper.
A private refresh mutex rejects overlapping refreshes and poisoned admission;
its guard spans helper execution, validation and recovery discovery. The manager
mutex is released during the helper, preserving existing operation lock order.
Previous products remain private for stable IDs. Replacement products become
eligible only after validation and recovery discovery succeed; failures leave
eligibility empty. Previously prepared operations and held reviews are retained.
Launch admission checks the prepared plan's exact product and utility against
the published inventory under the same lock that guards refresh invalidation.
If inventory is unavailable or no longer matches, the attempted plan becomes
failed before native setup. Refresh inventory and prepare a new plan to retry.
Launch checks the same product and utility again after download and
verification. If the refresh is still running or its published inventory no
longer contains the exact pair, the operation fails before writing a recovery
checkpoint and attempts to clean up its staged download. The refresh gate spans the
final check, checkpoint write and transition to launching. Both inventory locks
are released before handing off to the vendor utility.
Published release notes and earlier evidence remain historical. Inert regression
tests force the admission interleaving using bounded channels and cover overlap,
poisoning, panic, helper/validation/recovery failures and stable IDs. This does not
qualify actual antivirus removal or vendor utilities.

Qualification at source `38d82c6990398c324fd02122ece9c6e256cc773e` is recorded in `coverage/reviews/security-software-refresh-admission.json`: complete matching Node/native evidence binds all 296 measured files (13 byte-identical, 283 CRLF normalizations, zero unexplained) to source hash `b01811338b06a0bf9c05e3039117c81545de4f2c38b04ac4947e3f83bac63fda`. The unchanged numeric policy passes: Rust changed-critical 22/22, touched AV 773/846 versus 760/833; JavaScript changed lines are 0/0 N/A. Nine primary gates exit 0, with 688 Node and 243 native passes (241 library, two manifest; two existing ignored). RED 101 / GREEN 0 and the initial sandbox public-entry failure remain recorded; the host full run passes that entry. Historical blanket reporting remains below-floor exit 1. Source/helper approval does not activate this candidate: independent combined-record audit, passing final-head CI and merge remain pending; no PR yet. Published beta.1 predates this fix and its notes remain historical. No fresh VM/UAC/vendor-flow or installer lifecycle qualification is claimed; final-head CI must build and verify runtime fixtures.

## Explicit Cleaner scan scope (candidate, not native-qualified)

The interactive Cleaner offers All supported categories (legacy default) or
Temporary files only before an explicit scan. The latter dispatches the existing
read-only scan engine with the single fixed internal usertemp category. It does
not accept arbitrary paths, roots, category arrays, or new mutation authority.
The request shape and enum are validated before invalidating an existing scan
or starting any read. The actual observed category roster and candidates are
bound to the active request, scan token and private review observation.

Changing the scope cancels and discards the prior review and selection; it
does not start a scan automatically. Temporary-only results explicitly state
that other categories were not scanned and do not request/display Windows
system-cleanup options. Existing category cleanup permissions, safety rules,
unavailable categories, read-only preview and actual writer holds are unchanged.

The native usertemp fixture can now be qualified against a proven scoped
packaged UI, after a new exact hosted/package gate and isolated native admission.
This source slice does not qualify the old e066 package or any native read,
installation, cleanup, recovery, browser, accessibility or other release gate.
