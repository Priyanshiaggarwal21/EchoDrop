# Host ownership cutover

Part 3B remains blocked. The current host and successor both store their evidence on restorable disks. Restoring a pre-pause source snapshot also restores the valid source key and the journal that permitted writes. A signed successor receipt, an acknowledged candidate pin and an unreachable source cannot distinguish that restored writer from a permanently retired host.

Safe activation requires a durably serialized decision outside both restore domains that binds the project, transaction, frozen manifest, epoch, successor identity and peer trust transition. Every authoritative mutation must enforce that decision at commit, including already admitted operations. A lost acknowledgement must be recoverable by reading the same decision. A restored host or offline peer must fail closed until it can establish current authority. A witness queried only at startup would leave a check-to-write race. No such authority is integrated with this deployment.

The current changes serialize same-process collaboration handles for a registry, fence native project lookups used by preview and Git, and verify the final signed source pin ticket inside the peer's journal transaction. The host can pause and resume local authority from the migration panel using the sequence in the displayed durable record. The existing encrypted application, chunk and standby stages retain their preparation semantics.

Two focused regressions passed. The first overlapped an admitted operation, an authority pause through another registry handle, and a later access. It also reopened the registry and rejected a stale release. The second verified a valid source ticket and rejected a wrong signer, expired ticket and different peer. Web TypeScript checking passed.

Full installation of project files, Git history, module state, permissions and recovery data into a live successor has not been verified. The source remains the owner. Active peer pins have not changed. The tests establish local ordering and ticket validation only. They do not establish cross-process exclusion, resistance to restoring a complete machine snapshot, or distributed cutover.
