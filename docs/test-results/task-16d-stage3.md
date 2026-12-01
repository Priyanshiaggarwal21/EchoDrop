# Task 16D Stage 3 — Authorized lifecycle and browser evidence

Date: 2026-10-27 (Asia/Calcutta). Bounded backend milestone; no execution capability enabled.

## Implemented and verified

- Existing accepted native pairings reconcile into the durable exact-scope certificate/principal roster, including after restart and before any prior inventory read. Pairing does not grant collaboration access. Identity/provenance/history survive membership changes and revocation.
- Native and browser approvals bind current authority revisions. Stale approvals require explicit fingerprint reapproval; duplicate acceptance, signed-proof replay, revoked reconnect and stale report publication are rejected.
- Browser enrollment rows expose only host-recorded enrollment state and signed accepted-key observations. Freshness and authority changes yield STALE; legacy/unavailable/unsupported evidence stays UNKNOWN. Browser rows have no principal binding, context participation or native inventory capability.
- Protected version 3 inventory storage migrates version 1/2 records, retains missing source history, and rejects rebinding, rollback, corrupt records and invented decommission completion. Reconciliation is idempotent and bounded; sources remain authoritative.
- Retained native pending dependencies remain BLOCKED in Guardian after staleness/revocation. Enrollment changes participate in Guardian source guards. Report contents are withheld after authority invalidation. Recovery/completeness remain UNKNOWN and execution remains unavailable.
- Focused tests verify scoped authorization, current pinned-TLS paths, proof/nonce replay rejection, protected-storage persistence/corruption behavior, redaction, browser limitations, source disappearance, authority changes, Guardian behavior and trusted IPC rejection. Protection uses test doubles; this is not native DPAPI attestation.

## Validation

| Command | Result |
|---|---|
| `node --test apps/desktop/dependency-inventory.test.mjs apps/desktop/browser-enrollment.test.mjs apps/desktop/device-pairing.test.mjs apps/desktop/guardian.test.mjs` | PASS 49/49 |
| `node --test apps/desktop/secure-collaboration.test.mjs` | PASS 11/11 — one adjacent security regression |
| `npm run build` | PASS — TypeScript and both Vite bundles; existing >500 kB chunk warning |

The initial sandbox run was blocked by temporary-file atomic-rename EPERM. Tests then ran with approved escalation. The first executable focused run passed 44/48: two new assertions were corrected to respect TLS error redaction and the explicit UNKNOWN category names; the Guardian TLS test was changed from missing on-disk PEM fixtures to the existing ephemeral certificate helper. One inventory case failed once with the transport's generic denial, then passed both its isolated retry and the final focused run; test-side host error diagnostics now retain the actual cause for future failures. No production transport error disclosure was added. The final run includes eight new lifecycle tests. No full-suite runs were performed.

## Changed files in this milestone

The pre-existing uncommitted Stage 2 work in inventory/core/tests/docs and the untracked native roster module was preserved and extended.

| File | Change |
|---|---|
| `apps/desktop/inventory-lifecycle.mjs` | New protected enrollment roster validation/reconciliation |
| `packages/core/inventory-lifecycle.mjs` | New strict enrollment projection schema and evidence classification |
| `apps/desktop/inventory-roster.mjs` | Accepted-enrollment provenance in existing native roster |
| `apps/desktop/dependency-inventory.mjs` | Version 3 migration, source locks/linkage, lifecycle projection and retained blockers |
| `packages/core/dependency-inventory.mjs` | Validate lifecycle fields and separate enrollment evidence |
| `apps/desktop/collaboration-store.mjs` | Internal authoritative certificate/principal bindings |
| `apps/desktop/device-pairing.mjs` | Locked source projection and authority-bound approval/acceptance |
| `apps/desktop/browser-enrollment.mjs` | Locked source projection, approval revisions and signed observation revisions |
| `apps/desktop/browser-enrollment-ipc.cjs` | Current protected authority revision and internal source reader |
| `apps/desktop/remote-ipc.cjs` | Wire actual native/browser source instances into Inventory |
| `apps/desktop/guardian-store.mjs` | Enrollment evidence in the source guard |
| `apps/desktop/guardian-readiness.mjs` | Retain BLOCKED classification for unresolved historical facts |
| `apps/desktop/dependency-inventory.test.mjs` | Lifecycle integration tests and conservative stale-blocker expectation |
| `apps/desktop/browser-enrollment.test.mjs` | Authorizer fixture supplies required authority revision |
| `apps/desktop/guardian.test.mjs` | Existing ephemeral TLS helper replaces missing PEM fixtures |
| `docs/security/task-16d-dependency-inventory.md` | Detailed Stage 3 guarantees and boundaries |
| `docs/test-results/ECHODROP-UI-ENGINEERING-HANDOFF.md` | Backend semantics addendum; no UI implementation |
| `docs/test-results/task-16d-stage3.md` | This validation/delivery record |

## Remaining UNKNOWN and next dependency

No existing decommission completion producer was found; none was invented. Every decommission assertion remains UNKNOWN, and unsupported completion commands are rejected. Next: an authorized exact-scope dependency settlement/decommission evidence workflow and verification policy, preserving outstanding responsibilities until independently justified resolution.

Exhaustive device/browser/unregistered coverage, full recovery, physical-device behavior, independent Windows DPAPI, packaged Electron and host-requested collection remain UNKNOWN/unverified. Browser origin/profile storage may disappear; there is no cross-profile or physical-device correlation. Sources are latest durable observations, not an exhaustive event ledger; collection is not a distributed atomic snapshot. The existing UI does not render the new enrollment projection. No ownership transfer, remote deletion, credential recovery, new dependencies or handover execution were added.

## Git safety

Local `main` and cached `origin/main` were `e186ec748c00c27180b88d2903cc9ea617471ebd`. Read-only `git ls-remote` showed actual remote `main` at `2986ccd24e2af373ef86fc6efb41ef71eaa151be`, confirming the cached remote ref is stale. Remote ancestry/content was not fetched. The user's reported remote LICENSE deletion was respected: local LICENSE was not edited or restored, and no fetch, commit, push, reset, force-push or discard was performed.
