# Compute — AGENTS.md

`src/compute/` owns the server side of Atoma Compute: a customer's own
computers that execute a project's runs. Devices and pairing, application
version admission, dispatch and its journal, the gateway and its resume relay,
results waiting on a computer, and the retrieval service a device reaches.

Read [`AGENTS.md`](../../AGENTS.md) first: it holds the cross-cutting rules.
Everything below is stated once, here, and is not repeated at the root. Until
2026-12-11 these modules and this contract lived in `src/projects/`.

Neighbours:

- [`src/projects`](../projects/AGENTS.md) — the coordinator that admits and
  dispatches a run, the store these tables share, run authority and leases
- [`src/launcher`](../launcher/AGENTS.md) — the desktop application and the
  device side of every exchange described here, and the rollout order
- [`src/contracts`](../contracts/AGENTS.md) — the wire shapes both sides parse
- [`src/preview`](../preview/AGENTS.md) — previews served from a computer
- [`src/cli`](../cli/AGENTS.md) — `projects admit-compute` and `withdraw-compute`

## Control, dispatch and results

`computeDevices.ts` is the private customer-compute control domain, sharing the
product database with [projects](../projects/AGENTS.md). Pairing requires browser identity plus proof of the app's
secret; only hashes persist. Every operation rechecks membership and explicit
project grants. Connection and execution generations are separate. Disconnect,
revocation or expiry never prove workload exit or release its slot. A fresh
connection requires an exact launcher stop report before admission. A negotiated
transport reattachment instead retains the same live session and in-memory
command state: credential, machine, lease, execution and authority are rechecked
before replacing the socket; sequence acknowledgements fence retransmission.
An application version is admitted by `ATOMA_COMPUTE_APP_VERSIONS` or a `compute_app_admissions` row, read at every check; image digests by the environment alone ([decision](../../docs/decisions/compute-auto-admission-2026-12-11.md)).
After a compatible deployment, an authenticated resume reaches its original live owner (`computeExecutor`) through one relay over a host-derived Unix socket. Draining gateways permit their own resumes, never fresh handshakes. Existing frame/queue bounds and leases remain; no tokens or bodies persist. Missing, dead or unauthorized owners fail closed, without recreating a session or execution.
It never allocates or renews the lease, and a newer attachment fences old sockets. Membership downgrade
and project archival fence assignments in the same database transaction, so
restoring access cannot resurrect old work. The opt-in `computeGateway`/`computeConnection` adapter requires verified TLS
provenance, bounded frames and one outstanding workspace command. Browser
pairing requires current identity, one-use consent, exact origin and app-secret
proof. Every dispatch, result and heartbeat rechecks authority; a heartbeat whose lease renewal meets a busy store is answered and renews on the next beat, never closed as `invalid-frame` (run 8fcc5eb3, 2026-12-01). `computeDispatch`
bridges the existing host child to that connection. Terminal channel loss aborts host orchestration;
no command is executed twice. Its product-store journal preserves incomplete delivery
across server restart. Finalization (automatic or explicit) binds a fresh
export-only generation to the recorded local allocation; only verified received
bytes become delivered. A typed `export-refused` reply (the device's publication
inventory refused the finished tree) is terminal on dispatch and on retry alike:
the row fails exactly as a hosted refusal does, same message, stats kept from the
persisted `.compute-result`, slot released through the normal close. Run
40c20c5d sat `running` instead, its cause discarded. Only a refusal the same
tree reproduces (`artifactRefusalCodeSchema`) is terminal: a race or an I/O
failure (inventoried as `changed`) stays an operation failure and pends.
Every cause a dispatch leaves pending is logged, including an absent device.
A device sends these shapes to a server that knows them only if the server
deploys first: rollout order in [src/launcher](../launcher/AGENTS.md).
A persisted launcher stop report, never a deadline, permits closing an interrupted
run and consulting its normal checkpoint eligibility. The selected executor
reconciles confirmed interrupted stops during its control poll, including after a
generation change (`startSelfExecutorControlPoll` with no executor socket). It also
finishes pending finalization transfers by itself (2026-10-25), running the explicit
retry's path for the requester, one attempt per run, once only the transfer is left
and the device is connected and accepting work with no execution holding its slot. A
paused device is never attempted (assign would refuse); resuming on the same
connection retries at once. Failures back off 30 s doubling to ten minutes whatever
the connection: an attempt that reached the device closes its socket and the app
reconnects a second later. Only a failure before assign lets a new connection re-arm
sooner, under a floor that grows too. A lost membership or archived project is
logged once, not retried while it lasts. A run cancelled before an attempt or while
waiting for the slot is never exported: it closes as cancelled once its stop is
confirmed; readers drop its waiting state, the button refuses with typed
`cancelling`. The export runs no tool or model. Public readers never reconcile.

Results WAITING on a computer (2026-10-25) are host facts: a running Compute row whose journal says
`finalizing` with no driver (`computeResultsWaiting`); `computerReady` picks a neutral sentence. Readers:
stage `awaiting-results`, run `resultsWaiting`, project `runningRunsAwaitResults`, Settings rows, a busy
`reason` (`-stalled` when ready). One claimed notice once `RESULTS_WAITING_NOTICE_MS` passed since the first
driver stop. "Get the results" answers `ComputeResultsNotYet` only for what passes by itself; access, project
and executor refusals keep their type. Journal `interrupted` (or `finalizing` once cancelled) reads stage
`stopping`, never `finalizing` (run a4dcf853, 2026-10-26); with no dispatcher, `computeProgress` reads the journal, never `stopped`.

A QUEUED Compute run says what its computer waits for (run c2a237fd, 2026-12-08: 69 minutes behind a
disconnected app, read everywhere as "waiting for a slot"). `computeDeviceQueuedWait` reads the device row on
any process: `access-unavailable`, `disconnected`, `busy` (another run's slot), `not-accepting`, null when it
could take the run, undefined when unknown. Readers: run `computeWaiting` and `statusMessage`, the `queued`
progress message and task line, the run card, and `execution` on project readiness before a start. A
sentence, never an admission: version and resource refusals stay with `admission`, and read as the slot sentence.

Legacy project targets remain hosted and run receipts are immutable. On gated
hosts, only a current platform admin may start hosted work; other members must
pair and explicitly select a granted device. The coordinator rechecks this before
admission and dispatch, including continuations and after asynchronous preparation. Continuations inherit the source receipt, even if the project changed.
Only an owner/admin may change a target, with a compare-and-set and explicit
device project grant. Device admission explains unavailable capacity without
acquiring a hosted slot; remote receipts must never launch on the hosted driver.
The WSS bind acknowledgement follows local allocation; loss during allocation
is indeterminate and cannot free the persisted assignment. Tools use a separate
bounded concurrent channel; their acknowledged drain leaves workspace RPC alive.

The coordinator selects a host-configured retrieval override by the immutable
run target's device UUID; legacy devices keep their existing fallback. The
schema and bounded reader live in [contracts](../contracts/AGENTS.md#haystack-runtime-configuration).

## Intentional choices and rejected shortcuts

- Automatic Compute finalization (2026-10-25) lives in the executor's control
  poll, not in the gateway's connect callback: a connection arrives before its
  launcher reports the old stop, so that attempt would meet a held slot, and the
  poll owns selection, demotion and restart. Refused: a retry timer blind to
  connections (an export per tick against an absent device), resetting the
  count on each new connection (every attempt's close makes one: an export
  every 6 s), and a durable counter (the journal is the state).
- A recorded application admission is read at every check, never cached per
  process: a version admitted by the release that published it must be accepted
  by the web process and every executor without a restart
  ([decision](../../docs/decisions/compute-auto-admission-2026-12-11.md)). Image
  digests stay in the environment on purpose; admitting one is release work.
- Closing an interrupted run on a deadline: refused. Only a persisted launcher
  stop report proves the workload exited; disconnect, revocation and expiry do
  not, and never release the slot.
