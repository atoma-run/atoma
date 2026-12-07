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

## The cut previous plan

The planner sees the refused plan rendered with each suite as its sha256,
first line and size, cut at `PREVIOUS_PLAN_MAX_CHARS`. The bound was set at
6,000 when deltas landed (`8a83f018`, 2026-10-30) on the reasoning that,
suites aside, the rest is prose and routing; it was not measured.

Every base shown in production was rebuilt with the release's own code
(`planSchema`, `applyPlanDeltas` for a base that earlier deltas made, the
host's literal-contract block for a cell) and kept only when its sha256
equalled the digest the prompt printed: 111 of 111 were. Sizes are of the
plan as `previousPlanLines` renders it, the part its bound cuts; medians
are the lower middle value, p90 the nearest rank:

| | Root | Cell |
|---|---|---|
| bases shown | 28 | 83 |
| cut at 6,000 | 22 | 24 |
| as stored: median | 8,749 | 4,390 |
| p90 | 10,979 | 8,724 |
| largest | 13,793 | 17,169 |
| over 16,000 | 0 | 1 |
| carrying the host's contract block | 0 | 40 |
| as now rendered: median | 8,749 | 4,006 |
| p90 | 10,979 | 6,571 |
| largest | 13,793 | 12,256 |
| over 16,000 | 0 | 0 |
| the plan prompt, median (an earlier count) | 126,054 | 99,098 |

A root plan describes each phase at length, so the cut is the rule there,
and it drops the LAST subtasks, which a delta still names by index. It hid
subtask 2 of `022520f5`, whose refused suite that run's last reply kept; the
census looked for no other harm.

A cell's base is the plan after `preservePlanLiteralContracts`, which ends
every subtask description with the same literal-contract block taken from
the cell's task, up to about 1,650 characters each. The base of `9965c091`
carried it six times: 17,169 characters, so still cut at 16,000, through the
last subtask's criteria and proof obligations, which `criteria.assign` and
`obligation.add` name. A first census, which rebuilt bases from the
planner's reply alone, missed the block and put every base under 14,000; an
adversarial review caught it before commit.

**Changed (same day):**
- `PREVIOUS_PLAN_MAX_CHARS` is 16,000.
- When every description that names the marker ends with exactly the block
  the host appends for the planner's task, once, the plan is shown with
  `[the host appends its literal-contract block here]` in its place and the
  block once after the plan; otherwise the plan is shown as stored. It is
  rendering only: the digest, and the plan deltas apply to, are the base as
  stored. All 40 cell bases carrying the block are shown so; `9965c091`'s
  is 7,515 characters. The largest cell base, 12,256, carries no block.
- Cell planners copy shown descriptions into whole-plan replies (in the
  locally held traces, 9 such replies to a base carrying the block). A
  second adversarial review showed that a copied reference would reach the
  executed plan and pile up at each replan. `preservePlanLiteralContracts`
  therefore removes the reference before it appends the block, so a verbatim
  copy comes back byte for byte as the description it was shown from.
- A cut never falls between the two halves of a surrogate pair.

None of the 111 production bases is cut at 16,000; the largest, a root
base, is 2,207 characters under it and adds about 7,800 characters, some
2,000 tokens, to a prompt of about 126,000, on a replan only. The cut and
its marker are unchanged above the bound.

## Not changed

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
them); the bases still cut at 16,000, read from the `[cut at 16,000` marker
in plan prompts (0 of 111 here; any one reopens the bound); every executed
subtask description carrying `[the host appends its literal-contract block
here]` before its literal-contract block (none can, by construction, unless
the goal itself quotes it; any one reopens the rendering); and every
run that ends on a spent root ladder, with the cause of each attempt.
