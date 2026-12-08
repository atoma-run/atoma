import { z } from 'zod';

/**
 * Machine-readable run epilogue consumed by the burn-in harness.
 *
 * Human logs are deliberately not part of this contract: task output and
 * validator prose are untrusted text and may contain any of the words used by
 * the lifecycle counters. The runner emits one final prefixed JSON object and
 * readers prefer the last valid object, while retaining the prose log parser
 * for runs killed before an epilogue can be written.
 */
export const RUN_STATS_PREFIX = 'ATOMA_RUN_STATS ';

const MAX_LANDING_REASONS = 64;
const MAX_LANDING_REASON_CHARS = 2_000;
const TRUNCATED_REASON = ' [truncated]';

const countSchema = z.number().int().nonnegative();

export const runStatsSchema = z.object({
  // 'cancelled' is first-class: a signal-terminated run still emits the
  // epilogue with its REAL totals. Before 2026-08-15 the teardown path
  // printed nothing, so parseRunLog read 'error' with null economics while
  // the trace held the actual spend — the CSV and the trace disagreed about
  // the same run's cost (both overnight 2026-08-14 'error' rows were this).
  // 'partial' is first-class for the same reason 'cancelled' is, and was added
  // 2026-09-22: a run that reaches its deadline with phases already accepted
  // now LANDS on them (`dispatchWithAggregation`) instead of discarding them.
  // Since 2026-09-24 it carries a SECOND reason — a delivery the root acceptor
  // refused (`Result.refusal`) — and the two compose; `isLanded`
  // (src/contracts/runLanding.ts) is the one derivation every reader shares,
  // and neither neighbour could describe that. 'delivered' would claim a
  // complete deliverable — the false delivery the 2026-09-21 post-mortem
  // credited the system for refusing — and 'failed' is what threw the work
  // away in the first place. The epilogue carries the real totals either way.
  outcome: z.enum(['delivered', 'partial', 'failed', 'error', 'cancelled']),
  costUsd: z.number().finite().nonnegative().nullable(),
  /**
   * The share of `costUsd` that the HOST SUBSCRIPTION paid for, at API list
   * prices — not a bill: on a subscription nothing is charged per token.
   *
   * Nullable and OPTIONAL, because a run with no subscription tier has no
   * such share and every epilogue written before 2026-08-28 has no such
   * field. It exists so a mixed run's single `costUsd` stops silently
   * blending an organisation's real spend with the operator's notional one —
   * the journal row names both payers, and a cost figure that cannot be
   * split would contradict it from the first run.
   */
  subscriptionCostUsd: z.number().finite().nonnegative().nullable().optional(),
  llmCalls: countSchema.nullable(),
  opusCalls: countSchema,
  sonnetCalls: countSchema,
  haikuCalls: countSchema,
  otherCalls: countSchema,
  deterministicPhases: countSchema,
  escalations: countSchema,
  learnedSkills: countSchema,
  learnedEventSkills: countSchema,
  promotions: countSchema,
  refusals: countSchema,
  /** Negative supervision verdicts, separate from the legacy skill-refusal counter. Absent in old runs. */
  planRefusals: countSchema.optional(),
  resultRefusals: countSchema.optional(),
  acceptanceRefusals: countSchema.optional(),
  compileErrors: countSchema,
  demotions: countSchema,
  dispatchFallbacks: countSchema,
  /**
   * Phases whose plan DECLARED a proof obligation that no transport-observed
   * attestation covered. The deliverable may still have been approved; what
   * this counts is runs whose METHOD went unproven, and therefore earned no
   * atom trust, no skill credit, no distillation and no promotion. Without a
   * counter here a withheld run is indistinguishable from a quiet one in the
   * measurement CSV — the same reason `credit-withheld` exists as a skill
   * event rather than a counter that simply fails to move.
   */
  // Defaulted, unlike its neighbours: `parseRunStatsEpilogue` reads logs
  // written by EARLIER builds, and a newly required counter would turn every
  // archived epilogue into a parse failure — the exact class of breakage the
  // 'cancelled' outcome note above records.
  uncoveredObligations: countSchema.default(0),
  deepenings: countSchema.default(0),
  /**
   * Times root delivery acceptance REFUSED a result and handed its reasons
   * back for another pass, rather than ending the run.
   *
   * Counted because the two outcomes it separates look identical from the
   * outside: a run that was accepted first time and a run that was refused,
   * told what was missing, and came back. Measured 2026-09-23 — with one pass
   * only, a goal naming nine verifiable behaviours was refused twice while a
   * goal naming six was delivered, and the refusals named exactly what had not
   * been probed.
   */
  rootRemediations: countSchema.default(0),
  /**
   * Times an APPROVED dependency landing opened the run's one extra root pass
   * to run the phases it never started (G1, 2026-10-16). Apart from
   * `rootRemediations`, which readers show as "sent back by the final review":
   * this pass was not sent back. Defaulted, like its neighbours.
   */
  landingRemediations: countSchema.default(0),
  /**
   * Extra root passes, after a refusal or an approved landing, that ended
   * with no verdict: cut by the run deadline or failing on their own, so the
   * run landed on the pass before. The 60 s floor that lets a pass open was
   * measured for one phase, not a root pass; this is how it gets measured.
   */
  unjudgedRemediations: countSchema.default(0),
  /**
   * Skill lessons distilled during a pass that root acceptance then refused,
   * and therefore never saved (owner decision 2026-10-09). Defaulted, like its
   * neighbours, so archived epilogues still parse.
   */
  discardedLessons: countSchema.default(0),
  /**
   * Skill drafts the trigger evaluation refused to save (owner decision
   * 2026-10-15): still picked on a sibling's task, or never picked on their
   * own, after their `when_to_use` revisions. Defaulted like its neighbours.
   */
  triggerRejections: countSchema.default(0),
  /**
   * Parent-owned suites a supervise loop found, where it escalated, failing
   * with the same assertions on at least two versions of the workspace over
   * at least three runs (`taskSuiteDispute`), once per suite per attempt.
   * Detection only: the pre-registered count for routing such a suite back to
   * its owner (docs/decisions/parent-owned-tests-2026-10-16.md). Defaulted,
   * like its neighbours.
   */
  suiteDisputes: countSchema.default(0),
  /**
   * Parent-owned suites that failed with the same assertions on at least
   * three runs over ONE version of the workspace, where the loop escalated
   * (`taskSuiteStandstill`, 2026-12-08), once per suite per attempt. Counted
   * apart from `suiteDisputes`, whose pre-registered meaning needs two
   * versions. Detection only. Optional like `cellBoundsWithheld`: absent in
   * epilogues written before it.
   */
  suiteStandstills: countSchema.optional(),
  /**
   * The cell refusal bound (`L3Atom.MAX_CELL_PLAN_REFUSALS`) past its count:
   * withheld because the refusal cited a suite the plan carries as one no
   * correct implementation passes (`unsatisfiableSuites`, run 40c20c5d), or
   * applied, executing a refused plan that cited none. Their ratio is the
   * citation's emission rate at the bound; a withheld bound whose suite a
   * correct delivery later passes is a false positive. Optional like
   * `planRefusals`: absent in epilogues written before 2026-10-25.
   */
  cellBoundsWithheld: countSchema.optional(),
  cellBoundsApplied: countSchema.optional(),
  /**
   * WHY a `partial` run did not deliver, in the words `landingReasons` builds
   * from the typed fields (`src/contracts/runLanding.ts`). Empty on every other
   * outcome.
   *
   * It rides the EPILOGUE rather than being recovered from the log, and that
   * is the whole point. The host used to regex the operator banner for `not
   * run:` lines, which broke silently the moment the banner changed (2026-09-24)
   * and — worse — read a stream a tenant can write into: the goal is echoed
   * verbatim into the same log, so `Build a todo app\nrefused at delivery: …`
   * forged the explanation its own run showed the customer. The epilogue is
   * written once by the runner, and `parseRunStatsEpilogue` takes the LAST
   * valid object, so a forged earlier line cannot win.
   *
   * Defaulted, like its neighbours, so archived epilogues still parse.
   */
  landingReasons: z.array(z.string().max(MAX_LANDING_REASON_CHARS)).max(MAX_LANDING_REASONS).default([]),
});

export type RunStats = z.infer<typeof runStatsSchema>;

export type RunStatSignal =
  | 'deterministic'
  | 'escalation'
  | 'learned-skill'
  | 'learned-event-skill'
  | 'promotion'
  | 'refusal'
  | 'plan-refusal'
  | 'result-refusal'
  | 'acceptance-refusal'
  | 'compile-error'
  | 'demotion'
  | 'dispatch-fallback'
  | 'uncovered-obligation'
  | 'deepening'
  | 'root-remediation'
  | 'landing-remediation'
  | 'unjudged-remediation'
  | 'discarded-lesson'
  | 'skill-trigger-rejected'
  | 'suite-dispute'
  | 'suite-standstill'
  | 'cell-bound-withheld'
  | 'cell-bound-applied';

export function formatRunStatsEpilogue(stats: RunStats): string {
  // The trace retains full descriptions; the epilogue is a bounded projection.
  const landingReasons = stats.landingReasons.slice(0, MAX_LANDING_REASONS).map(reason =>
    reason.length > MAX_LANDING_REASON_CHARS ? `${reason.slice(0, MAX_LANDING_REASON_CHARS - TRUNCATED_REASON.length)}${TRUNCATED_REASON}` : reason);
  return RUN_STATS_PREFIX + JSON.stringify(runStatsSchema.parse({ ...stats, landingReasons }));
}

/** Return the last valid runner-owned epilogue, or null when a run was cut short. */
export function parseRunStatsEpilogue(log: string): RunStats | null {
  let parsed: RunStats | null = null;
  for (const line of log.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed.startsWith(RUN_STATS_PREFIX)) continue;
    try {
      const candidate = runStatsSchema.safeParse(
        JSON.parse(trimmed.slice(RUN_STATS_PREFIX.length))
      );
      if (candidate.success) parsed = candidate.data;
    } catch {
      // A torn/malformed line is ignored. An earlier valid epilogue remains
      // usable; if none exists, the burn-in reader parses the prose log.
    }
  }
  return parsed;
}
