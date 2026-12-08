# Purgeon 1.6.4

Windows x64 patch release.

- Releases now include `SHA256SUMS.txt`, with the SHA-256 of both release assets. You can verify a download before running it.
- Paths past the old 260-character limit now work. The app declares long-path awareness, and the native path guard accepts the extended path spelling. All existing path refusals still apply.
- The generic exec command now accepts only the system tools Purgeon actually uses. Any other name, or a name carrying a path, is refused.
- Install monitoring reads the current user's SID through a typed native operation instead of a PowerShell script.
- Launching Purgeon while it is already running brings the running window forward, restoring it from the tray or a minimized state, instead of showing a "busy" message.
- Backup manifests use stronger encryption: PBKDF2-HMAC-SHA256 at 600,000 iterations. Backups written by earlier versions still open and are not rewritten.
- Fewer timers: the window refit now runs on resize, focus, and visibility changes, and the Processes view pauses while the window is hidden.
- Consistency fixes: monitor notes validate the record id, system tools resolve from the operating system's system directory instead of the `SystemRoot` variable, and scheduled-task operations return an explicit error when the expected before-state is missing.

## Qualification limits

This release is unsigned. Windows may display a publisher warning. Live vendor removal, UAC, Safe Mode, and vendor utilities outliving Purgeon remain unverified.

## Downloads and rollback

Choose `Purgeon-Setup-x64.exe` to install or `PurgeonPortable_1.6.4.paf.exe` for the portable package. Run the portable package and it places Purgeon in a folder you choose; your data stays in that folder's `Data` folder and is kept across upgrades. Check either file against `SHA256SUMS.txt` before use.
