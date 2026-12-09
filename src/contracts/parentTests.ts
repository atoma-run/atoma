import { createHash } from 'node:crypto';
import { z } from 'zod';
import { READ_RUNS_DIRECTORY } from './readRuns.js';
import {
  PERSISTED_DETAILS_CHARS,
  PERSISTED_REQUIREMENT_CHARS,
  parentTestCauseSchema,
  parentTestStatusSchema,
  type PersistedParentTestObservation,
} from './parentTestRecord.js';

// The persisted shape, the cause vocabulary and the superseded rule live in the
// browser-safe `parentTestRecord.ts`; server code keeps importing them here.
// Client code imports `parentTestRecord.js` only: this module needs node:crypto.
export {
  PERSISTED_DETAILS_CHARS,
  PERSISTED_REQUIREMENT_CHARS,
  parentTestCauseSchema,
  parentTestStatusSchema,
  parentTestSuperseded,
  persistedParentTestSchema,
  type ParentTestCause,
  type ParentTestStatus,
  type PersistedParentTestObservation,
} from './parentTestRecord.js';

/**
 * The Vitest child's own window. Only a hang that had all of it is the code's:
 * the runner caps the child at this, and core reads a timeout in a shorter
 * window (the run deadline or the copy cut it) as the host's.
 */
export const PARENT_TEST_TIMEOUT_MS = 120_000;

/**
 * What core grants the snapshot copy on top of the child's window, under the
 * same one deadline: a copy that takes longer leaves the child a shorter
 * window, and its timeout is then the host's (second review 2026-10-16).
 */
export const PARENT_TEST_SNAPSHOT_ALLOWANCE_MS = 60_000;

/** Names omitted at every depth from the parent runner's workspace copy. */
export const PARENT_TEST_EXCLUDED_NAMES = ['.git', '.atoma-scratch', '.atoma-skeleton', READ_RUNS_DIRECTORY] as const;

/**
 * The STORED and EXECUTED bound on one suite's source: every reader of a saved
 * plan parses with it (checkpoint restore, the approval digest, the worker,
 * core's observation mapping, the run report), so lowering it would make a
 * checkpoint saved before the change throw on resume. A plan reply is held to
 * the tighter `PARENT_TEST_AUTHORED_SOURCE_MAX_CHARS` when it is parsed.
 */
export const PARENT_TEST_SOURCE_MAX_CHARS = 32_000;
/**
 * The HARD bound on a suite a planner writes now, enforced on the plan reply
 * only (`parsePlanPair`). It is the budget that keeps a new suite whole in a
 * phase block (`PARENT_TEST_PHASE_CHARS`), and 50% above the target so a
 * reviewer's request for more cases does not turn into a parser refusal
 * (review record 2026-10-16, group G4).
 */
export const PARENT_TEST_AUTHORED_SOURCE_MAX_CHARS = 12_000;
/**
 * The size a suite is asked to stay under, in the planning text and the review
 * rule. More than twice the largest focused branch suite measured (3.4k
 * characters); a suite at it costs about 2,500 output tokens once escaped.
 */
export const PARENT_TEST_SOURCE_TARGET_CHARS = 8_000;

/** Parent-authored checks; never parsed from a child's result or workspace. */
export const parentTestSuiteSchema = z.object({
  requirement: z.string().min(1).max(4000),
  cwd: z.string().max(240).default('.').refine(p => p === '.' || /^(?!\.)(?!.*(?:^|\/)\.\.(?:\/|$))[a-zA-Z0-9_./-]+$/.test(p), 'Use a relative project directory'),
  source: z.string().min(1).max(PARENT_TEST_SOURCE_MAX_CHARS),
}).strict();
export type ParentTestSuite = z.infer<typeof parentTestSuiteSchema>;

/** One digest for one suite, computed identically on the control plane and in the worker. */
export function parentTestSuiteDigest(suite: ParentTestSuite): string {
  return createHash('sha256').update(JSON.stringify(suite)).digest('hex');
}


/**
 * Every function-valued own key of `chai.Assertion.prototype` under the pinned
 * Vitest, `constructor` excepted: the matcher names a suite's `expect.extend`
 * must not redefine. A suite that tries is refused at plan time
 * (`src/atoms/parentSuiteCheck.ts`); at run time the redefinition is ignored.
 * `tests/parent-suite-check.test.ts` compares it with the live prototype, so a
 * Vitest bump that adds a matcher fails there first.
 */
export const VITEST_BUILTIN_MATCHERS: readonly string[] = [
  'Throw', 'above', 'approximately', 'assert', 'below', 'by', 'callCount', 'calledAfter', 'calledBefore',
  'calledOnceWith', 'calledWith', 'change', 'changes', 'closeTo', 'containSubset', 'decrease', 'decreases',
  'eq', 'eql', 'eqls', 'equal', 'equals', 'greaterThan', 'greaterThanOrEqual', 'gt', 'gte',
  'haveOwnProperty', 'haveOwnPropertyDescriptor', 'increase', 'increases', 'instanceOf', 'instanceof', 'key',
  'keys', 'lastCalledWith', 'lastReturnedWith', 'least', 'lessThan', 'lessThanOrEqual', 'lt', 'lte', 'match',
  'matchSnapshot', 'matches', 'members', 'most', 'nthCalledWith', 'nthReturnedWith', 'oneOf', 'ownProperty',
  'ownPropertyDescriptor', 'property', 'respondTo', 'respondsTo', 'returned', 'returnedTimes',
  'returnedWith', 'satisfies', 'satisfy', 'string', 'throw', 'throws', 'toBe', 'toBeCalled',
  'toBeCalledTimes', 'toBeCalledWith', 'toBeCloseTo', 'toBeDefined', 'toBeFalsy', 'toBeGreaterThan',
  'toBeGreaterThanOrEqual', 'toBeInstanceOf', 'toBeLessThan', 'toBeLessThanOrEqual', 'toBeNaN', 'toBeNull',
  'toBeNullable', 'toBeOneOf', 'toBeTruthy', 'toBeTypeOf', 'toBeUndefined', 'toContain', 'toContainEqual',
  'toEqual', 'toHaveBeenCalled', 'toHaveBeenCalledAfter', 'toHaveBeenCalledBefore',
  'toHaveBeenCalledExactlyOnceWith', 'toHaveBeenCalledOnce', 'toHaveBeenCalledTimes', 'toHaveBeenCalledWith',
  'toHaveBeenLastCalledWith', 'toHaveBeenNthCalledWith', 'toHaveLastResolvedWith', 'toHaveLastReturnedWith',
  'toHaveLength', 'toHaveNthResolvedWith', 'toHaveNthReturnedWith', 'toHaveProperty', 'toHaveResolved',
  'toHaveResolvedTimes', 'toHaveResolvedWith', 'toHaveReturned', 'toHaveReturnedTimes', 'toHaveReturnedWith',
  'toMatch', 'toMatchFileSnapshot', 'toMatchInlineSnapshot', 'toMatchObject', 'toMatchSnapshot', 'toReturn',
  'toReturnTimes', 'toReturnWith', 'toSatisfy', 'toStrictEqual', 'toThrow', 'toThrowError',
  'toThrowErrorMatchingInlineSnapshot', 'toThrowErrorMatchingSnapshot', 'withContext', 'withTest', 'within',
];

export const parentTestObservationSchema = z.object({
  suiteDigest: z.string(),
  suite: parentTestSuiteSchema.optional(),
  workspaceDigest: z.string(),
  /**
   * The same snapshot records without root `.atoma*` entries and without any
   * `node_modules` (host artefacts, installs, caches): what the code under test
   * is made of, so a probe record or a Vite cache is not another
   * implementation. Absent from an older worker and before a copy finished.
   */
  subjectDigest: z.string().optional(),
  status: parentTestStatusSchema,
  /** Absent from an older worker; read as a host cause. */
  cause: parentTestCauseSchema.optional(),
  passed: z.number().int().nonnegative(),
  failed: z.number().int().nonnegative(),
  skipped: z.number().int().nonnegative(),
  /** Host text, plus the runner's assertion outcomes when it reported: one valid JSON array then. */
  details: z.string(),
  /** The Vitest child's actual window, set once it is spawned. Absent: a timeout is read as the host's. */
  windowMs: z.number().int().nonnegative().optional(),
  /** The runner's stdout/stderr tail: CHILD-CONTROLLED text, never host fact. */
  output: z.string().max(6000).optional(),
  /** What the host copied before the run. Absent from an older worker and before a copy finished. */
  snapshot: z.object({
    entries: z.number().int().nonnegative(),
    files: z.number().int().nonnegative(),
    bytes: z.number().int().nonnegative(),
    links: z.number().int().nonnegative(),
    skipped: z.number().int().nonnegative(),
    unstable: z.number().int().nonnegative(),
    ms: z.number().int().nonnegative(),
  }).strict().optional(),
}).strict();
export type ParentTestObservation = z.infer<typeof parentTestObservationSchema>;

/**
 * An observation as the host holds it. `judged` is set by the host when the
 * supervisor directly above approved the result carrying it, and `observedAt`
 * when core records it; neither is ever parsed from a worker reply: the wire
 * schema is strict and has no such key.
 */
export type HeldParentTestObservation = ParentTestObservation & {
  readonly judged?: true;
  readonly observedAt?: number;
  /**
   * Host fact (2026-12-08): data files this suite names by literal path that the
   * execution it verified changed, outside the files its task declares. Set by
   * core when it has the execution's writes; never parsed from a worker reply.
   */
  readonly suiteDataEdited?: readonly string[];
};

const SUITE_DATA_LITERAL = /['"`]((?:\.{1,2}\/)?[\w@.\-/]+\.(?:json|csv|tsv|txt|xml|ya?ml|ndjson))['"`]/g;
const SUITE_DATA_CONFIG = /(^|\/)(package(-lock)?\.json|tsconfig[\w.-]*\.json|[\w.-]*\.config\.\w+|\.atoma-[\w.-]+)$/;
/** A workspace path as written: no leading `./`, no `..` segment left unresolved. */
function suiteDataPath(cwd: string, literal: string): string | undefined {
  const parts: string[] = [];
  for (const part of `${cwd}/${literal}`.replace(/\\/g, '/').split('/')) {
    if (part === '' || part === '.') continue;
    if (part === '..') { if (parts.length === 0) return undefined; parts.pop(); continue; }
    parts.push(part);
  }
  return parts.length ? parts.join('/') : undefined;
}

/**
 * The data files a parent suite names by literal path (a JSON, CSV, text, XML
 * or YAML file, read or imported), as workspace paths resolved from its cwd.
 * Configuration (package.json, tsconfig, *.config.*) and host files are left
 * out. Text in comments counts too: this only selects which writes to name.
 */
export function parentSuiteDataFiles(suite: ParentTestSuite): string[] {
  const found = new Set<string>();
  for (const match of suite.source.matchAll(SUITE_DATA_LITERAL)) {
    const path = suiteDataPath(suite.cwd, match[1]!);
    if (path && !SUITE_DATA_CONFIG.test(path)) found.add(path);
  }
  return [...found].sort();
}

/** What a persisted run keeps of an observation: no suite source, no child output. */
export function persistedParentTests(observations: readonly HeldParentTestObservation[]): PersistedParentTestObservation[] {
  return observations.map((observation) => ({
    suiteDigest: observation.suiteDigest,
    workspaceDigest: observation.workspaceDigest,
    ...(observation.subjectDigest !== undefined ? { subjectDigest: observation.subjectDigest } : {}),
    status: observation.status,
    ...(observation.cause ? { cause: observation.cause } : {}),
    passed: observation.passed,
    failed: observation.failed,
    skipped: observation.skipped,
    ...(observation.judged ? { judged: true as const } : {}),
    ...(observation.observedAt !== undefined ? { observedAt: observation.observedAt } : {}),
    ...(observation.suite ? { requirement: observation.suite.requirement.slice(0, PERSISTED_REQUIREMENT_CHARS) } : {}),
    details: observation.details.slice(0, PERSISTED_DETAILS_CHARS),
  }));
}

// A reviewer classifies scope; the host checks that every classified requirement
// actually has executable bytes. Never infer testability from prose or extensions.
const testDispositionSchema = z.object({
  kind: z.enum(['vitest', 'inspection', 'other']),
  reason: z.string().trim().min(1).max(2000),
});
export const delegationReviewSchema = z.object({
  subtasks: z.array(testDispositionSchema.extend({ index: z.number().int().nonnegative() })),
  integration: testDispositionSchema,
  independentWork: z.boolean(),
  parallelReason: z.string().trim().min(1).max(2000),
});
export type DelegationReview = z.infer<typeof delegationReviewSchema>;
export const delegationReviewEnvelopeSchema = z.object({ delegationReview: delegationReviewSchema });

/**
 * The typed edits a planner may reply with on its retained refused plan
 * (`planDeltaSchema` in src/atoms/json.ts holds their shapes, `applyPlanDeltas`
 * their meaning). Vocabulary only, behind ATOMA_REVIEW_REPAIR; none of them
 * writes suite bytes on the planner's behalf.
 */
export const PLAN_DELTA_KINDS = ['suite.replace', 'suite.split', 'dependsOn.set', 'aggregation.set', 'criteria.assign', 'obligation.add'] as const;
export type PlanDeltaKind = typeof PLAN_DELTA_KINDS[number];

/**
 * Why a root delegation review refused, named by the reviewer behind
 * ATOMA_REVIEW_REPAIR: the defects it cannot repair in `planRepair` (stage A
 * writes no suite bytes). Vocabulary only; a refusal without one is an
 * ordinary plan refusal, never the reviewer's fault.
 */
export const REVIEW_REFUSAL_KINDS = ['replan-after', 'unexecutable-proof', 'missing-interface', 'coverage', 'empty'] as const;
export type ReviewRefusalKind = typeof REVIEW_REFUSAL_KINDS[number];

/**
 * A suite a delegation REFUSAL names as one no correct implementation can pass
 * (`PARENT_TEST_UNSATISFIABLE`), by the reviewed plan's own index: a subtask's
 * zero-based index, or "plan" for the plan-level integration suite. Typed,
 * never read from the refusal's prose. Run 40c20c5d (2026-10-25): the review
 * refused three cell plans for one suite asserting that cancelling an ACTIVE
 * collection answers 400, the cell's refusal bound executed the third, and
 * root acceptance refused a correct implementation on that suite's failure.
 */
export const unsatisfiableSuiteSchema = z.object({
  suite: z.union([z.number().int().nonnegative(), z.literal('plan')]),
  // The index is what decides; a missing, blank or non-text reason reads as
  // 'unstated' rather than dropping the citation, which would restore the
  // bound on the very refusal that named the suite (review of 2026-10-25).
  reason: z.preprocess(
    value => typeof value === 'string' && value.trim() !== '' ? value.trim().slice(0, 400) : 'unstated',
    z.string().min(1).max(400),
  ),
});
export type UnsatisfiableSuite = z.infer<typeof unsatisfiableSuiteSchema>;

/**
 * What a parent-owned suite can execute, and how a plan proves what it cannot.
 * ONE definition for both sides of the contract: planners read it inside
 * `PARENT_TEST_PLANNING`, the delegation review inside
 * `DELEGATION_REVIEW_REQUEST` (src/atoms/delegationReview.ts). Until run
 * 7a7af324 (2026-10-16) only the planner held it: the root review refused a
 * plan whose compiled-UI interactions rode a declared `dom-interaction`
 * obligation on a browser-capable branch, and asked instead for a Vitest suite
 * driving the UI, which this runner can only fail (no test may spawn a
 * browser). The third refusal ended the run.
 */
export const PARENT_TEST_RUNNER_SCOPE = [
  'Do not import or re-export a project Vite/Vitest configuration, vite or vitest/config in a parent suite: these are build-tool entrypoints, whose transitive native compiler cannot run in the restricted test thread. To inspect configuration, read its source as data with node:fs; do not evaluate it. Run behavior that needs project configuration through a declared shell verification subtask instead.',
  `The verification copy excludes ${PARENT_TEST_EXCLUDED_NAMES.slice(0, -1).join(', ')} and ${PARENT_TEST_EXCLUDED_NAMES.at(-1)} at every depth, even when the working workspace contains them. A parent suite must not require files under those names or assert that a scaffold reference exists. Test the adapted application configuration and behavior in the copy. Verify scaffold generation or comparison in a shell subtask in the working workspace; its reference files are not deliverables.`,
  'WHAT A PARENT SUITE CAN RUN: one TypeScript Vitest file at the project root of a disposable workspace copy, in a Node environment. It can import real application modules by relative path, source or built output that exists when the suite runs, call their in-process APIs, and start the application\'s HTTP server in-process and request it on loopback. An extensionless relative import resolves a .js file before a .ts file of the same name, so a suite for a TypeScript module that keeps a .js forwarder beside it imports the .ts path explicitly. Code under test reads the copy and its installed packages; HOME, the temporary directory and the working directory are inside it. Reading any other path answers as for an absent file (existsSync false, ENOENT), a system binary such as /usr/bin/chromium included, and writing one is refused, so a test about a path outside the copy proves nothing: a test that a server refuses an escaping path targets a file inside the copy, such as package.json above the served directory. It has no browser and no DOM environment, cannot spawn processes (a CLI run, a browser launch), nested workers or native addons, and never loads the project\'s Vite or Vitest configuration, plugins or setup files. tsconfig `paths` aliases resolve in the suite as in the application modules it imports; CSS imports load as empty stubs (CSS-module class names map to themselves and are not checked).',
  'An existing project browser suite executed through run_shell or record_probe is NOT this restricted parent-suite runner. A verification-only task may use its requested real-browser suites without an added duplicate validate_html phase. Inspect the executed suite setup, actual user interactions and assertions, the consumed build, and its observed outcome; test names or totals alone are insufficient. This grants no automatic coverage of a declared dom-interaction obligation or root proof floor and never waives missing required behaviour.',
  'For the built-in browser route, BROWSER-ONLY BEHAVIOUR (real user input reaching a page and what it changes on screen, console errors, failed resources) is proven by a subtask routed to a child that holds validate_html. When it depends on real user input, that subtask carries "proofObligations": ["dom-interaction"]: the runtime checks the browser tool\'s own record for interactions it executed on the page, and a result without one goes to full review with that fact. That is the built-in proof route for such behaviour, never a restricted parent suite. The importable logic and HTTP routes behind the page still need a suite. A CLI process is proven by a subtask that runs it.',
].join('\n');

/**
 * What makes a parent suite sufficient, and what refuses a plan, for both sides
 * of the contract: the planning guidance below and DELEGATION_REVIEW_REQUEST.
 * Runs 7a7af324, aaa6b442 and 63feeb3c (2026-10-16) each failed after three
 * refused root plans. Two rounds in three refused a plan for what the round
 * before had asked: the requests travelled in `additionalContext`, which the
 * root never forwarded. Others asked for cases the task never named (a
 * scheduler's history cap), while the plan cap kept suites from listing them all.
 */
export const PARENT_TEST_SUFFICIENCY = [
  'For an additive configuration change, retain every existing entry and assert the requested addition. An existing exclusion is not permission to remove it or to assert its absence. Distinguish the ordinary suite from a separately configured browser suite: their selections need not be the same. Inspect the baseline configuration as data before choosing assertions.',
  'A SUFFICIENT SUITE imports and calls the real application module it claims to test (a helper may wrap that module, never replace it); asserts exact values the module returns, persists or serves, so that getting a behaviour the task or its criteria name wrong changes a checked value; and includes at least one negative or boundary case. It need not cover cases the task never asks for, including ones the existing repository suites already run. It asserts what the task or its criteria state and nothing they do not: never ask for a bound, limit, count, delay or policy they leave open (a retry cap where the task says the page retries by itself, a timeout value it never gives), and never for one that contradicts them.',
  'When product behavior is exercised through a test helper the implementation child must author or repair, the parent suite must independently establish the relevant setup, actions and observations from the real module, raw HTTP responses or reopened persisted state. Fields returned by that helper are not an independent oracle: it could call the supplied factory and still fabricate every outcome. A factory-call assertion supplements behavior assertions; it never replaces them. External-service fixtures and legitimate utilities remain allowed; do not confuse the application under test with a helper reporting what it claims happened.',
  'At plan review, a proposed new or changed interface may not be implemented yet, and a regression is expected to fail before repair. Judge whether the declared implementation can satisfy requirement-backed assertions using the real interfaces; do not demand a passing implementation before delegation. Ground expected fields, serialized column positions, statuses and timing in observed contracts or an explicit requested change, and identify that basis in the suite justification. Read identifiers from the actual serialized key or export header, not a guessed alias or column position. For a negative request, trace guards in their actual order: satisfy independent preconditions before asserting the guard under test, or assert the earlier guard when deliberately violating it. Missing source leaves the contract unknown. Do not invent an API alias or change correct behavior solely to satisfy an unsupported test convention.',
].join('\n');

/**
 * Where a plan's integration suite sits: ONE rule, read by the planner, the
 * delegation review and the host's refusal (`enforceParsedDelegationReview`).
 * A join subtask's suite runs when that subtask returns, on the workspace every
 * other subtask, all before it, left; a plan-level suite runs after
 * aggregation, which writes nothing, on that same workspace.
 * Run 40c20c5d (2026-10-25) put its integration suite on such a join, the
 * review approved it as the plan's, and the host refused it for want of a
 * plan-level copy: a 121 s top-tier replan moved the same suite up a level.
 */
export const PARENT_TEST_INTEGRATION_PLACEMENT = 'AN INTEGRATION SUITE is either the plan-level acceptanceTests or the acceptanceTests of the plan\'s JOIN subtask: its LAST subtask, which declares outputs and comes after every other subtask (at least two implementation branches among them), through dependsOn directly or transitively, or by order in a sequential plan. Nothing may run beside or after the join, not even a report; put a later step before it or keep the suite at plan level. Both run on the joined workspace; the join\'s suite runs when that subtask returns, so its own branch repairs what the suite finds.';

/** The suite defects that refuse a plan in every review round; see PARENT_TEST_SUFFICIENCY. */
export const PARENT_TEST_BLOCKING_DEFECTS = 'BLOCKING SUITE DEFECTS, which refuse a plan in any review round: a suite that does not import and call the real module it claims to test, or tests a helper or mock standing in for it; trivial or placeholder assertions, or none on values the module produces; no negative or boundary case; an interface the suite assumes that the application does not have; an assertion no correct implementation can pass, because it contradicts the task, its criteria or another assertion; a testable implementation subtask without a parent-owned suite; interacting implementation branches without an integration suite, at plan level or on their join subtask (a plan with ONE implementation subtask has no join and needs none: a verification, browser or report step after it is not an implementation branch, and its suite stays on that subtask); a behaviour the task or its criteria name that no suite can fail on; a proof the runtime cannot execute.';

/**
 * What a delegation review lists in a refusal's `unsatisfiableSuites`: the
 * blocking defects no correct implementation survives, as against a suite that
 * is merely insufficient, which a correct implementation passes. Only the
 * former may never execute; the cell's refusal bound (`MAX_CELL_PLAN_REFUSALS`,
 * L3Atom) executes the latter's plan rather than replan for coverage forever.
 */
export const PARENT_TEST_UNSATISFIABLE = 'UNSATISFIABLE SUITES: a refusal also lists, in "unsatisfiableSuites", every suite of this plan that no correct implementation of the task can pass: an assertion that contradicts the task, its criteria or another assertion of the plan; an interface neither the application nor this plan\'s implementation provides; a proof the runtime cannot execute. Each entry is {"suite": <the zero-based index of the subtask carrying it, or "plan" for the plan-level suite>, "reason": "the contradiction, naming the assertion and the requirement it breaks"}. Never list a suite a correct implementation passes, however insufficient: a missing suite, case, negative case or assertion is a request, not an unsatisfiable suite. Give [] when there is none. A refusal citing one: {"approved": false, "reasoning": "subtask 1\'s suite expects 404 for a stored id the task says is returned", "scope": "ephemeral", "modifications": {"additionalContext": "assert 200 with the stored record; keep 404 for an unknown id"}, "unsatisfiableSuites": [{"suite": 1, "reason": "expects 404 for a stored id the task requires to return 200"}]}.';

/** Shared execution ownership for planners and delegation reviewers (Attica a99ef64e). */
export const PARENT_TEST_EXECUTION = [
  'The runtime schedules each supplied parent-owned suite after its implementation branch returns, before result validation; a plan-level suite runs after its branches join. A plan need not ask a child to invoke or report that host-run suite, so the absence of such a child step does not refuse a plan.',
  'The runtime owns the suite, runner, configuration and result. Children may add their own tests but cannot replace the parent\'s suite. No package script/config is used for these checks. Install the application\'s dependencies before verification, build any output the suite imports before it runs, and perform separately requested project tests or browser/CLI checks.',
  'A scheduled suite is not evidence that it ran or passed: result review uses only the host-observed parent-test record, and failed or unavailable checks retain their existing consequences.',
].join('\n');

export const PARENT_TEST_PLANNING = `PARENT-OWNED ACCEPTANCE TESTS:
For TypeScript application work, define acceptanceTests on each implementation subtask BEFORE execution:
{"requirement":"the assigned behavior and its observable interface","cwd":".","source":"import { test, expect } from 'vitest'; import { add } from './src/add.ts'; test('adds', () => { expect(add(2, 3)).toBe(5); });"}.
The acceptanceTests source is a JSON string: write every backslash as \\\\ (a regex \\d becomes \\\\d in JSON) and escape double quotes and newlines, once (a line break is \\n in JSON, never \\\\n); prefer single-quoted TypeScript strings in test code.
The source is one TypeScript Vitest file placed at the project root in a disposable workspace copy. Each suite is a self-contained file: it cannot import or share setup with another suite, so include only the setup its own assertions need. Keep it to its own branch's contract, usually 2,000–4,000 characters and under ${PARENT_TEST_SOURCE_TARGET_CHARS.toLocaleString('en-US')}; do not repeat assertions another suite already makes; cross-branch behaviour belongs in the integration suite.
${PARENT_TEST_RUNNER_SCOPE}
Use relative imports of real application modules; test importable modules and in-process APIs.
Use Vitest's built-in matchers; expect.extend may only add new names; custom equality testers, snapshot serializers and file snapshots are unavailable (inline snapshots work).
L3 assigns criteria, interfaces and tests to EACH L2 branch. L2 proposes contract tests for EACH L1; L3 reviews them with the L2 plan before any L1 starts. Specify branch contracts before parallel implementation.
Plan-level acceptanceTests run after the branches join: L3 owns integration tests in addition to its per-L2 tests. ${PARENT_TEST_INTEGRATION_PLACEMENT} Do not require future branches' behavior in a leaf suite.
${PARENT_TEST_SUFFICIENCY}
${PARENT_TEST_BLOCKING_DEFECTS}
Tests must exercise actual code and observable behavior, including relevant negative/boundary cases. Mock external services only; no trivial assertions, implementation replacement, skip/todo/only, hidden requirements or real external traffic.
A source revision is a new plan requiring parent review. Never weaken assertions to obtain green; explain a requirement-backed correction in the plan reasoning. A failing test can be wrong: challenge its contract explicitly.
${PARENT_TEST_EXECUTION}
For non-code work or repository inspection, explain the appropriate evidence in reasoning and omit acceptanceTests; do not fabricate tests. Unknown interfaces do NOT exempt a later implementation branch. At L3, if inspection is necessary first, return an inspection-ONLY plan with replanAfter:true, no outputs, no implementation or final-verification subtasks. Discovery fans out like any other plan: give each independent inspection its own parallel subtask. The host executes it read-only, then asks L3 for a fresh implementation plan using the observations. Only one discovery round is allowed; never promise a future plan revision in prose. L2 cannot request replanAfter.
Passing tests prove only their assertions; semantic and integration review remain required.`;

export const PARALLEL_BRANCH_PLANNING = `REQUIRED PARALLEL DELEGATION:
Whenever useful independent branches exist, delegate them to distinct child tasks and execute them in parallel; at L3 these are multiple L2 branches, not one L2 hiding all independent work.
Use concat or llm-synthesize with optional dependsOn: [zero-based earlier subtask indices]. A branch starts as soon as all its own dependencies finish; omitted/empty means independent. A join names every branch it consumes. Example: scaffold index 0; modules indices 1 and 2 each dependOn:[0]; integration index 3 dependsOn:[1,2].
Dependencies declare actual data/file prerequisites, never artificial ordering. Shared files, package manifests and interfaces need a single owner or an explicit dependency. Explain genuine coupling when choosing sequential. Branch review must not wait for unrelated siblings.`;
