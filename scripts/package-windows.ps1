<#
.SYNOPSIS
Build the two x64 Windows release assets and sibling internal payload evidence.
.PARAMETER SkipBuild
Reuse only inputs and artifacts matching a complete prior receipt. Use a new output.
.PARAMETER EvidenceDirectory
Internal evidence destination (default: OutputDirectory-evidence). Must be outside
public assets; must be new for builds, or contain the prior receipt for SkipBuild.
#>
param(
    [switch] $SkipBuild,
    [string] $OutputDirectory = 'release',
    [string] $EvidenceDirectory
)
$ErrorActionPreference = 'Stop'
. "$PSScriptRoot/windows-package-tools.ps1"
$root = Split-Path $PSScriptRoot -Parent
Push-Location $root
try {
    $output = [IO.Path]::GetFullPath((Join-Path $PWD $OutputDirectory))
    if ([IO.Path]::IsPathRooted($OutputDirectory)) { $output = [IO.Path]::GetFullPath($OutputDirectory) }
    if (!$EvidenceDirectory) { $EvidenceDirectory = "$output-evidence" }
    $evidencePath = [IO.Path]::GetFullPath($EvidenceDirectory)
    if ($evidencePath.StartsWith($output.TrimEnd('\','/') + [IO.Path]::DirectorySeparatorChar, [StringComparison]::OrdinalIgnoreCase) -or $evidencePath -ieq $output) { throw 'Internal evidence must be outside the public output directory.' }
    if ((Test-Path -LiteralPath $output) -and @(Get-ChildItem -LiteralPath $output -Force).Count) { throw "Output directory must be empty: $output" }
    if (Test-Path -LiteralPath "$output-manifest.json") { throw "Output manifest already exists: $output-manifest.json. Select a new OutputDirectory." }
    if (!$SkipBuild -and (Test-Path -LiteralPath $evidencePath)) { throw "Evidence directory must be new: $evidencePath. Select a new EvidenceDirectory." }
    $signing = Get-PackageSigningBinding
    $version = (Get-Content package.json -Raw | ConvertFrom-Json).version
    $setupName = Get-NsisSetupName $version
    $x64 = Join-Path $root 'src-tauri/target/x86_64-pc-windows-msvc/release'
    $mainBinary = [IO.Path]::GetFullPath("$x64/purgeon.exe")
    $setup64 = Join-Path $x64 "bundle/nsis/$setupName"
    $inputs = Get-PackageInputBinding $root
    if (-not $SkipBuild) {
        $cliVersion = (Get-Content -LiteralPath "$root/node_modules/@tauri-apps/cli/package.json" -Raw | ConvertFrom-Json).version
        if ($cliVersion -cne '2.12.4') { throw 'Payload capture requires the verified Tauri CLI 2.12.4. Restore the pinned lockfile with npm ci before building.' }
        $buildId = [guid]::NewGuid().ToString('N')
        $captureDirectory = Join-Path $root "out/package-capture-$buildId"
        New-Item -ItemType Directory -Path $captureDirectory | Out-Null
        $captureContext = Join-Path $captureDirectory 'context.json'
        @{ buildId = $buildId; mainBinary = $mainBinary; signing = $signing } | ConvertTo-Json | Set-Content -LiteralPath $captureContext
        # Generate an absolute signing command; Tauri's working directory is irrelevant.
        $signConfig = Join-Path ([IO.Path]::GetTempPath()) ('purgeon-sign-config-' + [guid]::NewGuid() + '.json')
        try {
            @{ bundle = @{ windows = @{ signCommand = @{ cmd = 'pwsh'; args = @('-NoProfile', '-File', (Join-Path $PSScriptRoot 'sign-windows.ps1'), '-Binary', '%1', '-CaptureContext', $captureContext) } } } } |
                ConvertTo-Json -Depth 6 | Set-Content -LiteralPath $signConfig -Encoding utf8
            & npm.cmd run dist -- --target x86_64-pc-windows-msvc --bundles nsis --ci --config $signConfig
            if ($LASTEXITCODE) { throw 'x64 bundle build failed.' }
        } finally { Remove-Item -LiteralPath $signConfig -Force -ErrorAction SilentlyContinue }
        $capture = Get-Content -LiteralPath "$captureDirectory/capture.json" -Raw | ConvertFrom-Json
        if ($capture.buildId -cne $buildId -or $capture.source -ine $mainBinary -or $capture.signing -cne $signing) { throw 'Installer payload capture does not match this build.' }
        Assert-PackageFileIdentity "$captureDirectory/purgeon.exe" $capture.payload
        # CLI 2.12.4 restores the original executable after the NSIS bundle.
        # Re-sign it separately, without a capture context, for the portable ZIP.
        if ($signing -ne 'unsigned') { & "$PSScriptRoot/sign-windows.ps1" -Binary $mainBinary }
        if ((Get-PackageInputBinding $root) -cne $inputs) { throw 'Packaging inputs changed during the build. Run a fresh build.' }
    } else {
        $receipt = Get-Content -LiteralPath "$evidencePath/receipt.json" -Raw | ConvertFrom-Json
        if ($receipt.schemaVersion -ne 2 -or $receipt.version -cne $version -or $receipt.target -cne 'x86_64-pc-windows-msvc' -or $receipt.signing -cne $signing -or $receipt.inputs -cne $inputs -or $receipt.mainBinary -ine $mainBinary -or $receipt.setupBinary -ine $setup64) { throw 'Stale package receipt. Run dist:windows without SkipBuild using a new output/evidence directory.' }
        Assert-PackageFileIdentity $mainBinary $receipt.portable
        Assert-PackageFileIdentity $setup64 $receipt.installer
        Assert-PackageFileIdentity "$evidencePath/PurgeonPortable.paf.exe" $receipt.paf
        Assert-PackageFileIdentity "$evidencePath/purgeon.exe" $receipt.payload
        $priorManifest = @{ schemaVersion = 2; version = $receipt.version; assets = $receipt.assets;
            portable = @{ 'purgeon.exe' = $receipt.portable.sha256; "PurgeonPortable_$($receipt.version).paf.exe" = $receipt.paf.sha256 };
            installed = @{ 'purgeon.exe' = @{ sha256 = $receipt.payload.sha256; byteLength = $receipt.payload.byteLength; machine = 0x8664; bundleType = 'nsis'; installerSha256 = $receipt.installer.sha256 } } }
        $null = Assert-InstalledPackageEvidence $priorManifest $evidencePath
        $capture = @{ payload = $receipt.payload }
        $buildId = $receipt.buildId
    }
    foreach ($path in @($setup64)) {
        if (-not (Test-Path -LiteralPath $path -PathType Leaf)) { throw "Missing package input: $path" }
    }
    Assert-PeMachine "$x64/purgeon.exe" 0x8664
    if ($env:CODE_SIGN_CERT -or $env:CODE_SIGN_PASSWORD) {
        foreach ($binary in @("$x64/purgeon.exe", $setup64)) {
            if ((Get-AuthenticodeSignature -LiteralPath $binary).Status -ne 'Valid') { throw "Final package input has no valid signature: $binary" }
        }
    }
    $pafName = "PurgeonPortable_$version.paf.exe"
    if ($SkipBuild) {
        $pafPath = Join-Path $evidencePath 'PurgeonPortable.paf.exe'
    } else {
        # Stage the portable payload: the application, the marker file that
        # turns portable storage on, and its instructions. The package is
        # built by scripts/build-paf.ps1 (PortableApps.com Format); the
        # payload folder it packs is exactly these three files.
        $stageDirectory = Join-Path ([IO.Path]::GetTempPath()) ('purgeon-payload-' + [guid]::NewGuid().ToString('N'))
        New-Item -ItemType Directory -Path $stageDirectory | Out-Null
        Copy-Item -LiteralPath $mainBinary -Destination (Join-Path $stageDirectory 'purgeon.exe')
        [IO.File]::WriteAllText((Join-Path $stageDirectory 'portable'), "Purgeon portable package: settings and data live in the package's Data folder.`r`n")
        Copy-Item -LiteralPath "$root/PORTABLE.txt" -Destination (Join-Path $stageDirectory 'PORTABLE.txt')
        $pafOutput = Join-Path ([IO.Path]::GetTempPath()) ('purgeon-paf-out-' + [guid]::NewGuid().ToString('N'))
        try {
            & "$PSScriptRoot/build-paf.ps1" -PayloadDir $stageDirectory -Version $version -OutputDir $pafOutput
        } finally { Remove-Item -LiteralPath $stageDirectory -Recurse -Force -ErrorAction SilentlyContinue }
        $pafPath = Join-Path $pafOutput $pafName
        if (!(Test-Path -LiteralPath $pafPath -PathType Leaf)) { throw "Portable package build did not produce $pafName." }
    }
    $hashes = [ordered]@{
        'Purgeon-Setup-x64.exe' = (Get-FileHash -LiteralPath $setup64 -Algorithm SHA256).Hash
        $pafName = (Get-FileHash -LiteralPath $pafPath -Algorithm SHA256).Hash
    }
    $portableHashes = [ordered]@{
        $pafName = $hashes[$pafName]
        'purgeon.exe' = (Get-FileHash -LiteralPath $mainBinary -Algorithm SHA256).Hash
    }
    # CI evidence only: the two public release assets stay in the output folder.
    $manifest = "$output-manifest.json"
    $installed = @{ 'purgeon.exe' = @{ sha256 = $capture.payload.sha256; byteLength = $capture.payload.byteLength; machine = 0x8664; bundleType = 'nsis'; installerSha256 = $hashes['Purgeon-Setup-x64.exe'] } }
    if ($SkipBuild) {
        foreach ($name in $hashes.Keys) {
            if ($hashes[$name] -ne $receipt.assets.$name) { throw 'Repackaged artifact differs from receipt. Run a fresh build.' }
        }
    }
    if (!(Test-Path -LiteralPath $output)) { New-Item -ItemType Directory -Path $output | Out-Null }
    Copy-Item -LiteralPath $setup64 -Destination "$output/Purgeon-Setup-x64.exe"
    Copy-Item -LiteralPath $pafPath -Destination "$output/$pafName"
    if (!$SkipBuild) {
        New-Item -ItemType Directory -Path $evidencePath | Out-Null
        Copy-Item -LiteralPath "$captureDirectory/purgeon.exe" -Destination "$evidencePath/purgeon.exe"
        Copy-Item -LiteralPath $pafPath -Destination "$evidencePath/PurgeonPortable.paf.exe"
        # Capture only the known generated NSIS directory and installed Tauri cache.
        $nsisEvidence = (New-Item -ItemType Directory -Path (Join-Path $evidencePath 'nsis')).FullName
        $generated = Join-Path $x64 'nsis/x64'
        $nsisInputs = [ordered]@{
            'installer.nsi' = Join-Path $generated 'installer.nsi'
            'utils.nsh' = Join-Path $generated 'utils.nsh'
            'FileAssociation.nsh' = Join-Path $generated 'FileAssociation.nsh'
            'hooks.nsh' = Join-Path $root 'src-tauri/windows/hooks.nsh'
            'template.nsi' = Join-Path $root 'src-tauri/windows/installer.nsi'
            'nsis_tauri_utils.dll' = Join-Path $generated 'Plugins/x86-unicode/nsis_tauri_utils.dll'
            'makensis.exe' = Join-Path $env:LOCALAPPDATA 'tauri/NSIS/makensis.exe'
        }
        $nsisRows = foreach ($name in $nsisInputs.Keys) {
            $path = $nsisInputs[$name]
            if (Test-Path -LiteralPath $path -PathType Leaf) {
                $item = Get-Item -LiteralPath $path
                if ($item.Attributes -band [IO.FileAttributes]::ReparsePoint) { throw "NSIS evidence is a reparse point: $name" }
                if ($name -match '\.(nsi|nsh)$') { Copy-Item -LiteralPath $path -Destination (Join-Path $nsisEvidence $name) }
                @{ name = $name; path = $item.FullName; status = 'captured'; sha256 = (Get-FileHash -LiteralPath $path -Algorithm SHA256).Hash; byteLength = $item.Length }
            } else { @{ name = $name; path = $path; status = 'missing'; sha256 = $null } }
        }
        @{ installerSha256 = $hashes['Purgeon-Setup-x64.exe']; buildId = $buildId; inputs = @($nsisRows); scope = 'Post-build generated files and known Tauri cache; missing inputs remain unknown. Compiler invocation was not intercepted.' } |
            ConvertTo-Json -Depth 6 | Set-Content -LiteralPath (Join-Path $nsisEvidence 'inputs.json')

        @{ schemaVersion = 2; buildId = $buildId; version = $version; target = 'x86_64-pc-windows-msvc'; signing = $signing; inputs = $inputs; mainBinary = $mainBinary; setupBinary = $setup64;
            payload = $capture.payload; portable = (Get-PackageFileIdentity $mainBinary); installer = (Get-PackageFileIdentity $setup64); paf = (Get-PackageFileIdentity $pafPath); assets = $hashes } |
            ConvertTo-Json -Depth 6 | Set-Content -LiteralPath "$evidencePath/receipt.json" -Encoding utf8
    }
    @{ schemaVersion = 2; version = $version; assets = $hashes; portable = $portableHashes; installed = $installed } |
        ConvertTo-Json -Depth 6 | Set-Content -LiteralPath $manifest -Encoding utf8
    & "$PSScriptRoot/verify-windows-package.ps1" -Directory $output -Manifest $manifest -EvidenceDirectory $evidencePath
} finally {
    if (Get-Variable pafOutput -ErrorAction SilentlyContinue) { Remove-Item -LiteralPath $pafOutput -Recurse -Force -ErrorAction SilentlyContinue }
    Pop-Location
}
