# Zero-cost provisioning and offline nearby connectivity — 2026-11-30

This is new work following the remote-routing implementation. Existing relay code, LAN HTTPS credentials, dynv6 DNS records and project/browser identities remain intact. All repository edits are under canonical C:. D: and Testing Lab were not touched. No purchases, payment cards, billing activation, new accounts, public invitations or public tunnel exposure occurred.

## Remote provisioning decision

The existing provisioner identifies `devpreview.dns.army`, with `join.devpreview.dns.army` and `preview.devpreview.dns.army`. Its protected TSIG and certificate/account files already exist; their contents were not printed or changed.

The documented dynv6 API supports A, AAAA, CAA, CNAME, MX, SPF, SRV and TXT records, **not NS delegation**. A dynv6 CNAME to a Cloudflare tunnel UUID alone does not establish an active Cloudflare zone or browser-valid edge certificate. Cloudflare's external-DNS partial setup requires Business/Enterprise; its separate subdomain setup requires Enterprise. Neither is permitted under the zero-cost constraint. [dynv6 API](https://dynv6.github.io/api-spec/), [Cloudflare partial setup](https://developers.cloudflare.com/dns/zone-setups/partial-setup/), [subdomain setup](https://developers.cloudflare.com/dns/zone-setups/subdomain-setup/).

Nuance: `dns.army` is in the Public Suffix List. This is not a claim that the hostname could never qualify for Cloudflare full-zone onboarding. However, PSL membership does not confer control of parent delegation, and no supported delegation path is available through our documented dynv6 controls. No speculative DNS writes or nameserver replacement were attempted. Cloudflare Free activation for this zone therefore remains **unverified and blocked**, not provisioned. [Public Suffix List entry](https://raw.githubusercontent.com/publicsuffix/list/master/public_suffix_list.dat).

Alternatives evaluated without installing or activating them:

| Option | Why it does not satisfy the current requirements |
| --- | --- |
| Cloudflare Quick Tunnel | Temporary hostname, no uptime SLA; cannot preserve the current enrollment origin. Retain named-tunnel implementation for future use. [Limitations](https://developers.cloudflare.com/tunnel/get-started/quick-tunnels/) |
| ngrok Free | Auto-assigned development domain, browser interstitial and plan limits; does not preserve our two isolated existing hostnames. TCP service can require card verification. No card or upgrade attempted. [Limits](https://ngrok.com/docs/pricing-limits), [browser warning](https://ngrok.com/blog/free-static-domains-ngrok-users) |
| Tailscale Funnel | Only tailnet `.ts.net` names; beta with non-configurable bandwidth limits. Free Personal eligibility is for non-commercial use. Would change enrollment origins and needs account setup; not selected as equivalent reliable production provisioning. [Funnel](https://tailscale.com/docs/features/tailscale-funnel), [pricing](https://tailscale.com/pricing) |
| Existing reachable server/router with authenticated TLS forwarding | Could retain dynv6 names and existing browser authentication without buying a domain, but requires an already controlled resource. User confirmed none exists. |

The single consolidated resource/account request has been answered **“None”**. No further credentials or account action are requested. There is no verified deployable remote solution meeting all current constraints with the resources available.

## New offline implementation

- **Windows Wi-Fi Direct Group Owner with legacy Wi-Fi-client compatibility.** A normal Wi-Fi client can join the private network and use its browser; no native Android app is part of this path. Uses the modern WinRT API rather than deprecated Hosted Network. The PC reports Group Owner support; legacy Soft AP is unsupported. [Microsoft desktop example](https://learn.microsoft.com/en-us/samples/microsoft/windows-classic-samples/wifi-direct-legacy/), [legacy-client behavior](https://learn.microsoft.com/en-us/uwp/api/windows.devices.wifidirect.wifidirectlegacysettings).
- New native helper uses a small C# bridge for WinRT event registration, built in memory with Windows' installed .NET compiler/metadata. No SDK or package download was required. Incoming connections are retained and bounded; network membership still requires the generated passphrase and does not grant EchoDrop project authorization.
- Random per-start SSID and 144-bit passphrase. Passphrase travels through stdin, never process arguments or logs, and is shown only in the authorized host UI after Start. The helper declines startup over an already active Wi-Fi Direct interface. Only the owned process/network is stopped; no internet sharing is enabled.
- **Offline DNS over UDP and TCP**, bound to the selected private local interface. Answers only the two configured HTTPS hostnames with a short-lived local IPv4 address; no upstream recursion or public DNS writes. Other names are refused; AAAA/unsupported types have no address answer. Includes same-subnet restriction, per-peer rate limiting, bounded packets, socket deadlines and connection limits.
- **Same HTTPS origins on a different local interface.** Managed certificate loading and direct gateway binding can use a validated, explicitly selected local address without requiring public DNS to resolve first. Certificate/name checks and signed enrollment remain unchanged. This override is session-only and does not overwrite the saved LAN configuration.
- Project-scoped host UI: check API support, start private nearby Wi-Fi, inspect/select an interface, enable local DNS, and stop the owned network. Existing hotspots can also be selected. Stop Sharing tears down nearby DNS/Wi-Fi for that project and restores in-memory deployment settings. Changing saved TLS deployment while the nearby override is active is refused.
- Packaging includes the PowerShell helper and C# bridge. No installed application bundle was rebuilt or replaced in this run.

## New verification only

Previously passing remote/LAN suites and physical-device tests were not rerun.

| Check | Result |
| --- | --- |
| `nearby-network.test.mjs` | **3 passed**: private/current interface validation, DNS protocol/security boundaries, generated secret handling and owned helper lifecycle |
| `nearby-offline.test.mjs` | **1 passed**, 2.7 s: real local DNS UDP/TCP; exact HTTPS hostnames; signed enrollment and authorization; Vite HTTP/HMR; shutdown; only local DNS lookups for reserved `.invalid` fixture names |
| `nearby-controller.test.mjs` | **1 passed**: permission denial, per-project ownership, public-address rejection, unchanged saved TLS/deployment files and Stop Sharing cleanup |
| `nearby-wifi.ps1 -Mode Validate` | Native C# bridge compiled successfully using installed Windows/.NET components |
| `scripts/verify-nearby-native.mjs` | **Passed** actual Wi-Fi Direct startup, 1.5 s running check, existing IPv4 preservation and owned-helper shutdown; no client enrolled and no credentials logged |
| TypeScript / controller syntax | Passed |

Observed native interfaces during the bounded automated check: nearby `Wi-Fi 4 / 192.168.137.1`, existing `Wi-Fi / 192.168.1.7`. Native startup and cleanup are verified, but actual Android association and the connection-request path remain unverified without a client.

Initial local DNS testing was blocked by sandbox networking and was rerun outside the sandbox with execution approval. Native probing revealed that PowerShell's CLR event adapter cannot register WinRT events; the tested C# bridge addresses that failure. No failed test is represented as passed.

## Remaining acceptance constraints

1. **Client DNS:** Windows Wi-Fi Direct does not give this application a verified way to advertise its DNS server automatically to clients. A device must use the selected host address as the Wi-Fi DNS server, or an existing network must supply equivalent local DNS. Public DNS caches are not an offline solution. Android Private DNS/browser Secure DNS policies can bypass a local resolver. We have not changed any client setting or relaxed browser TLS.
2. **Firewall and radio/client compatibility:** The host lifecycle passed; off-host UDP/TCP 53 and configured HTTPS ports still depend on applicable Windows firewall policy. No broad firewall exceptions were created. Actual Android association, DNS delivery and native connection-event handling need final physical acceptance.
3. **Certificate lifetime:** The existing publicly trusted certificate must still be valid. An extended offline period cannot renew it through ACME; expiry fails closed.
4. **Remote WAN:** Still blocked as described above. Offline networking does not provide mobile-data reachability when devices are apart.

## Consolidated final physical sequence — not requested during implementation

Use the existing approved Android identity, once, when acceptance is scheduled:

1. Start private nearby Wi-Fi; join it using the generated network password. Select its host interface and enable offline HTTPS/DNS. Ensure that network uses the displayed DNS address and that Windows permits the scoped DNS/HTTPS traffic.
2. With internet unavailable, open the **existing** enrollment hostname. Confirm normal trusted HTTPS, saved identity and authorized app access, then verify an edit/HMR update. No new enrollment QR or fingerprint approval should be required.
3. Disconnect/rejoin the nearby Wi-Fi; confirm access and HMR recover with the same identity. Exercise an already configured mobile hotspot through the same interface-selection path if that mode is required.
4. Stop Sharing and confirm live traffic and the owned nearby network stop. Return to the original LAN and confirm its saved HTTPS deployment still works. Include expiry/revocation in the existing final acceptance sequence rather than a separate manual loop.

This completes the independently exercised offline implementation paths, not physical Android acceptance or remote provisioning.
