---
name: shared-claude-session-limit
description: "My Claude Code subagents and Atoma runs on own:anthropic share the owner's Claude session limit; it killed run 492b3334 (2026-10-16) and deep rerun 11497a76 at 55 min (2026-12-07)"
metadata:
  node_type: memory
  type: feedback
  originSessionId: 473ddfe1-3110-4818-800e-055e7873544c
  modified: 2026-12-07T10:18:36.067Z
---

**2026-10-16, around 03:40–04:20 local.** A 66-agent forensic workflow (9.5M subagent tokens) hit "You've hit your session limit · resets 8am (Europe/Athens)". At the same moment Attica run 492b3334 (own:anthropic via claude-cli) failed with "session limit · resets 5am (UTC)": the same account and the same reset.

**2026-12-07: it happened again, from work done BEFORE the run.** Over the morning I ran:
- the fallback-plan replays (about 30 CLI calls, Opus included);
- three adversarial-review workflows, about 2.1M subagent tokens in all.

I then started DVF deep rerun 11497a76 (own:anthropic: L1 Sonnet, L2 Haiku, L3 Opus) when the owner asked. It failed at 55.2 min ($35.13) with "claude-cli refused the call — the account's limit is reached: You've hit your session limit · resets 12:10pm (UTC)". The failure came on the root's fallback execution, with the run still progressing. My earlier usage had used up the same 5-hour window.

**Why:** the owner's Claude subscription pays both my Claude Code subagents and every Atoma project run configured `own:anthropic:*`. Heavy agent work, even when finished, leaves the run less of the session window.

**How to apply:**
- Before heavy agent work, read `atoma_project_readiness` for the project's models.
- While a run on `own:anthropic` is in flight, do not launch large workflows. Keep verification fan-outs small (two lenses, about a dozen agents) and run them after the run ends.
- Before STARTING an own:anthropic deep run (25–55 min, $10–35 of subscription usage), first count what this session has already spent in the current window: workflows, review agents, CLI replays.
  - If it was heavy (over about 1M subagent tokens, or more than one workflow), tell the owner the run may hit the session limit. Offer to wait for the reset (the error names the time), or to run it on another payer.
- Since 2026-10-16 Attica runs on `own:openai` (codex-cli, ChatGPT subscription), so my usage no longer competes with its runs. My own session can still stop mid-workflow, so keep each workflow resumable.

Related: [[attica-run-delegation]], [[run-speed-handoff-2026-12-06]].
