import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// Packaging guard for the portable installer's banner.
//
// Why this exists: v1.6.4 shipped the PortableApps.com wizard's default
// banner. The build drew Purgeon's banner and placed it in the package
// tree, but the installer wizard deletes tree-side bitmaps before
// compiling and compiles the bitmap from the builder package's own
// App\installer folder instead. The fix lives in scripts/build-paf.ps1:
// it overwrites that builder slot (hash-checked) before the wizard
// runs, and reads the built .paf.exe back to prove the compiled banner
// is Purgeon's. These checks fail if either step is removed, so the
// default banner cannot ship again unnoticed.
const script = readFileSync(new URL('../scripts/build-paf.ps1', import.meta.url), 'utf8');

test('paf build brands the builder package slot, not only the tree', () => {
  assert.match(
    script,
    /App\\installer\\PortableApps\.comInstaller\.bmp/,
    'build-paf.ps1 does not overwrite the builder package banner (App\\installer\\PortableApps.comInstaller.bmp) — a banner placed only in the tree is deleted by the wizard before compiling',
  );
  assert.match(
    script,
    /App\\installer\\PortableApps\.comInstaller\.ico/,
    'build-paf.ps1 does not overwrite the builder package installer icon (App\\installer\\PortableApps.comInstaller.ico)',
  );
  assert.match(
    script,
    /did not land in the builder package/,
    'build-paf.ps1 does not hash-check the branding it copies into the builder package',
  );
});

test('paf build reads the compiled banner back out of the built package', () => {
  assert.match(
    script,
    /modern-wizard\.bmp/,
    'build-paf.ps1 does not read the compiled banner ($PLUGINSDIR\\modern-wizard.bmp) back out of the built .paf.exe',
  );
  assert.match(
    script,
    /Sha256 \$builtBmp\) -ne \$bannerHash/,
    'build-paf.ps1 does not compare the compiled banner hash to the drawn banner hash',
  );
});
