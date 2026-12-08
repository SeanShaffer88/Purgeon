param(
    [Parameter(Mandatory)][string] $Directory,
    [Parameter(Mandatory)][string] $Manifest,
    [string] $EvidenceDirectory
)
. "$PSScriptRoot/windows-package-tools.ps1"
$directoryPath = (Resolve-Path -LiteralPath $Directory).Path
$evidence = Get-Content -LiteralPath $Manifest -Raw | ConvertFrom-Json
if (!$EvidenceDirectory) { $EvidenceDirectory = "$directoryPath-evidence" }
$receipt = Assert-InstalledPackageEvidence $evidence $EvidenceDirectory
$pafName = "PurgeonPortable_$($evidence.version).paf.exe"
$expected = @($pafName, 'Purgeon-Setup-x64.exe')
$actual = @(Get-ChildItem -LiteralPath $directoryPath -Force | Select-Object -ExpandProperty Name)
if (Compare-Object $expected $actual) { throw 'Release must contain exactly the two specified assets.' }
foreach ($name in $expected) {
    if ((Get-FileHash -LiteralPath "$directoryPath/$name" -Algorithm SHA256).Hash -ne $evidence.assets.$name) {
        throw "Asset hash mismatch: $name"
    }
}
Assert-PackageFileIdentity "$directoryPath/Purgeon-Setup-x64.exe" $receipt.installer
# The setup program is an NSIS installer: its own stub is a 32-bit PE (0x14C) even
# though the application it installs is native x64. The x64 guarantee is enforced on
# the application binary itself: package-windows.ps1 asserts it before copying, and
# the installer smoke tests assert the installed purgeon.exe is 0x8664.
Assert-PeMachine "$directoryPath/Purgeon-Setup-x64.exe" 0x14C

# The portable package is a PortableApps.com installer, also an NSIS stub
# (0x14C). What binds it to this build is evidence, not its shape: the
# manifest's portable map must name the package's own hash (so a recomputed
# outer hash alone cannot substitute another package), the payload hash the
# package was built from, and the retained evidence copy of the package
# itself, held to the receipt.
Assert-PeMachine "$directoryPath/$pafName" 0x14C
if ($evidence.portable.$pafName -ne $evidence.assets.$pafName) { throw "Portable hash mismatch: $pafName" }
if ($evidence.portable.'purgeon.exe' -ne $receipt.portable.sha256) { throw 'Portable hash mismatch: purgeon.exe' }
Assert-PackageFileIdentity (Join-Path $EvidenceDirectory 'PurgeonPortable.paf.exe') $receipt.paf
Write-Output "Verified two release assets and the portable package binding ($($evidence.version))."
