# EchoDrop Testing Lab — implementation delivery

## Priority 5 continuation — coverage and compatibility presentation (2026-11-29)

The Builds & matrix view now lists current missing build, suite and required-environment evidence from existing release readiness, and adds a per-run compatibility warning based on provenance: manual environment claims are unverified, local runners execute the project folder rather than the registered artifact, and imported reports do not establish authenticity or source/build equivalence. Local runner retests can now link to the requested bug; the run must be performed by an authorized person other than the fixer, on the submitted fix build, and verification remains a separate action. Warnings do not alter release decisions or infer physical-device coverage. This is a presentation slice, not the complete framework/platform compatibility matrix.

Focused validation: the provenance-warning UI case passed (1/1); the local automated-retest integration passed (1/1), including rejection of self-verification; the existing manual bug retest regression passed (1/1). `npm run build` passed TypeScript and both web bundles. Existing Vite chunking/bundle-size warnings remain. No unrelated Testing Lab suites or physical-device checks were repeated.

Still outstanding: real installed-framework/version acceptance and verified environment identities, source/artifact equivalence, and safe review/linkage of imported-runner retests. Imported reports are not linked to bugs or treated as independent verification because their authorship/authenticity is not established. These require additional approved evidence/contracts and real installed-runner acceptance; this continuation claims neither.

## Priority 6 continuation — local framework diagnostics and adapter-version classification (2026-11-29)

Implemented read-only local detection and actionable diagnostics for the four fixed adapters. The adapter-version ranges are Playwright 1.x, Vitest 1.x–4.x, Jest 27.x–30.x and pytest 7.x–9.x. Valid stable versions inside these ranges are **compatible with the fixed command/report adapter**, not proof that the real framework was executed or that an app/build/device is compatible. Prerelease, malformed or unavailable version metadata is **unverified**; versions outside the fixed adapter range and recognized unsupported frameworks are **unsupported**; a manifest-only dependency is **detected** but not installed/eligible to run.

The detector reads only bounded project-local package/pytest metadata and fixed entry files. It does not evaluate package scripts, invoke Python, search `PATH`, resolve external package links, install dependencies, or make network requests. Diagnostics tell the contributor whether to restore a missing dependency through their normal workflow, use a supported version line, or run an unsupported framework externally and import its report as unverified evidence. Host OS/Node facts remain unverified against the registered build or physical target. Local execution is enabled only for an installed adapter within a supported stable version range and still requires native consent.

Focused safe-fixture validation covers all four adapter layouts, version states, command/report contracts, missing/unsupported dependency guidance, and confirms that a fixture package script is not executed. These fixtures do not establish real installed-framework compatibility; packaged runs and real framework/version acceptance remain unverified.


## Priority 4 — offline reviewed-text evidence sync (2026-10-29)

Implemented the strongest existing supported remote evidence path: **reviewed text evidence submitted under restricted Testing Lab invitations**, using the existing pinned transport, guest authorization and protected local storage. This does not add general file upload, binary evidence synchronization or a cloud service.

### Actual end-to-end flow

Project tools → Testing Lab → Restricted external testing invitations → **Offline text evidence and recovery**. This panel works even when the remote invitation cannot currently be read. Enter the invitation ID and an existing run ID (choose a currently visible run or paste a previously recorded ID), preview/redact text and save an encrypted **local-only** draft. Local creation does not assert remote authorization or share anything.

Review the exact saved record and explicitly consent to queue it. Select **Retry authorized synchronization** after reconnecting. The backend first reads the current invitation through the selected pinned recipient, validates accepted/unexpired status, exact project/context/invitation and owned run, and only then submits evidence. The receiving host independently revalidates identity, grant expiry/revocation and scope for the mutation. No permission is inherited from a cached guest view. Existing trust/TLS checks remain in the transport; no alternate recipient or identity fallback is introduced.

Real states: `local-only`, `queued`, `syncing`, `synced`, `conflict`, `failed`. The UI exposes pending/conflict counts, immutable evidence ID/version, digest, retained text, last confirmed sync and actionable failures. Synchronization is explicit, not a background delivery promise. `synced` is recorded only after a scoped host response includes matching ID, run, version, label, exact text and digest. Its timestamp is historical acknowledgment, not proof the invitation remains valid today.

### Integrity, duplicates, conflicts and restart

New `testing-evidence-outbox.json` uses existing OS-protection and atomic-write helpers. Rows bind the protected local principal, local project association, exact pinned remote endpoint, remote scope, invitation and run. Operations are serialized. Text is limited to 16000 characters, labels to 160; obvious credential patterns are rejected, but human review remains necessary. Limits are 100 retained records and 4 MiB serialized local state; capacity fails closed rather than silently deleting evidence.

Evidence IDs are stable UUIDs with immutable version 1. The digest preserves the existing guest-evidence convention: **SHA-256 of UTF-8 JSON string encoding of the text**. The guest evidence endpoint now accepts optional `evidenceId`, `version`, `sha256`, verifies the digest, and refuses to overwrite differing content under an existing ID. Legacy direct text submission remains supported.

If the host committed but its response was lost, retry first looks for that evidence ID in a fresh authorized read. A matching receipt confirms sync without another upload. A different valid receipt becomes `conflict`; the original local text and a bounded host receipt are retained, and the host's original record is not changed. There is no automatic merge or last-write-wins. Use **Copy into editor for a separate revision** to create a new independently reviewed record with a new ID; there is no in-place version update protocol.

On restart, interrupted `syncing` entries recover to `queued` with a recovery explanation. Retry rechecks current authorization and receipt before sending. Invalid local payload digests, malformed protected state and unavailable protection block recovery while preserving the file. Lost acknowledgments, rejected acknowledgments and offline attempts never become fake success. Changed local identities cannot access another principal's retained records. Revoked/expired invitations and unavailable/revoked peers cannot pass preflight.

### Contracts and files

Existing trusted IPC adds `lab-evidence-offline-list/create/queue/retry` with `{target, value}`. It remains remote-target-only, but local draft/list operations do not contact the remote host. `create` takes `{invitationId, runId, label, text}`; `queue` takes `{id, reviewed:true}`; `retry` takes `{id}`. Local protected identity and project association are checked on each operation. Payload delivery reuses `testing-guest` / `evidence`; no unrelated endpoint grants were expanded.

Exact changed files:

- `apps/desktop/testing-evidence-outbox.mjs` (new)
- `apps/desktop/testing-evidence-outbox.test.mjs` (new)
- `apps/desktop/testing-lab-controller.cjs` (outbox IPC dispatch only)
- `apps/desktop/testing-lab-guests.mjs` (stable-ID evidence acknowledgment/integrity support only)
- `apps/web/src/OfflineTestingEvidence.tsx` (new)
- `apps/web/src/TestingGuestInvitations.tsx` (independent offline panel)
- `docs/test-results/ECHODROP-TESTING-LAB-DELIVERY.md`
- `docs/test-results/ECHODROP-UI-ENGINEERING-HANDOFF.md`

### Validation

**8/8 new focused tests PASS**, first invocation of `node --test apps/desktop/testing-evidence-outbox.test.mjs`. Covers offline persistence/consent, restart, real host-store integration, safe retries, lost acknowledgment, duplicate prevention, expiry/revocation before upload, receipt integrity, conflicts, host digest/overwrite rejection, interrupted-sync recovery, corrupt-state preservation and principal/recipient-scope isolation.

These tests use the real Testing Lab host/store mutation code with an in-process query adapter and test protection. The existing pinned transport is reused but its previously passing suites were not rerun. No new physical two-device network, native-keychain or interactive packaged-UI acceptance is claimed.

**One production build PASS**, TypeScript plus main and LAN Vite outputs. Existing size warning remains: main 598.37 kB, LAN 614.58 kB. No runner, invitation baseline, scheduling or unrelated suites were repeated.

### Limits / next priority

Only manually reviewed text/log excerpts for existing invited runs are synchronized. No binary/media sync, guest offline run creation, full remote workspace mirror, automatic retry loop, in-place revision merge, portable key recovery, full disaster recovery or automatic retention cleanup. Existing host-private binary evidence remains in its prior vault workflow. Evidence entries are retained subject to explicit capacity limits; neither expiry nor revocation claims physical deletion of copies. Previously disclosed data cannot be retracted.

Remaining acceptance: packaged OS-protected restart, disconnection after host commit, revoked trust, identity changes and conflicts across two real desktops. The next approved feature priority is **Priority 5: truthful device provenance, missing coverage and build/environment compatibility warnings**, building on existing host observations without claiming physical-device automation. No Priority 5 work was started here.

---



## Local recurring scheduling — completed 2026-10-29

This incremental feature replaces the original one-shot-only scheduling controls with a durable local scheduler. It preserves native execution consent, existing runner adapters, restricted invitations and project authority. It adds no cloud/background service.

### Defined recurrence and missed-run policy

- **Once**, or **every 5–10080 elapsed minutes**, anchored to the selected first occurrence. The first occurrence must be 10 seconds to 30 days in the future. The UI requires an ISO date/time containing UTC `Z` or an explicit numeric offset.
- Instants are persisted in UTC milliseconds; an explicitly selected, validated IANA timezone controls display. Recurrence is elapsed time, **not daily wall-clock scheduling**. Across daylight-saving transitions, the displayed local hour can change; the elapsed interval does not.
- EchoDrop must remain open on the hosting desktop. Its existing five-second scheduler tick checks due work only when the local runner is available. Each occurrence requires the existing native execution approval. A schedule definition alone never authorizes execution.
- An occurrence more than **60 seconds overdue** is skipped. Contiguous missed occurrences are recorded as a bounded history range with count/first/last time. No catch-up run or backlog burst occurs after sleep, busy execution or offline time.
- Native approval is valid only until **five minutes after the scheduled instant**. A late approval blocks the occurrence. A declined/failed prerequisite or unavailable runner blocks the schedule until review/resume or editing; it does not repeatedly prompt in a retry loop.

### End-to-end behavior

**Project → Project tools → Testing Lab → Runs → Local recurring schedules** allows create, edit/reapprove, pause, resume and cancel. Select framework, build, optional suite, first occurrence, elapsed interval, timezone, timeout and optional private diagnostics retention. Schedule creation/edit/resume has native disclosure; execution has its separate native approval.

The UI polls schedule state while mounted and shows next occurrence, saved timezone, current status, reason, last occurrence, missed-run indication and durable history with actual run IDs. `dispatched` is distinct from passed/failed; schedule-list reconciliation reads the authoritative Testing Lab run result before recording a terminal outcome. An already dispatched run is managed with the existing Cancel local execution action. Pause/cancel invalidates outstanding schedule approval and prevents future occurrences; it is not a remote process-control mechanism.

Edit binds the current build/suite/case versions and authority revision. Every occurrence rechecks current contributor access and these exact versions before entering execution, and the controller checks them again against the execution snapshot. The existing atomic runner-start/result checks remain. Stale edit revisions fail instead of overwriting another definition change. Cancelled definitions remain historical and cannot be resumed/edited; create a new schedule instead.

### Durability and restart

The existing `testing-schedules.json` remains OS-protected and atomically written. Its version-2 envelope stores definition revisions, bound resource versions, next occurrence and history. Mutations use a serialization queue; native dialogs do not hold that queue, so pause/cancel can invalidate an open approval. Storage write failure disables scheduling until recovery/restart rather than allowing unrecorded execution.

Before invoking execution, the scheduler persists an occurrence ID derived from schedule ID, definition revision and scheduled instant, and advances the next due time. Concurrent ticks cannot claim it twice. Restart never replays a claimed occurrence: a pending approval/dispatch becomes interrupted, and enabled schedules become `needs-reauthorization`. Overdue occurrences are skipped; explicit Resume reviews prerequisites before arming a future occurrence. One-time schedules whose occurrence is past require an edited start time.

Crash between claiming an occurrence and persisting its returned run ID is conservatively shown as interrupted/uncertain, never automatically relaunched or marked passed. The underlying Testing Lab run history remains the execution source of truth. Exactly-once completion, process survival/termination after an abrupt OS crash and app-closed execution are not claimed.

Version-1 definitions migrate conservatively to one-time, UTC-displayed, unarmed schedules. Because old definitions lack bound build/suite versions, users must edit/reapprove them. Malformed/corrupt data is preserved and execution is blocked. Limits: 100 schedules, 1000 history entries per schedule and 8 MiB serialized storage; history is not silently pruned. Capacity exhaustion blocks execution and requires review rather than erasing evidence.

### Contracts / implementation

- Existing IPC prefix `lab-schedule-*` remains **host-local only** and checks the local project association/current contributor scope. No TLS scheduler endpoint.
- `schedule-add` / `schedule-edit`: `{at, intervalMinutes, timeZone, framework, buildId, suiteId?, timeoutMs?, keepOutput?}`; edit additionally uses `{id, version}`.
- `schedule-list`, `schedule-pause`, `schedule-resume`, `schedule-cancel`; mutation controls carry current `{id, version}`.
- Definition statuses: `enabled`, `paused`, `needs-reauthorization`, `cancelled`, `completed`, `blocked`. History separately records prompting, dispatched, missed, interrupted, cancelled and actual terminal run outcomes.
- `testing-lab-scheduler.mjs` owns schedule persistence/claiming/recovery; `testing-lab-controller.cjs` supplies existing authority, native dialogs and runner execution. The only runner-path changes are scheduling guard/signal/expected-version integration; runner adapters and invitation code were not modified.

### Validation

**12/12 new focused tests PASS on their first run**: `node --test apps/desktop/testing-lab-scheduler.test.mjs`. Coverage includes elapsed recurrence across DST/IANA timezone validation; concurrent-tick duplicate prevention; durable outcomes; restart/resume and missed-count recovery; busy-host skipping; pause/edit during approval; cancellation across restart; stale authority/build/case versions; stale edits; late approval; legacy migration/corrupt state; remote/unauthorized denial; and two recurring synthetic CLI subprocess executions through the actual controller with a native-approval fixture for every occurrence.

**One production build PASS**: TypeScript plus main and LAN Vite outputs. Existing bundle-size warning remains (main 594.34 kB, LAN 610.54 kB). No previously verified runner/invitation/scheduling suites were rerun. One historical scheduler assertion was updated from the superseded `pending` definition status to `enabled`; that old suite was not rerun.

No real Jest/Playwright/Vitest/pytest installation, packaged native-dialog interaction, host sleep/OS-crash acceptance or physical-device test is claimed. The subprocess test uses an explicitly synthetic Jest-compatible CLI contract. OS protection is exercised with test protection adapters, not a real keychain.

### Exact files changed for recurring scheduling

- `apps/desktop/testing-lab-scheduler.mjs` (new)
- `apps/desktop/testing-lab-scheduler.test.mjs` (new)
- `apps/desktop/testing-lab-controller.cjs`
- `apps/desktop/testing-lab.test.mjs` (one status assertion only)
- `apps/web/src/TestingSchedules.tsx` (new)
- `apps/web/src/TestingLab.tsx`
- `docs/test-results/ECHODROP-TESTING-LAB-DELIVERY.md`
- `docs/test-results/ECHODROP-UI-ENGINEERING-HANDOFF.md`

### Remaining limits

No cron/calendar-wall-clock recurrence, silent execution, cloud scheduler, guaranteed wake-from-sleep, app-closed execution or external-device scheduling. Native approval per occurrence remains intentional. Packaged Electron acceptance should cover dialogs held open during pause/cancel, system sleep/clock changes, restart, OS-protected writes and a genuinely installed framework. This feature stops at recurring local scheduling; no unrelated priorities were started.

---



## Restricted external Testing Lab invitations — implemented 2026-10-28

This delivery supersedes earlier statements that testing-only invitations are unimplemented. It is a focused invitation feature; scheduling, runners and device functionality were not changed.

### Working functionality

- The hosting project owner creates an invitation for an **already trusted, certificate-pinned peer**, selecting an explicit build and suite. An optional Live Test Room must already reference that build and suite. An optional retest bug must already request an independent retest against that fixed build. Native confirmation describes the disclosure. Each external developer gets a separate invitation; no implicit team-wide access or public discovery.
- Invitations require explicit acceptance, expire after an owner-selected period (UI: 1–720 hours), and can be revoked. Identity certificates are checked on every request through existing `activePeer`; revoked/expired identities are denied. No project membership or general project invitation is created.
- The guest opens the invitation ID through the existing pinned-host target in Project tools → Testing Lab → **Restricted external testing invitations**. The recipient needs their own local project association and reciprocal TLS trust, but needs no membership on the host project. The owner communicates the invitation ID and host scope IDs through a trusted channel; this feature sends no external messages. An invitation ID alone is insufficient for access.
- Before acceptance, only selected build/suite labels and explicitly approved room/retest summaries are returned. After acceptance, responses contain the assigned case instructions and only that invitation's own runs, submitted text evidence and room observations. Source paths, artifact references, unrelated cases, members, scope audit, release decisions and other project data are omitted.
- Guests start assigned manual runs, record immutable per-step observations, and finish with a server-derived result or cancel. The backend fixes build/suite/case IDs from the grant; guest requests cannot substitute other resources, launch local runners, alter test definitions or administer the project.
- Guests preview/edit text and explicitly submit it as evidence for their own invitation-bound run. Labels/text are bounded, credential-pattern checks reject obvious secrets, and stored evidence includes a SHA-256 digest. The existing protected Testing Lab store encrypts persistence; evidence is visible to the hosting owner and that invited principal through the restricted endpoint. Guest manual-run observations are also available to existing authorized scope readers through normal run history. Review is required; pattern checks do not guarantee removal of every possible secret.
- A room grant permits a bounded **invitation-specific observation thread**, visible to the guest and owner. It does not expose the existing room's participant directory, private activity history, other testers' findings or shared control state.
- For an explicitly invited independent retest, the guest completes the fixed-build test and invokes verification. The existing host bug becomes Verified only when the authenticated guest differs from the fix submitter, the current bug still requests that fixed build, and the guest's matching run passed after fix submission. The original run, evidence and bug history remain. The owner must issue a fresh invitation for a new fixed build; access never expands automatically.

### Authorization, persistence and integration

`collaboration-store.mjs` adds `withTestingGuestIdentity`, an identity-only entry under the existing collaboration transaction lock. It checks the hosting owner's current project/context authority and the peer's current pinned identity, without invoking broader guest content grants or modifying membership. Only the local hosting owner can issue/manage these grants.

`testing-lab-store.mjs` handles the new `testing-guest` request inside its existing serialized protected store. Invitations live in the matching project/context scope. `testing-lab-guests.mjs` validates persisted grants, filters all replies, enforces operations, and appends audit events. The grant binds principal, fingerprint, owner authority revision, expiry and exact assigned record versions. Changed owner authority or assigned versions invalidate access; revoked or expired grants fail before replay can return data. Operation receipts bind the entire scoped request and reject reuse against another invitation. Legacy stores with no guest grants grant no guest access; malformed guest state fails closed and is preserved.

TLS reuses the existing `testing-*` dispatch; `testing-read/mutate/evidence`, content/OmniDrop, Guardian and other tools retain their existing authorization. The new grant is consulted only by the restricted endpoint. Independently held project permissions are neither removed nor broadened.

IPC: `secureContent.run(localProjectId, 'lab-guest', {target, value:{invitationId?, operation:{id?, kind, revision?, value?}}})`. Supported kinds: `owner-list`, `create`, `revoke`, `guest-read`, `accept`, `start`, `step`, `finish`, `evidence`, `message`, `verify`. Mutations require operation IDs and current grant/owner revisions. All guest execution is manual. Read responses use `guestVersion: 1`, not the unrestricted Testing Lab view contract.

Guest run provenance retains authenticated TLS source and invitation identity. Its authority revision is intentionally distinct from broader project release authority: a guest passing run does **not** automatically satisfy project-wide release criteria. Independent bug verification remains explicit and separately authorized. No Guardian, handover or ownership authority was added.

### Validation

**12 distinct focused tests PASS** in `apps/desktop/testing-lab-guests.test.mjs`. Initial seven tests passed; additional room, release-boundary, self-verification, IPC and cross-invitation replay checks also passed. Only relevant subsets were repeated when the TLS workflow and operation-receipt binding were extended. No runner, scheduling or unrelated suites were rerun.

Verified: explicit acceptance; expiry/revocation/current peer denial; project/identity isolation; filtered responses; restart persistence; exact replay and cross-invitation replay denial; manual test and text evidence workflow; credential-pattern rejection; changed-resource invalidation; corrupt state; independent retest; room-thread isolation; separation from project release authority; native invitation consent at IPC; and real local mutual-pinned-TLS acceptance → manual steps → completion → evidence submission → revocation without project membership. General Testing Lab/content/Guardian access is denied to this external identity.

**One production build PASS**, including TypeScript, main Vite and LAN outputs. Existing bundle warning remains: main 588.73 kB; LAN 604.94 kB. Test identity protection/native dialogs use fixtures; no packaged Electron, real OS keychain, interactive UI or physical multi-device acceptance was performed.

### Exact files changed for this feature

- `apps/desktop/collaboration-store.mjs`
- `apps/desktop/testing-lab-store.mjs`
- `apps/desktop/testing-lab-controller.cjs`
- `apps/desktop/testing-lab-guests.mjs` (new)
- `apps/desktop/testing-lab-guests.test.mjs` (new)
- `apps/web/src/TestingLab.tsx`
- `apps/web/src/TestingGuestInvitations.tsx` (new)
- `docs/test-results/ECHODROP-TESTING-LAB-DELIVERY.md`
- `docs/test-results/ECHODROP-UI-ENGINEERING-HANDOFF.md`

### Deliberate limits and remaining acceptance

Evidence submission supports reviewed text/log excerpts only, not binary uploads, screenshots, recording, build downloads or remote execution. Room participation is an invitation-specific observation thread, not full pair-control/participant-state synchronization. Guest bug creation is not added; owners can create bugs from submitted findings and issue explicit retest invitations. No automatic invitation messaging, bulk team grants, offline guest synchronization or automatic guest evidence deletion is implemented. Protected history is retained after access expiry/revocation; already disclosed/exported information cannot be retracted. Capacity limits fail closed rather than pruning history silently.

Packaged two-computer acceptance remains required: certificate trust setup, selecting host project/context without project membership, native invitation confirmation, keyboard/accessibility behavior, disconnect/retry, expiry/revocation while a screen is open and actual OS-protected persistence. Guests must refresh to reflect remote changes; every action is reauthorized even if an old view remains on screen. The next evidence extension would be a bounded encrypted binary-upload protocol with preview/consent and resumable integrity checks, not broader file access.

---


## Scheduling cancellation correction — 2026-10-28

Fixed a confirmed existing scheduler defect: cancelling a due schedule while its native execution approval dialog is open now prevents that approval from launching the runner. The cancelled status is preserved rather than overwritten with blocked, and survives restart. Existing explicit cancellation of an already running process remains a separate action.

Validation: the single new targeted test `schedule cancellation during native approval prevents launch and preserves cancellation after restart` PASS (1/1). Priority 1 tests and other existing suites were not rerun. One production build PASS with the existing bundle-size warning. No physical-device or packaged-dialog validation.

Files changed: `apps/desktop/testing-lab-controller.cjs`, `apps/desktop/testing-lab.test.mjs`, this delivery report and `ECHODROP-UI-ENGINEERING-HANDOFF.md`. No new UI controls or permissions.

Priority 2 remains NOT IMPLEMENTED: current scope-wide Testing Lab responses disclose records/audit/release data beyond a selected invitation, and the peer evidence submission path does not exist. These are implementation dependencies, not a claim that secure invitations are technically impossible. No guest grant or unrestricted authority workaround was introduced. A purpose-restricted authorization path, filtered projection and guest evidence submission remain required. Recurring scheduling and priorities 4–7 were not completed.


## Completion sprint continuation — runner acceptance (2026-10-28)

The user authorized one execution of the corrected runner-hardening tests. `node --test apps/desktop/testing-lab-execution.test.mjs` completed **12/12 PASS, 0 failures**, in a single invocation. No additional fixture or runtime changes were required. This supersedes the pending acceptance status in the previous sprint section; its original failed run remains historical evidence.

Verified with synthetic CLI subprocesses: canonical-root/external-junction rejection; approved-entry replacement detection; both-stream redaction and environment filtering; malformed reports/nonzero exits; actual cancellation and timeout; bounded output; native-consent refusal and approval-time build changes; private diagnostics, editable copies, explicit sharing and restart persistence; remote denial; stale authority/build invalidation; empty-success rejection; unsaved-result reporting and interrupted-run recovery. Native dialogs and OS encryption are test adapters. These results do not establish real Jest/Playwright/Vitest/pytest compatibility, packaged Electron acceptance or physical-device execution.

No unchanged suites or production build were repeated. The prior production build PASS remains applicable because no runtime/UI code changed in this continuation. Changed files in this continuation: this delivery report and `ECHODROP-UI-ENGINEERING-HANDOFF.md` only.

Priority 2 remains **not implemented**. Focused inspection confirms Testing Lab currently derives authorization through `withGuardianAuthority` → `guardianAuthority` → `contentAuthority`; accepted invitations authorize broader project/context content, guest roles cannot contribute, and invitation expiry currently applies to prepared/offered invitations. Existing grants must not be advertised as testing-only grants with accepted-access expiry. The next implementation must introduce a purpose-restricted testing grant checked on every Testing Lab operation, bind it to existing peer identity, limit visible build/session data, and add scoped evidence submission without widening general content/Guardian access. No guest permissions were widened here.

Priorities 3–7 were not advanced in this continuation. The original sprint remains incomplete.

---



## Completion sprint — local execution and private diagnostics (2026-10-28)

This incremental sprint continues the existing implementation. It does **not** complete all seven completion-sprint priorities. Existing team workflows, Connect, Welcome, Guardian and authority infrastructure were preserved. No dependencies, marketplace features or CI import were added.

### Implemented changes and user journey

1. **Testing Lab → Runs → Detect local project runners:** validates absolute/canonical project directories and fixed package entry files; rejects filesystem roots, external package links, hard-linked entry/metadata files, invalid package identities and oversized runner files. Detection describes installed files, not successful execution. Python requires a project-local `.venv` interpreter, `pyvenv.cfg` and pytest module files; environments whose interpreter resolves outside the project are currently unsupported.
2. Select a build, optionally a suite, a 1–300 second timeout, and optional private diagnostic retention. The native permission dialog identifies framework, canonical entry/folder, build revision, timeout and output policy. The controller rechecks project association, authority and selected versions after approval. Approved file identities are checked again before launch. No executable arguments or shell commands are accepted from remote peers.
3. **Run → cancel or await result:** real adapter invocation remains shell-free. Cancellation, timeout, output overflow, missing/malformed report, process startup failure and nonzero exit are separate non-success paths. Stdout/stderr capture is bounded to 4 MiB combined, decoded before heuristic redaction, then limited to 64 Ki characters per stream. Nonzero exit cannot become a pass merely because a report says passed.
4. **Completed run → Review private runner output → Evidence:** output retention is OFF by default. With explicit approval, redacted diagnostics use the existing encrypted evidence vault, privately owned by the initiating local principal and scoped to the project/context. Seven-day access expiry; existing explicit purge removes managed chunks (expiry alone does not physically delete bytes). No raw diagnostic file is written by EchoDrop. Run metadata carries only the private evidence reference/status, not log contents.
5. Preview and edit a **copy**, store it using the existing evidence controls, then separately confirm scope sharing. The original private diagnostic evidence remains unchanged. Private previews check current local scope/contributor access and evidence ownership/integrity; remote requests cannot use this path. Normal explicitly shared evidence retains existing download/revocation rules.
6. Result persistence atomically blocks stale authority, archived/changed builds and revised suites/cases while retaining original framework results. Empty success is blocked. Failed result persistence is exposed as `result-unavailable`; it never becomes a displayed pass. Restart records any unresolved native run as interrupted using the existing store behavior.
7. Provenance now records the hosting Node process's OS/release/architecture/Node version and runner entry identity. The matrix displays these observed facts. Hardware class, browser execution, physical-device verification and source/build-artifact equivalence remain UNKNOWN.

### Contracts and trust boundary

Existing `lab-execute` adds `timeoutMs` and `keepOutput` (default false). Existing `lab-detect` adds a detection explanation. New **local-only** `lab-execution-status` reports active execution or an unsaved result; `lab-preview-evidence` opens an owned, scoped, bounded text copy for redaction. Existing `lab-cancel`, evidence storage/sharing and private `runner-start`/`runner-result` operations are reused. No TLS execution endpoint was added.

Checks bind approved package metadata/entry hashes and canonical paths; they do **not** attest all transitive dependencies, freeze project files, prevent same-user filesystem races or sandbox trusted project code. Such code retains OS-user permissions and can itself access files/network. Secret redaction is heuristic; captured output must be reviewed before sharing. No exhaustive secret-removal, process containment or physical-device claims are made.

### Validation status — do not merge with historical PASS counts

- Production build: **PASS**, one invocation of `npm run build`; TypeScript and both desktop/web and LAN Vite outputs succeeded. Existing >500 kB bundle warning remains (main 580.62 kB; LAN 596.82 kB).
- New test file: **12 tests attempted once; 0 PASS / 12 FAIL at shared fixture setup** (`Invalid new record identity`). The helper omitted the existing required `baseVersion: 0`; this test-helper defect was corrected. None reached their intended execution/security assertions on that invocation.
- **Corrected tests were NOT rerun**, following the user's subsequent explicit instruction not to run tests again. Therefore subprocess cancellation/redaction, controller/evidence round-trip, authority invalidation and restart checks in the new file remain **UNVERIFIED for this sprint**. Do not relabel the fixture correction as a passing test result.
- No existing suites were rerun. The existing pytest discovery fixture was updated to include the newly required virtual-environment configuration, but was not executed again.
- No real Playwright/Vitest/Jest/pytest installation was executed in this sprint. New tests use clearly labeled synthetic CLI fixtures, not a framework-support claim. No packaged Electron, native permission-dialog or physical-device validation was performed.

### Exact files changed in this sprint

- `apps/desktop/testing-lab-runners.mjs`
- `apps/desktop/testing-lab-controller.cjs`
- `apps/desktop/testing-lab-store.mjs`
- `apps/desktop/testing-lab-vault.mjs`
- `apps/desktop/testing-lab-execution.test.mjs` (new)
- `apps/desktop/testing-lab.test.mjs` (one discovery-fixture update only)
- `apps/web/src/TestingLab.tsx`
- `docs/test-results/ECHODROP-TESTING-LAB-DELIVERY.md`
- `docs/test-results/ECHODROP-UI-ENGINEERING-HANDOFF.md`

### Remaining work / next credit refresh

First run the corrected new execution tests once when authorized, then validate a genuinely installed framework and packaged Electron cancellation/consent/protected storage. This is the immediate acceptance dependency for the changed workflow.

Next product implementation priority is **Testing-Lab-only invited-tester authority and scoped encrypted peer evidence submission**, including accepted-access expiry/revocation and the independent fix/retest journey. Existing project invitations must not be represented as a new testing-only guest grant. That end-to-end invitation journey was not added or claimed here.

Scheduling remains the prior one-shot interactive prompt mechanism; recurring/time-zone-aware schedules and richer missed-run recovery were not added. Offline evidence synchronization, browser/device attestation, screenshot capture, stronger isolation and advanced Test Worlds remain incomplete or unsupported as classified below. No connected-device execution or unattended/offline host execution was introduced.

Antigravity: preserve the Runs timeout/retention controls, native permission dialog, live status/error, diagnostic reference and Evidence preview-copy/share sequence. OS facts are host observations, never a physical-device badge. The component remains `TestingLab.tsx` under the existing project-tools entry; no shell or Welcome redesign.

---

Date: 2026-10-28 (Asia/Calcutta).

## Approved team-first product boundary

EchoDrop is a developer/team collaboration workspace with optional trusted external invitations, not a public testing marketplace. Code review found no public tester discovery, global developer/tester directory, recruitment feed, public matching/ranking, marketplace, credits, rewards, points, bounties or reciprocal-credit economy. These capabilities are deliberately excluded, not future backlog items; no runtime removal was necessary.

Preserve authorized project/context collaboration, Live Test Rooms, Bug Bash, Pair Testing, Test Exchange, internal participant lookup/search and permission-aware workflow matching. Existing trusted invitations, guest restrictions and revocation remain unchanged; invitation expiry must not be presented as a new guarantee of expiring accepted access. This scope-alignment review changes documentation only; no tests or build were rerun, and the validation results below belong to the implementation milestone.

**Outcome: substantial functional implementation delivered; the entire selected Testing Lab scope is NOT complete.** The implementation supports durable project/context testing, real manual execution and independent retesting, secure collaborative records/rooms, conditional local framework adapters, evidence management, safe loopback test fixtures and evidence-based release decisions. Connected-device execution, native mobile/desktop launch automation, automatic media capture and general container/VM environments are not implemented. No unsupported category is labeled verified.

## 1. Exact implemented capabilities

| Area | Delivered behavior | Boundary |
|---|---|---|
| Test Studio | Create/revise/archive/duplicate cases, ordered suites, capsules, custom packs and guided rehearsals; preconditions, steps, expected results, tags, priority, ownership, assignment and build/evidence references; retained versions and suite run history | Automated case type is descriptive until an explicit installed runner is selected. Asset version history is bounded. |
| Runs | Durable manual runs with immutable case/step snapshots, per-step observations, timestamps, server-derived outcome, cancellation and restart continuation; local-runner restart becomes interrupted, never passed | Manual steps are observations by an authenticated participant, not independently verified device behavior. |
| Framework adapters | Installed project-local Playwright/Vitest/Jest files and project-local Python+pytest detection; fixed no-shell commands; bounded runtime/output, cancellation; JSON and restricted pytest JUnit report parsing | No runner is installed automatically. Repository detection returned **[]**. A real Playwright/Vitest/Jest/pytest framework run was not performed here. |
| Automated suite mapping | Select a suite before execution/import; exact unique framework case names map to case titles and captured versions; missing/ambiguous matches block a passing suite | No fuzzy mapping, arbitrary test command or fabricated step-level automation. |
| Scheduled runs | Durable one-shot execution prompts, due-time dispatcher while host is open, native execution approval at due time, cancellation, authority revalidation and restart reauthorization states | Not unattended/always-on scheduling. Closed-host schedules do not execute; recreate/reschedule after restart. No recurring schedule editor. |
| Live Test Rooms | Create/join/leave/reconnect, build/scenario links, host/tester/developer/reviewer labels, individual observations, assigned scenarios, shared controller progress, explicit handoff and durable history | Five-second authenticated polling, not guaranteed real-time push. Roles cannot elevate existing scope authority. No screen sharing/control. |
| Bug Bash / pair testing | Time-boxed rooms, objectives, pair participant limit, host/controller assignment and handoff, room-linked bug creation and historical summaries | Activity timestamps indicate observed activity, not verified live presence. Expired rooms reject new activity. |
| Bug & Fix/Retest | Reproduction/expected/actual/severity/priority/assignment; comments, duplicate links, build/run/room/evidence refs; triage → assign → fix/new build → retest request → independent passing retest → verified/reopened | The fixer cannot execute the linked independent manual retest or verify their own fix. Automated/imported retest-to-bug binding is not yet implemented. |
| Evidence | Native manual selection, private preview, text heuristic redaction and editing, image preview when bounded, explicit review before protected storage, retention expiry, separate native consent before scope sharing, integrity-checked save/export, managed-chunk purge/tombstone | No automatic screen/microphone/video capture. Image/video/binary redaction requires an external trusted tool. Remote upload is not implemented; host-published evidence can be downloaded over pinned TLS. |
| Builds & matrix | Web/desktop/mobile metadata registry, version/platform/source/requirements, integrity-bearing shared artifact references, actual run history by build/environment/provenance | Registration is not execution. Environment/device names supplied by a tester are labeled unverified. No complete device enumeration. |
| Reality Lab | India Pack, Network Stress, Low-End Devices, Offline/Online Transitions, Localization/Input plus versioned custom packs and reuse | Built-ins are guided manual scenarios. They do not throttle hardware/network or claim device simulation. |
| Failure Rehearsal | Guided non-production scenarios and actual bounded timeout/disconnect/503 behavior inside the loopback fixture adapter | No OS/network manipulation or fault injection into external/production systems. Manual cleanup remains the tester's responsibility. |
| Test Worlds | Versioned fixed-response HTTP definitions; explicit local startup/teardown, observed requests, lifecycle history, automatic timeout and restart interruption | Loopback fixture only; no user code, filesystem serving, external egress, VM/container/emulator. `memoryMB` is definition metadata, not a process memory enforcement claim. |
| Test Exchange | Explicit native export/import of cases, ordered suites with included cases, capsules, packs and rehearsals; new destination identities; private evidence/build/assignment references removed; import is atomic | Exported source provenance is unverified metadata. External copies cannot be recalled. No marketplace, automatic cross-project synchronization or cloud service. |
| Missions / blind spots | Deterministic untested/current-build, suite/version, environment, stale/changed-authority evidence, blocking-bug, unverified-fix and unresolved-run findings with reasons | No numerical confidence score or claim of verified physical-device coverage. Changes to builds/cases/suites invalidate qualifying historical results. |
| Safe Release Switch | Project-admin criteria, required suites/environments, result age/manual-evidence policy, artifact requirement, readiness evaluation, explicit reasoned approval/override and durable decision basis | Overrides preserve failures. Changed/expired evidence or authority makes a decision stale. No production deployment. |
| Reports | Native-consented, JSON-safe recursively redacted metadata report with builds, runs, bugs, provenance, evidence references, risks and decisions | Unencrypted external export; no artifact bytes/private drafts. Text redaction is heuristic, not a secrecy guarantee. |
| Project DNA | Existing DNA type/filter extended with redacted test-run, bug/build-version and release-decision events; normal scope-authorized collection and mutation capture reused | No duplicate DNA database. No bug descriptions, log bodies, evidence bytes or paths in DNA facts. Existing DNA bounded-history/capture limitations remain. |
| Offline-first | All host-side work is local/durable without network. Protected mutation outbox persists failed submissions; exact retry, conflict/authority review and explicit discard/recreate | Remote scopes need current authorized state for new editing; no full remote offline workspace mirror. Network delivery is not guaranteed. |

## 2. Actual platform and execution support

- **Web, desktop and mobile:** build registration, manual testing, bugs, retests, evidence, rooms and matrix records.
- **Local project execution:** fixed Playwright/Vitest/Jest adapters when their local module files are installed, and pytest when `.venv` Python plus pytest module files exist. Native confirmation states that project tests/config run with OS-user permissions, without sandbox isolation, against a trusted non-production project.
- **Build association:** local runners test the registered local project folder. The selected build ID/version is a metadata association; the stored build binary is not launched or independently proved equivalent to that source tree.
- **External results:** supported JSON/JUnit subsets are imported with distinct `imported-runner` provenance, raw-report digest and redacted result names. This does not prove external runner/device authenticity. No GitHub Actions-specific import exists.
- **Connected devices:** existing accepted scope access and pinned TLS authenticate participant authorship and manual-run source fingerprint. This is not physical-device execution evidence. No agent command launches apps on a peer.
- **Isolation:** HTTP fixture-only containment. No Docker/VM install, generic application sandbox or mobile emulator management.

Actual automated validation executed a controlled subprocess adapter fixture, real loopback HTTP requests/failures, and real pinned TLS exchanges between generated test identities. It did not execute the four real frameworks or an actual web/mobile/desktop application under them.

## 3. Working end-to-end journeys

1. **Home → project → Project tools → Testing Lab → Studio:** create cases with steps; create and order a suite; register a build; Runs → select build/suite/environment → start manual run → record every step → finish from observed results. Failed/skipped/blocked steps cannot become a claimed pass.
2. **Run → Report linked bug:** triage, assign developer, register a new fixed build, submit fix, request retest. An independent accepted member connects to the same authorized scope, starts the linked retest, records a passing result and verifies the bug. Reopening retains the verified history.
3. **Live rooms:** create a room with objective/build/scenarios, join with a role, assign a joined tester a linked scenario, publish individual observations, hand off controller rights, create a room-linked bug and revisit persisted activity after reconnect.
4. **Evidence:** native file picker → private preview → redact text/review media → encrypted local storage → separate scope-sharing confirmation → attach the resulting reference to a bug/build/capsule. Authorized peers can save a chunked, hash-checked copy. Purge removes only managed encrypted chunks, retaining metadata and audit.
5. **Runs → framework controls:** detect installed runners, select a suite if desired, approve the exact local project/framework/build in the native dialog, execute or cancel, inspect the durable outcome. Import takes a separate path and remains external evidence. Exact case-name mapping blocks incomplete suites.
6. **Scheduled execution:** choose build/framework/due time, approve scheduling, keep EchoDrop open, approve execution at due time. Authority changes block dispatch; restart requires explicit rescheduling.
7. **Reality & rehearsal → add built-in/custom pack → Run scenario:** actual manual observations remain manual. **Test worlds → safe fixture template → native consent → start** produces loopback URLs with real delayed/error/disconnected responses and explicit/automatic teardown.
8. **Exchange:** export a reviewed asset, choose its JSON file in the destination authorized project/context and confirm import. Suites bring their ordered cases under new IDs; confidential references are removed.
9. **Release confidence:** set project-level criteria, inspect evidence-backed blockers, record a reasoned review or authorized override, export a reviewed report. A later build/case change, expired result/artifact or authority change invalidates the earlier decision basis.

These journeys are implemented. Native dialog interaction, multiple physical computers and packaged Electron acceptance remain to be performed.

## 4. Functional UI routes and components

No new router or application shell was introduced. Existing `echoNavigation` route: `screen: Project`, `projectSection: tools`, selected `projectId` and optional local `contextId`. The `project-testing` focus target is in the existing Project tools directory; remote target identity remains separate from the local project association.

`TestingLab.tsx` provides Studio, Runs, Bugs, Builds & matrix, Live rooms, Reality & rehearsal, Test worlds, Evidence, Exchange and Release confidence sections. `ProjectTransfers.tsx` supplies the current exact target and existing secure-content bridge. `ProjectDNA.tsx` adds the Testing filter. Premium styling is deferred; Welcome and Connect code were not changed.

## 5. Backend contracts

All renderer calls use the existing trusted `workspace:secure-content` IPC via `secureContent.run(localProjectId, action, {target, value?, operation?})`.

| Actions | Behavior |
|---|---|
| `lab-read`, `lab-mutate` | Authorized scoped view / versioned mutation; mutation includes operation UUID, record UUID, baseVersion, authorityRevision, kind and validated fields/value |
| `lab-pending`, `lab-sync`, `lab-discard` | Protected mutation outbox, exact retry or removal of local retry only |
| `lab-detect`, `lab-execute`, `lab-cancel`, `lab-import` | Local-only framework detection, native-consented execution, cancellation and external report import |
| `lab-schedule-add/list/cancel` | Local one-shot prompt scheduler; no remote launch capability |
| `lab-world-start/list/stop` | Local bounded fixed-response loopback fixture lifecycle |
| `lab-prepare-evidence`, `lab-discard-evidence`, `lab-store-evidence`, `lab-evidence-list` | Native selection and temporary preview, private protected evidence |
| `lab-share-evidence`, `lab-purge-evidence`, `lab-download-evidence` | Explicit scope publication, managed cleanup and integrity-checked export |
| `lab-export-asset`, `lab-import-asset`, `lab-export-report` | Native-consented exchange/report file flows |

Pinned TLS adds `testing-read`, `testing-mutate`, and bounded `testing-evidence` chunk retrieval to the existing transport. It does **not** expose runner/world/scheduler/filesystem controllers. Private `runner-start/result`, `import-result`, `artifact-add/purge` and `world-event` operations cannot be supplied through the public mutation handler.

## 6. Storage, authority and recovery model

- `testing-lab.json`: version 1 OS-protected envelope; scoped records, captured runs, operation receipts and hash-linked audit.
- `testing-outbox.json`: protected exact pending mutations. No silent base-version rewrite or authority rebinding.
- `testing-schedules.json`: protected local schedule metadata. Restart marks pending/prompting schedules as requiring reauthorization; it does not launch missed work.
- `testing-evidence/index.json` and UUID-indexed encrypted chunks: protected manifest, SHA-256/size, creator/scope, retention expiry and purge tombstones. Native previews are temporary memory entries and expire after five minutes. Chunks are 128 KiB encrypted and retrieved in 64 KiB TLS pieces.
- Reuses `withGuardianAuthority`, protected local-owner identity, accepted invitations, current project/context membership, scope-admin privilege and existing atomic writes. Session roles cannot grant new project authority.
- Authenticated source identity is derived from the TLS caller, never a client-supplied device claim. Manual/imported observations remain explicitly unverified physical evidence.
- Application-level append-only histories and operation receipts survive restart. Exact duplicate requests are idempotent; different payloads with reused IDs, stale revisions, unauthorized references and cross-kind ID collisions are rejected. Corrupt/unsupported storage is preserved and blocked.
- Limits: 100 scopes, 300 records and 300 runs per scope, 5,000 operations/audit events, 100 versions per record; fail closed at capacity, with no silent history eviction. Evidence limits are 500 local entries, 128 MiB per artifact and 1 MiB text preview. Capacity expansion/retention of metadata needs later engineering.
- Existing Recovery Guardian still restores selected project metadata only. Testing Lab does not introduce full-state disaster recovery, identity recovery, portable encrypted backup restoration or externally anchored rollback protection.

## 7. Security and execution controls

- No remote shell, uploaded-binary execution, arbitrary script command parameter, dependency installation, ownership transfer, automatic deployment or Guardian readiness change.
- Local code execution is explicit and native-confirmed; fixed argument lists, no shell interpolation, one runner, 1–300 second limit, 4 MiB output limit, bounded normalized results, restricted inherited environment and cancellation. This is **not** an application sandbox. Trusted tests can still access resources available to the OS account; reviewers must use non-production test projects.
- Temporary runner report files are necessary for supported tools and are removed on normal cleanup; raw report/log content is not added to shared metadata. Crash cleanup and complete descendant-process termination need packaged-platform validation; no secure erasure claim is made.
- Evidence stays private until distinct native scope-sharing consent. No automatic capture exists, so no background recording consent is inferred. Text credential detection/redaction is heuristic; media redaction is external. Exported copies are unencrypted and cannot be recalled.
- Loopback worlds accept only fixed route/status/body/delay/disconnect definitions, GET requests, ten connections, up to 20 routes, bounded bodies/delay and a 1–600 second lifetime. No arbitrary target URL, file serving or executable configuration is accepted. Requested memory metadata does not impose a kernel memory limit.
- Release overrides preserve original assessments and reasons. Build-version changes, suite/case changes, artifact expiry/purge, test staleness and changed authority block or stale readiness as applicable. Readiness is decision support, not proof of exhaustive coverage.

## 8. Validation results

**28 new tests PASS across targeted runs**: 25 backend/domain/controller/runner/vault/world tests, one real TLS integration test and two UI/schema-rendering tests. **8 existing modified-route/presentation tests PASS. 11 adjacent security tests PASS. One production build PASS.** No full-suite run.

Commands used:

- Initial focused check: `node --test apps/desktop/testing-lab.test.mjs apps/desktop/testing-lab-tls.test.mjs apps/web/src/product-readiness.test.mjs` — 27/27 at that point in implementation.
- Expanded core/transport validation plus the single adjacent security regression: `node --test apps/desktop/testing-lab.test.mjs apps/desktop/testing-lab-tls.test.mjs apps/desktop/secure-collaboration.test.mjs` — 33/33.
- `node --test apps/web/src/testing-lab-ui.test.mjs` — 2/2.
- Subsequent narrowly selected regressions passed for streamed chunks, JSON-safe consented export, pytest installation detection, authenticated manual-run source identity and cross-kind ID collisions. Only affected tests were rerun; counts above are unique cases, not a claim that one final combined run occurred.
- `node node_modules/typescript/bin/tsc --noEmit -p apps/web/tsconfig.json` initially found one optional default-value typing error in the new editor; fixed before the build.
- `npm run build` — **PASS**, TypeScript plus both Vite bundles, one invocation. Existing >500 kB bundle warning persists (main JS approximately 578 kB, LAN JS approximately 594 kB).
- `git diff --check` and changed CJS/MJS entry-point syntax checks — **PASS**.
- Read-only runner discovery in this repository returned **[]**. No unsupported installed-framework claim is made.

Tests exercise authorization/scope denial, persistence/restart/corruption, replay/stale authority, derived run transitions, independent retest enforcement, release override/basis expiry, session control, suite mapping, source identity, protected evidence and cleanup, conflict-preserving outbox, scheduler prerequisites/restart, redaction, fixed subprocess adapter behavior, real HTTP fixture faults/cleanup, redacted DNA candidates, and native consent cancellation. OS protection uses test doubles; it is not independent DPAPI validation. The adapter subprocess uses an explicitly labeled fixture, not a real Jest installation.

## 9. Exact milestone file list

Prior Stage 3/4/5 and Product Readiness work was already uncommitted and is excluded unless this milestone also edited that file.

New:

1. `packages/core/testing-lab.mjs`
2. `packages/core/testing-lab.d.mts`
3. `apps/desktop/testing-lab-store.mjs`
4. `apps/desktop/testing-lab-client.mjs`
5. `apps/desktop/testing-lab-controller.cjs`
6. `apps/desktop/testing-lab-runners.mjs`
7. `apps/desktop/testing-lab-vault.mjs`
8. `apps/desktop/testing-lab-worlds.mjs`
9. `apps/desktop/testing-lab.test.mjs`
10. `apps/desktop/testing-lab-tls.test.mjs`
11. `apps/web/src/TestingLab.tsx`
12. `apps/web/src/testing-lab-ui.test.mjs`
13. `docs/test-results/ECHODROP-TESTING-LAB-DELIVERY.md`

Updated:

14. `apps/desktop/remote-ipc.cjs`
15. `apps/desktop/remote-transport.mjs`
16. `apps/desktop/secure-content-ipc.cjs`
17. `apps/desktop/dna-capture-hooks.mjs`
18. `packages/core/project-dna.mjs`
19. `apps/web/src/ProjectDNA.tsx`
20. `apps/web/src/ProjectTransfers.tsx`
21. `apps/web/src/project-tools.mjs`
22. `apps/web/src/ProjectHub.tsx`
23. `docs/test-results/ECHODROP-UI-ENGINEERING-HANDOFF.md`

No dependency was added. No Welcome, Connect/QR/Manual/Chirp implementation, LICENSE or unrelated worktree content was restored/discarded. No commit, push, reset, fetch, force-push or destructive synchronization.

## 10. Completion classification

**IMPLEMENTED AND AUTOMATICALLY VERIFIED:** durable domain workflows; scoped/TLS authorization; manual transitions and independent verification; suite/build/version readiness; audited overrides; conflict-preserving mutation outbox; protected evidence manifest/chunks and cleanup; report/exchange contracts; fixture-world HTTP faults; source-derived DNA events; runner parsing/command/subprocess fixtures, local dependency diagnostics and adapter-version classification; scheduler gating; UI section rendering and domain defaults.

**IMPLEMENTED BUT NOT PHYSICALLY VALIDATED:** Electron-native file/approval dialogs, secureStorage protection, full React interaction journeys, peer evidence download UI, real multi-computer sessions, cancellation/cleanup in packaged Electron, screen-reader/keyboard walkthrough, installed-framework execution on Windows/macOS/Linux.

**PARTIALLY IMPLEMENTED:** hybrid execution (local adapters only, no peer executor); device matrix (observed/imported provenance without verified hardware execution); live rooms (polling, no guaranteed real-time channel); offline work (local host and pending changes, no full offline remote mirror); scheduling (one-shot interactive prompts); evidence capture/sharing (manual host attachments, host-to-peer download, no remote upload/media redaction); Test Worlds (fixed HTTP fixtures only); complete framework/retest integration (manual independent retest; automated suite mapping without automated bug-retest binding); coverage analysis (environment strings and known records, not exhaustive devices/platforms).

**UNSUPPORTED OR BLOCKED:** connected-device app execution without a dedicated authorized executor; native mobile/emulator automation; full desktop-app automation; container/VM isolation without an installed and verified adapter; low-memory/network shaping and destructive fault injection; verified device/global completeness.

**NOT IMPLEMENTED:** automatic screenshots/recording/microphone capture, AI provider integration, recurring unattended scheduler, cloud backend, full Testing Lab backup restore, deployment. Public-marketplace features are deliberately out of product scope, as specified above. GitHub Actions/CI-specific import is deliberately excluded.

## 11. Physical-device and packaging acceptance still required

Validate packaged Electron with real OS protection and dialogs; actual trusted projects using each supported framework/version; cancellation including descendants and interrupted application exit; multi-computer certificate invitation/revocation and evidence download; real web/desktop/mobile manual journeys; media preview/redaction workflow; accessibility, focus, large-report responsiveness and native restore/recovery behavior. No physical-device or packaged-electron result was inferred from Node fixtures.

## 12. Remaining engineering dependencies

1. A dedicated device-local executor with fresh scoped consent, device/build/environment attestation boundaries and cancellation/result contracts before adding connected desktop/mobile execution.
2. Real installed-framework/version execution acceptance, automated retest bindings, source/artifact equivalence and richer verified environment identities.
3. A supported isolation adapter (opt-in installed container/VM/emulator), with actual resource controls and lifecycle recovery; do not relabel HTTP fixtures as those environments.
4. Remote encrypted evidence upload, optional consented capture/media redaction, complete remote-offline workspace reconciliation and portable protected-state recovery.
5. Metadata/audit retention and pagination beyond current explicit capacity bounds; recurring scheduling if a real always-on executor is available.

These are remaining scope, not reasons to describe the delivered implementation as a complete approved Testing Lab.

## 13. Antigravity guidance

Use the current sections and exact target ownership in `TestingLab.tsx` / `ProjectTransfers.tsx`. Recommended visual groups: Studio & reusable assets; Execution & schedules; Rooms & findings; Bugs & evidence; Builds & matrix; Reality & fixture worlds; Release confidence & reports. Preserve the native consent boundaries and original immutable observations. Show source methods (`manual`, `local-runner`, `imported-runner`), declared versus verified environment facts, current versus stale release decisions, and all blocked/unknown states separately. The functional UI uses existing styles; no premium design was attempted.

Stop after this milestone. No unrelated feature work started.
