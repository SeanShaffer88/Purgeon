// Explorer right-click entries: "Who owns this?" on files and folders, and "Uninstall with
// Purgeon" on shortcuts and programs. They are added for the current user only, under
// keys named SweepUninstall* (the name before the rename, kept so entries made by older versions
// are still recognised), and turning them off deletes exactly those keys again.
import { sys } from './sys.js';
import { runPS, psq } from './shell.js';
import * as registry from './registry.js';

const CLASSES = 'HKCU\\Software\\Classes';
const ENTRIES = [
  { key: `${CLASSES}\\*\\shell\\SweepUninstallWhoOwns`, label: 'Who owns this? (Purgeon)', arg: '--who-owns' },
  { key: `${CLASSES}\\Directory\\shell\\SweepUninstallWhoOwns`, label: 'Who owns this? (Purgeon)', arg: '--who-owns' },
  { key: `${CLASSES}\\lnkfile\\shell\\SweepUninstallUninstall`, label: 'Uninstall with Purgeon', arg: '--uninstall-target' },
  { key: `${CLASSES}\\exefile\\shell\\SweepUninstallUninstall`, label: 'Uninstall with Purgeon', arg: '--uninstall-target' },
];

export async function enabled() {
  return (await registry.queryKey(ENTRIES[0].key)).ok;
}

export async function enable() {
  for (const e of ENTRIES) {
    for (const [key, name, data] of [
      [e.key, 'MUIVerb', e.label],
      [e.key, 'Icon', `"${sys.info.exe}",0`],
      [`${e.key}\\command`, null, `"${sys.info.exe}" ${e.arg} "%1"`],
    ]) {
      const r = await registry.setValue(key, name, 'REG_SZ', data);
      if (!r.ok) throw new Error(r.stderr.trim());
    }
  }
  return true;
}

export async function disable() {
  for (const e of ENTRIES) {
    const r = await registry.deleteKey(e.key);
    if (!r.ok && !/unable to find/i.test(r.stderr)) throw new Error(r.stderr.trim());
  }
  return false;
}

// The target of a shortcut, or the path itself.
export async function resolveTarget(p) {
  if (!/\.lnk$/i.test(p)) return p;
  const t = await runPS(`(New-Object -ComObject WScript.Shell).CreateShortcut(${psq(p)}).TargetPath`).catch(() => '');
  return t.trim() || p;
}
