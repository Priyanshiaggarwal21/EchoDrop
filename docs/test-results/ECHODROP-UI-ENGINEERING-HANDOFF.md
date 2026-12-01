# EchoDrop UI engineering handoff — Task 16E

## Browser-host LivePreview correction — 2026-10-29

LivePreview refresh uses the active project's bound entry rather than the next selection. Browser access links now validate service port, hostname, token path and expiry before display. Existing static preview services and visual direction remain unchanged. Two new focused tests and one build passed; physical/network acceptance remains outstanding. This is a partial collaboration integration delivery, not completion of the major end-to-end milestone. See `core-collaboration-integration.md` for exact scope and remaining work.



## Offline text evidence sync — implemented 2026-10-29

`OfflineTestingEvidence.tsx` appears inside the restricted external invitation panel and remains available when the remote guest view is unavailable. Keep this independent of online invitation loading. It supports encrypted local-only text drafts, exact-record review/queue consent, explicit retry, recovery/refresh, retained local and conflicting host receipts, pending counts and last confirmed sync.

States are real: local-only → queued → syncing → synced, or failed/conflict. Never turn a local save or queued state into a success badge for remote delivery. `synced` is historical acknowledgment; expiry/revocation can still deny future access. Interrupted syncing becomes queued after restart. Copies edited for correction create separate immutable evidence IDs and require new consent; conflicts are not silently merged.

Contracts: existing secure-content IPC `lab-evidence-offline-list/create/queue/retry`; existing `testing-guest` evidence endpoint gains stable evidence ID, version and digest validation. The queue performs fresh accepted-invitation/run checks over the pinned target before sending. No project permissions are broadened.

Scope: reviewed text/log excerpts for already-existing invited manual runs. No binary upload, offline run creation, background delivery promise or disaster recovery. Local capacity is bounded; retained records are not silently pruned. Preserve review/redaction disclosure and show failed versus never-synchronized evidence distinctly.

Validation: **8/8 new tests PASS**, including actual host-store evidence integration through an in-process query adapter; **one production build PASS** with existing size warning. Previous suites were not rerun. Packaged keychain/interactive UI and physical two-desktop network acceptance remain outstanding. Exact changed files, integrity encoding and limitations are in the latest delivery report. Next approved priority: truthful device coverage and compatibility warnings.

---



## Recurring local schedules — implemented 2026-10-29

Entry: **Testing Lab → Runs → Local recurring schedules**, component `TestingSchedules.tsx` inside `TestingLab.tsx`. This supersedes the earlier one-shot-only UI. Create/edit controls include installed-framework choice, explicit build, optional suite, ISO first occurrence with offset/Z, interval minutes, IANA display timezone, timeout and private-output preference. Backend execution still detects installed availability and requires native approval.

Supported recurrence: once or every 5–10080 **elapsed minutes**. It is not a wall-clock daily/cron calendar. UTC instants plus a saved display timezone avoid ambiguous local-time conversion; DST may change the displayed local hour. Keep this distinction visible.

Show next/last occurrence, status/reason, missed counts and durable history. `enabled` means armed for future prompts, never unattended approval. `dispatched` is not passed. Pause/edit/cancel invalidates pending approval; existing active runs have the separate Cancel local execution action. Completed/cancelled/interrupted/missed history must remain visible. Cancelled definitions cannot resume; stale authority/resources require edit and reapproval.

Host-open requirement, one-minute overdue skip policy, five-minute approval window, no catch-up and explicit Resume after restart are product behavior, not temporary placeholder messages. Legacy schedules require edit to bind resource versions. Storage/history exhaustion blocks work instead of silently pruning evidence.

Contracts remain `lab-schedule-add/edit/list/pause/resume/cancel` on the existing local secure-content IPC. The separate scheduler module uses the existing protected `testing-schedules.json`; no remote scheduler API or new service.

Validation: **12/12 new tests PASS, first run**, including two actual synthetic CLI occurrences through the controller; **one production build PASS** with existing size warning. Old suites were not repeated. Real framework, packaged native-dialog, sleep/crash and physical-device acceptance remain outstanding. See the delivery report for exact files, recovery semantics and trust boundaries. No runner-adapter or invitation functionality was rebuilt.

---



## Restricted Testing Lab invitations — implemented 2026-10-28

Entry: **Project tools → Testing Lab → Restricted external testing invitations**, rendered by `TestingGuestInvitations.tsx` inside `TestingLab.tsx`. This panel remains available when unrestricted remote Testing Lab/content access is denied; do not make it depend on successful `testing-read` or `content-info`.

Hosting owner: manage invitations → choose an existing pinned peer, explicit build and suite, optional matching room/retest bug and expiry → native disclosure confirmation → communicate the invitation ID and host scope through a trusted channel → inspect guest results/evidence or revoke. Existing TLS trust setup is reused; no broad project invitation/membership is created.

Guest: select the pinned host and provided project/context → open invitation ID → accept → start assigned manual test → record each step → finish → preview/redact text and submit it for that run. An explicitly authorized fixed-build retest enables independent verification. Optional room grants provide an invitation-specific observation thread; they do not expose room participants or other testers' private activity.

Contract: `lab-guest` IPC forwards to restricted `testing-guest` TLS/store requests. Replies use `guestVersion:1`. Keep this response separate from the unrestricted view. Fields are intentionally filtered; missing project-wide data is not a loading error. Do not add general tools, run launch, arbitrary resource pickers, full-room controls or attachment upload to the guest view without corresponding backend capabilities.

Status: **12 distinct focused tests PASS**, including real local pinned-TLS manual execution/evidence submission and denial of broader access, plus one production build PASS with existing size warning. Interactive packaged Electron/two-physical-device acceptance remains outstanding. Text evidence only; no binary uploads/build downloads. Owner operations are host-local, recipients are individually pinned identities, and grants invalidate on resource/authority changes. Expiry/revocation blocks subsequent access but does not delete protected history or retract copies. Guest passing runs cannot automatically satisfy project release authority.

Full trust boundaries, exact changed files and limitations are in the latest delivery-report section. Earlier “not implemented” statements below are historical.

---


## Schedule cancellation correction — 2026-10-28

The existing Cancel schedule control now prevents launch when cancellation occurs while the execution approval dialog is open. Cancellation remains durable after restart. New targeted regression: 1/1 PASS; one production build PASS with existing bundle warning. No new screens or guest permissions. Testing-only invitations, recurring scheduling and the remaining completion priorities are still incomplete; do not present them as delivered. Details and changed files are in the latest delivery-report section.


## Latest Testing Lab acceptance — 2026-10-28

The corrected runner-hardening test file was executed once: **12/12 PASS**. This supersedes the pending-test status below. It covers synthetic real subprocesses and controller/store/vault integration, including cancellation, private diagnostic review/sharing, restart and authority invalidation. It does not validate a real installed test framework, packaged native dialogs or physical devices. No runtime/UI changes, unchanged-suite reruns or additional build in this continuation; the prior build PASS is retained.

Testing-only invitations and accepted-access expiry are still **not implemented**. Existing invitations grant broader project/context permissions; do not label them as restricted Testing Lab access or add a guest-testing success flow over those grants. Recurring scheduling, peer evidence synchronization, capture and advanced environments remain as previously classified. See the latest delivery-report section for exact continuation scope.

---



## Testing Lab completion sprint — local execution (2026-10-28)

Incremental changes in `TestingLab.tsx`: Runs has a 1–300 second timeout, explicit opt-in for seven-day private redacted diagnostics, active/unsaved-result status, scope-aware cancellation, actionable terminal reasons and a **Review private runner output** entry into Evidence. Evidence supports previewing/redacting a copy, then the existing encrypted storage and separate native-approved scope-sharing flow. Default execution retains no diagnostic logs. Build/matrix rows show observed host OS/Node details and explicitly unknown physical/emulator classification.

Controller contracts: `lab-execute {framework, buildId, suiteId?, timeoutMs?, keepOutput?}`, `lab-detect` with file-detection explanations, local-only `lab-execution-status`, and local-only `lab-preview-evidence {id}`. Existing native consent and pinned scope ownership remain mandatory. Entry identities are rechecked after approval; authoritative result writes block changed authority/build/suite evidence. No remote executor, testing-only guest invitation, recurring schedule or capture feature was added.

**Validation:** one production build PASS, existing bundle warning. The 12 new execution tests failed in common fixture setup before reaching assertions; the missing `baseVersion: 0` was corrected but **not rerun**, honoring the user's explicit no-repeat-tests instruction. These new behaviors are implemented but runtime/security acceptance remains pending. Earlier 28/8/11 PASS counts below are historical, not verification of this sprint. No real framework, packaged Electron or physical-device execution was validated here.

Full scope, exact changed files, trust limitations and next acceptance/product dependencies are in the completion-sprint section of `ECHODROP-TESTING-LAB-DELIVERY.md`. Keep private diagnostics separate from scope-shared evidence; redaction is heuristic, and expiry blocks access rather than claiming physical deletion.

---

## Testing Lab delivery — 2026-10-28

**Approved product boundary:** Testing Lab is team-first and project/context-authorized, with optional trusted external invitations. Do not add public tester search/discovery, global developer/tester directories, recruitment feeds, public matching/rankings, marketplaces or credit/reward/points/bounty economies. These are excluded product directions, not missing screens to design. Preserve internal search/Context Finder, authorized participant lookup and workflow matching, Live Test Rooms, Bug Bash, Pair Testing, Test Exchange and existing scoped invitation/guest/revocation controls. The scope-alignment code review found no prohibited implementation to remove; only this clarification and the delivery report were updated. No tests or build were rerun for this documentation-only review.

Testing Lab is now implemented as a substantial functional milestone, **not complete coverage of every approved platform/execution capability**. Full delivery, limits and exact file list: `docs/test-results/ECHODROP-TESTING-LAB-DELIVERY.md`.

Entry: **Home → project → Project tools → Testing Lab**, focus target `project-testing`. Existing local project/context history and remote pinned-host selection still belong to `ProjectTransfers.tsx`. `TestingLab.tsx` provides Studio, Runs, Bugs, Builds & matrix, Live rooms, Reality & rehearsal, Test worlds, Evidence, Exchange and Release confidence.

Real flows: versioned tests/ordered suites/capsules; manual step execution; linked bugs and independent fix verification; durable polling rooms with scenario assignment and controller handoff; web/desktop/mobile build records; host-private evidence preview/redaction/protected storage then explicit scope sharing; conditional native-approved local runners and separately labeled report imports; one-shot scheduled execution prompts; reusable reality packs; actual bounded loopback HTTP fault fixtures; asset exchange; evidence-based release review/override and report export. Existing DNA now exposes redacted `testing` events. Welcome and Connect are unchanged.

All actions use existing `secureContent.run(localProjectId, 'lab-*', {target, value?, operation?})`. `testing-lab-controller.cjs` owns native dialogs/local execution, schedules, evidence and export. `testing-lab-store.mjs` owns scoped authority, immutable versions, operation receipts and readiness. `testing-lab-client.mjs` owns protected pending submissions. TLS only exposes `testing-read/mutate/evidence`; peer requests cannot invoke local executors. Framework parsers/commands, protected evidence and bounded HTTP worlds are separate adapters. No new cloud service or dependency.

Antigravity should group these into Studio/assets; Runs/schedules; Rooms/findings; Bugs/evidence; Builds/matrix; Reality/fixture worlds; Release/reports. Preserve **manual vs local-runner vs imported-runner** provenance. Registration never means execution. Test-world fixtures are not containers/VMs. Imported results and tester-declared devices are not physical-device verification. Required native consent cannot be replaced with decorative success states. Overrides preserve failures and become stale when their evidence/authority changes.

Validation: **28 new focused tests PASS**, **8 existing modified-route tests PASS**, **11 adjacent authority/security tests PASS**, **one production build PASS** with the existing bundle-size warning. Counts cover targeted runs; no full suite or physical-device validation. Repository runner detection returned no installed eligible framework. Real framework/platform/package/native-dialog acceptance remains outstanding. Connected-device app execution, native mobile/desktop automation, automatic media capture, general containers/VMs, full remote offline work and Testing Lab disaster recovery remain incomplete or unsupported. See delivery classification before making product claims.


## Current product integration — Product Readiness v1 (2026-10-27)

This section supersedes earlier statements that enrollment/settlement UI is unwired. Historical Stage 3/4 results below describe their original delivery, not the current UI. This milestone adds functional navigation and evidence controls, not a premium redesign.

### Actual journeys and routes

The app uses `window.history.state.echoNavigation`, not URL pathname routes. Preserve `navigation.mjs` and Back/Forward behavior. `screen: 'Project'` has `projectId`, `projectSection: 'overview' | 'tools' | 'teams' | 'collaboration'`, and an optional `contextId` for collaboration/tools.

- **Home → project → Project tools** opens the existing secure transfer/evidence workspace. Overview also has an explicit Open project tools button.
- **Collaboration → context → Open tools for this context** selects that exact authorized local scope. Local scope selection replaces the current history entry and survives Back/Forward/reload. Missing scopes never fall back to another project/context. Remote endpoints and remote scope selection remain explicit, session-only connections; they are not serialized as local project contexts.
- **Project tools → feature directory** jumps to secure history, source queue, Pulse, Intent Guard, contract/runtime compatibility, environment/dependency Rescue, DNA, Guardian, metadata recovery or inventory. Links focus their destinations; scope-dependent links show guidance before a target is available. Source queue is local-project-wide and each job retains its own destination.
- **Project tools → Known devices & settlement → Refresh received reports** shows scope-admin evidence, native provenance/history, separate browser enrollment observations, derived settlement counts and immutable audit. Remote collaborators use Collect this device & publish to host. Publishing does not grant report-inspection authority.
- **Shared files & history → Withdraw an eligible hosted transfer → inventory refresh → Verify hosted withdrawal** invokes the existing read-only host verifier for a current supported immutable observation. Only the returned server projection can show SETTLED. Unsupported or stale/revoked observations cannot be cleared by the UI. Interrupted verification can retry its exact operation ID while this component remains mounted; a separate refresh-before-new-request control discards only the local retry reference, never server audit.
- **Project tools → Metadata snapshot / restore** retains export, independent preview, selected fields and native owner confirmation. A successful response refreshes the registry/header/edit fields and Guardian evidence; refresh failures are shown without claiming the restore was rolled back.
- **Teams & people / Collaboration** continue to expose existing identity preparation, native/browser enrollment, certificate trust, invitations, teams and role controls. **Home → Connect → invitation window** retains QR, Manual and Chirp entry points unchanged. **Home → Share/Receive/Activity** retains legacy OmniDrop unchanged.

### Antigravity screen groupings and contracts

| Recommended grouping | Real components / navigation | Existing contract |
|---|---|---|
| Project overview and people | `ProjectHub.tsx`, `CollaborationPanel.tsx`; overview/teams/collaboration | `registry.*`, `collaboration.snapshot/execute`, `remoteCollaboration.run` |
| Share and delivery | `ProjectTransfers.tsx`, `DeliveryQueue.tsx`; tools; `project-content`, `project-queue` anchors | `secureContent.run(localProjectId, 'operate', {target,command})`, `queue-*`, `receive-*` |
| Project evidence | `ProjectPulse.tsx`, `ProjectDNA.tsx`, `IntentGuard.tsx` | `pulse-*`, `dna-read/detail`, `intent-*` with selected target |
| Compatibility and Rescue | `ContractHandshake.tsx` contains `RuntimeHandshake.tsx`; `EnvironmentRescue.tsx` | `contract-*`, `runtime-*`, `environment-*`; native confirmations/redaction remain mandatory |
| Continuity and recovery | `ContinuityGuardian.tsx`, `HandoverConsent.tsx`, `RecoveryFoundation.tsx` | `guardian-*`, `recovery-list/create/preview/restore/forget` |
| Device evidence and settlement | `DependencyInventory.tsx`, `inventory-ui.mjs` | `inventory-list/publish/settle`; payload `{target, operation?}` |

Settlement operation contains only `{id, observationId, observationDigest, sourceFingerprint, authorityRevision, policyVersion: 'host-delivery-withdrawal-v1'}`. Never add a client-supplied success/cleanup flag. `InventoryEvidence` renders server-derived readiness separately from the original report. `project-tools.mjs` owns the feature directory and exact local-scope selection. `ProjectTransfers` remains the target owner for all evidence tools; do not turn remote project IDs into local registry IDs.

### Validation and remaining scope

**53 unique focused tests PASS** across navigation (9), product presentation/request binding (8), Inventory/TLS/IPC (33), and metadata/Guardian/DNA integration (3). The initial integration run exposed a missing PEM fixture; it now uses the existing ephemeral certificate helper, and the affected 11 UI/integration tests passed on rerun. One production build PASS (TypeScript + both Vite bundles), with the existing >500 kB warning. No full suite or unchanged Connect/OmniDrop test rerun.

These are Node integration, navigation-model and server-rendered component checks, not a full browser interaction or physical-device acceptance run. Packaged Electron, keyboard/screen-reader walkthroughs, QR/Chirp across real devices, OS-protected storage, native save/restore dialogs and multi-device transfers still need release validation. Remote connection persistence, keeping in-progress project forms mounted across navigation, premium responsive design, and broader error-state consistency are deferred. Browser inventory, recipient/source cleanup, exhaustive completeness, full recovery and decommission completion remain UNKNOWN/BLOCKED; handover execution stays disabled. No new verification category or backend subsystem was added.

Exact changed-file list and validation commands: `docs/test-results/product-readiness-v1.md`.


Scope: focused backend integration, not an application-wide audit. Preserve existing uncommitted work. Antigravity owns visual design, navigation UX, responsive layouts, animations and styling. Codex owns backend behavior, security, permissions, state, progress and readiness; the backend remains authoritative.

## Confirmed and fixed in this slice

1. Metadata restore left Guardian plans and authenticated inventory evidence current because their freshness bindings covered membership but omitted project state. A separate project revision now joins the evidence revision used by Guardian and Inventory. Metadata/lifecycle changes, including restore, invalidate dependent evidence on the next authorized read; changes to another project do not. Recovery retains its independent source digest and unchanged membership-authority binding, so restoring older metadata remains possible under the same protected owner.
2. DNA checked access before and after collection but did not compare authority revisions. A change during collection could therefore return source visibility captured under earlier authority. DNA now compares project, authority and identity bindings before persisting or returning history/details. A mismatch fails closed and requests refresh. Existing event IDs, history, relationships and scope ACLs remain intact.

Existing Guardian plans/consents and inventory reports may become stale once after upgrading to the stronger evidence revision. Refresh/review or republish explicitly. Do not visually override stale status or carry approval into a changed revision. No ownership or security authority migration occurs.

## Entry points and component boundaries

All paths below are relative to the repository. Desktop APIs are exposed by `apps/desktop/preload.cjs` as `window.echoDesktop`. The main process validates the trusted renderer and current scope; no renderer-provided permission or verification flag is authoritative.

| Area / component in `apps/web/src` | Existing entry point | Functional boundary |
|---|---|---|
| `WorkspaceApp.tsx`, `navigation.mjs` | Existing Welcome/Home/Project history | Preserve Welcome → Home → Back and project/context navigation. Window X remains normal close. Do not add another router. |
| `ProjectHub.tsx` | `registry.list/create/update/selectFolder/openFolder` → `workspace:registry` | Persisted seven-type projects, create/import distinction, selected native folder, project switching. |
| `CollaborationPanel.tsx` | `collaboration.snapshot/execute` → `workspace:collaboration` | Teams, membership and contexts use existing role authority. Device trust does not confer membership. |
| `RemoteCollaboration.tsx`, `SecureDevicePairing.tsx`, `BrowserEnrollment.tsx` | `remoteCollaboration.run` → `workspace:remote-collaboration` and existing enrollment controllers | Explicit certificate trust, invitations and device enrollment/confirmation. Keep device pairing distinct from project invitations. |
| `OmniDrop.tsx`, `ProjectTransfers.tsx`, `DeliveryQueue.tsx` | Legacy transfer API; scoped `secureContent.run(projectId, action, payload)` → `workspace:secure-content` | Preserve legacy LAN/manual transfer separately from authenticated project TLS. Scoped content/receive operations and `queue-*` controls provide real progress, retention, save, cancellation and recovery states. |
| `IntentGuard.tsx` | `intent-*` actions through `secureContent.run` | Scoped intentions, collision warnings and existing synchronization. Warnings remain advisory. |
| `ContractHandshake.tsx`, `RuntimeHandshake.tsx` | `contract-*`, `runtime-*` | Static OpenAPI comparison is distinct from explicitly authorized local runtime requests. Runtime targets/credentials/confirmation remain backend controlled. |
| `EnvironmentRescue.tsx` | `environment-capture`, `environment-*` | Real capture, review/redaction and approved sharing. Do not imply automatic repair or installation. |
| `ProjectPulse.tsx` | `pulse-*` | Actual source-backed findings and decisions; no arbitrary health scores. Finding links switch to the owning project area before focusing the source feature. |
| `ProjectDNA.tsx` | `dna-read`, `dna-detail` | Bounded durable history, source-backed relationships, pagination and currently authorized detail traversal. Refresh/capture is not exhaustive activity logging. |
| `ContinuityGuardian.tsx`, `HandoverConsent.tsx` | `guardian-list/create/update/review/cancel`, approval/acceptance actions | Planning, authenticated consent and server-derived readiness. Ready-for-review is not consent or execution authorization. |
| `RecoveryFoundation.tsx` | `recovery-list/create/preview/restore/forget` | Current hosted-project owner only. V2 encrypted metadata snapshot, independent preview, explicit field selection and native restore confirmation. V1 remains preview-only. |
| `DependencyInventory.tsx` | `inventory-publish`, `inventory-list`, `inventory-settle` | Collaborator main process collects and publishes over pinned TLS. Scope admins inspect received reports. Host refresh does not wake or scan another device. |

`ProjectTransfers.tsx` currently composes Guardian, DNA, Pulse, Intent Guard, Handshake, Environment Rescue and Delivery Queue around the selected local/remote target. `ContinuityGuardian.tsx` contains Recovery and Dependency Inventory. Preserve the distinction between the local project association and the remote target's project/context IDs, fingerprint and endpoint. Never reuse a previous scope's results while switching targets.

## Ready for UI polish

- Project Home/create/import/switching and real empty states.
- Teams/People/context selection with role-aware controls and explicit invitation status.
- Transfer selection, Secret-Safe review, queue progress, saves, history and retry/error states.
- Intentions/collisions, contract comparison/review, runtime results, environment inspection, Pulse and DNA navigation.
- Guardian planning and consent review, selected metadata recovery, and per-device inventory inspection.

These components already have functional backend paths. Improve hierarchy, accessibility, responsive composition and progressive disclosure without replacing working flows with mock data or decorative actions. Preserve native confirmation for restores and unsafe runtime methods. Respect reduced motion. Frontend polish must not bypass backend rejection or erase actionable errors.

## Mandatory honest messaging

| Situation | Required meaning |
|---|---|
| Guardian recovery | Full recovery remains UNKNOWN. Metadata restore does not recover identity, ownership, memberships, files, contracts or queues. |
| Handover | Execution is disabled. No transfer/removal/revocation/credential-rotation action exists. Consent alone is insufficient. |
| Metadata restore | Select name/description/status/pin only; show exact differences and native confirmation. Recheck after stale preview. An interrupted acknowledgement can follow a committed write; retry uses its receipt. Other metadata and authority remain unchanged. |
| Inventory | OBSERVED is limited coverage; PARTIAL includes UNKNOWN categories. Missing/stale/revoked reports cannot clear responsibilities. Overall device completeness remains UNKNOWN even when one report is empty. |
| Device status | Five-minute inventory freshness is checked on refresh, not live presence. Offline/unregistered/browser devices are not a complete enumerated set. |
| Retained/saved files | Recorded cache/save lifecycle is not new physical-file verification. Previously downloaded copies cannot be remotely revoked. |
| Runtime API tests | Only actual observed responses are runtime evidence. Static schemas do not prove server behavior. |
| DNA | Source-backed history and deterministic links only. Missing sources may be withheld; capture can saturate or miss intermediate states. No invented causal/AI narrative. |
| Release gates | Physical devices, independent native DPAPI, certificate onboarding and packaged Electron behavior must not be labelled verified from Node fixtures. |

## Frozen Welcome Page

**Both approved Welcome Page light and dark designs are frozen.** Preserve `apps/web/src/WelcomePage.tsx` and `apps/web/src/welcome.css`, including existing layout, typography, copy, background geometry, theme palettes, animations and interaction behavior. Preserve the current approved Pearl Aurora light / Aurora Blend dark direction. This handoff does not authorize another Welcome design exploration, gradient replacement, or shared-theme change that alters it.

## Task 16E validation and remaining work

The Task 16E reproductions were independently rerun from the repository root:

| Validation | Command | Result |
|---|---|---|
| Engineering integration, restore, inventory and DNA | `node --test apps/desktop/engineering-integration.test.mjs apps/desktop/recovery-restore.test.mjs apps/desktop/dependency-inventory.test.mjs apps/desktop/project-dna.test.mjs` | **PASS — 53/53** |
| Adjacent security regression | `node --test apps/desktop/secure-collaboration.test.mjs` | **PASS — 11/11** |
| Production web build and LAN bundle | `npm run build` | **PASS — TypeScript check and both Vite builds** |

The integration coverage confirms that metadata restore invalidates Guardian plans, recovery evidence and dependency-inventory evidence; the invalidation survives registry restart; another project's metadata change does not invalidate the target project; and the persisted receipt does not expose private metadata. It also confirms that DNA rejects authority/project changes during collection without persisting or returning stale history, preserves the prior index, and maintains project/context scope isolation. Recovery still permits a selected metadata restore when the current protected owner authority is unchanged, while membership, identity, expiry, stale-preview and non-owner changes fail closed. Readiness remains false/UNKNOWN where evidence is stale or recovery is incomplete; no ownership transfer or handover execution endpoint was added or invoked.

The focused validation is **PASS**. Physical devices, independent native DPAPI, certificate onboarding outside the Node fixtures, packaged Electron behavior, complete device enumeration, full recovery, host-requested remote inventory refresh and exhaustive intermediate-event capture remain **UNVERIFIED** or **UNKNOWN** and must not be presented as release-ready. This slice introduces no visual, layout, animation or design-system changes.

## Task 16D Stage 3 backend addendum

Inventory/Guardian now include a separate `enrollments` evidence projection from protected native pairing and browser enrollment records. Native accepted pairings join the historical certificate/principal roster without granting scope membership. Browser rows describe enrolled key observations only and never count as native inventory reports; browser file/cache/OS inventory and global completeness remain UNKNOWN. The existing browser IndexedDB key is not a hardware identity or completeness guarantee.

Native `unresolvedDependencies` remains true for retained pending facts after a report becomes stale or revoked, keeping Guardian's device check BLOCKED. Report bodies remain withheld when authority is invalid. Every device/enrollment decommission field remains UNKNOWN: no supported completion-evidence workflow exists. Enrollment acceptance now requires a current authority-bound approval; stale or legacy approvals require explicit fingerprint reapproval. Enrollment changes also participate in Guardian plan/consent guards on refresh. Handover execution remains disabled.

No UI or Welcome Page files were changed. This is an API/backend milestone; the inventory UI had not yet been extended at that stage; Product Readiness v1 above now renders these rows. Validation, limitations and the exact changed-file list are in `docs/test-results/task-16d-stage3.md`.

## Task 16D Stage 4 backend addendum

`inventory-list` now includes immutable dependency observations/history and per-native-device `settlement` readiness. The existing `secureContent.run` pattern accepts `inventory-settle` with an exact observation reference and operation ID; it accepts no client evidence or cleanup assertion. Scope administrators can request automated verification of **hosted inbound-delivery withdrawal only**, using the host's exact transfer binding, tombstone and actual managed-payload absence. Recipient caches/saves, queues, secrets, external copies, browser inventory and complete decommissioning remain unverified.

Do not replace the original report's BLOCKED facts with a visual claim of cleanup. Use the separate server-derived assessment to distinguish verified known obligations, unresolved/unsupported dependencies and missing/stale evidence. Audit events survive current-report replacement and invalidation. Guardian consumes the assessment and audit guard but execution remains disabled. No UI/Welcome changes were made; policy/API details and validation are in `docs/security/task-16d-dependency-inventory.md` and `docs/test-results/task-16d-stage4.md`.

### Core collaboration continuation (2026-10-29)
ProjectTransfers remains mounted across project sections and is keyed by project ID. Connect & approve participants opens Teams & people in that project. Remote scopes require explicit selection. New secure-content core-journey test passes against actual loopback TLS and disk stores: acceptance, bidirectional delivery, acknowledged-chunk resume, SHA-256, duplicate names, isolation and revocation. Project records and OS protection use the existing test fixture; browser enrollment, native creation and physical-device acceptance remain outstanding. See core-collaboration-integration.md for exact limits and next step. No Welcome/LivePreview or unrelated backend changes in this continuation.


### Core collaboration browser/UI delivery (2026-10-29)

The earlier browser-enrollment gap is now implemented. Selected-project HTTPS invitations require host fingerprint approval plus browser confirmation, then create a member and a 24-hour project content grant. Browser Share/Receive uses the existing secure-content protocol and upload orchestration; downloads retain IndexedDB chunks and verify SHA-256 before a uniquely named browser download. Host ProjectTransfers addresses enrolled browsers and receives their uploads through the existing native receiver. Global Connect/Share/Receive preserve the active project through Settings/history; returning to tools refreshes recipients and history. Welcome/LivePreview are unchanged.

Security checks bind every signed request to the accepted project and current membership/grant. Stale approval is checked again atomically at membership creation. Expired, revoked, removed and cross-project/context access fails closed; no legacy workspace permission is granted. Explicit cancellation, incoming rejection and after-revocation denial are covered.

Validation: 18 focused Node tests; real Chromium enrollment/upload/download pause-reload-resume/hash/revoke UI smoke; production React/preload/IPC create-project → invite → host approval → bidirectional transfer/native save → revoke UI smoke; TypeScript and both production builds PASS. Node uses protected-storage/project doubles. Chromium uses a session-pinned test certificate. Host UI smoke uses deterministic certificate/save pickers and stubs legacy workspace startup; actual scoped IPC/stores/native safeStorage are exercised. Concurrent Guardian collection may correctly fail closed when enrollment changes authority. Existing bundle-size and safeStorage deprecation notices remain.

Do not label physical-device or packaged-app acceptance complete. Remaining boundaries: normal certificate provisioning/network access, QR camera scanning, actual network outages/mobile suspension, browser download cap of 256 MiB and quota/storage support, one project per browser key, no grant renewal/key recovery, no implicit migration of legacy accepted keys, no synchronous browser-mutation DNA capture. Full details and reproducible commands: `docs/test-results/core-collaboration-integration.md`.


### Lifecycle / multi-team continuation — 2026-10-30

Continued in place; no prior tests or UI smokes rerun under the user's latest instruction. Added archive/restore and stale-edit/owner checks, archived-service denial, restart-persisted selected project/context, team-scoped invitations and explicit accepted team-owner handover, non-owner team departure, ordinary remote project-access departure, purpose-bound expiring guests, hosted Context Finder, durable lifecycle-to-DNA events and project-bound local-only native preview. Reuses existing membership, invitation, content, testing, Guardian, recovery and preview services. Welcome design unchanged.

TypeScript and production web/LAN compilation passed; existing bundle-size warning remains. Five new service cases in `apps/desktop/project-lifecycle-continuation.test.mjs` are **unexecuted**, and new runtime/UI behavior is not certified by the old milestone's pass counts. No physical-device acceptance was performed.

Do not label host project ownership transfer, host-owner departure, Guardian execution or full recovery complete. Local project-owner preservation and unresolved recovery/device evidence remain deliberate blockers. Team ownership handover is narrower; full successor-led remote team administration is still incomplete. Recovery covers encrypted metadata only. Finder checks authorized service metadata with bounded history and explicit partial-source reporting; it does not crawl source files or expose external tester workspaces. Project preview is loopback-only; legacy LAN preview is not project-member sharing.

Next major milestone: pending lifecycle runtime acceptance, authenticated host-identity recovery and verified project-owner handover/departure, complete successor team-management UI, then production Electron plus independent-device lifecycle acceptance. See `core-collaboration-integration.md` for the exact implementation scope and remaining gaps.

## Host ownership supported-path acceptance - 2026-10-30

**Host-project ownership transfer and host-owner departure remain incomplete.** This continuation does not claim the requested ownership milestone complete.

The five previously pending lifecycle tests were run FIRST, unchanged: **5 passed, 0 failed**. Initial sandbox execution failed during fixture atomic-file renames (EPERM); the approved outside-sandbox run passed all five. No assertions were weakened.

Implemented original TLS-key repair through the existing identity service and native certificate/key picker. Requires original still-valid certificate, matching private-key backup, project administration and intact OS-bound participant. Reseals only that key, preserves memberships/pins/revocations, and stops the listener. Different identity and lost OS binding are denied. This is not lost-key recovery, expired-certificate rotation or cross-account recovery.

Implemented certificate-authenticated team successor administration through existing mutual TLS and collaboration transactions: rename and existing member role/removal operations, scoped to an accepted team invitation and current internal project membership/team role. Direct ownership assignment and final-owner removal are denied. Former local team owners can leave after accepted succession; local PROJECT ownership remains protected. Existing UI exposes shared-team rename and TLS-key repair. Member administration has protocol/service support but no new UI yet. Team names returned to the UI reflect current records.

Validation:
- Previously pending `project-lifecycle-continuation.test.mjs`: **5/5 passed**, before implementation changes.
- New `ownership-supported-path.test.mjs`, initial three-case revision: **3/3 passed**. Original-key repair/restart/revocation/wrong-OS denial; actual team successor administration/restart/departure/privilege denial; injected atomic-write interruption preserving the previous owner and retryable acceptance.
- Added fourth case and ran only `node --test --test-name-pattern="real loopback" apps/desktop/ownership-supported-path.test.mjs`: **1/1 passed**. Two actual collaboration stores, real TLS 1.3 sockets and pinned certificates exercise explicit team-owner acceptance, departure, successor rename, project-escalation denial and revoked-certificate denial.
- **4 distinct new passing cases**; final four-case file was not redundantly run as a whole. Protection uses a test double; these are service and loopback transport tests, not Electron/browser UI or physical-device acceptance.
- TypeScript, JS syntax, web/LAN production builds and diff whitespace checks passed. Existing bundle-size warning remains.

Precise blocker: validateCollaboration requires the OS-bound local principal to own hosted projects. Remote project invitations allow only member/guest; registry lifecycle IPC acts as the local administrator. There is no supported cross-account credential/migration package binding protected host storage, TLS identity, hosted payloads, grants and Guardian recovery/dependency evidence to the successor. Changing the owner label would not transfer that authority. Without original key and intact OS binding, repair fails closed. Full host transfer, successor project administration, repeated remote team handover and host-owner departure remain unsupported. Metadata recovery is not disaster recovery.

No new Electron/preload/dialog, browser, packaged-app or physical-device acceptance was performed. Earlier browser pass counts do not validate these changes. Welcome design and unrelated working-tree changes preserved.

Next major milestone: authenticated participant/storage migration or a separately secured host-service custodian authority model with rollback-resistant recovery, followed by atomic explicitly accepted project-owner transfer, full successor administration and safe departure. Verify restart, failed persistence and revocation through Electron/IPC and independent devices before removing the local-project-owner safeguard.


## Product-interface acceptance in progress - 2026-10-30

Latest instruction: continue in place and do not rerun tests. No tests, builds or runtime smoke were run after that instruction. The latest harness corrections below are UNEXECUTED.

Added `apps/desktop/product-lifecycle-ui-smoke.cjs`, extending the existing acceptance approach without replacing earlier tests. It uses production React, preload, project/collaboration/content IPC, real persisted project creation, native safeStorage, a Chromium enrollment window and loopback HTTPS. Unlike the earlier host harness, it installs the actual project-bound native preview controller. Legacy workspace start/state remain controlled stubs; folder/certificate/save dialogs use predetermined selections. The test certificate is pinned only inside an isolated session. It is not the packaged main-process launch or physical-device trust acceptance.

Observed through real renderer/IPC before the stop instruction: create project, choose Team Project, associate a real static folder, create a team, rename it, configure HTTPS enrollment, generate a manual invitation, browser request, explicit host fingerprint approval, browser confirmation and invoke upload. These are intermediate checkpoints, not a passing full journey.

The first failures were harness selectors (Team versus Team Project). The subsequent run stopped at the upload's native Secret-Safe confirmation: files above 1 MiB require explicit acknowledgement of scan limits. No transfer bypass was introduced. Added an UNEXECUTED Chromium DevTools dialog handler that accepts only the expected synthetic scan-limit confirmation and rejects unexpected dialogs; it does not replace window.confirm or scan logic. Also corrected the reconnect label, added a bounded run watchdog and reused original certificate material for the fresh-process resume phase.

Pending harness steps: upload pause/reload/resume and hash-checked native save; host UI return transfer/browser save; actual project preview viewer; access revocation/denial; archive/restore; fresh-process persistence via `--resume <retained-profile-root>`. These steps are coded but NOT passed in this continuation. Cross-project switching/isolation and successor administration still need expanded real-interface coverage. Host-project handover is unsupported as recorded in the preceding milestone; supported team handover is not host migration.

### Executable manual acceptance checklist (not performed)

1. Launch the normal Electron app with an isolated test profile; create a Team Project with a real folder containing index.html. Create and rename a team; reopen the folder and verify the selected project/type.
2. On a separate device/browser, establish normal certificate trust using the deployment certificate/private CA and verify it through a separate trusted channel. Do not bypass certificate warnings. Configure the matching HTTPS origin on the host and verify LAN/firewall reachability.
3. In the selected project's enrollment UI generate an invitation. Exercise both manual URL/code and QR camera/image paths. Grant camera permission explicitly; compare the full browser fingerprint; approve on host and confirm in browser.
4. Send a harmless file larger than 1 MiB. Explicitly review/accept the scan limitation. Pause after acknowledged progress, reload, reconnect and reselect the identical original file. Resume; save on host and compare SHA-256 with the source.
5. Send a host file to the enrolled browser. Explicitly accept, pause/reload/resume, allow browser download and compare the saved SHA-256. Repeat with a duplicate filename and verify distinct outputs. Repeat with an actual network disconnect/mobile suspension.
6. Create/select a second project. Verify the first project's browser identity cannot access its files, teams or transfer IDs. Return to the first project and verify the correct scope is restored.
7. Start registered-folder LivePreview. Verify index.html in its isolated window. Switch projects, archive or revoke relevant access and verify old preview grants cease delivering files. Do not treat loopback preview as remote sharing.
8. Revoke the browser and verify reconnect, new transfers and in-flight operations are denied. Archive/restore and confirm revocation remains effective.
9. Close the entire app and reopen the same profile. Verify selected project, type, folder, team and revocation persist. Confirm listeners do not silently start. Reconnect the external browser and verify denial.
10. Separately exercise supported team-owner acceptance/rename/departure with certificate-authenticated desktop peers. Do not attempt host-project transfer or claim it supported.

No physical-device testing was performed. Resume automated acceptance only when the user's no-test instruction is lifted; retain failed-run evidence and do not reuse previous pass counts for the unfinished harness.

## Recovery Guardian and project continuity delivery - 2026-10-30

### Implemented and reused

Reused existing AES-256-GCM portable metadata snapshots, separate recovery keys, independent-process authenticated decryption, current OS-bound owner authorization, ten-minute previews, native overwrite confirmation and atomic registry restore receipts. No parallel backup or identity system was introduced.

Added durable owner-authorized restore history through registry -> collaboration/remote installer -> recovery controller -> secure-content IPC. History reports operation/snapshot IDs, selected field names, commit time and whether the current complete project record still matches the committed result; it excludes values, key paths and secrets. It is scoped to the current project revision and current local owner. This makes a committed operation observable after a lost acknowledgement, preview expiry, missing export material or forgotten evidence without replaying an overwrite. Receipts remain local, not independently signed or rollback-resistant evidence.

Metadata restoration now appends a lifecycle event atomically with the metadata and receipt. Living Project DNA projects that event as `metadata-restored`; the owner-authorized Context Finder source discovers restore receipts and links to recovery tools. UI now offers Check durable restore history and explicit incomplete/missing current verification warnings. Recovery controls remain accessible when unrelated Guardian evidence collection fails, with independent service authorization for every action. Guardian execution/ownership safety remains blocked; metadata restoration does not authorize departure.

### Exact recovery coverage

Portable snapshot includes name, description, project ID/type/status/origin/pin and timestamps. Only name, description, status and pin are restorable to the existing project. ID/type/origin/createdAt are immutable comparison evidence; updatedAt advances. Durable local artifacts are the encrypted snapshot, separate key, protected verification/preview record, atomic restore receipt and lifecycle history. **No local source-file or arbitrary artifact bytes are backed up/restored.** Opaque project metadata, local folder association, filesystem content, Testing Lab records, contracts, transfer payloads/queues, memberships, certificates/private keys, accounts, remote-device state and externally downloaded copies are excluded and remain unchanged.

Needs an existing accessible project registry, original protected host identity and enrolled snapshot. Cannot reconstruct a lost/corrupted whole registry or OS account, rotate lost keys, restore expired packages, or establish independent hardware backup protection. Snapshot validity remains seven days; preview validity ten minutes. History is bounded by the existing 100-receipt registry limit, which fails closed at capacity; lifecycle projection retains 500 events. No full disaster recovery claim.

### Verification

`node --test apps/desktop/recovery-restore.test.mjs`: initial run **16 passed, 1 failed**. Failure was an older IPC caller missing the required expectedUpdatedAt edit token. Corrected it to supply the real revision and added an assertion that omitted revision is rejected. Reran only that failing case: **1 passed, 0 failed**. Extended that same case to exercise the actual Context Finder IPC receipt source and reran it: **1 passed, 0 failed**. Across final cases: **17 distinct cases passed**; no redundant final full-suite run. Two cases are new: durable history after acknowledgement loss/expiry/forget with cross-project and non-owner denial; history with missing material through recovery controller and restart. Existing cases cover ciphertext/manifest corruption, key/identity loss, stale preview, changed authority, cancellation, immutable conflicts, atomic write failure and idempotent restart. Services use real disk/child-process decryption with a protection double in Node tests.

`electron apps/desktop/recovery-ui-smoke.cjs`: **PASS**, production React renderer/preload/registry/collaboration/recovery IPC plus native safeStorage. Creates a project through UI, exports encrypted metadata, edits the name through UI, selects and independently verifies material, selects the field, restores via native confirmation path, checks durable history and reloads renderer to verify persistence. Picker/confirmation responses are deterministic doubles; legacy service startup/state are stubs. Initial harness failures (quoted selector and premature checkbox selection while disabled) were corrected; no production consent/authorization bypass was added. Renderer reload is not a whole-process restart; store restart is covered by Node integration.

TypeScript and production web/LAN builds passed; existing bundle-size warning and native safeStorage deprecation notices remain. Diff whitespace checks passed. No unrelated passing suites were rerun. Welcome and existing working-tree changes preserved; no commit/push/reset/cleanup.

### Remaining acceptance and next milestone

No physical-device, independent media, actual native-dialog clicks, packaged-app restart, full host loss or restore of source files was performed. Next major milestone: explicitly selected project-file artifact recovery with encrypted manifests, per-file hashes, secret review, safe-path/symlink enforcement, restore-to-new-folder staging and verified atomic activation/rollback. Then exercise actual external-media selection, native confirmation, full Electron process restart and failure recovery with an intact host identity. Keep full account/device recovery and ownership migration separate until their authenticated infrastructure exists.
