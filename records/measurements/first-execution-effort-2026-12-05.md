# A molecule's first execution at three efforts — 2026-12-05

On the Claude CLI transport an execution carries no effort unless Decision
sets one, and the Agent SDK then reasons at its own `high`. In run 3a171cf3
([record](../incidents/run-3a171cf3-timing-2026-12-05.md)) the first execution
of a two-point presentation fix reasoned for 6.5 minutes before its first
edit. This measures what a lower effort on that first
execution costs and saves.

## Method

Six local runs on one machine, one at a time, 2026-12-05, short depth, tier 1
on `sub:anthropic:sonnet`, cell on Haiku, no container, Decision off (so no
effort is decided and the arm alone sets it), skill learning off, each from a
fresh registry. The arms differ by one constant: the effort named for the
first execution (`default` is none, the transport's own `high`). Retries keep
the transport default in every arm. Revision 78d533c4 plus that constant.

Two tasks:

- **Fix.** The goal of run 3a171cf3, from the same starting files: a share
  shown as text beside a bar, and a chart readable on phones. Scored by a
  headless browser at seven widths (bar height, label height, overlap, uniform
  scale, share text against bar fill, horizontal scroll) and by the project's
  own `npm run check`.
- **Build.** A CSV statistics command-line tool in strict TypeScript, from an
  empty directory. Scored by seven CLI cases the run never saw (quoted fields,
  CRLF, negative and padded numbers, empty cells, a missing file, a ragged
  row), after `npm run build` and `npm run check`.

## Results

| Task | First-execution effort | First execution | Output tokens | Before the first edit | Executions in the run | Run | Score |
|---|---|---|---|---|---|---|---|
| Fix | default | 616 s | 54,744 | 7.9 min | 4 | 22.7 min | passes |
| Fix | `medium` | 524 s | 46,313 | 6.0 min | 2 | 16.7 min | passes |
| Fix | `low` | 336 s | 30,876 | 3.1 min | 1 | 7.7 min | passes |
| Fix | `low` | 316 s | 28,486 | 3.4 min | 1 | 8.5 min | passes |
| Build | default | 212 s | 21,391 | 0.1 min | 1 | 4.3 min | 7 of 7 |
| Build | `low` | 89 s | 9,395 | 0.1 min | 1 | 2.6 min | 7 of 7 |

"Passes" on the fix: every requested point at 375, 720 and 1280 px, shares of
28,6 % and 71,4 % with bars filled to the same share, no horizontal scroll, and
`npm run check` green. At 320 px, a width the goal covers and no criterion
names, the tallest bar is 71 px (default), 77 px (`medium`), 71 px and 80.5 px
(`low`) against 80 asked: every arm is at or just under it.

## Reading

- **`low` halves the first execution and changes no score.** 316 to 336
  seconds against 616 on the fix, 89 against 212 on the build; 25 to 31 tool
  calls in every arm. What shrinks is reasoning between tool calls, not the
  work done with tools.
- **`medium` is a small step.** 524 seconds against 616, and six minutes of
  reasoning before the first edit instead of eight.
- **The run gains more than the execution**, and that part is not established.
  At default and at `medium` the first execution of the fix was followed by
  further planning and executions (four and two in all); at `low` its result
  was approved as delivered, twice. Two runs do not make that a rate.

## Decision

A molecule's first execution names `uncappedEffort: 'low'`
(`FIRST_EXECUTION_EFFORT`) when Decision sets no effort and the type pins
none. Only the Claude CLI reads it, and only for Sonnet or Opus. A retry after
a refusal, and every execution of a root remediation pass, keep the
transport's default: work refused at `low` is redone at full depth, so a bad
first execution costs its own time and one verdict.

Decision's effort path is untouched. A reading it applies still sets the
effort. Where it holds a `high` reading out, the call "keeps its own effort",
which on this transport is now `low` on a first execution instead of `high`:
the Claude rows of the [2026-10-13 holdout](../../benchmark/jev-effort-2026-10-13/PREREGISTRATION.md),
already reported apart from its `gpt-5.6-luna` sample, compare `high` with
`low` from this revision on.

## Limits

- Six runs, two small tasks, one model, one day. No deep run, no task Decision
  would read as an open problem with a plan to match, no failure of a `low`
  execution to observe what its retry costs.
- The scores are mine: a browser script and seven CLI cases. They bound what
  was asked, not everything a reviewer could object to.
- Local runs without a container and without Decision. Production adds both.
- `low` was refused for result verdicts on this transport
  ([measurement](validator-effort-2026-12-03.md)): a verdict written at `low`
  contradicts itself. An execution is judged by its supervisor, which is why
  the same level is acceptable here; that is an argument, not a measurement.

Check to read once 20 production runs with tier 1 on Sonnet hold this change,
from execute events with `servedEffort: 'low'`: the share whose result its
supervisor refuses, against the same share for first executions before this
change. More than half refused over at least ten such executions, or a share
above the earlier one by 0.20, returns the constant to `medium`.
