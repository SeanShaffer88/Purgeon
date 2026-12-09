# Purgeon 1.6.6

Windows x64 release.

- Registry, service and elevation work now runs through typed native operations. The program no longer starts reg.exe, sc.exe or net.exe.
- Registry writes save the old state first. The program checks the user again before each write. It reads the result back after the write.
- Two crash paths in the native layer now return a clean error.
- Five screens now show an error when an action fails.
- The release pipeline now checks all dependencies. High and critical flaws stop the release. This release fixes one critical flaw, two high flaws, and five Rust flaws.

## Qualification limits

This release is unsigned. Windows may show a publisher warning. The Windows runtime behavior of this build is unverified. The new native registry, service and elevation operations are unverified on a real machine. Live vendor removal, UAC, Safe Mode, and vendor utilities outliving Purgeon remain unverified.
