# Read-run consent and the read-only mount — adversarial reviews, 2026-12-10

Two reviews owed since 2026-10-17, when the read-runs work shipped without
one ([state of the left-aside items](../../memory/left-aside-items-state.md)).

## The read-only mount (`e2e95077`)

No way found for code in the worker to change, remove, rename, chmod, link
or replace a read-run copy, in CLI mode (the mode atoma.run runs), service
mode or Compute; copies never reach delivery, publication, the next seed or
a preview. Element tools refuse `.atoma-runs` paths independently of the
mount. Gaps were proof, not behaviour: Compute was proven by one redirected
write, and the decision record called production "proven by the CI worker
job", which covers CLI mode only. Shipped in `d3b7e3c1`: the real-engine
Compute test now tries every mutation, each required to fail with a real
exit code, before and after the worker is killed and restarted; the record
says service mode is proven at the argument level only. Owed before any
deployment uses `LauncherWorkers`: a real-engine service-mode test.

## The conversation's read-run proposals (`19bb73b7`, `556e7409`)

The server is exact: proposals are immutable per id, approval compares the
canonical action (order-insensitive, duplicates refused by the schema)
before its claim, and ownership, eligibility, expiry and bytes are checked
at save, approval, admission and launch. The gaps were in what the client
saw before approving. Shipped in `d3a2e672`:

- Approve waits until every read run is listed by the run list, and says why
  while it waits (it could approve a run shown as an 8-character id).
- A proposal replaced under the pointer holds Approve for 1.5 s and says so.
- The host's facts (number, id, status, date, file count) come before the
  model-written title, which is quoted last (a title could pass for another
  run's facts).
- The MCP confirmation path tells the agent to name each read run by title
  and end date and to say its files are copied.

Left as they are, low severity: the browser can save a combination over the
read-run caps (refused at approval, left pending); the approval receipt is
labelled as shared from MCP even when the browser approved.
