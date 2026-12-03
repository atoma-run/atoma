# A remediation routed away from the molecule that built the work — 2026-12-03

Run `c0bebc3d` (short depth, two presentation defects on an existing Vite
application, executed on a customer device) ended `partial` after 51 minutes
and $8.87. The three short runs before it on the same project, one defect
each, were delivered in 6 to 12 minutes.

## What happened

| Minute | Event |
|---|---|
| 0.0 | The entry cell's prefilter routes the task to `Sucrose` (Node repair molecule: `run_shell`, `start_node_server`, `validate_html`). |
| 19.4 | After one refusal by the cell and one execution that reported its own failed browser check, the cell approves `Sucrose`'s result: source, tests, build and browser checks at both widths. |
| 22.7 | The root acceptor refuses with `reportCorrection: true`: the last execution's report says "no edits were needed this round" while the branch holds edits. Its own text states that the code and the browser evidence satisfy the task. Both focused criteria reviews approve. |
| 22.9 | The remediation pass opens on the same cell. Its prefilter reads "Already tried and failed THIS task (do NOT pick these): Sucrose" and picks `Glucose` (static page molecule: no `run_shell`). |
| 23–47 | `Glucose` changes the stylesheet again, cannot run `npm run build`, and writes the compiled stylesheet in `dist/` by hand. The cell refuses twice, then a trust fast path approves. |
| 51.3 | The root refuses: no check or build ran on the final source, and the build output was written by hand. Correct. |

The work was right at minute 19. The 28 minutes after the first root verdict
produced a worse delivery than the one it refused.

## Cause

`TaskChildrenMemo` records every child a supervisor hands work to and cleared
only when the task description changed. A remediation keeps the goal's
description and runs on the same root actor, so the memo carried the first
pass's children into the second, where the prefilter prompt calls them "tried
and failed". The cell had approved `Sucrose`; only the root refused, and for
its report.

This was first written down on run `cc922a60` (2026-09-25,
[checklist first runs](checklist-first-runs-2026-09-25.md)), where the
replacement molecule overwrote a sound page.

## How often

A read-only pass over the 579 project traces held in production on
2026-12-03:

- 191 runs carry a second root verdict. In 93 of them the first prefilter of
  the second pass names the first pass's children as tried and failed
  (89 at a cell, 4 at a tissue).
- 250 of 641 root verdicts refuse. One, this run's, carries
  `reportCorrection: true`.

The second figure is why no report correction was added at the root: the
tool-free correction a cell asks of its molecule exists for 18 recorded
verdicts at that level, against one at the root.

## Fix

A supervisor's approval of a child's result is now recorded in the memo
(`approve`): first statement of both `onApproved` hooks, so the customer-device
credit gate does not skip it, and on the approved script-dispatch return of a
cell, which runs no hook. A child that ends a cycle failed, or whose spent
ladder a tissue hands up refused, is recorded too (`fail`).
`beginTask(description, rootPass)` gives back the children approved and not
failed in the pass before when the root pass number (`rootPassOf`, the
`rootAcceptanceAttempt` input `remediationTask` increments) changes on an
unchanged description. The order of an approval and a failure of one type does
not matter: two subtasks can share a type and settle in parallel. Inside one
pass nothing changes: a parent that refuses its supervisor's result still gets
a different child on the re-plan. A plan can no longer write the pass number
into a subtask's inputs (`delegatedTaskContext`).

Not chosen: clearing the memo at the pass boundary (a child that really failed
would be offered again), and dropping an approved child from the memo on
approval (the same-cycle re-plan would pick it again).

Regression tests: `tests/root-pass-routing.test.ts` drives a cell through the
short root's own handle twice with the host's own `remediationTask`, on hosted
and customer-device provenance, and a tissue through `handle` twice.

## What the census does not show

The 93 runs measure exposure, not harm. Their last root verdict approved 38
times (41%), against 33 of the 98 runs whose second pass carried no exclusion
(34%). The two groups differ in depth and task, so the comparison settles
nothing; it does say that a different molecule was not, on its own, what kept
those deliveries from approval. The harm is established on two runs read in
full, `cc922a60` and `c0bebc3d`.

One case can now go the other way: a root that refuses because the builder
lacks a capability gets that builder again on its single extra pass, on the
prefilter shortcut where no planner reads the refusal (the molecule does, in
its task inputs).

Pre-registered check, to read once 20 runs with a second root verdict have
completed on a revision holding this change: the share whose last root verdict
approves, against the 41% above, and every one of them whose second pass ends
with the refusal of its first. A share under 30%, or three such repeated
refusals, reopens the choice.

## Where the time of these runs goes

Exclusive wall-clock attribution over the eight runs of 2026-12-01 to 12-03
(tier pins `l1` Sonnet for the short runs, `l1` Haiku for the deep ones, all
on the Claude CLI transport):

| Run | Depth | Wall | Execution | Planning and plan reviews | Result validation | After the first root verdict | Outcome |
|---|---|---|---|---|---|---|---|
| `9ce2f385` | short | 6.3 min | 4.2 | 0.5 | 1.4 | – | delivered |
| `cec087dc` | short | 6.2 min | 4.6 | 0.4 | 1.1 | – | delivered |
| `ee322ddd` | short | 11.8 min | 7.5 | 0.6 | 3.6 | – | delivered |
| `c0bebc3d` | short | 51.3 min | 29.6 | 7.1 | 13.8 | 28.5 | partial |
| `522a8046` | deep | 25.3 min | 13.8 | 10.1 | 0.8 | – | delivered |
| `81a243ed` | deep | 60.9 min | 35.8 | 22.0 | 1.9 | 18.8 | partial |
| `1de566c8` | deep | 61.0 min | 31.4 | 27.2 | 1.5 | 21.0 | partial |
| `c6193f29` | deep | 70.1 min | 35.9 | 30.9 | 1.9 | 43.2 | partial |

Observations that the fix above does not address:

- On Sonnet, 63 to 82% of an execution's output tokens are neither tool
  arguments nor the final report (17,000 to 36,000 output tokens at about
  80 per second). Decision answered "default effort" on each, so no effort was
  pinned.
- Every verdict and prefilter runs on `modelForTier(1)`. With `l1` on Sonnet a
  verdict of a few hundred tokens costs 2,000 to 15,000 output tokens and 20
  to 180 seconds; on Haiku, where the transport disables thinking, the same
  calls took 5 to 15 seconds.
- The cell's verdict, the root's verdict and the focused criteria reviews run
  one after another over the same single execution.
- Startup (14 s), the customer-device hand-off (4 s each way), tools (1 to
  2 minutes, `npm ci` once at about 40 s) and finalization (6 s) are not where
  the time goes.
