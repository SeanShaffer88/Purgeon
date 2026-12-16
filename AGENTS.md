# Purgeon project rules

Standards: Elite Software Master Prompt v1.1; desktop and CLI annexes A1/A4 and
the owner's project defaults apply. Private profile guidance is not stored here.

Purgeon helps Windows users inspect, remove, and recover installed software and
its leftovers. Preserve its Rust/Tauri/React stack and existing data identity.
The current maintenance slice is specified in `docs/DEVELOPMENT.md`.
Read `CONSTRAINTS.md` before writing code. Do not weaken it to make a change pass.

- UI calls application operations in `src/backend/api.js`; backend modules use
  the canonical implementations in `packages/purgeon-core/src/internal` through
  compatibility wrappers in `src/backend`, including `sys.js`. Native system access lives in `src-tauri`. Do not move
  system-changing behavior into UI handlers.
- CLI validation is pure (`packages/purgeon-core/src/internal/cli-args.js`, wrapped by `src/cli-args.js`). Dispatch and backend initialization
  happen only after the entire request passes. Preserve native window launch
  arguments when editing `src-tauri/src/launch_args.rs`.
- Preview, backup/recovery, conservative selection, and pre-delete checks are
  safety contracts. Tests must never clean up real installed programs or user data.
- Keep lockfiles, regression tests, help, and behavior documentation together.
  Public text must not claim untested compatibility or runtime behavior.
- Full checks: `npm ci`, `npm test`, `npm run build`, then from `src-tauri`,
  `cargo fmt --all --check`, `cargo clippy --locked --all-targets -- -D warnings`,
  and `cargo test --locked --all-targets`. Run lint/tests with `--target` for
  `x86_64-pc-windows-msvc` (Purgeon is x64-only). Record every failure; a passing subset
  does not replace the full gate. Also run `npm run lint`, `npm run typecheck`
  and `npm run test:package`; type checks cover the declared incremental boundaries.
- The owner-approved coverage replacement is exact no-fall JS/Rust core and
  overall ratchets, 85% changed-critical executable lines separately per language,
  touched legacy critical per-file no-fall (retaining 85% if already above it),
  and an explicit failure-path matrix. See `CONSTRAINTS.md`. Adoption requires
  fresh complete verified evidence at one identified source commit and independent
  audit; no baseline is fabricated or reset. The old 85% core / 70% overall
  failures remain historical and are not claimed passed. Before adoption the
  coverage gate remains blocked. The independently reviewed coverage/baseline.json
  activates only on PR91's merge after its final head passes all required checks.
  Enforcement is manual review against the last
  reviewed baseline; automated CI ratchets are deferred. Broader 50/60/70 milestones are aspirational.
  Every safety-relevant/destructive path still needs evidence.
  Parser-only coverage does not establish application coverage.
  Application performance budgets are not yet established; do not invent results.
- Do not merge or tag a release while full-gate blockers remain. Windows releases
  are x64-only and require exactly `Purgeon-Setup-x64.exe` and
  `PurgeonPortable_<version>.paf.exe`, built with `npm run dist:windows`. There is no x86
  build and no MSI. The portable asset is a PortableApps.com package built by
  `scripts/build-paf.ps1` from the payload (`purgeon.exe`, the `portable`
  marker and PORTABLE.txt); package data lives in the package's `Data` folder.
  Verify downloaded contents/hashes. Installer mutation tests run only on disposable
  GitHub-hosted runners.

Test corpus: `test/`, with native routing cases in `src-tauri/src/launch_args.rs`.
Decisions and limitations: `docs/DEVELOPMENT.md`. Capability evidence:
`docs/PARITY.md`. Release gate status: `QUALITY.md`.

<!-- toolbox-contract:begin -->
## Toolbox handoff

Use the [shared Toolbox guide](https://github.com/SeanShaffer88/aitools/blob/main/docs/LOCAL-TOOLBOX.md) before planning a build, test, package check, or release check. Use the project's own instructions and pinned tool versions first.

- On a configured Windows workbench, run the local Toolbox status check and use the relevant Headroom preflight before a large job. For GateRunner, preview the project gate, review its commands and checkout, then run the reviewed gate. Without the workbench, use the same repository-native commands and report which Toolbox checks were not run.
- Delegate only named, reviewed checks. Pass the checkout and revision, the files or fixture, the expected result, and the evidence to return. Use Toolbox handoff for supported offline evidence checks. Do not give another worker release, publish, credential, or cleanup authority through a handoff.
- Reuse PublishPilot for release-file verification, PortableProfiles for portable launcher checks, and the project's documented tools for native tests. A helper result is evidence for that check only; it cannot waive any required project or release gate.
<!-- toolbox-contract:end -->
