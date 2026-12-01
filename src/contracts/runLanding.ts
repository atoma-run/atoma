/**
 * THE ONE ANSWER to "did this run land, or did it deliver?"
 *
 * There are two reasons a run can end with real work and no delivery, and they
 * COMPOSE — a run can hit its budget mid-plan AND be refused at delivery when
 * the root judges what it did report:
 *
 *   - `unfinishedPhases` — the deadline landed the dispatch before some phases
 *     ran, or a phase failed its typed checks and the phases depending on it
 *     were never started (`markLanded`, `src/atoms/dispatch.ts`; the second
 *     kind is repeated in `blockedPhases`, which explains and never decides);
 *   - `refusal` — root delivery acceptance did not accept the result, or the
 *     host could not seal the drained workspace before deepening
 *     (`src/run/depth.ts`). Neither grants delivery approval.
 *
 * Both mean `partial`: work that is real, kept and seeded, but never
 * published. Absence of both means a delivery.
 *
 * It lives in `src/contracts` because FOUR readers derive it independently and
 * none of them can import the others: the runner decides the outcome, the viz
 * client and the supervisor digest each re-derive it from a persisted trace,
 * and the project coordinator reads the epilogue the runner wrote. Before
 * 2026-09-24 the first three were three separate copies of
 * `(result.unfinishedPhases?.length ?? 0) > 0`, byte-identical and unlinked —
 * so a second reason added to one of them would have been silently missing
 * from the other two, and the visualizer would have chipped a refused run
 * green while the analyst wrote a post-mortem headed `delivered`.
 *
 * The parameter is structural on purpose: `Result` (src/core/types.ts) and the
 * persisted `VizRun['result']` (src/viz/trace.ts) are different types carrying
 * the same two fields, and this must answer the same for both.
 */
export interface LandingSignals {
  readonly unfinishedPhases?: readonly string[] | undefined;
  /** The subset of `unfinishedPhases` a failed prerequisite held back. Never a landing signal by itself. */
  readonly blockedPhases?: readonly string[] | undefined;
  readonly refusal?: string | undefined;
}

/**
 * The phases the BUDGET left unfinished: `unfinishedPhases` minus the
 * held-back entries, as a multiset, so a description that is both is counted
 * once on each side.
 */
export function budgetUnfinishedPhases(result: LandingSignals): string[] {
  const held = new Map<string, number>();
  for (const entry of result.blockedPhases ?? []) held.set(entry, (held.get(entry) ?? 0) + 1);
  return (result.unfinishedPhases ?? []).filter((entry) => {
    const left = held.get(entry) ?? 0;
    if (left === 0) return true;
    held.set(entry, left - 1);
    return false;
  });
}

/** True when the result is real work that is NOT a delivery. */
export function isLanded(result: LandingSignals | null | undefined): boolean {
  if (!result) return false;
  return (result.unfinishedPhases?.length ?? 0) > 0 || Boolean(result.refusal);
}

/**
 * Why it landed, for the readers that explain a run to a PERSON.
 *
 * Returns both reasons when both apply. A reader that reported only the phases
 * would drop the refusal — and the refusal is the half a customer needs, since
 * it is the one that says the work was judged and found wanting rather than
 * merely cut short.
 *
 * Returns an empty array for a delivery, so a caller can use it as the test.
 */
export function landingReasons(result: LandingSignals | null | undefined): string[] {
  if (!result) return [];
  const reasons: string[] = [];
  const phases = budgetUnfinishedPhases(result);
  if (phases.length > 0) {
    reasons.push(
      // The words markLanded uses (#8): a phase cut mid-flight did run.
      `reached its budget with ${phases.length} unfinished phase(s) that did not complete with an accepted result: ${phases.join(' | ')}`
    );
  }
  const blocked = result.blockedPhases ?? [];
  if (blocked.length > 0) {
    reasons.push(
      `did not start ${blocked.length} phase(s) behind a phase that failed its typed checks: ${blocked.join(' | ')}`
    );
  }
  if (result.refusal) reasons.push(`refused at delivery: ${result.refusal}`);
  return reasons;
}

/**
 * The input the run's one extra root pass reads when its earlier pass was a
 * dependency landing, refused or approved (`remediationTask`, src/run/depth.ts).
 */
export const DEPENDENCY_LANDING_INPUT = 'rootDependencyLanding';

/**
 * The host's inputs about THIS run's earlier pass: its refusal, the scope
 * drawn from it, and a dependency landing's failing checks. A report-blind
 * reviewer (`reviewAcceptanceCriteria`, `textReviewReference`) must see none
 * of them; it judges the work, never what an earlier verdict said of it. The
 * root acceptor of the pass that answers them neither (run c6193f29,
 * 2026-12-01: it repeated a repaired suite failure from the refusal). One
 * list, because the two reviewers kept hand-copied ones and the dependency
 * landing's key reached neither (review G1, 2026-10-16).
 */
export const REMEDIATION_INPUTS = ['rootAcceptanceRefusal', 'rootRemediationScope', DEPENDENCY_LANDING_INPUT] as const;

/**
 * HOW A LANDING REACHES THE NEXT RUN OF THE SAME PROJECT.
 *
 * A project run already continues from the previous run's workspace
 * (`previousSeedRun`). Until 2026-09-24 it inherited the bytes and nothing
 * else: a run could start from a workspace root delivery acceptance had
 * explicitly refused, with no record that it had been.
 *
 * ENV, NOT ARGV, and the repo says why three times over: `parseRunnerArgs`
 * DISCARDS an undeclared flag with only a warning, so a version-skewed child
 * would lose this silently; the MCP keeps a closed flag set a source-grep test
 * enforces; and argv is the E2BIG surface the 4 000-char goal already fills,
 * besides being world-readable in `ps`. Every other host→child input on this
 * launch already rides the environment, including two that carry JSON.
 *
 * THE VALUE IS THE TYPED REASONS, never the row's error string. That string is
 * recovered from a log the tenant's own goal is echoed into, so it was
 * forgeable — a goal carrying a newline and a plausible line could put the
 * tenant's words where the next run's planner reads them.
 */
export const PREVIOUS_LANDING_ENV = 'ATOMA_PREVIOUS_RUN_LANDING';

/** Serialise for the child. Empty reasons produce no variable at all. */
export function encodePreviousLanding(reasons: readonly string[] | undefined): string | null {
  const kept = (reasons ?? []).filter((reason) => reason.trim().length > 0).slice(0, 16);
  if (kept.length === 0) return null;
  return JSON.stringify(kept.map((reason) => reason.slice(0, 1_000)));
}

/**
 * Read it in the child. BOUNDED AND TOTAL: a malformed value yields nothing
 * rather than throwing, because a run must not fail to start over a hint.
 */
export function decodePreviousLanding(raw: string | undefined): string[] {
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
      .slice(0, 16)
      .map((item) => item.slice(0, 1_000));
  } catch {
    return [];
  }
}
