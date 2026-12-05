# Decision takes the bounded decisions — owner decision 2026-09-28

The owner's words: "trust Jev, and we will see". Decision, TypeSafe's Jev model — a typed
decision model that answers Choice and yes/no (Noul) questions over a state,
far faster and cheaper than a model call — TAKES the bounded decisions of a
run wherever it can. It may be wrong; that is accepted. This record states
where it decides, what it cannot do, the rules it deliberately overrides, what
leaves the platform, how to operate it, and how to read the result.

## What was measured before deciding

Over the 39 production runs of 2026-09-26 to 2026-09-28 (27,428 s of wall time,
median run 554 s), the share of wall time during which a call of each role was
in flight:

| role | share | calls |
|---|---|---|
| execute | 85.4 % | 73 |
| plan | 4.0 % | 93 |
| validate-result | 2.8 % | 76 |
| prefilter | 2.3 % | 100 (median 5.8 s, p95 10.4 s per call) |
| validate-plan | 1.2 % | 39 |
| skill | 0.5 % | 21 |
| draft-checklist | 0.2 % | 5 |

The decisions Decision can take are at most about 6 % of a run's wall time. One
execution lasts about 320 s on average, so a wrong pick that costs an
execution costs some 60 prefilter decisions' worth of savings. The owner took
the decision with these numbers in hand.

## Where Decision decides

- **The prefilter** (`prefilterStrategy`): the L2 child catalog, the L3
  catalog (a routing hint to the strategy call there) and the skill catalog.
  After a cache miss, Decision picks a candidate — taken as a high-confidence reuse,
  with a `decomposable` flag from a second question on the agent catalog — or
  `none_of_these`, taken as an escalate. No model call then. Since the switch
  of 2026-09-29 (below) a pick Decision is unsure of — a lukewarm Choice, or a pick
  whose own `fits` question does not say yes — is the model's; at L3 it is no
  hint rather than a model call. When the model decides a skill pick, it is
  not offered the recipes Decision read as contradicting the task on files (below,
  2026-09-30). The mechanical
  guards the callers apply afterwards still apply: the L2 browser redirect,
  exclusions of children that already failed the task. Decision answers are never
  cached: the cache holds model decisions only, and a cached model decision is
  still served before Decision is asked — save one made on a catalog Decision narrowed,
  which is looked up after Decision withholds the same recipes again.
- **The approval half of plan and result validation** (L2 and L3,
  `jevApproval`). Decision is asked only where a fast path is already admissible:
  after the mechanical gates, with no gate finding, no uncovered proof
  obligation, and a ground-truth probe that requires no review — the trust fast
  path's eligibility without its earned counter. A yes approves with no model
  call. A no, or no answer, runs the model validator exactly as before, and it
  is the model that writes the remediation a refusal needs. Since the switch
  Decision reads the model validator's own evidence lines — transport-observed
  only, never the child's declared probes — and a yes means every requirement
  shown (or, for a plan, covered) and no flag raised.

- **The twin guard at learn time** (`SkillLifecycle.jevTwinOf`): before a
  distilled recipe is saved, Decision is asked whether it duplicates one it would
  compete with — the visible catalog for a task recipe, the molecule's recovery
  recipes for an event one — since the switch, one pairwise Score per existing
  recipe. A twin is not saved. This is the one Decision answer
  whose error is cheap by construction: a wrong "twin" costs a lesson, a
  missed twin costs what the catalog already pays today. The production
  catalog held three recovery twins on Glucose on 2026-09-28, and the lexical
  similarity of `skills stats --sim` still cannot tell twins from look-alikes
  (the lowest twin pair scored 0.21, a pair of different recipes 0.27).
- **The reasoning effort of a molecule's execution** (`L1Atom.executionEffort`,
  since 2026-10-06, below): `low` or `high` on a decisive pair of answers,
  the call's own effort otherwise.

## Where it does not

- **Root delivery acceptance.** Its contract forces a semantic review (a user
  list is always read, a profile without a floor is always reviewed), and a
  delivery is published to the customer's repository automatically. It stays
  the model's, and it is the net under every Decision approval below it.
- **Anything that writes text**: plans, execution, recipes, the acceptance
  checklist, remediation. Decision generates none; for an execution it sets the
  effort the model is given, never what the model writes.

## Rules this overrides, on purpose

- src/atoms: "never introduce fuzzy matching without first adding validation
  above the prefilter fast path". A Decision reuse at L2 synthesises the same
  one-subtask plan as a model reuse, and that plan skips plan validation.
- src/atoms: "atom trust fast paths require the configured consecutive
  approved-result threshold". The Decision fast path requires no earned counter.
- A Decision approval is an ordinary approval: it credits atom trust, and a skill
  that drove the run, exactly like the trust fast path — which has no
  adherence signal either. A wrong approval therefore also inflates trust,
  which can later open the counter-based trust fast path. That compounding is
  part of what "we will see" watches.
- ONE consequence is withheld (`PositiveVerdict.viaJev`): a run only Decision
  approved does not distil a NEW recipe. Compile-at-learn makes a learned
  script dispatchable from its first match, platform-wide and with no
  validator, so without this a single wrong Decision yes on a first run would have
  become a validator-free script in every organisation's runs. Recovery recipes
  are learned only after a model validator's refusal, so they keep one. This
  is a line drawn beside the owner's decision, not inside it: removing the
  condition in `L2Atom`'s `onApproved` restores learning.

## Failure behaviour

- A decision waits at most `JEV_DECISION_TIMEOUT_MS` (2 s) for Decision, then the
  model takes it. A 408, 429 or 5xx is retried once when the wait the service
  asks for (`retry-after-ms`, `retry-after`) still fits that budget, as
  TypeSafe's API reference asks for 429 and 529; a request retried into an
  answer is not a failure. After three failed calls in a run — counted over the whole
  run, never reset by a success, so neither parallel lanes nor a flapping
  service escape it — the run stops asking and records `skipped`. The worst
  case is three timeouts per run. A slow service that still answers under 2 s
  costs up to 2 s per decision, and on a Decision "no" that wait precedes the model
  call.
- A cancelled run sends nothing. A recorder or a decider that throws leaves
  the decision to the model.

## What is recorded

One `jev` trace event per decision asked, answered or not: the role
(`prefilter`, `validate-plan`, `validate-result`, `learn-skill`,
`learn-event-skill`), the candidates, Decision's choice
with its distribution, its yes-probabilities by question (an approval's
`acceptable` is its weakest requirement or flag) and a twin check's pairwise
scores, the OUTCOME (`picked <t>`, `picked none_of_these`, `approved`,
`model decides (<why>)`, `no hint (<why>)` at L3, `deferred to the model
(<why>)`, `not saved: twin of <id>`, `saved: new recipe`, `saved as before`),
a `failure` when there was no usable answer, TypeSafe's `x-typesafe-request-id`
(what its support asks for), duration, usage and cost. A
prefilter outcome is what Decision PICKED, not the route: the L2 browser redirect
may still change the child, and at L3 a pick is only a hint — the route taken
is the child whose `plan` llm event follows in the same lane. The field is
`failure`, never `error`: the analyst's digest reads any event `error` as a run
error. Cost is `estimateCostUsd` on `JEV_PRICES` (0.042 USD per million input
tokens, output free: TypeSafe's models page read 2026-09-29, which the
Cloudflare Workers AI listing of 2026-09-28 matches), recorded on the event and
kept out of the run's LLM totals. Requests name the versioned model
`jev-1.13.0`, never the `jev-latest` alias: the alias moves when TypeSafe ships
a release, and its models page says to pin the version once thresholds are
tuned against it. `servedModel` on each event is what answered.

In the run view each event is a near-white `Decision · <role>` card with its own
`JEV` filter chip, shown only on a run that holds one (2026-09-29; until then
the card fell to the generic branch: title `jev`, no body, a bare clock). The
body is the outcome and any failure; the badge is read FROM the outcome
strings above (`→ <pick>`, `✓ approved`, `↑ model decides` for any deferral,
`↑ escalate` for `none_of_these` and `no hint`, `✕ duplicate recipe`,
`✓ new recipe`; none for `saved as before`), reading a deferral by its prefix,
so rewording one in `src/core/jevQuestions.ts` fails
`tests/jev-decisions.test.ts`, which renders cards from the real decider
through the real recorder.

## Who lets Decision decide, and what leaves the platform

- EVERY run lets Decision decide — every organisation's project runs, existing or
  new, operator runs, local runs, benchmark attempts — whenever its
  environment holds `TYPESAFE_API_KEY`, unless the PLATFORM switch
  `ATOMA_JEV=0` is set on the host (owner decision of 2026-09-30, below). The
  coordinator forwards the key and `ATOMA_JEV=1` into every project run, or
  `ATOMA_JEV=0` when the platform switch is off; operator runs inherit the
  host's environment, switch included. Until 2026-09-30 only the organisations
  the host named in `ATOMA_JEV_ORGS` did, and an operator run needed
  `ATOMA_JEV=1` by hand.
- Each question sends TypeSafe the decision's state: the task text and
  constraints; for the prefilter, the candidates' descriptions, which come
  from the platform commons (capability descriptions, and the ids, descriptions
  and "when to use" lines of recipes distilled from ANY organisation's runs);
  for a validation, the plan or the result (summary and output capped
  separately), its recorded evidence (newest observations kept first, as the
  model validator budgets them) and the ground-truth block (head and tail).
  Since 2026-09-30 that is every organisation's run content, not only the
  operator's, and the service terms (`docs/platform-commons-terms.md`) say so.
- TypeSafe's legal page (docs.typesafe.ai/legal) offers zero data retention to
  enterprise customers on request, commits not to train on customer data
  without consent, and reserves the right to process telemetry, classifications
  included. A direct-API account must be assumed to have its requests retained.
- The key never reaches what a model can run: tool subprocesses get the
  allowlisted sandbox environment, Codex transports an allowlisted snapshot,
  containers explicit variables. A Claude Code subscription child inherits the
  run's environment minus `ANTHROPIC_*`, so it holds the key, with no tools.

## Operating it

On the host, in `/home/atoma/config/atoma.env`:

```dotenv
TYPESAFE_API_KEY=<key>
# ATOMA_JEV=0   # the platform switch: uncomment to turn Decision off for every run
```

`ATOMA_JEV_ORGS` is no longer read; the boot line says so while it is still
there. A change takes effect when the service next starts, which a deployment
does after its preflight. `ATOMA_JEV=0` (or removing the key) and a restart
hand every NEW decision back to the model without a code change. It does not
undo what Decision's answers already earned: trust counters credited on Decision
approvals are platform-wide and carry no provenance. Reverting them means
reconstructing them from the traces (a `jev` event with outcome `approved`
followed by that child's `recordSuccess`) and correcting the counters by hand.
The server says at boot whether Decision decides (`describeJevAdmission`: "jev:
deciding in every run", or why it is off), and every run writes to its log
either `[atoma runner] jev: deciding` or why not (`ATOMA_JEV=0`, or the key
absent) — readable through `atoma_run_trace` with `section: log`. The service
reads `atoma.env` only when it starts: a line added after the last start waits
for the next deployment or a restart.

## First production runs, 2026-09-29

- `455a4f43` (revision `e461fb6`): no `jev` event. The host line had been
  added after the service's last start, and nothing said so — hence the boot
  and run-log lines above.
- `a5e5f2a1` (short, notes API, `a4265d0`): Decision took both prefilter decisions,
  Methane at 0.81 in 433 ms and `build-in-memory-json-api` at 0.64 in 263 ms,
  where the model had taken 4.7 s and 6.0 s on the previous run of the same
  project. 4 model calls, delivered. Methane is trusted, so no approval was
  Decision's.
- `3e4aaed1` (deep, static page, new project): eight Decision answers, 214–433 ms
  each — the L3 hint, two child and two recipe picks, one plan and two result
  approvals (p = 0.73 and 0.87) — then root acceptance approved the delivery.
  7 model calls. Tracheid's third consecutive success came from a Decision
  approval, so its next result took the trust fast path: the compounding
  named above, observed on the first deep run. One literal pick: the README
  phase went to Benzene (0.92, "project documentation" in its description)
  over Ammonia (0.04); it did the work, with one needless documentation search.
- `45d27925` / `235a1935` (CLI, new project): Ammonia picked, no recipe fit
  (`none_of_these`), the twin guard judged the distilled recipe new, and the
  next run of the project had Decision pick that recipe at 0.86 — learn, check,
  reuse, end to end.
- `46d8e11e` (deep, full-stack guestbook): thirteen Decision answers, seven of
  them approvals; Protoplast became trusted on Decision approvals alone. The
  README phase went to Benzene again, the second time in two, so the agent
  question now asks for the candidate with the FEWEST capabilities the task
  does not use. The child pick was Ethanol, an untrusted clone whose
  description is identical to CarbonDioxide's: Decision cannot tell them apart any
  more than the model could — the open catalogue question of 2026-09-16.
- `dbfaf275` (deep, guestbook DELETE): the child pick had a raw confidence of
  0.15 — four full-stack clones at 0.19–0.23 — and "decomposable" at 0.6 bought
  a full Terra cell plan per phase (16 s and 23 s), the prefilter's savings
  spent again. Two fixes: a pick is now read over IDENTICAL descriptions (mass
  summed per description, the group's first candidate in catalog order, the
  canonical type, is taken), and the decomposition question carries the model
  prefilter's own criterion — genuinely orthogonal only — with a conservative
  0.8 threshold.
- `e9a60a26` (deep, guestbook PUT, after both fixes): "picked CarbonDioxide
  (first of 4 identical)", no decomposition, the trusted canonical's fast
  path — 506 s and 7 model calls where the same shape took 855 s and 9.
- `fd64b07e` (deep, pomodoro break mode): the page-changing phase got the
  verify-only `serve-and-validate-static-page` at 0.54 over
  `build-self-contained-static-page` at 0.40 — the build-versus-verify
  confusion the skills contract names — so the recipe question now asks first
  whether the task must change files. The README went to Benzene a third
  time, 0.75 over Ammonia at 0.24 (0.92 against 0.04 before the
  fewest-capabilities wording): the wording moves Decision, not past the line.
  Benzene is trusted now and does the work; left as it is.

## TypeSafe's documentation, read in full — 2026-09-29

The questions above were written from the API reference alone. The whole
documentation (docs.typesafe.ai, `llms-full.txt`: primitives, patterns,
cookbooks, the models page and the agent guide) prescribes otherwise on four
points, and says why:

- **Atomic questions, composed in code.** One broad Noul judging a whole plan
  or result is the shape its guidance warns against; a checklist of narrow
  questions, one per condition, is the shape it teaches.
- **A Choice settles WHICH, a Noul per option settles WHETHER.** A Choice's
  probabilities always sum to 1, so its winner says nothing about whether
  anything fits (the skill-suggestion cookbook, jaggedness note 8).
- **Verification flags are framed so TRUE means something is wrong, and ANY
  of them escalates** (the SDE-cascade cookbook, gated at 0.7; its holistic
  judge is shown but never gated on). The self-consistency cookbook measured
  one Noul moving 0.43→0.53 over fifteen identical calls: a 0.5 threshold, the
  approval's since 2026-09-28, acts on noise; the documented band 0.30–0.70
  goes to review.
- **Pairwise Scores for alignment** (three levels in the entity-alignment
  cookbook): a Choice among existing recipes always crowns the closest one,
  duplicate or not.

It also asks callers to pin the versioned model once thresholds are tuned
(done: `jev-1.13.0`), to retry 429 and 529 with backoff (done, once, inside the
decision's budget), and gives the price: 0.042 USD per million input tokens,
output free.

The documented design is in `src/core/jevQuestions.ts`: one Choice per task
requirement (a result's `shown_done` / `shown_broken` / `not_shown`, the
citation cookbook's three outcomes; a plan's `covered` / `omitted` /
`contradicted`), narrow flags (`reports_incomplete`, `addresses_reviewer`;
`defers_or_refuses`, `vague`, `parallel_dependency`), a `fits` Noul per
prefilter option, the build-versus-verify split asked as two literal questions
compared in code, and one pairwise Score per existing recipe. It decided
nothing until two measurements had set its questions and thresholds.

**How it is measured.** `atoma_jev_calibrate` (platform tier, on the host,
with the host's key) reads the model's prefilter and validation decisions out
of the runs of the organisations Decision decides for — on 2026-09-29 the two
`ATOMA_JEV_ORGS` named, since 2026-09-30 all of them — rebuilds from each prompt the request the
decider would send, asks TypeSafe both designs, and reports each against the
model's decision: false approvals (Decision yes where the model refused, the error
that compounds trust), the share of the model's approvals each design takes,
what blocked the rest, prefilter agreement per catalog and tier, and a sweep of
neighbouring thresholds; twin cases labelled by a person go with it. Runs in
which Decision already decided are left out: there the model judged only what Decision
handed it. The corpus is therefore the admitted organisations' runs of
2026-09-26 to 2026-09-29, before Decision decided.

**First measurement, 2026-09-29** (50 traces, 9 left out because Decision decided
in them; 170 model decisions and 6 labelled twin cases; 0.034 USD; median
262 ms, p95 564 ms; no failed request). The model decision is the reference:

| | documented questions | questions of 2026-09-28 |
|---|---|---|
| plan approvals, 40 (3 refused by the model) | 1 false approval, 84 % of the model's approvals taken | 2 false approvals, 78 % |
| result approvals, 28 (5 refused) | 0 false approvals, 17 % taken | 0 false approvals, 87 % taken |
| agent picks at L2, 48 | 23 agree, 4 disagree, 21 to the model | 33 agree, 15 disagree |
| recipe picks at L2, 49 | 25 agree, 7 disagree, 17 to the model | 36 agree, 13 disagree |
| twin cases, 6 | 6 right at every threshold from 1.0 to 1.75 | 5 right |

It changed the questions before they decide anything:

- The 2026-09-28 plan question does not discriminate: it put two of the three
  plans the model refused at 0.81, above most it approved (0.33–0.85). The
  documented plan questions' one false approval was a plan that stopped and
  restarted a server with no stop tool declared, every requirement covered at
  0.99 or above: a molecule's plan was also asked `needs_undeclared_tool`, the
  check the old question named and the documented set had lost.
- Its result question took 87 % of the approvals with none false, but on a
  thin line: the model's refusals read 0.12–0.47 and nine of its approvals
  0.48–0.59, inside the drift the self-consistency cookbook measured on
  identical calls.
- The documented result flag `contradicted_by_evidence` carried no signal —
  0.06–0.87 on results the model approved, 0.16–0.63 on those it refused —
  and blocked 18 of the 23 approvals. It was removed; what evidence
  contradicts is asked per requirement as `shown_broken`.
- Six recipe decisions the model reused escalated because every recipe's
  `fits` read under 0.3 (best 0.20–0.27): `noFit` became 0.2, which hands them
  to the model and leaves 2 of 49 recipe decisions in disagreement.

**Second measurement, 2026-09-29**, the same 170 decisions asked again with
those changes (0.034 USD). The 472 answers asked twice drifted by 0.00 at the
median and 0.17 at most, always in the middle band; one prefilter pick of 102
flipped, a near tie (0.34 against 0.32). The 2026-09-28 result question,
asked again, took 18 of the model's approvals where it had taken 20: its
boundary at 0.5 is where the drift is.

- `needs_undeclared_tool` does not work: it read 0.48 on the plan it was meant
  to catch and 0.75–0.92 on thirteen plans the model approved — Decision sees tool
  NAMES, not what they do. It is not asked; the one false plan approval stays,
  and the 2026-09-28 question makes it too.
- Without `contradicted_by_evidence` the result questions took 35 % of the
  model's approvals at a 0.8 bar and 48 % at 0.7, with no false approval at
  any bar from 0.6 to 0.9: the refused results read 0.19 or less on their
  weakest requirement, and the one that did not (0.83) reported itself
  incomplete (`reports_incomplete` 0.74).

**The switch, 2026-09-29.** The decider now asks the documented questions:

| threshold | value | why |
|---|---|---|
| `requirementShown` (result) | 0.7 | the documented band's edge; refusals at 0.19 or less, plus 0.17 of drift, stay far below |
| `requirementCovered` (plan) | 0.8 | a refused plan read 0.61 (then 0.58); 0.61 + 0.17 stays under 0.8 |
| `flag` | 0.3 | the band's lower edge: a false approval compounds trust, a deferral costs one model call |
| `pickConfidence`, `fit` | 0.5, 0.7 | agent picks: 21 agree, 4 disagree, 23 to the model; `fit` 0.5 takes ten more, three of them against the model |
| `noFit` | 0.2 | above |
| `twin` | 1.5 | right on all six cases from 1.0 to 1.75 |

What it trades, on these decisions: Decision takes about half the prefilter picks
it took (the rest go to the model, about 6 s each) and disagrees with the
model on 16 % of the agent picks it takes instead of 33 %; it approves 84 % of
the plans the model approves (78 % before) with one false approval instead of
two, and about half the results (87 % before, on the thin line above) with
none. The reading below restarts from this switch: the runs before it
measured another design.

## Every organisation, every run — owner decision 2026-09-30

The owner's words: "toutes les orgs, existantes ou nouvelles, et tous les runs
doivent utiliser Jev, ce n'est pas optionnel (on peut prévoir un flag au niveau
plateforme pour éventuellement désactiver Jev mais par défaut Jev doit être
activé)". Asked first whether organisations that are not the operator's should
be included — their decision states then reach TypeSafe, a processor they had
not been told about — the owner chose every organisation, knowing the service
terms must name TypeSafe.

- `ATOMA_JEV_ORGS` is no longer read. A host holding `TYPESAFE_API_KEY` lets
  Decision decide in every run it launches; `ATOMA_JEV=0` on the host is the one
  platform switch, and it reaches every run (`jevEnabled`, `jevDeciderFromEnv`).
- Benchmark attempts are runs too, so their atoma arms now decide with Decision.
  Rounds registered before 2026-09-30 ran without it; a round after it is a
  different system, and its write-up says so.
- The calibration reads every organisation's model decisions, each foreign
  organisation's read journaled as before.
- `docs/platform-commons-terms.md` states what reaches TypeSafe, dated the same
  day. The operator's privacy notice, which lives outside this repository,
  must name TypeSafe as a recipient too.

## The audit sample, 2026-09-30

The [October 7 review](../../records/measurements/jev-calibration-2026-10-07.md) later retained the 10%
plan sample and changed result approvals to a 100% audit census. The text
below records the original shared-rate policy.

Once Decision decides, the model judges only what Decision hands it, so nothing in a
trace says whether a Decision APPROVAL was right: TypeSafe's guidance is to test
thresholds against your own data, and after the switch there was none for
Decision's yes. So a share of Decision's approvals, `JEV_AUDIT_RATE` (10 %), is also
judged by the model validator — the very verdict each call site runs without
Decision — in the background, and recorded as a `jev-audit` llm event.

- It decides nothing. Decision's approval stands whatever the model says; a model
  refusal is counted as a Decision false approval, measured against the model.
- Its own role keeps it out of every reader that counts validations (friction,
  the run report, the calibration corpus), and tells the analyst what it is.
- It costs one model validation per audited approval, on the run's bill, and
  no wall time: the run waits for the audits still in flight only when it has
  finished, at most `JEV_AUDIT_SETTLE_MS` (60 s), before closing its trace.
- `atoma_jev_calibrate` reports the sample for any window — per subject, how
  many audited, how many the model refused, and which — and `auditsOnly: true`
  reads just that, without the key and without sending anything to TypeSafe.

## What the model is offered after a deferral, 2026-09-30

Decision refuses its own recipe pick when the recipe and the task read decisively
opposite on files: `task_changes_files` at or above `changesFiles` (0.7) and
the recipe's `changes_files` below `keepsFiles` (0.3), or the reverse. It then
handed the pick to the model with the whole catalog, and the model, never told
why, could take the very recipe Decision had refused.

Measured on every recipe deferral recorded since the files question was first
asked: 14 runs from 2026-09-29 to 2026-09-30, read from their `jev` events.
Three recipe picks went to the model; two had a contradicting recipe, both
times the verify-only `serve-and-validate-static-page` that Decision itself ranked
first (`changes_files` 0.16 and 0.17 against a task at 0.97). The model
injected it in 0a989a58, into a phase that had to change the page, and it
earned that phase's success credit; in 8606cf38 it chose the build recipe.
Every other recipe offered read between 0.92 and 0.96, so the same decisions
follow from any threshold pair across that gap. (Run fd64b07e of 2026-09-29
predates the question: Decision picked that recipe itself.)

The same reading now withholds every such recipe from the model's catalog
whenever the model decides a skill pick (`JevChoiceDeferral`): on those three
deferrals it changes the one wrong pick and nothing else. The trace outcome
names them (`…; not offered: <ids>`) and the `jev` event carries them as
`withheld`. Nothing changes when Decision picks, at L3, for agent catalogs, or for a
recipe or task read in the middle band. When nothing left fits — every
remaining recipe below `noFit`, or none remaining — Decision escalates itself,
`picked none_of_these (…; nothing else fits)`, badged as an escalation: the
worker runs unguided, which the prefilter prompt calls safe, rather than the
model being handed a catalog Decision reads as fitting nothing. A wrong withhold
therefore costs the model a narrower choice or the phase its guidance; a
wrong injection misleads the worker and credits the recipe for a run it did
not drive.

Known limit: a model decision cached for the whole catalog (up to seven days,
`src/atoms/prefilterCache.ts`) is still served before Decision is asked, so a
byte-identical subtask can still be handed a recipe Decision would withhold. The
runs that showed the rest: [production runs, 2026-09-30](../../records/incidents/production-runs-2026-09-30.md).

## Compilation eligibility: owner decision 2026-10-01

The owner explicitly asked to replace the lifetime `failures > 0` veto with
Decision and to retry frequently: Decision's cost is not a reason to park a recipe.
The production investigation found four LLM recipes blocked by this counter:
`build-in-memory-json-api`, `build-node-network-dashboard`,
`build-responsive-static-multipage-site`, and `patch-verified-static-ui`.
Those counters describe executions, sometimes of earlier recipe bodies; they
do not establish whether the current recipe can be encoded as a program.

`tryPromoteSkill` now asks Decision with the COMPLETE prompt it would send to the
compiler, plus the host's network capability. Three atomic Nouls ask about
execution-time semantic judgment, unavailable runtime capabilities, and
inputs/expectations left to invention. The runtime has no L1 tool RPC and
cannot install dependencies. A known executable workspace harness can make
a probe mechanical; merely naming a browser tool cannot. A missing future
workspace input can be a checked precondition, not a reason to reject the
recipe. Requests over 32,000 characters go directly to the compiler instead
of judging a truncated recipe.

The operating band, retained after the initial measurement below: an obstacle at or above 0.8
postpones the attempt; all obstacles at or below 0.2 allow a compile attempt;
the middle band leaves the decision to the compiler. These numbers do not
inherit the accuracy measured for routing or validation. This checkout has no
`TYPESAFE_API_KEY`; the owner explicitly authorised deployment followed by
testing in production, with a calibration MCP extension if useful. The
existing `atoma_jev_calibrate` now accepts `compilations`: up to 20 supplied
recipes, each repeated 1–5 times, using the live compiler prompt and Decision
question builder. It reads no run corpus in this mode, generates and executes
no script, and mutates no recipe. Expected labels stay local. `details` gives
the exact request hash and scores per sample; `resultIds` rereads them against
different thresholds for free. The existing four-minute budget and host
platform-admin permissions apply. A cancelled/budget-limited call reports
unasked cases rather than calling them correct. Tests cross the real MCP
SDK client, including schema limits, mutually exclusive modes and free rereads.

### Production measurement — 2026-10-01

Revision `7367f975f1afb6ba0201101874b19d85a6ca671d` passed the full CI and
deployed successfully. The MCP then reported all four historical-failure
recipes as `promotion-eligible`, preserving their failure counts (2, 3, 1,
2) and successes (24, 11, 2, 13); no reset was performed.

The [input corpus](../../records/measurements/jev-compilation-calibration-2026-10-01.json) was committed
before the first live measurement: 14 distinct recipes, 7 labelled compilable
and 7 not compilable, including the four production recipes and 10 authored
controls. Each was assessed three times. The only request correction before
the accepted call was `details.limit: 100 → 50`, the MCP pagination maximum;
the cases and labels did not change. No illustrative run result was invented.

The [saved MCP results](../../records/measurements/jev-compilation-results-2026-10-01.json) contain every
request hash, provider request ID, score, label and outcome. Decision served
`jev-1.13.0`: **42 answers, zero request failures, $0.006614**, median 258 ms,
p95 340 ms per request. Six positive recipes were allowed on all repeats
(18 evaluations). The existing browser-harness wrapper fell in the middle
band on all three repeats and was deferred to the compiler, never blocked.
All seven negative recipes were postponed on all repeats (21 evaluations).
Thus no false postponement or false allowance was observed against these
preassigned labels. The four production recipes remain non-compilable as
whole recipes in this sample; eligibility means their historical counters
no longer veto evaluation, not that scripts have been created.

Rereading the same answers at obstacle threshold 0.9, without new provider
calls, produced 18 allowed, 16 postponed and 8 deferred, also with no labelled
error. There is no evidence here to change the shipped 0.2/0.8 band. Scores
varied across repetitions, but the three-way outcome did not at that band.

This is a small, deliberately chosen sample: 14 distinct cases, not 42
independent recipes. The labels are reviewer judgments, not execution ground
truth; none of these calls generated or executed a script. Correct final
labels do not validate each obstacle's explanation: notably, the API recipe
was postponed for `unavailable_capability` while its open-ended semantics
also matter. The measurement is not a general accuracy guarantee or proof
that compilation saves money on production tasks.

### Retry and failure behavior

A Decision no is never cached or saved as `promotionRefusedAt`. The next
learning/credited-success opportunity asks again, without resetting counters,
waiting for a new body, or earning a streak. No key, disabled Decision, timeout,
invalid answer, circuit breaker, or a custom decider throwing leaves the
compiler in charge. An aborted run does not start a compile. Each evaluation
records a `compile-skill` Decision event with scores, outcome, latency and cost.
Decision generates no script and its yes changes none of the compiler, static-scan,
dispatch or deliverable checks.

Compiler/scan refusals still wait for a body/compiler change or operator reset;
cheap reevaluation does not imply repeatedly invoking the generating model.
Removing the lifetime veto exposed another dependency: supervised script
demotion had relied on it to prevent immediate re-promotion, while direct
dispatch failures already stamped their compiler generation. `demoteToLlm`
now owns that stamp for BOTH paths. It records the generation that produced
the failing script, so an improved compiler gets a chance. Failure counters
remain intact until the existing promotion/reset operations. Recovery-event
recipes remain guidance and never enter compilation.

Adversarial review against the recorded failure mechanisms:

| Evidence or counterexample | Required behavior |
|---|---|
| Budget-kill blame from 2026-08-21; revised recipes retaining old failures | Neither implies non-compilability; history cannot veto the current recipe |
| Arbitrary UI design or semantic documentation rewriting | Assess reusable execution, not whether the compiler can hardcode one example |
| Markdown verifier and manifest replay; spawn-only HTTP harness | Tool names alone must not cause rejection; structured inputs can remove judgment |
| Browser interaction without an executable harness | Do not assume the compiled Node script can invoke L1 browser tools |
| Task-specific documentation literals, quoted commands, scoped markdown counts | Preserve the full compile contract; Decision's yes is not proof the generated program is correct |
| A failed script compiled by the current versus an older compiler | Park only the current generation; never resurrect the lifetime counter veto |
| Decision false no, middle-band answer, malformed response, outage or cancellation | Retry the no next time; other uncertainty falls back; cancellation starts no compile |

Mocked tests cross the actual L2 learning/credit/demotion hooks, the bounded
Decision client and recorded client-facing trace. They prove control flow and
accounting only; they do not measure the semantic rows of this table.

### Executable verification pilot, 2026-10-02

Production now contains a learned, compiled and directly reused Node recipe:
`Ammonia/recheck-recorded-command-probes`. The
[saved evidence](../../records/measurements/skill-subrecipe-pilot-2026-10-02.json) contains all five launch
results, four complete trace summaries, the distillation and compilation
responses, Decision answers, execution evidence, fixture sources and local checks.
The four trace-producing runs occurred on 2026-10-01 UTC, under release
`3de709e3`; the record is dated in the operator's local timezone. No recipe was manually installed and no
production counters were reset.

The pilot separated API construction from replaying its recorded checks. The
build created a dependency-free Node HTTP harness and three command probes:
a passing manifest, an intentionally wrong expected response, and malformed
input. Their recorded exit codes are `[0, 1, 1]`; an expected nonzero exit is
a successful comparison, not a broken recipe. Build distillation omitted the
optional verification draft and the whole build recipe was refused by the
compiler. A separate verification request then learned a sibling recipe while
preserving the build recipe. Decision allowed compilation (obstacle scores
`0.12 / 0.18 / 0.17`, 244 ms, $0.000174048), and L2 produced the Node script.

The first reuse ran that script through the supervised L1 path. The lexical
output-intent fallback read negative wording such as "not a build" as
mutating, with no output path to prove, and skipped direct dispatch. Rephrasing
the same verification request without those verbs enabled the existing direct
path. Trace `2026-10-01T21-46-15-936-1d3067fa.json` records `match`, `direct`
and `success`, one deterministic phase, and no dispatch fallback. All three
recorded comparisons passed. The skill ended with two matches, two successes,
zero failures and zero direct failures.

That final run took 14 seconds wall time. The recipe execution made **zero L1
plan/execute calls**; the whole run still made three LLM calls for its checklist,
routing and root acceptance ($0.0026863), plus two Decision evaluations ($0.00026901).
This is one recipe on one fixture workspace, not a controlled performance or
cost comparison. The script uses the existing compiler contract's trailing
newline tolerance for recorded streams; it does not promise arbitrary strict
byte identity.

Offline checks replayed the compiled body and production fixture sources on
Node 24.20.0. The positive case reproduced all three comparisons. Six negative
cases (stdout, exit-code and stderr mismatches, empty manifest, unsupported
HTTP probe shape, and missing manifest) each exited 1 with a diagnostic and
no success envelope. All watched fixture/script bytes stayed unchanged. These
checks did not deliberately fail or demote the production recipe. The evidence
embeds the input, harness and observations; to reproduce, save `localVerification.input`
as `skill-subrecipe-pilot-input.json` beside the source in
`localVerification.harness`, then execute that `.mjs` file with the pinned Node.

The launch exercise also exposed a separate MCP defect: the server's project
retrieval configuration leaked into operator launches, which have no tenant
receipt. Commit `3de709e3` removes that configuration only from the operator
child environment. A real child-process regression crosses the failing runner
boundary. [CI 36928835610](https://github.com/mgtf/atoma/actions/runs/36928835610)
and [deployment 36929343786](https://github.com/mgtf/atoma/actions/runs/36929343786)
passed before the successful runs.

Remaining work is explicit: optional extraction during a broad build is still
unreliable, and a valid verification request can still hit the lexical mutation
fallback. This pilot proves the learn → Decision → compile → direct-execution chain
when verification is its own task. Generalizing it needs reliable extraction
and structured verification intent, not additional vocabulary in the fallback.

## Closing the pilot gaps (2026-10-02)

The independent extraction is triggered by the L1 transport observing a
successful `record_probe` persistence, including expected nonzero exits. It
does not depend on summary wording or the first 64 observed calls. When an
approved build omits a usable optional verification draft, one separate L2
distillation asks for that sibling or an explicit null reason. A reused LLM
build recipe can teach the sibling without being distilled again. Primary
parse errors or temporary failures do not lose the verification opportunity;
extraction errors do not lose the primary. There is no permanent refusal or
retry cooldown here. This costs one extra L2 call per eligible omission;
Decision still handles twin detection and compilation eligibility. It does not
guarantee that every build contains a useful compilable subrecipe.

For dispatch, the shared `fileEffect` contract carries the task's semantic
file intent from the existing recipe prefilter to both capability filtering
and direct execution. Decision's existing file-change question already supplied
this information; decisive answers now survive decoding. The model fallback
returns the same field. There are no new Decision questions or threshold changes.
The old lexical fallback remains for absent or uncertain answers, but cannot
veto a confident semantic reading of negated build verbs. Declared output
paths remain authoritative; this field is not the host's `readOnly` snapshot
and restoration policy.

Adversarial review covered the accepted mechanisms against the archived
phantom-success/output-gate cases, August recipe twins, September build versus
verify misrouting, read-only restoration and the five-attempt pilot above.
The production-path regressions exercise L1 observation and L2 approval,
late and negative-exit probes, forged summary claims, primary/extractor
failures, reused builds, exact-id preservation, Decision twins and toolset refusal.
The original negated production request dispatches through both real Decision
decoding with mocked HTTP and model-prefilter fallback. Boundary tests keep
the uncertainty band and declared-output precedence intact. Existing output,
credit, visibility, read-only restoration and prefilter regressions also pass.
No lexical vocabulary or host restoration rule was expanded.

Production validation on release `f6ee893b` is preserved in
[`skill-subrecipe-followup-2026-10-02.json`](../../records/measurements/skill-subrecipe-followup-2026-10-02.json),
including both complete trace summaries and paged detail evidence.
[CI 36941548604](https://github.com/mgtf/atoma/actions/runs/36941548604)
passed (386 test files, 3 skipped), and
[deployment 36941982796](https://github.com/mgtf/atoma/actions/runs/36941982796)
succeeded after a live preview released the preflight. This task did not
interrupt that preview or alter production recipes/counters manually.

- `2026-10-01T23-55-23-079-666962e1.json` repeats the original negated
  verification request unchanged. Decision read `task_changes_files=0.06`; the
  trace records match, direct dispatch and success, all three comparisons
  passed, and no L1 plan/execute call or fallback. The whole run still used
  two LLM calls for checklist and acceptance; this is not a zero-LLM run.
- `2026-10-01T23-55-59-872-7b03d8e6.json` reused the LLM build recipe and
  recorded five command probes (exit codes `0,1,1,1,1`). The independent L2
  extraction ran once (6.811 seconds, $0.009752 equivalent subscription
  cost) and returned the existing verifier id with the reason that it already
  covers the workflow. No duplicate was saved and the build recipe retained
  its original provenance. The compiled verifier ended at three successes,
  zero failures and zero direct failures.

These two runs confirm the two repaired production paths on one fixture
family. Creating and compiling a new sibling when none exists, temporary
extraction failure/retry and adversarial cases are regression-test evidence,
not additional live-production measurements.

## Recipe offer floor, 2026-10-06

The 2026-09-29 calibration set `noFit` to 0.2 because, read against the
model's own decisions, six recipe decisions the model reused had every
recipe under 0.3. That measured agreement with the model, not whether the
recipe it reused fitted. On 2026-10-06 the credited recipe matches of the
production catalog were labelled on that question — does the recipe describe
the job it was used on (same job) or not (a misroute) — by one model judge
per family ([typed-parameter measurement](../../records/measurements/typed-parameter-scripts-2026-10-06.md),
`benchmark/typed-params-2026-10-06/`). The recorded prefilter answer of each
match was then read back from its trace, with no new call, and pre-registered
rules were scored on it
([pre-registration and data](../../benchmark/recipe-routing-2026-10-06/PREREGISTRATION.md);
its "153 credited matches" means 153 subtasks, of which 116 are credited
matches).

Of the 116: Decision picked 56 (51 same job, 5 misroutes), the model decided 42
(18 same job, 24 misroutes), and 18 predate Decision. The model's misroutes follow
its prompt, which matches on workflow shape: a word-count recipe for an
NDJSON redactor (fit 0.05), build recipes for four constraint solvers.

| Rule, on the 90 matches with a recorded `fits` | Misroutes removed (of 28) | Same-job lost | Share of removals that were misroutes |
|---|---|---|---|
| R1(0.4): a model reuse below 0.4 becomes no recipe | 16 | 5 | 76% |
| **R1(0.5)** | **19** | **6** | **76%** |
| R1(0.6) | 21 | 13 | 62% |
| `noFit` 0.5 (escalate when every recipe is below) | 13 | 3 | 81% |
| no model call after Decision's `none_of_these` | 4 | 0 | 100% |

The pre-registered bar (at least half the misroutes, at least three removed
per same-job match lost) admits 0.4 and 0.5; 0.5 removes more.
`recipeOffer` = 0.5 ships R1 exactly as scored: the model is shown the
catalog it was shown before (file clashes still withheld), and a reuse of a
recipe Decision read below 0.5 becomes no recipe, fresh or served from the
prefilter cache; when every recipe it could reuse is below, it is not asked.
Decision's own picks (`fit` 0.7) and agent catalogs are unchanged. None of the six
same-job matches lost had a reusable alternative: all six run unguided.

The labels were checked once more, blind: a second judge labelled the 25
matches the rule removes without seeing the first labels. It also found 19
misroutes and 6 same-job matches, but agreed case by case on 17 of 25. Both
judges call 15 of the 25 misroutes and 2 same-job; 8 are disputed. The
measured precision, 76% against a 75% bar, rests on labels that are fuzzy
for a third of the cases: what the rule removes is mostly clear misroutes,
not a margin a label could not move.

What it costs, beyond the unguided worker: a phase left with no recipe is
novel, so an approved one distils a recipe, which pays a learning call and
may meet the twin guard. What it gains beyond the misroute: that same phase
can now learn the recipe it lacked, where a misroute marked it not novel.
The floor acts in the band `JEV_THRESHOLDS` calls noise, deliberately and
only in the safe direction (a recipe refused, never one picked); the decisions
near 0.5 have not been asked twice.

Not addressed, and not measured: the 5 misroutes Decision picked itself, all
documentation phases (a README, a report, an analysis) given a build recipe
that has a README step (`fits` 0.77–0.83); the 5 misroutes the model picked
at or above 0.5; compiled scripts (none was in the labelled set) and catalogs
under three recipes (none either). Only credited matches are in the set, so
misroutes whose credit was withheld, and same-job matches that failed, are
both missing. Experimental progressive recipes carry the floor's refusals on
a shortlist escalate, but recipes outside the shortlist stay unscored.

Follow-up: item 5 of "Reading we will see" below.

## Execution effort: owner decision 2026-10-06

The owner's words, answering a proposal to first record Decision's reading without
applying it: "Change la règle et applique". The rule changed was src/core's
"effort settings belong on strategy calls only". What was on the table:

- The execute call is where the time goes: 85.4 % of run wall time over the
  39 runs measured above, against 4.0 % for planning. It was the one LLM call
  of a run with no effort set, so it ran at each transport's default: `high`
  on Opus 5 and Sonnet 5 (API and Claude CLI), the `medium` floor on Codex.
  On the first, Decision can therefore only lower the effort; on Codex it moves
  both ways.
- The L1 of the six newest operator runs (2026-10-01), `api:zai:glm-4.5-air`,
  is served on the Anthropic wire, whose gate sends an effort to `claude-*`
  ids only. There Decision is not asked at all: a transport answers
  `honoursEffort(model)` from the gate its `complete` applies. The pins of
  organisation runs were not read.
- No calibration was possible: every recorded execution ran at one effort per
  transport, so nothing says what another effort would have done.

What is asked, before each execute call whose type pins no effort and whose
transport honours one: two Nouls over the task, its constraints, the
molecule's approved plan and its tool names — `spelled_out` (every action
named, no design or diagnosis left) and `open_problem` (a solution neither the
task nor the plan gives). Difficulty itself is not asked: it is the broad
judgement TypeSafe's guidance warns against. Read in the compilation band:

| `spelled_out` | `open_problem` | effort |
|---|---|---|
| ≥ 0.8 | ≤ 0.2 | `low`, except on the retry of a refused attempt |
| ≤ 0.2 | ≥ 0.8 | `high` |
| anything else, a failure, no answer | | the call's own, as before |

`low` is the costly error — a starved execution loses a whole attempt, a
generous one costs tokens — so it never lands on a retry: the refusal is
evidence the task was not as simple as it read. `high` still does. Decision never
picks `medium`; on Codex that is what "as before" already is.

Recorded: one `jev` event per decision asked (role `execute-effort`, both
probabilities under `answer.yes`, what Decision read under `answer.choice`, outcome
`effort low`, `effort high` or `default effort (…)`), and every `llm` event
carries the `effort` its call requested. That field was added the same
evening: the first version of this record said the execute event's `params`
carried it, and no `llm` event recorded `params` at all. Each decision costs
up to `JEV_DECISION_TIMEOUT_MS` before the execute call, and its failures
count toward the run's `JEV_MAX_FAILURES_PER_RUN` with every other Decision
decision.

Not measured, and not claimed: whether `low` costs refused attempts, whether
`high` buys approvals, and whether a varying effort changes `cache_read`
between execute calls. Follow-up: item 6 below.

### The holdout, 2026-10-06

Comparing applied readings with undecided ones would credit `low` with the
ease of the tasks Decision reads as simple. So until the measurement is written
up, `JEV_EFFORT_HOLDOUT_RATE` (0.5) of the decisive readings are left at the
call's own effort, at random, with outcome `default effort (held out from
<level>; …)` and the reading still under `answer.choice`. The comparison is
then between readings alike, applied or not. `atoma_jev_calibrate` with
`auditsOnly` returns one row per decision in `outcomes[].effort` (what Decision
read, the arm, the effort the execute call requested, its duration and
output tokens, and whether the molecule was then credited, blamed or run
again in its lane). The protocol, fixed before the first row:
[benchmark/jev-effort-2026-10-06/PREREGISTRATION.md](../../benchmark/jev-effort-2026-10-06/PREREGISTRATION.md).

### The batch, 2026-10-07: inconclusive

Twelve pre-registered goals ran on the holdout revision, each in a project
kept off the public showcase. Decision was decisive on 4 of 13 executions (`low`
three times, all applied by the draw; `high` once, held out), and no
execution was refused, so the refusal comparison had nothing to compare:
both levels are inconclusive under the pre-registered rules, and the holdout
stays for the ordinary-run reading at 40 rows per arm. `high` read decisive
on one of six open-problem goals; a candidate cause, unmeasured, is the
approved plan in the state making hard tasks look spelled out.
[Result and rows](../../benchmark/jev-effort-2026-10-06/RESULT.md).

The same change closed a gap found while forwarding the new method:
`forkBranch` rebuilt the decider from a list of four methods and dropped
`compilable`. A cell's ctx is a fork under a tissue, so the compilation
question of 2026-10-01 was never asked live there, by reading of the code;
the production traces were not counted. Every method is now forwarded, and
`tests/jev-effort.test.ts` fails on the old wrapper.

### The `high` bar, 2026-10-13

Ordinary production runs from 2026-10-07 to 2026-10-12 (38 runs) carried 159
`execute-effort` readings, each read back from its trace's `jev` event.
Three were decisive: two `high` applied, one `high` held out, no `low`. The
2026-10-07 candidate cause does not hold here: `spelled_out` was at or below
0.2 on 149 of the 159 and above 0.5 once. What kept `high` out was
`open_problem` at 0.8:

| `open_problem` | readings | first attempts with a known result | refused | median execute | median output tokens |
|---|---|---|---|---|---|
| < 0.4 | 58 | 45 | 12 (27 %) | 59 s | 6 606 |
| 0.4–0.6 | 38 | 24 | 8 (33 %) | 94 s | 10 102 |
| ≥ 0.6 | 63 | 31 | 17 (55 %) | 100 s | 10 869 |

Every one of these ran at the call's own effort (`medium` on Codex), so the
table describes the tasks, not what an effort would do to them: the question
orders executions by how often they fail and how long they take, which is
what it was written to read. `high` now needs `open_problem` at
`effortOpen` (0.6) with `spelled_out` still at or below 0.2; 63 of the 159
would have been decisive, 31 of them on first attempts. `low` keeps the
0.8/0.2 band: no reading came near it, and it is the costly error. The
holdout stays at 0.5 and the comparison restarts on the revision that adds
[benchmark/jev-effort-2026-10-13/PREREGISTRATION.md](../../benchmark/jev-effort-2026-10-13/PREREGISTRATION.md);
the 2026-10-06 protocol keeps its rows and its rules for the old bar.

Limits: one L1 (`gpt-5.6-luna` on Codex), Decision's drift (up to 0.17 measured
on other questions) makes readings near 0.6 decisive by chance, and refusals
by band are confounded with molecule type (the browser and full-stack
molecules read highest). About 27 runs' readings were transcribed from trace
summaries by hand; the event ids were checked against the calibration rows,
five values against the events.

## The October 1–9 reading, and twin agents — 2026-10-10

`atoma_jev_calibrate` over the 191 project traces of October 1–9 (six
organisations, `includeJevRuns`, 0.19 USD): 563 decisions asked, 21 refused
by Decision as carrying too many independent requirements, 125 results ineligible
for any fast path. With Decision deciding in every run, the sample is the band Decision
DEFERRED, never its live take rate (108 of 211 plans and 16 of 112 results
in the October 1–7 corpus): the right band for a threshold question, since
a lower threshold acts on it alone, and no measure of Decision's accuracy.

- **Plans** (86, 11 refused by the model): at `requirementCovered` 0.8 no
  false approval; at 0.7 one appears, at every `flag`, as the 0.61 + 0.17
  margin of the switch predicted. Unchanged.
- **Results** (95, 47 refused): none false at 0.7, one to two at 0.6. In
  September no bar from 0.6 to 0.9 produced one; 0.7 is now the lowest safe
  bar, with no slack under it. Unchanged.
- **Recipes** (105): 27 agree, 28 disagree, at every threshold — on a replay
  that asked each recipe WITHOUT its opening steps, which the model's
  recorded prompt does not carry. Not evidence either way. The deferring `jev`
  event now records them (`details`), the reader pairs them by actor, and
  the report counts the recipes replayed bare (`recipesWithoutDetail`).
- **Reader defect**: 502 of the 1,190 recorded decisions (42 %) "did not
  parse". They were the criteria batches (`run-criteria`), the text reference
  and the tissue router — run actors with their own layouts, which only
  `run-root` was kept out of. Both readers now leave every run actor out; the
  outcome report had also summed those calls as `validate-result` model
  fallbacks (run 67890568: 0.07 USD with no phase validation).

**Twin agents.** Of 256 agent picks at L2, the documented questions decided
12 (8 agree, 4 disagree — every one `Jev Benzene, model Ammonia`) and
deferred 119 on confidence. Benzene is the file scribe plus
`search_project_docs`, its description Ammonia's prolonged by one clause;
the two were the top pair in 82 of the 256 picks and in 44 of the 119
confidence deferrals, where the model took Ammonia 39 times and Benzene 3.
Read on the recorded probabilities, without a new call:

| rule, on the 119 confidence deferrals | decides | agree | disagree |
|---|---|---|---|
| top two both fit ≥ 0.7 and share ≥ 0.5 of the mass → the first | 22 | 12 | 10 |
| Benzene and Ammonia one option (mass summed, fit the larger) | 27 | 26 | 1 |

The first rule buys decisions at 45 % disagreement: Decision leans Benzene where
the model takes Ammonia, both fitting above 0.75. The second's one miss is a
three-way split the model escalated at confidence 0.23, and it turns the four
standing disagreements into agreements. Owner decision 2026-10-10:
`buildChoice` folds an agent whose tools include another's and whose prose
only prolongs the other's into ONE option, described and dispatched as the
NARROWEST (the model's pick in 39 of 44). The tool line the catalog already
carries is the reading, so the calibration replay folds as the run does.
`fit` 0.5 and `pickConfidence` 0.7 (35 agree, 6 disagree on the same band)
stays a candidate: its gain is latency on nine per cent of the picks, and one
reading apart from the fold cannot tell the two apart.

### What a held-out call keeps on the Claude CLI, 2026-12-05

A reading Decision does not apply leaves the call "its own effort". On the
Claude CLI that was the Agent SDK's `high`, so applying a `high` reading
changed nothing there. Since 2026-12-05 a molecule's first execution names
`low` for that transport when no effort is set
([measurement](../../records/measurements/first-execution-effort-2026-12-05.md)):
a `high` reading that is applied sends `high`, one that is held out runs at
`low`. Nothing in `src/core/jev.ts`, the questions, the thresholds or
`src/atoms/jevOutcomes.ts` changed, so the 2026-10-13 protocol keeps its rows;
its sample is `gpt-5.6-luna` on Codex, and the Claude rows it reports apart
now carry a real contrast.

## jev-1.14.0 measured and not adopted — 2026-12-03

TypeSafe shipped `jev-1.14.0` on 2026-10-14: same price, better multilingual
support, a Box question type Atoma does not use (docs.typesafe.ai/models and
/changelog, read 2026-12-03). `jev-latest` now resolves to it; runs here name
`jev-1.13.0`. `atoma_jev_calibrate` takes a `model` among
`JEV_CALIBRATION_MODELS`, so both versions were asked the same recorded
decisions, with the live questions at the live thresholds. No run asks
anything but `JEV_MODEL`.

**Runs in which the model decided** (2026-09-15 to 10-01, 283 answered
decisions, each version asked twice):

| | 1.13, pass 1 | 1.13, pass 2 | 1.14, pass 1 | 1.14, pass 2 |
|---|---|---|---|---|
| Plans approved, of 72 (3 refused by the model) | 45 | 46 | 41 | 40 |
| False plan approvals | 1 | 1 | 1 | 1 |
| Results approved, of 57 (18 refused by the model) | 14 | 15 | 11 | 9 |
| False result approvals | 0 | 0 | 0 | 0 |
| Agent pick at a cell, of 72: agree / disagree / deferred | 26 / 6 / 40 | 23 / 6 / 43 | 26 / 6 / 40 | 26 / 6 / 40 |
| Agent pick at a tissue, of 11: agree / disagree | 10 / 1 | 10 / 1 | 11 / 0 | 10 / 1 |
| Recipe pick, of 71: agree / disagree / deferred | 36 / 15 / 20 | 35 / 16 / 20 | 39 / 14 / 18 | 38 / 16 / 17 |

**Recent runs** (2026-11-20 to 12-04, the first 400 of 685 decisions, 244
answered, one pass each). Decision decided in these runs, so the sample holds
only what 1.13 deferred to the model: 1.13 can hardly approve here, and the
comparison favours any other version.

| | 1.13 | 1.14 |
|---|---|---|
| Plans approved, of 88 (29 refused by the model) | 12 | 18 |
| False plan approvals | 1 | 3 |
| Results approved, of 61 (27 refused by the model) | 0 | 0 |
| Agent pick at a cell, of 51: agree / disagree / deferred | 1 / 3 / 47 | 6 / 5 / 40 |
| Agent pick at a tissue, of 7: agree / disagree | 1 / 6 | 4 / 3 |
| Recipe pick, of 37: agree / disagree / deferred | 8 / 7 / 22 | 10 / 3 / 24 |

Median latency is unchanged (152 and 156 ms; 181 and 184 ms on the recent
sample). The answers are not deterministic on either version: two passes on
the same decisions differ by one or two approvals.

**Reading.** At the thresholds tuned on 1.13, 1.14 approves fewer plans (about
one in ten) and fewer results (about one in three) where the model decided,
with the same false approvals: each lost approval is a model verdict instead
of a 150 ms answer, so the switch alone makes runs slower, not faster. On what
1.13 deferred recently it approves more plans and three of the eighteen are
ones the model refused, against one of twelve. Its picks agree with the
model's at least as often on every row.

**Decision.** `JEV_MODEL` stays `jev-1.13.0`. Adopting 1.14 means re-tuning
`requirementCovered` and `requirementShown` on it, and the samples that would
decide them are thin where it matters: three and eighteen model refusals on
the first window, a deferral-only sample on the second. The sweep on 1.14
(plans approved at 0.739 of the fast path with `requirementCovered` 0.7,
results at 0.41 with `requirementShown` 0.6, false approvals unchanged) is a
starting point for that measurement, not a result. Nothing in TypeSafe's pages
retires 1.13.

## Reading "we will see"

Two weeks after the switch of 2026-09-29 (so around 2026-10-13), or sooner if
runs degrade, from the `jev` events and what followed them in the same traces;
the runs before the switch measured the 2026-09-28 questions. After it, the
model decides only what Decision hands it, so `atoma_jev_calibrate` with
`includeJevRuns` measures that sample — the deferrals — never Decision's own yes:

1. **Prefilter picks later refused**: a reuse whose child's plan or result the
   supervisor then rejected, escalated, or deepened — against the same rate on
   the model's picks before the change.
2. **Decision approvals refused above**: an L2 approval whose phase root acceptance
   then refused, and an approval followed by a run that did not deliver — and,
   directly, the audit sample: the share of audited approvals the model
   refused (`atoma_jev_calibrate` with `auditsOnly: true`).
3. **Wall time and spend** per run against the 2026-09-26/28 baseline above,
   and Decision's own latency and failures from the host.
4. **Trust inflation**: atom types whose consecutive-success counter was
   earned on Decision approvals.
5. **Recipes the offer floor refused** (since 2026-10-06): phases left with no
   recipe by `recipeOffer`, and, among those approved, learn calls whose twin
   check names the recipe the floor refused — a false refusal, directly.
6. **Execution effort** (since 2026-10-06): the pre-registered holdout
   comparison above — applied against held-out readings of the same level,
   refusals first, then duration and output tokens.

If (1) or (2) rises past what the saved seconds pay for, set the platform
switch `ATOMA_JEV=0` on the host and restart.
If it is ever worth making Decision a first-class evaluator, it enters
`modelCatalog.json` through a typed evaluation operation first.
