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
#        ships. It is placed in AppInfo, the slot the PortableApps.com
#        Installer reads its custom installer graphics from — never loose
#        in the tree, where the installer wizard would drop it.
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
#
# Preflight, before the builder runs (this release's standing checks):
# the tree's AppInfo icon is byte-identical to the app icon the manifest
# names, the root launcher copy is byte-identical to the payload
# executable (so its icon is the app icon too), installer.ini carries the
# three upgrade lines, and installer.bmp is a 164x314 BMP. The staged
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
#   scripts/build-paf.ps1 -PayloadDir stage -Version 1.6.4 `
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

# Draw the installer's left-side banner: 164x314, Purgeon's charcoal,
# the app's own icon art, the program name and tagline, a crimson rule.
# Drawn at build time from src-tauri/icons/icon.png so it cannot drift
# from the icon the program ships.
function New-InstallerBanner([string]$iconPng, [string]$destination) {
    Add-Type -AssemblyName System.Drawing
    $bitmap = [System.Drawing.Bitmap]::new(164, 314)
    $graphics = [System.Drawing.Graphics]::FromImage($bitmap)
    try {
        $graphics.Clear([System.Drawing.Color]::FromArgb(23, 24, 28))
        $graphics.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
        $graphics.TextRenderingHint = [System.Drawing.Text.TextRenderingHint]::AntiAliasGridFit
        $icon = [System.Drawing.Image]::FromFile($iconPng)
        try {
            $graphics.DrawImage($icon, [System.Drawing.Rectangle]::new(42, 28, 80, 80))
        } finally { $icon.Dispose() }
        $nameFont = [System.Drawing.Font]::new('Segoe UI', 15, [System.Drawing.FontStyle]::Bold)
        $tagFont = [System.Drawing.Font]::new('Segoe UI', 8)
        try {
            $white = [System.Drawing.Brushes]::White
            $gray = [System.Drawing.SolidBrush]::new([System.Drawing.Color]::FromArgb(176, 180, 188))
            try {
                $nameSize = $graphics.MeasureString('PURGEON', $nameFont)
                $graphics.DrawString('PURGEON', $nameFont, $white, (164 - $nameSize.Width) / 2, 122)
                $graphics.DrawString('Windows uninstaller', $tagFont, $gray, 30, 152)
                $graphics.DrawString('that removes what', $tagFont, $gray, 30, 168)
                $graphics.DrawString('programs leave behind', $tagFont, $gray, 24, 184)
            } finally { $gray.Dispose() }
        } finally { $nameFont.Dispose(); $tagFont.Dispose() }
        $rule = [System.Drawing.SolidBrush]::new([System.Drawing.Color]::FromArgb(172, 30, 54))
        try { $graphics.FillRectangle($rule, 0, 306, 164, 8) } finally { $rule.Dispose() }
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
    # The banner, drawn from the app's own icon art.
    $banner = Join-Path $tree 'App\AppInfo\installer.bmp'
    New-InstallerBanner (Join-Path $repoRoot 'src-tauri/icons/icon.png') $banner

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
    if ($bmpWidth -ne 164 -or [Math]::Abs($bmpHeight) -ne 314) {
        throw "Preflight: installer.bmp is ${bmpWidth}x$bmpHeight, not 164x314."
    }
    Write-Host '  icons match the app icon; installer.ini carries the upgrade rule; banner is a 164x314 BMP in AppInfo; the unattended contract reads back (help.html, appicon_16/32.png, appinfo.ini format and version entries)'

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
    $outFile = Join-Path $OutputDir $pafName
    Copy-Item -LiteralPath $paf -Destination $outFile -Force
    Write-Host "Built $outFile"
    Write-Host "  size:   $((Get-Item -LiteralPath $outFile).Length) bytes"
    Write-Host "  sha256: $(Sha256 $outFile)"
}
finally {
    Remove-Item -Recurse -Force $work -ErrorAction SilentlyContinue
}
