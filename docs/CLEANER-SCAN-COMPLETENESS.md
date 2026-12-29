# Cleaner scan completeness (P0-B candidate)

The Cleaner reads only ordinary immediate file leaves of the categories admitted
by the existing containment rules. It does not recursively measure or select
directories. Protected browser data, retained Store application data and the
unqualified permanent Windows cleanup categories remain unavailable.

Each selected root returns schema 1, its exact scan ID and root, its status,
a bounded reason code, visited count and entries. Status means:

- Complete: the bounded direct-file enumeration completed. A zero-byte total
  can mean no eligible files only for a completed category.
- Missing: Windows reported a missing root/ancestor after the preceding
  ancestors were checked. This is not a successful scan of that folder.
- Partial: entry iteration, metadata, unsupported file type, reparse point,
  ambiguous name, timestamp, size, time or entry limit prevented a complete
  result. No candidate leaves are returned.
- Canceled: the specific scan was canceled. No actionable rows are returned.
- Failed: the requested root or scan could not be inspected (for example,
  access denied, invalid path, worker failure or unmatched scan token).

Ordinary subdirectories are intentionally outside the direct-file scope, not
a claim that their contents are empty. An enabled category with missing or
malformed environment roots fails; only intentionally disabled categories
are unavailable. A root that is not available is shown separately from a
completed empty root. Categories containing both completed and missing roots
can be complete; an unknown, denied or incomplete root blocks that category.
Incomplete roots do not contribute to a displayed eligible total.

A single native Cleaner job token is issued per running batch. Both cancel and
finish require the same token. A second native batch refuses while the first
still owns its slot. The renderer captures each request ID and ignores old
success, failure and system-option replies after rescan, cancellation or
unmount. Restart is serialized; an old cancel cannot clear a new job. The
native token is process-local, not an authorization credential.

The scanner accepts fixed local drive-letter roots whose DOS mapping is an
ordinary HarddiskVolume number, without traversal, aliases, alternate streams,
reparse points or remote roots. It checks Windows attributes before metadata
(including non-name-surrogate reparse points), checks ancestors before
reading the root and rechecks the volume mapping before and after enumeration.
The scan stops at 4,096 inspected entries or 8 seconds per root (whichever
comes first). A whole Cleaner request stops adding roots after 8 seconds or
8,192 iterator rows, including one metadata-free lookahead for each root that
needs it. The native job reserves the remaining capacity before inspection and
refunds only unused capacity on a completed observation. Thus an exact N-entry
root can finish when the reserved lookahead yields no row, while N+1 is partial.
A response records visited rows and whether an extra lookahead was fetched;
a worker failure has unknown inspection count and consumes its full reservation.
Reused root results do not charge the budget again. A single already-running
Windows filesystem call cannot be forcibly interrupted by this cooperative
deadline. Native return size is bounded; incomplete rows are discarded.
File bytes are logical length, not an estimate of physical disk space recovered.
Cleanup candidates require membership in the latest complete process-local
scan and an exact file path, byte count and modification time. Planning,
early refusal and apply use a second typed complete root observation before
the existing Recycle Bin workflow. A stale, forged or mismatched candidate
is refused. A new scan invalidates previous candidates; the selection does
not authorize release, privileged operations or removal outside the current
containment rules. Public feature callers must pass a unique requestId string
to junk:scan if they need scoped cancellation, then the same requestId to
junk:scanCancel. A legacy unscoped cancel is refused.

Scheduled maintenance checks its selected Cleaner categories before taking
a snapshot, planning or removing files, or pruning backups. Incomplete,
stale or failed scan evidence holds the scheduled cleanup and pruning, with
an explicit report. CLI reports an incomplete preview/run or export as
unsuccessful; an export may still contain the typed report.
The permanent Windows cleanup feature remains unavailable.

## Candidate evidence and limits

The direct-file scan is not a held-handle filesystem snapshot, and file
identity can change between observation and the native Recycle Bin operation.
The existing mutation guard is unchanged. Native same-object identity,
signed or durable scan receipts, stronger TOCTOU protection, and generic
walk/folder-size/snapshot completeness are separate later gates. The
Duplicate Files feature no longer resets the Cleaner cancellation flag;
its own traversal and cancellation behavior is otherwise unchanged.

The fresh check currently enumerates a bounded root for each candidate;
a large set can therefore take a long time. Do not claim performance parity
or unbounded batch safety. Grouped rechecks or held direct-leaf acquisition
need separate evidence. No host cleanup or production installation is needed
to test this change.

Focused synthetic Node tests cover typed states, refusal of malformed and old
responses, exact membership, stale generations, scoped cancellation, changed
metadata, selected incomplete maintenance and legacy containment. The native
fixture tests use freshly owned scratch folders for direct-only/missing,
flat entry budgets, cancellation, malformed paths, exact job ownership and
real Windows junction refusal. Native compile/run, strict full lint/typecheck,
packaged browser/desktop acceptance, complete coverage evidence and all
release gates must still pass before merge. The new source tests do not
replace those gates.
