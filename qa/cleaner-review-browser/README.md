# Cleaner review-only browser qualification

This fixture is separate from the product entry point. It mounts the actual
Cleaner view, shared modal, review panel, controller, client and private JS
handlers with a synthetic system adapter. The adapter returns only artificial
Windows-looking paths and bounded metadata; it has no filesystem, subprocess,
registry, elevation, Recycle Bin or real native scan implementation. Only the
listed scan/review channels are allowed. The original Clean callback is an
explicit denial. Delayed replies and rule changes are controlled in the fixture.
No production startup, runtime installation or user data is involved.

## Preconditions and run

Wait for the VM/compiler lane to finish and verify current DevHeadroom admission.
Use the existing exact lock-matched installed Purgeon dependencies. No package or
browser install, external service or signed-in browser profile is required.
Build only the isolated fixture into a new ordinary scratch directory:

```powershell
node qa/cleaner-review-browser/build-fixture.mjs <existing-lock-matched-checkout> <new-absolute-fixture-directory>
```

The builder verifies the dependency checkout lock SHA, uses the installed
Rolldown and React packages, refuses Node and Tauri imports into the browser
bundle, builds a standalone set of synthetic assets and writes a SHA-256 ledger.
It does not use or change production `dist/`, any shared tool or existing profile.
Review the fixture ledger before browser execution.

Run with the existing LocalDevKit test Python and Playwright 1.66.0; pass the
reviewed installed Chrome executable and exact current verified SHA-256:

```powershell
<LocalDevKit-test-python> qa/cleaner-review-browser/test_review_browser.py --bundle <absolute-fixture-directory> --evidence <new-absolute-evidence-directory> --chrome <absolute-reviewed-chrome-exe> --chrome-sha256 <reviewed-sha256>
```

The runner validates every bundle byte against its ledger, serves only exact
loopback files, uses a fresh headless Chromium profile with sandbox requested and
no forbidden security-disabling switches, blocks service workers/downloads and
all other page requests, and closes the browser/profile. It writes a result JSON
and synthetic viewport screenshots. This is not a host firewall guarantee. A
changed browser pin or unsupported sandbox is a failure, not a reason to bypass.

A pure duplicate-ledger regression requires only Python and does not import
Playwright, read fixture files, build or launch a browser:

```powershell
python -I -B qa/cleaner-review-browser/test_review_browser.py --self-test-ledger
```

The full qualification harness refuses Python optimization (`-O`) because it
uses assertions for admission and test checks.

## Intended checks

- No scan or review on mount or candidate/category filter; synthetic scan only
  after explicit user action. Typed partial, missing, unavailable and failed
  typed-count summary remains visible, with every category state available in a keyboard-expandable disclosure; selection starts empty.
- Actual shared modal keyboard Tab/Shift+Tab isolation and Escape close, opener
  focus restored. Focus moves to the current status/heading when focused Prepare
  or acknowledgement controls disappear, but a meaningful Close focus is not
  stolen by a delayed response.
- Select 22 exact IDs across candidate pages, hide all selected rows by filter,
  review all selected rows independently, and require visiting every 20-row
  review page before the one-time review-only acknowledgement.
- Cancel delayed preparation before its response, reopen with a fresh selection;
  observed policy loss refuses same-scan resurrection even after policy restore;
  new complete scan recovers. Advance the synthetic browser clock two minutes to
  check expiration without waiting or enabling an action.
- Check modal, table, button containment with a long synthetic path at 960x720,
  768x576, 640x480, 549x412 and 480x360 CSS viewports (100%, 125%, 150%, 175% and 200% equivalent layout pressure),
  not actual Windows DPI. Also cover an actual 22-file two-page review at 640x480, 549x412 and 480x360, retaining active previous/next controls, exact first row visibility on each page and all-pages visit gating. At each viewport the first reviewed row must be visible without a separate disclosure scroll. Failure screenshots are retained before the assertion, not counted as passes. Verify all executed fixture operations are on the
  review-only allowlist, with no page errors or native/mutation capability.

This source is a planned test until run and reviewed. Browser interaction tests
use the actual web UI and JS core with synthetic scan data, not actual Windows
file identity, motion, physical DPI, user accessibility sign-off, native recovery
or the legacy Clean path. Do not waive any full release or coverage requirement.
