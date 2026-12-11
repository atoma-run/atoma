---
name: root-review-model-2026-12-06
description: Deep-run measurement of 2026-12-06 failed in the root plan ladder; root review now reads on the stronger of one vendor's two lower tiers (a4b37082); what stays open
metadata:
  type: project
---

2026-12-06, owner asked to measure a deep run, then "Corrige la relecture du plan racine". Measurement = comparison rerun `022520f5` of DVF run `522a8046` (deep, owner's account models: L1 own sonnet, L2 own haiku, L3 own opus; a rerun is never published nor shown). It FAILED after 13.8 min, $3.82, nothing executed: discovery 2.9 min, then five Opus implementation plans (11.3 min of plan calls in all); three refused by the root delegation review on HAIKU (tier 2), twice for suites importing what the plan tells the child to add, then two refused by the host for a regex escaped twice in JSON (`<\\/text>`); `ROOT_PLAN_ATTEMPTS` (5) spent. Replay of the recorded review on the production transport: Sonnet approves 3/3 (31-48 s), Haiku refuses 3/3. Harness: `scratchpad/review-replay.mts <model> <review index> <rounds>`; breakdown script `scratchpad/deep.py <trace> x`.

Fix `a4b37082`: `thinkingReviewModels()` (`src/atoms/cost.ts`): first reader = tier 2, unless tier 1 is the dearer model of the SAME vendor, both priced (then tier 1); the other tier reads again after a reviewer fault (never one model twice); root text acceptance uses the same first reader. Record `records/incidents/root-review-model-2026-12-06.md`. An adversarial review refused my first rule (cross-vendor price comparison moved the review onto Haiku in other configurations): do not re-propose it.

**Why:** the 2026-10-16 move of the root review off Haiku assumed tier 2 was the stronger lower tier; the owner's account pins cells on Haiku.

Also shipped, `21d6c0c9`: the suite parse refusal points out a regex LITERAL ending in an escaped backslash before a parse error on its line (read from the syntax tree; my first text-matching version was refused by an adversarial review). It would NOT have saved the run: the trace shows the planner had found the cause, and plan 5 was a `planDeltas` reply (at most two suite-carrying deltas, previous plan shown cut at 6,000 characters) that replaced suites 0 and 1 and kept suite 2, which the host had just refused for parsing. I had first told the owner the message was the cause of the last two failures; it was not.

**How to apply:** open and not fixed, each needs its own measured change: a delta reply that keeps a suite the host just refused for parsing is doomed and still spends an attempt; the root ladder ends the run after five attempts with nothing kept (no bound like `MAX_CELL_PLAN_REFUSALS`); coverage refusals ("no negative case") by reviewers of every tier ([[replan-loop-2026-10-23]]). The deep-run timing question is still unanswered: no deep run has completed on the current revision; rerun the same comparison (`rerunOf 522a8046`, new idempotency key) only when the owner asks. Related: [[run-speed-plan-2026-10-29]].

**2026-12-10 census:** 21 production runs failed on root plan ladder exhaustion since late September; 18 were 2026-10-16..24 (gpt-5.6 era). The 3 since 2026-10-25 all have their cause fixed: 05614ddf (delta suite over the old 8,000 bound, now aligned), ff9c2845 (approval re-read by Haiku → told re-read 491ad1f0), 022520f5 (Haiku root review → a4b37082). No root bound built: executing a root plan needs the approval's classification, and nothing sits above the root. Reopen only if ladder exhaustions recur on the current revision.

