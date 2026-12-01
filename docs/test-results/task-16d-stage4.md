# Task 16D Stage 4 — secure settlement and decommissioning readiness evidence

Date: 2026-10-27 (Asia/Calcutta). One bounded backend vertical slice. No handover or decommission execution.

## What this actually establishes

**Yes: a verified settlement capability now exists**, limited to a particular authenticated pending hosted inbound-delivery obligation. Policy `host-delivery-withdrawal-v1` independently checks the original host transfer binding, cancelled/purged record and actual absence of its managed payload, metadata and staging directory. It performs no cleanup. Recipient acknowledgements, administrator approval, purge flags or absence without a matching tombstone cannot establish settlement.

This does **not** verify removal/migration of recipient caches, saved files, source queues, secrets or external copies. Browser inventory, exhaustive device completeness, decommission completion and recovery remain UNKNOWN. `executionAvailable` remains false.

## Implemented behavior

- Version 4 protected inventory retains immutable observation identities/digests and an append-only redacted audit. Explicit states cover observed, unresolved, proposed settlement, verified evidence, settled, invalidated and UNKNOWN outcomes. Accepted report replacement cannot erase historical obligations; all reported facts, including retained copies, are tracked conservatively.
- `inventory-settle` requires current scope administration, exact observation/device/scope/revision/policy binding, an operation UUID and fresh source authority. It supplies verification internally. Exact retries are idempotent; mismatched ID reuse, forged evidence/identity, unsupported policy and cross-scope/stale-authority requests are rejected.
- Proposal, verifier result and receipt commit atomically. Restart validates observation digests, transitions, operation references and current report/audit coverage. Legacy v1–v3 facts migrate without fabricated verification bindings. Capacity or corruption fails closed without eviction/replacement of evidence.
- Per-device readiness distinguishes known verified/unresolved/unsupported/invalidated dependencies and current/missing/stale/revoked reports. Zero observations and exhaustive completeness remain UNKNOWN. No READY/COMPLETE state exists.
- Read-time verification detects invalidation and preserves prior verified history. New conflicting observations reopen obligations; empty reports cannot clear them. Guardian includes audit/assessment evidence in its guard and removes only a specifically verified obligation's blocker.
- Existing TLS and trusted IPC patterns expose the new operation; no UI or preload API redesign. The existing content store has one internal read-only verification method, invoked under its shared collaboration authority lock.
- Fixed an existing challenge-clock race: issuance and expiry now derive from the same timestamp, rather than sometimes differing by TTL plus one millisecond.

## Validation

| Command / check | Result |
|---|---|
| `node --test apps/desktop/dependency-inventory.test.mjs apps/desktop/guardian.test.mjs` | PASS 48/48 |
| `node --test apps/desktop/secure-collaboration.test.mjs` | PASS 11/11 — one adjacent security regression |
| `npm run build` | PASS — TypeScript and both Vite bundles; existing >500 kB chunk warning |
| Syntax checks for changed entry points; `git diff --check` | PASS |

The first focused run passed 46/47. Its failure exposed the pre-existing two-clock-sample challenge race; this was fixed and covered with a deterministic incrementing-clock test. The final focused run includes eight settlement integration tests plus that clock regression and passes 48/48. Tests used approved execution outside the sandbox because temporary atomic renames are known to fail inside it. No full-suite run was performed; one adjacent regression and one build were run.

Verified by tests: actual host payload presence/absence, partial purge and altered transfer binding; rejection of acknowledgement-only settlement; immutable audit retention/restart/idempotency; nonce/operation replay and stale policy/authority/device/scope rejection; TLS manager/member and trusted IPC boundaries; unsupported queue/cache/save evidence; empty-report non-clearance; new-conflict invalidation; exact context isolation; stale/revoked evidence and Guardian behavior; legacy/corrupt/missing audit fail-closed behavior; and authority serialization through verification/persistence. OS protection uses existing test doubles, not independent native DPAPI verification.

## Exact files changed for Stage 4

Stage 2/3 work was already uncommitted when this milestone began. The following list is the Stage 4 delta, not the entire current Git diff.

| File | Stage 4 change |
|---|---|
| `apps/desktop/dependency-settlement.mjs` | New observation/audit journal, verification policy execution, idempotency and invalidation |
| `packages/core/dependency-settlement.mjs` | New strict request/audit schemas and server-derived readiness model |
| `apps/desktop/dependency-inventory.mjs` | Version 4 storage/migration; capture, settlement action, invalidation, projection; challenge clock fix |
| `packages/core/dependency-inventory.mjs` | Validate settlement-aware Inventory views |
| `apps/desktop/secure-content-store.mjs` | Internal read-only exact host-binding and payload-absence verifier |
| `apps/desktop/secure-content-ipc.cjs` | Minimal scoped settlement request dispatch and strict client-field rejection |
| `apps/desktop/remote-ipc.cjs` | Supply the real hosted-content verifier to Inventory |
| `apps/desktop/guardian-store.mjs` | Include immutable dependency audit in the source guard |
| `apps/desktop/guardian-readiness.mjs` | Prefer server-derived unresolved status over original report facts |
| `apps/desktop/dependency-inventory.test.mjs` | Eight settlement tests, clock regression, verifier fixture and legacy-migration updates |
| `docs/security/task-16d-dependency-inventory.md` | Policy, guarantees, request contract, states, migration and limitations |
| `docs/test-results/ECHODROP-UI-ENGINEERING-HANDOFF.md` | Future UI integration semantics only |
| `docs/test-results/task-16d-stage4.md` | This result record |

## Remaining UNKNOWN and next backend dependency

Recipient/device cleanup, arbitrary/external copies, secret migration, exhaustive browser/device enumeration, full recovery, physical-device operation, native DPAPI and packaged Electron are unverified. Browser enrollment keys are not native inventory identities. No decommission completion, ownership transfer, remote wipe or arbitrary deletion was introduced.

Evidence is a managed-host snapshot and application-enforced append-only history, not hardware attestation, secure erasure, externally anchored anti-rollback evidence or a distributed atomic snapshot. Capacity is intentionally bounded and no audit eviction exists. Authority changes require a fresh authenticated dependency observation rather than silently rebinding the old one. The current UI does not render the new settlement workflow.

Recommended next dependency: a policy-specific, independently verifiable recipient cache/save or source-queue settlement producer, with explicit historical-obligation reauthorization and clear separation from external-copy completeness. A decommission-completion policy and exhaustive completeness proof still require separate engineering.

## Worktree safety

Prior Stage 2/3 changes were preserved. No new dependency or UI/Welcome changes were made. The known local/remote divergence and remote LICENSE deletion were respected: no LICENSE edit/restore, commit, push, reset, fetch or destructive Git operation occurred.
