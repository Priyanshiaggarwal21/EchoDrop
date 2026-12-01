param(
    [string]$Destination,
    [switch]$NoShortcut
)
$ErrorActionPreference = 'Stop'
function Get-ReleaseHash([string]$File) {
    $stream = [IO.File]::OpenRead($File)
    $algorithm = [Security.Cryptography.SHA256]::Create()
    try { return [BitConverter]::ToString($algorithm.ComputeHash($stream)).Replace('-', '').ToLowerInvariant() }
    finally { $algorithm.Dispose(); $stream.Dispose() }
}
function Resolve-ReleasePath([string]$Root, [string]$Relative) {
    if ([string]::IsNullOrWhiteSpace($Relative) -or
        $Relative -match '(^[\\/])|:|(^|[\\/])\.\.?($|[\\/])|[. ]($|[\\/])|(^|[\\/])(CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])(\.|$)|[\x00-\x1f<>:"|?*]' -or
        [IO.Path]::IsPathRooted($Relative)) {
        throw 'Invalid release path.'
    }
    $resolved = [IO.Path]::GetFullPath((Join-Path $Root ($Relative.Replace('/', '\'))))
    $prefix = $Root.TrimEnd([char[]]@([IO.Path]::DirectorySeparatorChar, [IO.Path]::AltDirectorySeparatorChar)) + [IO.Path]::DirectorySeparatorChar
    if (-not $resolved.StartsWith($prefix, [StringComparison]::OrdinalIgnoreCase)) {
        throw 'Release path escapes its folder.'
    }
    return $resolved
}
if (-not [Environment]::Is64BitOperatingSystem -or $env:PROCESSOR_ARCHITECTURE -eq 'ARM64') {
    throw 'This release requires Windows x64.'
}
$source = [IO.Path]::GetFullPath($PSScriptRoot)
$sourceInfo = Get-Item -LiteralPath $source -Force
if (-not $sourceInfo.PSIsContainer -or $sourceInfo.Attributes -band [IO.FileAttributes]::ReparsePoint) {
    throw 'Release folder is missing or redirected.'
}
$manifestFile = Join-Path $source 'release-files.json'
$manifestText = Get-Content -LiteralPath $manifestFile -Raw
if (-not $manifestText.TrimStart().StartsWith('[', [StringComparison]::Ordinal)) { throw 'Release manifest must be a JSON array.' }
$parsedManifest = $manifestText | ConvertFrom-Json
if ($null -eq $parsedManifest) { throw 'Release manifest is empty.' }
$manifest = if ($parsedManifest -is [array]) { $parsedManifest } else { @($parsedManifest) }
if ($manifest.Count -eq 0) { throw 'Release manifest is empty.' }
$manifestHash = Get-ReleaseHash $manifestFile
$release = $manifestHash.Substring(0, 16)
if (-not $Destination) {
    $Destination = Join-Path $env:LOCALAPPDATA ('Programs\EchoDrop\' + $release)
}
$target = [IO.Path]::GetFullPath($Destination)
if (Test-Path -LiteralPath $target) { throw 'Destination already exists. Choose a new installation folder.' }
$validated = New-Object 'System.Collections.Generic.List[object]'
$seen = @{}
foreach ($entry in $manifest) {
    $file = Resolve-ReleasePath $source $entry.path
    $key = $entry.path.Replace('/', '\')
    if ($seen.ContainsKey($key)) { throw 'Duplicate release path.' }
    $seen[$key] = $true
    $size = 0L
    if ($null -eq $entry.sha256 -or ([string]$entry.sha256) -notmatch '^[a-f0-9]{64}$') {
        throw 'Invalid release manifest entry.'
    }
    if (-not [long]::TryParse([string]$entry.size, [ref]$size) -or $size -lt 0) { throw 'Invalid release file size.' }
    $current = $source
    $segments = $entry.path -split '[\\/]'
    for ($index = 0; $index -lt $segments.Count; $index++) {
        $current = Join-Path $current $segments[$index]
        $info = Get-Item -LiteralPath $current -Force
        if ($info.Attributes -band [IO.FileAttributes]::ReparsePoint -or
            ($index -lt $segments.Count - 1 -and -not $info.PSIsContainer) -or
            ($index -eq $segments.Count - 1 -and $info.PSIsContainer)) {
            throw 'Release file is missing or replaced.'
        }
    }
    if ($info.Length -ne $size) {
        throw 'Release file is missing or replaced.'
    }
    if ((Get-ReleaseHash $file) -ne $entry.sha256) {
        throw 'Release integrity verification failed.'
    }
    $validated.Add([pscustomobject]@{ path = $entry.path; source = $file; sha256 = $entry.sha256 }) | Out-Null
}
$shortcutPath = $null
$uninstallShortcutPath = $null
$uninstallKeyPath = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\EchoDrop-' + $release
if (-not $NoShortcut) {
    $shortcutDirectory = [Environment]::GetFolderPath('Programs')
    $shortcutPath = Join-Path $shortcutDirectory 'EchoDrop.lnk'
    if (Test-Path -LiteralPath $shortcutPath) {
        $shortcutPath = Join-Path $shortcutDirectory ('EchoDrop-' + $release + '.lnk')
    }
    $uninstallShortcutPath = Join-Path $shortcutDirectory ('Uninstall EchoDrop-' + $release + '.lnk')
    if ((Test-Path -LiteralPath $shortcutPath) -or (Test-Path -LiteralPath $uninstallShortcutPath) -or
        (Test-Path -LiteralPath $uninstallKeyPath)) {
        throw 'An EchoDrop shortcut or uninstall entry already exists.'
    }
}
$parent = Split-Path -Parent $target
[IO.Directory]::CreateDirectory($parent) | Out-Null
$staging = Join-Path $parent ('.EchoDrop-install-' + [Guid]::NewGuid().ToString())
[IO.Directory]::CreateDirectory($staging) | Out-Null
try {
    foreach ($entry in $validated) {
        $file = Resolve-ReleasePath $staging $entry.path
        [IO.Directory]::CreateDirectory((Split-Path -Parent $file)) | Out-Null
        [IO.File]::Copy($entry.source, $file, $false)
        if ((Get-ReleaseHash $file) -ne $entry.sha256) {
            throw 'Installation copy failed verification.'
        }
    }
    [IO.File]::Copy($manifestFile, (Join-Path $staging 'release-files.json'), $false)
    if ((Get-ReleaseHash (Join-Path $staging 'release-files.json')) -ne (Get-ReleaseHash $manifestFile)) {
        throw 'Installation manifest copy failed verification.'
    }
    Set-Content -LiteralPath (Join-Path $staging 'install-receipt.json') -Value ('{"manifestSha256":"' + $manifestHash + '"}') -Encoding UTF8
    [IO.Directory]::Move($staging, $target)
} finally {
    if (Test-Path -LiteralPath $staging) {
        Remove-Item -LiteralPath $staging -Recurse -Force
    }
}
if (-not $NoShortcut) {
    $shell = New-Object -ComObject WScript.Shell
    $shortcut = $shell.CreateShortcut($shortcutPath)
    $shortcut.TargetPath = Join-Path $target 'EchoDrop.exe'
    $shortcut.WorkingDirectory = $target
    $shortcut.Save()
    $uninstaller = Join-Path $target 'Uninstall-EchoDrop.ps1'
    $powershell = (Get-Command powershell.exe -ErrorAction Stop).Source
    $shortcut = $shell.CreateShortcut($uninstallShortcutPath)
    $shortcut.TargetPath = $powershell
    $shortcut.Arguments = '-NoProfile -ExecutionPolicy Bypass -File "' + $uninstaller + '"'
    $shortcut.WorkingDirectory = $target
    $shortcut.Save()
    New-Item -Path $uninstallKeyPath -Force | Out-Null
    Set-ItemProperty -LiteralPath $uninstallKeyPath -Name DisplayName -Value 'EchoDrop'
    Set-ItemProperty -LiteralPath $uninstallKeyPath -Name DisplayVersion -Value '0.0.0'
    Set-ItemProperty -LiteralPath $uninstallKeyPath -Name Publisher -Value 'EchoDrop'
    Set-ItemProperty -LiteralPath $uninstallKeyPath -Name InstallLocation -Value $target
    Set-ItemProperty -LiteralPath $uninstallKeyPath -Name DisplayIcon -Value (Join-Path $target 'EchoDrop.exe')
    Set-ItemProperty -LiteralPath $uninstallKeyPath -Name UninstallString -Value ('"' + $powershell + '" -NoProfile -ExecutionPolicy Bypass -File "' + $uninstaller + '"')
    New-ItemProperty -LiteralPath $uninstallKeyPath -Name NoModify -PropertyType DWord -Value 1 -Force | Out-Null
    New-ItemProperty -LiteralPath $uninstallKeyPath -Name NoRepair -PropertyType DWord -Value 1 -Force | Out-Null
}
Write-Output ('Installed EchoDrop in ' + $target)
