# EchoDrop Product Readiness v1

Date: 2026-10-27. Bounded functional product integration, completed without adding a backend subsystem or redesigning Welcome/the application shell.

## Delivered

1. A dedicated Project tools navigation section and Overview entry, with a focusable feature directory for existing secure sharing/history, queue, Pulse, Intent, contract/runtime compatibility, environment/dependency Rescue, DNA, Guardian, metadata recovery and device evidence.
2. An explicit context-to-tools journey. Exact local project/context selection is carried by existing navigation history; missing access does not silently select a different scope. Remote connections retain their existing explicit pinned-host workflow.
3. Stage 3/4 inventory presentation: known native coverage/provenance, historical participation, separate browser enrollment evidence, server-derived settlement readiness and immutable observation/audit history. UNKNOWN limitations remain visible.
4. The previously inaccessible `inventory-settle` action, limited to the existing hosted inbound withdrawal verifier. Requests bind the exact observation, source, revision and policy; no evidence is authored by the UI. Unsupported categories stay disabled/UNKNOWN. Exact interrupted-operation retry is retained in component memory; refresh-before-new-request allows recovery after a rejected stale request. Server history is never erased.
5. Inventory operations refresh Guardian evidence. Metadata restore refreshes project registry/header/edit fields and Guardian, while preserving the receipt display and showing refresh errors separately.
6. Corrected stale copy claiming all remote sharing was unavailable. Existing team/permission/enrollment controls and Connect/OmniDrop implementation were reused.

## Confirmed integration problems fixed

- Functional tools were buried below the transfer form on Overview with no project-area destination or feature directory.
- Selected collaboration context had no direct path to its corresponding secure tools; the tools defaulted to their first scope.
- Inventory omitted enrollment, lifecycle provenance, settlement projection and immutable audit, and offered no settlement request control.
- Metadata restore updated backend state while leaving project metadata displayed from the old registry snapshot.
- Remote invitation copy incorrectly said shared files were not enabled.
- The relevant metadata integration test referenced missing on-disk PEM fixtures. It now uses the existing test-only certificate generator; production authorization was not changed.

## Exact files changed in this milestone

Prior uncommitted backend/security work is excluded from this list.

| File | Change |
|---|---|
| `apps/web/src/ProjectHub.tsx` | Project tools/context entries; metadata refresh and current editing values |
| `apps/web/src/ProjectTransfers.tsx` | Feature directory, exact local context selection and recovery callback |
| `apps/web/src/project-tools.mjs` | Feature anchors and exact local scope lookup |
| `apps/web/src/project-tools.d.mts` | Type declarations |
| `apps/web/src/navigation.mjs` | Tools section/context history validation |
| `apps/web/src/navigation.d.mts` | Tools route type |
| `apps/web/src/navigation.test.mjs` | Context/tools Back/Forward/reload behavior |
| `apps/web/src/DependencyInventory.tsx` | Lifecycle/browser/readiness/audit rendering and authorized verification UI |
| `apps/web/src/inventory-ui.mjs` | Strict view validation, current observation eligibility and request construction |
| `apps/web/src/inventory-ui.d.mts` | Type declarations |
| `apps/web/src/ContinuityGuardian.tsx` | Evidence refresh callbacks and accessible feature targets |
| `apps/web/src/RecoveryFoundation.tsx` | Post-restore refresh, receipt preservation and refresh-error handling |
| `apps/web/src/RemoteCollaboration.tsx` | Correct sharing availability guidance |
| `apps/web/src/product-readiness.test.mjs` | Scope/request/presentation tests, real component server rendering |
| `apps/desktop/engineering-integration.test.mjs` | Replace unavailable PEM fixtures with existing ephemeral credentials |
| `docs/test-results/ECHODROP-UI-ENGINEERING-HANDOFF.md` | Current journeys, route/component/contract map and Antigravity handoff |
| `docs/test-results/product-readiness-v1.md` | This milestone record |

## Validation

| Check | Result |
|---|---|
| `node --test apps/web/src/navigation.test.mjs apps/web/src/product-readiness.test.mjs apps/desktop/dependency-inventory.test.mjs apps/desktop/engineering-integration.test.mjs` | Initial executable run: 52/53 PASS; one missing legacy PEM fixture |
| `node --test apps/web/src/product-readiness.test.mjs apps/desktop/engineering-integration.test.mjs` after fixture correction | 11/11 PASS; final coverage across the two runs: **53 unique tests PASS**, zero outstanding failures |
| `npm run build` (one production invocation) | PASS: TypeScript and both Vite bundles; existing >500 kB bundle warning |
| `git diff --check` | PASS |

The first sandbox attempt encountered existing Windows temporary atomic-rename EPERM; executable storage tests used approved escalation. No full-suite execution and no unchanged physical Connect/OmniDrop regression repetition. The UI rendering test uses the existing build-time SHA-256 export adapter, without changing transfer hashing.

Verified automated boundaries: exact local scope selection; history restoration; settlement references without client proof; stale authority/expiry/revoked-device/unsupported-category action blocking; cross-scope and forged source rejection; retained superseded audit; legacy/corrupt evidence handling; actual rendered feature names and browser UNKNOWN messaging. Existing integration tests verify real pinned TLS, trusted IPC, authoritative host storage verification, replay/restart, invalidation and metadata restoration boundaries.

## Limits and next work

This is a working functional slice, not full product release certification. Runtime/contract/Rescue/Pulse/DNA tools are newly discoverable but their existing capabilities were not expanded. No automatic environment repair or Testing Lab was introduced. Remote endpoints are deliberately reconnected after leaving/remounting tools; current local scope survives navigation reload. Project tool drafts/transfers are not guaranteed to remain mounted when leaving their section. Inventory freshness is revalidated on explicit refresh; it is not a live device monitor. Interrupted verification IDs are not persisted by the renderer across restart; the host audit remains durable and can be refreshed.

Browser cache/files/OS inventory, recipient caches, source queue settlement, saved/external copies, full recovery, exhaustive enumeration and decommission completion remain UNKNOWN/BLOCKED. Handover execution is disabled. No extra settlement capability is claimed. Metadata restoration remains owner-confirmed and limited to supported fields.

No manual browser interaction, packaged Electron, native DPAPI, physical-device, screen-reader or native-dialog verification was performed in this milestone. Next product step: Antigravity can group and polish these real screens using the updated handoff, followed by a bounded packaged-desktop acceptance walkthrough of these journeys. Do not extend advanced settlement without its missing trustworthy evidence mechanism.

Welcome, Connect and legacy file-sharing source files, LICENSE and prior worktree changes were preserved. No dependency added, commit, push, fetch, reset or destructive Git operation. Stop after Product Readiness v1.
