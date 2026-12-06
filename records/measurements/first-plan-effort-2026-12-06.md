# A molecule's first plan at three efforts — 2026-12-06

Run b7b97724 (short depth, tier 1 on Sonnet through the Claude CLI, one
execution, delivered) took 7.4 minutes, 2.4 of them on the molecule's plan:
one tool-free call of 144 seconds. This measures why, and what a named effort
changes. It follows the
[first-execution measurement](first-execution-effort-2026-12-05.md), which
left the plan untouched.

## What the plan call spends

The call returned 11,541 output tokens. Its reply, the plan, is 7,013
characters, about a sixth of that. The rest is reasoning the transport does
not return. A molecule's plan carries no effort, so the Agent SDK reasons at
its own `high`.

The 22 molecule plans on Sonnet in the eleven traces at hand (five production
runs of 2026-12-02 to 12-06 and the six local runs of 2026-12-05, first plans
and replans together):

| | Duration | Output tokens | Reply |
|---|---|---|---|
| Median | 34 s | 2,712 | |
| Range | 23 to 144 s | 1,882 to 11,541 | 4,016 to 9,082 characters |
| Over 75 s | 5 of 22 | | |

The reply is the same size throughout. The duration follows the hidden
reasoning, at about 80 tokens a second, and the plan of b7b97724 is the
longest of the 22. That plan is written before the molecule can read a file:
on a task stated as pixel measurements at nine widths it reasoned about a
mechanism it could not inspect, and its reply says so ("I need to read the
actual chart code first").

## Replay

The recorded system prompt and user content of that plan call were sent again
to the production transport (`ClaudeCliLlmClient`, `sub:anthropic:sonnet`),
six calls, one at a time, alternating the arms:

| Effort | Duration | Output tokens | Reply | Parses as a plan |
|---|---|---|---|---|
| none (transport `high`) | 38 s | 3,066 | 7,847 characters | yes |
| none (transport `high`) | 108 s | 9,093 | 6,210 characters | yes |
| `medium` | 24 s | 2,015 | 4,283 characters | yes |
| `medium` | 19 s | 1,528 | 3,821 characters | yes |
| `low` | 17 s | 1,382 | 3,897 characters | yes |
| `low` | 23 s | 1,901 | 5,140 characters | yes |

With the production call, the same prompt at no effort took 38, 108 and 144
seconds. With an effort named it took 17 to 24. The two `low` plans name the
same steps as the production plan: read the chart code first, edit in place,
run the project's check and build, then measure every requested width in the
browser, the pinned sizes included, and confirm the tables stay tables. They
are shorter and one corrects itself mid-sentence.

## One run with the change

The goal of b7b97724 from the same starting files, locally, short depth, tier
1 on `sub:anthropic:sonnet`, no container, Decision off, fresh registry:

| | Production b7b97724 | Local, first plan at `low` |
|---|---|---|
| Plan | 144 s, 11,541 tokens | 21 s, 1,631 tokens |
| Plan review | approved | approved |
| Execution | 248 s, 23 tool calls, first edit after 1.9 min | 281 s, 29 tool calls, first edit after 3.7 min |
| Executions in the run | 1 | 1 |
| Outcome | delivered | delivered |

Both deliveries pass the same browser measurement (labels 11 px tall from 721
to 1279 px wide, no overlap, the three pinned chart sizes, no horizontal
scroll) and the project's `npm run check`. The two runs differ by more than
the plan (a container, Decision, the acceptance list), so only the plan row
compares like with like.

## Decision

A molecule's first plan of tool work names `uncappedEffort: 'low'`
(`FIRST_PLAN_EFFORT`) when the type pins no effort. Only the Claude CLI reads
it, and only for Sonnet or Opus. A plan asked again keeps the transport's
default: after the reviewer refused a plan of the request, after a refused
execution of the task, and in every root remediation pass. A reasoning task's
plan is unchanged; none was measured.

`low` rather than `medium`: the two are not told apart by four calls, and the
first execution already runs at `low`.

## Limits

- One prompt replayed six times and one run. The spread at no effort (38 to
  144 seconds on one prompt) says a plan is often short already: the median
  plan gains about fifteen seconds, and the gain is in the tail.
- Whether a `low` plan is refused more often by its reviewer is not measured:
  one review, approved.
- The execution after the `low` plan reached its first edit later than in
  production (3.7 against 1.9 minutes). One run each, on different hosts, does
  not say whether reasoning moved from the plan into the execution.
- Cells and tissues plan under their own caps and are not covered.

Check to read with the first-execution check, over the next 20 production
runs with tier 1 on Sonnet, from plan events with `servedEffort: 'low'`: the
share its reviewer refuses, against the same share for first plans before this
change, and the time from the start of that plan to the first edit of the
execution that follows, against the same span before. More than half refused
over at least ten such plans, a share above the earlier one by 0.20, or a
median span that is not shorter, returns the constant to `medium` or removes
it.
