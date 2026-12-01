param([ValidateSet('Probe','Start','Validate')][string]$Mode='Probe')
$ErrorActionPreference='Stop'
$ProgressPreference='SilentlyContinue'
$publisher=$null
$listener=$null
$devices=New-Object System.Collections.ArrayList
$stage='api'
function Build-NativeBridge {
    $runtime=Join-Path $env:SystemRoot 'Microsoft.NET/Framework64/v4.0.30319'
    $references=@('System.dll','System.Core.dll',(Join-Path $runtime 'System.Runtime.WindowsRuntime.dll'),([Reflection.Assembly]::Load('System.Runtime, Version=4.0.0.0, Culture=neutral, PublicKeyToken=b03f5f7f11d50a3a').Location),(Join-Path $runtime 'System.Runtime.InteropServices.WindowsRuntime.dll'))
    $references+=@(Get-ChildItem (Join-Path $env:SystemRoot 'System32/WinMetadata') -Filter '*.winmd' | ForEach-Object FullName)
    $compiler=New-Object Microsoft.CSharp.CSharpCodeProvider
    $parameters=New-Object System.CodeDom.Compiler.CompilerParameters
    $parameters.GenerateInMemory=$true
    $parameters.GenerateExecutable=$false
    $parameters.ReferencedAssemblies.AddRange([string[]]$references)
    $compiled=$compiler.CompileAssemblyFromFile($parameters,(Join-Path $PSScriptRoot 'nearby-wifi-bridge.cs'))
    $compiler.Dispose()
    if($compiled.Errors.HasErrors) { throw (($compiled.Errors | Where-Object { -not $_.IsWarning } | ForEach-Object { $_.ErrorNumber+': '+$_.ErrorText }) -join '; ') }
    [void]$compiled.CompiledAssembly
}
try {
    Add-Type -AssemblyName System.Runtime.WindowsRuntime
    if($Mode -eq 'Validate') { $stage='native-bridge'; Build-NativeBridge; [Console]::WriteLine('{"compiled":true}'); exit 0 }
    $publisherType=[Windows.Devices.WiFiDirect.WiFiDirectAdvertisementPublisher,Windows.Devices.WiFiDirect,ContentType=WindowsRuntime]
    $listenerType=[Windows.Devices.WiFiDirect.WiFiDirectConnectionListener,Windows.Devices.WiFiDirect,ContentType=WindowsRuntime]
    $deviceType=[Windows.Devices.WiFiDirect.WiFiDirectDevice,Windows.Devices.WiFiDirect,ContentType=WindowsRuntime]
    $passwordType=[Windows.Security.Credentials.PasswordCredential,Windows.Security.Credentials,ContentType=WindowsRuntime]
    $publisher=New-Object $publisherType
    if($Mode -eq 'Probe') { [Console]::WriteLine('{"available":true,"started":false}'); exit 0 }
    $stage='existing-network-check'
    $occupied=@(Get-NetAdapter -IncludeHidden | Where-Object { $_.InterfaceDescription -like '*Wi-Fi Direct*' -and $_.Status -eq 'Up' })
    if($occupied.Count) { throw 'An existing Wi-Fi Direct or Mobile Hotspot interface is active.' }
    # Secrets arrive over the inherited pipe, never argv, disk or stdout.
    $stage='configuration'
    $inputLine=[Console]::ReadLine()
    if(-not $inputLine -or $inputLine.Length -gt 1024) { throw 'Invalid Wi-Fi configuration.' }
    $settings=$inputLine | ConvertFrom-Json
    if($settings.ssid -notmatch '^EchoDrop-[a-f0-9]{8}$' -or $settings.passphrase -notmatch '^[A-Za-z0-9_-]{24}$') { throw 'Invalid Wi-Fi configuration.' }
    $stage='native-bridge'
    Build-NativeBridge
    $publisher=New-Object EchoDropNearbyWifi($settings.ssid,$settings.passphrase)
    $stage='publisher-start'
    $publisher.Start()
    $deadline=[DateTime]::UtcNow.AddSeconds(15)
    while($publisher.Status.ToString() -eq 'Created' -and [DateTime]::UtcNow -lt $deadline) { Start-Sleep -Milliseconds 100 }
    if($publisher.Status.ToString() -ne 'Started') { throw 'Wi-Fi Direct could not start. The radio may be busy, disabled or restricted.' }
    $stage='stop-pipe'
    $stopRead=[EchoDropStopPipe]::Read()
    [Console]::WriteLine('{"started":true}')
    $stage='connections'
    while(-not $stopRead.IsCompleted -and $publisher.Status.ToString() -eq 'Started') {
        $publisher.Tick()
        Start-Sleep -Milliseconds 100
    }
} catch {
    [Console]::WriteLine((@{error='Wi-Fi Direct unavailable. Check Windows radio, hotspot conflicts and application permissions.';stage=$stage;code=$_.Exception.HResult;detail=$(if($stage -eq 'native-bridge'){$_.Exception.Message}else{''})}|ConvertTo-Json -Compress))
    exit 1
} finally {
    if($publisher -and $Mode -eq 'Start' -and $publisher -is [IDisposable]) { $publisher.Dispose() }
    Unregister-Event -SourceIdentifier 'EchoDrop.WiFi.Request' -ErrorAction SilentlyContinue
    foreach($device in $devices) { $device.Dispose() }
}
