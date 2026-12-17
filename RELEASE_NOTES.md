# Purgeon 1.7.0

Windows x64 release.

- Open **Disk Usage**, then select **What grew?** to compare two scans from PurgeonDiskGrowth. Choose an older and a newer snapshot of the same folder.
- The report ranks folders by size change. It shows the before and after sizes. It rejects incomplete scans and scans of different folders. It only reads the snapshots and does not delete files.
- The app has stricter rules for embedded web content. This release also updates dependencies and removes unused MSI settings. The Setup executable and PortableApps package remain the two download options.

## Qualification limits

The installers are unsigned. Windows can show a publisher warning. The new view does not perform live removal, write registry settings, or require administrator access. This release does not add new qualification for live vendor removal, Safe Mode, or elevation.
