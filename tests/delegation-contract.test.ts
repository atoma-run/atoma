import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import { AtomRegistry } from '../src/registry/atomRegistry.js';
import { openDb } from '../src/registry/db.js';
import { DISCOVERY_REPORT_CHARS, L3Atom, ROOT_PLAN_ATTEMPTS, discoveryInputs, routeCrossBucketVerification } from '../src/atoms/L3Atom.js';
import { L2Atom } from '../src/atoms/L2Atom.js';
import { DELEGATION_REVIEW_HEADER, DELEGATION_REVIEW_REQUEST, approvalDigest, delegationReviewRequest, delegationReviewTaskKey, enforceDelegationReview, enforceParsedDelegationReview, inheritedObligationsNote, isClassificationFault, misreadDelegationReview, previousRefusalsNote, parseRepairingReview, refusalWithRequests, reviewFaultNote, routingIndexNote } from '../src/atoms/delegationReview.js';
import type { RootDelegationApproval, RootPhaseCheckpoint } from '../src/contracts/runCheckpoint.js';
import { parseVerdict, planSchema, reviewerPlanDeltaSchema } from '../src/atoms/json.js';
import { superviseLoop, type SupervisionHooks } from '../src/core/supervisor.js';
import type { BranchEventInfo, LlmCompletionRequest, LlmCompletionResponse, Plan, Result, RunContext, Task, Tool, ToolExecutor } from '../src/core/types.js';
import { RUN_STATS_PREFIX, parseRunStatsEpilogue, type RunStatSignal } from '../src/contracts/runStats.js';
import { PARENT_TEST_BLOCKING_DEFECTS, PARENT_TEST_EXECUTION, PARENT_TEST_INTEGRATION_PLACEMENT, PARENT_TEST_RUNNER_SCOPE, PARENT_TEST_UNSATISFIABLE, parentTestSuiteDigest, type DelegationReview, type ParentTestSuite } from '../src/contracts/parentTests.js';
import { PROOF_OBLIGATIONS } from '../src/contracts/attestation.js';
import { READ_ONLY_TASK_LINE } from '../src/contracts/readOnlyPhase.js';
import { mockOtherProofReview } from './helpers/delegationReview.js';
import { MockLlmClient } from '../src/core/llm.js';
import { modelForTier } from '../src/core/models.js';
import { ValidationError } from '../src/core/errors.js';
import { ROOT_DELEGATION_REVIEW_PARAMS, thinkingReviewModel, thinkingReviewModels } from '../src/atoms/cost.js';
import { PLAN_VERDICT_PARAMS, VALIDATION_PARAMS, VALIDATION_SYSTEM_PROMPT, llmVerdict } from '../src/atoms/verdict.js';
import { createHash, randomUUID } from 'node:crypto';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { RunCheckpointStore, SequentialCheckpoint } from '../src/run/checkpoint.js';
import { closeStoreHandles } from '../src/core/stores.js';
import { withRecoveryEffects } from '../src/core/recoveryEffects.js';
import { makeCtx } from './helpers.js';
import { makePlan } from './helpers/factories.js';

const databases: ReturnType<typeof openDb>[] = [];
const roots: string[] = [];

afterEach(() => {
  for (const db of databases.splice(0)) db.close();
  closeStoreHandles();
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

function actors() {
  const db = openDb(':memory:');
  databases.push(db);
  const registry = new AtomRegistry(db);
  const seed = { description: 'module author', systemPrompt: 'delegate', tools: [], params: {}, createdBy: 'test' };
  const tissue = registry.create(3, seed);
  const cell = registry.create(2, seed);
  for (let i = 0; i < 10; i++) registry.recordSuccess(cell.name);
  return {
    tissue: L3Atom.buildWithModel(tissue, registry, 'mock'),
    cell: L2Atom.fromType(registry.getByName(cell.name)!, registry),
    registry,
  };
}

const suite = {
  requirement: 'signed addition',
  cwd: '.',
  source: "import {test,expect} from 'vitest';import {add} from './add.ts';test('signed sums',()=>{expect(add(2,3)).toBe(5);expect(add(-2,1)).toBe(-1)});",
};

const result: Result = {
  output: { exports: ['add(a,b)'] },
  summary: 'Observed add export',
  trace: [],
  producedBy: { name: 'cell', tier: 2, viaFallback: false },
};

function review(kinds: ('vitest' | 'inspection' | 'other')[], independentWork = false, integration: 'vitest' | 'inspection' | 'other' = 'other') {
  return {
    approved: true,
    reasoning: 'scope reviewed',
    delegationReview: {
      subtasks: kinds.map((kind, index) => ({ index, kind, reason: 'actual assigned scope' })),
      integration: { kind: integration, reason: 'integration scope' },
      independentWork,
      parallelReason: 'actual dependency analysis',
    },
  };
}

const runnable = () => makePlan({ subtasks: [{ description: 'Implement signed addition', outputs: ['add.ts'], acceptanceTests: suite }] });

describe('mandatory delegation contracts', () => {
  it('blocks the observed deferred-tests migration plan even when a reviewer says approved', async () => {
    const { tissue } = actors();
    const ctx = makeCtx();
    const observed = makePlan({
      aggregation: { mode: 'sequential' },
      subtasks: [
        { description: 'Inspect and obtain parent approval later' },
        { description: 'Migrate all application modules after that review', outputs: ['server.ts', 'ui.ts'] },
        { description: 'Check the built app' },
      ],
    });
    const plan = vi.spyOn(tissue, 'plan').mockResolvedValue(observed);
    const execute = vi.spyOn(tissue, 'execute').mockResolvedValue(result);
    for (let i = 0; i < ROOT_PLAN_ATTEMPTS; i++) ctx.llm.enqueueText(JSON.stringify(review(['inspection', 'vitest', 'other'], true, 'vitest')));

    await expect(tissue.handle({ description: 'Migrate Attica to TypeScript' }, ctx)).rejects.toThrow('Missing parent-owned');

    expect(plan).toHaveBeenCalledTimes(ROOT_PLAN_ATTEMPTS);
    expect(execute).not.toHaveBeenCalled();
    expect(ctx.llm.calls.every(c => c.role === 'validate-plan' && !c.tools && !c.executor)).toBe(true);
  });

  it('rejects linear or grouped plans when the review identifies independent work', () => {
    expect(enforceDelegationReview(runnable(), JSON.stringify(review(['vitest'], true)), false)?.approved).toBe(false);
    const chain = makePlan({
      subtasks: [
        { description: 'A', acceptanceTests: suite },
        { description: 'B', acceptanceTests: suite, dependsOn: [0] },
      ],
    });
    expect(enforceDelegationReview(chain, JSON.stringify(review(['vitest', 'vitest'], true)), false)?.approved).toBe(false);
    const parallel = { ...chain, subtasks: chain.subtasks.map(s => ({ ...s, dependsOn: undefined })) };
    expect(enforceDelegationReview(parallel, JSON.stringify(review(['vitest', 'vitest'], true)), false)).toBeUndefined();
  });

  it('permits a reviewed non-code task and does not invent Vitest requirements', async () => {
    const { tissue } = actors();
    const ctx = makeCtx();
    vi.spyOn(tissue, 'plan').mockResolvedValue(makePlan({ subtasks: [{ description: 'Write usage documentation', outputs: ['README.md'] }] }));
    const execute = vi.spyOn(tissue, 'execute').mockResolvedValue(result);
    ctx.llm.enqueueText(JSON.stringify(review(['other'])));

    await expect(tissue.handle({ description: 'Document the existing API' }, ctx)).resolves.toBe(result);

    expect(execute).toHaveBeenCalledOnce();
  });

  it('executes only the repaired plan after rejecting missing tests', async () => {
    const { tissue } = actors();
    const ctx = makeCtx();
    vi.spyOn(tissue, 'plan')
      .mockResolvedValueOnce(makePlan({ subtasks: [{ description: 'Implement add' }] }))
      .mockResolvedValueOnce(runnable());
    const execute = vi.spyOn(tissue, 'execute').mockResolvedValue(result);
    ctx.llm.enqueueText(JSON.stringify(review(['vitest'])));
    ctx.llm.enqueueText(JSON.stringify(review(['vitest'])));

    await tissue.handle({ description: 'Implement signed addition' }, ctx);

    expect(execute).toHaveBeenCalledOnce();
    expect(execute.mock.calls[0]?.[1].subtasks[0]?.acceptanceTests).toEqual(suite);
  });

  it('performs read-only discovery then replans from observed interfaces before implementation', async () => {
    const { tissue } = actors();
    const ctx = {
      ...makeCtx(),
      rootCheckpoint: {
        restore: () => null,
        completed: [],
        planned: vi.fn<RootPhaseCheckpoint['planned']>(),
        beforePhase: vi.fn(),
        afterPhase: vi.fn(async () => {}),
        finalizing: vi.fn(),
      },
    };
    const discovery = planSchema.parse({ ...makePlan({ subtasks: [{ description: 'Inspect exports' }] }), replanAfter: true });
    const plan = vi.spyOn(tissue, 'plan').mockResolvedValueOnce(discovery).mockResolvedValueOnce(runnable());
    const execute = vi.spyOn(tissue, 'execute').mockResolvedValue(result);
    ctx.llm.enqueueText(JSON.stringify(review(['inspection'], false, 'inspection')));
    ctx.llm.enqueueText(JSON.stringify(review(['vitest'])));

    await tissue.handle({ description: 'Migrate the real application' }, ctx);

    expect(execute.mock.calls[0]?.[0].readOnly).toBe(true);
    expect(execute.mock.calls[0]?.[2].rootCheckpoint).toBeUndefined();
    expect(plan.mock.calls[1]?.[0].inputs?.['repositoryDiscovery']).toMatchObject({ summary: result.summary });
    expect(plan.mock.calls[1]?.[0].description).toBe('Migrate the real application');
    expect(execute.mock.calls[1]?.[0].readOnly).toBeUndefined();
    expect(execute.mock.calls[1]?.[1].subtasks[0]?.acceptanceTests).toEqual(suite);
    expect(ctx.rootCheckpoint.planned).toHaveBeenCalledOnce();
    expect(ctx.rootCheckpoint.planned.mock.calls[0]?.[1]).toMatchObject({ subtasks: [{ acceptanceTests: suite }] });
  });

  // Run d37d2f8f (2026-10-16): the L3 synthesis of a two-branch discovery
  // dropped the scheduler interface one branch had read (configure, onDue);
  // the replan could not inspect again and three plans tested invented
  // adapters. Discovery is now joined on the host and each branch report is
  // forwarded, so the replan and its review see what the branch saw.
  it('joins a discovery on the host and hands each branch report to the replan and its review', async () => {
    const { tissue } = actors();
    const ctx = makeCtx();
    const discoveryPlan = planSchema.parse({ ...makePlan({ subtasks: [{ description: 'Inspect browser modules' }, { description: 'Audit maintained tests' }] }), replanAfter: true });
    const plan = vi.spyOn(tissue, 'plan').mockResolvedValueOnce(discoveryPlan).mockResolvedValueOnce(runnable());
    const branchReports = [
      'AtticaScheduler(dir,{now,onDue}).configure(values={}) sets enabled, time and timezone; tick() calls onDue when due.',
      { checkpoint: 'loadCheckpoint(file) and recoverAndLoad(file) take the checkpoint FILE path' },
    ];
    const execute = vi.spyOn(tissue, 'execute')
      .mockResolvedValueOnce({ ...result, output: branchReports, summary: '2 subtasks aggregated (concat): #1 modules read | #2 tests audited' })
      .mockResolvedValue(result);
    ctx.llm.enqueueText(JSON.stringify(review(['inspection', 'inspection'], false, 'inspection')));
    ctx.llm.enqueueText(JSON.stringify(review(['vitest'])));

    await tissue.handle({ description: 'Migrate the real application' }, ctx);

    expect(execute.mock.calls[0]?.[1].aggregation).toEqual({ mode: 'concat' });
    const handed = plan.mock.calls[1]?.[0].inputs?.['repositoryDiscovery'] as { branches: { subtask: string; report: string }[] };
    expect(handed.branches).toHaveLength(2);
    expect(handed.branches[0]).toEqual({ subtask: 'Inspect browser modules', report: branchReports[0] });
    expect(handed.branches[1]!.report).toContain('loadCheckpoint(file) and recoverAndLoad(file)');
    const replanReview = ctx.llm.calls.filter(call => call.role === 'validate-plan')[1]!.userContent;
    expect(replanReview).toContain('configure(values={})');
    expect(replanReview).toContain('recoverAndLoad(file)');
  });

  it('shares the branch report budget equally, so one long branch cannot crowd out another', () => {
    const discoveryPlan = planSchema.parse({ ...makePlan({ subtasks: [{ description: 'a' }, { description: 'b' }] }), replanAfter: true });
    const inputs = discoveryInputs(discoveryPlan, { ...result, output: ['x'.repeat(50_000), 'THE FACT'] }) as { branches: { report: string }[] };
    expect(inputs.branches[0]!.report.length).toBe(DISCOVERY_REPORT_CHARS / 2);
    expect(inputs.branches[1]!.report).toBe('THE FACT');
  });

  it('never turns a failed discovery into implementation', async () => {
    const { tissue } = actors();
    const ctx = makeCtx();
    const plan = vi.spyOn(tissue, 'plan').mockResolvedValue({ ...makePlan({ subtasks: [{ description: 'inspect' }] }), replanAfter: true });
    vi.spyOn(tissue, 'execute').mockResolvedValue({ ...result, refusal: 'inspection failed' });
    ctx.llm.enqueueText(JSON.stringify(review(['inspection'], false, 'inspection')));

    expect((await tissue.handle({ description: 'Migrate' }, ctx)).refusal).toBe('inspection failed');

    expect(plan).toHaveBeenCalledOnce();
  });

  it('does not accept missing, duplicate or out-of-range classifications', () => {
    const p = runnable();
    for (const r of [
      { approved: true },
      review([]),
      review(['vitest', 'vitest']),
      {
        ...review(['vitest']),
        delegationReview: { ...review(['vitest']).delegationReview, subtasks: [{ index: 1, kind: 'vitest', reason: 'wrong' }] },
      },
    ]) {
      expect(enforceDelegationReview(p, JSON.stringify(r), false)?.approved).toBe(false);
    }
  });

  it('refuses discovery with writes, repeated discovery, and child-authored discovery', () => {
    const discovery: Plan = { ...runnable(), replanAfter: true };
    expect(enforceDelegationReview(discovery, JSON.stringify(review(['inspection'], false, 'inspection')), true)?.approved).toBe(false);
    const clean = { ...discovery, subtasks: [{ description: 'inspect' }] };
    expect(enforceDelegationReview(clean, JSON.stringify(review(['inspection'], false, 'inspection')), false)?.approved).toBe(false);
    expect(enforceDelegationReview(clean, JSON.stringify(review(['vitest'])), true)?.approved).toBe(false);
  });

  it('makes L3 reject a trusted L2 omitting L1 suites before leaf execution', async () => {
    const { tissue, cell } = actors();
    const ctx = makeCtx();
    ctx.llm.enqueueText(JSON.stringify(review(['vitest'])));

    const verdict = await tissue.validatePlan(cell, makePlan({ subtasks: [{ description: 'Implement add' }] }), { description: 'add', acceptanceTests: suite }, ctx);

    expect(verdict.approved).toBe(false);
    expect(verdict.reasoning).toContain('Missing parent-owned');
    expect(ctx.llm.calls).toHaveLength(1);
  });
});

describe('a reviewer asking the plan for its own delegationReview (run f41efe87, 2026-10-24)', () => {
  const refusal = (reasoning: string, additionalContext?: string) =>
    ({ approved: false as const, reasoning, ...(additionalContext ? { modifications: { additionalContext } } : {}) });

  it('recognises the misreading in either wording the run produced', () => {
    expect(misreadDelegationReview(refusal('The mandatory delegationReview object is absent, so the required per-subtask and integration contract classification cannot be executed.'))).toBe(true);
    expect(misreadDelegationReview(refusal('The plan still omits the mandatory complete delegationReview object, so its per-subtask and integration classification cannot execute.'))).toBe(true);
    expect(misreadDelegationReview(refusal('Routing is acceptable.', 'Add complete delegationReview classifying both subtasks as other; the plan lacks it.'))).toBe(true);
  });

  it('leaves real plan refusals and approvals alone, even when they name the object', () => {
    expect(misreadDelegationReview({ approved: true, reasoning: 'delegationReview attached' })).toBe(false);
    expect(misreadDelegationReview(refusal('Missing parent-owned acceptanceTests on subtask 0; the suite must import the real module.'))).toBe(false);
    expect(misreadDelegationReview(refusal('Subtask 1 mixes implementation with inspection, so no single delegationReview kind fits it; split the branch.'))).toBe(false);
    expect(misreadDelegationReview(refusal('Independent work is serialised; fan out the two modules.'))).toBe(false);
  });

  it('tells the reviewer in both prompts that the object is its own output', () => {
    expect(DELEGATION_REVIEW_REQUEST).toContain('never of the plan');
    expect(VALIDATION_SYSTEM_PROMPT).toContain('never refuse a plan for lacking it');
  });
});

// Run 9e134e49 (2026-10-24): the root review asked a verification plan that
// runs the project's own browser suites for a dom-interaction obligation; the
// browser and server it then started stayed alive beside those suites.
it('reaches the root delegation reviewer with the existing browser suites as a browser route', async () => {
  const db = openDb(':memory:');
  databases.push(db);
  const registry = new AtomRegistry(db);
  const seed = { description: 'verifier', systemPrompt: 'delegate', tools: [], params: {}, createdBy: 'test' };
  const tissue = L3Atom.buildWithModel(registry.create(3, seed), registry, 'mock');
  registry.create(2, seed);
  const ctx = makeCtx();
  vi.spyOn(tissue, 'plan').mockResolvedValue(makePlan({ subtasks: [{ description: 'Run npm run test:browser:ui and npm run test:browser and report their outcomes' }] }));
  vi.spyOn(tissue, 'execute').mockResolvedValue({ output: 'done', summary: 'done', trace: [], producedBy: { tier: 3, name: tissue.name, viaFallback: false } });
  ctx.llm.enqueueText(JSON.stringify(review(['other'])));
  await tissue.handle({ description: 'Run the project browser suites offline and report' }, ctx);
  const reviewCall = ctx.llm.calls.find(call => call.role === 'validate-plan');
  expect(reviewCall?.userContent).toContain("runs the project's own existing real-browser suites through run_shell or record_probe");
  expect(reviewCall?.userContent).toContain('never ask that plan for an added validate_html subtask or a dom-interaction obligation');
  expect(reviewCall?.userContent).toContain('Behaviour no such suite exercises still needs its browser route');
});

// Group D, review 2026-10-16: the root review runs on tier 2 with its own
// parameters, a reviewer's own failure re-reviews the same plan on the
// validation model, and an unparseable root plan spends an attempt.
describe('root delegation review robustness', () => {
  const SOURCE = "import { test, expect } from 'vitest';\nimport { add } from './add.ts';\ntest('adds digits', () => {\n  expect(String(add(2, 3))).toMatch(/\\d+/);\n  expect(add(-2, 1)).toBe(-1);\n});";

  function planReply(cellName: string, source = SOURCE): string {
    const strategy = { strategy: 'reuse', target: cellName, reasoning: 'Existing module author' };
    const plan = {
      reasoning: 'One tested module',
      delivery: 'files',
      subtasks: [{ description: 'Implement signed addition', preferredChild: cellName, outputs: ['add.ts'],
        acceptanceTests: { requirement: 'signed addition', cwd: '.', source } }],
      aggregation: { mode: 'sequential' },
      expectedOutput: 'add.ts',
    };
    return JSON.stringify([strategy, plan]);
  }

  /** Routes by role: the real L3.plan (prefilter, plan) and the root review. */
  function routedLlm(
    cellName: string,
    plans: { text: string; stopReason?: string }[],
    reviews: { text: string; stopReason?: string }[],
  ): MockLlmClient {
    const llm = new MockLlmClient();
    const route = (req: LlmCompletionRequest): LlmCompletionResponse => {
      let next: { text: string; stopReason?: string } | undefined;
      if (req.role === 'prefilter') {
        next = { text: JSON.stringify({ kind: 'reuse', target: cellName, confidence: 'high', reasoning: 'fits' }) };
      } else if (req.role === 'plan') {
        next = plans.shift();
      } else if (req.role === 'validate-plan') {
        next = reviews.shift();
      }
      if (!next) throw new Error(`Unexpected ${req.role} call`);
      return {
        text: next.text,
        stopReason: next.stopReason ?? 'end_turn',
        usage: { inputTokens: 10, outputTokens: 10 },
      };
    };
    for (let i = 0; i < 40; i++) llm.enqueue(route);
    return llm;
  }

  function routedActors() {
    const db = openDb(':memory:');
    databases.push(db);
    const registry = new AtomRegistry(db);
    const seed = { description: 'module author', systemPrompt: 'delegate', tools: [], params: {}, createdBy: 'test' };
    const tissue = registry.create(3, seed);
    const cell = registry.create(2, seed);
    return { tissue: L3Atom.buildWithModel(tissue, registry, 'mock'), cellName: cell.name };
  }

  const approval = JSON.stringify(review(['vitest']));
  const FAULT_NOTE = 'AN EARLIER REVIEW OF THIS SAME PLAN APPROVED IT BUT COULD NOT BE USED';

  it('reviews the root plan on tier 2 with its own parameters, and child plans on the validation model', async () => {
    const { tissue, cell } = actors();
    const ctx = makeCtx();
    vi.spyOn(tissue, 'plan').mockResolvedValue(runnable());
    vi.spyOn(tissue, 'execute').mockResolvedValue(result);
    ctx.llm.enqueueText(approval);
    await tissue.handle({ description: 'Implement signed addition' }, ctx);
    const root = ctx.llm.calls.find(call => call.role === 'validate-plan');
    expect(root?.model).toBe(modelForTier(2));
    expect(root?.params).toEqual(ROOT_DELEGATION_REVIEW_PARAMS);

    ctx.llm.enqueueText(approval);
    await tissue.validatePlan(cell, runnable(), { description: 'add', acceptanceTests: suite }, ctx);
    const child = ctx.llm.calls.at(-1);
    expect(child?.model).toBe(modelForTier(1));
    expect(child?.params).toEqual(PLAN_VERDICT_PARAMS);
  });

  // Run 022520f5 (2026-12-06): cells pinned to Haiku under molecules on Sonnet put the root review on Haiku,
  // which refused an Opus plan three times; the same recorded review approved it 3 of 3 on Sonnet.
  describe('with the two lower tiers pinned the other way round', () => {
    const withPins = async <T>(l1: string, l2: string, act: () => Promise<T> | T): Promise<T> => {
      const saved = { l1: process.env['ATOMA_MODEL_L1'], l2: process.env['ATOMA_MODEL_L2'] };
      const restore = (name: string, value: string | undefined) => {
        if (value === undefined) delete process.env[name];
        else process.env[name] = value;
      };
      process.env['ATOMA_MODEL_L1'] = l1;
      process.env['ATOMA_MODEL_L2'] = l2;
      try { return await act(); } finally { restore('ATOMA_MODEL_L1', saved.l1); restore('ATOMA_MODEL_L2', saved.l2); }
    };
    const SONNET = 'own:anthropic:sonnet';
    const HAIKU = 'own:anthropic:haiku';

    it('swaps the two review models only for a dearer tier 1 of the same vendor, both priced', () => {
      const of = (l1: string, l2: string) => thinkingReviewModels({ ATOMA_MODEL_L1: l1, ATOMA_MODEL_L2: l2 });
      // Either way round the host knows the dearer one: `ordered`.
      expect(of(SONNET, HAIKU)).toEqual({ review: SONNET, other: HAIKU, ordered: true });
      expect(of(HAIKU, SONNET)).toEqual({ review: SONNET, other: HAIKU, ordered: true });
      expect(thinkingReviewModel({ ATOMA_MODEL_L1: SONNET, ATOMA_MODEL_L2: HAIKU })).toBe(SONNET);
      // Payer modes of one vendor compare; equal prices keep tier 2.
      expect(of('own:anthropic:sonnet', 'sub:anthropic:haiku').review).toBe('own:anthropic:sonnet');
      expect(of('own:anthropic:sonnet', 'sub:anthropic:sonnet')).toEqual({ review: 'sub:anthropic:sonnet', other: 'own:anthropic:sonnet', ordered: false });
      // Across vendors a list price orders nothing: Haiku is priced above other vendors' larger models.
      for (const tier2 of ['api:zai:glm-4.5-air', 'api:zai:glm-5.3', 'api:xai:grok-4.3', 'api:mistral:mistral-large-latest', 'api:openai:gpt-5.6-terra']) {
        expect(of('api:anthropic:claude-haiku-4-5', tier2), tier2).toEqual({ review: tier2, other: 'api:anthropic:claude-haiku-4-5', ordered: false });
      }
      // An unpriced or local tier has no price to compare: tier 2 stays, whichever side it is on.
      expect(of(SONNET, 'api:ollama:llama3').review).toBe('api:ollama:llama3');
      expect(of('api:ollama:qwen3:8b', HAIKU).review).toBe(HAIKU);
      expect(of('api:ollama:haiku-mini', 'api:ollama:glm4:9b').review).toBe('api:ollama:glm4:9b');
      expect(of('sub:anthropic:haiku', 'sub:anthropic:not-a-listed-model').review).toBe('sub:anthropic:not-a-listed-model');
      // No price, no order: neither side is known to be the stronger.
      for (const [l1, l2] of [[SONNET, 'api:ollama:llama3'], ['api:ollama:qwen3:8b', HAIKU], ['sub:anthropic:haiku', 'sub:anthropic:not-a-listed-model']] as const) {
        expect(of(l1, l2).ordered, `${l1} / ${l2}`).toBe(false);
      }
    });

    const cut = { text: '{"approved": true', stopReason: 'max_tokens', usage: { inputTokens: 1, outputTokens: 1 } };
    const three = () => makePlan({ aggregation: { mode: 'sequential' }, subtasks: [0, 1, 2].map(n => ({ description: `Phase ${n}`, outputs: [`add${n}.ts`], acceptanceTests: suite })) });
    const twoOfThree = JSON.stringify(review(['vitest', 'vitest']));
    const allThree = JSON.stringify(review(['vitest', 'vitest', 'vitest']));

    it('reviews the root plan on tier 1, and a fault the host cannot state on tier 2, untold', async () => {
      await withPins(SONNET, HAIKU, async () => {
        const { tissue } = actors();
        const ctx = makeCtx();
        vi.spyOn(tissue, 'plan').mockResolvedValue(runnable());
        vi.spyOn(tissue, 'execute').mockResolvedValue(result);
        ctx.llm.enqueue(cut);
        ctx.llm.enqueueText(approval);
        await tissue.handle({ description: 'Implement signed addition' }, ctx);
        const reviews = ctx.llm.calls.filter(call => call.role === 'validate-plan');
        expect(reviews.map(call => [call.model, call.params])).toEqual([[SONNET, ROOT_DELEGATION_REVIEW_PARAMS], [HAIKU, VALIDATION_PARAMS]]);
        expect(reviews[1]!.userContent).not.toContain(FAULT_NOTE);
      });
      // The usual order is unchanged: tier 2 first, the validation model on a fault.
      await withPins(HAIKU, SONNET, async () => {
        const { tissue } = actors();
        const ctx = makeCtx();
        vi.spyOn(tissue, 'plan').mockResolvedValue(runnable());
        vi.spyOn(tissue, 'execute').mockResolvedValue(result);
        ctx.llm.enqueueText(approval);
        await tissue.handle({ description: 'Implement signed addition' }, ctx);
        expect(ctx.llm.calls.find(call => call.role === 'validate-plan')?.model).toBe(SONNET);
      });
    });

    // Run ff9c2845 (2026-11-27): the fifth root plan's review, on Sonnet, classified two of its three
    // subtasks; Haiku read it again untold, refused, and the run ended on that refusal.
    it.each([[SONNET, HAIKU], [HAIKU, SONNET]])('re-reads a root classification fault on the dearer review model, told the indices, once (tiers %s / %s)', async (l1, l2) => {
      for (const flag of ['1', undefined]) {
        await withPins(l1, l2, async () => {
          const saved = process.env['ATOMA_REVIEW_REPAIR'];
          if (flag) process.env['ATOMA_REVIEW_REPAIR'] = flag; else delete process.env['ATOMA_REVIEW_REPAIR'];
          try {
            const { tissue } = actors();
            const ctx = makeCtx();
            vi.spyOn(tissue, 'plan').mockResolvedValue(three());
            const execute = vi.spyOn(tissue, 'execute').mockResolvedValue(result);
            // The same slip twice, then the other reader's approval.
            ctx.llm.enqueueText(twoOfThree);
            ctx.llm.enqueueText(twoOfThree);
            ctx.llm.enqueueText(allThree);
            await tissue.handle({ description: 'Implement signed addition' }, ctx);
            const reviews = ctx.llm.calls.filter(call => call.role === 'validate-plan');
            expect(reviews.map(call => [call.model, call.params])).toEqual([
              [SONNET, ROOT_DELEGATION_REVIEW_PARAMS],
              [SONNET, ROOT_DELEGATION_REVIEW_PARAMS],
              [HAIKU, VALIDATION_PARAMS],
            ]);
            expect(reviews[0]!.userContent).not.toContain(FAULT_NOTE);
            for (const again of reviews.slice(1)) {
              expect(again.userContent).toContain(`${FAULT_NOTE}; the plan has not been judged. The host found: Delegation review must classify every subtask exactly once`);
              expect(again.userContent).toContain('The plan has 3 subtasks (indices 0 to 2); delegationReview.subtasks carried no entry for subtask 2.');
            }
            expect(execute).toHaveBeenCalledOnce();
          } finally {
            if (saved === undefined) delete process.env['ATOMA_REVIEW_REPAIR']; else process.env['ATOMA_REVIEW_REPAIR'] = saved;
          }
        });
      }
    });

    it('tells a new plan\'s first review nothing of the plan before it', async () => {
      await withPins(SONNET, HAIKU, async () => {
        const { tissue } = actors();
        const ctx = makeCtx();
        vi.spyOn(tissue, 'plan').mockResolvedValue(three());
        vi.spyOn(tissue, 'execute').mockResolvedValue(result);
        ctx.llm.enqueueText(twoOfThree);
        ctx.llm.enqueueText(JSON.stringify({ approved: false, reasoning: 'GAP: no negative case.', scope: 'ephemeral' }));
        ctx.llm.enqueueText(allThree);
        await tissue.handle({ description: 'Implement signed addition' }, ctx);
        const reviews = ctx.llm.calls.filter(call => call.role === 'validate-plan');
        expect(reviews).toHaveLength(3);
        expect(reviews[1]!.userContent).toContain(FAULT_NOTE);
        expect(reviews[2]!.userContent).not.toContain(FAULT_NOTE);
        expect(reviews[2]).toMatchObject({ model: SONNET, params: ROOT_DELEGATION_REVIEW_PARAMS });
      });
    });

    it('re-reviews a child plan on the other model after a fault the host cannot state, untold', async () => {
      await withPins(SONNET, HAIKU, async () => {
        const { tissue, cell } = actors();
        const ctx = makeCtx();
        ctx.llm.enqueue(cut);
        ctx.llm.enqueueText(approval);
        await tissue.validatePlan(cell, runnable(), { description: 'add', acceptanceTests: suite }, ctx);
        const reviews = ctx.llm.calls.filter(call => call.role === 'validate-plan');
        expect(reviews.map(call => [call.model, call.params])).toEqual([[SONNET, PLAN_VERDICT_PARAMS], [HAIKU, ROOT_DELEGATION_REVIEW_PARAMS]]);
        expect(reviews[1]!.userContent).not.toContain(FAULT_NOTE);
      });
    });

    // Runs 7ef6178d and 10efc325: Sonnet approved a cell plan, classifying every subtask but its last (the join).
    it('re-reads a child classification fault on the dearer model, told the indices', async () => {
      await withPins(SONNET, HAIKU, async () => {
        const { tissue, cell } = actors();
        const ctx = makeCtx();
        ctx.llm.enqueueText(twoOfThree);
        ctx.llm.enqueueText(allThree);
        const verdict = await tissue.validatePlan(cell, three(), { description: 'add', acceptanceTests: suite }, ctx);
        expect(verdict.approved).toBe(true);
        const reviews = ctx.llm.calls.filter(call => call.role === 'validate-plan');
        expect(reviews.map(call => [call.model, call.params])).toEqual([[SONNET, PLAN_VERDICT_PARAMS], [SONNET, ROOT_DELEGATION_REVIEW_PARAMS]]);
        expect(reviews[1]!.userContent).toContain('The plan has 3 subtasks (indices 0 to 2); delegationReview.subtasks carried no entry for subtask 2. ' +
          'Every subtask needs its own entry, the plan\'s last included: "integration" is its own field, not an entry of "subtasks", even when the last subtask\'s suite is the integration suite.');
      });
    });

    // Across vendors, unpriced, or one model on both tiers, the host ranks nothing: the other model reads again, as before, told the classification's indices.
    it.each([['api:anthropic:claude-haiku-4-5', 'api:openai:gpt-5.6-terra'], [SONNET, SONNET]])('keeps the usual second reader where it cannot rank the two (%s / %s)', async (l1, l2) => {
      await withPins(l1, l2, async () => {
        const { tissue, cell } = actors();
        const ctx = makeCtx();
        vi.spyOn(tissue, 'plan').mockResolvedValue(three());
        vi.spyOn(tissue, 'execute').mockResolvedValue(result);
        ctx.llm.enqueueText(twoOfThree);
        ctx.llm.enqueueText(allThree);
        await tissue.handle({ description: 'Implement signed addition' }, ctx);
        const root = ctx.llm.calls.filter(call => call.role === 'validate-plan');
        expect(root.map(call => [call.model, call.params])).toEqual([[l2, ROOT_DELEGATION_REVIEW_PARAMS], [l1, VALIDATION_PARAMS]]);
        expect(root[1]!.userContent).toContain(FAULT_NOTE);

        const before = ctx.llm.calls.length;
        ctx.llm.enqueueText(twoOfThree);
        ctx.llm.enqueueText(allThree);
        await tissue.validatePlan(cell, three(), { description: 'add', acceptanceTests: suite }, ctx);
        expect(ctx.llm.calls.slice(before).filter(call => call.role === 'validate-plan').map(call => [call.model, call.params])).toEqual([
          [l1, PLAN_VERDICT_PARAMS],
          [l2, ROOT_DELEGATION_REVIEW_PARAMS],
        ]);
      });
    });
  });

  it('constructs a tissue without a tier-2 pin', () => {
    const saved = process.env['ATOMA_MODEL_L2'];
    delete process.env['ATOMA_MODEL_L2'];
    try {
      expect(() => routedActors()).not.toThrow();
    } finally {
      process.env['ATOMA_MODEL_L2'] = saved;
    }
  });

  // A reply that did not parse first gets one reformat turn (2026-10-24); `repair`
  // is that turn's reply, failing too, so the fault path is what these exercise.
  const faults: [string, { text: string; stopReason?: string; repair?: string }][] = [
    ['an unfinished review', { text: '{"approved": true, "reasoning": "cut', stopReason: 'max_tokens' }],
    // Second review 2026-10-16: an allowlist on end_turn. The Claude CLI hands
    // back its error subtypes with salvaged text that jsonrepair would close
    // into a complete approval.
    ['a review the transport ended on an error subtype', { text: approval.slice(0, -12), stopReason: 'error_during_execution' }],
    ['a non-JSON review', { text: 'I approve this plan.', repair: 'I still approve this plan.' }],
    ['an approval without its classification', { text: JSON.stringify({ approved: true, reasoning: 'fine' }) }],
    // Run f41efe87 (2026-10-24): the reviewer asked the PLAN for the reviewer's
    // own object, five rounds in a row, each a top-tier replan, then a failed run.
    ['a refusal asking the plan for the reviewer\'s own delegationReview', {
      text: JSON.stringify({ approved: false, scope: 'ephemeral',
        reasoning: 'The mandatory delegationReview object is absent, so the required per-subtask and integration contract classification cannot be executed.',
        modifications: { additionalContext: 'Add complete delegationReview classifying both verification subtasks as other.' } }),
    }],
    ['duplicate indices', {
      text: JSON.stringify({
        ...review(['vitest']),
        delegationReview: {
          ...review(['vitest']).delegationReview,
          subtasks: [{ index: 0, kind: 'vitest', reason: 'a' }, { index: 0, kind: 'vitest', reason: 'b' }],
        },
      }),
    }],
  ];

  // The suite's pins are Haiku on tier 1 and Sonnet on tier 2 of one vendor. Only the classification
  // fault is stated to the re-read, which the dearer review model then serves itself.
  it.each(faults)('reviews the same plan again after %s', async (name, fault) => {
    const { tissue } = actors();
    const ctx = makeCtx();
    const plan = vi.spyOn(tissue, 'plan').mockResolvedValue(runnable());
    const execute = vi.spyOn(tissue, 'execute').mockResolvedValue(result);
    ctx.llm.enqueue({
      text: fault.text,
      stopReason: fault.stopReason ?? 'end_turn',
      usage: { inputTokens: 1, outputTokens: 1 },
    });
    if (fault.repair) ctx.llm.enqueueText(fault.repair);
    ctx.llm.enqueueText(approval);
    await tissue.handle({ description: 'Implement signed addition' }, ctx);
    expect(plan).toHaveBeenCalledOnce();
    const reviews = ctx.llm.calls.filter(call => call.role === 'validate-plan');
    expect(reviews).toHaveLength(2);
    const stated = name === 'duplicate indices';
    expect(reviews.map(call => [call.model, call.params])).toEqual([
      [modelForTier(2), ROOT_DELEGATION_REVIEW_PARAMS],
      stated ? [modelForTier(2), ROOT_DELEGATION_REVIEW_PARAMS] : [modelForTier(1), VALIDATION_PARAMS],
    ]);
    expect(reviews[0]?.userContent).not.toContain(FAULT_NOTE);
    expect(reviews[1]?.userContent.includes(FAULT_NOTE)).toBe(stated);
    expect(execute).toHaveBeenCalledOnce();
  });

  it('says which entries a classification repeats or invents', () => {
    const three = makePlan({ subtasks: [0, 1, 2].map(n => ({ description: `Phase ${n}`, outputs: [`add${n}.ts`], acceptanceTests: suite })) });
    const fault = (indices: number[]) => enforceParsedDelegationReview(three, {
      ...review(['vitest']).delegationReview, subtasks: indices.map(index => ({ index, kind: 'vitest' as const, reason: 'r' })) }, false);
    expect(fault([0, 1, 2])).toBeUndefined();
    expect(fault([0, 0, 1])).toMatchObject({ delegationRefusal: 'reviewer',
      reasoning: expect.stringContaining('carried no entry for subtask 2; more than one entry for subtask 0.') });
    expect(fault([0, 1, 2, 3])?.reasoning).toContain('carried an entry for subtask 3, which the plan does not have.');
    expect(isClassificationFault(fault([0, 1])!)).toBe(true);
    expect(isClassificationFault({ delegationRefusal: 'plan', reasoning: fault([0, 1])!.reasoning })).toBe(false);
    expect(enforceParsedDelegationReview(runnable(), { ...review(['vitest']).delegationReview, subtasks: [] }, false)?.reasoning)
      .toContain('The plan has 1 subtask (index 0); delegationReview.subtasks carried no entry for subtask 0.');
    expect(fault([])?.reasoning).toContain('carried no entry for subtask 0, 1, 2.');
    expect(reviewFaultNote(undefined)).toBe('');
    expect(reviewFaultNote('x'.repeat(1300))).toContain(`${'x'.repeat(1200)} [truncated]`);
  });

  it.each(faults)('reviews a child plan again on the root review model after %s, never handing the fault to its planner', async (_, fault) => {
    const { tissue, cell } = actors();
    const ctx = makeCtx();
    ctx.llm.enqueue({ text: fault.text, stopReason: fault.stopReason ?? 'end_turn', usage: { inputTokens: 1, outputTokens: 1 } });
    if (fault.repair) ctx.llm.enqueueText(fault.repair);
    ctx.llm.enqueueText(approval);
    const verdict = await tissue.validatePlan(cell, runnable(), { description: 'add', acceptanceTests: suite }, ctx);
    expect(verdict.approved).toBe(true);
    const reviews = ctx.llm.calls.filter(call => call.role === 'validate-plan');
    expect(reviews.map(call => [call.model, call.params])).toEqual([
      [modelForTier(1), PLAN_VERDICT_PARAMS],
      [modelForTier(2), ROOT_DELEGATION_REVIEW_PARAMS],
    ]);
    expect(reviews[0]?.userContent).not.toContain(FAULT_NOTE);
    expect(reviews[1]?.userContent.includes(FAULT_NOTE)).toBe(_ === 'duplicate indices');
  });

  it('returns a child plan review that faults twice as a reviewer refusal, never a thrown error', async () => {
    const { tissue, cell } = actors();
    const ctx = makeCtx();
    for (let i = 0; i < 2; i++) {
      ctx.llm.enqueue({ text: '{"approved": true, "reasoning": "cut', stopReason: 'max_tokens', usage: { inputTokens: 1, outputTokens: 1 } });
    }
    const verdict = await tissue.validatePlan(cell, runnable(), { description: 'add', acceptanceTests: suite }, ctx);
    expect(verdict.approved).toBe(false);
    expect(verdict).toMatchObject({ delegationRefusal: 'reviewer' });
    expect(ctx.llm.calls.filter(call => call.role === 'validate-plan')).toHaveLength(2);
  });

  it('ends the run after a reviewer fault on every attempt, without executing', async () => {
    const { tissue } = actors();
    const ctx = makeCtx();
    vi.spyOn(tissue, 'plan').mockResolvedValue(runnable());
    const execute = vi.spyOn(tissue, 'execute').mockResolvedValue(result);
    // Each attempt reads a reply and its failed reformat turn.
    for (let i = 0; i < 2 * ROOT_PLAN_ATTEMPTS; i++) ctx.llm.enqueueText('not a verdict');
    await expect(tissue.handle({ description: 'Implement signed addition' }, ctx)).rejects.toBeInstanceOf(ValidationError);
    expect(execute).not.toHaveBeenCalled();
  });

  it('asks the real root planner again after an invalid escape, with the parser message, and never reviews the bad reply', async () => {
    const { tissue, cellName } = routedActors();
    const good = planReply(cellName);
    const badEscape = good.replace('\\\\d', '\\d');
    expect(badEscape).not.toBe(good);
    const ctx = makeCtx({ llm: routedLlm(cellName, [{ text: badEscape }, { text: good }], [{ text: approval }]) });
    const execute = vi.spyOn(tissue, 'execute').mockResolvedValue(result);
    await tissue.handle({ description: 'Implement signed addition' }, ctx);
    expect(execute).toHaveBeenCalledOnce();
    expect(execute.mock.calls[0]?.[1].subtasks[0]?.acceptanceTests?.source).toBe(SOURCE);
    const plans = ctx.llm.calls.filter(call => call.role === 'plan');
    expect(plans).toHaveLength(2);
    expect(plans[1]?.userContent).toContain('plan reply unparseable');
    expect(plans[1]?.userContent).toContain('Bad escaped character');
    expect(plans[1]?.userContent).toContain('near');
    expect(ctx.llm.calls.filter(call => call.role === 'validate-plan')).toHaveLength(1);
  });

  it('ends the run after an unparseable root plan on every attempt, naming the parser', async () => {
    const { tissue, cellName } = routedActors();
    const bad = planReply(cellName).replace('\\\\d', '\\d');
    const ctx = makeCtx({ llm: routedLlm(cellName, Array.from({ length: ROOT_PLAN_ATTEMPTS }, () => ({ text: bad })), []) });
    const execute = vi.spyOn(tissue, 'execute').mockResolvedValue(result);
    await expect(tissue.handle({ description: 'Implement signed addition' }, ctx)).rejects.toThrow(/plan reply unparseable: .*Bad escaped character/);
    expect(execute).not.toHaveBeenCalled();
    expect(ctx.llm.calls.filter(call => call.role === 'validate-plan')).toHaveLength(0);
  });

  it('escapes raw newlines in a test source losslessly on the first reply', async () => {
    const { tissue, cellName } = routedActors();
    const rawNewlines = planReply(cellName).split('\\n').join('\n');
    const ctx = makeCtx({ llm: routedLlm(cellName, [{ text: rawNewlines }], [{ text: approval }]) });
    const execute = vi.spyOn(tissue, 'execute').mockResolvedValue(result);
    await tissue.handle({ description: 'Implement signed addition' }, ctx);
    expect(ctx.llm.calls.filter(call => call.role === 'plan')).toHaveLength(1);
    expect(execute.mock.calls[0]?.[1].subtasks[0]?.acceptanceTests?.source).toBe(SOURCE);
  });

  it('never reviews or executes a root plan cut at the output cap, and asks for a shorter one', async () => {
    const { tissue, cellName } = routedActors();
    const good = planReply(cellName);
    const cut = good.slice(0, good.indexOf('toMatch'));
    const ctx = makeCtx({ llm: routedLlm(cellName, [{ text: cut, stopReason: 'max_tokens' }, { text: good }], [{ text: approval }]) });
    const execute = vi.spyOn(tissue, 'execute').mockResolvedValue(result);
    await tissue.handle({ description: 'Implement signed addition' }, ctx);
    const plans = ctx.llm.calls.filter(call => call.role === 'plan');
    expect(plans[1]?.userContent).toContain('PREVIOUS PLAN ATTEMPT:');
    expect(plans[1]?.userContent).toContain('plan reply hit the plan output cap and was cut; return a shorter reply');
    expect(plans[1]?.userContent).toContain('each suite a self-contained file under 8,000 characters');
    // No token number the planner cannot act on, no advice the runner cannot honour.
    expect(plans[1]?.userContent).not.toMatch(/STRATEGY_MAX_TOKENS|16,?384/);
    expect(plans[1]?.userContent).not.toContain('integration suite, no duplicated setup');
    expect(plans[1]?.userContent).not.toContain('fewer or shorter suites');
    expect(plans[1]?.userContent).not.toContain('escape every backslash, double quote and newline, test sources included');
    expect(ctx.llm.calls.filter(call => call.role === 'validate-plan')).toHaveLength(1);
    expect(execute).toHaveBeenCalledOnce();
    expect(execute.mock.calls[0]?.[1].subtasks[0]?.acceptanceTests?.source).toBe(SOURCE);
  });

  // Group G4, 2026-10-16: a new suite over the authored bound is refused on
  // the real root path before review, and the planner is told where and why
  // on the planner-feedback channel, beside any earlier review refusal.
  describe('a suite over the authored bound', () => {
    const sized = (length: number) => `${SOURCE}\n// ${'x'.repeat(length - SOURCE.length - 4)}`;
    const sizeMessage = 'over the 12,000 characters the host accepts for a new suite';

    it('is never reviewed, and the planner is asked again with its location and length', async () => {
      const { tissue, cellName } = routedActors();
      const atBound = sized(12_000);
      const ctx = makeCtx({ llm: routedLlm(cellName, [{ text: planReply(cellName, sized(12_001)) }, { text: planReply(cellName, atBound) }], [{ text: approval }]) });
      const execute = vi.spyOn(tissue, 'execute').mockResolvedValue(result);
      await tissue.handle({ description: 'Implement signed addition' }, ctx);
      const roles = ctx.llm.calls.map(call => call.role).filter(role => role === 'plan' || role === 'validate-plan');
      expect(roles).toEqual(['plan', 'plan', 'validate-plan']);
      const plans = ctx.llm.calls.filter(call => call.role === 'plan');
      expect(plans[0]?.userContent).not.toContain('PREVIOUS PLAN ATTEMPT:');
      const retry = plans[1]?.userContent ?? '';
      expect(retry).toContain('PREVIOUS PLAN ATTEMPT:');
      expect(retry).toContain('plan reply refused: acceptanceTests.source ' + sizeMessage);
      expect(retry).toContain('subtask index 0 (zero-based) (12,001)');
      expect(retry).toContain('keep each suite under 8,000 characters');
      expect(retry).not.toContain('escape every backslash, double quote and newline');
      // The channel never reaches the prefilter or the task's constraints.
      const prefilters = ctx.llm.calls.filter(call => call.role === 'prefilter');
      expect(prefilters.length).toBeGreaterThan(0);
      expect(prefilters.every(call => !call.userContent.includes(sizeMessage))).toBe(true);
      expect(retry).not.toContain('Constraints:');
      expect(execute).toHaveBeenCalledOnce();
      expect(execute.mock.calls[0]?.[0].constraints).toBeUndefined();
      expect(execute.mock.calls[0]?.[1].subtasks[0]?.acceptanceTests?.source).toBe(atBound);
    });

    it('ends the run after every attempt is over the bound, naming the bound', async () => {
      const { tissue, cellName } = routedActors();
      const over = { text: planReply(cellName, sized(13_240)) };
      const ctx = makeCtx({ llm: routedLlm(cellName, Array.from({ length: ROOT_PLAN_ATTEMPTS }, () => ({ ...over })), []) });
      const execute = vi.spyOn(tissue, 'execute').mockResolvedValue(result);
      await expect(tissue.handle({ description: 'Implement signed addition' }, ctx)).rejects.toThrow(sizeMessage);
      expect(ctx.llm.calls.filter(call => call.role === 'validate-plan')).toHaveLength(0);
      expect(execute).not.toHaveBeenCalled();
    });

    it('keeps the review refusal beside the size message on the next attempt', async () => {
      const { tissue, cellName } = routedActors();
      const refusal = JSON.stringify({ approved: false, reasoning: 'the suite misses negative operands', scope: 'ephemeral', modifications: {} });
      const ctx = makeCtx({ llm: routedLlm(cellName,
        [{ text: planReply(cellName) }, { text: planReply(cellName, sized(12_001)) }, { text: planReply(cellName) }],
        [{ text: refusal }, { text: approval }]) });
      vi.spyOn(tissue, 'execute').mockResolvedValue(result);
      await tissue.handle({ description: 'Implement signed addition' }, ctx);
      const plans = ctx.llm.calls.filter(call => call.role === 'plan');
      expect(plans).toHaveLength(3);
      expect(plans[1]?.userContent).toContain('Delegation contract rejected before execution: the suite misses negative operands');
      expect(plans[1]?.userContent).not.toContain(sizeMessage);
      expect(plans[2]?.userContent).toContain('Delegation contract rejected before execution: the suite misses negative operands');
      expect(plans[2]?.userContent).toContain(sizeMessage);
    });
  });

  // Run b920faf6 (2026-10-22): the SieveElement cell replanned eight times,
  // each plan reviewed by the tissue with no memory of its earlier refusals,
  // and every refusal found one more gap. The cell review now reads its own
  // history like the root review does; a reviewer fault is never listed.
  it('carries a cell plan\'s earlier refusals with their requests into its next review', async () => {
    const { tissue, cell } = actors();
    const ctx = makeCtx();
    const task: Task = { description: 'Repair the CAPTCHA classifier', acceptanceTests: suite };
    ctx.llm.enqueueText(JSON.stringify({ approved: false, reasoning: 'FIRST: no unmarked envelope case.', scope: 'ephemeral',
      modifications: { additionalContext: 'ASK-1: assert the seven unmarked envelopes return 403.' } }));
    // Two failed reviews (validation model, then tier 2), each with its failed reformat turn.
    for (let i = 0; i < 4; i++) ctx.llm.enqueueText('not json at all');
    ctx.llm.enqueueText(JSON.stringify(review(['vitest'])));
    const first = await tissue.validatePlan(cell, runnable(), task, ctx);
    expect(first.approved).toBe(false);
    const fault = await tissue.validatePlan(cell, makePlan({ subtasks: [{ description: 'Implement signed addition, v2', outputs: ['add.ts'], acceptanceTests: suite }] }), task, ctx);
    expect(fault).toMatchObject({ approved: false, delegationRefusal: 'reviewer' });
    const third = await tissue.validatePlan(cell, makePlan({ subtasks: [{ description: 'Implement signed addition, v3', outputs: ['add.ts'], acceptanceTests: suite }] }), task, ctx);
    expect(third.approved).toBe(true);
    const reviews = ctx.llm.calls.filter(call => call.role === 'validate-plan').map(call => call.userContent);
    expect(reviews[0]).not.toContain('PREVIOUS REFUSALS OF THIS DELEGATION');
    expect(reviews.at(-1)).toContain('PREVIOUS REFUSALS OF THIS DELEGATION');
    expect(reviews.at(-1)).toContain('1. FIRST: no unmarked envelope case. Requested: ASK-1');
    expect(reviews.at(-1)).not.toContain('2. ');
    expect(reviews.at(-1)).not.toContain('Delegation review is incomplete');
    // A different task of the same cell type is another planner: no shared history.
    ctx.llm.enqueueText(JSON.stringify(review(['vitest'])));
    await tissue.validatePlan(cell, runnable(), { description: 'Another task', acceptanceTests: suite }, ctx);
    expect(ctx.llm.calls.filter(call => call.role === 'validate-plan').at(-1)!.userContent).not.toContain('PREVIOUS REFUSALS');
  });

  // Run 00fc7063 (2026-10-23): with the history read, the cell review still
  // refused three plans in a row, each for coverage no earlier refusal named.
  // The third plan that passes every mechanical check executes, bounded.
  it('executes a cell plan after MAX_CELL_PLAN_REFUSALS merits refusals, never a mechanical one', async () => {
    const { tissue, cell } = actors();
    const ctx = makeCtx();
    const task: Task = { description: 'Repair the CAPTCHA matrix', acceptanceTests: suite };
    const refuse = (n: number) => JSON.stringify({ approved: false, reasoning: `GAP-${n}: one more behaviour uncovered.`, scope: 'ephemeral', modifications: {} });
    const plan = (n: number) => makePlan({ subtasks: [{ description: `Implement signed addition, v${n}`, outputs: ['add.ts'], acceptanceTests: suite }] });
    ctx.llm.enqueueText(refuse(1));
    ctx.llm.enqueueText(refuse(2));
    ctx.llm.enqueueText(refuse(3));
    expect((await tissue.validatePlan(cell, plan(1), task, ctx)).approved).toBe(false);
    expect((await tissue.validatePlan(cell, plan(2), task, ctx)).approved).toBe(false);
    const third = await tissue.validatePlan(cell, plan(3), task, ctx);
    expect(third.approved).toBe(true);
    expect(third.reasoning).toContain('Delegation review bounded: 2 earlier plans');
    expect(third.reasoning).toContain('GAP-3');
    expect(ctx.llm.calls.filter(call => call.role === 'validate-plan')).toHaveLength(3);
    // A mechanical suite refusal still refuses after the bound, at zero tokens.
    const broken = makePlan({ subtasks: [{ description: 'v4', outputs: ['add.ts'],
      acceptanceTests: { ...suite, source: suite.source + "\nimport './tests/other.test.ts';" } }] });
    const fourth = await tissue.validatePlan(cell, broken, task, ctx);
    expect(fourth).toMatchObject({ approved: false, delegationRefusal: 'plan' });
    expect(ctx.llm.calls.filter(call => call.role === 'validate-plan')).toHaveLength(3);
  });

  // Run 40c20c5d (2026-10-25), cell SieveElement: the review refused three
  // plans naming ONE suite no correct implementation can pass (start answers
  // 202, then an immediate cancel must answer 400, while the task requires an
  // active collection to accept cancellation). The bound executed the third;
  // the suite failed and root acceptance refused a correct implementation.
  describe('a refusal naming an unsatisfiable suite (run 40c20c5d)', () => {
    const lifecycleSuite = {
      requirement: 'lift preserves retained durable data and idle cancel is refused',
      cwd: '.',
      source: "import { test, expect } from 'vitest'; import { createServer } from './src/server.ts';\n" +
        "test('start then cancel', async () => { const app = await createServer(); const start = await app.inject({ method: 'POST', url: '/api/start' });\n" +
        "expect(start.statusCode).toBe(202); const cancel = await app.inject({ method: 'POST', url: '/api/cancel' }); expect(cancel.statusCode).toBe(400); });",
    };
    const incidentPlan = (n: number) => makePlan({ subtasks: [{ description: `Implement collection lift and cancellation, v${n}`, outputs: ['src/server.ts'], acceptanceTests: lifecycleSuite }] });
    const cited = [{ suite: 0, reason: 'asserts POST /api/cancel answers 400 right after POST /api/start answered 202; an active collection must accept cancellation' }];
    const contradiction = (n: number, unsatisfiableSuites: unknown = cited) => JSON.stringify({
      approved: false,
      reasoning: `Round ${n}: subtask 0's suite contains the blocking contradiction: it asserts POST /api/start returns 202, then immediately expects POST /api/cancel to return 400.`,
      scope: 'ephemeral',
      modifications: { additionalContext: 'Expect 202 from a cancel of the active collection; assert 400 only for a cancel with no collection running.' },
      unsatisfiableSuites,
    });
    const coverage = (n: number) => JSON.stringify({ approved: false, reasoning: `GAP-${n}: one more behaviour uncovered.`, scope: 'ephemeral', modifications: {} });
    const task: Task = { description: 'Lift the collection lifecycle into durable storage; an active collection accepts cancellation', acceptanceTests: suite };
    const plainHooks = (onFailed?: SupervisionHooks<L2Atom>['onFailed']): SupervisionHooks<L2Atom> => ({
      applyByScope: child => Promise.resolve(child),
      branchOnEscalation: () => Promise.resolve(),
      ...(onFailed ? { onFailed } : {}),
    });

    it('is never bounded into an approval, still counts toward the bound, and counts each side in the run stats', async () => {
      const { tissue, cell } = actors();
      const stats: RunStatSignal[] = [];
      const ctx = { ...makeCtx(), recordRunStat: (signal: RunStatSignal) => { stats.push(signal); } };
      for (let n = 1; n <= 3; n++) ctx.llm.enqueueText(contradiction(n));
      expect((await tissue.validatePlan(cell, incidentPlan(1), task, ctx)).approved).toBe(false);
      expect((await tissue.validatePlan(cell, incidentPlan(2), task, ctx)).approved).toBe(false);
      expect(stats).toEqual([]);
      const third = await tissue.validatePlan(cell, incidentPlan(3), task, ctx);
      expect(third).toMatchObject({ approved: false, unsatisfiableSuites: [{ suite: 0 }] });
      expect(third.reasoning).toContain('Round 3');
      expect(stats).toEqual(['cell-bound-withheld']);
      // A later refusal that names no unsatisfiable suite is past the bound: that plan executes.
      ctx.llm.enqueueText(coverage(4));
      const fourth = await tissue.validatePlan(cell, incidentPlan(4), task, ctx);
      expect(fourth.approved).toBe(true);
      expect(fourth.reasoning).toContain('Delegation review bounded: 3 earlier plans');
      expect(stats).toEqual(['cell-bound-withheld', 'cell-bound-applied']);
    });

    it('keeps a citation whose reason is missing or blank: the index decides, never the prose', async () => {
      const { tissue, cell } = actors();
      const ctx = makeCtx();
      for (let n = 1; n <= 2; n++) ctx.llm.enqueueText(coverage(n));
      ctx.llm.enqueueText(contradiction(3, [{ suite: 0 }]));
      await tissue.validatePlan(cell, incidentPlan(1), task, ctx);
      await tissue.validatePlan(cell, incidentPlan(2), task, ctx);
      expect(await tissue.validatePlan(cell, incidentPlan(3), task, ctx))
        .toMatchObject({ approved: false, unsatisfiableSuites: [{ suite: 0, reason: 'unstated' }] });
    });

    it('drops a citation of a suite the plan does not carry, so a coverage request cannot hold the bound', async () => {
      const { tissue, cell } = actors();
      const ctx = makeCtx();
      const twoBranches = (n: number) => makePlan({ subtasks: [
        { description: `Implement the lift, v${n}`, outputs: ['src/server.ts'], acceptanceTests: suite },
        { description: `Document the lift, v${n}`, outputs: ['README.md'] },
      ] });
      // Subtask 1 carries no suite and the plan none: a missing suite is a request.
      const uncarried = [{ suite: 1, reason: 'no suite' }, { suite: 'plan', reason: 'no integration suite' }, { suite: 7, reason: 'out of range' }];
      for (let n = 1; n <= 3; n++) ctx.llm.enqueueText(contradiction(n, uncarried));
      await tissue.validatePlan(cell, twoBranches(1), task, ctx);
      const second = await tissue.validatePlan(cell, twoBranches(2), task, ctx);
      expect(second.approved).toBe(false);
      expect(second).not.toHaveProperty('unsatisfiableSuites');
      expect((await tissue.validatePlan(cell, twoBranches(3), task, ctx)).approved).toBe(true);
    });

    it('takes the plan budget\'s ladder through superviseLoop: the defective plan never executes', async () => {
      const { tissue, cell } = actors();
      const ctx = makeCtx();
      for (let n = 1; n <= 3; n++) ctx.llm.enqueueText(contradiction(n));
      let round = 0;
      vi.spyOn(cell, 'plan').mockImplementation(() => Promise.resolve(incidentPlan(++round)));
      const cellExecute = vi.spyOn(cell, 'execute').mockResolvedValue(result);
      vi.spyOn(tissue, 'plan').mockResolvedValue(makePlan({ subtasks: [{ description: 'self-execute' }] }));
      const tissueExecute = vi.spyOn(tissue, 'execute').mockResolvedValue({ ...result, summary: 'the tissue implemented the lift itself' });
      const failed = vi.fn((): Promise<void> => Promise.resolve());

      const delivered = await superviseLoop(tissue, cell, task, ctx, plainHooks(failed));

      expect(cellExecute).not.toHaveBeenCalled();
      expect(tissueExecute).toHaveBeenCalledOnce();
      expect(delivered.producedBy.viaFallback).toBe(true);
      expect(delivered.summary).toBe('the tissue implemented the lift itself');
      // A real defect of the child's plan: blamed, never blameless.
      expect(failed).toHaveBeenCalledWith(cell, 'escalation-plan', undefined);
      expect(ctx.llm.calls.filter(call => call.role === 'validate-plan')).toHaveLength(3);
    });

    // A branched replacement cell is another planner: its review history
    // starts empty, and the tissue reserves it exactly one substantive review.
    describe('when the escalation branches a replacement cell', () => {
      const replacementOf = (registry: AtomRegistry) => L2Atom.fromType(registry.create(2,
        { description: 'lifecycle author, branched', systemPrompt: 'delegate', tools: [], params: {}, createdBy: 'test' }), registry);
      const corrected = makePlan({ subtasks: [{ description: 'Implement collection lift and cancellation, corrected', outputs: ['src/server.ts'],
        acceptanceTests: { ...lifecycleSuite, source: lifecycleSuite.source.replace('toBe(400)', 'toBe(202)') } }] });

      it('falls back after one review of its plan when it repeats the unsatisfiable suite; no child executes', async () => {
        const { tissue, cell, registry } = actors();
        const replacement = replacementOf(registry);
        const stats: RunStatSignal[] = [];
        const ctx = { ...makeCtx(), recordRunStat: (signal: RunStatSignal) => { stats.push(signal); } };
        for (let n = 1; n <= 4; n++) ctx.llm.enqueueText(contradiction(n));
        let round = 0;
        vi.spyOn(cell, 'plan').mockImplementation(() => Promise.resolve(incidentPlan(++round)));
        vi.spyOn(replacement, 'plan').mockImplementation(() => Promise.resolve(incidentPlan(++round)));
        const cellExecute = vi.spyOn(cell, 'execute').mockResolvedValue(result);
        const replacementExecute = vi.spyOn(replacement, 'execute').mockResolvedValue(result);
        vi.spyOn(tissue, 'plan').mockResolvedValue(makePlan({ subtasks: [{ description: 'self-execute' }] }));
        const tissueExecute = vi.spyOn(tissue, 'execute').mockResolvedValue({ ...result, summary: 'the tissue implemented the lift itself' });
        const branch = vi.fn<SupervisionHooks<L2Atom>['branchOnEscalation']>(() => Promise.resolve(replacement));

        const delivered = await superviseLoop(tissue, cell, task, ctx, { ...plainHooks(), branchOnEscalation: branch });

        expect(cellExecute).not.toHaveBeenCalled();
        expect(replacementExecute).not.toHaveBeenCalled();
        expect(tissueExecute).toHaveBeenCalledOnce();
        expect(delivered.producedBy.viaFallback).toBe(true);
        expect(branch).toHaveBeenCalledTimes(2);
        expect(branch.mock.calls.map(call => call[0])).toEqual([cell, replacement]);
        const reviews = ctx.llm.calls.filter(call => call.role === 'validate-plan');
        expect(reviews).toHaveLength(4);
        // The replacement's review reads none of the first cell's refusals.
        expect(reviews[3]?.userContent).not.toContain('PREVIOUS REFUSALS OF THIS DELEGATION');
        expect(stats.filter(signal => signal.startsWith('cell-bound-'))).toEqual(['cell-bound-withheld']);
        expect(stats.filter(signal => signal === 'plan-refusal')).toHaveLength(4);
      });

      it('executes the replacement\'s corrected plan, never the refused one', async () => {
        const { tissue, cell, registry } = actors();
        const replacement = replacementOf(registry);
        const ctx = makeCtx();
        for (let n = 1; n <= 3; n++) ctx.llm.enqueueText(contradiction(n));
        ctx.llm.enqueueText(JSON.stringify(review(['vitest'])));
        ctx.llm.enqueueText(JSON.stringify({ approved: true, reasoning: 'the phase holds' }));
        let round = 0;
        vi.spyOn(cell, 'plan').mockImplementation(() => Promise.resolve(incidentPlan(++round)));
        vi.spyOn(replacement, 'plan').mockResolvedValue(corrected);
        const cellExecute = vi.spyOn(cell, 'execute').mockResolvedValue(result);
        const replacementExecute = vi.spyOn(replacement, 'execute').mockResolvedValue(result);
        const tissueExecute = vi.spyOn(tissue, 'execute');

        const delivered = await superviseLoop(tissue, cell, task, ctx, { ...plainHooks(), branchOnEscalation: () => Promise.resolve(replacement) });

        expect(cellExecute).not.toHaveBeenCalled();
        expect(tissueExecute).not.toHaveBeenCalled();
        expect(replacementExecute).toHaveBeenCalledOnce();
        expect(replacementExecute.mock.calls[0]?.[1]).toBe(corrected);
        expect(delivered.producedBy.viaFallback).toBe(false);
        expect(ctx.llm.calls.filter(call => call.role === 'validate-plan')).toHaveLength(4);
      });
    });

    it('still executes the 00fc7063 shape (coverage refusals) at the bound through superviseLoop', async () => {
      const { tissue, cell } = actors();
      const ctx = makeCtx();
      for (let n = 1; n <= 3; n++) ctx.llm.enqueueText(coverage(n));
      ctx.llm.enqueueText(JSON.stringify({ approved: true, reasoning: 'the phase holds' }));
      let round = 0;
      vi.spyOn(cell, 'plan').mockImplementation(() => Promise.resolve(incidentPlan(++round)));
      const cellExecute = vi.spyOn(cell, 'execute').mockResolvedValue(result);
      const tissueExecute = vi.spyOn(tissue, 'execute');

      const delivered = await superviseLoop(tissue, cell, task, ctx, plainHooks());

      expect(cellExecute).toHaveBeenCalledOnce();
      expect(cellExecute.mock.calls[0]?.[1].subtasks[0]?.description).toBe('Implement collection lift and cancellation, v3');
      expect(tissueExecute).not.toHaveBeenCalled();
      expect(delivered.producedBy.viaFallback).toBe(false);
    });

    it('is one definition: both reviews read it, the blocking defects name the contradiction, and the parse is tolerant', () => {
      expect(DELEGATION_REVIEW_REQUEST).toContain(PARENT_TEST_UNSATISFIABLE);
      expect(PARENT_TEST_BLOCKING_DEFECTS).toContain('an assertion no correct implementation can pass');
      const parsed = parseVerdict(JSON.stringify({ approved: false, reasoning: 'r',
        unsatisfiableSuites: [{ suite: '0', reason: 'contradiction' }, { suite: 'all', reason: 'x' }, { suite: 1 }, { suite: 'plan', reason: '  ' }, 'junk'] }));
      expect(!parsed.approved && parsed.unsatisfiableSuites).toEqual([
        { suite: 0, reason: 'contradiction' }, { suite: 1, reason: 'unstated' }, { suite: 'plan', reason: 'unstated' }]);
      expect(parseVerdict(JSON.stringify({ approved: false, reasoning: 'r', unsatisfiableSuites: 'none' }))).not.toHaveProperty('unsatisfiableSuites');
      // A lone citation object, "subtask 0" and " Plan " still cite: each dropped would restore the bound.
      const lone = parseVerdict(JSON.stringify({ approved: false, reasoning: 'r', unsatisfiableSuites: { suite: 'subtask 0', reason: 'c' } }));
      expect(!lone.approved && lone.unsatisfiableSuites).toEqual([{ suite: 0, reason: 'c' }]);
      const plan = parseVerdict(JSON.stringify({ approved: false, reasoning: 'r', unsatisfiableSuites: [{ suite: ' Plan ', reason: 'c' }] }));
      expect(!plan.approved && plan.unsatisfiableSuites).toEqual([{ suite: 'plan', reason: 'c' }]);
      expect(parseVerdict(JSON.stringify({ approved: true, reasoning: 'ok', unsatisfiableSuites: [{ suite: 0, reason: 'x' }] }))).not.toHaveProperty('unsatisfiableSuites');
    });

    it('carries both bound counts on the epilogue, and still reads an archived one without them', () => {
      const archived = { outcome: 'delivered', costUsd: 0, llmCalls: 0, opusCalls: 0, sonnetCalls: 0, haikuCalls: 0, otherCalls: 0,
        deterministicPhases: 0, escalations: 0, learnedSkills: 0, learnedEventSkills: 0, promotions: 0, refusals: 0,
        compileErrors: 0, demotions: 0, dispatchFallbacks: 0 };
      const old = parseRunStatsEpilogue(`${RUN_STATS_PREFIX}${JSON.stringify(archived)}`);
      expect(old).not.toBeNull();
      expect(old).not.toHaveProperty('cellBoundsWithheld');
      const counted = parseRunStatsEpilogue(`${RUN_STATS_PREFIX}${JSON.stringify({ ...archived, cellBoundsWithheld: 1, cellBoundsApplied: 2 })}`);
      expect(counted).toMatchObject({ cellBoundsWithheld: 1, cellBoundsApplied: 2 });
    });

    // Review 2026-10-25: the request's last word on a refusal was "no
    // classification is required", so a reviewer had no reason to emit the
    // field the bound now depends on.
    it('asks every refusal for the field, with one literal refusal that parses as a citation', () => {
      expect(DELEGATION_REVIEW_REQUEST).not.toContain('no classification is required');
      expect(DELEGATION_REVIEW_REQUEST).toContain('For rejection use the ordinary negative Verdict with actionable reasoning and "unsatisfiableSuites" as defined above ([] when none)');
      expect(VALIDATION_SYSTEM_PROMPT).toContain('YOUR refusal there must include unsatisfiableSuites');
      expect(VALIDATION_SYSTEM_PROMPT).toContain('"unsatisfiableSuites" (a list, [] when none) to a refusal');
      const example = /A refusal citing one: (\{.*\})\.$/.exec(PARENT_TEST_UNSATISFIABLE)?.[1];
      expect(example).toBeDefined();
      const read = parseVerdict(example!);
      expect(read.approved).toBe(false);
      expect(!read.approved && read.unsatisfiableSuites).toEqual([{ suite: 1, reason: 'expects 404 for a stored id the task requires to return 200' }]);
    });
  });

  it('tells root and cell planners how to write a test source inside JSON', async () => {
    const { tissue, cellName } = routedActors();
    const ctx = makeCtx({ llm: routedLlm(cellName, [{ text: planReply(cellName) }], [{ text: approval }]) });
    vi.spyOn(tissue, 'execute').mockResolvedValue(result);
    await tissue.handle({ description: 'Implement signed addition' }, ctx);
    const sentence = 'source is a JSON string: write every backslash as \\\\ (a regex \\d becomes \\\\d in JSON) and escape double quotes and newlines, once (a line break is \\n in JSON, never \\\\n); prefer single-quoted TypeScript strings in test code.';
    expect(ctx.llm.calls.find(call => call.role === 'plan')?.userContent).toContain(sentence);

    const { cell } = actors();
    const cellCtx = makeCtx();
    cellCtx.llm.enqueueText(planReply('Urea'));
    await cell.plan({ description: 'Implement signed addition', acceptanceTests: suite }, cellCtx);
    expect(cellCtx.llm.calls.find(call => call.role === 'plan')?.userContent).toContain(sentence);
  });

  // Group G4, 2026-10-16: suites are written alone into a disposable copy, so
  // the guidance says so and states the size target; reviewers ask within it.
  it('tells root and cell planners that each suite is self-contained and states the size target', async () => {
    const { tissue, cellName } = routedActors();
    const ctx = makeCtx({ llm: routedLlm(cellName, [{ text: planReply(cellName) }], [{ text: approval }]) });
    vi.spyOn(tissue, 'execute').mockResolvedValue(result);
    await tissue.handle({ description: 'Implement signed addition' }, ctx);
    const { cell } = actors();
    const cellCtx = makeCtx();
    cellCtx.llm.enqueueText(planReply('Urea'));
    await cell.plan({ description: 'Implement signed addition', acceptanceTests: suite }, cellCtx);
    const prompts = [
      ctx.llm.calls.find(call => call.role === 'plan')?.userContent ?? '',
      cellCtx.llm.calls.find(call => call.role === 'plan')?.userContent ?? '',
    ];
    for (const prompt of prompts) {
      expect(prompt).toContain('Each suite is a self-contained file: it cannot import or share setup with another suite');
      expect(prompt).toContain('under 8,000;');
      expect(prompt).not.toMatch(/shared fixtures|setup (?:once )?in the integration suite|fewer subtasks/i);
    }
    expect(VALIDATION_SYSTEM_PROMPT).toContain('Ask for the coverage a suite can carry within 8,000 characters');
    expect(VALIDATION_SYSTEM_PROMPT).toContain('ask for the branch to be split rather than for a longer suite');
  });

  describe('resuming a saved root plan', () => {
    const criteria = [{ id: 'c1', behaviour: 'Signed sums are correct', source: 'user' as const }];

    type Actor = { name: string; atomId?: string; version: number | null };
    function savedRoot(tissue: L3Atom, task: Task, plan: Plan, bound: {
      model?: string; actor?: (actor: Actor) => Actor; digest?: (args: Parameters<typeof approvalDigest>[0]) => string; review?: DelegationReview;
    } = {}) {
      const review = bound.review ?? {
        subtasks: [{ index: 0, kind: 'vitest' as const, reason: 'module' }],
        integration: { kind: 'other' as const, reason: 'one module' },
        independentWork: false,
        parallelReason: 'one module',
      };
      const current = { name: tissue.name, atomId: tissue.atomId, version: tissue.registryVersion() };
      const args = { plan, from: 0, task, actor: bound.actor?.(current) ?? current, model: bound.model ?? modelForTier(2) };
      const digest = (bound.digest ?? approvalDigest)(args);
      return {
        plan: JSON.parse(JSON.stringify(plan)),
        strategy: { strategy: 'reuse', target: 'cell', reasoning: 'r' },
        plannedPhases: 1,
        inputs: task.inputs,
        approval: { digest, from: 0, review },
      };
    }

    function resumingCtx(root: ReturnType<typeof savedRoot>, at: { completed?: Result[]; replanAfterAnswer?: boolean } = {}) {
      const planned = vi.fn<RootPhaseCheckpoint['planned']>();
      const ctx = {
        ...makeCtx(),
        rootCheckpoint: {
          restore: () => root,
          completed: at.completed ?? [],
          ...(at.replanAfterAnswer ? { replanAfterAnswer: true } : {}),
          planned,
          beforePhase: vi.fn(),
          afterPhase: vi.fn(async () => {}),
          finalizing: vi.fn(),
        },
      };
      return { ctx, planned };
    }

    const sequential = () => planSchema.parse({ ...runnable(), aggregation: { mode: 'sequential' } });

    it('runs a recorded approval without asking a model, and records it again', async () => {
      const { tissue } = actors();
      const task: Task = { description: 'Implement signed addition', inputs: { a: 1 }, criteria };
      const root = savedRoot(tissue, task, sequential());
      const { ctx, planned } = resumingCtx(root);
      const execute = vi.spyOn(tissue, 'execute').mockResolvedValue(result);
      await tissue.handle(task, ctx);
      expect(ctx.llm.calls).toHaveLength(0);
      expect(execute).toHaveBeenCalledOnce();
      expect(planned.mock.calls[0]?.[4]).toEqual(root.approval);
    });

    // Group G4, 2026-10-16: the authored bound is the parser's, never the
    // schema's, so a plan saved with a longer suite still restores.
    it('runs a recorded approval over a suite longer than the authored bound', async () => {
      const { tissue } = actors();
      const task: Task = { description: 'Implement signed addition', inputs: { a: 1 }, criteria };
      const long = { ...suite, source: `${suite.source}\n// ${'x'.repeat(20_000 - suite.source.length - 4)}` };
      expect(long.source).toHaveLength(20_000);
      const saved = planSchema.parse({ ...runnable(), subtasks: [{ ...runnable().subtasks[0]!, acceptanceTests: long }], aggregation: { mode: 'sequential' } });
      const root = savedRoot(tissue, task, saved);
      const { ctx, planned } = resumingCtx(root);
      const execute = vi.spyOn(tissue, 'execute').mockResolvedValue(result);
      await tissue.handle(task, ctx);
      expect(ctx.llm.calls).toHaveLength(0);
      expect(execute.mock.calls[0]?.[1].subtasks[0]?.acceptanceTests?.source).toBe(long.source);
      expect(planned.mock.calls[0]?.[4]).toEqual(root.approval);
    });

    it('reviews again when the criteria changed since the approval', async () => {
      const { tissue } = actors();
      const task: Task = { description: 'Implement signed addition', inputs: { a: 1 }, criteria };
      const root = savedRoot(tissue, task, sequential());
      const { ctx, planned } = resumingCtx(root);
      vi.spyOn(tissue, 'execute').mockResolvedValue(result);
      ctx.llm.enqueueText(approval);
      await tissue.handle({ ...task, criteria: [{ ...criteria[0]!, behaviour: 'Signed sums are correct and fast' }] }, ctx);
      expect(ctx.llm.calls.filter(call => call.role === 'validate-plan')).toHaveLength(1);
      expect(planned.mock.calls[0]?.[4]?.digest).not.toBe(root.approval.digest);
    });

    it.each([true, false])('reviews and executes with current connector access on resume (enabled=%s)', async enabled => {
      const { tissue } = actors();
      const servers = [{ server: 'public-data', name: 'Public data', available: true }];
      const task: Task = { description: 'Use official records', inputs: { availableMcpServers: enabled ? [] : servers }, criteria };
      const root = savedRoot(tissue, task, sequential());
      const { ctx, planned } = resumingCtx(root);
      const execute = vi.spyOn(tissue, 'execute').mockResolvedValue(result);
      ctx.llm.enqueueText(approval);
      const current = enabled ? servers : [];
      await tissue.handle({ ...task, inputs: { availableMcpServers: current } }, ctx);
      expect(ctx.llm.calls.filter(call => call.role === 'validate-plan')).toHaveLength(1);
      expect(execute.mock.calls[0]?.[0].inputs?.['availableMcpServers']).toEqual(current);
      expect(planned.mock.calls[0]?.[0].inputs?.['availableMcpServers']).toEqual(current);
      expect(planned.mock.calls[0]?.[4]?.digest).not.toBe(root.approval.digest);
    });

    // Second review 2026-10-16: the digest binds the contract, the system
    // prompt, the reviewing model and the root actor; each is changed alone.
    const sha = (text: string) => createHash('sha256').update(text).digest('hex');
    const digestOver = (contract: string, prompt: string) => (args: Parameters<typeof approvalDigest>[0]) => sha(JSON.stringify([
      contract, sha(prompt), args.model, args.from, planSchema.parse(JSON.parse(JSON.stringify(args.plan))),
      ...(JSON.parse(JSON.stringify(delegationReviewTaskKey(args.task))) as unknown[]),
      { name: args.actor.name, atomId: args.actor.atomId ?? null, version: args.actor.version },
    ]));

    it('binds the recorded approval exactly as this replica computes it', () => {
      // The contract as production reads it today: ATOMA_REVIEW_REPAIR off.
      vi.stubEnv('ATOMA_REVIEW_REPAIR', '0');
      onTestFinished(() => { vi.unstubAllEnvs(); });
      const { tissue } = actors();
      const task: Task = { description: 'Implement signed addition', inputs: { a: 1 } };
      const actor = { name: tissue.name, atomId: tissue.atomId, version: tissue.registryVersion() };
      const args = { plan: sequential(), from: 0, task, actor, model: modelForTier(2) };
      expect(digestOver(DELEGATION_REVIEW_REQUEST, VALIDATION_SYSTEM_PROMPT)(args)).toBe(approvalDigest(args));
    });

    it.each([
      ['another reviewing model', { model: 'api:anthropic:claude-other-model' }],
      ['another version of the root actor', { actor: (actor: Actor) => ({ ...actor, version: (actor.version ?? 0) + 1 }) }],
      ['another root actor id', { actor: (actor: Actor) => ({ ...actor, atomId: 'another-atom' }) }],
      ['another review contract', { digest: digestOver(`${DELEGATION_REVIEW_REQUEST}\nOne more rule.`, VALIDATION_SYSTEM_PROMPT) }],
      ['another validation system prompt', { digest: digestOver(DELEGATION_REVIEW_REQUEST, `${VALIDATION_SYSTEM_PROMPT} `) }],
    ])('reviews again when the approval was recorded under %s', async (_, bound) => {
      const { tissue } = actors();
      const task: Task = { description: 'Implement signed addition', inputs: { a: 1 } };
      const root = savedRoot(tissue, task, sequential(), bound);
      const { ctx, planned } = resumingCtx(root);
      vi.spyOn(tissue, 'execute').mockResolvedValue(result);
      ctx.llm.enqueueText(approval);
      await tissue.handle(task, ctx);
      expect(ctx.llm.calls.filter(call => call.role === 'validate-plan')).toHaveLength(1);
      expect(planned.mock.calls[0]?.[4]?.digest).not.toBe(root.approval.digest);
    });

    // Second review 2026-10-16: a resumed non-sequential remaining plan spends
    // an attempt before any review; dispatched, it would run the completed
    // prefix again in parallel.
    describe('a remaining plan that is not sequential', () => {
      const prefixPhase = { description: 'Write the shared types', outputs: ['types.ts'] };
      const twoPhases = () => planSchema.parse({ ...makePlan({ subtasks: [prefixPhase, runnable().subtasks[0]!] }), aggregation: { mode: 'sequential' } });
      const concat = () => planSchema.parse({ ...runnable(), aggregation: { mode: 'concat' } });
      const done: Result = { ...result, summary: 'types written' };

      it('is asked for again with the reason, never reviewed, and the prefix is kept in a sequential plan', async () => {
        const { tissue } = actors();
        const task: Task = { description: 'Implement signed addition', inputs: { a: 1 } };
        const { ctx } = resumingCtx(savedRoot(tissue, task, twoPhases()), { completed: [done], replanAfterAnswer: true });
        const plan = vi.spyOn(tissue, 'plan')
          .mockResolvedValueOnce(concat())
          .mockResolvedValueOnce(planSchema.parse({ ...runnable(), aggregation: { mode: 'sequential' } }));
        const execute = vi.spyOn(tissue, 'execute').mockResolvedValue(result);
        ctx.llm.enqueueText(approval);
        await tissue.handle(task, ctx);
        expect(plan).toHaveBeenCalledTimes(2);
        expect(plan.mock.calls[0]?.[0].constraints ?? []).toEqual([]);
        expect(plan.mock.calls[0]?.[2]).toEqual([]);
        // The reason travels on the planner channel, never in the task's constraints.
        expect(plan.mock.calls[1]?.[0].constraints ?? []).toEqual([]);
        expect(plan.mock.calls[1]?.[2]?.at(-1)).toContain('a resumed run executes sequentially');
        expect(ctx.llm.calls.filter(call => call.role === 'validate-plan')).toHaveLength(1);
        const executed = execute.mock.calls[0]?.[1];
        expect(executed?.aggregation.mode).toBe('sequential');
        expect(executed?.subtasks.map(subtask => subtask.description)).toEqual([prefixPhase.description, 'Implement signed addition']);
      });

      it('ends the run after three, without a review or an execution', async () => {
        const { tissue } = actors();
        const task: Task = { description: 'Implement signed addition', inputs: { a: 1 } };
        const { ctx } = resumingCtx(savedRoot(tissue, task, twoPhases()), { completed: [done], replanAfterAnswer: true });
        vi.spyOn(tissue, 'plan').mockResolvedValue(concat());
        const execute = vi.spyOn(tissue, 'execute').mockResolvedValue(result);
        await expect(tissue.handle(task, ctx)).rejects.toThrow(/^Saved delegation plan requires a new run: Remaining plan rejected before review/);
        expect(ctx.llm.calls.filter(call => call.role === 'validate-plan')).toHaveLength(0);
        expect(execute).not.toHaveBeenCalled();
      });
    });

    // Run 40c20c5d (2026-10-25): the resumed side re-enforces the same rule,
    // reading a sequential plan's join by order.
    it('resumes a recorded approval whose integration suite sits on the join phase, and reviews again when the join cannot repair', async () => {
      const { tissue } = actors();
      const task: Task = { description: 'Implement signed addition and its rendering', inputs: { a: 1 } };
      const joined = (join: Record<string, unknown>) => planSchema.parse({ ...makePlan({ subtasks: [
        { description: 'Implement add', outputs: ['add.ts'], acceptanceTests: suite },
        { description: 'Implement render', outputs: ['render.ts'], acceptanceTests: suite },
        { description: 'Integrate add and render', ...join, acceptanceTests: { ...suite, requirement: 'rendered sums' } },
      ] }), aggregation: { mode: 'sequential' } });
      const classified: DelegationReview = {
        subtasks: [{ index: 0, kind: 'vitest', reason: 'module' }, { index: 1, kind: 'vitest', reason: 'module' }, { index: 2, kind: 'other', reason: 'join' }],
        integration: { kind: 'vitest', reason: 'the join phase suite imports both modules' },
        independentWork: false,
        parallelReason: 'render consumes add',
      };
      const accepted = resumingCtx(savedRoot(tissue, task, joined({ outputs: ['app.ts'] }), { review: classified }));
      const execute = vi.spyOn(tissue, 'execute').mockResolvedValue(result);
      await tissue.handle(task, accepted.ctx);
      expect(accepted.ctx.llm.calls).toHaveLength(0);
      expect(execute).toHaveBeenCalledOnce();

      // The same approval over a join without outputs no longer holds: the
      // saved plan is reviewed again, refused by the host, and only the
      // replanned join that declares its outputs executes.
      const readOnlyJoin = resumingCtx(savedRoot(tissue, task, joined({}), { review: classified }));
      const approved = JSON.stringify({ approved: true, reasoning: 'r', delegationReview: classified });
      readOnlyJoin.ctx.llm.enqueueText(approved);
      readOnlyJoin.ctx.llm.enqueueText(approved);
      const replan = vi.spyOn(tissue, 'plan').mockResolvedValue(joined({ outputs: ['app.ts'] }));
      await tissue.handle(task, readOnlyJoin.ctx);
      expect(readOnlyJoin.ctx.llm.calls.filter(call => call.role === 'validate-plan')).toHaveLength(2);
      expect(replan).toHaveBeenCalledOnce();
      expect(replan.mock.calls[0]?.[2]?.at(-1)).toContain('plan integration (the plan\'s own top-level "acceptanceTests" field, beside "subtasks", or that of a join subtask');
      expect(execute).toHaveBeenCalledTimes(2);
      expect(execute.mock.calls[1]?.[1].subtasks[2]?.outputs).toEqual(['app.ts']);
    });

    it('reviews again when the recorded classification no longer holds mechanically', async () => {
      const { tissue } = actors();
      const task: Task = { description: 'Implement signed addition', inputs: { a: 1 } };
      const root = savedRoot(tissue, task, sequential());
      const { ctx } = resumingCtx({
        ...root,
        approval: { ...root.approval, review: { ...root.approval.review, subtasks: [] } },
      });
      vi.spyOn(tissue, 'execute').mockResolvedValue(result);
      ctx.llm.enqueueText(approval);
      await tissue.handle(task, ctx);
      expect(ctx.llm.calls.filter(call => call.role === 'validate-plan')).toHaveLength(1);
    });
  });
});

// Review 2026-10-16, point 7: capability routing runs inside `L3Atom.plan`,
// before the mandatory review, so the reviewer classifies exactly the plan
// that is dispatched. These tests go through the real `handle`, `plan`,
// review, dispatch and cells; only the model is mocked.
describe('capability routing under the root review', () => {
  const MODULE_SUITE: ParentTestSuite = {
    requirement: 'module A renders the page',
    cwd: '.',
    source: "import { test, expect } from 'vitest';\nimport { render } from './a.ts';\ntest('renders', () => {\n  expect(render()).toContain('<main');\n});",
  };
  const CHECKPOINT = 'Confirm the page in a real browser with selector-based interactions. Run node test-api.js and require it to pass.';
  const tool = (name: string): Tool => ({ name, description: name, inputSchema: { type: 'object' } });

  function routingRegistry(options: { fullStack?: boolean; shellExtra?: string[] } = {}) {
    const db = openDb(':memory:');
    databases.push(db);
    const registry = new AtomRegistry(db);
    const seed = {
      description: 'orchestrator',
      systemPrompt: 'You orchestrate.',
      tools: [] as Tool[],
      params: {},
      createdBy: 'test',
    };
    const tissue = registry.create(3, seed);
    const shellTools = ['run_shell', 'start_node_server', ...(options.shellExtra ?? [])];
    const shell = registry.create(2, { ...seed, tools: shellTools.map(tool) });
    const web = registry.create(2, { ...seed, tools: [tool('validate_html'), tool('start_static_server')] });
    const fullStack = options.fullStack
      ? registry.create(2, { ...seed, tools: [tool('validate_html'), tool('run_shell'), tool('start_node_server')] })
      : undefined;
    const molecule = registry.create(1, { ...seed, tools: [tool('write_file')] });
    return { registry, tissue, shell: shell.name, web: web.name, fullStack: fullStack?.name, molecule: molecule.name };
  }

  function dagPlan(names: { shell: string; web: string }, checkpointCell = names.web) {
    return {
      reasoning: 'Two modules, one checkpoint, then the README',
      delivery: 'files',
      subtasks: [
        { description: 'Scaffold the project.', preferredChild: names.shell, outputs: ['package.json'] },
        {
          description: 'Implement a.ts. Confirm the page in a real browser with selector-based interactions.',
          preferredChild: names.shell,
          outputs: ['a.ts'],
          acceptanceTests: MODULE_SUITE,
        },
        { description: 'Implement b.ts.', preferredChild: names.shell, outputs: ['b.ts'], dependsOn: [0] },
        { description: CHECKPOINT, preferredChild: checkpointCell, dependsOn: [1, 2] },
        { description: 'Write the README.', preferredChild: names.shell, outputs: ['README.md'], dependsOn: [3] },
      ],
      aggregation: { mode: 'concat' },
      expectedOutput: 'the application',
    };
  }

  const ok = (value: unknown): LlmCompletionResponse => ({
    text: typeof value === 'string' ? value : JSON.stringify(value),
    stopReason: 'end_turn',
    usage: { inputTokens: 1, outputTokens: 1 },
  });

  /** Classifies a suite-bearing subtask as vitest and everything else as other. */
  function classify(plan: Plan) {
    return {
      approved: true,
      reasoning: 'scope reviewed',
      delegationReview: {
        subtasks: plan.subtasks.map((subtask, index) => ({
          index,
          kind: subtask.acceptanceTests ? 'vitest' : 'other',
          reason: 'actual assigned scope',
        })),
        integration: { kind: 'other', reason: 'the checkpoint proves integration' },
        independentWork: false,
        parallelReason: 'actual dependencies',
      },
    };
  }

  /**
   * One model for every tier: the root plans are the test's, every cell reuses
   * the molecule, every molecule reports without writing, and every child
   * review approves. The ROOT review (a tissue judging its own plan) is the
   * test's `review`, handed the plan it was shown.
   */
  function routingModel(args: { cell: string; molecule: string; rootPlans: unknown[]; review: (plan: Plan) => unknown }) {
    const requests: LlmCompletionRequest[] = [];
    const reviewedPlans: Plan[] = [];
    const llm = {
      complete: async (req: LlmCompletionRequest): Promise<LlmCompletionResponse> => {
        requests.push(req);
        const tier = req.actor?.tier;
        if (req.role === 'prefilter') {
          const target = tier === 3 ? args.cell : args.molecule;
          return ok({ kind: 'reuse', target, confidence: 'high', reasoning: 'fits' });
        }
        if (req.role === 'plan' && tier === 3) {
          const plan = args.rootPlans.length > 1 ? args.rootPlans.shift() : args.rootPlans[0];
          return ok([{ strategy: 'reuse', target: args.cell, reasoning: 'fits' }, plan]);
        }
        if (req.role === 'plan' && tier === 2) {
          const plan = {
            reasoning: 'one molecule',
            subtasks: [{ description: 'do it', preferredChild: args.molecule }],
            aggregation: { mode: 'concat' },
            expectedOutput: 'done',
          };
          return ok([{ strategy: 'reuse', target: args.molecule, reasoning: 'fits' }, plan]);
        }
        if (req.role === 'plan' || req.role === 'fallback-plan') {
          return ok({ reasoning: 'r', proposedAction: 'act', expectedOutput: 'e' });
        }
        if (req.role === 'execute' || req.role === 'fallback-execute') {
          return ok({ output: { done: true }, summary: 'reported' });
        }
        if (req.role === 'validate-plan' && req.child?.tier === 3) {
          const encoded = /^PLAN: (.*)$/m.exec(req.userContent)?.[1];
          if (!encoded) throw new Error('the root review was not shown its plan');
          const plan = JSON.parse(encoded) as Plan;
          reviewedPlans.push(plan);
          return ok(args.review(plan));
        }
        return ok({ approved: true, reasoning: 'fine', ...mockOtherProofReview(req) });
      },
    };
    return { llm: llm as unknown as RunContext['llm'], requests, reviewedPlans };
  }

  /** The fixed runner's shell: every suite it is handed passes. */
  function passingSuites(): ToolExecutor & { readonly suites: string[] } {
    const suites: string[] = [];
    return {
      suites,
      has: (name) => name === 'run_shell',
      execute: async (name, args) => {
        if (name !== 'run_shell' || args['command'] !== 'atoma-verify') return {};
        const suite = JSON.parse((args['args'] as string[])[0]!) as ParentTestSuite;
        suites.push(suite.requirement);
        return {
          suiteDigest: parentTestSuiteDigest(suite),
          workspaceDigest: 'w'.repeat(64),
          status: 'passed',
          cause: 'ran',
          passed: 1,
          failed: 0,
          skipped: 0,
          details: JSON.stringify(['', { name: 'renders', status: 'passed', failures: [] }]),
        };
      },
    };
  }

  it('reviews exactly the routed plan it dispatches, and orders the split checkpoint', async () => {
    const actors = routingRegistry();
    const model = routingModel({
      cell: actors.shell,
      molecule: actors.molecule,
      rootPlans: [dagPlan(actors)],
      review: classify,
    });
    const tools = passingSuites();
    const branches: BranchEventInfo[] = [];
    const recorded: Plan[] = [];
    const ctx: RunContext = {
      ...makeCtx(),
      llm: model.llm,
      tools,
      recordBranch: (info) => branches.push(info),
      recordRootPlan: (plan) => recorded.push(plan),
    };

    await L3Atom.buildWithModel(actors.tissue, actors.registry, 'mock').handle({ description: 'Build the application' }, ctx);

    expect(model.reviewedPlans).toHaveLength(1);
    expect(recorded).toHaveLength(1);
    expect(model.reviewedPlans[0]).toEqual(JSON.parse(JSON.stringify(recorded[0])));
    expect(recorded[0]!.subtasks.map((subtask) => subtask.dependsOn)).toEqual([undefined, undefined, [0], [1, 2], [1, 2, 3], [3, 4]]);
    const rootReview = model.requests.find((req) => req.role === 'validate-plan' && req.child?.tier === 3)!;
    expect(rootReview.userContent).toContain(routingIndexNote(recorded[0]!));
    expect(rootReview.userContent).toContain("subtasks 3 and 4 are the host's browser then exact-shell verification of planner subtask 3");

    const root = branches.filter((info) => info.actorTier === 3);
    const starts = root.filter((info) => info.op === 'start');
    expect(starts).toHaveLength(6);
    expect(starts.every((info) => info.total === 6)).toBe(true);
    const at = (op: 'start' | 'end', index: number) => root.findIndex((info) => info.op === op && info.index === index);
    expect(at('start', 4)).toBeGreaterThan(at('end', 3));
    expect(at('start', 5)).toBeGreaterThan(at('end', 3));
    expect(at('start', 5)).toBeGreaterThan(at('end', 4));
    expect(tools.suites).toEqual([MODULE_SUITE.requirement]);
  });

  it('refuses a review that classifies the planner indices instead of the routed ones', async () => {
    const actors = routingRegistry();
    const plannerCount = (plan: Plan) => {
      const verdict = classify(plan);
      return {
        ...verdict,
        delegationReview: { ...verdict.delegationReview, subtasks: verdict.delegationReview.subtasks.slice(0, 5) },
      };
    };
    const model = routingModel({
      cell: actors.shell,
      molecule: actors.molecule,
      rootPlans: [dagPlan(actors)],
      review: plannerCount,
    });
    const ctx: RunContext = { ...makeCtx(), llm: model.llm, tools: passingSuites() };
    const tissue = L3Atom.buildWithModel(actors.tissue, actors.registry, 'mock');
    const execute = vi.spyOn(tissue, 'execute');

    await expect(tissue.handle({ description: 'Build the application' }, ctx)).rejects.toThrow(/classify every subtask exactly once/);

    expect(model.reviewedPlans.every((plan) => plan.subtasks.length === 6)).toBe(true);
    expect(execute).not.toHaveBeenCalled();
  });

  it('maps a rejection citing a routed index back to the planner, who keeps the checkpoint whole', async () => {
    const actors = routingRegistry({ fullStack: true });
    const rejection = {
      approved: false,
      reasoning: 'subtask 4 cannot start the server it must probe.',
      scope: 'ephemeral',
      modifications: {},
    };
    let reviews = 0;
    const model = routingModel({
      cell: actors.shell,
      molecule: actors.molecule,
      rootPlans: [dagPlan(actors), dagPlan(actors, actors.fullStack)],
      review: (plan) => ++reviews === 1 ? rejection : classify(plan),
    });
    const ctx: RunContext = { ...makeCtx(), llm: model.llm, tools: passingSuites() };
    const tissue = L3Atom.buildWithModel(actors.tissue, actors.registry, 'mock');
    const execute = vi.spyOn(tissue, 'execute').mockResolvedValue(result);

    await tissue.handle({ description: 'Build the application' }, ctx);

    const rootPlans = model.requests.filter((req) => req.role === 'plan' && req.actor?.tier === 3);
    expect(rootPlans).toHaveLength(2);
    expect(rootPlans[1]!.userContent).toContain('Delegation contract rejected before execution: subtask 4 cannot start the server');
    expect(rootPlans[1]!.userContent).toContain("subtasks 3 and 4 are the host's browser then exact-shell verification of planner subtask 3");
    expect(execute).toHaveBeenCalledOnce();
    const dispatched = execute.mock.calls[0]![1];
    expect(dispatched.subtasks).toHaveLength(5);
    expect(dispatched.subtasks[3]!.preferredChild).toBe(actors.fullStack);
    expect(dispatched.subtasks[3]!.description).toBe(CHECKPOINT);
    expect(dispatched.subtasks.some((subtask) => subtask.routedFrom)).toBe(false);
  });

  it('fails closed when every review rejects a host split', async () => {
    const actors = routingRegistry();
    const rejection = {
      approved: false,
      reasoning: 'subtask 3 cannot start the server it must probe.',
      scope: 'ephemeral',
      modifications: {},
    };
    const model = routingModel({
      cell: actors.shell,
      molecule: actors.molecule,
      rootPlans: [dagPlan(actors)],
      review: () => rejection,
    });
    const ctx: RunContext = { ...makeCtx(), llm: model.llm, tools: passingSuites() };
    const tissue = L3Atom.buildWithModel(actors.tissue, actors.registry, 'mock');
    const execute = vi.spyOn(tissue, 'execute');

    await expect(tissue.handle({ description: 'Build the application' }, ctx)).rejects.toBeInstanceOf(ValidationError);

    expect(model.reviewedPlans).toHaveLength(ROOT_PLAN_ATTEMPTS);
    expect(execute).not.toHaveBeenCalled();
  });

  it('counts planner phases for read-only marking before a sequential checkpoint is split', async () => {
    const actors = routingRegistry();
    const twoPhases = {
      reasoning: 'build, then verify',
      delivery: 'files',
      subtasks: [
        { description: 'Build the notes page in index.html.', preferredChild: actors.shell, outputs: ['index.html'] },
        { description: 'Confirm the notes page in a real browser. Then make node test.js exit 0.', preferredChild: actors.web },
      ],
      aggregation: { mode: 'sequential' },
      expectedOutput: 'a verified notes page',
    };
    const model = routingModel({
      cell: actors.shell,
      molecule: actors.molecule,
      rootPlans: [twoPhases],
      review: classify,
    });
    const planned = vi.fn<RootPhaseCheckpoint['planned']>();
    const checkpoint: RootPhaseCheckpoint = {
      restore: () => null,
      completed: [],
      planned,
      beforePhase: vi.fn(),
      afterPhase: vi.fn(async () => {}),
      finalizing: vi.fn(),
    };
    const ctx: RunContext = { ...makeCtx(), llm: model.llm, tools: passingSuites(), rootCheckpoint: checkpoint };

    await L3Atom.buildWithModel(actors.tissue, actors.registry, 'mock').handle({ description: 'Build the notes page' }, ctx);

    expect(planned).toHaveBeenCalledOnce();
    expect(planned.mock.calls[0]![1].subtasks).toHaveLength(3);
    expect(planned.mock.calls[0]![3]).toBe(2);
    const phaseReviews = model.requests.filter((req) => req.actor?.tier === 3 && req.child?.tier === 2);
    const reviewsOf = (prefix: string) => phaseReviews.filter((req) => req.userContent.includes(`Task: ${prefix}`));
    expect(reviewsOf('Build the notes page').length).toBeGreaterThan(0);
    expect(reviewsOf('Build the notes page').every((req) => !req.userContent.includes(READ_ONLY_TASK_LINE))).toBe(true);
    expect(reviewsOf('BROWSER VERIFICATION ONLY').length).toBeGreaterThan(0);
    expect(reviewsOf('BROWSER VERIFICATION ONLY').every((req) => req.userContent.includes(READ_ONLY_TASK_LINE))).toBe(true);
    expect(reviewsOf('FINAL SHELL/HARNESS VERIFICATION ONLY').length).toBeGreaterThan(0);
    expect(reviewsOf('FINAL SHELL/HARNESS VERIFICATION ONLY').every((req) => req.userContent.includes(READ_ONLY_TASK_LINE))).toBe(true);
  });
  /**
   * GROUP G5 (2026-10-16): the parts of a host-split checkpoint hear its
   * criteria as context unless their cell can prove both browser and command
   * evidence; the mark survives a durable checkpoint and a resume.
   */
  describe('criteria of a split checkpoint', () => {
    const userCriteria = [
      { id: 'c1', behaviour: 'A note is added with the keyboard only, no mouse', source: 'user' as const },
      { id: 'c2', behaviour: 'node test-api.js exits 0', source: 'user' as const },
      { id: 'c3', behaviour: 'module A renders the page', source: 'user' as const },
    ];

    /** The criteria ids a phase review lists under each header. */
    function criteriaSections(content: string) {
      const listed = (header: string): string[] => {
        const lines = content.split('\n');
        const start = lines.findIndex((line) => line.startsWith(header));
        if (start < 0) return [];
        const items: string[] = [];
        for (const line of lines.slice(start + 1)) {
          const item = /^- (c\d+): /.exec(line);
          if (!item) break;
          items.push(item[1]!);
        }
        return items;
      };
      return {
        binding: listed('Acceptance criteria this phase must prove'),
        context: listed('Acceptance criteria the root acceptor will also judge'),
      };
    }

    /** Every request that hands a phase's task to a model: its plans, executions and reviews, below the prefilter. */
    function phaseRequests(requests: readonly LlmCompletionRequest[], prefix: string) {
      return requests.filter((req) => req.role !== 'prefilter' && req.userContent.includes(`Task: ${prefix}`));
    }

    function withCriteria(plan: ReturnType<typeof dagPlan>) {
      return {
        ...plan,
        subtasks: plan.subtasks.map((subtask, index) =>
          index === 1 ? { ...subtask, criteria: ['c3'] } : index === 3 ? { ...subtask, criteria: ['c1', 'c2'] } : subtask
        ),
      };
    }

    async function run(actors: ReturnType<typeof routingRegistry>, checkpointCell = actors.web) {
      const model = routingModel({
        cell: actors.shell,
        molecule: actors.molecule,
        rootPlans: [withCriteria(dagPlan(actors, checkpointCell))],
        review: classify,
      });
      const ctx: RunContext = { ...makeCtx(), llm: model.llm, tools: passingSuites() };
      await L3Atom.buildWithModel(actors.tissue, actors.registry, 'mock').handle({ description: 'Build the application', criteria: userCriteria }, ctx);
      return model.requests;
    }

    it('gives both parts the checkpoint\'s criteria as context when neither cell can prove both', async () => {
      const requests = await run(routingRegistry());

      const browserRequests = phaseRequests(requests, 'BROWSER VERIFICATION ONLY');
      const shellRequests = phaseRequests(requests, 'FINAL SHELL/HARNESS VERIFICATION ONLY');
      const moduleRequests = phaseRequests(requests, 'Implement a.ts');
      expect(browserRequests.length).toBeGreaterThan(0);
      expect(shellRequests.length).toBeGreaterThan(0);
      expect(moduleRequests.length).toBeGreaterThan(0);
      for (const req of [...browserRequests, ...shellRequests]) {
        expect(criteriaSections(req.userContent)).toEqual({ binding: [], context: ['c1', 'c2'] });
      }
      for (const req of moduleRequests) {
        expect(criteriaSections(req.userContent)).toEqual({ binding: ['c3'], context: [] });
      }
    });

    it('binds the criteria to the browser part when it is routed to a cell holding both capabilities', async () => {
      // The checkpoint is planned on the shell cell, which holds a tool the
      // full-stack cell lacks: it splits, and its browser part goes to the
      // full-stack cell, which can start the shell cell's Node server.
      const actors = routingRegistry({ fullStack: true, shellExtra: ['call_mcp_tool'] });

      const requests = await run(actors, actors.shell);

      const browserRequests = phaseRequests(requests, 'BROWSER VERIFICATION ONLY');
      const shellRequests = phaseRequests(requests, 'FINAL SHELL/HARNESS VERIFICATION ONLY');
      expect(browserRequests.length).toBeGreaterThan(0);
      expect(shellRequests.length).toBeGreaterThan(0);
      for (const req of browserRequests) {
        expect(criteriaSections(req.userContent)).toEqual({ binding: ['c1', 'c2'], context: [] });
      }
      for (const req of shellRequests) {
        expect(criteriaSections(req.userContent)).toEqual({ binding: [], context: ['c1', 'c2'] });
      }
    });

    it('keeps the routing marks through a durable checkpoint and a resume under the recorded approval', async () => {
      const actors = routingRegistry();
      const tissue = L3Atom.buildWithModel(actors.tissue, actors.registry, 'mock');
      const task: Task = { description: 'Build the notes page', inputs: { a: 1 }, criteria: userCriteria.slice(0, 2) };
      const planned = planSchema.parse({
        reasoning: 'build, then verify',
        subtasks: [
          { description: 'Build the notes page in index.html.', preferredChild: actors.shell, outputs: ['index.html'] },
          { description: CHECKPOINT, preferredChild: actors.web, criteria: ['c1', 'c2'] },
        ],
        aggregation: { mode: 'sequential' },
        expectedOutput: 'a verified notes page',
      });
      const routed = routeCrossBucketVerification(planned, actors.registry);
      expect(routed.subtasks).toHaveLength(3);
      const actor = { name: tissue.name, atomId: tissue.atomId, version: tissue.registryVersion() };
      const approval = {
        digest: approvalDigest({ plan: routed, from: 0, task, actor, model: modelForTier(2) }),
        from: 0,
        review: classify(routed).delegationReview as DelegationReview,
      };

      const root = realpathSync(mkdtempSync(join(tmpdir(), 'atoma-g5-resume-')));
      roots.push(root);
      const workspace = join(root, 'workspace');
      mkdirSync(workspace);
      writeFileSync(join(workspace, 'index.html'), '<main>notes</main>');
      const store = new RunCheckpointStore(join(root, 'atoma.db'));
      const id = randomUUID();
      const data = {
        version: 1, id, scope: { orgId: 'org', projectId: 'proj', principalId: 'alice', runId: id }, goal: task.description, workspace,
        policy: '{}', actor, checklist: [], root: null, completed: [], workspaceDigest: null, processes: [],
        consumed: { tokens: 0, costUsd: 0 }, remainingMs: 600_000, lastRunId: null,
      };
      await withRecoveryEffects(async () => {
        const writer = new SequentialCheckpoint(data as never, store, {
          fresh: true, automatic: true, pauseAfter: 1, account: () => ({ tokens: 1, costUsd: 0.1 }),
          deadlineAt: Date.now() + 600_000, settle: async () => {}, processes: () => [],
        });
        writer.planned(task, routed, { strategy: 'reuse', target: actors.shell, reasoning: 'r' }, 2, approval);
        await writer.beforePhase(0, routed.subtasks[0]);
        const built: Result = {
          ...result,
          summary: 'page built',
          trace: [{ kind: 'verdict-result', ts: '0', atom: tissue.name, payload: { approved: true, reasoning: 'reviewed' } }],
        };
        await expect(writer.afterPhase(0, built)).rejects.toThrow();
        await writer.release();
      });
      const saved = store.read(id);
      expect(saved.root?.approval).toEqual(approval);

      const model = routingModel({ cell: actors.shell, molecule: actors.molecule, rootPlans: [], review: classify });
      const recorded: Plan[] = [];
      const plannedAgain = vi.fn<RootPhaseCheckpoint['planned']>();
      const ctx: RunContext = {
        ...makeCtx(),
        llm: model.llm,
        tools: passingSuites(),
        recordRootPlan: (plan) => recorded.push(plan),
        rootCheckpoint: {
          restore: () => saved.root ?? null,
          completed: saved.completed.map((phase) => ({ ...phase, trace: [] })),
          planned: plannedAgain,
          beforePhase: vi.fn(),
          afterPhase: vi.fn(async () => {}),
          finalizing: vi.fn(),
        },
      };

      await tissue.handle(task, ctx);

      expect(model.reviewedPlans).toHaveLength(0);
      expect(plannedAgain.mock.calls[0]?.[4]).toEqual(approval);
      expect(recorded[0]!.subtasks.map((subtask) => subtask.routedFrom)).toEqual([
        undefined,
        { index: 1, role: 'browser-verification', criteria: 'context' },
        { index: 1, role: 'shell-verification', criteria: 'context' },
      ]);
      const browserRequests = phaseRequests(model.requests, 'BROWSER VERIFICATION ONLY');
      expect(browserRequests.length).toBeGreaterThan(0);
      for (const req of browserRequests) {
        expect(criteriaSections(req.userContent)).toEqual({ binding: [], context: ['c1', 'c2'] });
      }
    });
  });
  // Design M3/M4 behind ATOMA_REVIEW_REPAIR: the host's routing marks and a
  // refused plan's retained base, on a plan the host routed before review.
  describe('under ATOMA_REVIEW_REPAIR', () => {
    beforeEach(() => { vi.stubEnv('ATOMA_REVIEW_REPAIR', '1'); });
    afterEach(() => { vi.unstubAllEnvs(); vi.restoreAllMocks(); });

    it('keeps the host routing marks on the parts of a plan a criteria.assign repair amended', async () => {
      const actors = routingRegistry();
      const deltas = [{ kind: 'criteria.assign', target: 1, criteria: ['c3'] }];
      const model = routingModel({ cell: actors.shell, molecule: actors.molecule, rootPlans: [dagPlan(actors)],
        review: (plan) => ({ ...classify(plan), planRepair: { deltas } }) });
      const ctx: RunContext = { ...makeCtx(), llm: model.llm, tools: passingSuites() };
      const tissue = L3Atom.buildWithModel(actors.tissue, actors.registry, 'mock');
      const execute = vi.spyOn(tissue, 'execute').mockResolvedValue(result);

      const delivered = await tissue.handle({ description: 'Build the application',
        criteria: [{ id: 'c3', behaviour: 'module A renders the page', source: 'user' }] }, ctx);

      expect(delivered.trace[0]?.kind).toBe('plan-repaired');
      const executed = execute.mock.calls[0]![1];
      expect(executed.subtasks[1]?.criteria).toEqual(['c3']);
      const marks = routeCrossBucketVerification(planSchema.parse(dagPlan(actors)), actors.registry).subtasks.map((subtask) => subtask.routedFrom);
      expect(marks.filter(Boolean)).toHaveLength(2);
      expect(executed.subtasks.map((subtask) => subtask.routedFrom)).toEqual(marks);
    });

    it('maps the indices of a repair the host refused back to the planner\'s own, with the routing note', async () => {
      const actors = routingRegistry();
      // b.ts and the README both write the notes; only the checkpoint between them orders them.
      const notes = (plan: ReturnType<typeof dagPlan>) => ({ ...plan, subtasks: plan.subtasks.map((subtask, index) =>
        index === 2 || index === 4 ? { ...subtask, outputs: [...(subtask.outputs ?? []), 'NOTES.md'] } : subtask) });
      // Routed indices: the README is subtask 5, after the checkpoint's two host parts.
      const deltas = [{ kind: 'dependsOn.set', target: 5, dependsOn: [0] }];
      let reviews = 0;
      const model = routingModel({ cell: actors.shell, molecule: actors.molecule, rootPlans: [notes(dagPlan(actors)), notes(dagPlan(actors))],
        review: (plan) => reviews++ === 0 ? { ...classify(plan), planRepair: { deltas } } : classify(plan) });
      const ctx: RunContext = { ...makeCtx(), llm: model.llm, tools: passingSuites() };
      const tissue = L3Atom.buildWithModel(actors.tissue, actors.registry, 'mock');
      vi.spyOn(tissue, 'execute').mockResolvedValue(result);

      await tissue.handle({ description: 'Build the application' }, ctx);

      const rootPlans = model.requests.filter((req) => req.role === 'plan' && req.actor?.tier === 3);
      expect(rootPlans).toHaveLength(2);
      const feedback = rootPlans[1]!.userContent;
      expect(feedback).toContain("The host refused the review's planRepair: the repaired plan runs parallel phases that declare the same outputs: NOTES.md.");
      expect(feedback).toContain(`${JSON.stringify(deltas)}.) HOST CAPABILITY ROUTING: subtasks 3 and 4 are the host's browser then exact-shell verification of planner subtask 3`);
    });

    it('retains a refused routed plan as its planner wrote it: the next plan prompt shows no host part', async () => {
      const actors = routingRegistry();
      const refusal = { approved: false, reasoning: 'GAP: b.ts has no suite.', scope: 'ephemeral', modifications: { additionalContext: 'Add a suite for b.ts.' } };
      let reviews = 0;
      const model = routingModel({ cell: actors.shell, molecule: actors.molecule, rootPlans: [dagPlan(actors), dagPlan(actors)],
        review: (plan) => reviews++ === 0 ? refusal : classify(plan) });
      const ctx: RunContext = { ...makeCtx(), llm: model.llm, tools: passingSuites() };
      const tissue = L3Atom.buildWithModel(actors.tissue, actors.registry, 'mock');
      vi.spyOn(tissue, 'execute').mockResolvedValue(result);

      await tissue.handle({ description: 'Build the application' }, ctx);

      // The review read the routed plan: six subtasks, two of them host parts.
      expect(model.reviewedPlans[0]?.subtasks).toHaveLength(6);
      const rootPlans = model.requests.filter((req) => req.role === 'plan' && req.actor?.tier === 3);
      expect(rootPlans).toHaveLength(2);
      const lines = rootPlans[1]!.userContent.split('\n');
      const header = lines.findIndex((line) => line.startsWith('PREVIOUS PLAN (digest '));
      expect(header).toBeGreaterThan(-1);
      const shown = JSON.parse(lines[header + 1]!) as Plan;
      expect(shown.subtasks.map((subtask) => subtask.description)).toEqual(dagPlan(actors).subtasks.map((subtask) => subtask.description));
      expect(shown.subtasks.some((subtask) => 'routedFrom' in subtask)).toBe(false);
    });
  });
});

// Run 7a7af324 (2026-10-16): the root review refused the third plan because its
// integration suite did not drive the compiled UI, although the plan proved those
// interactions the one way the runtime can: a dom-interaction obligation on its
// browser-capable integration branch. The planner had been told what the runner
// can execute; the review had not (event 0ae547e8). These go through the real
// L3.handle, L3.plan, routing, root review and its host enforcement.
describe('the runner boundary and the browser proof route (run 7a7af324)', () => {
  const tool = (name: string): Tool => ({ name, description: name, inputSchema: { type: 'object' } });
  const suiteOf = (requirement: string, source: string): ParentTestSuite => ({ requirement, cwd: '.', source });
  const approve = (plan: Plan, integration: 'vitest' | 'other' = 'other', kinds?: ('vitest' | 'other')[]) => ({
    approved: true,
    reasoning: 'Suites import real modules; the compiled UI rides the dom-interaction obligation of the browser-capable integration branch.',
    delegationReview: {
      subtasks: plan.subtasks.map((subtask, index) => ({
        index, kind: kinds?.[index] ?? (subtask.outputs?.length ? 'vitest' : 'other'), reason: 'actual assigned scope',
      })),
      integration: { kind: integration, reason: 'the join branch carries the built-output suite' },
      independentWork: true,
      parallelReason: 'collectors, runtime and UI depend only on the foundation',
    },
  });

  function atticaActors() {
    const db = openDb(':memory:');
    databases.push(db);
    const registry = new AtomRegistry(db);
    const seed = { description: 'orchestrator', systemPrompt: 'You orchestrate.', tools: [] as Tool[], params: {}, createdBy: 'test' };
    const tissue = registry.create(3, seed);
    // The two cells of the run, with their tools: SieveElement and Companion.
    const browserCell = registry.create(2, { ...seed, description: 'Local browser integration cell: files, Node server, HTTP, real browser interaction, recorded commands',
      tools: ['write_file', 'edit_file', 'read_file', 'list_files', 'run_shell', 'record_probe', 'validate_html', 'fetch_url', 'start_node_server'].map(tool) });
    const webCell = registry.create(2, { ...seed, description: 'Static web-app builder: files, Node tests, static serving, browser interaction',
      tools: ['write_file', 'edit_file', 'read_file', 'list_files', 'run_shell', 'record_probe', 'start_static_server', 'validate_html'].map(tool) });
    return { registry, tissue, browserCell: browserCell.name, webCell: webCell.name };
  }

  /** The third root plan of run 7a7af324 (event 2c545856), reduced to its contract-bearing fields. */
  function atticaPlan(cells: { browserCell: string; webCell: string }) {
    return {
      reasoning: 'Foundation, then disjoint collector, runtime and UI branches, then integration against built output.',
      delivery: 'files',
      subtasks: [
        { description: 'Establish the shared foundation in package.json, tsconfig.json and tooling/foundation.ts.', preferredChild: cells.browserCell,
          outputs: ['package.json', 'tsconfig.json', 'tooling/foundation.ts'],
          acceptanceTests: suiteOf('the foundation names the compiled entry', "import { test, expect } from 'vitest';\nimport { nodeEntry } from './tooling/foundation.ts';\ntest('entry', () => {\n  expect(nodeEntry).toBe('dist/browser/control-server.js');\n});") },
        { description: 'Migrate the root collectors into collect-attica.ts.', preferredChild: cells.browserCell, dependsOn: [0], outputs: ['collect-attica.ts'],
          acceptanceTests: suiteOf('CSV escaping is preserved', "import { test, expect } from 'vitest';\nimport { csvEscape } from './collect-attica.ts';\ntest('escapes', () => {\n  expect(csvEscape('a,b')).toBe('\"a,b\"');\n  expect(csvEscape(null)).toBe('');\n});") },
        { description: 'Migrate browser/control-server.ts and release the collection lock on every /api/resume and /api/start error path.', preferredChild: cells.browserCell, dependsOn: [0],
          outputs: ['browser/control-server.ts', 'tests/helpers/control-contract.ts'],
          acceptanceTests: suiteOf('a corrupt checkpoint releases the lock', "import { test, expect } from 'vitest';\nimport { createControlRig } from './tests/helpers/control-contract.ts';\ntest('releases', async () => {\n  const rig = await createControlRig();\n  expect((await rig.request('POST', '/api/resume', {})).status).toBe(500);\n  expect((await rig.request('POST', '/api/start')).status).toBe(202);\n  await rig.close();\n});") },
        { description: 'Extract browser/control.html logic into browser/control.ts and browser/control-api.ts. Prove parser boundaries now; real selector-based interaction against the compiled server belongs to integration.',
          preferredChild: cells.webCell, dependsOn: [0], outputs: ['browser/control.html', 'browser/control.ts', 'browser/control-api.ts'],
          acceptanceTests: suiteOf('the announcement decoder narrows', "import { test, expect } from 'vitest';\nimport { parseAnnouncements } from './browser/control-api.ts';\ntest('narrows', () => {\n  expect(parseAnnouncements({ listings: [] })).toEqual({ listings: [] });\n  expect(() => parseAnnouncements(null)).toThrow();\n});") },
        { description: 'Integrate the branches, run npm run check and npm run build, then on the same compiled server URL perform actual selector-based listing/filter, start/cancel, resume and schedule interactions and verify visible results, persistence, console errors and failed resources.',
          preferredChild: cells.browserCell, dependsOn: [1, 2, 3], outputs: ['tooling/smoke-built-control.ts', 'README.md'],
          proofObligations: ['dom-interaction'],
          acceptanceTests: suiteOf('the compiled server serves its routes and recovers its lock over loopback HTTP', "import { test, expect } from 'vitest';\nimport { createServer } from './dist/browser/control-server.js';\nimport { createControlRig } from './tests/helpers/control-contract.ts';\ntest('built recovery', async () => {\n  const rig = await createControlRig({ serverFactory: createServer });\n  expect((await rig.request('GET', '/api/status')).status).toBe(200);\n  await rig.close();\n});") },
      ],
      aggregation: { mode: 'llm-synthesize', instruction: 'Summarise the five branch results.' },
      expectedOutput: 'A strict-TypeScript application with compiled entry points and observed verification.',
    };
  }

  function atticaModel(cells: { browserCell: string; webCell: string }, review: (plan: Plan) => unknown) {
    const llm = new MockLlmClient();
    const reply = (value: unknown): LlmCompletionResponse =>
      ({ text: JSON.stringify(value), stopReason: 'end_turn', usage: { inputTokens: 1, outputTokens: 1 } });
    const route = (req: LlmCompletionRequest): LlmCompletionResponse => {
      if (req.role === 'prefilter') return reply({ kind: 'reuse', target: cells.browserCell, confidence: 'high', reasoning: 'fits' });
      if (req.role === 'plan') return reply([{ strategy: 'reuse', target: cells.browserCell, reasoning: 'fits' }, atticaPlan(cells)]);
      if (req.role === 'validate-plan') {
        const encoded = /^PLAN: (.*)$/m.exec(req.userContent)?.[1];
        if (!encoded) throw new Error('the root review was not shown its plan');
        return reply(review(JSON.parse(encoded) as Plan));
      }
      throw new Error(`Unexpected ${req.role} call`);
    };
    for (let i = 0; i < 12; i++) llm.enqueue(route);
    return llm;
  }

  it('tells the root review what the runner can run, and executes the browser route the plan declared', async () => {
    const actors = atticaActors();
    const llm = atticaModel(actors, plan => approve(plan));
    const tissue = L3Atom.buildWithModel(actors.tissue, actors.registry, 'mock');
    const execute = vi.spyOn(tissue, 'execute').mockResolvedValue(result);

    await tissue.handle({ description: 'Migrate the retained Attica application to strict TypeScript' }, makeCtx({ llm }));

    const planner = llm.calls.find(call => call.role === 'plan')!;
    const reviews = llm.calls.filter(call => call.role === 'validate-plan');
    expect(reviews).toHaveLength(1);
    const lines = reviews[0]!.userContent.split('\n');
    const header = lines.indexOf(DELEGATION_REVIEW_HEADER);
    // The calibration reader's anchor: the header is a whole line after the one-line payload.
    expect(header).toBeGreaterThan(lines.findIndex(line => line.startsWith('PLAN: ')));
    const request = lines.slice(header).join('\n');
    // Event 0ae547e8's request named neither the runner's limits nor the route.
    expect(request).toContain('"proofObligations": ["dom-interaction"]');
    expect(request).toContain('cannot spawn processes');
    // One definition, read by both sides: what a suite can run and the browser route.
    expect(request).toContain(PARENT_TEST_RUNNER_SCOPE);
    expect(planner.userContent).toContain(PARENT_TEST_RUNNER_SCOPE);
    expect(request).toContain(PARENT_TEST_EXECUTION);
    expect(request).toContain('excludes .git, .atoma-scratch, .atoma-skeleton and .atoma-runs at every depth');
    expect(planner.userContent).toContain(PARENT_TEST_EXECUTION);
    expect(planner.userContent).toContain('excludes .git, .atoma-scratch, .atoma-skeleton and .atoma-runs at every depth');
    for (const obligation of PROOF_OBLIGATIONS) expect(PARENT_TEST_RUNNER_SCOPE).toContain(`"proofObligations": ["${obligation}"]`);
    // The host half is unchanged: the approved classification executes the route intact.
    expect(execute).toHaveBeenCalledOnce();
    expect(execute.mock.calls[0]![1].subtasks[4]).toMatchObject({ preferredChild: actors.browserCell, proofObligations: ['dom-interaction'] });
  });

  it('tells the review that parent suites are scheduled by the host, without a child command', async () => {
    const { tissue, cell } = actors();
    const ctx = makeCtx();
    ctx.llm.enqueueText(JSON.stringify(review(['vitest'])));
    const verdict = await tissue.validatePlan(cell, runnable(), {
      description: 'Implement signed addition and its focused local tests', acceptanceTests: suite,
    }, ctx);

    expect(verdict.approved).toBe(true);
    const request = ctx.llm.calls.find(call => call.role === 'validate-plan')!.userContent;
    expect(request).toContain('The runtime schedules each supplied parent-owned suite after its implementation branch returns');
    expect(request).toContain('A plan need not ask a child to invoke or report that host-run suite');
    expect(request).toContain('A scheduled suite is not evidence that it ran or passed');
    expect(request).toContain('Install the application');
  });

  it('gives cell planners the same boundary', async () => {
    const { cell } = actors();
    const ctx = makeCtx();
    ctx.llm.enqueueText(JSON.stringify([{ strategy: 'reuse', target: 'Urea', reasoning: 'r' },
      { reasoning: 'r', subtasks: [{ description: 'Implement add', preferredChild: 'Urea', outputs: ['add.ts'], acceptanceTests: suite }], aggregation: { mode: 'concat' }, expectedOutput: 'add.ts' }]));
    await cell.plan({ description: 'Implement signed addition', acceptanceTests: suite }, ctx);
    expect(ctx.llm.calls.find(call => call.role === 'plan')?.userContent).toContain(PARENT_TEST_RUNNER_SCOPE);
    expect(ctx.llm.calls.find(call => call.role === 'plan')?.userContent).toContain(PARENT_TEST_EXECUTION);
    expect(ctx.llm.calls.find(call => call.role === 'plan')?.userContent).toContain('excludes .git, .atoma-scratch, .atoma-skeleton and .atoma-runs at every depth');
  });

  it('asks no suite of a browser-only checkpoint, yet still one of the UI logic behind it', async () => {
    const actors = atticaActors();
    const base = atticaPlan(actors);
    const checkpoint = {
      description: 'On the compiled server, drive listing/filter, start/cancel, resume and schedule controls by selector and check visible results, console errors and failed resources.',
      preferredChild: actors.browserCell, dependsOn: [4], proofObligations: ['dom-interaction'],
    };
    const withCheckpoint = planSchema.parse({ ...base, subtasks: [...base.subtasks, checkpoint] });
    const tissue = L3Atom.buildWithModel(actors.tissue, actors.registry, 'mock');
    vi.spyOn(tissue, 'plan').mockResolvedValue(withCheckpoint);
    const execute = vi.spyOn(tissue, 'execute').mockResolvedValue(result);
    const ctx = makeCtx();
    ctx.llm.enqueueText(JSON.stringify(approve(withCheckpoint)));
    await tissue.handle({ description: 'Migrate the retained Attica application' }, ctx);
    expect(execute).toHaveBeenCalledOnce();

    // The UI branch's decoder is importable logic: classified vitest, its suite is required.
    const noUiSuite = planSchema.parse({ ...base, subtasks: base.subtasks.map((subtask, index) => {
      if (index !== 3) return subtask;
      const { acceptanceTests: _dropped, ...rest } = subtask;
      return rest;
    }) });
    const refusing = L3Atom.buildWithModel(actors.tissue, actors.registry, 'mock');
    vi.spyOn(refusing, 'plan').mockResolvedValue(noUiSuite);
    const notRun = vi.spyOn(refusing, 'execute').mockResolvedValue(result);
    const refusedCtx = makeCtx();
    for (let i = 0; i < ROOT_PLAN_ATTEMPTS; i++) refusedCtx.llm.enqueueText(JSON.stringify(approve(noUiSuite)));
    await expect(refusing.handle({ description: 'Migrate the retained Attica application' }, refusedCtx)).rejects.toThrow(/Missing parent-owned acceptanceTests on subtask 3/);
    expect(notRun).not.toHaveBeenCalled();
  });

  // Until run 40c20c5d (2026-10-25) this test pinned the opposite: a join
  // branch's suite was "not the plan suite". It runs on the same joined
  // workspace (PARENT_TEST_INTEGRATION_PLACEMENT), so it is the integration.
  it('takes the join branch suite as the integration suite an integration classified vitest requires', () => {
    const actors = atticaActors();
    const plan = planSchema.parse(atticaPlan(actors));
    expect(enforceDelegationReview(plan, JSON.stringify(approve(plan, 'vitest')), false)).toBeUndefined();
    expect(enforceDelegationReview(plan, JSON.stringify(approve(plan, 'other')), false)).toBeUndefined();
    // A join that skips one tested branch is not the integration of it.
    const partial = planSchema.parse({ ...atticaPlan(actors), subtasks: atticaPlan(actors).subtasks.map((subtask, index) =>
      index === 4 ? { ...subtask, dependsOn: [1, 2] } : subtask) });
    expect(enforceDelegationReview(partial, JSON.stringify(approve(partial, 'vitest')), false)).toMatchObject({ delegationRefusal: 'plan' });
  });

  // Run 40c20c5d (2026-10-25), root plan event ab1d0e64, reduced to its
  // contract-bearing fields: shared preparation, two parallel repairs with
  // their suites, and a join that depends on both and carries the suite
  // importing the real server, store and presentation modules. The review
  // approved it (event 24bca720: subtasks other, vitest, vitest, other;
  // integration vitest, "the plan-level suite"), the host refused it for want
  // of plan-level acceptanceTests, and a 121 s replan moved the same suite up.
  describe('an integration suite on the join subtask (run 40c20c5d)', () => {
    const joinSuiteSource = [
      "import { test, expect } from 'vitest';",
      "import { createServer } from './browser/control-server.ts';",
      "import { AtticaStore } from './browser/attica-store.ts';",
      "import { presentControl } from './browser/control-presentation.ts';",
      "test('a lifted cancellation keeps rows and admits a start', async () => {",
      "  const store = new AtticaStore('data');",
      "  store.saveCancellation({ status: 'cancelled', reason: 'bounded collection complete' });",
      "  const server = createServer({ store });",
      "  expect(presentControl(await server.status(), {}, 0).controls.lift).toBe(true);",
      "  expect((await server.lift()).status).toBe(200);",
      "  expect(store.loadCancellation().cancellationStatus).toBeNull();",
      "  expect((await server.start()).status).toBe(202);",
      "});",
    ].join('\n');
    const KINDS: ('vitest' | 'other')[] = ['other', 'vitest', 'vitest', 'other'];

    function incidentPlan(cell: string): Record<string, unknown> & { subtasks: Record<string, unknown>[]; aggregation: { mode: string; instruction?: string } } {
      return {
        reasoning: 'Shared preparation, then independent server and presentation repairs, then a dependent integration that builds and verifies the joined application.',
        delivery: 'files',
        subtasks: [
          { description: 'Prepare the existing application: install pinned dependencies, build baseline compiled modules and record preservation evidence.',
            preferredChild: cell, outputs: ['evidence/attica-control-preservation.json', 'dist'], criteria: [] },
          { description: 'Repair browser/control-server.ts only in the cancellation admission path.', preferredChild: cell, dependsOn: [0],
            outputs: ['browser/control-server.ts', 'tests/attica-control-cancel.vitest.test.ts'], criteria: ['c5'],
            acceptanceTests: suiteOf('idle cancellation is refused without persisting', "import { test, expect } from 'vitest';\nimport { cancelAdmission } from './browser/control-server.ts';\ntest('idle', () => {\n  expect(cancelAdmission({ active: false, status: null })).toBe(400);\n  expect(cancelAdmission({ active: true, status: null })).toBe(202);\n});") },
          { description: 'Introduce browser/control-presentation.ts, consumed by browser/control.ts, with French explanations.', preferredChild: cell, dependsOn: [0],
            outputs: ['browser/control.ts', 'browser/control.html', 'browser/control-presentation.ts'], criteria: [],
            acceptanceTests: suiteOf('the presentation translates reasons', "import { test, expect } from 'vitest';\nimport { presentControl } from './browser/control-presentation.ts';\ntest('reasons', () => {\n  expect(presentControl({ reason: 'bounded collection complete' }, {}, 0).reasonText).toBe('Collecte bornée terminée.');\n  expect(presentControl({ reason: 'other' }, {}, 0).reasonText).toBe('Motif non reconnu.');\n});") },
          { description: 'Integrate and verify the joined repair: check, build, then real-browser and HTTP verification on the built server.', preferredChild: cell,
            dependsOn: [1, 2], outputs: ['tests/attica-control-recovery.browser.vitest.test.ts', 'dist', 'evidence/attica-control-repair.md'],
            proofObligations: ['dom-interaction'], criteria: ['c1', 'c2'],
            acceptanceTests: suiteOf('integration uses the actual server, store and presentation', joinSuiteSource) },
        ],
        aggregation: { mode: 'llm-synthesize', instruction: 'Combine implementation and observed verification results only.' },
        expectedOutput: 'A strict-TypeScript repair with French rendering and actionable cancellation recovery.',
      };
    }

    const refusalOf = (plan: Record<string, unknown>, kinds: ('vitest' | 'other')[] = KINDS) => {
      const parsed = planSchema.parse(plan);
      const approval = approve(parsed, 'vitest', kinds);
      // A sequential plan has no parallel pair; its review finds no independent work.
      const independentWork = parsed.aggregation.mode !== 'sequential';
      return enforceDelegationReview(parsed, JSON.stringify({ ...approval, delegationReview: { ...approval.delegationReview, independentWork } }), false);
    };

    it('executes the approved plan through the real root review, without a replan', async () => {
      const actors = atticaActors();
      const plan = incidentPlan(actors.browserCell);
      const llm = new MockLlmClient();
      const reply = (value: unknown): LlmCompletionResponse =>
        ({ text: JSON.stringify(value), stopReason: 'end_turn', usage: { inputTokens: 1, outputTokens: 1 } });
      for (let i = 0; i < 12; i++) llm.enqueue((req: LlmCompletionRequest) => {
        if (req.role === 'prefilter') return reply({ kind: 'reuse', target: actors.browserCell, confidence: 'high', reasoning: 'fits' });
        if (req.role === 'plan') return reply([{ strategy: 'reuse', target: actors.browserCell, reasoning: 'fits' }, plan]);
        if (req.role === 'validate-plan') {
          const encoded = /^PLAN: (.*)$/m.exec(req.userContent)?.[1];
          if (!encoded) throw new Error('the root review was not shown its plan');
          return reply(approve(JSON.parse(encoded) as Plan, 'vitest', KINDS));
        }
        throw new Error(`Unexpected ${req.role} call`);
      });
      const tissue = L3Atom.buildWithModel(actors.tissue, actors.registry, 'mock');
      const execute = vi.spyOn(tissue, 'execute').mockResolvedValue(result);

      await tissue.handle({ description: 'Repair the Attica control page as the owner sees it' }, makeCtx({ llm }));

      expect(llm.calls.filter(call => call.role === 'plan')).toHaveLength(1);
      expect(llm.calls.filter(call => call.role === 'validate-plan')).toHaveLength(1);
      expect(execute).toHaveBeenCalledOnce();
      const executed = execute.mock.calls[0]![1];
      expect(executed.acceptanceTests).toBeUndefined();
      expect(executed.subtasks[3]).toMatchObject({ dependsOn: [1, 2], acceptanceTests: { source: joinSuiteSource } });
      // One rule, read by the planner and the review alike.
      expect(llm.calls.find(call => call.role === 'plan')!.userContent).toContain(PARENT_TEST_INTEGRATION_PLACEMENT);
      const request = llm.calls.find(call => call.role === 'validate-plan')!.userContent;
      expect(request.slice(request.indexOf(DELEGATION_REVIEW_HEADER))).toContain(PARENT_TEST_INTEGRATION_PLACEMENT);
    });

    it('takes the suite at plan level too, and asks for none when integration is not classified vitest', () => {
      const plan = incidentPlan('Cell');
      const { acceptanceTests, ...join } = plan.subtasks[3]!;
      expect(refusalOf({ ...plan, acceptanceTests, subtasks: [...plan.subtasks.slice(0, 3), join] })).toBeUndefined();
      const parsed = planSchema.parse({ ...plan, subtasks: [...plan.subtasks.slice(0, 3), join] });
      expect(enforceDelegationReview(parsed, JSON.stringify(approve(parsed, 'other', KINDS)), false)).toBeUndefined();
    });

    it.each([
      ['a join that does not depend on every tested branch', (plan: ReturnType<typeof incidentPlan>) =>
        ({ ...plan, subtasks: plan.subtasks.map((subtask, index) => index === 3 ? { ...subtask, dependsOn: [1] } : subtask) })],
      ['no suite anywhere', (plan: ReturnType<typeof incidentPlan>) =>
        ({ ...plan, subtasks: plan.subtasks.map((subtask, index) => {
          if (index !== 3) return subtask;
          const { acceptanceTests: _dropped, ...rest } = subtask;
          return rest;
        }) })],
      ['a join that declares no outputs, so cannot repair what its suite finds', (plan: ReturnType<typeof incidentPlan>) =>
        ({ ...plan, subtasks: plan.subtasks.map((subtask, index) => {
          if (index !== 3) return subtask;
          const { outputs: _dropped, ...rest } = subtask;
          return rest;
        }) })],
      ['a writer that runs after the join', (plan: ReturnType<typeof incidentPlan>) =>
        ({ ...plan, subtasks: [...plan.subtasks, { description: 'Document the repair in README.md.', preferredChild: 'Cell', dependsOn: [3], outputs: ['README.md'] }] })],
      ['a writer that runs beside the join', (plan: ReturnType<typeof incidentPlan>) =>
        ({ ...plan, subtasks: [...plan.subtasks, { description: 'Document the repair in README.md.', preferredChild: 'Cell', dependsOn: [0], outputs: ['README.md'] }] })],
      // Review 2026-10-25: a subtask without declared outputs is read-only
      // only in a sequential root plan (or a root cell's own); in a parallel
      // plan it writes beside or after the join like any other.
      ['a report without declared outputs after the join', (plan: ReturnType<typeof incidentPlan>) =>
        ({ ...plan, subtasks: [...plan.subtasks, { description: 'Report the observed results.', preferredChild: 'Cell', dependsOn: [3] }] })],
      ['a subtask without declared outputs beside the join', (plan: ReturnType<typeof incidentPlan>) =>
        ({ ...plan, subtasks: [...plan.subtasks.slice(0, 3), { description: 'Tidy the evidence folder.', preferredChild: 'Cell', dependsOn: [0] },
          { ...plan.subtasks[3]!, dependsOn: [1, 2] }] })],
    ])('still refuses %s', (_, shape) => {
      const refusal = refusalOf(shape(incidentPlan('Cell')), [...KINDS, 'other']);
      expect(refusal).toMatchObject({ delegationRefusal: 'plan' });
      expect(refusal?.reasoning).toContain('Missing parent-owned acceptanceTests on plan integration (the plan\'s own top-level "acceptanceTests" field, beside "subtasks", or that of a join subtask');
    });

    it('orders a sequential plan by index, and the join must come last there too', () => {
      const plan = incidentPlan('Cell');
      const sequential = (subtasks: Record<string, unknown>[]) => ({ ...plan, aggregation: { mode: 'sequential' },
        subtasks: subtasks.map(({ dependsOn: _dropped, ...rest }) => rest) });
      expect(refusalOf(sequential(plan.subtasks))).toBeUndefined();
      // The join before the presentation repair: a tested branch comes after it.
      const [prepare, server, presentation, join] = plan.subtasks as [Record<string, unknown>, Record<string, unknown>, Record<string, unknown>, Record<string, unknown>];
      expect(refusalOf(sequential([prepare, server, join, presentation]), ['other', 'vitest', 'other', 'vitest'])).toMatchObject({ delegationRefusal: 'plan' });
      // A report after the join, even one a sequential root would restore:
      // the gate cannot see whether this plan's phases are read-only.
      const report = { description: 'Report the observed results.', preferredChild: 'Cell' };
      expect(refusalOf(sequential([prepare, server, presentation, join, report]), [...KINDS, 'other'])).toMatchObject({ delegationRefusal: 'plan' });
    });

    it('keeps a chain\'s last tested branch its own contract: two tested branches come before a join', () => {
      const plan = incidentPlan('Cell');
      // The join itself classified vitest, with one other tested branch before it.
      expect(refusalOf({ ...plan, subtasks: plan.subtasks.slice(0, 2).concat({ ...plan.subtasks[3]!, dependsOn: [1] }) }, ['other', 'vitest', 'vitest']))
        .toMatchObject({ delegationRefusal: 'plan' });
      // Classified vitest beside two tested branches before it, it is a join.
      expect(refusalOf(plan, ['other', 'vitest', 'vitest', 'vitest'])).toBeUndefined();
    });
  });

  it('tells the review of a cell plan which obligation its subtasks already inherit', async () => {
    const { tissue, cell } = actors();
    const ctx = makeCtx();
    const approval = JSON.stringify(review(['vitest']));
    ctx.llm.enqueueText(approval);
    ctx.llm.enqueueText(approval);
    const inheritedTask: Task = { description: 'Integrate and drive the compiled UI', acceptanceTests: suite, proofObligations: ['dom-interaction'] };
    await tissue.validatePlan(cell, runnable(), inheritedTask, ctx);
    await tissue.validatePlan(cell, runnable(), { description: 'Integrate the modules', acceptanceTests: suite }, ctx);
    const [inherited, plain] = ctx.llm.calls.filter(call => call.role === 'validate-plan');
    expect(inheritedObligationsNote(inheritedTask)).toContain('["dom-interaction"]');
    expect(inherited!.userContent).toContain(inheritedObligationsNote(inheritedTask));
    expect(plain!.userContent).not.toContain('HOST FACT: this task already carries proofObligations');
    expect(inheritedObligationsNote({ description: 'root' })).toBe('');
  });

  // Runs 7a7af324, aaa6b442 and 63feeb3c (2026-10-16): three refused root rounds
  // each. The root forwarded a refusal's reasoning but never its requests
  // (additionalContext), and no round saw the ones before it, so a later round
  // refused for what an earlier one had asked. Through the real L3.handle path.
  it('carries every earlier refusal with its requests into the next review and plan', async () => {
    const actors = atticaActors();
    const verdicts = [
      { approved: false, reasoning: 'FIRST: the integration suite imports only scenario helpers.',
        modifications: { additionalContext: 'ASK-1: import createServer from the control server and request it over loopback.' }, scope: 'ephemeral' },
      { approved: false, reasoning: 'SECOND: the scheduler suite has no negative case.',
        modifications: { additionalContext: 'ASK-2: assert that an invalid timezone is refused.' }, scope: 'ephemeral' },
    ];
    let reviewed = 0;
    const llm = atticaModel(actors, plan => verdicts[reviewed++] ?? approve(plan));
    const tissue = L3Atom.buildWithModel(actors.tissue, actors.registry, 'mock');
    const execute = vi.spyOn(tissue, 'execute').mockResolvedValue(result);

    await tissue.handle({ description: 'Migrate the retained Attica application to strict TypeScript' }, makeCtx({ llm }));

    const reviews = llm.calls.filter(call => call.role === 'validate-plan').map(call => call.userContent);
    const plans = llm.calls.filter(call => call.role === 'plan').map(call => call.userContent);
    expect(reviews).toHaveLength(3);
    expect(reviews[0]).not.toContain('PREVIOUS REFUSALS OF THIS DELEGATION');
    expect(reviews[1]).toContain('PREVIOUS REFUSALS OF THIS DELEGATION');
    expect(reviews[1]).toContain('1. FIRST: the integration suite imports only scenario helpers. Requested: ASK-1');
    expect(reviews[1]).not.toContain('SECOND:');
    expect(reviews[2]).toContain('1. FIRST: the integration suite imports only scenario helpers. Requested: ASK-1');
    expect(reviews[2]).toContain('2. SECOND: the scheduler suite has no negative case. Requested: ASK-2');
    // No round count: the last round judges as strictly as the first.
    for (const review of reviews) expect(review).not.toMatch(/review \d+ of \d+/);
    // The planner receives both refusals and both requests, not only the last one.
    for (const text of ['FIRST:', 'ASK-1:', 'SECOND:', 'ASK-2:']) expect(plans.at(-1)).toContain(text);
    // One standard, read by both sides.
    for (const review of reviews) {
      expect(review).toContain('A SUFFICIENT SUITE imports and calls the real application module');
      expect(review).toContain('BLOCKING SUITE DEFECTS, which refuse a plan in any review round');
    }
    expect(plans[0]).toContain('BLOCKING SUITE DEFECTS, which refuse a plan in any review round');
    expect(execute).toHaveBeenCalledOnce();
  });

  it('an unparseable plan reply between two reviews keeps the refusal history', async () => {
    const actors = atticaActors();
    const llm = new MockLlmClient();
    const reply = (value: unknown): LlmCompletionResponse =>
      ({ text: typeof value === 'string' ? value : JSON.stringify(value), stopReason: 'end_turn', usage: { inputTokens: 1, outputTokens: 1 } });
    let planCalls = 0;
    let reviewCalls = 0;
    const route = (req: LlmCompletionRequest): LlmCompletionResponse => {
      if (req.role === 'prefilter') return reply({ kind: 'reuse', target: actors.browserCell, confidence: 'high', reasoning: 'fits' });
      if (req.role === 'plan') {
        planCalls++;
        return planCalls === 2 ? reply('not a plan at all') : reply([{ strategy: 'reuse', target: actors.browserCell, reasoning: 'fits' }, atticaPlan(actors)]);
      }
      if (req.role === 'validate-plan') {
        reviewCalls++;
        if (reviewCalls === 1) return reply({ approved: false, reasoning: 'ONLY: the runtime suite imports a helper.', modifications: { additionalContext: 'ASK: import the control server.' }, scope: 'ephemeral' });
        const encoded = /^PLAN: (.*)$/m.exec(req.userContent)?.[1];
        return reply(approve(JSON.parse(encoded!) as Plan));
      }
      throw new Error(`Unexpected ${req.role} call`);
    };
    for (let i = 0; i < 12; i++) llm.enqueue(route);
    const tissue = L3Atom.buildWithModel(actors.tissue, actors.registry, 'mock');
    const execute = vi.spyOn(tissue, 'execute').mockResolvedValue(result);

    await tissue.handle({ description: 'Migrate the retained Attica application to strict TypeScript' }, makeCtx({ llm }));

    const reviews = llm.calls.filter(call => call.role === 'validate-plan').map(call => call.userContent);
    const plans = llm.calls.filter(call => call.role === 'plan').map(call => call.userContent);
    expect(plans).toHaveLength(3);
    expect(reviews).toHaveLength(2);
    expect(reviews[1]).toContain('1. ONLY: the runtime suite imports a helper. Requested: ASK: import the control server.');
    expect(plans[2]).toContain('ONLY: the runtime suite imports a helper.');
    expect(plans[2]).toContain('ASK: import the control server.');
    expect(execute).toHaveBeenCalledOnce();
  });

  // On 2026-10-16 the shared validation prompt refused five one-subtask plans for
  // using "sequential" (each a full replan), although aggregate() returns the
  // single result unchanged in either mode. Offline replay of event 08792716:
  // refused under the old rule, approved 2/2 under this one.
  it('never asks a reviewer to refuse a one-subtask plan for its aggregation mode', () => {
    expect(VALIDATION_SYSTEM_PROMPT).not.toContain('only one subtask (use concat instead)');
    expect(VALIDATION_SYSTEM_PROMPT).toContain('A one-subtask plan runs identically in either mode: never');
  });

  it('caps each listed refusal and marks the cut; a first review carries no note', () => {
    expect(previousRefusalsNote([])).toBe('');
    const note = previousRefusalsNote(['x'.repeat(5000)]);
    expect(note).toContain('[truncated]');
    expect(note.length).toBeLessThan(2000);
    expect(refusalWithRequests({ reasoning: 'R', modifications: { additionalContext: 'R' } })).toBe('R');
    expect(refusalWithRequests({ reasoning: 'R', modifications: { additionalContext: ' A ' } })).toBe('R Requested: A');
    expect(refusalWithRequests({ reasoning: 'R' })).toBe('R');
  });
});

// Design M4 stage A (records/designs/replan-loop-2026-10-23.md): behind
// ATOMA_REVIEW_REPAIR the ROOT review repairs what it can state without writing
// a suite, in the approval itself, instead of refusing for a top-tier replan
// (run b920faf6's post-approval fan-out cycles, about 3.1 minutes each).
describe('repair-not-refuse at the root review (ATOMA_REVIEW_REPAIR)', () => {
  const savedFlag = process.env['ATOMA_REVIEW_REPAIR'];
  beforeEach(() => { process.env['ATOMA_REVIEW_REPAIR'] = '1'; });
  afterEach(() => {
    if (savedFlag === undefined) delete process.env['ATOMA_REVIEW_REPAIR'];
    else process.env['ATOMA_REVIEW_REPAIR'] = savedFlag;
    vi.restoreAllMocks();
  });

  const ADD = "import { test, expect } from 'vitest';\nimport { add } from './add.ts';\ntest('adds', () => {\n  expect(add(2, 3)).toBe(5);\n  expect(add(-2, 1)).toBe(-1);\n});";
  const SUB = "import { test, expect } from 'vitest';\nimport { sub } from './sub.ts';\ntest('subtracts', () => {\n  expect(sub(5, 3)).toBe(2);\n  expect(sub(1, 2)).toBe(-1);\n});";
  const addSuite = { requirement: 'signed addition', cwd: '.', source: ADD };
  const subSuite = { requirement: 'signed subtraction', cwd: '.', source: SUB };

  const strategy = (target: string) => ({ strategy: 'reuse', target, reasoning: 'Existing module author' });
  /** Two independent modules the planner wrongly chained, in parallel mode or in sequence. */
  const twoModules = (child: string, mode: 'concat' | 'sequential' = 'concat') => ({
    reasoning: 'Two modules',
    delivery: 'files',
    subtasks: [
      { description: 'Implement signed addition', preferredChild: child, outputs: ['add.ts'], acceptanceTests: addSuite },
      { description: 'Implement signed subtraction', preferredChild: child, outputs: ['sub.ts'], acceptanceTests: subSuite, dependsOn: [0] },
    ],
    aggregation: { mode },
    expectedOutput: 'add.ts and sub.ts',
  });
  const reply = (target: string, plan: unknown): string => JSON.stringify([strategy(target), plan]);
  const classified = (count: number, independentWork: boolean) => ({
    subtasks: Array.from({ length: count }, (_, index) => ({ index, kind: 'vitest' as const, reason: 'actual assigned scope' })),
    integration: { kind: 'other' as const, reason: 'no interacting modules' },
    independentWork,
    parallelReason: 'addition and subtraction share nothing',
  });
  const approve = (count: number, independentWork: boolean, deltas?: unknown[]) => JSON.stringify({
    approved: true, reasoning: 'scope reviewed', delegationReview: classified(count, independentWork), ...(deltas ? { planRepair: { deltas } } : {}),
  });
  const respond = (text: string): LlmCompletionResponse => ({ text, stopReason: 'end_turn', usage: { inputTokens: 10, outputTokens: 10 } });

  function routed(plans: string[], reviews: string[]): MockLlmClient {
    const llm = new MockLlmClient();
    const route = (req: LlmCompletionRequest): LlmCompletionResponse => {
      if (req.role === 'prefilter') return respond(JSON.stringify({ kind: 'escalate', reasoning: 'plan it' }));
      const next = req.role === 'plan' ? plans.shift() : req.role === 'validate-plan' ? reviews.shift() : undefined;
      if (next === undefined) throw new Error(`Unexpected ${req.role} call`);
      return respond(next);
    };
    for (let i = 0; i < 40; i++) llm.enqueue(route);
    return llm;
  }

  function cellActors() {
    const db = openDb(':memory:');
    databases.push(db);
    const registry = new AtomRegistry(db);
    const seed = { description: 'module author', systemPrompt: 'delegate', tools: [], params: {}, createdBy: 'test' };
    const tissue = registry.create(3, seed);
    const cell = registry.create(2, seed);
    return { tissue: L3Atom.buildWithModel(tissue, registry, 'mock'), cellName: cell.name };
  }

  /** A workspace listing that holds nothing yet: every import resolves only through a declared output. */
  const emptyWorkspace: ToolExecutor = {
    has: (name) => name === 'list_files',
    execute: async (name) => name === 'list_files' ? { entries: [] } : {},
  };

  it('(a) executes the plan an approving review repaired, traced, after one plan call and one review', async () => {
    const { tissue, cellName } = cellActors();
    const unchain = [{ kind: 'dependsOn.set', target: 1, dependsOn: [] }];
    const ctx = { ...makeCtx({ llm: routed([reply(cellName, twoModules(cellName))], [approve(2, true, unchain)]) }), tools: emptyWorkspace };
    const execute = vi.spyOn(tissue, 'execute').mockResolvedValue(result);

    const delivered = await tissue.handle({ description: 'Implement signed addition and subtraction' }, ctx);

    expect(ctx.llm.calls.filter(call => call.role === 'plan')).toHaveLength(1);
    const reviews = ctx.llm.calls.filter(call => call.role === 'validate-plan');
    expect(reviews).toHaveLength(1);
    expect(reviews[0]?.userContent).toContain('"planRepair"');
    expect(reviews[0]?.userContent).toContain('"refusalKind"');
    const executed = execute.mock.calls[0]?.[1] as Plan;
    expect(executed.subtasks[1]?.dependsOn).toBeUndefined();
    // Suite bytes are the planner's own; without the repair the fan-out would have refused.
    expect(executed.subtasks.map(subtask => subtask.acceptanceTests?.source)).toEqual([ADD, SUB]);
    expect(enforceDelegationReview(planSchema.parse(twoModules(cellName)), approve(2, true), false)).toMatchObject({ delegationRefusal: 'fan-out' });
    expect(delivered.trace.slice(0, 2).map(entry => entry.kind)).toEqual(['plan-repaired', 'plan']);
    expect(delivered.trace[0]?.payload).toEqual({ deltas: unchain, from: 0 });
    expect(delivered.trace[1]?.payload).toEqual({ repaired: true, plan: executed });
  });

  /** Subtraction built on addition: its suite imports both modules, so it must wait for the addition. */
  const SUB_ON_ADD = "import { test, expect } from 'vitest';\nimport { add } from './add.ts';\nimport { sub } from './sub.ts';\ntest('subtracts', () => {\n  expect(sub(5, 3)).toBe(2);\n  expect(sub(add(1, 1), 2)).toBe(0);\n});";

  it('(b) refuses a repair that leaves a suite import unresolved, and the planner hears it on its retained plan', async () => {
    const { tissue, cellName } = cellActors();
    // The review drops the dependency the subtraction suite needs: add.ts is then written concurrently.
    const unchain = [{ kind: 'dependsOn.set', target: 1, dependsOn: [] }];
    const chained = { ...twoModules(cellName), subtasks: [twoModules(cellName).subtasks[0], { ...twoModules(cellName).subtasks[1], acceptanceTests: { ...subSuite, source: SUB_ON_ADD } }] };
    const ctx = { ...makeCtx({ llm: routed([reply(cellName, chained), reply(cellName, chained)],
      [approve(2, false, unchain), approve(2, false)]) }), tools: emptyWorkspace };
    const execute = vi.spyOn(tissue, 'execute').mockResolvedValue(result);

    await tissue.handle({ description: 'Implement signed addition and subtraction' }, ctx);

    const plans = ctx.llm.calls.filter(call => call.role === 'plan');
    expect(plans).toHaveLength(2);
    expect(plans[1]?.userContent).toContain("The host refused the review's planRepair: a suite import of the repaired plan does not resolve");
    expect(plans[1]?.userContent).toContain('./add.ts: declared only by a subtask this suite does not wait for');
    expect(plans[1]?.userContent).toContain('"kind":"dependsOn.set"');
    // The refused plan is retained for the planner's deltas.
    expect(plans[1]?.userContent).toContain('PREVIOUS PLAN (digest ');
    // The next review reads the host's refusal of the previous repair.
    const reviews = ctx.llm.calls.filter(call => call.role === 'validate-plan');
    expect(reviews).toHaveLength(2);
    expect(reviews[1]?.userContent).toContain("The host refused the review's planRepair");
    expect((execute.mock.calls[0]?.[1] as Plan).subtasks[1]?.dependsOn).toEqual([0]);
  });

  it('accepts a repair on a plan whose untouched suite imports what is absent: the review already read that fact', async () => {
    const { tissue, cellName } = cellActors();
    const ABSENT = ADD.replace("import { add } from './add.ts';", "import { add } from './add.ts';\nimport { fixture } from './fixtures/absent.ts';");
    const unchain = [{ kind: 'dependsOn.set', target: 1, dependsOn: [] }];
    const absent = { ...twoModules(cellName), subtasks: [{ ...twoModules(cellName).subtasks[0], acceptanceTests: { ...addSuite, source: ABSENT } }, twoModules(cellName).subtasks[1]] };
    const ctx = { ...makeCtx({ llm: routed([reply(cellName, absent)], [approve(2, true, unchain)]) }), tools: emptyWorkspace };
    const execute = vi.spyOn(tissue, 'execute').mockResolvedValue(result);

    await tissue.handle({ description: 'Implement signed addition and subtraction' }, ctx);

    const reviews = ctx.llm.calls.filter(call => call.role === 'validate-plan');
    expect(reviews[0]?.userContent).toContain('./fixtures/absent.ts → not present now, and no subtask declares it');
    expect(ctx.llm.calls.filter(call => call.role === 'plan')).toHaveLength(1);
    expect((execute.mock.calls[0]?.[1] as Plan).subtasks[1]?.dependsOn).toBeUndefined();
  });

  it.each([
    ['dependsOn.set', 'concat', [0], [{ kind: 'dependsOn.set', target: 1, dependsOn: [] }]],
    ['aggregation.set', 'sequential', undefined, [{ kind: 'aggregation.set', aggregation: { mode: 'concat' } }]],
  ] as const)('refuses a %s repair that introduces a parallel output collision, quoting the deltas', async (_kind, mode, dependsOn, deltas) => {
    const { tissue, cellName } = cellActors();
    const shared = (plan: ReturnType<typeof twoModules>) => ({ ...plan, subtasks: plan.subtasks.map(({ dependsOn: _d, ...subtask }, index) => ({
      ...subtask, outputs: [...subtask.outputs, 'index.ts'], ...(index === 1 && dependsOn ? { dependsOn } : {}),
    })) });
    const proposed = shared(twoModules(cellName, mode));
    const ctx = { ...makeCtx({ llm: routed([reply(cellName, proposed), reply(cellName, proposed)],
      [approve(2, false, [...deltas]), approve(2, false)]) }), tools: emptyWorkspace };
    const execute = vi.spyOn(tissue, 'execute').mockResolvedValue(result);

    await tissue.handle({ description: 'Implement signed addition and subtraction' }, ctx);

    const plans = ctx.llm.calls.filter(call => call.role === 'plan');
    expect(plans).toHaveLength(2);
    expect(plans[1]?.userContent).toContain("The host refused the review's planRepair: the repaired plan runs parallel phases that declare the same outputs: index.ts.");
    expect(plans[1]?.userContent).toContain(JSON.stringify(deltas));
    expect((execute.mock.calls[0]?.[1] as Plan).aggregation.mode).toBe(mode);
  });

  it('(c) reads a refusal without its refusalKind as the plan\'s, never as a reviewer fault, and the verdict says so', async () => {
    const { tissue, cellName } = cellActors();
    const refusal = JSON.stringify({ approved: false, reasoning: 'GAP: no negative case for subtraction.', scope: 'ephemeral',
      modifications: { additionalContext: 'Assert sub(1, 2) is -1.' } });
    const unchained = { ...twoModules(cellName), subtasks: twoModules(cellName).subtasks.map(({ dependsOn: _d, ...subtask }) => subtask) };
    const ctx = makeCtx({ llm: routed([reply(cellName, unchained), reply(cellName, unchained)], [refusal, approve(2, true)]) });
    vi.spyOn(tissue, 'execute').mockResolvedValue(result);

    await tissue.handle({ description: 'Implement signed addition and subtraction' }, ctx);

    // A replan, then a review on the root's own model and parameters: no re-review of the same plan on the validation model.
    expect(ctx.llm.calls.filter(call => call.role === 'plan')).toHaveLength(2);
    const reviews = ctx.llm.calls.filter(call => call.role === 'validate-plan');
    expect(reviews.map(call => [call.model, call.params])).toEqual([[modelForTier(2), ROOT_DELEGATION_REVIEW_PARAMS], [modelForTier(2), ROOT_DELEGATION_REVIEW_PARAMS]]);
    // The production verdict: stamped the plan's, its named kind kept; without `repairs`, neither.
    const plan = planSchema.parse(unchained);
    const verdictOf = async (text: string, repairs: boolean) => {
      const review = makeCtx();
      review.llm.enqueueText(text);
      return llmVerdict({ ctx: review, model: 'mock', supervisorName: tissue.name, supervisorTier: 3, subject: 'PLAN', child: tissue,
        task: { description: 'Implement signed addition and subtraction' }, payload: plan,
        delegationContract: { plan, allowDiscovery: false, ...(repairs ? { repairs: true } : {}) } });
    };
    const plain = await verdictOf(refusal, true);
    expect(plain).toMatchObject({ approved: false, delegationRefusal: 'plan' });
    expect(plain.approved === false && 'refusalKind' in plain).toBe(false);
    expect(await verdictOf(JSON.stringify({ ...JSON.parse(refusal), refusalKind: 'coverage' }), true))
      .toMatchObject({ approved: false, delegationRefusal: 'plan', refusalKind: 'coverage' });
    // An unknown kind reads as none, never as an unparseable verdict.
    const unknownKind = parseVerdict(JSON.stringify({ ...JSON.parse(refusal), refusalKind: 'fan-out' }));
    expect(unknownKind.approved === false ? unknownKind.refusalKind : 'approved').toBeUndefined();
    const ordinary = await verdictOf(JSON.stringify({ ...JSON.parse(refusal), refusalKind: 'coverage' }), false);
    expect(ordinary.approved === false ? [ordinary.delegationRefusal, ordinary.refusalKind] : 'approved').toEqual([undefined, undefined]);
  });

  it('(d) amends only the remaining phases of a resumed plan, and its recorded approval binds the amended plan alone', async () => {
    const { tissue } = actors();
    const task: Task = { description: 'Implement signed addition', inputs: { a: 1 },
      criteria: [{ id: 'c1', behaviour: 'signed sums are correct', source: 'user' }] };
    const saved = planSchema.parse({ ...makePlan({ subtasks: [
      { description: 'Write the shared types', outputs: ['types.ts'] },
      { description: 'Write the fixtures', outputs: ['fixtures.ts'] },
      { description: 'Implement signed addition', outputs: ['add.ts'], acceptanceTests: addSuite },
    ] }), aggregation: { mode: 'sequential' } });
    const done: Result = { ...result, summary: 'phase done' };
    const resuming = (plan: Plan, approval: RootDelegationApproval | undefined) => {
      const planned = vi.fn<RootPhaseCheckpoint['planned']>();
      const ctx = { ...makeCtx(), rootCheckpoint: {
        restore: () => ({ plan: JSON.parse(JSON.stringify(plan)), strategy: { strategy: 'reuse', target: 'cell', reasoning: 'r' }, plannedPhases: 3, inputs: task.inputs, approval }),
        completed: [done, done], planned, beforePhase: vi.fn(), afterPhase: vi.fn(async () => {}), finalizing: vi.fn(),
      } };
      return { ctx, planned };
    };
    // Recorded under another model: the remaining phase is reviewed again, and repaired.
    const stale = { digest: 'f'.repeat(64), from: 2, review: classified(1, false) };
    const first = resuming(saved, stale);
    first.ctx.llm.enqueueText(approve(1, false, [{ kind: 'criteria.assign', target: 0, criteria: ['c1'] }]));
    const execute = vi.spyOn(tissue, 'execute').mockResolvedValue(result);
    await tissue.handle(task, first.ctx);

    const amended = execute.mock.calls[0]?.[1] as Plan;
    expect(JSON.stringify(amended.subtasks.slice(0, 2))).toBe(JSON.stringify(saved.subtasks.slice(0, 2)));
    expect(amended.subtasks[2]).toEqual({ ...saved.subtasks[2], criteria: ['c1'] });
    const recorded = first.planned.mock.calls[0]?.[4];
    expect(recorded?.from).toBe(2);
    expect(first.planned.mock.calls[0]?.[1]).toEqual(amended);

    // Resumed again: the amended plan runs on its recorded approval without a model; the unamended one is reviewed.
    const again = resuming(amended, recorded);
    await tissue.handle(task, again.ctx);
    expect(again.ctx.llm.calls).toHaveLength(0);
    const unamended = resuming(saved, recorded);
    unamended.ctx.llm.enqueueText(approve(1, false));
    await tissue.handle(task, unamended.ctx);
    expect(unamended.ctx.llm.calls.filter(call => call.role === 'validate-plan')).toHaveLength(1);
  });

  it('(e) reads a reviewer suite.replace, a split, or criteria named by text as a reviewer fault whose re-review hears why, never amended', async () => {
    const unchained = { ...twoModules('Urea'), subtasks: twoModules('Urea').subtasks.map(({ dependsOn: _d, ...subtask }) => subtask) };
    const replace = [{ kind: 'suite.replace', target: 1, source: `${SUB}\n// one more case` }];
    expect(reviewerPlanDeltaSchema.safeParse(replace[0]).success).toBe(false);
    // A split is the planner's, never the reviewer's: its parts would run whole sibling suites and share outputs.
    expect(reviewerPlanDeltaSchema.safeParse({ kind: 'suite.split', target: 0, into: [
      { description: 'a', suiteFrom: 0 }, { description: 'b', suiteFrom: 0 },
    ] }).success).toBe(false);
    const plan = planSchema.parse(unchained);
    expect(parseRepairingReview(plan, approve(2, true, replace), [])).toMatchObject({ delegationRefusal: 'reviewer', refusedRepair: 'unreadable' });
    // Criteria are named by id, and only by an id of the reviewed task.
    const byText = [{ kind: 'criteria.assign', target: 0, criteria: ['signed sums are correct'] }];
    expect(parseRepairingReview(plan, approve(2, true, byText), ['c1'])).toMatchObject({ delegationRefusal: 'reviewer', refusedRepair: 'unreadable' });
    expect(parseRepairingReview(plan, approve(2, true, [{ ...byText[0], criteria: ['c1'] }]), ['c1'])).toMatchObject({ repair: { deltas: [{ criteria: ['c1'] }] } });

    for (const deltas of [replace, byText]) {
      const { tissue, cellName } = cellActors();
      const proposed = { ...unchained, subtasks: unchained.subtasks.map(subtask => ({ ...subtask, preferredChild: cellName })) };
      const ctx = makeCtx({ llm: routed([reply(cellName, proposed)], [approve(2, true, deltas), approve(2, true)]) });
      const execute = vi.spyOn(tissue, 'execute').mockResolvedValue(result);
      const delivered = await tissue.handle({ description: 'Implement signed addition and subtraction',
        criteria: [{ id: 'c1', behaviour: 'signed sums are correct', source: 'user' }] }, ctx);

      expect(ctx.llm.calls.filter(call => call.role === 'plan')).toHaveLength(1);
      const reviews = ctx.llm.calls.filter(call => call.role === 'validate-plan');
      expect(reviews).toHaveLength(2);
      expect(reviews[1]?.params).toEqual(VALIDATION_PARAMS);
      // One note names a fault: the repair's own, never the classification's beside it.
      expect(reviews[1]?.userContent).not.toContain('AN EARLIER REVIEW OF THIS SAME PLAN');
      expect(reviews[0]?.userContent).not.toContain('YOUR EARLIER planRepair');
      expect(reviews[1]?.userContent).toContain('YOUR EARLIER planRepair OF THIS SAME PLAN COULD NOT BE APPLIED');
      expect(reviews[1]?.userContent).toContain(deltas === byText ? 'not an id of this task\'s acceptance criteria (c1)' : 'planRepair.deltas.0.kind: Invalid discriminator value');
      expect((execute.mock.calls[0]?.[1] as Plan).subtasks[1]?.acceptanceTests?.source).toBe(SUB);
      expect((execute.mock.calls[0]?.[1] as Plan).subtasks[0]?.criteria).toBeUndefined();
      expect(delivered.trace.some(entry => entry.kind === 'plan-repaired')).toBe(false);
      vi.restoreAllMocks();
    }
  });

  it('never drops a planRepair the reply carries outside the classified object: the same plan is reviewed again', async () => {
    const { tissue, cellName } = cellActors();
    const unchained = { ...twoModules(cellName), subtasks: twoModules(cellName).subtasks.map(({ dependsOn: _d, ...subtask }) => subtask) };
    // Nested in the classification, the schema would strip it and the approval would run the unrepaired plan.
    const misplaced = JSON.stringify({ approved: true, reasoning: 'scope reviewed',
      delegationReview: { ...classified(2, true), planRepair: { deltas: [{ kind: 'obligation.add', target: 0, obligation: 'dom-interaction' }] } } });
    const ctx = makeCtx({ llm: routed([reply(cellName, unchained)], [misplaced, approve(2, true)]) });
    const execute = vi.spyOn(tissue, 'execute').mockResolvedValue(result);

    await tissue.handle({ description: 'Implement signed addition and subtraction' }, ctx);

    const reviews = ctx.llm.calls.filter(call => call.role === 'validate-plan');
    expect(reviews).toHaveLength(2);
    expect(reviews[1]?.userContent).toContain('a planRepair outside the approval object that holds delegationReview');
    expect(execute).toHaveBeenCalledOnce();
  });

  /** One tested module: nothing to fan out, as run 6fe2d326's Protoplast plan (3b42a7fe). */
  const oneModule = (child: string) => ({
    reasoning: 'One module', delivery: 'files',
    subtasks: [{ description: 'Implement signed addition', preferredChild: child, outputs: ['add.ts'], acceptanceTests: addSuite }],
    aggregation: { mode: 'sequential' }, expectedOutput: 'add.ts',
  });
  const CHALLENGE = 'YOUR EARLIER APPROVAL OF THIS SAME PLAN SET independentWork true, BUT THE PLAN HAS NO PARALLEL BRANCHES';

  it('sends an approval\'s own fan-out contradiction back to the reviewer, and executes the plan it reclassifies (run 6fe2d326, 3b42a7fe)', async () => {
    const { tissue, cellName } = cellActors();
    const ctx = makeCtx({ llm: routed([reply(cellName, oneModule(cellName))], [approve(1, true), approve(1, false)]) });
    const execute = vi.spyOn(tissue, 'execute').mockResolvedValue(result);

    await tissue.handle({ description: 'Implement signed addition' }, ctx);

    // No replan: the same plan reviewed again, on the reviewer-fault path, hearing the host's finding.
    expect(ctx.llm.calls.filter(call => call.role === 'plan')).toHaveLength(1);
    const reviews = ctx.llm.calls.filter(call => call.role === 'validate-plan');
    expect(reviews).toHaveLength(2);
    expect(reviews[0]?.userContent).not.toContain(CHALLENGE);
    expect(reviews[1]?.userContent).toContain(`${CHALLENGE}; the host found: Independent work must have parallel child branches with real dependencies: addition and subtraction share nothing`);
    // A fan-out contradiction is a fault the host states: the dearer review model of the suite's pins reads again itself.
    expect(reviews.map(call => [call.model, call.params])).toEqual([[modelForTier(2), ROOT_DELEGATION_REVIEW_PARAMS], [modelForTier(2), ROOT_DELEGATION_REVIEW_PARAMS]]);
    expect(reviews[1]?.userContent).not.toContain('AN EARLIER REVIEW OF THIS SAME PLAN');
    expect(execute.mock.calls[0]?.[1]).toEqual(planSchema.parse(oneModule(cellName)));
  });

  it('refuses a fan-out the re-review confirms, and refuses the same plan again at once, without a second challenge', async () => {
    const { tissue, cellName } = cellActors();
    const plan = reply(cellName, oneModule(cellName));
    const ctx = makeCtx({ llm: routed([plan, plan, plan], [approve(1, true), approve(1, true), approve(1, true), approve(1, false)]) });
    const execute = vi.spyOn(tissue, 'execute').mockResolvedValue(result);

    await tissue.handle({ description: 'Implement signed addition' }, ctx);

    const plans = ctx.llm.calls.filter(call => call.role === 'plan');
    expect(plans).toHaveLength(3);
    expect(plans[1]?.userContent).toContain('Delegation contract rejected before execution: Independent work must have parallel child branches');
    const reviews = ctx.llm.calls.filter(call => call.role === 'validate-plan');
    expect(reviews).toHaveLength(4);
    expect(reviews.map(call => call.userContent.includes(CHALLENGE))).toEqual([false, true, false, false]);
    expect(execute).toHaveBeenCalledOnce();
  });

  it('ends a resumed root\'s fan-out at once, as before: its checkpoints are sequential', async () => {
    const { tissue } = actors();
    const saved = planSchema.parse({ ...makePlan({ subtasks: [
      { description: 'Write the shared types', outputs: ['types.ts'] },
      { description: 'Implement signed addition', outputs: ['add.ts'], acceptanceTests: addSuite },
    ] }), aggregation: { mode: 'sequential' } });
    const ctx = { ...makeCtx(), rootCheckpoint: {
      restore: () => ({ plan: JSON.parse(JSON.stringify(saved)), strategy: { strategy: 'reuse', target: 'cell', reasoning: 'r' }, plannedPhases: 2, inputs: undefined, approval: undefined }),
      completed: [{ ...result, summary: 'phase done' }], planned: vi.fn(), beforePhase: vi.fn(), afterPhase: vi.fn(async () => {}), finalizing: vi.fn(),
    } };
    ctx.llm.enqueueText(approve(1, true));

    await expect(tissue.handle({ description: 'Implement signed addition' }, ctx)).rejects.toThrow('remaining work must fan out');
    expect(ctx.llm.calls.filter(call => call.role === 'validate-plan')).toHaveLength(1);
  });

  it('leaves the request, an approval\'s repair and the digest exactly as today with the flag off', async () => {
    delete process.env['ATOMA_REVIEW_REPAIR'];
    expect(delegationReviewRequest(false)).toBe(DELEGATION_REVIEW_REQUEST);
    expect(delegationReviewRequest(true)).not.toBe(DELEGATION_REVIEW_REQUEST);
    expect(delegationReviewRequest(true)).toContain('You never write, edit or split a suite, nor write an expect( line');
    const { tissue, cellName } = cellActors();
    const unchain = [{ kind: 'dependsOn.set', target: 1, dependsOn: [] }];
    const ctx = makeCtx({ llm: routed([reply(cellName, twoModules(cellName, 'sequential'))], [approve(2, false, unchain)]) });
    const execute = vi.spyOn(tissue, 'execute').mockResolvedValue(result);
    const delivered = await tissue.handle({ description: 'Implement signed addition and subtraction' }, ctx);
    const review = ctx.llm.calls.find(call => call.role === 'validate-plan');
    expect(review?.userContent).toContain(DELEGATION_REVIEW_REQUEST);
    expect(review?.userContent).not.toContain('planRepair');
    // Ignored: the plan executes as the planner wrote it.
    expect((execute.mock.calls[0]?.[1] as Plan).subtasks[1]?.dependsOn).toEqual([0]);
    expect(delivered.trace).toEqual([]);
  });
});
