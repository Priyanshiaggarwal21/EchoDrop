# Task 16D Stage 5 — evidence feasibility gate

Date: 2026-10-27 (Asia/Calcutta).

**Outcome: no additional category qualifies for independent host verification using the existing architecture.** Stage 5 stops at the requested feasibility gate. No new verified-settlement capability, policy, API or runtime change was implemented. Stage 4 hosted-delivery withdrawal remains the only verified settlement policy.

## Candidate comparison

| Candidate | Authoritative owner / durable binding | What existing mechanisms actually establish | Missing requirement / decision |
|---|---|---|---|
| Recipient-managed transfer cache | Recipient desktop; remote-host fingerprint directory, transfer UUID, manifest payload hash/size; exact scope is checked against host content metadata | The recipient can inspect its own manifest/files and explicitly clean its managed cache. Cleanup checks an existing saved copy and preserves that destination. | Host cannot inspect recipient storage. Cleanup returns a local success result, not an independently verifiable, durable cleanup certificate. Later receive preparation can recreate cache state. **Not eligible.** |
| Source delivery queue | Source desktop; protected queue index/chunks, job UUID, local project association, remote-host fingerprint, remote project/context and immutable transfer metadata | Source can validate chunks, serialize queue actions, preserve cancellation/archival history and resume after restart. Host can verify its own transfer state. | Host cannot verify source job eligibility, pending withdrawal or remaining sealed chunks. `Applied` is persisted before purge, and purge failure can leave local bytes while the job remains Applied. Host withdrawal proves only host withdrawal. **Strongest future candidate, not currently eligible.** |
| Recipient saved-file state | Recipient desktop/OS account; protected receipt binds transfer UUID/hash and local destination claim | Save operations can hash the actual destination locally and reject changed/missing files. | Inventory's receipt inspection deliberately does not inspect the destination. `save-recorded`/Applied is historical, and neither proves present contents, deletion, migration or absence of extra copies. Host has no destination verifier. **Not eligible.** |

All three have useful identifiers and some restart-safe local state. Those properties do not supply the missing independent verification across the device boundary. No category was selected for implementation; the queue is a recommendation for future work, not a newly supported policy.

## Evidence and trust boundary

The audit read the Stage 3/4 result records, the dependency-inventory security specification, and the relevant storage, settlement, Inventory, Guardian, authorization, TLS/IPC and test paths. Key implementation evidence:

- [Delivery queue](../../apps/desktop/delivery-queue.mjs): `inventory` derives redacted facts from the peer's protected index; `tick` records Applied before attempting purge; `continuity` exposes only this desktop's local-target queues. Remote retained-byte counts do not measure remaining source chunks.
- [Receive cache](../../apps/desktop/secure-content-receiver.mjs): `inventory`, `cleanup` and `prepare` operate on recipient-local files. `cleanup` returns `cleaned: true`; no host-verifiable cleanup proof or irreversible cache-retirement state is stored.
- [Verified saves](../../apps/desktop/verified-save.mjs): `saveVerifiedCopy` checks local bytes, while `inspectSaveReceipt` reads lifecycle metadata only. A local recheck is not remote proof.
- [Inventory publication](../../apps/desktop/dependency-inventory.mjs): facts originate from source-side queue/receiver collectors and arrive through authenticated TLS. [Authorization](../../apps/desktop/collaboration-store.mjs) projects certificate-bound remote peers; the challenge schema excludes host-as-source identity. Reading the host's own queue therefore cannot settle a different peer's immutable observation. Adding local-host observations would be a distinct model change.
- [Settlement composition](../../apps/desktop/remote-ipc.cjs) supplies only the host's [content verifier](../../apps/desktop/secure-content-store.mjs), which directly checks host-managed payload paths. The [settlement policy](../../packages/core/dependency-settlement.mjs) intentionally rejects cache/queue/save categories.

Pinned TLS, fresh nonces, signatures and OS-protected local files establish identity, freshness or local integrity within their existing boundaries. They do not independently prove which code performed a peer inspection or that the peer retained no managed files. Two peers with different remaining local bytes can present the same acknowledgement or asserted inventory. Adding a signed `cleaned` report alone would not close this gap. This is an assessment of the current implementation, not a claim that future narrowly scoped verification is impossible.

## Implementation and exact changed files

Documentation only:

1. `docs/test-results/task-16d-stage5.md` — this feasibility decision, evidence and validation record.
2. `docs/security/task-16d-dependency-inventory.md` — Stage 5 trust-boundary clarification and stop decision.

No production code, tests, policy versions, storage schemas, IPC, Guardian behavior, dependencies or UI were changed. No positive Stage 5 settlement tests were fabricated for an unsupported capability. Existing tests were rerun to validate the retained boundaries.

## Validation

| Check | Result |
|---|---|
| `node --test apps/desktop/dependency-inventory.test.mjs apps/desktop/delivery-queue.test.mjs apps/desktop/guardian.test.mjs` | PASS 59/59 |
| `node --test apps/desktop/secure-collaboration.test.mjs` | PASS 11/11 — one adjacent regression |
| `npm run build` | PASS — TypeScript and both Vite bundles; existing >500 kB chunk warning |
| New recipient/source verified-settlement capability | NOT IMPLEMENTED — feasibility gate not met |

One focused run, one adjacent run and one build; no full-suite or repeated runs. Tests used approved execution outside the sandbox for temporary atomic writes. Passing tests verify existing behavior, not new recipient/source settlement: unsupported queue/cache/save claims remain UNKNOWN, empty reports retain obligations, Stage 4 checks concrete host storage, and scope/replay/restart/revocation/conflict/corruption protections remain exercised. Queue tests cover local persistence, incomplete staging, corrupt/missing chunks, withdrawal and retention. Physical devices and independent native OS protection were not tested.

## Preserved limits and recommended next major milestone

Recipient cache, source queue, saved-file, secret and external-copy settlement remains UNKNOWN/BLOCKED. Historical obligations are not rebound to new authority or cleared by revocation. Device coverage is not exhaustive completeness. Decommission completion and full recovery remain UNKNOWN; handover execution stays disabled. Local-owner protection, pinned TLS and redaction were not altered. Existing physical-device, packaged Electron, native DPAPI and whole-file rollback limitations remain.

**Next major backend milestone: establish a defensible remote-device evidence trust boundary and verifier, starting with the source queue.** Before extending Stage 4, specify how the host can independently validate the provenance of an exact queue/storage inspection—not just the identity of the peer sending it. Then require an observation/scope/device/revision/policy-bound, fresh, durable result covering terminal job eligibility, confirmed withdrawal where relevant, actual managed-chunk absence, partial failures, restart/rollback and later reappearance. Accepting an ordinary peer-process assertion as sufficient would be a new security assumption and must not be silently labeled independent verification. Keep any local-only inspection claim distinct from host-verified settlement.

All prior uncommitted work was preserved. No LICENSE edit/restore, commit, push, fetch, reset, force-push or discard occurred. This delivery completes the feasibility-report branch only; it does not claim Stage 5's additional verified capability was implemented.
