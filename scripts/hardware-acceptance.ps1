param(
    [Parameter(Mandatory=$true)][uri]$Enrollment,
    [Parameter(Mandatory=$true)][uri]$Preview
)
$ErrorActionPreference = 'Stop'
foreach ($url in @($Enrollment, $Preview)) {
    if ($url.Scheme -ne 'https' -or $url.UserInfo -or $url.Query -or $url.Fragment -or $url.AbsolutePath -ne '/') {
        throw 'Pass two HTTPS origins without paths, credentials, queries or fragments.'
    }
}
$join = Invoke-WebRequest -UseBasicParsing -Uri ([uri]::new($Enrollment, '/join')) -MaximumRedirection 0
if ($join.StatusCode -ne 200) { throw 'Enrollment page unavailable.' }
try {
    $response = Invoke-WebRequest -UseBasicParsing -Uri $Preview -MaximumRedirection 0
    throw ('Anonymous preview unexpectedly returned HTTP ' + $response.StatusCode)
} catch {
    if (-not $_.Exception.Response -or [int]$_.Exception.Response.StatusCode -ne 403) { throw }
}
Write-Output 'Verified from this computer: trusted enrollment HTTPS and anonymous preview refusal.'
Write-Output 'Physical acceptance remains pending until every step below is performed on the actual devices:'
Write-Output '1. On Android Chrome, open the enrollment /join URL. Reject any certificate warning.'
Write-Output '2. Enroll and compare the full identity fingerprint on both devices. Open Live App.'
Write-Output '3. Use the API/login flow, reload, leave idle for 30 seconds, then edit the app and verify HMR.'
Write-Output '4. Disconnect Wi-Fi, reconnect and reauthenticate. Confirm project and viewer isolation.'
Write-Output '5. Revoke this viewer on Windows. Confirm both API calls and live sockets stop working.'
Write-Output '6. Stop Sharing and restart Desktop. Confirm the old preview URL/session cannot regain access.'
Write-Output '7. Same LAN, internet disconnected: verify enrollment DNS/TLS still work, then Share once and open on both devices.'
Write-Output '8. Nearby devices on different Wi-Fi: verify direct failure falls back to the configured relay, or clearly reports no route.'
Write-Output '9. Initially offline device: join a common Wi-Fi or manually approved Mobile hotspot, reconnect the saved identity, then Open Live App. Do not enable hotspot silently.'
Write-Output '10. Remote device on a separate internet connection: verify the deployed authenticated relay. No certificate bypass or direct localhost exposure.'
Write-Output '11. Four simultaneous enrolled viewers: two LAN, two separate remote networks. Exercise React rendering, API/cookies and HMR independently; record chosen route, disconnect and reopen.'
Write-Output '12. Expire/revoke one viewer while others remain active. Verify its HTTP and WebSocket access ends; Stop Sharing must end all four. Stop the original dev server and verify no content is served.'
Write-Output '13. Restart Desktop: old sessions must fail. Share again with saved deployment; retained valid members reconnect without new approval.'
Write-Output 'Remote acceptance requires actual configured infrastructure. Use only free options/existing resources: no purchases, billing details or paid activation. Quick Tunnels are not production acceptance evidence.'
