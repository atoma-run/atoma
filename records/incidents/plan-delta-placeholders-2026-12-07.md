# Delta replies refused for their shape, and what the root ladder loses — 2026-12-07

Run `022520f5` (2026-12-06) ended its root ladder on a `planDeltas` reply
that kept, byte for byte, a suite the host had just refused for parsing
([root review model](root-review-model-2026-12-06.md#the-two-parse-refusals)).
Before changing anything for that case, every production trace was read to
see how delta replies fare.

## Census

584 production traces, read on 2026-12-07 on the host by a script that
returned only counts and run ids. A plan call "has a base" when its prompt
shows the retained refused plan (`PREVIOUS PLAN (digest …)`).

| | Root | Cell |
|---|---|---|
| plan calls with a base | 28 | 83 |
| of which the base is cut at 6,000 characters | 22 | 24 |
| delta replies | 18 | 44 |

Delta replies refused for their shape, by the message the next plan call
carried:

| Cause | Replies | Runs | State |
|---|---|---|---|
| a suite over 8,000 characters in a delta | 4, all at the root | `05614ddf` (2026-11-03), which ended on it | fixed by `2044d64f` (2026-11-04): deltas share the whole plan's 12,000-character bound |
| `"deltas": []`, which the prompt calls "the base unchanged" | 2, both cell | `6fe2d326` | fixed by `a1e8fc44` (2026-10-30) |
| deltas beside placeholder whole-plan fields and `"subtasks": []` | 5 (1 root, 4 cell) | `ff9c2845`, `1de566c8`, `522a8046` (2026-11-27 to 12-02) | **fixed here** |

The third shape is the second object of the pair written as a whole plan
with the deltas added: `reasoning`, `delivery`, `"subtasks": []`,
`aggregation`, `"expectedOutput": "unused-whole-plan-placeholder"`, and
`planDeltas`. The parser took any object carrying `subtasks` for a whole
plan, so each was read as a plan with no subtasks and refused, an attempt
spent. Six other delta replies carried whole-plan fields without `subtasks`
and were read as deltas.

The case `022520f5` ended on, a delta reply keeping a suite the host had just
refused, occurs once in the 62 delta replies.

## Change

`isPlanDeltasReply` reads an object carrying `planDeltas` as a delta reply
unless its `subtasks` is a non-empty array; the other fields are ignored, as
they already were without `subtasks`. A reply carrying subtasks and deltas is
still read as the whole plan it writes. The base check is unchanged: deltas
on any digest but the retained one are refused.

One reading changes beyond the refused shape. A null or non-array
`subtasks` beside deltas used to PARSE: `planSchema`'s preprocess made a
one-subtask plan of the placeholder `expectedOutput`, which would have gone
to review and execution. No production delta reply had one.

The ignored fields lose nothing on record: in all five placeholder replies,
`aggregation` and `delivery` equal the refused plan's. A planner meaning to
change the aggregation has `aggregation.set`.

## Not changed

- **The cut view of the previous plan.** It is cut in 22 of 28 root bases.
  It hid the suite `022520f5`'s last reply kept, and no other failure in the
  census is traced to it. Showing every subtask's index and suite digest
  whatever the length would be a prompt change measured on one run.
- **The delta that keeps a refused suite**, once in 62 replies.
- **The root ladder.** About fifteen runs ended with the root ladder spent,
  10 to 33 minutes and $2.3 to $5.2 each, the discovery lost with them.
  Twelve date from 2026-10-16 to 10-24; since then `05614ddf` (fixed
  above), `ff9c2845` (one attempt spent on a placeholder reply, fixed here;
  it ended on a review refusal) and `022520f5`. A root bound like the cell's
  would execute a plan the root review refused; it is not proposed on this
  evidence.

Check over the next 30 delta replies in production: the number refused as
`plan does not match its schema` (5 of 62 here; any one carrying
`planDeltas` reopens this); the delta replies whose placeholder `aggregation`
or `delivery` differs from the base's (0 of 5 here; any one reopens ignoring
them); and every run that ends on a spent root ladder, with the cause of each
attempt.
