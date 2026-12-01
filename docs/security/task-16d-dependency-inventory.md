# Task 16D Stage 1: authenticated device observations

This stage implements real TLS publication and durable host inspection of a collaborator's scoped dependency observations. It does not establish complete device enumeration or make recovery/handover READY.

## Working workflow

1. Use existing explicit certificate trust, accepted project/context invitations and the host's existing TLS listener. Device pairing alone grants no scope access. Browser/HTTPS enrollment is not an mTLS inventory participant in this stage.
2. On the collaborator desktop, choose the authenticated remote project/context in the existing workspace and select **Collect this device & publish to host** in Guardian. The local project administrator must still have a valid protected identity. No renderer-supplied report, count, actor or filesystem path is accepted.
3. The host issues a protected, single-use, two-minute challenge over existing TLS 1.3 with mutual certificates and exact fingerprint pins. It binds nonce, host/source fingerprints, host-bound participant ID, project/context, current authority revision and role. Accepted contributor access is required; guests, device approval alone and unaccepted invitations cannot publish.
4. The source desktop main process reads matching local queue records. It obtains scoped transfer metadata from the host over TLS and uses that binding to inspect local receive manifests and protected save receipts. It publishes redacted facts and explicit UNKNOWN categories over the same transport.
5. The host checks the challenge, current authority, scope, source identity, generation time and strict report schema. Consuming the challenge and saving the report share an atomic protected write. Duplicate submission is rejected; an interrupted acknowledgement requires a fresh collection/challenge.
6. Scope administrators select **Refresh received reports** to inspect each enumerable participant/device. This reads durable reports; it does not remotely wake devices or force their owners to scan private storage. Publication is explicitly initiated on the source desktop. Offline sources become missing/stale, never implicitly clear.

The project authority remains on its hosting desktop. Remote queues can reference that project's ID from a different local project registry. The publisher therefore uses the existing accepted remote grant and host challenge, rather than inventing local membership for the hosted project. Source participant IDs are the host's existing certificate-bound roster IDs, not arbitrary source assertions.

## Observed coverage

| Category | Authoritative evidence | Interpretation |
|---|---|---|
| Outbound queue | Protected queue index; exact remote host fingerprint/project/context; each local project association reauthorized | Pending jobs, withdrawal pending, terminal retention records |
| Inbound deliveries/cache | Host-authorized content listing plus matching local receive manifests | Pending inbound delivery, incomplete download, completed cache record and matching size |
| Save receipts | Existing protected receipt bound to host-scoped content ID/hash | Claimed/incomplete save or recorded save; no destination read/disclosure |
| Participation | Host's current accepted invitation, membership and role, bound to its authority revision | Exact participation in this project or context; current role changes invalidate reports |

Inventory reads do not run transfer-engine recovery/cleanup or inspect destination contents. A completed cache or save record is historical lifecycle evidence, not a new full-file integrity check or proof that a saved file still exists. Missing/corrupt/legacy source records and overflow produce UNKNOWN coverage. A missing cache for an outstanding incoming host delivery remains a pending inbound fact. Incomplete save claims remain conservative blockers even if publication completed before its acknowledgement.

Queue metadata spans local project aliases only where the target fingerprint and exact remote project/context match. Records for other hosts/projects/contexts are excluded. Report facts contain only validated IDs, category and enumerated lifecycle state. Paths, filenames, descriptions, raw payloads, keys, credentials and IP addresses are not part of reports.

Always unsupported: external services/access dependencies, comprehensive device enumeration, unmapped or legacy receive caches, unrecorded saved copies and other contexts. The list of scoped certificate-bound roster participants is a useful partial directory, not proof that every actual device is known. Pairing registries, browser sessions and offline/unregistered installations do not establish a complete hardware inventory.

## Freshness, persistence and limitations

- Evidence schema/version 1; at most 100 facts per report, strict 64 KiB report limit, at most 100 durable reports and 256 pending challenges. One latest report per source fingerprint/project/context is retained. Capacity failure preserves existing evidence; no silent dropping of active obligations or automatic remote cleanup.
- The protected host index uses the existing atomic writer. Restart validates every challenge/report. Corrupt or inaccessible indexes fail closed and are preserved. No evidence is placed on legacy HTTP routes.
- Generation time allows at most 30 seconds of clock skew. Report age and host receipt age must both remain below five minutes. Replays, expired challenges, wrong scope/identity and authority changes are rejected. A new challenge supersedes an interrupted challenge for that same device/scope.
- Collection is a bounded observation across stores, not an atomic distributed snapshot. Work can change after collection. Device status is evaluated when inspected; there is no background freshness or live-presence claim.
- `OBSERVED` means covered categories were read, `PARTIAL` means some categories are UNKNOWN, `BLOCKED` means observed pending work, and `MISSING`/`STALE`/`REVOKED` withhold usable report contents. None means globally clear.
- TLS authenticates the submitting trusted desktop and protects the exchange. It does not remotely attest an uncompromised OS or prove the honesty/completeness of a modified peer application. The normal desktop collection path derives facts from stores and accepts no renderer declarations. Host validation never treats a peer's empty report as global clearance.

Guardian incorporates report identity/content/status into its source guard. New or stale reports invalidate affected plan/consent bindings on refresh. Pending work on the departing participant's device adds a BLOCKED execution-readiness check; other cases remain UNKNOWN. Recovery remains UNKNOWN and existing other-device/external dependency blockers remain in force. No ownership, membership, credential, filesystem cleanup or handover execution operation is added.

## Validation and Stage 2 boundaries

Focused tests use independent real TLS identities, authoritative queues/content caches, interrupted verified saves, explicit accepted invitations and protected-storage test doubles. They cover partial inventories, missing devices, freshness, replay, role/certificate changes, restart, corruption, scope isolation, redaction, native IPC wiring and Guardian source guards. Adjacent Guardian and TLS/transfer regressions are run separately.

Stage 2 still needs an authorized complete-device inventory model (including multiple installations/browser devices and decommissioning), source-initiated versus host-requested refresh policy, bounded coverage of unmapped legacy caches and all protected contexts, and independently verifiable remote dependency completeness. Full recovery remains a separate prerequisite. Physical two-device/offline behavior, certificate onboarding, packaged Electron and independent Windows DPAPI verification remain release gates. No cross-device completeness or handover execution is implemented by this stage.

## Stage 2: durable known-device coverage (bounded backend milestone)

The protected inventory index now stores a version-2 known-participation roster. Sources are existing certificate-to-principal bindings with project/context membership records, and previously authenticated scoped inventory receipts. Device pairing or browser enrollment alone never grants project participation. No client supplies roster entries or coverage counts.

Records retain exact scope, fingerprint, principal, provenance, first host observation and last authenticated report receipt. Observation timestamps are not live presence. A certificate/principal reassignment conflicts with retained evidence and fails closed rather than silently rebinding history. Membership removal, certificate revocation or disappearance from current authority retains the historical device and withholds its report. A current authorized binding without a report is MISSING; authority/project revision changes or expired observations are STALE. Current reports remain OBSERVED, PARTIAL or BLOCKED according to their source facts.

`inventory-list` (existing authenticated TLS and trusted desktop IPC) now returns per-device provenance/participation and a server-derived `coverage` object: known devices, current reports, missing, stale, revoked, blocked and partial counts. Counts refer only to this exact known scope. `globalCompleteness`, `browserCoverage` and `unregisteredCoverage` remain UNKNOWN, even for zero devices or all current reports. The existing Guardian inventory read and evidence guard include these durable device observations; no execution readiness PASS is introduced. Full recovery remains UNKNOWN and execution remains disabled.

The same protected atomic file stores reports, consumed challenges and the roster. Existing version-1 records migrate additively on the next roster-changing read/publication. Historic receipt provenance survives migration; no migration creates a fresh report. Capacity is 1,000 known scope/device bindings globally, 100 per scope; overflow fails closed, without eviction of historical responsibilities. Corrupt entries and identity conflicts preserve the original file. Current ACLs are checked on every inspection and publication. Other projects/contexts are never merged.

Supported coverage is intentionally limited to observed certificate-bound collaboration participants. Enrollment registries do not establish context membership, and browser credentials are not inventory mTLS identities. Browser-only, never-observed, unregistered, unknown installations, external services and unrecorded copies cannot be cleared by this API. There is no exhaustive device discovery, remote wake-up, hardware attestation, automatic decommissioning or proof of dependency completeness. Next backend dependency: an explicitly authorized scoped enrollment/decommissioning linkage and supported browser inventory evidence, followed by an independently justified completeness policy. Full recovery remains separate.

Tests use the existing ephemeral certificate generator rather than absent on-disk PEM fixtures. Physical devices, certificate onboarding, packaged Electron and independent native DPAPI remain unverified release gates.

Stage 2 validation: inventory/TLS/Guardian/IPC tests PASS 16/16 (including four new coverage tests); adjacent secure-collaboration authority tests PASS 11/11; `npm run build` PASS (TypeScript and both Vite bundles; existing >500 kB bundle warning). Initial attempts were blocked by sandbox atomic-rename EPERM and then absent legacy PEM fixtures; the final run used the existing ephemeral certificate helper and passed outside the sandbox. No UI, membership mutation, commit, push or LICENSE change was made.

## Stage 3: authorized lifecycle and browser enrollment evidence

This bounded milestone links the existing protected native pairing and browser enrollment registries to Inventory and Guardian. It does not implement decommission completion, exhaustive inventory, recovery or handover execution. Inspection found **no existing decommission-completion authority or evidence producer**. Revocation cannot substitute for one: all device/enrollment views explicitly retain `decommission: UNKNOWN`, and decommission commands/assertions are rejected.

### Durable linkage and authority

- The desktop composition supplies internal source readers to the inventory store. Source records are reconciled on an authorized inventory read; no renderer or remote caller can submit lifecycle records or coverage counts. Native records enter this projection only after successful acceptance (`lastSeen` exists), including revocation that happened before the first inventory read. Browser records include pending/approved/terminal states, with UNKNOWN participation where no accepted key observation exists.
- The existing native pairing invitation ID, exact project/context, pinned certificate and host-bound principal join the known-device roster with `authorized-enrollment` provenance. A pairing without accepted collaboration membership remains unusable for reports: its native inventory status is `REVOKED` (no current contributor authority), even when its separate enrollment status is `accepted`. This is not a claim that pairing itself was revoked. Subsequent accepted scope membership permits collection without replacing the historical identity or first observation.
- The protected inventory envelope now supports an inner version 3, retaining version 1/2 migrations, reports, consumed challenges, native roster and a separate scoped enrollment history. Existing source registries remain the lifecycle authorities. Duplicate source observations are idempotent. Fingerprint rebinding, time regression, revoked-to-active or accepted-to-pending regression fail closed. Missing sources retain historical rows with UNKNOWN participation. Bounds are 1,000 enrollment rows globally and 100 per exact scope, in addition to existing native/report limits; there is no eviction on overflow.
- The lock order is inventory → native pairing → browser enrollment → collaboration. Lifecycle source locks are held through inventory's current authority transaction and protected write. Native revocation also uses the existing certificate authority; old challenges/reports cannot publish after invalidation. Source corruption fails closed and preserves original files. This is reconciliation of latest durable source state, not an exhaustive intermediate-event ledger or a cross-process transaction system.
- Both enrollment approval paths now bind the current project/scope evidence revision. Acceptance after a revision change or an old approval without that binding requires explicit fingerprint reapproval. Reapproval uses the existing approval action; no UI redesign was made. Protected local-owner and native certificate pin invariants remain unchanged.

### Browser capabilities actually found

The existing join page already stores a non-extractable P-256 signing key in origin-specific IndexedDB. HTTPS enrollment verifies challenge signatures, compares the full fingerprint on the host, and requires acceptance after host approval. This milestone does not add a browser identity mechanism. Storage loss, browser profile changes, other origins and unregistered installations cannot be correlated to hardware or enumerated.

The browser has enrollment/status/reconnect endpoints only. It has **no project collaboration principal, mTLS inventory identity, context grant, content inventory, arbitrary-file access, cache/secret inspection or OS inspection**. Consequently browser rows stay in the separate `enrollments` projection; they do not inflate `coverage.known` or `currentReports`, which describe native certificate-bound inventory devices. `browserCoverage`, `globalCompleteness` and `unregisteredCoverage` remain UNKNOWN.

The only positive browser evidence is an accepted key's host-recorded `lastSeen` from signed complete/reconnect, bound to the current host project evidence revision. `participationEvidence: OBSERVED` means precisely that observation; after five minutes, clock regression or authority revision changes it becomes STALE. Pending/approved/denied/expired states, legacy observations without revision bindings, and missing source records remain UNKNOWN; revoked records are REVOKED while their source is available. A legacy accepted key can produce fresh evidence through the existing signed reconnect. No browser-provided inventory report is accepted. Names, public keys, invitations, tokens, network endpoints and file data are absent from the inventory projection.

### Guardian and unresolved dependencies

Native device views expose a conservative `unresolvedDependencies` bit derived from retained authenticated pending facts. Staleness, membership removal or revocation withholds usable report contents but does not erase previously observed pending dependencies. Guardian continues to mark the departing participant's device inventory BLOCKED in that case; absence of such a bit is not proof of clearance. A new, currently authorized report can replace the prior observation; there is no independently attested dependency settlement or decommission certificate.

Guardian's source guard includes enrollment records and their evidence classifications, as well as native lifecycle/dependency fields. Browser revocation, new observations and freshness changes invalidate affected plans/consent on refresh. Browser inventory remains UNKNOWN, full recovery remains UNKNOWN, and `executionAvailable` remains false. The overall source collection is still a bounded observation, not a distributed atomic snapshot or live presence monitor.

Next genuine dependency: define and implement an authorized, exact-scope dependency-resolution/decommission evidence producer and verification policy. It must preserve unresolved responsibilities and distinguish administrative retirement from verified settlement; an administrator checkbox or revoked key is insufficient. Independently justified device completeness and full recovery remain separate prerequisites.

Stage 3 validation and exact changed-file inventory are recorded in `docs/test-results/task-16d-stage3.md`. No dependencies, UI changes, ownership transfer, remote deletion, credential recovery, handover execution or Git history changes were introduced.

## Stage 4: scoped settlement of a hosted delivery obligation

**Verified capability:** policy `host-delivery-withdrawal-v1` can establish that the exact host-managed payload associated with an authenticated `inbound-deliveries / inbound-pending` observation has been withdrawn and is absent from the host's managed payload locations. It settles only the obligation to continue offering that hosted delivery. It is not evidence that a recipient cache, saved file, source queue, secret or external copy was removed or migrated. No decommission COMPLETE or execution-ready state is available.

### Immutable observations and settlement states

The protected inventory index now uses inner version 4. Every accepted report fact is captured with a server-generated observation ID and SHA-256 digest over its immutable scope, device/principal/host identity, authority revision, report nonce/digest, host receipt/source generation times, fact, legacy marker and optional host transfer binding. Reports may still be replaced as the current device snapshot; their dependency observations are not removed. Current report facts must have matching audit observations on load and save.

Audit events are appended, never edited: `OBSERVED`, `UNRESOLVED`, `SETTLEMENT_PROPOSED`, `EVIDENCE_VERIFIED`, `SETTLED`, `INVALIDATED`, and `UNKNOWN`. `INVALIDATED` covers disputed evidence and superseded/invalid authority; no unsupported dispute-resolution workflow was added. A settlement request performs proposal, verification and its final outcome in one protected atomic write, preserving each transition in history. UNKNOWN outcomes retain the dependency as unresolved for readiness.

The dependency identity is exact scope + source fingerprint + content/job ID + dependency kind. Hosted delivery and device cache are distinct obligations even when they share a transfer ID. A newer explicit observation of the same obligation invalidates the earlier current observation, which remains in the audit, and becomes the current obligation. Empty reports and omitted facts never erase an obligation. Previously nonblocking retained-cache/save/queue facts are now also explicit known dependencies with unsupported verification, rather than evidence of cleanup.

Versions 1–3 migrate retained facts as legacy observations with no verification binding. Legacy observations cannot acquire fabricated historical proof: settlement returns UNKNOWN. A new authenticated observation is required for the supported verifier. Corrupt observations, missing current-report audit rows, invalid transitions, missing operation references or binding/digest mismatches fail closed and preserve the original file. Bounds are 1,000 observations and 1,000 operation receipts globally, 100 historical observations per scope, 50 events per observation and an 8 MiB serialized inventory budget. Capacity failure blocks further mutation; no historical evidence is evicted. Existing transport response limits also remain enforced.

### Trusted verification, not administrative approval

The new verifier is an internal, read-only method on the existing secure content store. Inventory invokes it under the same collaboration authority transaction used by content mutations. It never invokes transfer recovery, cleanup, cancellation or deletion.

At original report receipt it captures an opaque binding to the exact host transfer ID, scope, sender, recipient, payload digest/size and creation time. The recipient must be the observed source principal. At settlement it rereads that exact record and requires:

1. The original transfer binding still matches; missing or changed records cannot prove withdrawal.
2. The authoritative record is cancelled with completed purge recorded.
3. Safe-directory checks pass and the managed payload, payload metadata and transfer staging directory are actually absent. A tombstone or purge flag alone is insufficient. An absence-only check without the matching tombstone is also insufficient.

Paths are derived exclusively from the fixed content store root and validated transfer UUID. No caller path is accepted or exported. Unsafe/symlinked storage, unreadable state or partial cleanup yields UNKNOWN/UNRESOLVED. A Delivered/Applied acknowledgement is never accepted as deletion or migration proof. The existing separately authorized cancel/archive workflow may perform its normal cleanup; requesting settlement does not invoke it.

Other dependency kinds, browser evidence and records without a valid original host binding cannot be automatically verified by this policy. They remain UNKNOWN/UNRESOLVED. A verified hosted-delivery withdrawal cannot settle a separate cache or save obligation for the same transfer.

### Minimal API / IPC contract

`inventory-list` now returns `dependencies` (redacted immutable observations plus append-only history) and `devices[].settlement` (server-derived readiness). Its existing exact-scope administrator authorization remains required.

The single new action is `inventory-settle`. The authenticated TLS request is:

```json
{
  "version": 1,
  "action": "inventory-settle",
  "projectId": "<project UUID>",
  "contextId": "<optional context UUID>",
  "operation": {
    "id": "<new operation UUID>",
    "observationId": "<ID returned by inventory-list>",
    "observationDigest": "<immutable observation digest>",
    "sourceFingerprint": "<native certificate pin from the observation>",
    "authorityRevision": "<observation authority revision>",
    "policyVersion": "host-delivery-withdrawal-v1"
  }
}
```

Omit `contextId` for project scope. The trusted renderer uses the existing `secureContent.run(localProjectId, 'inventory-settle', {target, operation})` IPC pattern; preload remains unchanged. The response is the validated current inventory view. The backend accepts references only, never a client verification result, path, actor, approval flag, count or evidence body.

The actor must currently administer the exact scope. Source certificate/principal eligibility, a fresh current device report, host identity, exact observation, policy and current authority revision are checked under the authority lock. Member/guest requests, forged identities, cross-scope references and stale revisions are rejected. An exact operation retry by the same actor is idempotent and returns the **current** assessment; it never resurrects an invalidated settlement. Reusing an operation ID with different bindings is rejected. After a failed verification or later invalidation, a new operation ID is required to request a new attempt. Authority changes require a new authenticated dependency observation under the new revision; old history is not silently rebound.

### Readiness and invalidation

`devices[].settlement` distinguishes known dependency counts, verified-settled/unresolved/unsupported/invalidated counts, `knownDependencies` (`VERIFIED_SETTLED`, `UNRESOLVED`, or `UNKNOWN`) and current/missing/stale/revoked device evidence. Zero known dependencies is UNKNOWN, not verified settlement. `exhaustiveCompleteness`, `unsupportedVerification` and `decommission` remain UNKNOWN. Assessment status is BLOCKED for known unresolved obligations or missing/stale/revoked evidence, otherwise UNKNOWN; it can never return READY or COMPLETE.

Raw reports retain their original status and facts, so an original pending report can still say BLOCKED while its separate hosted-delivery obligation has verified settlement. Consumers must use the server-derived settlement projection for known dependency resolution. They must not rewrite the original report or interpret settlement as complete device cleanup. Browser inventory remains UNKNOWN and separate from native dependencies.

Every authorized refresh rechecks active settled obligations against current authority, device report freshness and the actual host verifier. Revocation, scope revision changes, stale/missing reports, changed transfer bindings, reappearing payloads, inaccessible proof or a new conflicting observation invalidates current settlement and reopens its blocker without removing the original verification event. Invalidations persist even when a following stale settlement request is rejected. Guardian includes the audit/assessment in its source guard and uses derived unresolved status; a supported settlement can remove that specific device-dependency blocker but never the completeness/recovery UNKNOWN checks or the execution-disabled boundary.

### Limits and next backend dependency

The verification is an application-authoritative snapshot of managed host storage. It is not a remote OS attestation, secure-erasure certificate, proof of absence outside those paths, or distributed atomic snapshot. Full protected-file rollback by an actor controlling the host OS account is not independently detectable; append-only behavior and digest/transition checks are enforced by this application, not an external transparency log. Audit capacity/retention and UI rendering remain bounded future work.

Next genuine backend dependency: a policy-specific, independently verifiable recipient-side cache/save or source-queue settlement mechanism, including safe reauthorization of historical obligations after authority changes. It must keep local cleanup, transfer withdrawal, verified migration and external-copy completeness as separate claims. Device completeness, full recovery and any decommission-completion policy remain separate prerequisites. Stage 4 does not add wipe, arbitrary deletion, secret migration, credential recovery, ownership transfer, UI redesign or handover execution.

Validation and exact Stage 4 changed files: `docs/test-results/task-16d-stage4.md`.

## Stage 5 feasibility decision: no additional verification policy

The recipient-cache, source-queue and saved-file audit found durable local identities and useful local inspection/cleanup mechanisms, but no independent host-verifiable proof of settlement for those peer-owned stores. In particular, a queue may remain Applied after local purge failure; a recipient cleanup success is not a durable host-verifiable certificate; and a save receipt does not inspect current destination contents. A host transfer tombstone or acknowledgement cannot establish absence of peer-local bytes.

Pinned TLS and nonce-bound reports authenticate the submitting device, not the truth of its storage claims or the provenance of the inspecting code. No peer assertion was promoted into verified settlement. The existing host content verifier and `host-delivery-withdrawal-v1` policy remain unchanged; cache/queue/save obligations remain UNKNOWN/BLOCKED, decommissioning remains UNKNOWN and handover execution remains disabled.

Stage 5 stops at its explicitly permitted feasibility gate. The next prerequisite is a defensible remote-device evidence trust boundary and independently verifiable inspection mechanism, with the source queue the strongest future candidate. A local-only inspection must remain labeled local evidence until that gap is closed. Candidate comparison, exact sources, regression results and changed files are recorded in `docs/test-results/task-16d-stage5.md`.
