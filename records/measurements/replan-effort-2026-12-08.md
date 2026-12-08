# A molecule's plan asked again, at two efforts — 2026-12-08

Since 2026-12-06 a molecule's first plan of tool work names `low`
([measurement](first-plan-effort-2026-12-06.md)). A plan asked AGAIN, after
the reviewer refused a plan of the task or an execution of it was refused,
was left at the transport's own effort (`high` on the Claude CLI), unmeasured.

## What those calls cost

Molecule plans on Sonnet in the seven traces at hand of runs started after
that change (2026-12-06 to 12-08, one project):

| | Calls | Total | Median duration | Longest | Median output tokens | Next review approved |
|---|---|---|---|---|---|---|
| First plan, `low` | 136 | 28.8 min | 8 to 14 s by run | | 600 to 1,100 by run | 97 of 103 |
| Asked again, no effort | 34 | 35.6 min | 26 to 62 s by run | 205 s | 2,200 to 5,800 by run | 24 of 32 |

A quarter as many calls took longer than all the first plans together. In
run `c2a237fd` (38.3 min) six of them took 7.1 minutes; in `00a549a9`
(110 min) eighteen took 21.7. None of the 34 was a plan of a root remediation
pass.

## Replay

24 of the 34 are followed by a review of that plan whose prompt holds the
plan as one JSON object. The 14 longest were sent again to the production
transport (`ClaudeCliLlmClient`, `own:anthropic:sonnet`) with the recorded
system prompt and user content, with no effort named and with
`uncappedEffort: 'medium'`. Each reply that parsed as a plan was put in the
place of the recorded plan in the recorded review request, and that review
was sent with the production parameters (`PLAN_VERDICT_PARAMS`). Two passes
per arm, three calls at a time. Per call:
[replan-effort-2026-12-08.csv](replan-effort-2026-12-08.csv) (no prompt or
reply text, which quote a customer project).

| 28 calls an arm | No effort (transport `high`) | `medium` |
|---|---|---|
| Plan calls, total | 2,721 s | 1,138 s |
| Median | 61.5 s | 28.5 s |
| Output tokens | 252,098 | 101,065 |
| Parse as a plan | 26 | 26 |
| Approved by the review | 23 | 22 |
| Refused by the review | 3 | 4 |

The same 14 calls took 1,207 s when recorded, so the control arm did not
fall back toward a mean: picking the longest calls did not inflate the
difference. By pass, `medium` had 10 then 12 approvals and the control 12
then 11; in each arm two replies did not parse as a plan.

Three of `medium`'s four refusals (calls 9 and 10) and two of the control's
three (call 10) are plans of run `00a549a9` whose molecule had no browser for
a task that required one. The reviewer says so. The recorded plan of call 9
was approved in production and its result was then refused for that reason.

## Decision

A molecule's plan of tool work asked again names `uncappedEffort: 'medium'`
(`RETRY_PLAN_EFFORT`) when the type pins no effort. Only the Claude CLI reads
it, and only for Sonnet or Opus. A plan in a root remediation pass and a
reasoning task's plan keep the transport's default: no remediation plan was
in the sample, and a reasoning task's plan was not looked for.
The retried EXECUTION is unchanged.

The rule was fixed before the second pass was read: at least 30% less time
than the control, and over both passes no more than two approvals fewer.

## Limits

- Fourteen calls of three runs of one project, each sent twice per arm; the
  reviewer is a model and its verdict varies between passes on the same plan.
- A plan's approval is not its execution's outcome: no execution was replayed.
- `low` was not tried on a plan asked again.
- An unparsed plan is asked again by the loop; both arms had two.

Check over the next 20 production runs with a plan asked again: their median
duration (28.5 s here, 51 s before), the share approved by the next review
(24 of 32 before), and executions refused after such a plan against the same
runs' first plans. An approval share under 60% over 30 such plans reopens it.
