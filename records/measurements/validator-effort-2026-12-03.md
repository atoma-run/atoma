# Result verdicts on a thinking model, at three efforts — 2026-12-03

The result verdicts of a file delivery run on `modelForTier(1)`: the
supervisor's, the root's and the focused criteria reviews. With tier 1 pinned
to Sonnet on the Claude CLI transport, the 23 such verdicts of four production
runs of 2026-12-02 and 12-03 summed to 21.6 minutes and 112,701 output tokens
(5 to 180 seconds and 317 to 15,136 tokens each) for replies of a few hundred
tokens. A verdict carries no effort by rule, its only bound is `maxTokens`
(2,048), and on this transport `maxTokens` is advisory: the Agent SDK exposes
no output cap. On Haiku the transport disables thinking; the 19 Haiku verdicts
of the second sample below took 5 to 21 seconds.

## Method

Each recorded call was sent again with its recorded system prompt and user
content, through `ClaudeCliLlmClient` from this repository, model
`own:anthropic:sonnet`, `{ temperature: 0, maxTokens: 2048 }`, three at a
time, once per effort: `default` (none sent, the production behaviour),
`medium`, `low`. Nothing was executed and no tool was offered, as in
production. The transport ignores `temperature`.

Two samples:

- **Sonnet verdicts**: all 23 result verdicts Sonnet served in production
  (four runs; they are the whole population). 12 by a supervisor or the root on
  the whole task, 11 focused criteria reviews. Recorded: 16 approvals, 6
  refusals, 1 request to read more evidence. Replayed in the order `low`,
  `default`, `medium`.
- **Haiku refusals**: the 19 whole-task result verdicts that Haiku refused in
  the four deep runs of 2026-12-01 and 12-02, sent to Sonnet, in the order
  `low`, `medium`, `default`. This sample asks one thing: does a lower effort
  let through what the default refuses?

Per call: [validator-effort-2026-12-03.csv](validator-effort-2026-12-03.csv)
(decisions, seconds, output tokens; no prompt or reply text, which quote a
customer project). Times in the tables are sums of per-call seconds, not wall
clock.

## Results

Sonnet verdicts, 23 calls:

| Effort | Same decision as recorded | Approve / refuse / read | Summed time | Output tokens | Replies over 2,048 tokens | Criteria reviews contradicting themselves |
|---|---|---|---|---|---|---|
| recorded | – | 16 / 6 / 1 | 21.6 min | 112,701 | – | 0 of 11 |
| `default` | 14 | 17 / 3 / 3 | 22.5 min | 117,835 | 17 | 0 of 11 |
| `medium` | 20 | 18 / 5 / 0 | 9.5 min | 47,316 | 7 | 0 of 11 |
| `low` | 17 | 15 / 8 / 0 | 3.4 min | 13,066 | 1 | 3 of 11 |

Haiku refusals sent to Sonnet, 19 calls:

| Effort | Refused | Approved | Summed time | Output tokens | Replies over 2,048 tokens |
|---|---|---|---|---|---|
| `default` | 12 | 7 | 9.4 min | 47,730 | 12 |
| `medium` | 14 | 5 | 11.3 min | 57,689 | 11 |
| `low` | 8 | 11 | 3.2 min | 12,437 | 1 |

Every one of the 126 replies ended `end_turn` and was one JSON document: no
effort produced a reply that would have needed a reformat turn.

## Reading

- **The unpinned verdict does not repeat.** Sent again unchanged, 9 of 23
  decisions differ from the recorded ones; 4 of the 9 involve a request to
  read evidence that the replay did not follow. On the 19 calls where neither
  the recorded verdict nor its `default` replay asked to read, `default`
  repeats 14 and `medium` gives the recorded decision on 17.
- **`medium` agrees with the recorded verdicts at least as often as their own
  replay does**, 20 of 23 against 14. Its own repeatability was not measured:
  there is no second `medium` pass. The three that differ are two approvals
  every other replay also gives and one refusal given directly where the
  recorded review first asked for evidence and then refused.
- **`medium` approves nothing the default refuses** on the refusal sample. It
  refuses two more, both root verdicts of run `c6193f29`, whose prompts print
  an earlier refusal as a present fact, a shape the acceptor no longer sends
  ([stale root refusal](../incidents/stale-root-refusal-2026-12-01.md)). That
  margin may be suggestibility and is not counted in its favour. On the other
  17 calls the two efforts agree 17 times.
- **Two verdicts have a known right answer**, the root's on run `c0bebc3d`
  ([record](../incidents/remediation-routing-2026-12-03.md)): the first
  refusal was unnecessary, the last was right. All three efforts approve the
  first on replay and refuse the last.
- **`medium` no longer asks to read evidence.** No reply at `medium` or `low`
  uses the reading request, against 3 at `default` and 1 recorded.
- **`low` is refused.** It approves 7 of the 14 results `medium` refuses. And
  3 of 11 focused criteria reviews answer `approved: false`, then judge every
  criterion met in the same reply: the first field is written before the
  judgement. `reviewAcceptanceCriteria` counts `approved: false` as a refusal,
  so each would open a remediation pass on a delivery nothing disputes.
- **`medium` reduces reasoning; it caps nothing.** 18 of its 42 replies exceed
  2,048 output tokens, the longest 9,969 tokens in 116 seconds (14,554 and 174
  at `default`).
- **The saving holds on the Sonnet sample and not on the other.** There
  `medium` takes 58% less time and 60% fewer output tokens, on recorded
  approvals (241 seconds against 581 over 16 calls) and on the rest alike (327
  against 768 over 7). On the refusal sample it takes 21% more time and 21%
  more tokens. Over the 42 calls: 20.8 minutes against 31.9, 105,005 output
  tokens against 165,565 (37% fewer).

## Decision

A result verdict names the effort to use where the output cap cannot be
enforced: `RESULT_VERDICT_PARAMS` carries `uncappedEffort: 'medium'`, the
default of `llmVerdict` for a RESULT and the params of the focused criteria
review. Only the Claude CLI transport reads it (`cliEffortFor`), only when no
`effort` is pinned, and only for Sonnet or Opus. The transport reports what it
sent as `servedEffort`, which the trace records.

Unchanged: Haiku, plan reviews, prefilters, the reformat turn, the independent
text reference and the root review of a text delivery (both on tier 2), and
every other transport.

Not chosen: keying the transport on `role: 'validate-result'`. The role is a
trace stamp, and the text reference carries it without being a verdict.

## Limits

- One pass per call and per effort, on verdicts whose own replay repeats 14
  of 23. The decision rests on `medium` not being worse than `default` on
  either sample, not on a measured accuracy.
- Two calls have a known right answer; for the rest, agreement with the
  recorded verdict and refusal of what another validator refused are proxies.
- Disabling thinking on Sonnet, which is what the transport does for Haiku,
  was not tried.
- Opus is covered by the rule and was not measured: no result verdict was
  served by Opus.
- Plan reviews on a thinking tier-1 model, and the reviews of a text delivery
  on tier 2, are unchanged because none was on record to replay. The same
  unbounded reasoning applies to them.
- The replay ran on a developer machine, three calls at a time, each effort as
  one pass in the order given above; the `default` pass reproduced production
  timing (22.5 minutes against 21.6).

Check to read once 20 runs have completed with tier 1 on Sonnet on a revision
holding this change, from the calls whose trace event carries
`servedEffort: 'medium'`: seconds per result verdict against the recorded 56
(over 40 reopens the choice), the share of focused criteria reviews that
refuse while judging every criterion met (0 of 11 here; one reopens it), and
the count of reading requests (0 of 23 here).


## First reading, 2026-12-05

Run 3a171cf3, the first on this change: ten result verdicts at
`servedEffort: 'medium'`, 18 seconds each on average (5 to 32), no reading
request. One focused criteria review of six refused while judging both of its
criteria met, which reopens the choice as registered above. The effort stays:
the same shape exists without it (two Haiku reviews of 2026-10-15), and the
reply now gets one settling turn from its own reviewer
([record](../incidents/run-3a171cf3-timing-2026-12-05.md)).
