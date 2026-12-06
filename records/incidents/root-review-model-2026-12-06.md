# A root plan refused three times by the weakest model of the run — run 022520f5, 2026-12-06

A deep run failed after 13.8 minutes (13.6 of trace) and $3.82 without
executing any implementation. It was a comparison rerun of 522a8046 (two defects of a small
Vite dashboard, delivered in 25.3 minutes on 2026-12-02), started to measure
where a deep run spends its time on revision c94fbf2d. Its tiers were the
requester's own: molecules on Sonnet, cells on Haiku, the tissue on Opus.

## Where the time went

Minutes of wall clock from the trace, each segment from the start of its
plan call to the start of the next:

| Segment | Minutes | What happened |
|---|---|---|
| Discovery plan, three read-only inspections | 2.9 | approved at once, executed |
| Implementation plan 1 and its review | 4.0 | Opus, 18,763 output tokens; refused by the review |
| Implementation plan 2 and its review | 1.8 | refused by the review |
| Implementation plan 3 and its review | 2.2 | refused by the review |
| Implementation plan 4 | 1.8 | refused by the host: two suites did not parse |
| Implementation plan 5 | 0.9 | refused by the host: one suite still did not parse |

The tissue's six plan calls took 11.3 of the 13.6 minutes. The fifth refusal
spent the last of `ROOT_PLAN_ATTEMPTS` and the run ended on its message. The
origin run had spent 8.6 of its 25.3 minutes with a plan call in progress,
seven of its nine root reviews refusing.

## The three review refusals

The root delegation review ran on `modelForTier(2)`, here Haiku. Each of its
three refusals named the same things: a suite without a negative case, and
two suites listed as unsatisfiable because they import `ApiBaseUrls`,
`DEFAULT_API_BASES` and `resolveApiBases`, "which are not exported by
src/data/live.ts in its current form". The subtask carrying the first of
those suites is the one whose description tells the child to add exactly
those exports. The review's own contract defines an unsatisfiable suite as
one using "an interface neither the application nor this plan's
implementation provides", and the host facts it read end with "These are
current interfaces, not a prohibition on changes the task requests." The
planner kept the suites, rightly, and was refused for them twice more.

The root review left the validation model on 2026-10-16 (c8432e53) for this
reason: "It ran on the validation model (Haiku) although three refusals end
the run after three top-tier planning calls." It was moved to tier 2, which
was then the stronger of the two lower tiers in every configuration in use.
Pinning cells below molecules puts it back on the weaker one.

## Replay

The recorded system prompt and user content of the first refused review were
sent again through the production transport with
`ROOT_DELEGATION_REVIEW_PARAMS`, three times on each model, one call at a
time:

| Model | Verdict | Time | Refused for |
|---|---|---|---|
| Sonnet | approved, 3 of 3 | 31 to 48 s | |
| Haiku | refused, 3 of 3 | 8 to 16 s | interfaces "that do not yet exist" (twice, once listing the suite unsatisfiable); once a different objection |

One Sonnet approval notes a defect it does not hold blocking. On Sonnet the
first implementation plan is approved at about minute 7.5 and the run goes on
to execute.

## Change

The root delegation review and root text acceptance are read on
`thinkingReviewModels().review`: tier 2, unless the run pins on tier 1 the
dearer model of the same vendor, both priced, in which case tier 1. That is
the one case where the host holds an ordering of the two models. Across
vendors a list price orders nothing (Haiku is priced above several vendors'
larger models), and an unpriced or local model has no price to compare: in
every such case tier 2 stays, as before. Every configuration where tier 2 is
the dearer model, the host default among them, is unchanged.

A review that fails as the reviewer is read again on the other of the two
models, at the root and for a child plan, so a plan is never read twice by
one model; a saved approval binds to either.

A first version compared prices across vendors and treated an unpriced tier
2 as the cheaper one. An adversarial review refused it: with Haiku on tier 1
it moved the review off a larger model of another vendor and onto Haiku.

What it costs where it applies: the review moves to the molecules' payer and
price (a member's own login instead of the host's, where the modes differ),
and the documented $0.12 bound per root review becomes that model's.

## Not changed

- **The ladder itself.** Five root attempts, then the run fails with nothing
  kept, the discovery included. The cell ladder has a bound that executes a
  mechanically clean plan after two merits refusals; the root has none.
- **What the parse refusal says.** Plans 4 and 5 carried a regular expression
  ending in `<\\/text>`: the backslash escaped twice in the JSON, so the
  suite held `\\/` and the expression ended early. The host named the line
  and "Unterminated regular expression literal". Its double-escape diagnosis
  looks for a backslash standing outside any string or expression and did not
  fire; the planner repaired one of the two suites named and left the other.
- **Coverage refusals.** "No negative or boundary case" is a blocking defect
  of the review contract, and reviewers of every tier refuse for it
  ([replan loop, 2026-10-23](../designs/replan-loop-2026-10-23.md)).
- **A run whose tiers are of two vendors, or unpriced**, with the weaker model
  on tier 2, keeps that model for the root review: the host cannot tell.
- **The evidence is one recorded prompt**, three samples a model, both of one
  vendor. It shows Sonnet reading this review where Haiku does not; it says
  nothing of price as such.

Check on the next deep runs with cells pinned below molecules: the model of
each root `validate-plan` call, the number of root plans before the first
approval, and every refusal citing an unsatisfiable suite, read against the
subtask description it concerns.
