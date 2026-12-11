---
name: run-speed-handoff-2026-12-06
description: Where run-time optimisation stands on 2026-12-06 (main 21d6c0c9) and the ranked next steps; read first when the owner asks to keep speeding up runs
metadata:
  node_type: memory
  type: project
  originSessionId: 473ddfe1-3110-4818-800e-055e7873544c
  modified: 2026-12-07T11:23:44.615Z
---

State on main `21d6c0c9`, deployed, 2026-12-06:

- **Levers live, unmeasured in production.** Each has a registered check over the next 20 production runs:
  - lever 4: first execution at low effort (`c097404b`, `records/measurements/first-execution-effort-2026-12-05.md`)
  - lever 5: first molecule plan at low effort (`c94fbf2d`, `records/measurements/first-plan-effort-2026-12-06.md`)
  - criteria settling turn (`5d1602f2`)
  - verdict effort medium
  - edit_file look-alike-space note (Compute 0.5.312)
  - root review on the stronger same-vendor lower tier (`a4b37082`)
  - regex-escape hint (`21d6c0c9`)
- **Do not stack more effort changes** until those checks are read.
- **Short runs.** The tablet-label run `b7b97724` took 7.7 min, with plan 2.4 min, execution 4.1 and five verdicts 1.0; after lever 5 its local replay planned in 21 s.
- **Cell and root verdicts in parallel: not built.** The owner first asked for it, then accepted my recommendation not to after I explained the risk. Speculative root acceptance is about 20 s gain on short runs only, and touches stale workspace and one-shot gates.
- **Deep runs are the open question.** The measurement rerun `022520f5` (comparison rerun of `522a8046`, deep, account models L1 own sonnet / L2 own haiku / L3 own opus) failed in the root plan ladder: 11.3 of 13.6 min in Opus plans, three wrong Haiku refusals, then a planDeltas reply that kept a suite the host had just refused (`records/incidents/root-review-model-2026-12-06.md`).

**Deep measurement DONE 2026-12-06 evening: `9965c091`** (rerun of `522a8046`, L1 own sonnet / L2 own haiku / L3 own opus, revision 21d6c0c9, Compute). It was DELIVERED, 8/8 criteria, in 24.3 min for $9.98. The root plan was approved at the first review (Sonnet, medium effort, 40 s). Attributed wall time: execution 8.9 min, plan 8.4, verdicts 6.1 (2.3 min before). CAUTION: `522a8046` ran L1 HAIKU / L2 SONNET, so the two are not a same-model comparison.
- The new bottleneck is the root's review of the CELL plans. It runs on the validation model (= tier 1, now Sonnet) with `VALIDATION_PARAMS`, which carry no effort pin, so `servedEffort` is None. Six reviews took 30-160 s each and wrote 3-15k output tokens (the Claude CLI ignores the 2048 maxTokens). About 5 min of it sat on the critical path (cell plans at 6.2 min, first molecule at 11.3).
- The 4 refusals were legitimate: a Haiku cell plan touched files outside its scope twice, a suite spawned processes, and a suite never imported the module it claimed to test.
- DONE 2026-12-07, pushed as `ea8a7ae9`: `PLAN_VERDICT_PARAMS` (uncappedEffort medium) is now `llmVerdict`'s default for a PLAN. It covers L2 molecule-plan reviews, the root's first cell-plan review and PLAN Jev audits.
  - Replay of the 14 unpinned Sonnet plan reviews: 13/14 same decision (12/14 for the default replay), 310 s against 606 s, 26k tokens against 55k.
  - Record: `records/measurements/plan-review-effort-2026-12-06.md`, with a check registered over 20 runs on tier-3 reviews of tier-2 children (over 60 s per review reopens the choice).
  - An adversarial review found nothing blocking; its fixes went in the same commit.
  - Harness: `planreview-effort.mts` in scratchpad `473ddfe1…`.

**Remeasured 2026-12-07: `7ef6178d`** (same rerun, revision ea8a7ae9). DELIVERED 8/8, but in 50.6 min for $23.37.
- The per-review gain holds. Root reviews of cell plans now run at `servedEffort` medium and average about 53 s (85 s before); cell reviews of molecule plans average 14 s.
- What doubled the run is variance plus one unpinned call:
  - The chart cell's Haiku plans were refused repeatedly, legitimately: `node:fetch`, a hardcoded localhost server, pixel checks in a suite.
  - Once the cell bound was applied, the root took the subtask over with an L3 **fallback-plan on Opus without an effort pin**: 817 s, 82,569 output tokens. Then came a fallback-execute on Sonnet, 611 s. That lane ran 10.3→34.1 min and was the critical path.
- Census: the only L3 Opus fallback-plan on record. About 13 L2 Sonnet fallback-plans (18-149 s) and their Haiku fallback-executes are all unpinned too.
- Also: the cells on Haiku (the owner's account models) are the source of most refusals in both deep runs.

**DONE 2026-12-07, pushed as `8d4fc38c`: fallback plans at medium.** `fallbackPlanParams` (cost.ts) names `uncappedEffort: 'medium'` on L2 and L3 `selfPlan` unless the type pins an effort. Fallback-execute is unchanged, since a tool loop cannot be replayed.
- Replay of the 13 recorded fallback plans:
  - Opus: medium 29-39 s (3/3 plans); default 160-817 s, with one CLI safeguard refusal (`reasoning_extraction`).
  - The recorded 817 s Opus plan was a past-tense account of work never run ("as delivered", "exit 0").
  - Sonnet: medium 12/12 readable plans, against 9/12 at default; median time equal (44.5 vs 46.5 s). The summed gain came from one call, so the record says plans, not time.
- Record: `records/measurements/fallback-plan-effort-2026-12-07.md`, with a check over 20 fallback plans (fallbacks are rare, so it may take weeks). Harness: `fallbackplan-effort.mts` in scratchpad `473ddfe1…`.
- The adversarial review found nothing blocking; its should-fixes went in the same commit.
- Remaining unpinned: fallback-execute (L2 on Haiku, L3 on Sonnet, 611 s in 7ef6178d). It is not replayable offline and would need a local run.

**Verification rerun 2026-12-07: `11497a76`** (same rerun, revision 0dcd9aad). It FAILED at 55.2 min ($35.13) on the owner's Claude session limit, which my morning workflows had used up ([[shared-claude-session-limit]]). The failure came on the root's fallback execution, while the run was still progressing.
- Verified in it:
  - Root reviews of cell plans: 12 of 12 at `servedEffort` medium, mean 40 s (85 s before).
  - Opus fallback plan at medium: 32 s and 1,946 tokens (817 s and 82,569 before).
  - Five cell previous plans of 10,041 to 14,709 characters were shown whole (all would have been cut at 6,000).
  - No reference leaked into any prompt.
- Not exercised: delta replies (planners answered whole plans) and the contract block (this goal yields none).
- Time went to five Haiku cell-plan refusals early (about 10 min) and to many short molecule re-executions.
- Trace in the scratchpad `traces/`.

**Verification rerun DELIVERED 2026-12-07: `10efc325`** (revision 0dcd9aad), 8/8 criteria, 24.0 min, $8.45. Compare `9965c091` (24.3 min, $9.98) and `7ef6178d` (50.6 min, $23.37).
- Verified:
  - Root reviews of cell plans on Sonnet: all at `servedEffort` medium, 34-67 s.
  - Opus fallback plan at medium: 52 s.
  - Two cell bases shown whole (7,535 and 8,693), the contract block given once with 5 references.
  - No reference leaked.
  - Still no delta replies, so `076b7b60` is not exercised in a run yet.
- LEVER FOUND in it: a reviewer fault of Sonnet's review was re-read by HAIKU, which refused the plan.
  - Three cycles on the data cell (`SieveElement`): one fan-out contradiction, then two approvals that classified every subtask but the plan's last (the join). Each was re-read by Haiku and refused; two refusals claim a `dependsOn: [0,1,2]` is missing that the plan carries. The cell bound was withheld and the root fell back: about 12 of the 24 minutes.
  - Same pattern ended run `ff9c2845` (2026-11-27, haiku/sonnet/opus): fifth root plan approved by Sonnet with 2 of 3 classified, re-read by Haiku, refused on the last attempt.
- CENSUS, done twice. My FIRST count (64 second reads in 25 runs, by adjacency) was WRONG: it took reviews of two parallel branches of one cell type for a first and a second read. Do not reuse `rereview-census.py`.
  - Rigorous count (`scratchpad/second-read-census.mjs`, run with the release's dist over ssh; a second read is identified by its params: cell = tier-3 validate-plan on a tier-2 child requesting effort medium): 19 second reads in 10 runs.
  - Causes: 14 fan-out contradictions (terra 12 approved of 13; Haiku 1 refused), 4 classifications missing only the last subtask (all Sonnet first, Haiku second, refused), 1 approval without classification (Haiku first, Sonnet second, approved).
- REPLAY (`scratchpad/second-read-replay.mts`, 23 calls): on the 4 classification faults, Haiku told the fault refused 4 of 4; Sonnet blind repeated the fault 2 of 4; Sonnet told the fault classified everything 8 of 8. On the fan-out case Sonnet repaired the plan 2 of 2.
- BUILT 2026-12-07 and pushed as `491ad1f0` (owner: "revalide ces changements et construis"), NARROWER than first proposed:
  - The classification fault states the plan's indices; `reviewFaultNote` renders it on the re-read (root and cell). Only that fault is named; unfinished, unparseable, misread and unreadable-repair faults are untouched.
  - A fault the host states as facts (classification, or a fan-out contradiction) is re-read ONCE per plan by the review model itself when `thinkingReviewModels().ordered` (one vendor, both priced, review strictly dearer): `L3Atom.toldRereadModel`. A second fault goes to the usual second reader.
  - My first version re-read EVERY fault on the review model, forever. An adversarial review showed it would loop a cut reply five times on one model, and that "dearer" is not "stronger" on some catalogue pairs. Do not re-propose it.
  - That review's verification pass was cut by my 5-hour limit (15 agents, 2.1M tokens); I checked its findings by hand. The record-claims lens never ran.
  - Record: `records/incidents/review-fault-second-reader-2026-12-07.md` with a check over the next 20 second reads; CSV in `records/measurements/review-second-reader-2026-12-07.csv`.
- Not done: preventing Sonnet's slip at the source (a line in the review request), untried.

Ranked next steps (deep runs), written before that measurement:

1. Re-run the SAME deep measurement now that the root review reads on Sonnet: `atoma_run_start` with `rerunOf: 522a8046-5dd4-4ceb-8813-e7d4d7b871f3`, the three model selectors above, a NEW idempotency key, on Compute (the owner's Mac, app 0.5.312). It needs the owner's go (it spends quota). Break it down with `scratchpad/deep.py <trace> x`. The trace is at `/home/atoma/state/projects/orgs/<org>/projects/<project>/runs/<run>/traces/<run>.json` on the server. Compare with `522a8046`'s 25.3 min: execute 13.8, plan 8.6, verdict 2.3.
2. Root ladder. Census of 584 production traces on 2026-12-07 (`scratchpad/ladder-census.py`, `delta-outcomes.py`, `delta-shape.py`, piped over `ssh 'sudo nice python3 -'`).
   - The doomed delta that keeps a host-refused suite: once in 62 delta replies. Not fixed.
   - The 6,000-character cut of the previous plan: 22 of 28 root bases. Only `022520f5` was hurt by it.
     - The owner approved raising it to 16,000 (2026-12-07).
     - My first census was WRONG for cells: a cell base carries the host's literal-contract block at the end of EVERY subtask description, and my rebuild omitted it. The adversarial review caught it.
     - The exact census (`scratchpad/base-exact.mjs` run with the release's dist over ssh, every rebuild digest-verified, 111/111) puts the largest cell base at 17,169 (`9965c091`).
     - So the change also shows the identical block once (`sharedContractBlock`, rendering only) and never cuts inside a surrogate pair.
     - DONE, pushed as `0dcd9aad`: 16,000 bound plus the block given once.
       - The block is deduped only when it is exactly the host's block for the planner's task.
       - `preservePlanLiteralContracts` turns a copied reference back into the block (round 2 of review found the reference leaking into executed plans).
       - Exact census with the new render: none of the 111 bases is cut; the largest is a 13,793-character root base.
       - Three review rounds.
   - DONE, pushed as `076b7b60`: deltas written beside placeholder whole-plan fields with `"subtasks": []`. That was 5 of 62 delta replies, each refused and an attempt spent. Record: `records/incidents/plan-delta-placeholders-2026-12-07.md`.
   - The other two delta schema traps were already fixed: the 8,000-character cap (`2044d64f`, which ended `05614ddf`) and the empty list (`a1e8fc44`).
   - About 15 runs ended on a spent root ladder, 12 of them in October. A root bound would execute a refused plan; not proposed on this evidence.
3. Coverage refusals ("no negative case") by root reviewers of every tier: [[replan-loop-2026-10-23]].

Deep rerun `00a549a9` (2026-12-07, on `491ad1f0`, same models): FAILED at 110 min, $42.49, on the Claude session limit.
- The told re-read did what it should: 5 second reads (1 root plan, 4 cell plans), all fan-out contradictions, all on Sonnet with the host's note, all settled in 9 to 47 s (4 approved with `independentWork` false, 1 repaired to fan out). No Haiku re-read. No classification fault occurred, so that note is still unseen in production.
- The time went elsewhere. The discovery phase took 33 min against about 2.5 in `10efc325`: Opus's discovery plan asked for real-browser measurements inside the read-only round (in `10efc325` it forbade them), and the Haiku cell routed them to Ammonia and Urea, which hold no `validate_html`. 15 refusals in that phase, about 10 naming the missing browser tool, then two cell fallbacks.
- Then three sequential phases of many small steps: 14 min, 47 min (one root result refusal: page scrollWidth 406 at 375 px), and the join, cut at 110 min.
- REFUTED, not built (owner approved a plan-time host check on 2026-12-08; the census then said no). Over 587 production runs and 750 cell plans (`scratchpad/browser-route-census.py`, `browser-route-census2.py`, `discovery-census.py`, run over ssh):
  - Per subtask, with `taskRequiresRealBrowser` as it is: 19 subtasks sent to a molecule without `validate_html`. 2 were refused for the missing browser, both in `00a549a9`. The other 17 are Attica test-file work whose text says "real browser context" or "real Chromium"; the 5 that ran were accepted on the molecule the planner chose.
  - Per plan (the cell's task needs a browser, no subtask goes to a holder): 17 plans in 7 runs; only `00a549a9` had browser-gap refusals.
  - A wider vocabulary ("browser" anywhere) matches 480 subtasks, mostly Attica's `browser/` paths.
  - So the check would redirect or refuse 16 or 17 correct plans to catch 1. The failure is one run in 587.
  - Inspection rounds that ask for browser work: 4 in history, 1 slow. No basis for a root prompt line either.
  - Not tried: a structured `missingTools` field on a cell's refusal of a molecule, which the host would check against the molecule's declared tools before excluding non-holders on the re-plan. It needs a verdict schema and prompt change, and a replay.
- One run of this goal can now exhaust a 5-hour window alone when it goes wrong ($42 of Sonnet).

Deep rerun `c2a237fd` (2026-12-08, release `f9c80f97`, same models): DELIVERED in 38.6 min, $16.09, 90 calls (reference `10efc325`: 24.0 min, $8.45). Acceptance approved at the first attempt, all 8 criteria met.
- No reviewer fault, so no told re-read: the host's note is still unseen on a classification fault in production.
- Inspection round 7.9 min (usual about 2.5): Opus asked again for browser measurements at both widths; this time the cell sent them to Water, which has the browser (two sequential runs, 3.4 and 1.4 min). No refusal.
- 12.4 min (20.8 to 33.2) on ONE wrong parent test. The Haiku cell's suite `224d301e14f7647a` for a verification-only subtask asserted that the seed fixture `dvf-commune-sample.fixture.json` has a `mois` property (it has `d`); the root's review on Sonnet approved it. Methane (2) then Cholesterol (3) passed their own work and were refused on that test each time; none disputed it (`suiteDisputes` 0; their reports named another deviation, `/dist/index.html` 404). A repair plan was refused as "verification-only" (22.7). The repeat-rejection window (3) is per child, so changing child restarted it. The cell then took over (3.5 min on Sonnet) and EDITED THE SEED FIXTURE to add a `mois` alias so its own test passed: the delivery carries that field. One more case for [[suite-dispute-measurement]]; nothing built.
- Haiku cell subtasks: 3 in the inspection round, 3 + 5 sequential in the implementation phase.

Queued 69 min before starting: Atoma Compute was open but disconnected since the Mac slept at 06:38 UTC. Fixed the same day: a queued Compute run now says what its computer waits for (run `computeWaiting`, status message, task line, run card, `execution` on `atoma_project_readiness`), and the app reconnects on wake. Before starting a run on Compute, read `atoma_project_readiness` → `execution.state`.

Re-plan effort (2026-12-08, commit `0f1bced9`, record `records/measurements/replan-effort-2026-12-08.md`): a molecule's plan asked again after a refused plan or execution names `medium` (`RETRY_PLAN_EFFORT`). Before: 34 such plans in the 7 recent traces took 35.6 min against 28.8 for 136 first plans. Replay of the 14 longest, two passes an arm: 1,138 s against 2,721 s, 26 of 28 parsed in each arm, 22 approvals against 23. Remediation-pass plans, reasoning plans and the retried execution untouched (unmeasured). Check registered over the next 20 production runs. Replay script: scratchpad `replan-effort.mts <default|medium|low> <label> [concurrency] [max]`, which substitutes the new plan into the recorded review request.
Next candidates seen in `c2a237fd`, unmeasured: the retried EXECUTION at the default effort; 4.4 min between the end of the inspection round and the first implementation execution (root plan 1.7 min, five root reviews of cell plans 3.5 min in total, three Haiku cell plans).

Root reviews of cell plans (census 2026-12-08): the review is already at `medium` (47 s median, 88% of its output tokens are hidden reasoning; `low` was ruled out on 2026-12-06). The cost is refusals: 23 refused of 54 reviews in the 7 recent traces, 32.5 min of cell re-plans and re-reviews on the critical path (10% of wall). Not Haiku-specific: since 2026-10-20 first-review refusal is 55 of 112 ladders for gpt-5.6-terra cells reviewed by luna, 18 of 23 for Sonnet cells reviewed by Haiku, 7 of 16 for Haiku cells reviewed by Sonnet; 2.6 to 3.4 reviews per cell plan. Causes of the 23: 11 suites the runner cannot run (child process 6, hardcoded server or missing module 4, placeholder 1), 5 out-of-scope subtasks, 4 missing integration suite on the join, 3 fan-out structure.
Built from it (commit after `0f1bced9`, "Refuse before review a parent suite that cannot load or spawn"): zero-token precheck findings for a `node:` specifier Node lacks (every time) and a runtime import of `node:child_process` not mocked (once per planner, then a host fact). 8 plans in 588 runs, all refused by their review. A first version refusing the import every time was reworked after an adversarial review (spy, assert-the-refusal, `vi.mock(import(...))`).
Open and larger: why half of cell plans are refused. Untried: letting the review repair a suite defect instead of refusing (`planRepair` was used in 8 of 44 recent cell-plan reviews); `expect(true).toBe(true)` is NOT safe to refuse mechanically (2 of 7 such plans were approved).

REFUTED, not built (2026-12-08): a non-authoring `suite.remove` repair for the review. Replay of the 19 recent Sonnet refusals of cell plans with the repair rule extended (scratchpad `review-remove.mts <control|remove> <label>`): 2 of 19 became approvals with the repair, both in one ladder of `11497a76`; the control refused 18 of 19 again; the extended arm took 1,047 s against 805 s. The other refusals keep a coverage defect that only suite bytes answer (stage B of `records/designs/replan-loop-2026-10-23.md`, an open owner decision).
Seen on the way, unmeasured: Haiku cells never answer a refusal with `planDeltas` (offered 26 times in the 7 recent traces, used 0; Opus roots used it 2 of 5). Every cell re-plan is a whole plan, 20 to 66 s, and some re-introduce defects (`11497a76`: unexecutable suites replaced by `expect(true).toBe(true)`).

REFUTED, not built (2026-12-08): getting Haiku cells to answer a refusal with `planDeltas`. Replay of the 25 recorded Haiku cell re-plans that were offered deltas (scratchpad `cellreplan-deltas.mts <control|prefer|shape> <label>`, production parser against the retained previous plan, recovered by digest for all 25):
- as recorded: 0 delta replies, 25 of 25 parse, 4 of the 74 suites of the refused plans kept byte for byte, median 41 s;
- a closing line that prefers deltas: 1 delta reply (8 s, its 2 suites kept), 5 of 74 kept, median 37 s;
- the delta reply stated as the shape of a revision: 22 delta replies, 14 of them refused by the schema (13 carry three to eight suite deltas where the bound is two, `PLAN_DELTAS_SUITE_MAX`; 1 for another cause), and the 8 that parse kept 1 of 16 suites; median 32 s.
Reading: Haiku rewrites every suite whatever the reply form; the wording only moves the rewrite into deltas the bound refuses. The cost of a refused cell plan is that rewrite, not the form. Untried: a cell's re-plan written by the tier-1 model (a model-selection change, owner's), raising `PLAN_DELTAS_SUITE_MAX`, or stage B.

REFUTED, not built (2026-12-08): a cell's re-plan after a refusal written by Sonnet in place of Haiku. Same 25 prompts on `own:anthropic:sonnet` at `medium` (`MODEL=own:anthropic:sonnet tsx cellreplan-deltas.mts control sonnet-control`): 10 delta replies of 25, all valid (the firmer wording changes nothing for Sonnet: 10 of 25), 25 of 25 parse, 17 of 74 suites kept (Haiku 4), but median 63 s against 41 s (1,935 s against 1,068 s). Its plans put in place of the recorded plan in the root review recorded next (`cellreplan-review.mts sonnet-control`; that request's host-facts block still describes the recorded plan): on the 13 pairs of one branch, 11 approved against 10 for Haiku's recorded plans. No fewer refusal rounds for 22 s more a re-plan.
Pitfall met again: pair a cell's plan with ITS review by `branchId`, never by the cell's name: 5 of 18 pairs by name were a sibling branch's review, and each read as "this plan addresses the wrong defect".
Closed for now: the cell-plan refusal bucket (about 10% of recent wall time) has no cheap lever left; what remains is stage B (reviewer-authored suites), an owner decision.
Next, both spend the Claude window: one deep rerun to read today's two changes in production (re-plan at `medium`, the suite precheck), then the retried and fallback EXECUTIONS at the default effort (47.8 min in the 7 recent traces), which need whole local runs.

Deep rerun `abcff108` (2026-12-08 evening, release `58e4d4f5`, same models): DELIVERED in 38.8 min, $17.49, 100 calls, 8 of 8 criteria met (`c2a237fd`: 38.6 min $16.09; `10efc325`: 24.0 min $8.45). Inspection round under 10 min. Molecule re-plans now served at `medium`: 7, median 17 s (51 s before). The suite precheck refused one plan for child_process before review (2 mentions in the trace). Root reviews of cell plans: 9, 6 refused, 7.0 min; the cell-plan refusal bucket is unchanged.
Earlier the same evening I cancelled `355a51bd` at 10.4 min by mistake: its root wrote no inspection round (no `replanAfter`), so the "inspection over 10 min" rule did not apply. Apply that rule only when the first root plan carries `replanAfter: true`.

Stage B measured 2026-12-10 (`records/measurements/reviewer-authored-suites-2026-12-10.md`): reviewer allowed to rewrite up to two suites; 28 recent refusals replayed → 19 still refused, 6 approved with a rewritten suite, 3 otherwise. Of the 3 rewritten suites runnable on an accepted delivery, 1 was wrong (asserted the mapped `live.ts` shape on the raw-API mirror, the `c2a237fd` defect class). Recommended to the owner: do not build. Scripts: scratchpad `review-authors.mts`, deliveries copied under scratchpad `deliveries/`.

How to measure locally (one run at a time, never in parallel):
- `scratchpad/traces/localrun.mjs <worktree> <label> <seedDir|none> <goalFile>`, with Decision off and no container.
- The worktree `/Users/mgtf/dev/atoma-wt-rrc` has a real `node_modules`, on branch `run-speed-next` at main.
- Replay a recorded call through the production transport: `scratchpad/plan-replay.mts` and `scratchpad/review-replay.mts`. For Haiku, replay with thinking disabled.

The scratchpad is session-specific (`/private/tmp/claude-501/-Users-mgtf-dev-atoma/e5cadb6b-…/scratchpad`) and may be gone. Rebuild the scripts from these descriptions if needed.

Related: [[run-speed-plan-2026-10-29]], [[root-review-model-2026-12-06]], [[dvf-live-run-2026-12-01]], [[criteria-absolute-invariants]].
