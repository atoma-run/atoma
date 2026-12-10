# A reviewer that may rewrite suites (stage B), replayed — 2026-12-10

About half of the cell plans are refused at the root's first review, and in
the seven traces of 2026-12-06 to 12-08 the re-plans and re-reviews after
those refusals took about 10% of wall time. The cheap levers were tried and
refuted on 2026-12-08 (`memory/run-speed-handoff-2026-12-06.md`). What
remained was stage B of the replan-loop design
([2026-10-23](../designs/replan-loop-2026-10-23.md)): the reviewer repairs a
suite defect by rewriting the suite instead of refusing the plan. It changes
who owns a parent suite, so it is an owner decision; this measures it first.

## Method

All 28 refusals of cell plans by the root review on Sonnet in the traces of
runs started 2026-12-06 to 12-08 (DVF project, seven runs) were sent again
through `ClaudeCliLlmClient` with `PLAN_VERDICT_PARAMS`, the recorded prompt
changed in two places only: the repair rule also names suite defects, and
the delta list adds `suite.replace` (a whole Vitest file, at most two). An
approval's deltas were applied with the host's own `applyPlanDeltas`. Each
rewritten suite whose run delivered was then run with Vitest against that
run's delivered workspace (installed and built), which root acceptance had
approved on every criterion. Per call:
[reviewer-authored-suites-2026-12-10.csv](reviewer-authored-suites-2026-12-10.csv).

## Results

| 28 refusals replayed | Count |
|---|---|
| Still refused | 19 |
| Approved with a rewritten suite (`suite.replace`) | 6 |
| Approved with structural deltas only | 1 |
| Approved without any delta | 2 |

On the same prompts without the change, an earlier replay refused 18 of 19.
The replay's reviews took 60 s on median (1,682 s in all).

Three of the six rewritten-suite approvals belong to runs whose delivery
exists; the other three belong to a failed or cancelled run.

| Rewritten suite run on the accepted delivery | Outcome |
|---|---|
| `abcff108`, test-server subtask | FAILED: it asserts that the local mirror of the DVF API returns rows in the shape `live.ts` produces after mapping (`mois`, `ventesTotal`, …). A mirror returns the raw API shape, which the delivery serves correctly. |
| `abcff108`, presentation boundary cases | passed (9 assertions, a real negative case) |
| `c2a237fd`, integration check | passed (16 assertions on the real module) |

## Reading

- The conversion is small: 6 of 28 refusals became approvals through a
  rewritten suite.
- One of the three rewritten suites that could be checked is wrong, and wrong
  in the same way as run `c2a237fd`'s cell suite (a data shape the task does
  not state). Under it, a correct implementation is refused, or an executor
  is pushed to change the served shape or the seed data to satisfy it.
- Three executions is far too few to estimate a false-suite rate; it is
  enough to show the risk is real and not rare.

## Recommendation (the decision is the owner's)

Do not build it. A reviewer that writes suites converts too few refusals to pay for
a new source of wrong suites, the defect class that cost run `c2a237fd` 12
minutes and a changed seed file. Nothing was changed in the code.

## Limits

- One project, seven runs, one sample per call, every call on Sonnet.
- Only three rewritten suites could be executed; the others belong to runs
  with no delivery.
- A suite that passes on an accepted delivery may still be weak; the two that
  passed were read and assert concrete values, including a negative case.
