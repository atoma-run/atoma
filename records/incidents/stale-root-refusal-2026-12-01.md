# A repaired failure quoted back as a refusal — 2026-12-01

Run `c6193f29` (deep, customer-device execution, Compute 0.5.292, models
own:anthropic haiku/sonnet/opus, server revision `5628daf9`) rewired a Vite
dashboard to two public APIs. It ended `partial` after 70 minutes.

## What happened

1. The first root pass was refused mechanically: parent-owned suite `42d4e0a5`
   failed 1 of 4 (`expected '{"status":"ok","rows":[]…' to contain '2024-01'`).
2. The run's one remediation pass rewrote the data layer. The host then
   recorded three parent-owned suites passing on the final workspace (5, 4 and
   2 tests), and the three focused, report-blind reviews judged all six user
   criteria met.
3. The root acceptor refused, twice (the verdict, then the disagreement
   reread), on the suite failure of step 1, stated as a present defect. That
   text was in its prompt in one place only: `inputs.rootAcceptanceRefusal`,
   which the remediation task carries for its planner. Four criteria were
   recorded unmet on that basis.

## Replay

The recorded call (event `7d026a72`, 385,326 characters, haiku) was replayed
offline through the Claude Agent SDK with the run's system prompt, thinking
disabled as the transport sets it for haiku, eight calls per arm:

| Acceptor's view of the earlier refusal | Repeats the stale failure | Approves |
|---|---|---|
| Unchanged | 6 of 8 | 0 |
| Kept, wrapped in a note calling it historical and possibly repaired | 3 of 8 | 1 |
| Removed | 0 of 8 | 0 |
| Removed, with a neutral "this is a follow-up pass" line | 0 of 8 | 0 |

With the field removed every verdict still refuses, on evidence: the run's
own browser checks never saw the dashboard render after a result was clicked
(they clicked before the search had answered). The delivery itself works: the
files pass `npm run check` and `npm run build`, and a local browser run
against the real APIs renders the dashboard. So the run would have landed
either way; the defect is that its refusal named a repaired failure and four
criteria instead of one.

An earlier replay with thinking left on approved 10 of 11 unchanged prompts
and never repeated the failure. It did not match production and is not
counted.

This is one recorded call: the figures compare arms on it and are not rates.

## Change

The root acceptor reads the task without `REMEDIATION_INPUTS` and without the
earlier pass's inherited-check listing; the typed channels stay
(`previousAcceptance`, the result's landing and parent tests). The planner of
the remediation pass still reads all of them.

Not adopted: the follow-up-pass line (no measured benefit, noisier criterion
judgements on this call). Not changed: `previousPhaseObservations`, which stays
in the acceptor's view under its historical label and was not the source here.

Known cost: a defect outside the criteria, gates and floor that only the
first refusal named, and that the remediation did not fix, must now be found
again from the evidence. On four other production runs (`373792d7`,
`23838688`, `1cb76646`, `b848fd21`) the second refusal revisited the first
one's concern while citing current evidence.
