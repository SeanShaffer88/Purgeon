Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'

function Get-NsisSetupName([string] $Version) {
    if ($Version -cnotmatch '^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(-(alpha|beta|rc)\.(0|[1-9]\d*))?$') {
        throw 'Packaging requires a three-part version with an optional alpha.N, beta.N or rc.N prerelease.'
    }
    return "Purgeon_${Version}_x64-setup.exe"
}

function Get-PeMachine([string] $Path) {
    $stream = [IO.File]::OpenRead($Path)
    $reader = [IO.BinaryReader]::new($stream)
    try {
        if ($stream.Length -lt 64 -or $reader.ReadUInt16() -ne 0x5A4D) {
            throw "Not a Windows executable: $Path"
        }
        $stream.Position = 0x3C
        $peOffset = $reader.ReadUInt32()
        if ($peOffset -gt $stream.Length - 6) { throw "Invalid PE offset: $Path" }
        $stream.Position = $peOffset
        if ($reader.ReadUInt32() -ne 0x4550) { throw "Invalid PE signature: $Path" }
        return $reader.ReadUInt16()
    } finally { $reader.Dispose() }
}

function Assert-PeMachine([string] $Path, [int] $Machine) {
    if ((Get-PeMachine $Path) -ne $Machine) { throw "Wrong architecture: $Path" }
}

function Get-PackageFileIdentity([string] $Path) {
    $file = Get-Item -LiteralPath $Path
    return [ordered]@{ sha256 = (Get-FileHash -LiteralPath $Path -Algorithm SHA256).Hash; byteLength = $file.Length }
}

function Assert-PackageFileIdentity([string] $Path, $Identity) {
    $actual = Get-PackageFileIdentity $Path
    if ($actual.sha256 -ne $Identity.sha256 -or $actual.byteLength -ne $Identity.byteLength) {
        throw "Package evidence hash/length mismatch: $Path. Run a fresh Windows package build."
    }
}

function Get-PackageSigningBinding {
    if ([bool]$env:CODE_SIGN_CERT -ne [bool]$env:CODE_SIGN_PASSWORD) { throw 'Both signing credentials are required. Configure both or remove both for an unsigned build.' }
    if (!$env:CODE_SIGN_CERT) { return 'unsigned' }
    $sha = [Security.Cryptography.SHA256]::Create()
    try { return 'signed:' + [Convert]::ToHexString($sha.ComputeHash([Convert]::FromBase64String($env:CODE_SIGN_CERT))) }
    finally { $sha.Dispose() }
}

function Get-PackageInputBinding([string] $Root) {
    # Include application, native and packaging inputs, excluding generated trees.
    $files = [Collections.Generic.List[string]]::new()
    foreach ($folder in @('src', 'packaging', 'packages/purgeon-core/src', 'src-tauri/src', 'src-tauri/capabilities', 'src-tauri/icons', 'src-tauri/windows', '.cargo', 'src-tauri/.cargo', 'scripts', 'public')) {
        $path = Join-Path $Root $folder
        if (Test-Path -LiteralPath $path) {
            foreach ($file in Get-ChildItem -LiteralPath $path -File -Recurse) { $files.Add($file.FullName) }
        }
    }
    foreach ($name in @('package.json','package-lock.json','packages/purgeon-core/package.json','src-tauri/Cargo.toml','src-tauri/Cargo.lock','src-tauri/build.rs','src-tauri/build_support.rs','src-tauri/app.manifest','src-tauri/tauri.conf.json','vite.config.js','tsconfig.json','index.html','LICENSE','PORTABLE.txt')) {
        $path = Join-Path $Root $name
        if (Test-Path -LiteralPath $path -PathType Leaf) { $files.Add($path) }
    }
    $binding = [ordered]@{}
    foreach ($file in $files | Sort-Object -Unique) {
        $binding[[IO.Path]::GetRelativePath($Root, $file).Replace('\','/')] = (Get-FileHash -LiteralPath $file -Algorithm SHA256).Hash
    }
    return ($binding | ConvertTo-Json -Compress)
}

function Save-InstallerPayload([string] $Binary, [string] $CaptureContext) {
    if (!$CaptureContext) { return }
    $context = Get-Content -LiteralPath $CaptureContext -Raw | ConvertFrom-Json
    $source = (Resolve-Path -LiteralPath $Binary).Path
    if ($source -ine $context.mainBinary) { return } # Plugins/installers/uninstallers are ordinary signing callbacks.
    if ($context.buildId -cnotmatch '^[a-f0-9]{32}$' -or $context.signing -ne (Get-PackageSigningBinding)) { throw 'Invalid capture context. Run a fresh Windows package build.' }
    $directory = Split-Path $CaptureContext -Parent
    $destination = Join-Path $directory 'purgeon.exe'
    $receipt = Join-Path $directory 'capture.json'
    if ((Test-Path -LiteralPath $destination) -or (Test-Path -LiteralPath $receipt)) { throw 'Duplicate installer payload capture. Run a fresh Windows package build.' }
    # Deny writes while hashing/copying; create-new also rejects competing callbacks.
    $input = [IO.File]::Open($source, [IO.FileMode]::Open, [IO.FileAccess]::Read, [IO.FileShare]::Read)
    try {
        $before = Get-PackageFileIdentity $source
        $output = [IO.File]::Open($destination, [IO.FileMode]::CreateNew, [IO.FileAccess]::Write, [IO.FileShare]::None)
        try { $input.CopyTo($output) } finally { $output.Dispose() }
        Assert-PackageFileIdentity $source $before
        Assert-PackageFileIdentity $destination $before
        Assert-PeMachine $destination 0x8664
        $record = @{ buildId = $context.buildId; source = $source; payload = $before; signing = $context.signing }
        $writer = [IO.StreamWriter]::new([IO.File]::Open($receipt, [IO.FileMode]::CreateNew))
        try { $writer.Write(($record | ConvertTo-Json -Depth 5)) } finally { $writer.Dispose() }
    } finally { $input.Dispose() }
}

function Assert-InstalledPackageEvidence($Manifest, [string] $EvidenceDirectory) {
    if ($Manifest.schemaVersion -ne 2) { throw 'Package manifest schema 2 is required. Rebuild the package.' }
    $pafName = "PurgeonPortable_$($Manifest.version).paf.exe"
    $installed = $Manifest.installed.'purgeon.exe'
    if ($installed.machine -ne 0x8664 -or $installed.bundleType -cne 'nsis' -or $installed.installerSha256 -ne $Manifest.assets.'Purgeon-Setup-x64.exe') { throw 'Installed payload installer binding is invalid. Rebuild the package.' }
    $payload = Join-Path $EvidenceDirectory 'purgeon.exe'
    Assert-PackageFileIdentity $payload $installed
    Assert-PeMachine $payload 0x8664
    $receipt = Get-Content -LiteralPath (Join-Path $EvidenceDirectory 'receipt.json') -Raw | ConvertFrom-Json
    if ($receipt.signing -cnotmatch '^(unsigned|signed:[A-F0-9]{64})$' -or !$receipt.inputs -or !$receipt.mainBinary -or !$receipt.setupBinary) { throw 'Incomplete package receipt. Run a fresh Windows package build.' }
    foreach ($identity in @($receipt.payload, $receipt.portable, $receipt.installer, $receipt.paf)) {
        if ($identity.sha256 -notmatch '^[A-Fa-f0-9]{64}$' -or $identity.byteLength -lt 64) { throw 'Invalid package receipt file identity. Run a fresh Windows package build.' }
    }
    foreach ($name in @('Purgeon-Setup-x64.exe', $pafName)) {
        if ($receipt.assets.$name -notmatch '^[A-Fa-f0-9]{64}$') { throw 'Incomplete receipt artifact hashes. Run a fresh Windows package build.' }
    }
    if ($receipt.schemaVersion -ne 2 -or $receipt.buildId -cnotmatch '^[a-f0-9]{32}$' -or $receipt.version -cne $Manifest.version -or $receipt.target -cne 'x86_64-pc-windows-msvc' -or
        $receipt.payload.sha256 -ne $installed.sha256 -or $receipt.payload.byteLength -ne $installed.byteLength -or
        $receipt.installer.sha256 -ne $installed.installerSha256 -or $receipt.portable.sha256 -ne $Manifest.portable.'purgeon.exe' -or
        $receipt.assets.'Purgeon-Setup-x64.exe' -ne $Manifest.assets.'Purgeon-Setup-x64.exe' -or $receipt.assets.$pafName -ne $Manifest.assets.$pafName) {
        throw 'Package receipt artifact binding mismatch. Rebuild or download matching evidence.'
    }
    if ($receipt.paf.sha256 -ne $Manifest.assets.$pafName) {
        throw 'Package receipt artifact binding mismatch. Rebuild or download matching evidence.'
    }
    # Download validation intentionally never resolves the build machine's source paths.
    return $receipt
}

function Get-NsisCompiler {
    $command = Get-Command makensis.exe -ErrorAction SilentlyContinue
    if ($command) { return $command.Source }
    $candidates = @(
        "$env:LOCALAPPDATA/tauri/NSIS/makensis.exe",
        "$env:LOCALAPPDATA/tauri/NSIS/Bin/makensis.exe",
        "${env:ProgramFiles(x86)}/NSIS/makensis.exe"
    )
    foreach ($path in $candidates) { if (Test-Path -LiteralPath $path) { return $path } }
    throw 'NSIS compiler not found. Build a Tauri NSIS bundle first or put makensis.exe on PATH.'
}

function Get-SevenZipPath {
    foreach ($candidate in @('C:\Program Files\7-Zip\7z.exe', 'C:\Program Files (x86)\7-Zip\7z.exe')) {
        if (Test-Path -LiteralPath $candidate) { return $candidate }
    }
    $found = Get-Command '7z.exe' -ErrorAction SilentlyContinue
    if ($found) { return $found.Source }
    throw '7-Zip (7z.exe) was not found; it is required to take the portable package apart without running it.'
}

# Obtains the payload layout of a built PortableApps.com package (.paf.exe)
# in $Destination (which must not exist yet) and returns how the payload was
# obtained: 'inert-extraction'.
#
# The package is not run. That is not a shortcut: a PortableApps.com
# installer cannot be run unattended outside the PortableApps.com
# Platform. Its generated script (PortableApps.comInstaller.nsi, shipped
# inside the pinned PortableApps.com Installer 3.9.26 package) executes
# `SetSilent normal` in .onInit, discarding the NSIS /S switch, and only
# returns to silent mode on the platform's automated-install path: a
# /DESTINATION= argument, a PortableApps.com Platform verified by
# product name and company in the destination's parent folder AND
# running, and /SILENT=true in the platform's own key=value dialect.
# Launched directly with /S /D=<dir> it opens its wizard and waits —
# during the v1.6.4 release checks it sat past a 45-minute job timeout
# that way, and with the wait bounded to 120 seconds it still never
# exited. The /D= argument itself was passed correctly (a single
# argument string, /D= last, so the spaced destination reached NSIS
# intact); the installer does not take unattended orders in NSIS
# dialect at all. An earlier version of this helper tried the install
# first and fell back on a timeout; that attempt could never succeed,
# so it is gone rather than left to burn two minutes per step and
# imply otherwise.
#
# The payload is therefore taken out of the package inertly with
# 7-Zip. That preserves what the callers verify: the archive's payload
# tree is the layout the installer itself would write, and every
# caller hash-checks the obtained executable against the release
# manifest, so the probed bytes are the shipped bytes. What this does
# NOT prove is that the package installs interactively or from the
# platform; that remains unverified, as the callers' evidence states.
#
# One layout note: the archive carries no Data entries. The tree's
# Data folder is empty, an NSIS archive holds no trace of an empty
# folder, and the installer creates Data on install (verified against
# the archive listing of a shipped sibling package built the same
# way). Extraction creates the empty Data folder afterwards, so what
# callers see is the installed layout. App, which carries the
# payload, must be in the archive; its absence is a failure.
function Expand-PortablePackage([string] $PackagePath, [string] $Destination) {
    if (Test-Path -LiteralPath $Destination) { throw "Portable package destination already exists: $Destination" }
    $package = (Resolve-Path -LiteralPath $PackagePath).Path
    $sevenZip = Get-SevenZipPath
    Write-Host "Portable package: taking the payload inertly with $sevenZip into $Destination (the package is not run: a PortableApps.com installer only runs unattended from the PortableApps.com Platform — see the comment above Expand-PortablePackage in windows-package-tools.ps1)"
    $extract = [Diagnostics.Process]::new()
    $extract.StartInfo = [Diagnostics.ProcessStartInfo]::new($sevenZip)
    $extract.StartInfo.UseShellExecute = $false
    $extract.StartInfo.CreateNoWindow = $true
    [void] $extract.StartInfo.ArgumentList.Add('x')
    [void] $extract.StartInfo.ArgumentList.Add('-y')
    [void] $extract.StartInfo.ArgumentList.Add("-o$Destination")
    [void] $extract.StartInfo.ArgumentList.Add($package)
    try {
        if (!$extract.Start()) { throw 'Portable package extraction could not start.' }
        if (!$extract.WaitForExit(120000)) {
            try { $extract.Kill($true) } catch [InvalidOperationException] { }
            throw 'Portable package extraction timed out.'
        }
        if ($extract.ExitCode -ne 0) { throw "Portable package extraction failed with exit code $($extract.ExitCode)." }
    } finally { $extract.Dispose() }
    # $PLUGINSDIR is the installer's own runtime folder inside the archive;
    # it is not part of the installed layout, so it does not stay.
    $runtimeDir = Join-Path $Destination '$PLUGINSDIR'
    if (Test-Path -LiteralPath $runtimeDir) { Remove-Item -LiteralPath $runtimeDir -Recurse -Force }
    if (!(Test-Path -LiteralPath (Join-Path $Destination 'App'))) {
        throw 'Portable package payload does not have the package layout (no App folder).'
    }
    # The archive holds no Data folder (see the layout note above): the
    # installer creates it on install, so extraction creates it here to
    # complete the installed layout.
    $dataDir = Join-Path $Destination 'Data'
    if (!(Test-Path -LiteralPath $dataDir)) {
        New-Item -ItemType Directory -Path $dataDir | Out-Null
        Write-Host 'Portable package: the archive carries no Data folder (it is empty in the package and the installer creates it on install); an empty Data folder was created to complete the installed layout.'
    }
    return 'inert-extraction'
}

function Get-MsiProperty($Database, [string] $Name) {
    $view = $Database.OpenView("SELECT ``Value`` FROM ``Property`` WHERE ``Property`` = '$Name'")
    try {
        [void] $view.Execute()
        $record = $view.Fetch()
        if (-not $record) { throw "Missing MSI property: $Name" }
        return $record.StringData(1)
    } finally { [void] $view.Close() }
}
