# Host ownership continuation � supported paths and acceptance (2026-10-30)

## Runtime-verified implementation

The five previously pending lifecycle tests were executed FIRST, unchanged: **5 passed, 0 failed**. The first sandbox attempt failed all five during fixture setup with EPERM on atomic registry rename; the approved outside-sandbox run passed all five. No assertions were weakened or tests replaced.

Added same-identity TLS private-key repair to the existing remote identity service and native certificate/key picker. Repair requires the original still-valid pinned certificate, matching private-key backup, current project administration and an intact OS-protected local participant. It reseals only the existing key under the existing protection provider, preserving participant ID, memberships, peer pins and revocations. Different identities and loss of the OS binding are denied. The UI labels this as stored TLS-key repair, not account recovery. Successful repair stops the listener so restart reloads credentials. Renderer never receives the private key.

Accepted remote team successors now have a certificate-authenticated `manage-team` operation over the existing mutual-TLS transport and collaboration transaction. It supports team rename and existing member role/removal operations, restricted to the accepted invitation's associated team and current internal project membership/team management role. Final-owner removal and direct assignment of ownership are denied. Former local team owners can leave or be removed after accepted succession; the local PROJECT owner invariant remains intact. The existing remote collaboration UI exposes shared-team rename; member changes currently have protocol/service support only. Returned team names reflect the current team record.

## Exact validation results

- `node --test apps/desktop/project-lifecycle-continuation.test.mjs`: **5 passed, 0 failed**, before implementation changes.
- `node --test apps/desktop/ownership-supported-path.test.mjs` at its initial three-case revision: **3 passed, 0 failed**. Cases: original-key repair/restart/revocation/wrong-OS denial; team successor actual administration/restart/departure/cross-scope and privilege denial; injected atomic-write interruption preserving the previous owner and retryable acceptance.
- Added the fourth case and ran only it with `node --test --test-name-pattern="real loopback" apps/desktop/ownership-supported-path.test.mjs`: **1 passed, 0 failed**. Uses two actual registries/collaboration stores and real TLS 1.3 sockets/certificate pins: project acceptance, explicit team-owner acceptance, former-team-owner departure, successor rename, denied project escalation, denied revoked certificate.
- New coverage totals **4 distinct passing cases**. The final four-case file was not redundantly rerun as a whole. These are service integration and real loopback transport acceptance, not browser or Electron UI acceptance. Storage protection in fixtures is a test double, not native safeStorage.
- TypeScript, JavaScript syntax checks, production web/LAN builds and diff whitespace checks passed. Existing web bundle-size warning remains.

## Incomplete host ownership mission / precise recovery blocker

**Host-project administrative authority transfer and previous host-owner departure are NOT implemented or verified.** `validateCollaboration` still requires the OS-bound local principal to own every hosted project. Remote invitations intentionally permit only member/guest PROJECT roles. Registry lifecycle IPC acts as the local administrator, and services retain host-owned storage/protected identities. Removing that invariant or changing a role label would not transfer control of those services.

There is no supported cross-account participant recovery credential or migration package binding protected storage, hosted payloads, TLS identity, accepted grants and Guardian restore/dependency evidence to a successor. The original private key and OS-bound participant are necessary for the implemented repair path; without them it fails closed. Key rotation, expired-certificate replacement, missing-key recovery and recovery after losing the OS account remain unsupported. A remote team successor is not a host project successor.

Successor-wide project member/invitation/lifecycle administration, repeated remote team handover, team-member management UI, host-owner departure and Guardian execution remain incomplete. Existing metadata recovery is not full disaster recovery. No new Electron renderer/preload/dialog smoke, browser interaction, packaged application or physical-device acceptance was performed. Previous browser test counts do not certify these changes.

Next major milestone: design and implement authenticated participant/storage migration or a separately secured host-service custodian authority model with rollback-resistant recovery, then wire successor project administration and explicitly accepted owner transfer atomically across those authority boundaries. Verify restart, failed persistence, revocation and departure through real Electron/IPC and independent devices before removing the current local-project-owner safeguard.

---

# Lifecycle / multi-team continuation — 2026-10-30

Continued the existing implementation after the pause. No previous test suite or UI smoke was rerun, per the latest user instruction. The new lifecycle integration cases were added but remain **unexecuted**. Earlier milestone pass counts below apply only to that earlier revision, not to these changes.

## Connected behavior implemented

- Existing seven project types, project creation and editing remain in use. Added explicit archive/restore actions, an archived-project library filter, owner-authorized IPC and stale-update checks. Archived projects are rejected by collaboration snapshots and the common content authority path, which also gates project testing, evidence, recovery and secure transfers. Restore retains identity, data and still-valid permissions; it does not resurrect revoked grants.
- Selected project/context references persist in local browser storage and are validated before restoring navigation after an application restart. Saved state contains no transport credentials. Service authorization remains authoritative when a saved selection is stale, inaccessible or archived.
- Existing reusable teams and project associations remain the model. Extended the existing invitation drafts/acceptance flow with team scope, purpose-bound guest access, and explicit team ownership handover. An authenticated intended successor accepts the owner role before the departing team owner is demoted. Team grants cannot substitute for accepted project grants. Non-owner team departure changes the shared team membership across associated projects while leaving independent project membership intact.
- Added explicit ordinary remote-member project departure. It revokes that participant's project/context invitations and removes their project/context membership atomically. Project, context or associated-team owners must resolve ownership first. This is access departure, not device cleanup or proof that all external responsibilities are settled; ongoing transfers lose access and downloaded copies remain.
- Added hosted-project Context Finder using authorized content, DNA, Testing Lab and Guardian services. It searches shared-file names, bounded DNA history, testing records/release decisions and handover plans in the exact current scope. It rechecks project/authority revision after collection and reports unavailable/limited sources instead of claiming complete results. It is not source-code/filesystem indexing, and does not search external tester workspaces.
- Added durable created/edited/archived/restored source events to project records and connected those events to Living Project DNA. Existing DNA, Guardian risk/approval and encrypted metadata recovery services were reused.
- Project-bound native LivePreview now uses the registered project directory, a loopback-only instance of the existing preview engine, current permission/revision checks before file delivery, and serialized binding changes. Project switching clears old selections/grants. These previews do not expose a project to legacy workspace-wide LAN sessions. Remote project preview sharing remains unavailable; unscoped legacy preview remains separate.

## Validation status

TypeScript and production web/LAN builds passed during this continuation; the existing large-bundle warning remains. JavaScript syntax checks passed for Context Finder, preview control and invitation handling. No runtime acceptance is claimed for this continuation. `apps/desktop/project-lifecycle-continuation.test.mjs` contains five **pending, unexecuted** service cases: seven-type lifecycle/archive/restart/DNA; reusable-team acceptance/handover/departure; expiring guest access; scoped discovery/navigation; and ordinary peer project departure. It uses actual registry/collaboration/content/testing services with test credentials and an OS-protection double, not physical devices.

## Remaining incomplete functionality and security boundaries

Full **host project ownership transfer and host-owner departure are not implemented**. The existing invariant requires the local administrator to remain a project owner until authenticated account recovery is available. Guardian execution readiness still has unresolved recovery/device evidence and execution remains disabled. The new team handover must not be described as host ownership migration or Guardian execution.

Remote team-owner administration/recovery after handover is not yet a complete UI journey. Team ownership acceptance and non-owner departure exist, but successor-led repeated handover and a full remote management UI remain outstanding. Browser identities still have the earlier one-project/24-hour-grant restrictions; these team invitations use existing certificate-authenticated desktop participants.

Recovery remains encrypted **metadata** snapshots with integrity verification/selected-field restoration, not full project files, identities, memberships, secrets or disaster recovery. Those existing runtime restore checks were not rerun. Context Finder has bounded/source-limited coverage and no remote/global index. LocalStorage persistence depends on the desktop profile retaining site data.

No new real Electron/Chromium, physical-device, certificate installation, packaged-app, actual interruption, or restart acceptance was performed. Archive during a running process, preview lifecycle races, successor-led team administration, and end-to-end lifecycle UI require the new focused runtime acceptance before release. Existing external Testing Lab guests remain separate from internal membership; this continuation adds no tester-to-member escalation.

## Exact next major milestone

Run the pending lifecycle acceptance once authorized, then implement authenticated host-identity/account recovery and complete owner-authorized project handover with independently verified restore/dependency evidence. Extend the successor's remote team-management UI, then verify the full create → team invite → collaborate → restart/switch → handover/depart → archive/restore journey through production Electron and independent devices. Preserve the existing last-owner/recovery safeguards throughout.

---

# Core collaboration — project browser enrollment and UI delivery (2026-10-29)

This implementation supersedes the outstanding browser-enrollment gap in the historical entries below. Existing working-tree work was preserved; the earlier loopback mutual-TLS milestone was not rerun.

## 1. Electron/browser journeys

The selected project's Teams & people → Secure remote collaboration → First-time Android/browser enrollment creates a single-use five-minute HTTPS QR/manual invitation. The host sees the browser name, full key fingerprint, and selected project. Explicit host approval plus browser confirmation creates a project member and a 24-hour content grant. The same HTTPS page now exposes Share, Accept/resume download, pause, cancel/withdraw, reject, refresh and discard-cache controls.

Uploads reuse `project-transfer-flow.mjs`, Secret-Safe review, incremental SHA-256, and the existing secure-content store/engine. Downloads use that store's authenticated content-read/receipt protocol, retain chunks in IndexedDB, verify chunk hashes and final SHA-256, and request a browser download only after explicit acceptance. Download filenames include the complete transfer ID so duplicate original names remain distinguishable. Browser receipts are Delivered, never Applied: the application cannot attest that an OS download finished.

The host's existing ProjectTransfers can address the enrolled browser and save browser uploads through the existing verified receiver/native destination flow. Returning to Project tools refreshes recipients/history. Global Connect/Share/Receive stay in the active project; Settings and history reload retain the project/context reference. Home remains the route back to unscoped legacy tools. Welcome and LivePreview were not changed.

## 2. Verified project-scoped security

Each browser content operation signs a single-use, origin-bound P-256 challenge containing the exact request digest. There is no workspace session or bearer-token fallback. The server checks accepted enrollment, invitation project equality, no context escalation, current grant expiry/revocation and current membership for every operation. Browser principals are server-selected; request bodies cannot select an actor. Membership creation rechecks the approval's authority revision inside the membership transaction, closing the approval-to-grant race. Revocation removes membership and tombstones the grant; already-issued challenges fail after revocation. Existing certificate-based peer authentication is unchanged.

Tests verify preapproval denial, intended-project approval/rejection, cross-project/context denial, stale authority, expired grant, removed membership, cancellation, recipient rejection, corrupted final SHA-256, retained upload resume after HTTPS restart, bidirectional delivery, duplicate names, and denial after revocation including a proof obtained before revocation.

## 3. Tests and builds

- **18/18 focused Node tests PASS**: `node --test apps/desktop/browser-enrollment.test.mjs apps/desktop/browser-project-integration.test.mjs apps/web/src/navigation.test.mjs`. Real loopback HTTPS and actual enrollment/membership/content services; WebCrypto browser-client simulation. Project records and OS protection are doubles in these Node tests. Windows sandbox atomic rename failures required an approved run outside the sandbox.
- **Real Chromium UI PASS**: `node_modules/.bin/electron.cmd apps/desktop/browser-project-ui-smoke.cjs`. Actual served HTML/JS, non-exportable IndexedDB identity, manual invitation, approval, upload pause/reload/resume, retained download pause/reload/resume, final hash, unique download name and revoke denial. Native safeStorage is used; the isolated Chromium session pins a generated test certificate. Pauses are induced after acknowledged chunks, not a physical network outage.
- **Production Electron renderer/preload/IPC UI PASS**: `node_modules/.bin/electron.cmd apps/desktop/browser-host-ui-smoke.cjs`. Creates a project through the real form and registry, generates QR/manual enrollment via production controller, approves in the host UI, uploads from the browser, saves through the native secure receiver, sends from ProjectTransfers, downloads in Chromium, traverses Settings/Receive with preserved project, revokes in the host UI and observes denial. Certificate/save picker selections and legacy workspace startup are test doubles. Project/collaboration/content IPC, stores, React renderer and preload are production code. A concurrent Guardian collection correctly rejected a changed authority snapshot during enrollment; this is not a transfer failure.
- **TypeScript and both production bundles PASS** via `npm run build`; existing >500 kB bundle warning remains. Native Electron emits existing synchronous safeStorage deprecation notices.

## 4. Remaining UI/platform limitations

- Trusted hostname-valid HTTPS certificate provisioning, DNS/routing and firewall access remain prerequisites. The service starts explicitly after application restart. No certificate-warning bypass was added.
- One browser identity is bound to one project. Grants expire after 24 hours; a renewal/key-recovery or multi-project browser identity flow is not implemented. Legacy identity-only accepted enrollments do not silently acquire membership.
- Browser downloads currently cap at 256 MiB and depend on IndexedDB quota and browser Blob/download support. Clearing site storage loses keys and retained chunks. Downloaded copies cannot be remotely erased. Upload limits continue to follow the existing host policy.
- Browser membership grants project file access only, not context membership, remote administration, inventory, preview, or other project tools. Browser mutations bypass synchronous DNA capture to avoid re-entering the enrollment lifecycle lock through inventory; subsequent source/history reads remain available. Automatic intermediate browser DNA capture is not claimed.
- The UI tests use hidden Electron Chromium windows and deterministic file-picker results. They are not packaged-app installation or human native-dialog acceptance. Test profiles/files are retained in isolated temporary directories printed by each harness.

## 5. Physical-device acceptance gaps

No physical Android/iOS/second-computer test was performed. Camera QR scanning, real private/public CA installation, LAN/firewall reachability, physical disconnection, mobile background suspension, large-file/quota behavior and packaged Windows installation still require acceptance. Neither browser simulation nor session-pinned Chromium tests certify ordinary device certificate trust.

---

## Historical milestone notes

# Core collaboration integration — partial delivery (2026-10-29)

Implemented a focused browser-host LivePreview correction. Refreshing the active preview now uses the entry bound when that project started, rather than the entry currently being edited for the next project. Browser grants are validated against the currently reported service port, hostname, allowed token path and expiry; credentials, query/fragment additions, unsafe entry paths and expired/invalid grants are rejected before a link is displayed. After lost browser project metadata, the existing index.html default is explicit in the implementation; arbitrary registry associations are not inferred.

Reused the existing host start/stop service, session-bound preview grants, status polling, isolated preview tab, project selection and revocation behavior. No transfer, pairing, invitation, workspace-role or Welcome Page code changed. Static HTML/CSS/JavaScript preview remains the supported capability; this does not introduce a development-server executor or encrypted preview transport.

Validation: 2/2 new preview-access tests PASS; one production build PASS with the existing bundle-size warning. Tests cover exact service/entry binding and rejection of unsafe/expired grants. No full suite or physical-device acceptance was run.

Changed files: apps/web/src/LivePreview.tsx; apps/web/src/preview-access.mjs; apps/web/src/preview-access.d.mts; apps/web/src/preview-access.test.mjs; this report; docs/test-results/ECHODROP-UI-ENGINEERING-HANDOFF.md.

The requested major collaboration milestone is NOT complete. Project-to-Connect context continuity, the full authenticated transfer interruption/resume journey, trust revocation across services, restart restoration and multi-device acceptance were not completed or newly verified in this execution. Existing functionality was preserved, not recertified. Next major work remains the integrated project → approve participant → authenticated transfer/resume → preview → revoke journey. No universal framework, desktop/mobile execution, client-presence or physical-device guarantee is claimed.

## Continuation — 2026-10-29

Implemented project-tool continuity: ProjectTransfers stays mounted across project section navigation, keyed by project identity; a Connect & approve participants action opens the same project's Teams & people. Remote connection no longer silently picks the first authorized project/context; explicit scope selection is required. Existing Welcome and preview-access fixes untouched.

New focused test in apps/desktop/secure-content.test.mjs runs actual collaboration/content stores, receiver, and authenticated loopback TLS transport. Sequence: deny before invitation acceptance; host offers and peer accepts; client uploads first chunk; reload disk store and reconnect; retained offset stays 1 MiB; finish and verify SHA-256 on saved bytes; deny cross-project lookup; host sends addressed content to peer; duplicate filename saved in distinct delivery folders; revoke membership; deny new uploads, reads, in-flight chunks and completion. PASS (1/1). Existing fixture supplies project records and an OS-protection double; this is NOT native project creation, QR/browser enrollment, DPAPI or physical-device acceptance. Transport interruption is between acknowledged requests, not a physical network outage.

Production build including TypeScript passed after the UI integration, with existing >500 kB warning. Subsequent changes only repositioned the mounted component below existing section navigation and removed a duplicate scope placeholder; final checks recorded in execution output.

Milestone remains incomplete: legacy QR/manual workspace approval is distinct from project-isolated TLS membership. Browser enrollment UI and project access must be exercised and integrated end-to-end; registry creation/restoration and full UI selection persistence require acceptance coverage. Cancellation/corruption/rejection/expiry are existing service capabilities, not newly recertified by this focused test. Project tools currently stay mounted while another section is visible, including their background effects. No physical-device tests performed.

Exact next implementation step: add a project-scoped browser enrollment journey using the existing browser-enrollment service and its UI, binding host approval to the selected project's recipient membership; verify upload/download and revocation from that enrolled browser without falling back to workspace-wide legacy access. Then exercise native create/open → Teams → tools with retained selection and interrupted transfer.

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
