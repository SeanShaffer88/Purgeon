# Cleaner immutable review plan (P0-C domain candidate)

This module is a tested, **review-only** domain contract. It does not change the
existing Cleaner, scan, API, user interface, CLI, scheduled maintenance, recovery,
Recycle Bin or native command behavior. It neither scans nor removes files. A
review token, digest, or acknowledged review is not cleanup authorization.

## Contract

`createCleanerReviewStore({ policy })` constructs a private process-local store.
The future trusted adapter provides `policy` as exact lowercase SHA-256 revision
strings for the actual rules (`ruleRevision`) and exclusions (`exclusionRevision`).
The module binds these revisions but does not read, compute or enforce the real
policy. There is no current Cleaner custom exclusion setting. The adapter must not
pretend otherwise or use caller-provided revisions as native evidence.

- `replaceScan({ scanId, policy, candidates })` accepts only a strictly newer
  positive scan ID and the current policy. The future adapter must supply the
  complete P0-B candidates alone, after backend scope and rule checks; this module
  does not prove scan completeness. Each ordinary display row has exactly
  `categoryId`, `path`, `bytes`, `newest`. A new observation clears the old scan and
  review even if malformed. The highest observed valid own data scan ID is
  retained before full validation, including malformed newer observations, so
  delayed older completions cannot revive the inventory. Invalid, inherited,
  accessor or non-enumerable IDs cannot advance this high-water mark. Recovery
  requires a genuinely newer valid scan. Duplicate case-insensitive paths, over-limit inputs
  and ambiguous metadata are refused. IDs are issued here rather than accepted
  from renderer paths. Every row is frozen and sorted by category and path.
- `projectSelection({ scanId, selectedIds, visibleIds })` produces an immutable
  exact selected list, independently filtered visible list, selected count,
  logical bytes and hidden selected count. Empty selection is permitted for
  display. The review list is never truncated to a visible subset. This is a
  pure projection; the future selection-control handler must call `discardReview`
  on selection changes (including before an asynchronous prepare returns).
- `prepareReview({ scanId, selectedIds })` requires at least one explicit unique
  ID from the current scan. No path, size, count, action, file or native receipt
  may be substituted. It supersedes a previous review and returns a single frozen
  snapshot with exact rows, policy, SHA-256 digest, token, and monotonic expiry.
  SHA-256 covers the token and all ordered review fields. It is not a signature.
- `discardReview()` invalidates pending and active preparation. `cancelReview`
  cancels only an exact active token. An older token cannot cancel a newer review.
  During pending preparation no active token exists: selection changes, close,
  Back and Cancel must call discardReview() explicitly rather than waiting for
  a token; stale preparation completion is refused.
  `invalidateScan()` also clears the current candidate inventory. Changing policy
  clears scan and review; a malformed new policy also fails closed. The adapter
  must invoke these on user selection change, rescan, policy or settings change,
  back/cancel, unmount, account/context change, and session close.
- `acknowledgeReview({ scanId, token, reviewDigest })` accepts only the exact
  current unexpired review. It consumes that state; replay fails. The returned
  receipt says `status: reviewed`, `reviewOnly: true`, `executionAuthorized:
  false`. It grants no right to call a removal API and carries no operation paths.

The limits are 8,192 candidates, 2,048 characters per display path, 2 Mi characters
of aggregate display paths, and 128 explicit selected items per review. Selected
logical byte totals must fit a safe integer. TTL is two minutes of monotonic time
starting when prepare begins. An invalid or backwards clock fails closed. A new
review replaces the previous one, and a late asynchronous digest cannot revive a
stale/cancelled review. The default cryptographic nonce is generated locally by
Web Crypto; testing may inject a deterministic nonce and monotonic clock. The
module keeps only the current scan and active review; it is not durable saved-plan
storage or a persistent replay journal. It is not a hostile-renderer security
boundary.

## Next integration boundaries

1. Adapt the latest complete P0-B scan through trusted core/native code, not a
   renderer-submitted inventory. Independently compute the actual rule/exclusion
   policy revision and require fresh policy/scan state. Integrate an explicit
   selected-file review UI with every selected row reachable, visible selected and
   hidden selected counts, no remember-away prompt, and deliberate Back/Cancel.
2. Coordinate with the narrow Recycle Bin lane. The native boundary must prove
   fresh file and parent identities, reject aliases/reparse/remote paths and
   multi-link uncertainty, bind the exact user-approved selection and consume
   authority once under the existing recovery lock. No generic elevated/raw path
   operation or permanent-delete fallback. These source tests are not evidence
   of same-object native movement or usable Recycle Bin recovery.
3. Review raw Cleaner apply, equivalent generic file/dir relabeling, public core
   routes, and maintenance/CLI bypasses. Until such integration and native tests
   exist, this change intentionally does not claim Cleaner execution is gated.
   Acknowledging this domain review must never be used as execution admission.
   Saved cleanup JSON remains display/recomparison only.

## Verification

Run `node --test test/cleaner-review-plan.test.js` from the checkout. Synthetic
cases cover exact ordered selection, hidden rows and no default selection,
immutability, independent SHA-256, duplicate/unknown IDs, stale scan and policy,
malformed fields/accessors, oversized selection and byte totals, changed policy,
cancel and asynchronous supersession, expiration, bad clocks, replay and false
execution authority. No file scan, system access or deletion is exercised.

The existing P0-B qualification and complete project release/coverage gates
remain mandatory. Focused Node checks do not replace those gates, browser or
native acceptance, or the independent full-project coverage baseline review.

## Unconnected review interface

`src/cleaner-review-controller.js` and `src/cleaner-review-panel.jsx` are an
isolated review interface, not mounted by the production Cleaner. The controller
receives the existing local review store and its already-issued scan. The panel
has no native API, cleanup callback, or enabled removal button.

- Selection starts empty. Choose individual visible rows, filter candidates,
  clear selection, or move through bounded 20-row pages. The exact selection
  count, logical bytes and number hidden by the filter stay visible. A full
  selected-file review has its own 20-row pages; it includes every selected row
  regardless of the candidate filter. Each page must be visited before the
  review-only acknowledgement button is enabled. Visiting a page is not proof
  that its contents were actually read.
- The controller discards review state before selection changes, Back, Cancel,
  scope replacement and last panel unsubscribe. A delayed preparation or expiry
  timer cannot restore an old review. The timer and acknowledgement both check
  expiry; the domain store independently checks exact policy, token and digest.
  The adapter must notify scope replacement promptly whenever scan/policy or
  context changes. A detached panel has no retained selection or review.
- The panel uses labeled native controls, table headings, named pagination,
  explicit status/alert messages and wrapping exact paths. No raw path is
  interpreted as HTML or a command. Full browser focus, keyboard, layout,
  contrast and screen-reader acceptance remain unverified.

The pure controller tests exercise pagination, hidden selection, full-page
review acknowledgement, selection changes, cancellation, expiry, scope change,
late results and last-subscriber reset. The static rendering tests use real
React and the actual JSX with inert dependency seams (matching the existing
`audit-ui-render.test.js` approach). They verify text, labels, bounded rows and
absence of an enabled cleanup operation; SSR does not execute React effects,
user events, browser layout or native operations.

Run `node --test test/cleaner-review-controller.test.js` and, with the project's
locked dependencies installed, `node --test test/cleaner-review-panel-render.test.js`.
No production imports or routing are added. Native qualification, actual
controller lifecycle integration and the full release/coverage gates remain open.

The isolated panel defaults to English literal templates without importing the
application i18n/settings/native layers. A future integration may explicitly
supply a trusted local `translate(message)` function as a panel prop. It receives
literal templates only, never review paths, counts or other dynamic values. The
panel interpolates values locally, permits reordered placeholders and falls back
to the source template if translation is blank, unavailable, or loses, duplicates
or changes a required placeholder. This is not a production translation or
localization qualification. The real React static fixture does not replace or
load the backend i18n module, and tests template-only receipt and fallback.

## Private core review-only routes (integration candidate)

The desktop's existing `window.api` calls the same-WebView JS core; the following
private channels are not native security capabilities or a held file identity.
They are deliberately not public package feature exports. They provide a review
preview only and do not change existing raw Cleaner apply or maintenance behavior.

- `junk:reviewInventory`: exact `{requestId, scanId, sessionId}` for the latest
  completed interactive scan. It issues opaque IDs from private complete scan
  membership, not renderer category rows. A policy projection reflects the same
  rule set, resolved roots, match/age and unavailable-category controls at scan
  start and completion. The adapter hashes it and the explicit current absence
  of custom Cleaner exclusions. A changed policy or scan refuses review. This
  does not independently prove native file identity or freshly inspect files.
- `junk:reviewPrepare`: exact current scope plus `reviewRequestId, selectedIds`.
  The immutable review includes SHA-256 binding of exact rows and policy, a
  token and bounded lifetime. No paths, caller sizes or operation flags accepted.
- `junk:reviewDiscard`: exact scope and attempt; can invalidate a pending prepare
  before a token exists. `junk:reviewCancel`: exact scope, closes the inventory.
  Old IDs cannot cancel a new scope. At most 128 unique sessions per native scan
  and 128 unique prepare attempts per session; reused IDs are refused.
- `junk:reviewAcknowledge`: exact scope, attempt, token and digest. Consumes
  the review; returns `executionAuthorized: false`. A failed acknowledgement
  also discards the reviewed attempt. No execute route exists.

New interactive scan and cancellation invalidate active review. Direct scans
(including maintenance) invalidate private scan membership, which the adapter
checks before and after asynchronous preparation and before acknowledgement.
The existing legacy Cleaner apply remains separate and is not gated by this
preview. Do not interpret this source change as disabling or qualifying it.
Native same-object evidence, recovery and the coordinated legacy transition
remain separate gates. The new private handler tests require the normal project
qualification before any release; this does not alter existing required tests.

An observed policy mismatch latches the review inventory unavailable for that
scan: restoring the earlier policy values cannot revive a refused review or
create a new review session from that same scan. A fresh valid scan is required.
Mixed complete/incomplete categories still review complete rows only; incomplete
rows are never issued IDs. A delayed old interactive request cancellation cannot
cancel a newer uniquely identified scan or review session.

## Desktop preview mount (integration candidate)

The explicitly requested **Review files (preview)** action in the existing Cleaner
view opens the bounded review-only panel after a completed scan. It does not scan
on view entry or filter changes. The existing Clean action is visibly separate
and unchanged; this preview does not claim to gate it. The modal retains typed
missing, incomplete, failed, canceled and unavailable category states and always
has an explicit Close action. Existing modal isolation and safe default focus are
used; keyboard traversal and focus restoration still require actual browser or
native acceptance.

The renderer client projects only issued inventory rows and sends selected IDs,
not paths or sizes. It independently compares returned ordered rows, counts,
logical bytes, policy, exact session/attempt and digest against the selection
snapshot. A mismatched DTO is refused and the attempted review discarded. The
acknowledgement may be asynchronous; it has a distinct waiting state and stale
or canceled replies cannot restore a closed review. The backend shares the
WebView monotonic clock in this implementation. A future native route must use
its own clock and an explicit remaining-lifetime contract, not compare unrelated
monotonic timestamps. The adapter sends best-effort exact scoped cancellation on
session close or unmount; the backend also checks scope and expiry independently.

Focused tests include the real private core handlers with a synthetic native
scan adapter, policy loss, complete/partial selection, deferred cancellation,
backend-issued client DTO tampering, and late acknowledgement. Actual React SSR
checks the panel and the Cleaner preview modal's typed category states using
inert dependencies; the existing shared modal and React lifecycle still need
real interaction qualification. No file is moved, no native execute route is
added and no generic operation is granted by the preview. The full release and
coverage gates are not satisfied by these focused checks.

Phase-transition focus is restored to the new review heading or status when a
focused local control is removed or disabled and the browser has lost focus.
Meaningful focus already on another live control (such as modal Close) is not
stolen. The shared modal focus and keyboard behavior are unchanged. Review
columns prioritize the exact path and action rows wrap at narrow widths. These
source changes require the actual isolated browser qualification below.

The separate deterministic browser harness and precise run conditions are in
[qa/cleaner-review-browser/README.md](../qa/cleaner-review-browser/README.md).
It has not been run at this source checkpoint.

The preview's default scan status is a compact typed-count summary. The native
HTML disclosure keeps every exact category label/status available without
pushing the reviewed files below a long status list. Keyboard users can expand
and collapse the list; the disclosure participates in the existing modal focus
order. The browser qualification checks the first reviewed row is visible at the
narrow CSS viewport as well as containment and keyboard behavior.
