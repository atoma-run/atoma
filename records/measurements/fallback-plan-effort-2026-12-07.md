# Fallback plans on a thinking model, at two efforts — 2026-12-07

When a cell or the root takes a subtask over (`fallbackMode`), it first asks
its own model for a plan (`selfPlan`, trace role `fallback-plan`), then
executes it with tools (`selfExecute`, `fallback-execute`). Both calls passed
the atom type's params, which pin no effort, so the Claude CLI served them at
its default.

Run `7ef6178d` (2026-12-07, comparison rerun of `522a8046`, molecules on
Sonnet, cells on Haiku, root on Opus) delivered in 50.6 minutes, against 24.3
for the same rerun the day before. The chart cell's plans were refused
repeatedly, the cell bound handed the subtask to the root, and the root's
fallback plan on Opus took **817 seconds and 82,569 output tokens**, followed
by a 611-second fallback execution. That lane ran from 10.3 to 34.1 minutes
and was the critical path.

The 5,570-character plan those tokens produced is not a plan. It narrates,
in the past tense, work no tool had run: files "added", `npm run check exit 0
(32/32)`, a negative control, headless-browser measurements at 1280 and 375
pixels. Its proposed action is "Keep the three modified files as delivered".
The call offers no tool; the hidden reasoning simulated the execution.

## Method

Every `fallback-plan` call in the 17 production traces on hand (2026-11-28 to
2026-12-07) was sent again. There were 13, none with an effort requested: one
root plan on Opus (`7ef6178d`) and twelve cell plans on Sonnet, from runs
`1de566c8`, `81a243ed`, `b283f8da` and `c6193f29`.

Each call was sent with its recorded system prompt and user content, through
`ClaudeCliLlmClient` at revision `ea8a7ae9`, three at a time, once at
`default` (no effort, the production behaviour) and once at `medium`
(`uncappedEffort: 'medium'`, reported as `servedEffort: 'medium'` on every
call). The Opus call was then sent once more at `default` and twice more at
`medium`, one at a time. Nothing was executed.

Every one of the 13 user contents quotes earlier refusals: a fallback plan is
by construction a retry. Three are a cell's second or third fallback in one
run, each on another branch; none re-plans the same branch after its own
fallback result was refused.

A reply counts as a plan when `parsePlanTolerant` reads it, the parse whose
failure makes `parsePlanWithFallback` substitute a stub plan. The fallback
executions were not replayed: they are tool loops whose replies depend on the
tools' results.

Per call: [fallback-plan-effort-2026-12-07.csv](fallback-plan-effort-2026-12-07.csv)
(parse, seconds, output tokens, stop; no prompt or reply text, which quote
customer projects). Times are sums of per-call seconds, not wall clock. The
Opus call has three rows, one per pass; each repeats the recorded columns, and
the third has no `default` sample.

## Results

The root's plan on Opus:

| | Seconds | Output tokens | Reply |
|---|---|---|---|
| recorded | 817 | 82,569 | past-tense account of unexecuted work |
| `default`, pass 1 | 209 | 13,897 | no reply: the CLI's Opus safeguard refused it (`reasoning_extraction`) |
| `default`, pass 2 | 160 | 11,024 | a plan |
| `medium`, passes 1–3 | 29, 32, 39 | 1,867, 1,952, 2,556 | a plan, each time |

The three `medium` plans and the second `default` plan are forward plans:
re-read the four files, install once, rewrite the chart in pixel units, bound
its height, extend the tests, then run the checks and a browser measurement.
Each names the cause of the earlier refusals (regex literals in the proposed
suites).

The cells' plans on Sonnet:

| | Plans read | No plan, model's reply | No plan, transport error | Summed time | Output tokens |
|---|---|---|---|---|---|
| recorded | 9 | 3 | 0 | 748 s | 68,514 |
| `default` | 9 | 2 | 1 | 754 s | 66,314 |
| `medium` | 12 | 0 | 0 | 581 s | 49,770 |

A reply that is not a plan opens with a tool call written as text ("read_file
{…}", "list_files path=…", once in Chinese) instead of the requested JSON
object. The three calls whose recorded reply had this defect (1, 4 and 10)
each produced a plan at `medium`; at `default` call 1 did, call 4 repeated the
defect, and call 10 hit a transport error. `default` also lost call 11, which
the recording had read.

A pattern search for completion claims (`exit 0`, `tests passed`, "I added")
in the Sonnet plans finds only future-tense steps ("rerun until exit 0") at
both efforts and in the recordings. The past-tense account is the Opus
recording's alone.

## Reading

- **On Opus the effort decides the call's length.** `medium` planned in 29 to
  39 seconds, three times out of three. The three `default` samples (the
  recording and two replays) took 160 to 817 seconds. One was a plan. One was
  a safeguard refusal of the call's own reasoning, with no reply. The recording
  parsed, but by reading its content it is an account of work never done, not
  a plan.
- **On Sonnet the case is the plans, not the time.** `medium` is the only pass
  where every reply is a plan (12 of 12, against 9 recorded and 9 at
  `default`). Its summed time and tokens are lower (581 s against 754, 49,770
  tokens against 66,314), but one call makes that margin: call 12 took 259
  seconds at `default` and 64 at `medium`. Without it, `medium` is slower (517
  s against 495) and writes more (44,020 tokens against 42,153). The medians
  are equal (44.5 s against 46.5). A stub plan is not fatal (the fallback
  execution still runs with the task and the tools), but it hands the
  executor nothing to follow.
- **The saving lands on the critical path.** A fallback runs only after the
  subtask has failed under supervision, so its lane is already the late one;
  in `7ef6178d` the Opus plan alone was 13.6 of the run's 50.6 minutes.

## Decision

A cell's or the root's fallback plan names `FALLBACK_PLAN_EFFORT`
(`medium`) as `uncappedEffort` when the atom type pins neither `effort` nor
`uncappedEffort` (`fallbackPlanParams`, `src/atoms/cost.ts`). As with every
`uncappedEffort`, only the Claude CLI reads it, and only for a model it sends
effort to (Sonnet and Opus, not Haiku); every other transport is unchanged.

It is `uncappedEffort`, not an `effort` pin, because every call measured here
ran on the Claude CLI, and the other transports either already floor an
unpinned call (Codex) or bound the reply with `maxTokens`. Extending it to
`api:anthropic` Opus would need its own measurement.

It applies to every fallback plan, unlike a molecule's first plan, which keeps
the default on a retry. That rule's measurement replayed first plans only
([first plan](first-plan-effort-2026-12-06.md#decision)); a fallback plan is always a
retry, and `medium` was measured on such calls. A re-plan of the same branch
after its fallback result was refused was not in the sample.

The fallback execution keeps the transport's default: it was not measured.

## Limits

- One `default` and one `medium` pass for the twelve Sonnet calls; three
  passes at each effort for the one Opus call, from one run.
- Thirteen calls from five runs, all on one customer project's work.
- A plan read by the parser is not a good plan. Content was compared by
  reading the four Opus plans and by the file names each Sonnet plan cites,
  not by executing them.
- The `default` pass ran before the `medium` pass, so `medium` met prompts
  already sent once.
- What the stub-plan rate costs the execution that follows was not measured.

Check to read once 20 production fallback plans have been sent to Sonnet or
Opus over the Claude CLI on a revision holding this change. Select the
`fallback-plan` trace events by served model, with no requested `effort`,
errors included: an errored event carries no `servedEffort`, and errors are
among the failures measured here. Fallback plans are rare (13 in 17 traces),
and on runs with cells on Haiku most of them do not count, so the window may
take weeks.
- median seconds per Sonnet fallback plan (44.5 here; over 60 reopens the
  choice);
- seconds per Opus fallback plan (29 to 39 here; any over 120 reopens it).
  The Opus arm stays open until at least one has been served;
- the share of replies `parsePlanTolerant` cannot read, and of errored calls
  (0 of 12 here; over 2 in 20 reopens it);
- any plan that reports, in the past tense, work its turn could not have run.
