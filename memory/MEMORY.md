# Memory index

## How to work
- [Quality and quota](quota-quality-priority.md) — 2026-10-22: finish authorized work thoroughly; no early delivery or repeated approval merely to save quota
- [Push to prod authorized](push-to-prod-authorized.md) — I push to main (= prod) myself after verifying, fetch+rebase first; watch CI + deploy
- [Always admit Compute versions](compute-admission-standing.md) — 2026-12-08 owner order; since 2026-12-11 the release workflow admits by itself (`admit` job): check it is green, image digests stay manual
- [Prod SSH authorized](prod-ssh-authorized.md) — ssh mgf@atoma.run + sudo for diagnosis; ask before restarting Docker/services
- [Shared Claude session limit](shared-claude-session-limit.md) — subagents and own:anthropic runs share one limit (runs killed 2026-10-16, 2026-12-07): warn before a run after heavy agent work
- [Verification discipline](verification-speed.md) — 2026-10-20: thorough checks before pushing; follow all relevant CI, desktop packaging and deploy jobs to completion; fix failures
- [No cooling-off](no-cooling-off.md) — fix incidents in-session, but adversarially review every gate/prompt rule/parser salvage first
- [Beta rules not fixed](beta-rules-not-fixed.md) — 2026-10-16: I decide owner-level design choices myself; documented rules and AGENTS.md can change if evidence says so
- [Approved plan over repo rule](approved-plan-over-repo-rule.md) — 2026-12-21: a rule or test that contradicts an item the owner just approved is a question to ask, never a variant of my own
- [Shared checkout staging](shared-checkout-staging.md) — stage only my paths; never reset --hard/stash/pull --rebase the shared tree; push only my origin/main..HEAD
- [Worktree junction hazard](worktree-junction-hazard.md) — remove node_modules junctions before `git worktree remove --force`
- [Validation runs too slow](validation-runs-too-slow.md) — 2026-10-24: pure validations go local or short-depth; deep Attica runs only for work that changes files
- [Reader-facing docs](reader-facing-docs.md) — delivered docs carry no verification evidence; remove earlier runs' evidence on edit
- [No full suite beside Compute](no-full-suite-beside-compute.md) — 2026-10-30: full npm test filled the Mac's disk and killed live Compute run 3a81397b; targeted tests only while a run is live
- [Conflicting instructions across sessions](conflicting-instructions-across-sessions.md) — 2026-11-10: read a peer's note, never revert its deploy, ask the owner
- [Criteria absolute invariants](criteria-absolute-invariants.md) — 2026-12-05: state a run invariant as a measured number, never "as before"; run 3a171cf3 ended partial on that wording
- [Showcase English only](showcase-english-only.md) — 2026-12-06: list a project only if every delivered title and request is English; write showable goals in English
- [Commit message skip marker](commit-message-skip-marker.md) — 2026-12-11: quoting the bracketed skip-ci marker in a commit message skips CI and deploy; check a CI run exists after each push
- [Graphify local graph](graphify-local-graph.md) — 2026-12-12: local graph only, hosted Graphify dropped; `graphify explain "<symbol>"` over graphify-out/ before grepping for structure; not records/benchmark/demo-film

## Current work
- [Run speed handoff](run-speed-handoff-2026-12-06.md) — 2026-12-07: READ FIRST for run-time work; 10efc325 delivered 24 min $8.45, 00a549a9 failed at 110 min (browser work sent to molecules without a browser), c2a237fd delivered 38.6 min $16.09 (12.4 min on one wrong parent test; the cell then edited the seed fixture to pass it)
- [Showcase in English](showcase-english-2026-12-06.md) — 2026-12-06: runs printed from stored English renditions; DVF listed; count with the founder join
- [Root review model](root-review-model-2026-12-06.md) — 2026-12-06: 022520f5 failed in the root plan ladder; fixes a4b37082 + 21d6c0c9; ladder bound open
- [Compute worker release](compute-worker-release-2026-12-05.md) — 2026-12-06: 0.5.312 published + admitted (5253c8d1); a comment edit in a bundled file publishes a preview
- [DVF live run](dvf-live-run-2026-12-01.md) — 2026-12-06: b7b97724 accepted and published 3ed3dae6, now the reference; Claude replay needs thinking off
- [Open egress](open-egress-2026-11-28.md) — 2026-11-28: open egress by default for previews, hosted apps and Compute (13053a39, 5628daf9)
- [Host models on Claude](host-models-claude-2026-11-27.md) — 2026-11-27: Codex subscription dropped; prod L2/L3, analyst, mender on sub:anthropic; executor holds analyst + run defaults
- [Holiday-home showcase](holiday-home-showcase.md) — 2026-11-15: listed anonymously (run 0792f9fd); hide before any file-writing run
- [Wit deliverables](wit-deliverables.md) — 2026-11-10: worker integration live as cfad746c, owner tests it in production; platform-admin reporting projects bounded, audited trace receipts
- [Direct depth branch](direct-depth-2026-11-01.md) — CLOSED 2026-11-10: owner declined shipping it; feat/direct-depth stays an unmerged archive (rounds 16-17, narrowed TS rule live only there)
- [Round 15 result](benchmark-round15-result-2026-11-01.md) — 2026-11-01: H15 refuted (3/6 vs 3/6, 6.6× cost); README updated; single-agent default + learning-off DECLINED by the owner 2026-11-10
- [Round 15 calibration](benchmark-round15-calibration-2026-10-31.md) — 2026-10-31: only attica-challenge retained (terra 2/3); config + scorer ready
- [TypeScript rule over goal prohibition](typescript-rule-over-goal-prohibition.md) — 2026-10-31: strict TS wins over "do not rewrite"; goals must not forbid it
- [Benchmark rounds 13-14](benchmark-round13-14-2026-10-31.md) — 2026-10-31: H13/H14 refuted (controls 7/7 $0.14-0.19 vs atoma 6/7 $1.45); no new gate until supervision pays
- [Server multilingual Haystack](server-multilingual-haystack-2026-10-30.md) — 2026-10-30: server search now E5/mMARCO like Compute (26/26 vs 16/26); env backup kept; activated by deploy of e316edbf
- [Run speed plan](run-speed-plan-2026-10-29.md) — 2026-12-06: levers 1-5 live (c94fbf2d); checks over the next 20 prod runs
- [CI native headers and glob](ci-native-headers-and-glob-2026-10-31.md) — 2026-10-31: repair the audit and fresh-container ENOSPC blockers; exact packaging and offline native-build regressions
- [Attica connection stability](attica-ingress-disconnections-2026-10-31.md) — 2026-10-31: nginx compression deployed, live check healthy
- [Attica hosted control restored](attica-hosted-control-oom-2026-10-29.md) — 2026-10-29: OOM loop fixed directly; 1,010 listings retained; emergency runtime override recorded; no run or collection
- [Attica same-checkpoint repair](attica-same-checkpoint-repair-2026-10-29.md) — replay inconclusive at token ceiling, no accepted delivery
- [Three run wastes fixed](three-run-wastes-2026-10-26.md) — 2026-10-26: pushed 1b25b2b4; pre-registered checks on next Attica runs
- [Project chat deployments](project-chat-deployments-2026-10-26.md) — 2026-10-26: chat tells deployments from row facts, accepted card stops asking (5e2943d8); history only on ?history=1
- [Attica run 51c4e71d](attica-run-51c4e71d-2026-10-26.md) — 2026-10-26: fixes d63cbdc6; bd071108 accepted+online; follow-up measurement filed (worker fixes untested until a run on Compute 0.4.141)
- [Attica run 40c20c5d analysis](attica-run-40c20c5d-analysis.md) — 2026-10-25: four defects fixed and deployed (6827f98e), Compute 0.4.128 installed; run finalized (partial) by the owner
- [Hosted update stays explicit](hosted-update-explicit.md) — 2026-10-25: no auto-deploy on acceptance; one-click update with prepare-before-stop and visitor hold shipped (be1790c0)
- [Compute results plain experience](compute-results-plain-experience.md) — 2026-10-25: results transfer automatically, waiting runs explained plainly everywhere (44c85654)
- [Attica reboot analysis](attica-2428-reboot-analysis.md) — 2026-10-23: run2428 fully read; false Git refusals, dependency setup, weak stale-response proof demonstrated with a mutant; no relaunch
- [Assayer recovery](assayer-recovery-2026-10-23.md) — 2026-10-23: launch/reporting fixed; first paired evaluation neutral; handoff verified in prod
- [CI critical path](ci-critical-path-state.md) — 2026-10-24: test job sharded ×3, skeleton smoke concurrent; static job (~5 min) is now the longer half; how to read CI timing
- [Test suite speed](test-suite-speed.md) — 2026-10-23: 299 s → 95 s on the Mac; CPU-bound at 12 workers, 14+ oversubscribe; next lever is less work per file
- [Manually published seed](publication-manual-seed.md) — exact selected seed bytes at the live head are a valid publication base; retain concurrent client edits
- [Root remediation receipts](root-remediation-command-evidence.md) — 2026-10-23: retain historical command results after a README repair; no Attica test replay
- [Replan loop diagnosis 2026-10-23](replan-loop-2026-10-23.md) — runs stall 31-37 min before executing; structural gains need owner decisions
- [Attica 48k and five-hour restart](attica-five-hour-session-2026-10-22.md) — 2026-10-22: sessions CLOSED; 48k change deployed f9d71587; follow-up records in records/incidents/attica-48k-followup-2026-10-22/
- [Attica five-hour session](attica-five-hour-session-2026-10-21.md) — ACTIVE until23:33:16UTC; autonomous run/fix/push/deploy loop; e1e9face branch CI before first next run
- [Attica renewed loop](attica-renewed-loop-2026-10-21.md) — two runs partial; three fixes deployed at 203fe75a; no active run
- [Compute content releases](compute-content-releases-2026-10-21.md) — pushed 5398d558; CI + deploy green; content gate passes all OS; pre-existing Resources smoke blocks AC publication
- [Attica three-hour loop](attica-loop-2026-10-21.md) — PAUSED by the owner 2026-10-21; no runs without renewed authorization
- [Independent run executors](independent-run-executors-2026-10-21.md) — version coexistence deployed; compatible releases never drain globally
- [Complete evidence reading](complete-evidence-reading.md) — 2026-10-22: full gzip archives, validator page/search requests, model-sized active context, historical-only checkpoint restoration
- [Explicit app and terminal previews](preview-app-terminal-2026-10-21.md) — no automatic shell fallback; strict executor classification
- [Atoma Compute implementation](atoma-compute-state.md) — 2026-10-18: Electron companion in 13 languages on Mac ARM/Intel and Windows; unsigned installers
- [Crystal caustic state](crystal-caustic-state.md) — 2026-10-17: facing + caustic fixes committed locally (50c15882, dfa4c921), not pushed; strokes invisible, 3 options to test
- [Parent-tests review fixes state](parent-tests-review-fixes-state.md) — deployed; 10-17: outside-copy absent paths, suite regex check, review host facts (532d6e35), dispute count (21b0e5ce)
- [Left-aside items state](left-aside-items-state.md) — 2026-10-18: all 5 items shipped, 6 commits owe an adversarial review (RO mount first)
- [Suite module reach](suite-module-reach.md) — 2026-10-17: host fact names written modules no suite reaches; gate passed; stop rule to apply
- [Suite dispute measurement](suite-dispute-measurement.md) — pre-registered: ≥20 disputes, ≥50% wrong suites before any line or routing; standstill (one version) counted apart since 2026-12-08; census 4 in 588 runs
- [Read runs](read-runs.md) — 10-17: atoma_run_start readRunIds copies other runs to .atoma-runs/node_modules/<id>/; host compares criteria-named files
- [Account plan screen](account-plan-screen.md) — Your plan screen; org plan set by operator `auth set-plan` (2026-10-16); Pro/Team drop the Atoma mark
- [Project deployment](project-deployment.md) — none (default), Atoma or external; admin rename of a hosted address → permanent 308 (2026-10-15)
- [Attica run delegation](attica-run-delegation.md) — 2026-10-15: I draft and start Attica runs myself and fix Atoma defects found
- [Attica regression repair](attica-three-regressions-2026-10-20.md) — 2026-10-20 DONE: fix 7548682, verification 2df30c19 delivered, c1-c4 met
- [Property scraping priority](property-scraping-priority.md) — 2026-10-14: xe.gr first, Spitogatos paused; build the product through Atoma runs
- [Spitogatos VPN probe](spitogatos-vpn-probe.md) — 2026-10-14: works only via reverse SOCKS + real Chrome + one human hCaptcha; NordVPN still 403
- [Supervisor mender state](supervisor-mender-state.md) — no mender PR since #20: analyst drops proposedFix; p8 citation pass shipped, cite-only proposal open
- [Decision calibration 2026-10-10](jev-calibration-2026-10-10.md) — threshold readings, effort bar 0.6 shipped, holdout reading ≈10-27
- [Edge compression state](edge-compression-state.md) — 2026-10-14: nginx gzip+brotli live, MCP stays identity, ETag/304 on polled lists

- [Directory submission state](directory-submission-state.md) — 2026-10-16: legal pages + domain route live; owner owes reviewer account, OpenAI verification, token, demo, legal review

## Machines and hosts
- [Prod root disk and OpenClaw](prod-root-disk-openclaw-2026-11-10.md) — 2026-11-10: root sdb1 full stopped every run; OpenClaw update loop backups in ~mgf/.nvm; 9 GB freed, loop NOT fixed
- [Machine setup](machine-setup.md) — the Windows machine: WSL2/Debian, Node 24 at ~/.local/node24, disk-space rule
- [Windows portability state](windows-portability-state.md) — audit verdicts, open defects, report URL
- [Public domain atoma.run](public-domain-atoma-run.md) — VPS 46.225.4.14; atoma.iotanet.net still proxies (no 301)
- [Server dev checkout](server-dev-checkout.md) — ~/dev/atoma on the server's 50 GB volume
- [Prod image retention](prod-image-retention-2026-12-06.md) — 2026-12-06: Docker store hit 96%; activator prunes worker images; reinstall /usr/local/sbin/atoma-deploy after edits
- [Deploy pipeline state](deploy-pipeline-state.md) — independent executors; legacy releases drain; read the deployed REVISION, not workflow HEAD
- [OpenClaw host on atoma.run](openclaw-host-atoma-run.md) — 2026-12-06: 2026.12.3 (stop the gateway first), Claude subscription, weekly backup; 3 automations on GLM owed

## Owner decisions and their state
- [Three tiers stay](three-tiers-stay-2026-11-10.md) — 2026-11-10: 3-tier split stays the default; single-agent declined; positioned for auditing runs
- [Parent-owned tests](parent-owned-tests.md) — L3 reviews L2-authored L1 tests; independent L2 branches must run in parallel
- [TypeScript applications](typescript-applications.md) — 2026-10-16: all JS-runtime apps, including existing ones, use strict TypeScript; migrate only Attica now
- [Supervisor replay exception](supervisor-replay-exception.md) — supervisor replays inherited web checks of static pages at root acceptance
- [Read-only phases](read-only-phases.md) — outputless root phases are photographed and restored by the host
- [Decision state](jev-decisions-state.md) — Decision decides in every run; ATOMA_JEV=0 is the off switch; stays on jev-1.13.0 (owner, 2026-12-07: nothing on Jev for now)
- [Decision naming](decision-naming.md) — 2026-10-15: readers see "Decision" (TypeSafe Jev); code/env/MCP/traces keep `jev`
- [Project chat acceptance](project-chat-acceptance.md) — the conversation is the one acceptance surface; L3 cost open
- [read_file absence answer](read-file-absence-answer.md) — an absent path/dir is an answer, not an error
- [Skill eval quota ok](skill-eval-quota-ok.md) — 2026-10-15: trigger eval + assayer (execution comparison) shipped; check prod banner for the assayer
- [Compiled skills prod state](compiled-skills-prod-state.md) — 1 script / 30 recipes; forced compilation and browser-for-scripts closed
- [Showcase curation](showcase-curation.md) — opt-in since 2026-10-10; DVF listed 2026-12-06 with English renditions; reruns never show; 2 projects left to the owner
- [Viz frame cost measurement](viz-frame-cost-measurement.md) — how to measure GPU frame cost; MSAA decision open

## Measurements with open items
- [Attica Haystack startup](attica-haystack-startup.md) — 2026-10-15: 6m29–6m53 before agents; 1,424 passages re-embedded on one CPU; cache implementation underway, production gain unmeasured
- [First refusals 2026-10-10](first-refusals-2026-10-10.md) — 118/275 first root refusals classified; E3 and false approvals open
- [edit_file manifest fix 2026-10-11](edit-file-manifest-2026-10-11.md) — 171/1198 failures; manifest loop fixed, other categories open
- [Production runs 2026-09-26/27](production-runs-2026-09-26.md) — hard width refusal undecided; MCP/WSL/heredoc gotchas
- [Delegation review replay](delegation-review-replay.md) — replay recorded root reviews offline via Codex on the Mac; 2026-10-16 measurements
- [Validator prompt replay](validator-prompt-replay.md) — PR #12 gave no gain; how to replay a verdict offline
- [Run titles state](run-titles-state.md) — short titles live since d1a1d71b; past runs not backfilled

## MCP
- [Codex MCP auth, third failure](codex-mcp-auth-2026-11-02.md) — 2026-11-02: fixed server-side (9677f478); owner runs codex mcp login atoma
- [MCP one surface](mcp-one-surface.md) — one HTTP /mcp, role tiers, bearer tokens; OAuth open
- [MCP two eras](mcp-two-eras.md) — serves 2026-07-28 beside 2025-11-25; health().clients decides when 2025 goes
- [MCP review 2026-10-03](mcp-review-2026-10-03.md) — fixes pushed; owner decisions still open
- [MCP Registry publication](mcp-registry-publication.md) — run.atoma/atoma; how to republish

## Legal and publishing
- [Public repo licensing](public-repo-licensing.md) — AGPL-3.0-only + CLA; skill-catalogue terms open
- [Business entity](business-entity.md) — Greek sole proprietorship; Greek law, copyright = the person
- [README video upload](readme-video-upload.md) — gh api upload to user-attachments
