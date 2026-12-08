# Purgeon 1.6.5

Windows x64 patch release.

- The portable installer now shows the Purgeon banner. Version 1.6.4 showed the default PortableApps.com banner.
- The build writes the Purgeon banner into the installer builder before the builder compiles the package. The build then reads the finished package. It stops with an error if the compiled banner is not the Purgeon banner.
- Nothing else changes in this release.

## Qualification limits

This release is unsigned. Windows may show a publisher warning. The Windows runtime behavior of this build is unverified. Live vendor removal, UAC, Safe Mode, and vendor utilities outliving Purgeon remain unverified.

## Downloads and rollback

Choose `Purgeon-Setup-x64.exe` to install or `PurgeonPortable_1.6.5.paf.exe` for the portable package. Run the portable package and it places Purgeon in a folder you choose. Your data stays in that folder's `Data` folder. Upgrades keep that data. Check either file against `SHA256SUMS.txt` before use.
