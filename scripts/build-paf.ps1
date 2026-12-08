# Builds the Purgeon portable installer: PurgeonPortable_<version>.paf.exe.
#
# What a release hands out is two files: the setup program (the Tauri NSIS
# bundle) and this one, a PortableApps.com Format installer of the same
# payload. It replaces the portable ZIP the releases carried up to v1.6.3.
# The steps:
#
#   1. CrimsonInstall, the release pinned as crimsoninstall in
#      packaging/crimsoninstall.json. It is downloaded (or taken from
#      -Packer) and used only if its size and SHA-256 are the ones written
#      there. Only its `paf-tree` command is run.
#   2. The PortableApps.com Installer, the release pinned as
#      portableapps_installer in the same file. What is downloaded is an
#      NSIS package of the builder, not the builder:
#      PortableApps.comInstaller.exe is taken out of it with 7-Zip (which
#      a windows-latest runner carries) and the package itself is never run.
#      The extracted builder package is also where the branding goes: its
#      App\installer\PortableApps.comInstaller.bmp and .ico are replaced
#      with Purgeon's banner and program icon, hash-checked, before the
#      wizard runs — the wizard copies those two files into the tree and
#      compiles them, and deletes any bitmap of that name placed in the
#      tree itself (see the note at the bottom of this header).
#   3. `paf-tree` reads packaging/installer.toml (its [paf] section is
#      Purgeon's part of it) and the payload folder and makes the
#      PortableApps tree. It is NOT told to invoke the installer: the tree
#      is completed first (step 4), so the builder is run separately.
#   4. The tree is completed for Purgeon:
#      - App\AppInfo\installer.ini with the upgrade rule written out:
#        App and Other are replaced, Data is preserved
#        ([MainDirectories] RemoveAppDirectory=true,
#        RemoveDataDirectory=false, RemoveOtherDirectory=true — the
#        PortableApps.com defaults, stated so they are read, not assumed).
#      - App\AppInfo\installer.bmp, the installer's left-side banner,
#        drawn here from the app's own icon (src-tauri/icons/icon.png) on
#        Purgeon's charcoal, so the banner always shows the program as it
#        ships. The tree copy is the package's own record of the banner;
#        the banner a user sees is the one compiled from the builder
#        package's App\installer slot in step 2, from these same bytes.
#      The app itself does the rest: in the package layout it resolves
#      its data root to the package's Data folder (portable_dir /
#      paf_data_root in src-tauri/src/lib.rs), so settings, backups and
#      WebView2 data live in Data and survive upgrades.
#   5. The builder runs on the tree under a timeout (an incomplete tree
#      makes it wait forever on a prompt; the timeout turns that into an
#      error). The produced file is found on disk, not taken from any
#      report: exactly one PurgeonPortable_*.paf.exe must sit beside the
#      tree. The builder names it with the version as written (three
#      parts); a four-part padded name is renamed to the three-part
#      release name.
#   6. The built .paf.exe is read back before it is handed out: 7-Zip
#      opens it and a post-build preflight proves the compiled-in banner
#      is Purgeon's (the wizard image at $PLUGINSDIR\modern-wizard.bmp,
#      hash-equal to the drawn banner), the installer's file icon
#      carries the program icon's frame, and the Data-preserving
#      upgrade rule is inside. A failure stops the build — v1.6.4
#      shipped the wizard's default banner because nothing read the
#      built file back.
#
# NOTE on the banner (verified against the official installer 3.9.26's
# own wizard source, Other\Source\InstallerWizard.nsi in the pinned
# package, and against the shipped v1.6.4 artifact): before compiling,
# the wizard deletes any Other\Source\PortableApps.comInstaller.bmp
# already in the tree and copies in the one from the builder package's
# own App\installer folder. A banner placed only in the tree therefore
# never shows — v1.6.4's .paf.exe carried the wizard's default image,
# proven by extracting the shipped file and finding the default bitmap
# at $PLUGINSDIR\modern-wizard.bmp. The branding that compiles is the
# builder package's: step 2 replaces App\installer\
# PortableApps.comInstaller.bmp with the drawn banner and
# App\installer\PortableApps.comInstaller.ico with
# src-tauri/icons/icon.ico inside the extracted builder package, and
# step 6 reads the built .paf.exe back to prove both landed.
#
# Preflight, before the builder runs (this release's standing checks):
# the tree's AppInfo icon is byte-identical to the app icon the manifest
# names, the root launcher copy is byte-identical to the payload
# executable (so its icon is the app icon too), installer.ini carries the
# three upgrade lines, and installer.bmp is a 328x628 24-bit BMP. The staged
# tree is also read back against the builder's unattended contract —
# help.html at the root, appicon_16.png and appicon_32.png in AppInfo,
# and appinfo.ini carrying Type=PortableApps.comFormat plus the version
# entries: the wizard (InstallerWizard.nsi in the pinned builder
# package) logs an error for every missing piece, and a logged error
# keeps it from exiting unattended. paf-tree generates and verifies
# those pieces itself; the read-backs here are the release's own check
# that the staged tree the builder is about to consume has them, so a
# future packer change fails fast naming the gap instead of hanging a
# CI job. Any failure stops the build; nothing is claimed that was not
# read back.
#
# Example (release pipeline, from scripts/package-windows.ps1):
#   scripts/build-paf.ps1 -PayloadDir stage -Version 1.6.5 `
#     -OutputDir release

[CmdletBinding()]
param(
    # Folder whose CONTENTS are the payload: purgeon.exe, the `portable`
    # marker file and PORTABLE.txt.
    [Parameter(Mandatory = $true)]
    [string]$PayloadDir,

    # Version to stamp. Defaults to the version in package.json.
    [string]$Version,

    # A copy of the CrimsonInstall release asset that is already on this
    # machine, to use instead of downloading one. Held to the same pin.
    [string]$Packer,

    # A copy of the PortableApps.com Installer package that is already on
    # this machine, to use instead of downloading one. Held to the same pin.
    [string]$Package,

    # Where the built .paf.exe goes. Defaults to <repo>\release-paf.
    [string]$OutputDir
)

$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'

function Sha256([string]$path) {
    return (Get-FileHash -Algorithm SHA256 -LiteralPath $path).Hash.ToLowerInvariant()
}

# The largest PNG frame of an .ico file (the 256px frame, width byte
# 0), returned as raw bytes — the same bytes a compiled exe carries
# in its icon resources, so a byte search proves an exe was built
# from this icon.
function Get-IcoPngFrame([string]$path) {
    $bytes = [System.IO.File]::ReadAllBytes($path)
    if ($bytes.Length -lt 6 -or $bytes[0] -ne 0 -or $bytes[1] -ne 0 -or $bytes[2] -ne 1 -or $bytes[3] -ne 0) {
        throw "$path is not an .ico file."
    }
    $count = [System.BitConverter]::ToUInt16($bytes, 4)
    for ($i = 0; $i -lt $count; $i++) {
        $off = 6 + ($i * 16)
        $width = $bytes[$off]
        $size = [System.BitConverter]::ToInt32($bytes, $off + 8)
        $dataOff = [System.BitConverter]::ToInt32($bytes, $off + 12)
        if ($width -eq 0 -and $size -gt 8 -and $dataOff + $size -le $bytes.Length -and
            $bytes[$dataOff] -eq 0x89 -and $bytes[$dataOff + 1] -eq 0x50 -and
            $bytes[$dataOff + 2] -eq 0x4E -and $bytes[$dataOff + 3] -eq 0x47) {
            return ,$bytes[$dataOff..($dataOff + $size - 1)]
        }
    }
    throw "$path has no 256px PNG frame."
}

# True when $needle's bytes occur verbatim inside $haystack's bytes.
function Test-BytesContain([byte[]]$haystack, [byte[]]$needle) {
    if ($needle.Length -eq 0 -or $needle.Length -gt $haystack.Length) { return $false }
    for ($i = 0; $i -le $haystack.Length - $needle.Length; $i++) {
        if ($haystack[$i] -ne $needle[0]) { continue }
        $found = $true
        for ($j = 1; $j -lt $needle.Length; $j++) {
            if ($haystack[$i + $j] -ne $needle[$j]) { $found = $false; break }
        }
        if ($found) { return $true }
    }
    return $false
}

# Run a program to the end with its output captured and a timeout: a
# windowed program is not waited for by PowerShell unless it is made to,
# and the official builder waits forever on a prompt when a tree is
# incomplete.
function Invoke-Program([string]$file, [string[]]$arguments, [int]$seconds = 600) {
    $psi = [System.Diagnostics.ProcessStartInfo]::new()
    $psi.FileName = $file
    foreach ($a in $arguments) { $psi.ArgumentList.Add($a) }
    $psi.UseShellExecute = $false
    $psi.RedirectStandardOutput = $true
    $psi.RedirectStandardError = $true
    $psi.StandardOutputEncoding = [System.Text.Encoding]::UTF8
    $psi.StandardErrorEncoding = [System.Text.Encoding]::UTF8
    $psi.CreateNoWindow = $true
    $process = [System.Diagnostics.Process]::Start($psi)
    $stdout = $process.StandardOutput.ReadToEndAsync()
    $stderr = $process.StandardError.ReadToEndAsync()
    $finished = $process.WaitForExit($seconds * 1000)
    if (-not $finished) {
        try { $process.Kill($true) } catch { }
        return [pscustomobject]@{ Code = -1; Out = ""; Err = "timed out after $seconds s" }
    }
    $process.WaitForExit()
    return [pscustomobject]@{ Code = $process.ExitCode; Out = $stdout.Result; Err = $stderr.Result }
}

# Run CrimsonInstall with stdout/stderr redirected to files and a real
# exit code, parsing its JSON (a windowed program's pipe can close early
# in CI and fail steps that had succeeded).
function Invoke-CrimsonJson([string]$tool, [string[]]$arguments) {
    $tag = [guid]::NewGuid().ToString('N')
    $stdoutPath = Join-Path ([IO.Path]::GetTempPath()) "crimson-$tag.out"
    $stderrPath = Join-Path ([IO.Path]::GetTempPath()) "crimson-$tag.err"
    try {
        $argLine = ($arguments | ForEach-Object { '"' + $_ + '"' }) -join ' '
        $proc = Start-Process -FilePath $tool -ArgumentList $argLine -Wait -PassThru -NoNewWindow -RedirectStandardOutput $stdoutPath -RedirectStandardError $stderrPath
        $raw = Get-Content -LiteralPath $stdoutPath -Raw
        if ($proc.ExitCode -ne 0) {
            $errText = Get-Content -LiteralPath $stderrPath -Raw
            throw "CrimsonInstall $($arguments[0]) failed (exit $($proc.ExitCode)): $errText $raw"
        }
        if (-not $raw) { throw "CrimsonInstall $($arguments[0]) produced no output" }
        return ($raw | ConvertFrom-Json)
    } finally {
        Remove-Item -LiteralPath $stdoutPath, $stderrPath -Force -ErrorAction SilentlyContinue
    }
}

# Download one pinned file, or take the copy that is already here, and
# hold it to the pin either way. A file that is not the pinned one is
# deleted and the script stops: it is somebody else's program, and it is
# not run.
function Get-Pinned([string]$name, [string]$url, [long]$size, [string]$sha256, [string]$dest, [string]$local) {
    if ($local) {
        Copy-Item -LiteralPath (Resolve-Path $local).Path -Destination $dest
        Write-Host "  taken from $local"
    } else {
        for ($attempt = 1; $attempt -le 4 -and -not (Test-Path -LiteralPath $dest); $attempt++) {
            try {
                Invoke-WebRequest -Uri $url -OutFile $dest -UseBasicParsing -MaximumRedirection 5
                Write-Host "  downloaded from $url"
            } catch {
                Write-Host "  attempt ${attempt}: $($_.Exception.Message)"
                Remove-Item -LiteralPath $dest -Force -ErrorAction SilentlyContinue
                Start-Sleep -Seconds (5 * $attempt)
            }
        }
    }
    if (-not (Test-Path -LiteralPath $dest)) {
        throw "$name could not be downloaded from $url"
    }
    $gotSize = (Get-Item -LiteralPath $dest).Length
    $gotSum = Sha256 $dest
    Write-Host "  $gotSize bytes, sha256 $gotSum"
    if ($gotSize -ne $size -or $gotSum -ne $sha256) {
        Remove-Item -LiteralPath $dest -Force -ErrorAction SilentlyContinue
        throw "That is not the file packaging/crimsoninstall.json names ($size bytes, sha256 $sha256). It was not run."
    }
}

# Draw the installer's left-side banner: 328x628, Purgeon's charcoal,
# the app's own icon art, the program name and tagline, a crimson rule.
# 328x628 is the size of the wizard's own bitmap in the builder package
# (App\installer\PortableApps.comInstaller.bmp), so the drawn banner
# replaces it at its native size and compiles byte-for-byte. Drawn at
# build time from src-tauri/icons/icon.png so it cannot drift from the
# icon the program ships.
function New-InstallerBanner([string]$iconPng, [string]$destination) {
    Add-Type -AssemblyName System.Drawing
    $bitmap = [System.Drawing.Bitmap]::new(328, 628, [System.Drawing.Imaging.PixelFormat]::Format24bppRgb)
    $graphics = [System.Drawing.Graphics]::FromImage($bitmap)
    try {
        $graphics.Clear([System.Drawing.Color]::FromArgb(23, 24, 28))
        $graphics.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
        $graphics.TextRenderingHint = [System.Drawing.Text.TextRenderingHint]::AntiAliasGridFit
        $icon = [System.Drawing.Image]::FromFile($iconPng)
        try {
            $graphics.DrawImage($icon, [System.Drawing.Rectangle]::new(84, 56, 160, 160))
        } finally { $icon.Dispose() }
        $nameFont = [System.Drawing.Font]::new('Segoe UI', 30, [System.Drawing.FontStyle]::Bold)
        $tagFont = [System.Drawing.Font]::new('Segoe UI', 16)
        try {
            $white = [System.Drawing.Brushes]::White
            $gray = [System.Drawing.SolidBrush]::new([System.Drawing.Color]::FromArgb(176, 180, 188))
            try {
                $nameSize = $graphics.MeasureString('PURGEON', $nameFont)
                $graphics.DrawString('PURGEON', $nameFont, $white, (328 - $nameSize.Width) / 2, 244)
                $graphics.DrawString('Windows uninstaller', $tagFont, $gray, 60, 304)
                $graphics.DrawString('that removes what', $tagFont, $gray, 60, 336)
                $graphics.DrawString('programs leave behind', $tagFont, $gray, 48, 368)
            } finally { $gray.Dispose() }
        } finally { $nameFont.Dispose(); $tagFont.Dispose() }
        $rule = [System.Drawing.SolidBrush]::new([System.Drawing.Color]::FromArgb(172, 30, 54))
        try { $graphics.FillRectangle($rule, 0, 612, 328, 16) } finally { $rule.Dispose() }
    } finally { $graphics.Dispose() }
    try { $bitmap.Save($destination, [System.Drawing.Imaging.ImageFormat]::Bmp) }
    finally { $bitmap.Dispose() }
}

$repoRoot = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path

if (-not $Version) {
    $Version = (Get-Content -Raw -LiteralPath (Join-Path $repoRoot 'package.json') | ConvertFrom-Json).version
}
if ($Version -notmatch '^\d+\.\d+\.\d+$') { throw "The version is '$Version', not three numbers" }
$padded = "$Version.0"
$pafName = "PurgeonPortable_$Version.paf.exe"
Write-Host "=== portable installer: Purgeon $Version ==="

$PayloadDir = (Resolve-Path $PayloadDir).Path
if (-not (Test-Path (Join-Path $PayloadDir 'purgeon.exe'))) {
    throw "Payload $PayloadDir does not contain purgeon.exe — pass the portable payload folder."
}
if (-not (Test-Path (Join-Path $PayloadDir 'portable'))) {
    throw "Payload $PayloadDir does not contain the 'portable' marker file — the package would not start in portable mode."
}
$carried = @(Get-ChildItem -LiteralPath $PayloadDir -Recurse -File -Force).Count
if (-not $OutputDir) { $OutputDir = Join-Path $repoRoot 'release-paf' }
New-Item -ItemType Directory -Force $OutputDir | Out-Null
$OutputDir = (Resolve-Path $OutputDir).Path

$pins = Get-Content -Raw -LiteralPath (Join-Path $repoRoot 'packaging/crimsoninstall.json') | ConvertFrom-Json

$work = Join-Path ([IO.Path]::GetTempPath()) "purgeon-paf-$([guid]::NewGuid().ToString('N'))"
New-Item -ItemType Directory -Force $work | Out-Null
try {
    # ---- CrimsonInstall: the pinned packer, checked -------------------
    $pin = $pins.crimsoninstall
    # The destination variable must NOT be named $packer: PowerShell
    # variable names are case-insensitive, so it would be the -Packer
    # parameter itself, and assigning the (not yet downloaded) destination
    # path to it would make Get-Pinned take its local-copy branch and fail
    # on Resolve-Path for a file that does not exist yet.
    $packerPath = Join-Path $work $pin.asset
    Write-Host "--- CrimsonInstall $($pin.version): $($pin.asset)"
    Get-Pinned $pin.asset $pin.url ([long]$pin.size) $pin.sha256 $packerPath $Packer
    $tool = $packerPath

    # ---- 1. the PortableApps.com Installer, out of its package --------
    $pin = $pins.portableapps_installer
    $pkgDir = Join-Path $work 'portableapps'
    New-Item -ItemType Directory -Force $pkgDir | Out-Null
    $pkg = Join-Path $pkgDir $pin.asset
    Write-Host "--- PortableApps.com Installer $($pin.version): $($pin.asset)"
    Get-Pinned $pin.asset $pin.url ([long]$pin.size) $pin.sha256 $pkg $Package

    $sevenZip = $null
    foreach ($candidate in @("C:\Program Files\7-Zip\7z.exe", "C:\Program Files (x86)\7-Zip\7z.exe")) {
        if (Test-Path -LiteralPath $candidate) { $sevenZip = $candidate; break }
    }
    if (-not $sevenZip) {
        $found = Get-Command '7z.exe' -ErrorAction SilentlyContinue
        if ($found) { $sevenZip = $found.Source }
    }
    if (-not $sevenZip) {
        throw '7-Zip is not on this machine, and the PortableApps.com Installer is taken out of its package with nothing else. A windows-latest runner carries it.'
    }
    $builderDir = Join-Path $pkgDir 'builder'
    Write-Host "--- take the builder out of its package: $sevenZip"
    $r = Invoke-Program $sevenZip @('x', '-y', "-o$builderDir", $pkg) 120
    if ($r.Code -ne 0) { throw "7-Zip could not open the package (exit $($r.Code)): $($r.Out) $($r.Err)" }
    $builder = Join-Path $builderDir 'PortableApps.comInstaller.exe'
    if (-not (Test-Path -LiteralPath $builder)) {
        throw "The package holds no PortableApps.comInstaller.exe at its root."
    }
    Write-Host "  builder: $((Get-Item -LiteralPath $builder).Length) bytes"

    # ---- 1b. branding into the wizard's own slot -----------------------
    # The wizard copies $EXEDIR\App\installer\*.* into the tree's
    # Other\Source and compiles PortableApps.comInstaller.bmp/.ico
    # into the .paf.exe — and deletes any bitmap of that name placed
    # in the tree first. So the custom banner and installer icon go
    # HERE, in the extracted builder package, never only in the tree.
    $bannerSource = Join-Path $work 'installer.bmp'
    New-InstallerBanner (Join-Path $repoRoot 'src-tauri/icons/icon.png') $bannerSource
    $bannerHash = Sha256 $bannerSource
    $appIconPath = Join-Path $repoRoot 'src-tauri/icons/icon.ico'
    $iconHash = Sha256 $appIconPath
    $iconFrame = Get-IcoPngFrame $appIconPath
    $wizardBmp = Join-Path $builderDir 'App\installer\PortableApps.comInstaller.bmp'
    $wizardIco = Join-Path $builderDir 'App\installer\PortableApps.comInstaller.ico'
    if (-not (Test-Path -LiteralPath $wizardBmp)) { throw "The builder package holds no App\installer\PortableApps.comInstaller.bmp — the pin moved; re-check the branding slot." }
    if (-not (Test-Path -LiteralPath $wizardIco)) { throw "The builder package holds no App\installer\PortableApps.comInstaller.ico — the pin moved; re-check the branding slot." }
    Copy-Item -LiteralPath $bannerSource -Destination $wizardBmp -Force
    Copy-Item -LiteralPath $appIconPath -Destination $wizardIco -Force
    if ((Sha256 $wizardBmp) -ne $bannerHash) { throw "The custom banner did not land in the builder package." }
    if ((Sha256 $wizardIco) -ne $iconHash) { throw "The program icon did not land in the builder package." }
    Write-Host "  branding: custom banner + program icon in the builder's App\installer slot"

    # ---- 2. the tree ---------------------------------------------------
    $tree = Join-Path $work 'PurgeonPortable'
    Write-Host '--- paf-tree'
    $made = Invoke-CrimsonJson $tool @(
        'paf-tree', '--manifest', (Join-Path $repoRoot 'packaging/installer.toml'),
        '--payload', $PayloadDir, '--out', $tree,
        '--version', $Version, '--json')
    $problems = New-Object System.Collections.Generic.List[string]
    if ($made.ok -ne $true) { $problems.Add('paf-tree did not say ok') }
    if ($made.appid -cne 'PurgeonPortable') { $problems.Add("paf-tree built appid '$($made.appid)', not PurgeonPortable") }
    if ($made.package_version -cne $padded) { $problems.Add("paf-tree reports package version '$($made.package_version)'; $pafName was packed for $padded") }
    if ([int]$made.payload_files -ne $carried) { $problems.Add("paf-tree reports $($made.payload_files) payload files; the folder holds $carried") }
    if ($problems.Count -gt 0) { throw "The portable tree failed verification: $($problems -join '; ')." }

    # ---- 3. complete the tree for Purgeon ------------------------------
    Write-Host '--- complete the tree'
    $payloadInTree = Join-Path $tree 'App\Purgeon'
    if (-not (Test-Path (Join-Path $payloadInTree 'purgeon.exe'))) {
        throw "The tree holds no payload exe at App\Purgeon\purgeon.exe."
    }
    if (-not (Test-Path (Join-Path $payloadInTree 'portable'))) {
        throw "The tree holds no 'portable' marker beside the payload exe."
    }
    # The upgrade rule, written out (the PortableApps.com defaults):
    # App and Other are replaced on upgrade, Data is preserved.
    $installerIni = Join-Path $tree 'App\AppInfo\installer.ini'
    if (Test-Path -LiteralPath $installerIni) {
        throw "paf-tree already wrote App\AppInfo\installer.ini; refusing to overwrite it blindly."
    }
    [System.IO.File]::WriteAllText($installerIni,
        "[MainDirectories]`r`nRemoveAppDirectory=true`r`nRemoveDataDirectory=false`r`nRemoveOtherDirectory=true`r`n")
    # The banner's tree copy, from the same drawn bytes branded into the
    # builder package in step 1b (the compiled banner comes from there).
    $banner = Join-Path $tree 'App\AppInfo\installer.bmp'
    Copy-Item -LiteralPath $bannerSource -Destination $banner

    # ---- preflight: read the tree back ---------------------------------
    Write-Host '--- preflight'
    $appIcon = Join-Path $repoRoot 'src-tauri/icons/icon.ico'
    if ((Sha256 (Join-Path $tree 'App\AppInfo\appicon.ico')) -ne (Sha256 $appIcon)) {
        throw 'Preflight: App\AppInfo\appicon.ico is not the app icon from src-tauri/icons/icon.ico.'
    }
    if ((Sha256 (Join-Path $tree 'PurgeonPortable.exe')) -ne (Sha256 (Join-Path $payloadInTree 'purgeon.exe'))) {
        throw 'Preflight: the root launcher copy differs from the payload executable, so its icon is not proven to be the app icon.'
    }
    $iniText = Get-Content -Raw -LiteralPath $installerIni
    foreach ($line in @('RemoveAppDirectory=true', 'RemoveDataDirectory=false', 'RemoveOtherDirectory=true')) {
        if ($iniText -notmatch [regex]::Escape($line)) { throw "Preflight: installer.ini is missing '$line'." }
    }
    # The unattended contract, read back from the staged tree (see the
    # header): every piece the builder wizard logs an error for.
    if (-not (Test-Path -LiteralPath (Join-Path $tree 'help.html'))) {
        throw 'Preflight: help.html is missing at the tree root; the builder wizard logs an error for it and will not exit unattended.'
    }
    foreach ($png in @('appicon_16.png', 'appicon_32.png')) {
        if (-not (Test-Path -LiteralPath (Join-Path $tree "App\AppInfo\$png"))) {
            throw "Preflight: App\AppInfo\$png is missing; the builder wizard logs an error for it and will not exit unattended."
        }
    }
    $appinfoText = Get-Content -Raw -LiteralPath (Join-Path $tree 'App\AppInfo\appinfo.ini')
    foreach ($needle in @('Type=PortableApps.comFormat', 'AppID=PurgeonPortable', "PackageVersion=$padded", "DisplayVersion=$Version", 'Start=App\Purgeon\purgeon.exe')) {
        if (-not $appinfoText.Contains($needle)) {
            throw "Preflight: appinfo.ini is missing '$needle'; the builder wizard logs an error for missing appinfo entries and will not exit unattended."
        }
    }
    $bmpBytes = [System.IO.File]::ReadAllBytes($banner)
    if ($bmpBytes.Length -lt 26 -or $bmpBytes[0] -ne 0x42 -or $bmpBytes[1] -ne 0x4D) {
        throw 'Preflight: installer.bmp is not a BMP file.'
    }
    $bmpWidth = [BitConverter]::ToInt32($bmpBytes, 18)
    $bmpHeight = [BitConverter]::ToInt32($bmpBytes, 22)
    $bmpBits = [BitConverter]::ToInt16($bmpBytes, 28)
    if ($bmpWidth -ne 328 -or [Math]::Abs($bmpHeight) -ne 628 -or $bmpBits -ne 24) {
        throw "Preflight: installer.bmp is ${bmpWidth}x${bmpHeight} at $bmpBits bits per pixel, not the wizard bitmap's 328x628 at 24."
    }
    Write-Host '  icons match the app icon; installer.ini carries the upgrade rule; banner is a 328x628 24-bit BMP in AppInfo; the unattended contract reads back (help.html, appicon_16/32.png, appinfo.ini format and version entries)'

    # ---- 4. the builder, and the read-back ------------------------------
    Write-Host '--- PortableApps.com Installer'
    $r = Invoke-Program $builder @($tree) 900
    if ($r.Code -ne 0) { throw "The PortableApps.com Installer failed (exit $($r.Code)): $($r.Out) $($r.Err)" }
    $onDisk = @(Get-ChildItem -LiteralPath $work -Filter 'PurgeonPortable_*.paf.exe' -File -Force)
    if ($onDisk.Count -ne 1) {
        throw "The builder left $($onDisk.Count) portable installers beside the tree ($($onDisk.Name -join ', ')); one was expected."
    }
    $paf = $onDisk[0].FullName
    if ($onDisk[0].Name -cne $pafName) {
        # The one disagreement the builder is known to make: a name
        # padded to four parts. The release names the file with the
        # version as written, so rename — anything else is a failure.
        if ($onDisk[0].Name -ceq "PurgeonPortable_$padded.paf.exe") {
            Write-Host "  NOTE: the builder made '$($onDisk[0].Name)'; the release name is '$pafName' — renaming."
            Move-Item -LiteralPath $paf -Destination (Join-Path $work $pafName)
            $paf = Join-Path $work $pafName
        } else {
            throw "The builder made '$($onDisk[0].Name)'; '$pafName' was expected."
        }
    }
    $bytes = [System.IO.File]::ReadAllBytes($paf)
    if ($bytes.Length -lt 2 -or $bytes[0] -ne 0x4D -or $bytes[1] -ne 0x5A) {
        throw "$pafName does not start with MZ: it is not a Windows program."
    }

    # ---- post-build preflight: read the branding + cleanup back out of
    # the BUILT .paf.exe. The wizard compiles the banner and icon INTO
    # the installer; it does not ship Other\Source in the payload, so no
    # tree-side file can prove what compiled. The banner is read back as
    # the file 7-Zip surfaces as $PLUGINSDIR\modern-wizard.bmp and must
    # be hash-equal to the drawn banner. A failure here is a release
    # blocker, not a warning — v1.6.4 shipped the wizard's default
    # banner precisely because nothing read the built file back.
    $verifyDir = Join-Path $work 'verify'
    $r = Invoke-Program $sevenZip @('x', '-y', "-o$verifyDir", $paf) 120
    if ($r.Code -ne 0) { throw "7-Zip could not open the built $pafName (exit $($r.Code)): $($r.Out) $($r.Err)" }
    $preflight = New-Object System.Collections.Generic.List[string]
    $builtBmp = Join-Path $verifyDir '$PLUGINSDIR\modern-wizard.bmp'
    if (-not (Test-Path -LiteralPath $builtBmp)) { $preflight.Add('built .paf.exe holds no $PLUGINSDIR\modern-wizard.bmp (the compiled-in installer banner is missing)') }
    elseif ((Sha256 $builtBmp) -ne $bannerHash) { $preflight.Add('built .paf.exe banner is not the drawn Purgeon banner (the wizard compiled a different image)') }
    if (-not (Test-BytesContain $bytes $iconFrame)) { $preflight.Add('built .paf.exe does not carry the program icon frame (its file icon is not src-tauri/icons/icon.ico)') }
    $builtInstallerIni = Join-Path $verifyDir 'App\AppInfo\installer.ini'
    if (-not (Test-Path -LiteralPath $builtInstallerIni)) { $preflight.Add('built .paf.exe holds no App\AppInfo\installer.ini (the upgrade rule is missing)') }
    else {
        $builtIniText = [System.IO.File]::ReadAllText($builtInstallerIni)
        foreach ($need in @('RemoveAppDirectory=true', 'RemoveDataDirectory=false', 'RemoveOtherDirectory=true')) {
            if (-not $builtIniText.Contains($need)) { $preflight.Add("installer.ini in the built .paf.exe is missing '$need'") }
        }
    }
    if ($preflight.Count -gt 0) { throw "PAF preflight failed: $($preflight -join '; ')." }
    Write-Host '  post-build preflight: compiled banner + icon match the drawn banner and the program icon; Data-preserving upgrade rule inside the built artifact'

    $outFile = Join-Path $OutputDir $pafName
    Copy-Item -LiteralPath $paf -Destination $outFile -Force
    Write-Host "Built $outFile"
    Write-Host "  size:   $((Get-Item -LiteralPath $outFile).Length) bytes"
    Write-Host "  sha256: $(Sha256 $outFile)"
}
finally {
    Remove-Item -Recurse -Force $work -ErrorAction SilentlyContinue
}
