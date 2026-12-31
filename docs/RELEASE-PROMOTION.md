# Release promotion (controller only)

Purgeon Build and coverage workflows do not publish releases. The Build workflow
runs on pull requests, main pushes, or explicit dispatch. It keeps its existing
two Windows test jobs, dependency audit, packaged PE-worker test, package build,
installer lifecycle, CLI checks, and re-download verification. A successful
package job alone is not approval to release. Coverage and native verification
remain separate independent gates in AGENTS.md and CONSTRAINTS.md.

The former v* tag build-and-publish route is retired: rebuilding on a tag can
produce bytes different from the tested artifact. There is no automatic
publication workflow or use of a tag as a release-test trigger.

## Exact release ledger and approval

Before publication, independently record and verify all of the following:

- Expected version and new tag; the current stable release and its asset hashes
  remain unchanged. Refuse an existing tag or release, or a lower version.
- Exact candidate commit and tree, successful complete Build run ID, exact
  artifact ID and archive digest, package manifest v2 and receipt, both asset
  hashes and size, installed payload hash and portable payload hash. Verify the
  downloaded archive digest, re-run the existing package verifier, and compare
  the receipt input binding to the exact candidate source. If PR CI checked out
  a synthetic merge commit, verify its tree and inputs match the candidate.
- Every required Build job must succeed, not just packaging. Retain exact
  independently reviewed coverage evidence and failure-path matrix, and meet
  the applicable native, accessibility, installation and rollback gates.
  Record the latest stable installer version and digest and the actual
  candidate installer hash tested. The existing v1.4.2 test remains;
  qualifying a newer prior version is additional evidence, not replacement.
- All native/package qualification must use the same exact candidate bytes.
  A new build or different digest needs applicable qualification again. A
  source-only successor or equal input binding does not imply equal binaries.
- Final independent approval, no unresolved required gate, and the reviewed
  release notes. Record actual signing mode; do not claim untested platforms or
  destructive runtime behavior. Never waive a requirement when a harness
  cannot establish it.

Only after all applicable gates pass, merge while preserving the exact tested
candidate commit in main ancestry (and verify the reviewed source/tree
relationship). If the merged source changes any release input or the reviewed
scope, hold and qualify the changed source; do not relabel the old artifact.
Use the exact tested candidate commit for the new release tag. Verify that the
tag target has no tag-triggered publication route. Do not force or move tags,
rewrite published assets, downgrade stable, or publish from an unrelated ref.

## Explicit draft-first promotion

After the gate ledger has been independently reviewed and publication is
authorized, use the project's existing release controller and reviewed
PublishPilot checks, not a tag-trigger or a privileged CI promotion job:

1. Confirm there is no existing remote tag/release for the new version and
   that the exact candidate commit is reachable from main. Create the new tag
   at that exact candidate, verify its remote target, and do not amend it.
2. Stage a GitHub draft release with the verified tag and reviewed notes.
   Upload only the exact already-qualified Purgeon-Setup-x64.exe,
   PurgeonPortable_<version>.paf.exe, and SHA256SUMS.txt generated from
   their independently verified manifest hashes. No rebuilding, substitution,
   or overwriting an existing asset.
3. Verify draft asset names, sizes, digests, and re-downloaded bytes against the
   same gate ledger. Hold on any mismatch, uncertainty, or missing evidence;
   reconcile the draft without force or replacement of published content.
4. Publish only that verified draft. Verify the new public tag, version, notes,
   all three downloadable asset bytes, and latest status. Keep the preceding
   stable version available. If publication is partial or uncertain, inspect
   actual remote state before any further action; never blindly retry.

A staged CI artifact, passing source checks, a draft, or a newer version number
is not by itself a verified public release. No command in this document is
automatically executed.
