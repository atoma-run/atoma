# Plan reviews on a thinking model, at two efforts — 2026-12-06

A PLAN verdict on the validation model (`modelForTier(1)`) carried no effort:
`llmVerdict` defaulted to `VALIDATION_PARAMS`, whose only bound is a
2,048-token `maxTokens` that the Claude CLI transport cannot enforce. Two
reviews on a run's path take it: a cell's review of a molecule plan, and the
root's first review of a cell plan (`L3Atom.reviewChildDelegation` when the
plan carries suites, a plain verdict when it does not). The Decision's audits
of the plans it approved (`jev-audit`) take it too, off the run's path.
The result-verdict measurement of 2026-12-03 left plan reviews out because
none was on record to replay
([validator effort](validator-effort-2026-12-03.md#limits)).

Run `9965c091` (2026-12-06, comparison rerun of `522a8046`, molecules on
Sonnet, cells on Haiku, root on Opus) put it on record. It delivered in 24.3
minutes. The root's six reviews of cell plans took 30 to 160 seconds each, 8.5
minutes in all, with 2,880 to 14,990 output tokens. About five of those
minutes sat on the critical path: the cell plans were ready at 6.2 minutes and
the first molecule started at 11.3. In `522a8046`, where tier 1 was Haiku,
the corresponding seven reviews took 1.0 minute together.

## Method

Every plan review that Sonnet served with no effort requested (trace field
`effort` absent) in the production traces from 2026-11-28 to 2026-12-06 was
sent again. There were 14: six root reviews of cell plans (tier 3) and eight
cell reviews of molecule plans (tier 2), from runs `9965c091`, `3a171cf3` and
`e929f26d`. The plan reviews of earlier runs that Sonnet served were root
delegation reviews, which already request `medium`.

Each call was sent with its recorded system prompt and user content, through
`ClaudeCliLlmClient` at revision `21d6c0c9`, on model `own:anthropic:sonnet`,
three at a time. There was one pass at `default` (`VALIDATION_PARAMS`, the
production behaviour), then one at `medium` (`uncappedEffort: 'medium'`, which
the transport reported as `servedEffort: 'medium'` on every call). Nothing was
executed and no tool was offered, as in production.

Per call: [plan-review-effort-2026-12-06.csv](plan-review-effort-2026-12-06.csv)
(decisions, seconds, output tokens; no prompt or reply text, which quote a
customer project). Times are sums of per-call seconds, not wall clock.

## Results

| | Same decision as recorded | Approve / refuse | Summed time | Output tokens | Replies over 2,048 tokens |
|---|---|---|---|---|---|
| recorded | – | 10 / 4 | 619 s | 57,150 | 7 |
| `default` | 12 | 10 / 4 | 606 s | 55,084 | 7 |
| `medium` | 13 | 11 / 3 | 310 s | 26,041 | 5 |

By reviewer:

| | Calls | Recorded | `default` | `medium` | `medium` output tokens |
|---|---|---|---|---|---|
| root, cell plans | 6 | 508 s | 464 s | 264 s | 23,534 (43,490 at `default`) |
| cell, molecule plans | 8 | 111 s | 142 s | 46 s | 2,507 (11,594 at `default`) |

Every reply at both efforts ended `end_turn` and was one JSON verdict.

## Reading

- **`medium` agrees with the recorded verdicts at least as often as their own
  replay does**: 13 of 14, against 12.
- **The one decision `medium` changes is one the `default` replay changes
  too.** Call 7 is the root's fourth review of a cell plan. It was recorded as
  a refusal, for a suite that claimed to test `test-server.mjs` while
  importing only `src/data/live.ts`, and both replays approve it. So the
  difference is the reviewer's own variance, not the effort. The `default`
  replay also refuses call 12, a cell review that both the recording and
  `medium` approve.
- **The refusals name the same defects.** On calls 2, 4 and 5, `medium` and
  the recording both refuse for the same causes: a cell plan writing files its
  task forbids (twice), and suites that spawn processes the parent-suite
  runner cannot start.
- **The saving is on the reviews that dominate the time.** Root reviews of cell
  plans take 43% less time at `medium` than at `default`, and cell reviews of
  molecule plans 68% less. `medium` caps nothing: five root reviews still
  exceed 2,048 tokens, the longest 8,608 tokens in 94 seconds (15,213 tokens
  and 159 seconds at `default`).

## Decision

`llmVerdict`'s default for a PLAN is `PLAN_VERDICT_PARAMS`,
`{ ...VALIDATION_PARAMS, uncappedEffort: 'medium' }`. It has the same value as
`RESULT_VERDICT_PARAMS` but is defined apart, because each rests on its own
measurement. Only the Claude CLI reads it, only for Sonnet or Opus, and only
when the call pins no `effort`; Haiku and every other transport are
unchanged.

The Decision's audits of plan approvals follow the default as well. They were
not replayed, and they sit off the run's path, so they gain no time. They are
the yardstick of the Decision's false approvals, so audits before and after
this revision differ in effort, as result audits have since 2026-12-03. The
alternative, keeping `VALIDATION_PARAMS` for audits, would make an audit
judge a plan at another effort than the review it stands in for.

Unchanged: the root delegation review (`ROOT_DELEGATION_REVIEW_PARAMS`,
already `medium`), the root's re-review after a reviewer fault and the root
review of a text delivery (both pass `VALIDATION_PARAMS` explicitly), and the
second attempt of a child-plan review (`ROOT_DELEGATION_REVIEW_PARAMS`).

## Limits

- One pass per call and per effort, on 14 calls from three runs of one
  project. Eleven of the 14 come from one run.
- No call has a known right answer: agreement with the recorded verdict and
  the defects named are proxies.
- The repeatability of `medium` itself was not measured.
- The `default` pass ran in full before the `medium` pass, so `medium` met
  prompts already sent once, at another hour. Its time saving is the weaker
  figure; its output tokens, which a cache does not change, halve as well.
- No root review of a cell plan without suites and no audit was in the
  sample.
- Opus as tier 1 is covered by the transport rule and was not measured: every
  call was served by Sonnet.
- `low` was not tried: on result verdicts it approved half of what `medium`
  refused.

Check to read once 20 production runs have completed with tier 1 on Sonnet on
a revision holding this change. Read it from the `validate-plan` calls by an
actor of tier 3 on a child of tier 2 whose trace event carries
`servedEffort: 'medium'` and no requested `effort`:
- seconds per review, against the 85 recorded here (over 60 reopens the
  choice);
- the share of those reviews that refuse (4 of 6 here);
- from their reasons in the trace, the number of cell plans refused again for
  a defect already named (2 of the 4 refusals here).
