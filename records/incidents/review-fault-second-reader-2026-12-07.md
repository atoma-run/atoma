# A review's slip of form, re-read blind by the cheaper model — 2026-12-07

Run `10efc325` (2026-12-07, comparison rerun of `522a8046`, molecules on
Sonnet, cells on Haiku, root on Opus) delivered in 24.0 minutes. About half
of it went to one cell: three of its plans were approved by the root's
review on Sonnet, read a second time by Haiku, and refused; the root then
took the subtask over. Run `ff9c2845` (2026-11-27, molecules on Haiku, cells
on Sonnet) ended the same way with nothing delivered: its fifth root plan was
approved by Sonnet, re-read by Haiku, refused, and that was its last attempt.

## What happens

A delegation-contract review can fail as the REVIEWER: unfinished,
unparseable, an approval without its classification, a classification that
does not name every subtask once, a repair the host cannot apply, an approval
that contradicts itself on fan-out. The plan is not at fault, so the same
plan is reviewed once more, and until this change always by the OTHER of the
two review models:

| Review | First reader | Second reader |
|---|---|---|
| root plan | `thinkingReviewModels().review` | the validation model (tier 1), or tier 2 where the review runs on tier 1 |
| cell plan carrying suites | the validation model (tier 1) | the root review model, or tier 2 where that is tier 1 |

With Sonnet and Haiku on the two lower tiers, either way round, a fault of
Sonnet's review was therefore handed to Haiku. Only two faults were named to
the second reader (an unreadable repair, a fan-out contradiction); for every
other it read the plan with nothing said, and its verdict stood as the
plan's.

## Census

586 production traces, read on the host on 2026-12-07 by a script using the
release's own parsing and enforcement (`parseVerdict`,
`parseRepairingReview`, `enforceRepairedDelegationReview`). A second read is
identified by its parameters, not by adjacency: for a cell plan, a tier-3
`validate-plan` on a tier-2 child that requests `effort: 'medium'`; for a
root plan, a second review of the same plan requesting none. A first count by
adjacency reported 64; it took reviews of two parallel branches of one cell
type for a first and a second read.

About 850 first reads (448 of cell plans, about 400 of root plans) and **19
second reads in 10 runs**, 18 of cell plans and 1 of a root plan:

| Fault of the first read | Second reads | Told to the second reader | Second reader and outcome |
|---|---|---|---|
| fan-out contradiction | 14 | the finding | gpt-5.6-terra 13: 12 approved, 1 refused; Haiku 1: refused |
| classification without every subtask | 4 | nothing | Haiku 4: 4 refused |
| approval without a classification | 1 | nothing | Sonnet 1: approved |

The four classification faults are one slip: an approval on Sonnet that gave
an entry to every subtask but the plan's LAST, the join or verification
subtask, which it described under `integration` instead (2 of 3 subtasks
twice, 3 of 4 twice; runs `ff9c2845`, `7ef6178d`, `10efc325` twice). Haiku was
the second reader five times and refused five times. In `10efc325` two of its
refusals ask for a `dependsOn: [0,1,2]` on the join that the plan carries.

## Replay

The five recorded second reads that Haiku served were sent again through
`ClaudeCliLlmClient`, each reply judged by the host's own code. Arms: the
prompt as recorded, and with the fault named (`reviewFaultNote`, the note this
change adds, in its first wording, placed where `llmVerdict` renders it); on Haiku, and on Sonnet
with `ROOT_DELEGATION_REVIEW_PARAMS`. One sample an arm, two for Sonnet with
the fault named. The fan-out case already names its finding, so it has one
prompt. Per call:
[review-second-reader-2026-12-07.csv](../measurements/review-second-reader-2026-12-07.csv)
(no prompt or reply text, which quote a customer project).

The four classification faults:

| Second reader | Replies | Classified every subtask | Approved | Refused by the model | Same fault again |
|---|---|---|---|---|---|
| Haiku, as recorded | 4 | – | 1 | 3 | 0 |
| Haiku, fault named | 4 | – | 0 | 4 | 0 |
| Sonnet, as recorded (blind) | 4 | 2 | 2 | 0 | 2 |
| Sonnet, fault named | 8 | 8 | 6 | 0 | 0 |

The two remaining replies of Sonnet, told the fault, classify all four
subtasks of one plan and are then refused by the host's mechanical half
(`Missing parent-owned acceptanceTests on plan integration`): a refusal of
the plan with its exact cause, which goes to the planner.

The fan-out contradiction: Haiku refused again; Sonnet approved twice with a
`planRepair` that makes the plan fan out.

The note's wording changed after that pass (its header no longer says whose
fault it was; the sentence on `integration` is plainer). A second pass sent
the shipped wording to Sonnet once per case: all four classification
re-reads named every subtask and were approved, and the fan-out re-read
repaired the plan (rows with sample 2 in the CSV).

Sonnet's second read took 34 to 96 seconds, Haiku's 7 to 13.

## Reading

- **Naming the fault is not enough when the cheaper model reads.** Told what
  the first review got wrong, Haiku still refused all four plans: its refusal
  is its own reading of the plan, not an answer to the fault.
- **The same model is not enough blind.** Sonnet repeated the same omission
  on two of four blind re-reads, which is what "never the same model twice"
  guarded against.
- **The same model, told, corrects its slip**: it classified every subtask 8
  times of 8; 6 plans were then approved and 2 refused by the host for a
  cause it states.

## Change

Narrowed to what was measured, after an adversarial review of a first
version that re-read every reviewer fault on the review model and told it the
fault whatever its kind.

- **A classification fault is stated, as facts.** The host's reason now says
  how many subtasks the plan has and which indices have no entry, more than
  one, or do not exist. `reviewFaultNote` renders it on the re-read of the
  same plan, at the root and for a cell plan, with or without
  `ATOMA_REVIEW_REPAIR`. Every word is the host's, computed from the plan;
  nothing of the first reviewer's reply is quoted.
- **A fault the host states is re-read once by the review model itself**,
  where the host ranks it above the other: `thinkingReviewModels().ordered`
  (one vendor, both priced, the review model strictly the dearer),
  `L3Atom.toldRereadModel`. Two faults qualify: the classification fault
  and a fan-out contradiction, which already had its note. The re-read keeps
  the review's parameters. If that re-read faults too, the usual second
  reader reads, as before.
- **Everything else is as it was.** An unfinished, unparseable or
  unclassified review, a misread contract and an unreadable repair go to the
  usual second reader with what it was told before (nothing, or the repair
  note). Where the host ranks nothing (two vendors, an unpriced or local
  model, one model on both tiers) the usual second reader reads every fault,
  now told a classification's indices.

What changes for a classification fault or a fan-out contradiction:

| Tier 1 / tier 2 | Root plan, second reader | Cell plan, second reader |
|---|---|---|
| Sonnet / Haiku | Haiku → **Sonnet**, then Haiku | Haiku → **Sonnet** |
| Haiku / Sonnet | Haiku → **Sonnet**, then Haiku | Sonnet (unchanged) |
| the dearer / the cheaper of any one vendor | tier 2 → **tier 1**, then tier 2 | tier 2 → **tier 1** |
| the cheaper / the dearer of any one vendor | tier 1 → **tier 2**, then tier 1 | tier 2 (unchanged) |
| two vendors, unpriced, or one model twice | unchanged | unchanged |

Saved root approvals bind as before: the second-reader function a resumed
run checks them against is untouched.

## Limits

- Five second reads from three runs of one project, one or two samples an
  arm, every call on a Claude model through the Claude CLI.
- `ordered` reads list prices, family fallbacks included: dearer is not
  always stronger. In the catalogue an older generation is sometimes priced
  above its successor (claude-sonnet-4-6 above claude-sonnet-5,
  gpt-5.6-terra above gpt-6-sol, mistral-medium above mistral-large). On
  such a pair the dearer model gets the one told re-read; the other still
  reads a second fault. The first-reader choice on those pairs dates from
  2026-12-06 and is not revisited here.
- On the gpt-5.6 pair the root's told re-read moves from tier 1 to tier 2; no
  root second read on that pair is on record, and none was replayed.
- The fan-out arm rests on one case, two samples, and on 12 approvals of 13
  by the dearer gpt-5.6 model as second reader.
- The slip itself is not prevented. Each costs a second read of 34 to 96
  seconds on Sonnet where Haiku's took about 10; a line in the review request
  that would prevent it was not tried.
- A re-read that refuses the plan while speaking of the earlier fault could
  match `misreadDelegationReview`, which looks for `delegationReview` beside
  a word of absence, and be taken for a reviewer fault. None did in the
  replay (0 of 14 told replies).

Check over the next 20 second reads in production. Identify a second read by
the same plan reviewed again by the same root with no plan call between (for
a cell plan, the requested `effort: 'medium'` still marks it); after this
change a root's told re-read has a first read's parameters.
- a told re-read (its prompt carries the classification note or the fan-out
  note) served by the cheaper model of an ordered pair (none can; one reopens
  the rule);
- told re-reads on the review model that repeat the classification fault (0
  of 8 here; 2 of 20 reopen reading on the same model);
- told re-reads judged a misread contract (0 of 14 here; any one reopens the
  note's wording);
- their outcomes, against 12 approved of 13 on gpt-5.6-terra and 8 of 8
  classified on Sonnet.
