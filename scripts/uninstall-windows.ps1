param([switch]$Force)
$ErrorActionPreference = 'Stop'
function Resolve-ReleasePath([string]$Root, [string]$Relative) {
    if ([string]::IsNullOrWhiteSpace($Relative) -or
        $Relative -match '(^[\\/])|:|(^|[\\/])\.\.?($|[\\/])|[. ]($|[\\/])|(^|[\\/])(CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])(\.|$)|[\x00-\x1f<>:"|?*]' -or
        [IO.Path]::IsPathRooted($Relative)) {
        throw 'Invalid release path; no files were removed.'
    }
    $resolved = [IO.Path]::GetFullPath((Join-Path $Root ($Relative.Replace('/', '\'))))
    $prefix = $Root.TrimEnd([char[]]@([IO.Path]::DirectorySeparatorChar, [IO.Path]::AltDirectorySeparatorChar)) + [IO.Path]::DirectorySeparatorChar
    if (-not $resolved.StartsWith($prefix, [StringComparison]::OrdinalIgnoreCase)) {
        throw 'Release path escapes its folder; no files were removed.'
    }
    return $resolved
}
function Get-ExistingReleaseFile([string]$Root, [string]$Relative) {
    $file = Resolve-ReleasePath $Root $Relative
    $current = $Root
    $segments = $Relative -split '[\\/]'
    for ($index = 0; $index -lt $segments.Count; $index++) {
        $current = Join-Path $current $segments[$index]
        if (-not (Test-Path -LiteralPath $current)) { return $null }
        $info = Get-Item -LiteralPath $current -Force
        if ($info.Attributes -band [IO.FileAttributes]::ReparsePoint -or
            ($index -lt $segments.Count - 1 -and -not $info.PSIsContainer) -or
            ($index -eq $segments.Count - 1 -and $info.PSIsContainer)) {
            throw 'Installation path contains a replaced or redirected file; no files were removed.'
        }
    }
    return $file
}
$root = [IO.Path]::GetFullPath($PSScriptRoot)
$rootInfo = Get-Item -LiteralPath $root -Force
if (-not $rootInfo.PSIsContainer -or $rootInfo.Attributes -band [IO.FileAttributes]::ReparsePoint) {
    throw 'Installation folder is missing or redirected; no files were removed.'
}
$manifestFile = Join-Path $root 'release-files.json'
if (-not (Test-Path -LiteralPath $manifestFile -PathType Leaf)) {
    throw 'Release manifest is missing; no files were removed.'
}
$receiptFile = Join-Path $root 'install-receipt.json'
if (-not (Test-Path -LiteralPath $receiptFile -PathType Leaf)) {
    throw 'Install receipt is missing; no files were removed.'
}
$receipt = Get-Content -LiteralPath $receiptFile -Raw | ConvertFrom-Json
$manifestHash = (Get-FileHash -LiteralPath $manifestFile -Algorithm SHA256).Hash.ToLowerInvariant()
if ($receipt.manifestSha256 -notmatch '^[a-f0-9]{64}$' -or $receipt.manifestSha256 -ne $manifestHash) {
    throw 'Release manifest changed after installation; no files were removed.'
}
$manifestText = Get-Content -LiteralPath $manifestFile -Raw
if (-not $manifestText.TrimStart().StartsWith('[', [StringComparison]::Ordinal)) {
    throw 'Release manifest must be a JSON array; no files were removed.'
}
$parsedManifest = $manifestText | ConvertFrom-Json
if ($null -eq $parsedManifest) { throw 'Release manifest is empty; no files were removed.' }
$manifest = if ($parsedManifest -is [array]) { $parsedManifest } else { @($parsedManifest) }
if ($manifest.Count -eq 0) { throw 'Release manifest is empty; no files were removed.' }
$release = (Get-FileHash -LiteralPath $manifestFile -Algorithm SHA256).Hash.Substring(0, 16).ToLowerInvariant()
$executable = Join-Path $root 'EchoDrop.exe'
$running = Get-Process -Name EchoDrop -ErrorAction SilentlyContinue |
    Where-Object { $_.Path -and [string]::Equals($_.Path, $executable, [StringComparison]::OrdinalIgnoreCase) }
if ($running) { throw 'Close EchoDrop before uninstalling.' }
if (-not $Force) {
    $answer = Read-Host 'Type REMOVE to uninstall EchoDrop. User and project data will be preserved'
    if ($answer -cne 'REMOVE') {
        Write-Output 'Uninstall cancelled.'
        exit 0
    }
}
$seen = @{}
$files = New-Object 'System.Collections.Generic.List[string]'
$directories = @{}
foreach ($entry in $manifest) {
    $file = Resolve-ReleasePath $root $entry.path
    $key = $entry.path.Replace('/', '\')
    if ($seen.ContainsKey($key)) { throw 'Duplicate release path; no files were removed.' }
    $seen[$key] = $true
    $existing = Get-ExistingReleaseFile $root $entry.path
    if ($existing) { $files.Add($existing) }
    $parts = $entry.path -split '[\\/]'
    for ($index = 1; $index -lt $parts.Count; $index++) {
        $relativeDirectory = ($parts[0..($index - 1)] -join '\')
        $directory = Resolve-ReleasePath $root $relativeDirectory
        $directories[$directory] = $true
    }
}
foreach ($file in $files) {
    Remove-Item -LiteralPath $file -Force
}
Remove-Item -LiteralPath $manifestFile -Force
Remove-Item -LiteralPath $receiptFile -Force
$programs = [Environment]::GetFolderPath('Programs')
$shell = $null
foreach ($name in @('EchoDrop.lnk', ('EchoDrop-' + $release + '.lnk'))) {
    $link = Join-Path $programs $name
    if (Test-Path -LiteralPath $link) {
        if (-not $shell) { $shell = New-Object -ComObject WScript.Shell }
        $shortcut = $shell.CreateShortcut($link)
        if ([string]::Equals($shortcut.TargetPath, $executable, [StringComparison]::OrdinalIgnoreCase)) {
            Remove-Item -LiteralPath $link -Force
        }
    }
}
$uninstallLink = Join-Path $programs ('Uninstall EchoDrop-' + $release + '.lnk')
if (Test-Path -LiteralPath $uninstallLink) {
    if (-not $shell) { $shell = New-Object -ComObject WScript.Shell }
    $shortcut = $shell.CreateShortcut($uninstallLink)
    $arguments = [string]$shortcut.Arguments
    if ([string]::Equals($shortcut.TargetPath, (Get-Command powershell.exe -ErrorAction Stop).Source, [StringComparison]::OrdinalIgnoreCase) -and
        $arguments.IndexOf((Join-Path $root 'Uninstall-EchoDrop.ps1'), [StringComparison]::OrdinalIgnoreCase) -ge 0) {
        Remove-Item -LiteralPath $uninstallLink -Force
    }
}
$uninstallKey = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\EchoDrop-' + $release
if (Test-Path -LiteralPath $uninstallKey) {
    $registeredPath = (Get-ItemProperty -LiteralPath $uninstallKey -Name InstallLocation -ErrorAction SilentlyContinue).InstallLocation
    if ([string]::Equals($registeredPath, $root, [StringComparison]::OrdinalIgnoreCase)) {
        Remove-Item -LiteralPath $uninstallKey -Recurse -Force
    }
}
foreach ($directory in ($directories.Keys | Sort-Object Length -Descending)) {
    if ((Test-Path -LiteralPath $directory -PathType Container) -and
        ((Get-ChildItem -LiteralPath $directory -Force | Measure-Object).Count -eq 0)) {
        Remove-Item -LiteralPath $directory
    }
}
Set-Location ([IO.Path]::GetTempPath())
if ((Test-Path -LiteralPath $root -PathType Container) -and
    ((Get-ChildItem -LiteralPath $root -Force | Measure-Object).Count -eq 0)) {
    [IO.Directory]::Delete($root)
}
Write-Output 'EchoDrop application files removed. User and project data were not touched.'
