# Secure remote Live Dev Preview — 2026-11-29

Implementation and local automated transport verification completed in the canonical C: repository. Public-provider deployment and physical Android/WAN acceptance remain outstanding. D: and Testing Lab were not changed. Existing uncommitted work was preserved.

## Delivered

- Reused signed browser enrollment, project authorization, isolated HTTPS gateways and the existing named Cloudflare tunnel adapter. No anonymous project access or new invitations were published.
- Direct-first selection now also runs during an open viewing session. The enrollment tab obtains fresh signed, one-use grants when the selected route changes. It retries network outages and refuses to reopen a replaced share. Recovery stops after the original 15-minute viewing window; gateway grants retain their existing server-side expiry and revocation checks.
- Chromium disallows direct cross-origin navigation of the disowned preview popup. A small authenticated gateway script now accepts route/end messages only from the enrollment origin for the same session, and restricts destinations to that share's configured HTTPS origins and bootstrap paths. No signing keys enter the preview. Stop Sharing clears the preview through this bridge while server shutdown destroys access and streams.
- Public readiness now requires bounded, non-redirecting HTTPS JSON responses identifying the actual enrollment instance and live session, with public certificate roots. A valid certificate on an unrelated/parked hostname no longer counts as readiness. Unverified relay routes are excluded from discovery and host status; direct sharing can remain available.
- Named tunnel ingress validates separate HTTPS origins, enrollment ports and local connector addresses. Origin TLS verification stays enabled, including when enrollment binds to a specific LAN interface. The development server itself is never an ingress target.

## Verification evidence

Passing final results across focused invocations: **12 tests**, plus TypeScript checking. The initial sandbox attempt denied loopback TCP connections with `EACCES`; network/browser tests were rerun with explicit execution approval outside the sandbox.

| Test file | Passing coverage |
| --- | --- |
| `apps/desktop/live-remote-e2e.test.mjs` | Real Chromium signing/enrollment, initially direct preview, blocked direct route, separate TLS edge proxy and TLS gateway connection, relay HTML/HMR, forced WebSocket disconnection/reconnect, return to direct, Stop Sharing clears preview; identity approved only once |
| `apps/desktop/live-recovery.test.mjs` | 2 tests: outages, fresh grants on route changes, serialized recovery, fixed recovery deadline, session replacement, in-flight cancellation, wrong bootstrap origin |
| `apps/desktop/live-readiness.test.mjs` | Correct instance accepted; wrong instance, redirects, HTML, oversized responses and invalid public origins rejected; strict production TLS options asserted |
| `apps/desktop/live-public-tls.test.mjs` | 3 tests: untrusted, expired and wrong-host certificates rejected |
| `apps/desktop/live-share.test.mjs` | Four signed viewers, both routes, Chromium selection, replay denial, cross-route cookie isolation, revocation, expiry, shutdown/restart and stopped upstream |
| `apps/desktop/live-deployment.test.mjs` | OS-protection boundary/AES persistence, restart, authorization, proof retry, corrupt configuration and unverified remote rejection |
| `apps/desktop/live-tunnel.test.mjs` | HTTPS-only authenticated ingress and fallback 404 |
| `apps/desktop/live-development.test.mjs` | 2 tests, including real Vite gateway API/cookie/HMR/security regression; existing Git fixture also passes |

The new remote E2E passed in 4.6 seconds (6.5 seconds including test startup). Its edge is a **local TLS proxy fixture**, not a live Cloudflare tunnel or cellular network. Existing Electron-to-Chromium LAN acceptance supplied by the prior milestone was not repeated. No physical scans or fingerprint comparisons were requested.

Reproduce transport verification with `node --test --test-concurrency=1 apps/desktop/live-remote-e2e.test.mjs apps/desktop/live-recovery.test.mjs apps/desktop/live-readiness.test.mjs apps/desktop/live-public-tls.test.mjs apps/desktop/live-tunnel.test.mjs apps/desktop/live-deployment.test.mjs apps/desktop/live-share.test.mjs apps/desktop/live-development.test.mjs`.

## Provider decision and genuine blockers

Keep the existing **Cloudflare named tunnel**, available on all plans including Free, using outbound connectivity without router port forwarding. A public application needs an existing domain on Cloudflare and a configured tunnel. No domain, paid plan, billing, account or invitations were created. Sources: [Tunnel overview](https://developers.cloudflare.com/tunnel/) and [setup requirements](https://developers.cloudflare.com/tunnel/get-started/).

No `cloudflared` executable was found on PATH and no default user `.cloudflared` directory was found during this run. A working installed connector, named-tunnel credentials, authorized DNS routes, and hostname-valid origin certificates are still needed for deployment. Public readiness cannot be honestly asserted without those resources. Certificates must cover the existing enrollment hostname plus isolated direct/relay preview hostnames; provider DNS must route enrollment and relay to this connector.

The enrollment **origin must remain stable** to reuse browser storage and signed identity across networks. Keep its hostname/port and arrange public reachability (and local DNS if needed). Changing a LAN-only enrollment origin to a different public origin does not transfer its browser identity. No key migration or new approval was silently performed.

Security boundary: Cloudflare terminates browser TLS and can inspect application traffic. The connector-to-gateway hop verifies TLS, and EchoDrop still enforces every project's authorization, but this is not end-to-end encryption against Cloudflare. Use only where that provider trust is acceptable. [Cloudflare encryption flow](https://cf-assets.www.cloudflare.com/slt3lc6tev37/7LWVoYkDCeA0LlEaGyMQtS/5a7a45572bed7f192f6d4de2b26876cd/How_the_Cloudflare_network_maintains_data_privacy.pdf).

Provider limitations verified from primary documentation:

- WebSockets work on Free; provider deployments can terminate them, so reconnect is required. [WebSockets](https://developers.cloudflare.com/network/websockets/)
- Quick Tunnels are temporary, have no uptime SLA, allow at most 200 in-flight requests and do not support SSE. They are not selected for this stable enrollment workflow. [Quick Tunnels](https://developers.cloudflare.com/tunnel/get-started/quick-tunnels/)
- Large-file/video delivery has service-specific restrictions on Free/Pro/Business. This selection is for interactive development preview, not a general large-file relay. [Tunnel FAQ](https://developers.cloudflare.com/cloudflare-one/faq/cloudflare-tunnels-faq/)

Operational limits: keep the enrollment tab open for recovery; browser background throttling can delay its five-second check. Switching origins reloads the application and may lose unsaved in-page state. Gateway HTML rewriting supports uncompressed UTF-8 HTML up to 2 MiB; upstream compression is not requested. HMR recovery is verified with Vite. No claim is made for arbitrary framework-specific cross-origin WebSocket configurations. Free service is not an availability guarantee.

## One consolidated final connectivity acceptance sequence

Run once after provider configuration and successful public readiness, with the already enrolled Android browser and the enrollment tab kept open:

1. On the same Wi-Fi, open the existing live share and confirm direct routing, application/API access and an HMR edit.
2. Move Android to a different Wi-Fi, then mobile data. In each case confirm automatic relay selection, HTTPS without bypasses, application reload and another HMR edit. No repeated invitation, QR scan or approval should be needed at the unchanged enrollment origin.
3. Briefly interrupt connectivity and resume; confirm HMR reconnects. Return to the original Wi-Fi and confirm direct routing returns.
4. Leave access until expiry and confirm the old grant cannot fetch or maintain HMR. Request fresh access with the existing identity; revoke it at the host and confirm HTTP/WebSocket access ends. Use a separately preauthorized acceptance device if subsequent checks require membership.
5. Stop Sharing: confirm live traffic stops and the preview clears when the enrollment page processes the stop. Restart sharing and confirm old cookies/grants cannot access the new session. An unrelated fresh browser must not retrieve project content.

Record actual provider/WAN and Android results here; until then the remote connectivity milestone is **not fully accepted**.
