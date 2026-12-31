# Purgeon 1.8.0 — candidate

Windows x64 release candidate. Version 1.7.0 remains the published stable release until qualification is complete.

- Cleaner opens with a clearer review-first workspace. Inspect individual eligible files and their logical sizes without modifying them. Exact review is read-only and creates no permission to clean.
- Partial, missing, cancelled or stale scans are explicitly distinguished from a clean result. Hidden selections and expired reviews do not authorize cleanup.
- Legacy cleanup is kept separate and subject to its existing restrictions. Unknown removal outcomes are not counted as successful cleanup or automatically recovered.
- Windows-managed permanent cleanup remains unavailable where exact reviewed scope cannot be proved. Protected profile data and unrelated files remain outside the permitted direct-file scope.
- Registry import refuses protected key deletion, unsupported raw types and registry link values before any section can run. A numbered ControlSet and the CurrentControlSet alias no longer substitute for each other in the approved scope; mismatched legacy files require review. Import reads and execution rechecks are capped at 8 MiB and verify the opened local path before reading.

## Qualification limits

This candidate does not enable a new production quarantine writer, nor does it establish universal recoverability. The installers are unsigned. Native Windows qualification, full coverage review and artifact/install verification are required before release. Registry import checks the opened file path and prepared content hash; it does not guarantee held-parent identity, ACL stability, complete race closure, or atomic rollback of multi-entry imports.
