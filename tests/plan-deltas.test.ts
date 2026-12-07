import { createHash } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AtomRegistry } from '../src/registry/atomRegistry.js';
import { openDb } from '../src/registry/db.js';
import { L3Atom, ROOT_PLAN_ATTEMPTS } from '../src/atoms/L3Atom.js';
import { L2Atom } from '../src/atoms/L2Atom.js';
import { applyPlanDeltas, parsePlanPair, l2StrategySchema, planSchema, type PlanDelta } from '../src/atoms/json.js';
import { planBase } from '../src/core/atom.js';
import { superviseLoop, type SupervisionHooks } from '../src/core/supervisor.js';
import { PlanParseError } from '../src/core/errors.js';
import { MockLlmClient } from '../src/core/llm.js';
import { closeStoreHandles } from '../src/core/stores.js';
import type { LlmCompletionRequest, LlmCompletionResponse, Plan, Result, Task } from '../src/core/types.js';
import { makeCtx } from './helpers.js';
import { PARENT_TEST_AUTHORED_SOURCE_MAX_CHARS } from '../src/contracts/parentTests.js';
import { PREVIOUS_PLAN_MAX_CHARS, previousPlanLines } from '../src/atoms/taskContext.js';
import { LITERAL_CONTRACT_MARKER, SHARED_CONTRACT_BLOCK_REFERENCE, hostLiteralContractBlock, preservePlanLiteralContracts, stripLiteralContractBlock } from '../src/atoms/prompts.js';

// M3 of records/designs/replan-loop-2026-10-23.md: behind ATOMA_REVIEW_REPAIR a
// planner may answer a refusal with typed deltas on its retained refused plan.

const databases: ReturnType<typeof openDb>[] = [];
const savedFlag = process.env['ATOMA_REVIEW_REPAIR'];

beforeEach(() => {
  process.env['ATOMA_REVIEW_REPAIR'] = '1';
});

afterEach(() => {
  if (savedFlag === undefined) delete process.env['ATOMA_REVIEW_REPAIR'];
  else process.env['ATOMA_REVIEW_REPAIR'] = savedFlag;
  for (const db of databases.splice(0)) db.close();
  closeStoreHandles();
  vi.restoreAllMocks();
});

function actors() {
  const db = openDb(':memory:');
  databases.push(db);
  const registry = new AtomRegistry(db);
  const seed = { description: 'module author', systemPrompt: 'delegate', tools: [], params: {}, createdBy: 'test' };
  const tissue = registry.create(3, seed);
  const cell = registry.create(2, seed);
  return {
    tissue: L3Atom.buildWithModel(tissue, registry, 'mock'),
    cell: L2Atom.fromType(registry.getByName(cell.name)!, registry),
    cellName: cell.name,
  };
}

// Bytes a re-serialization would be likeliest to touch: an escaped class, a
// CRLF, a tab and a non-ASCII character.
const SOURCE = "import { test, expect } from 'vitest';\r\nimport { add } from './add.ts';\ntest('adds digits', () => {\n\texpect(String(add(2, 3))).toMatch(/\\d+/);\n  expect(add(-2, 1)).toBe(-1); // signé\n});";
const NEGATIVE = "import { test, expect } from 'vitest';\nimport { add } from './add.ts';\ntest('rejects text', () => {\n  expect(() => add('2' as never, 3)).toThrow(TypeError);\n  expect(add(0, 0)).toBe(0);\n});";
const sizedSource = (size: number): string => `${NEGATIVE}\n//${'x'.repeat(size - NEGATIVE.length - 3)}`;
const suite = { requirement: 'signed addition', cwd: '.', source: SOURCE };

const strategy = (target: string) => ({ strategy: 'reuse', target, reasoning: 'Existing module author' });
const rawPlan = (child: string) => ({
  reasoning: 'One tested module',
  delivery: 'files',
  subtasks: [{ description: 'Implement signed addition', preferredChild: child, outputs: ['add.ts'], acceptanceTests: suite }],
  aggregation: { mode: 'sequential' },
  expectedOutput: 'add.ts',
});
const reply = (target: string, second: unknown): string => JSON.stringify([strategy(target), second]);
const refusal = JSON.stringify({ approved: false, reasoning: 'GAP: no case rejects a non-number operand.', scope: 'ephemeral',
  modifications: { additionalContext: 'Add a negative case for a text operand.' } });
const approval = (count: number) => JSON.stringify({
  approved: true,
  reasoning: 'scope reviewed',
  delegationReview: {
    subtasks: Array.from({ length: count }, (_, index) => ({ index, kind: 'vitest', reason: 'actual assigned scope' })),
    integration: { kind: 'other', reason: 'integration scope' },
    independentWork: false,
    parallelReason: 'actual dependency analysis',
  },
});
const replaceSuite: PlanDelta[] = [{ kind: 'suite.replace', target: 0, source: NEGATIVE }];
const digestIn = (prompt: string): string => /PREVIOUS PLAN \(digest ([0-9a-f]{64});/.exec(prompt)?.[1] ?? 'missing';
const response = (text: string): LlmCompletionResponse => ({ text, stopReason: 'end_turn', usage: { inputTokens: 10, outputTokens: 10 } });

/** Routes the real L3.plan and the root review; a plan entry may read the prompt it answers. */
function routedLlm(plans: (string | ((prompt: string) => string))[], reviews: string[]): MockLlmClient {
  const llm = new MockLlmClient();
  const route = (req: LlmCompletionRequest): LlmCompletionResponse => {
    if (req.role === 'plan') {
      const next = plans.shift();
      if (next === undefined) throw new Error('Unexpected plan call');
      return response(typeof next === 'string' ? next : next(req.userContent));
    }
    if (req.role === 'validate-plan') {
      const next = reviews.shift();
      if (next === undefined) throw new Error('Unexpected review call');
      return response(next);
    }
    if (req.role === 'prefilter') return response(JSON.stringify({ kind: 'escalate', reasoning: 'plan it' }));
    throw new Error(`Unexpected ${req.role} call`);
  };
  for (let i = 0; i < 40; i++) llm.enqueue(route);
  return llm;
}

const delivered: Result = { output: { exports: ['add(a,b)'] }, summary: 'Observed add export', trace: [], producedBy: { name: 'cell', tier: 2, viaFallback: false } };

describe('applyPlanDeltas', () => {
  const base = planSchema.parse({
    reasoning: 'two branches and a report',
    subtasks: [
      { description: 'Implement add', preferredChild: 'Urea', executionMode: 'tools', outputs: ['add.ts'], inputs: { note: 'kept' },
        proofObligations: ['dom-interaction'], criteria: ['c1'], acceptanceTests: suite },
      { description: 'Implement sub', preferredChild: 'Urea', outputs: ['sub.ts'], acceptanceTests: { ...suite, requirement: 'subtraction' } },
      { description: 'Report', dependsOn: [0, 1] },
    ],
    aggregation: { mode: 'concat' },
    acceptanceTests: { requirement: 'integration', cwd: '.', source: SOURCE },
    expectedOutput: 'add.ts and sub.ts',
  });

  it('never alters a suite source: kept suites are the base strings, a replacement is the delta\'s bytes', () => {
    const amended = applyPlanDeltas(base, [
      { kind: 'suite.replace', target: 1, source: NEGATIVE },
      { kind: 'dependsOn.set', target: 1, dependsOn: [0] },
      { kind: 'criteria.assign', target: 2, criteria: ['c2'] },
      { kind: 'aggregation.set', aggregation: { mode: 'sequential' } },
    ]);
    expect(amended.subtasks[0]?.acceptanceTests?.source).toBe(SOURCE);
    expect(amended.acceptanceTests?.source).toBe(SOURCE);
    expect(amended.subtasks[1]?.acceptanceTests).toEqual({ requirement: 'subtraction', cwd: '.', source: NEGATIVE });
    expect(amended.subtasks[1]?.dependsOn).toEqual([0]);
    expect(amended.subtasks[2]?.criteria).toEqual(['c2']);
    expect(amended.aggregation).toEqual({ mode: 'sequential' });
    // Pure: the base is untouched.
    expect(base.subtasks[1]?.acceptanceTests?.source).toBe(SOURCE);
    expect(base.subtasks[1]?.dependsOn).toBeUndefined();
  });

  it('gives each split part the target\'s routing, mode, outputs, inputs, obligations and criteria, and makes dependents wait for every part', () => {
    const amended = applyPlanDeltas(base, [{ kind: 'suite.split', target: 0, into: [
      { description: 'Implement add for integers', acceptanceTests: { ...suite, source: NEGATIVE } },
      { description: 'Implement add for decimals', acceptanceTests: suite, criteria: ['c3'] },
    ] }]);
    expect(amended.subtasks).toHaveLength(4);
    for (const part of amended.subtasks.slice(0, 2)) {
      expect(part).toMatchObject({ preferredChild: 'Urea', executionMode: 'tools', outputs: ['add.ts'], inputs: { note: 'kept' }, proofObligations: ['dom-interaction'] });
    }
    expect(amended.subtasks[0]?.criteria).toEqual(['c1']);
    expect(amended.subtasks[1]?.criteria).toEqual(['c3']);
    expect(amended.subtasks[0]?.acceptanceTests?.source).toBe(NEGATIVE);
    expect(amended.subtasks[1]?.acceptanceTests?.source).toBe(SOURCE);
    expect(amended.subtasks[2]?.description).toBe('Implement sub');
    expect(amended.subtasks[3]?.dependsOn).toEqual([0, 1, 2]);
  });

  it('refuses an index out of range, a dependency on a later subtask, and a suite added without its requirement', () => {
    const schema = (deltas: PlanDelta[]) => {
      try {
        applyPlanDeltas(base, deltas);
      } catch (error) {
        return error instanceof PlanParseError ? error.kind : 'other';
      }
      return 'applied';
    };
    expect(schema([{ kind: 'criteria.assign', target: 3, criteria: ['c1'] }])).toBe('schema');
    expect(schema([{ kind: 'dependsOn.set', target: 0, dependsOn: [2] }])).toBe('schema');
    expect(schema([{ kind: 'suite.replace', target: 2, source: NEGATIVE }])).toBe('schema');
    expect(schema([{ kind: 'suite.replace', target: 2, requirement: 'report check', source: NEGATIVE }])).toBe('applied');
  });
});

describe('previousPlanLines', () => {
  const withProse = (chars: number) => planBase(planSchema.parse({ ...rawPlan('Urea'), reasoning: 'r'.repeat(chars) }));
  const rendered = (base: ReturnType<typeof withProse>) => previousPlanLines(base)[2]!;

  it('shows a base of up to PREVIOUS_PLAN_MAX_CHARS whole, and cuts one beyond it there, saying so', () => {
    expect(PREVIOUS_PLAN_MAX_CHARS).toBe(16_000);
    const whole = rendered(withProse(13_711));
    expect(whole).not.toContain('[cut at');
    expect(whole.length).toBeGreaterThan(13_711);
    const cut = rendered(withProse(20_000));
    expect(cut).toContain('[cut at 16,000 characters; the host holds the whole plan]');
    expect(cut.indexOf(' [cut at')).toBe(PREVIOUS_PLAN_MAX_CHARS);
  });

  it('never cuts between the two halves of a surrogate pair', () => {
    const withEmoji = (pad: number) => planBase(planSchema.parse({ ...rawPlan('Urea'), reasoning: `${'r'.repeat(pad)}😀${'r'.repeat(20_000)}` }));
    const probe = JSON.stringify(withEmoji(PREVIOUS_PLAN_MAX_CHARS).plan).indexOf('😀');
    // The emoji's high half on the bound's last character.
    const base = withEmoji(PREVIOUS_PLAN_MAX_CHARS - (probe - (PREVIOUS_PLAN_MAX_CHARS - 1)));
    expect(JSON.stringify(base.plan).charCodeAt(PREVIOUS_PLAN_MAX_CHARS - 1)).toBe(0xd83d);
    const cut = rendered(base);
    expect(cut).toContain(' [cut at 16,000 characters');
    expect(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/.test(cut)).toBe(false);
  });

  // Run 9965c091: a six-subtask cell base carried the host's 1,644-character
  // block six times, 17,169 characters whole and still cut at 16,000.
  const clauses = `POST /add must reject {"a": "text"} with status 400. ${'Every operand must be a finite number. '.repeat(40)}`.trim();
  const cellTask = `Implement signed addition\n\n${LITERAL_CONTRACT_MARKER}\n${clauses}`;
  const cellBase = (count: number) => planBase(preservePlanLiteralContracts(planSchema.parse({
    ...rawPlan('Urea'),
    subtasks: Array.from({ length: count }, (_, n) => ({ description: `Phase ${n}: ${'implement the signed addition contract. '.repeat(30)}`,
      preferredChild: 'Urea', outputs: [`add${n}.ts`], acceptanceTests: suite, ...(n > 0 ? { dependsOn: [n - 1] } : {}) })),
  }), cellTask));

  it('gives the host\'s contract block once, a reference in each description, and leaves the digest alone', () => {
    const base = cellBase(6);
    const whole = JSON.stringify(base.plan).length;
    expect(whole).toBeGreaterThan(PREVIOUS_PLAN_MAX_CHARS);
    const lines = previousPlanLines(base, cellTask);
    const text = lines.join('\n');
    expect(text).not.toContain('[cut at');
    expect(text.split(LITERAL_CONTRACT_MARKER)).toHaveLength(2);
    expect(lines[2]!.split(SHARED_CONTRACT_BLOCK_REFERENCE)).toHaveLength(7);
    expect(lines[3]).toContain('ends the description of 6 subtasks above');
    expect(lines[4]).toBe(hostLiteralContractBlock(cellTask));
    expect(lines[1]).toContain(`digest ${base.digest};`);
  });

  it('shows the plan as stored when a description carries any other block, or the task yields none', () => {
    const base = cellBase(2);
    const differing = planBase({ ...base.plan, subtasks: base.plan.subtasks.map((subtask, n) => n === 1 ? { ...subtask, description: `${subtask.description} (amended)` } : subtask) });
    const twice = planBase({ ...base.plan, subtasks: base.plan.subtasks.map((subtask, n) => n === 1 ? { ...subtask, description: `${LITERAL_CONTRACT_MARKER} ${subtask.description}` } : subtask) });
    // The host's block once, at the end, but after a single newline: only the whole tail tells it apart.
    const oneNewline = planBase({ ...base.plan, subtasks: base.plan.subtasks.map((subtask, n) => n === 1
      ? { ...subtask, description: subtask.description.replace(`\n\n${LITERAL_CONTRACT_MARKER}`, `\n${LITERAL_CONTRACT_MARKER}`) } : subtask) });
    for (const [plan, task] of [[differing, cellTask], [twice, cellTask], [oneNewline, cellTask], [base, 'Implement signed addition']] as const) {
      const lines = previousPlanLines(plan, task);
      expect(lines[2]).not.toContain(SHARED_CONTRACT_BLOCK_REFERENCE);
      expect(lines[3]).toMatch(/^Reply with a whole plan OR planDeltas/);
    }
  });

  it('turns a copied reference back into the block, so a verbatim copy is the stored description', () => {
    const base = cellBase(2);
    const shown = JSON.parse(previousPlanLines(base, cellTask)[2]!) as Plan;
    const copied = { ...base.plan, subtasks: base.plan.subtasks.map((subtask, n) => ({ ...subtask, description: shown.subtasks[n]!.description })) };
    expect(copied.subtasks[0]!.description).toContain(SHARED_CONTRACT_BLOCK_REFERENCE);
    expect(preservePlanLiteralContracts(copied, cellTask)).toEqual(base.plan);
    // A copied reference is host text: dropped even where the task yields no block.
    expect(preservePlanLiteralContracts(copied, 'Implement signed addition').subtasks.map(subtask => subtask.description))
      .toEqual(base.plan.subtasks.map(subtask => subtask.description.slice(0, subtask.description.indexOf(`\n\n${LITERAL_CONTRACT_MARKER}`))));
    expect(stripLiteralContractBlock(base.plan.subtasks[0]!.description)).not.toContain(SHARED_CONTRACT_BLOCK_REFERENCE);
  });

  it('leaves a contract block that quotes the reference alone, so a second pass changes nothing', () => {
    const quoting = `Implement signed addition\n\n${LITERAL_CONTRACT_MARKER}\nPOST /add must reject {"a": "${SHARED_CONTRACT_BLOCK_REFERENCE}"} with status 400.`;
    const once = preservePlanLiteralContracts(planSchema.parse(rawPlan('Urea')), quoting);
    expect(once.subtasks[0]!.description).toContain(SHARED_CONTRACT_BLOCK_REFERENCE);
    expect(preservePlanLiteralContracts(once, quoting)).toEqual(once);
  });
});

describe('parsePlanPair with a retained base', () => {
  const base = planBase(planSchema.parse(rawPlan('Urea')));
  const deltaReply = (deltas: unknown, digest = base.digest) => reply('Urea', { planDeltas: { base: digest, deltas } });
  const kind = (text: string, context?: { base: typeof base }): string => {
    try {
      parsePlanPair(text, l2StrategySchema, 'end_turn', context);
    } catch (error) {
      return error instanceof PlanParseError ? error.kind : 'other';
    }
    return 'parsed';
  };

  it('reads deltas only against the base its caller retained', () => {
    expect(parsePlanPair(deltaReply(replaceSuite), l2StrategySchema, 'end_turn', { base }).plan)
      .toEqual(applyPlanDeltas(base.plan, replaceSuite));
    expect(kind(deltaReply(replaceSuite, 'f'.repeat(64)), { base })).toBe('schema');
    // No base, no deltas: the reply is no plan.
    expect(kind(deltaReply(replaceSuite))).toBe('schema');
  });

  it('reads an empty delta list as the base plan unchanged (run 6fe2d326, a4645ab9)', () => {
    expect(parsePlanPair(deltaReply([]), l2StrategySchema, 'end_turn', { base }).plan).toEqual(base.plan);
    expect(kind(deltaReply([], 'f'.repeat(64)), { base })).toBe('schema');
  });

  // The second object as runs ff9c2845, 1de566c8 and 522a8046 wrote it: deltas beside placeholder whole-plan fields.
  const placeholders = { reasoning: 'r', delivery: 'files', subtasks: [], aggregation: { mode: 'sequential' }, expectedOutput: 'unused-whole-plan-placeholder' };

  it('reads deltas beside placeholder whole-plan fields with empty subtasks as deltas', () => {
    expect(parsePlanPair(reply('Urea', { ...placeholders, planDeltas: { base: base.digest, deltas: replaceSuite } }),
      l2StrategySchema, 'end_turn', { base }).plan).toEqual(applyPlanDeltas(base.plan, replaceSuite));
    expect(parsePlanPair(reply('Urea', { ...placeholders, planDeltas: { base: base.digest, deltas: [] } }),
      l2StrategySchema, 'end_turn', { base }).plan).toEqual(base.plan);
    // A non-array `subtasks` would otherwise become a one-subtask plan of the placeholder `expectedOutput`.
    for (const subtasks of [null, 'none', {}]) {
      expect(parsePlanPair(reply('Urea', { ...placeholders, subtasks, planDeltas: { base: base.digest, deltas: replaceSuite } }),
        l2StrategySchema, 'end_turn', { base }).plan).toEqual(applyPlanDeltas(base.plan, replaceSuite));
    }
    // Still bound to the retained base, and still no plan without one.
    expect(kind(reply('Urea', { ...placeholders, planDeltas: { base: 'f'.repeat(64), deltas: replaceSuite } }), { base })).toBe('schema');
    expect(kind(reply('Urea', { ...placeholders, planDeltas: { base: base.digest, deltas: replaceSuite } }))).toBe('schema');
  });

  it('reads a reply carrying subtasks and deltas as the whole plan it writes', () => {
    const whole = rawPlan('Urea');
    const written = { ...whole, subtasks: [{ ...whole.subtasks[0], acceptanceTests: { ...suite, source: NEGATIVE } }] };
    expect(parsePlanPair(reply('Urea', { ...written, planDeltas: { base: base.digest, deltas: replaceSuite } }),
      l2StrategySchema, 'end_turn', { base }).plan).toEqual(planSchema.parse(written));
  });

  it('refuses a 12,001-character suite, in a delta reply and in a whole plan', () => {
    const long = `${NEGATIVE}\n//${'x'.repeat(12_001 - NEGATIVE.length - 3)}`;
    expect(long).toHaveLength(12_001);
    expect(kind(deltaReply([{ kind: 'suite.replace', target: 0, source: long }]), { base })).toBe('suite-size');
    expect(kind(deltaReply([{ kind: 'suite.split', target: 0, into: [
      { description: 'first branch', acceptanceTests: { ...suite, source: long } },
      { description: 'second branch', acceptanceTests: suite },
    ] }]), { base })).toBe('suite-size');
    const whole = rawPlan('Urea');
    expect(kind(reply('Urea', { ...whole, subtasks: [{ ...whole.subtasks[0], acceptanceTests: { ...suite, source: long } }] }), { base })).toBe('suite-size');
  });

  it.each([8_001, 8_871, PARENT_TEST_AUTHORED_SOURCE_MAX_CHARS])('accepts the same %i-character suite in a whole plan, replacement and split', size => {
    const source = sizedSource(size);
    const whole = rawPlan('Urea');
    const expected = parsePlanPair(reply('Urea', {
      ...whole,
      subtasks: [{ ...whole.subtasks[0], acceptanceTests: { ...suite, source } }],
    }), l2StrategySchema, 'end_turn', { base }).plan;
    const replaced = parsePlanPair(deltaReply([{ kind: 'suite.replace', target: 0, source }]), l2StrategySchema, 'end_turn', { base }).plan;
    expect(replaced).toEqual(expected);
    expect(replaced.subtasks[0]?.acceptanceTests?.source).toBe(source);
    const split = parsePlanPair(deltaReply([{ kind: 'suite.split', target: 0, into: [
      { description: 'first branch', acceptanceTests: { ...suite, source } },
      { description: 'second branch', acceptanceTests: suite },
    ] }]), l2StrategySchema, 'end_turn', { base }).plan;
    expect(split.subtasks[0]?.acceptanceTests?.source).toBe(source);
    expect(kind(deltaReply([{ kind: 'suite.replace', target: 0, source }], 'f'.repeat(64)), { base })).toBe('schema');
  });

  it('bounds a reply to six deltas, two of them carrying a suite', () => {
    const criteria = { kind: 'criteria.assign', target: 0, criteria: ['c1'] };
    expect(kind(deltaReply(Array.from({ length: 7 }, () => criteria)), { base })).toBe('schema');
    const replace = { kind: 'suite.replace', target: 0, source: NEGATIVE };
    expect(kind(deltaReply([replace, replace]), { base })).toBe('parsed');
    expect(kind(deltaReply([replace, replace, replace]), { base })).toBe('schema');
  });
});

describe('the root loop under ATOMA_REVIEW_REPAIR', () => {
  it('reviews and executes exactly applyPlanDeltas(refused plan, deltas), its sources byte-equal', async () => {
    const { tissue, cellName } = actors();
    const source = sizedSource(8_871); // First repair refused in Attica run 05614ddf.
    const edits: PlanDelta[] = [{ kind: 'suite.replace', target: 0, source }];
    const deltas = (prompt: string) => reply(cellName, { planDeltas: { base: digestIn(prompt), deltas: edits } });
    const ctx = makeCtx({ llm: routedLlm([reply(cellName, rawPlan(cellName)), deltas], [refusal, approval(1)]) });
    const execute = vi.spyOn(tissue, 'execute').mockResolvedValue(delivered);

    await tissue.handle({ description: 'Implement signed addition' }, ctx);

    const plans = ctx.llm.calls.filter(call => call.role === 'plan');
    expect(plans).toHaveLength(2);
    expect(plans[0]?.userContent).not.toContain('PREVIOUS PLAN (');
    const refused = planSchema.parse(rawPlan(cellName));
    expect(digestIn(plans[1]!.userContent)).toBe(planBase(refused).digest);
    // Shown by digest, first line and size, never by its bytes.
    expect(plans[1]?.userContent).toContain(`suite sha256 ${createHash('sha256').update(SOURCE).digest('hex')}; ` +
      `first line \\"import { test, expect } from 'vitest';\\"; ${SOURCE.length} characters]`);
    expect(plans[1]?.userContent).not.toContain('expect(add(-2, 1)).toBe(-1); // signé');
    const executed = execute.mock.calls[0]?.[1] as Plan;
    expect(executed).toEqual(applyPlanDeltas(refused, edits));
    expect(executed.subtasks[0]?.acceptanceTests?.source).toBe(source);
    // The review read the amended plan as a whole plan, with its new bytes.
    const reviews = ctx.llm.calls.filter(call => call.role === 'validate-plan');
    expect(reviews).toHaveLength(2);
    expect(reviews[1]?.userContent).toContain("toThrow(TypeError)");
    expect(execute).toHaveBeenCalledTimes(1);
  });

  it('reviews and executes deltas written beside placeholder whole-plan fields, with no attempt spent on their shape', async () => {
    const { tissue, cellName } = actors();
    const deltas = (prompt: string) => reply(cellName, { reasoning: 'r', delivery: 'files', subtasks: [], aggregation: { mode: 'sequential' },
      expectedOutput: 'unused-whole-plan-placeholder', planDeltas: { base: digestIn(prompt), deltas: replaceSuite } });
    const ctx = makeCtx({ llm: routedLlm([reply(cellName, rawPlan(cellName)), deltas], [refusal, approval(1)]) });
    const execute = vi.spyOn(tissue, 'execute').mockResolvedValue(delivered);

    await tissue.handle({ description: 'Implement signed addition' }, ctx);

    expect(ctx.llm.calls.filter(call => call.role === 'plan')).toHaveLength(2);
    expect(execute.mock.calls[0]?.[1] as Plan).toEqual(applyPlanDeltas(planSchema.parse(rawPlan(cellName)), replaceSuite));
  });

  // Run 022520f5: the root base was cut at 6,000 characters before its last
  // subtask, and the planner's deltas kept that subtask's refused suite.
  it('shows the planner every subtask of a long refused plan, its last suite included', async () => {
    const { tissue, cellName } = actors();
    const last = `${NEGATIVE}\n// the last subtask's suite`;
    const prose = (n: number) => `Phase ${n}: ${'implement and document the signed addition contract, every boundary named. '.repeat(40)}`;
    const long = {
      ...rawPlan(cellName),
      subtasks: [0, 1, 2].map(n => ({ description: prose(n), preferredChild: cellName, outputs: [`add${n}.ts`],
        acceptanceTests: { ...suite, source: n === 2 ? last : SOURCE }, ...(n > 0 ? { dependsOn: [n - 1] } : {}) })),
    };
    const resubmit = (prompt: string) => reply(cellName, { planDeltas: { base: digestIn(prompt), deltas: [] } });
    const ctx = makeCtx({ llm: routedLlm([reply(cellName, long), resubmit], [refusal, approval(3)]) });
    vi.spyOn(tissue, 'execute').mockResolvedValue(delivered);

    await tissue.handle({ description: 'Implement signed addition in three phases' }, ctx);

    const prompt = ctx.llm.calls.filter(call => call.role === 'plan')[1]!.userContent;
    const shown = prompt.slice(prompt.indexOf('PREVIOUS PLAN ('), prompt.indexOf('Reply with a whole plan OR planDeltas'));
    // Between the old bound and the new one, as the median production root base (8,749).
    expect(shown.length).toBeGreaterThan(9_000);
    expect(shown.length).toBeLessThan(PREVIOUS_PLAN_MAX_CHARS);
    expect(shown).not.toContain('[cut at');
    expect(shown).toContain(`suite sha256 ${createHash('sha256').update(last).digest('hex')}`);
  });

  // A root base is the plan as authored, before routing appends the block:
  // a goal that yields one still shows the base as stored.
  it('shows a root base as authored under a goal that yields a contract block', async () => {
    const { tissue, cellName } = actors();
    const resubmit = (prompt: string) => reply(cellName, { planDeltas: { base: digestIn(prompt), deltas: [] } });
    const ctx = makeCtx({ llm: routedLlm([reply(cellName, rawPlan(cellName)), resubmit], [refusal, approval(1)]) });
    const execute = vi.spyOn(tissue, 'execute').mockResolvedValue(delivered);

    await tissue.handle({ description: 'Implement signed addition. POST /add must reject {"a": "text"} with status 400.' }, ctx);

    const prompt = ctx.llm.calls.filter(call => call.role === 'plan')[1]!.userContent;
    const shown = prompt.slice(prompt.indexOf('PREVIOUS PLAN ('), prompt.indexOf('Reply with a whole plan OR planDeltas'));
    expect(shown).not.toContain(SHARED_CONTRACT_BLOCK_REFERENCE);
    expect(shown).not.toContain("The host's literal-contract block");
    expect(shown).not.toContain(LITERAL_CONTRACT_MARKER);
    // Routing appended the block to what executes.
    expect((execute.mock.calls[0]?.[1] as Plan).subtasks[0]!.description).toContain(LITERAL_CONTRACT_MARKER);
  });

  it('spends one attempt on a wrong base, tells the planner why, and keeps the base for the next reply', async () => {
    const { tissue, cellName } = actors();
    const wrong = reply(cellName, { planDeltas: { base: 'f'.repeat(64), deltas: replaceSuite } });
    const right = (prompt: string) => reply(cellName, { planDeltas: { base: digestIn(prompt), deltas: replaceSuite } });
    const ctx = makeCtx({ llm: routedLlm([reply(cellName, rawPlan(cellName)), wrong, right], [refusal, approval(1)]) });
    const execute = vi.spyOn(tissue, 'execute').mockResolvedValue(delivered);

    await tissue.handle({ description: 'Implement signed addition' }, ctx);

    const plans = ctx.llm.calls.filter(call => call.role === 'plan');
    expect(plans).toHaveLength(3);
    expect(plans.length).toBeLessThan(ROOT_PLAN_ATTEMPTS);
    expect(plans[2]?.userContent).toContain('plan reply unparseable: planDeltas name base ffff');
    expect(digestIn(plans[2]!.userContent)).toBe(digestIn(plans[1]!.userContent));
    expect(ctx.llm.calls.filter(call => call.role === 'validate-plan')).toHaveLength(2);
    expect((execute.mock.calls[0]?.[1] as Plan).subtasks[0]?.acceptanceTests?.source).toBe(NEGATIVE);
  });
});

describe('the cell loop under ATOMA_REVIEW_REPAIR', () => {
  const hooks: SupervisionHooks<L2Atom> = { applyByScope: child => Promise.resolve(child), branchOnEscalation: () => Promise.resolve() };

  it('hands the refused cell plan to its planner through superviseLoop, and executes the split plan the review approved', async () => {
    const { tissue, cell } = actors();
    const llm = new MockLlmClient();
    const split: PlanDelta[] = [{ kind: 'suite.split', target: 0, into: [
      { description: 'Implement add for integers', acceptanceTests: suite },
      { description: 'Reject text operands', acceptanceTests: { ...suite, requirement: 'rejects text', source: NEGATIVE } },
    ] }];
    llm.enqueue(response(reply('Urea', rawPlan('Urea'))));
    llm.enqueue(response(refusal));
    llm.enqueue(req => response(reply('Urea', { planDeltas: { base: digestIn(req.userContent), deltas: split } })));
    llm.enqueue(response(approval(2)));
    llm.enqueue(response(JSON.stringify({ approved: true, reasoning: 'the phase holds' })));
    const ctx = makeCtx({ llm });
    const plan = vi.spyOn(cell, 'plan');
    const execute = vi.spyOn(cell, 'execute').mockResolvedValue(delivered);
    const task: Task = { description: 'Implement signed addition' };

    const result = await superviseLoop(tissue, cell, task, ctx, hooks);

    expect(result.producedBy.viaFallback).toBe(false);
    expect(plan).toHaveBeenCalledTimes(2);
    const first = await plan.mock.results[0]!.value as Plan;
    expect(plan.mock.calls[0]).toHaveLength(3);
    expect(plan.mock.calls[1]?.[3]).toEqual({ base: planBase(first) });
    const executed = execute.mock.calls[0]?.[1] as Plan;
    expect(executed).toEqual(applyPlanDeltas(first, split));
    expect(executed.subtasks.map(subtask => subtask.preferredChild)).toEqual(['Urea', 'Urea']);
    expect(executed.subtasks.map(subtask => subtask.acceptanceTests?.source)).toEqual([SOURCE, NEGATIVE]);
  });
});

describe('a cell base carrying the host\'s contract block', () => {
  const hooks: SupervisionHooks<L2Atom> = { applyByScope: child => Promise.resolve(child), branchOnEscalation: () => Promise.resolve() };

  it('shows the block once, applies deltas to the base as stored, and executes descriptions that carry it', async () => {
    const { tissue, cell } = actors();
    const clauses = 'POST /add must reject {"a": "text"} with status 400.';
    const task: Task = { description: `Implement signed addition\n\n${LITERAL_CONTRACT_MARKER}\n${clauses}` };
    const two = { ...rawPlan('Urea'), subtasks: [0, 1].map(n => ({ description: `Phase ${n} of signed addition`, preferredChild: 'Urea',
      outputs: [`add${n}.ts`], acceptanceTests: suite, ...(n ? { dependsOn: [0] } : {}) })) };
    const deltas = (prompt: string) => reply('Urea', { planDeltas: { base: digestIn(prompt), deltas: replaceSuite } });
    const ctx = makeCtx({ llm: routedLlm([reply('Urea', two), deltas], [refusal, approval(2)]) });
    const plan = vi.spyOn(cell, 'plan');
    const execute = vi.spyOn(cell, 'execute').mockResolvedValue(delivered);
    vi.spyOn(tissue, 'validateResult').mockResolvedValue({ approved: true, reasoning: 'the phase holds' });

    await superviseLoop(tissue, cell, task, ctx, hooks);

    const first = await plan.mock.results[0]!.value as Plan;
    expect(first.subtasks.every(subtask => subtask.description.endsWith(`${LITERAL_CONTRACT_MARKER}\n${clauses}`))).toBe(true);
    const prompt = ctx.llm.calls.filter(call => call.role === 'plan')[1]!.userContent;
    const shown = prompt.slice(prompt.indexOf('PREVIOUS PLAN ('), prompt.indexOf('Reply with a whole plan OR planDeltas'));
    expect(shown.split(SHARED_CONTRACT_BLOCK_REFERENCE)).toHaveLength(4); // two descriptions and the line naming it
    expect(shown.split(LITERAL_CONTRACT_MARKER)).toHaveLength(2);
    expect(digestIn(prompt)).toBe(planBase(first).digest);
    const executed = execute.mock.calls[0]?.[1] as Plan;
    expect(executed).toEqual(applyPlanDeltas(first, replaceSuite));
    expect(executed.subtasks.every(subtask => subtask.description.endsWith(clauses) && !subtask.description.includes(SHARED_CONTRACT_BLOCK_REFERENCE))).toBe(true);
  });

  // Cell planners copy shown descriptions (runs 1de566c8, 7ef6178d, 9965c091):
  // the copy carries the reference, which must never reach a child.
  it.each(['a whole plan', 'a split part'])('executes %s copied from the shown descriptions with the block, once, and no reference', async (shape) => {
    const { tissue, cell } = actors();
    const clauses = 'POST /add must reject {"a": "text"} with status 400.';
    const task: Task = { description: `Implement signed addition\n\n${LITERAL_CONTRACT_MARKER}\n${clauses}` };
    const two = { ...rawPlan('Urea'), subtasks: [0, 1].map(n => ({ description: `Phase ${n} of signed addition`, preferredChild: 'Urea',
      outputs: [`add${n}.ts`], acceptanceTests: suite, ...(n ? { dependsOn: [0] } : {}) })) };
    const shownDescriptions = (prompt: string): string[] => {
      const start = prompt.indexOf('\n', prompt.indexOf('PREVIOUS PLAN (')) + 1;
      return (JSON.parse(prompt.slice(start, prompt.indexOf('\n', start))) as Plan).subtasks.map(subtask => subtask.description);
    };
    const copy = (prompt: string) => {
      const [first, second] = shownDescriptions(prompt);
      expect(first).toContain(SHARED_CONTRACT_BLOCK_REFERENCE);
      return shape === 'a whole plan'
        ? reply('Urea', { ...two, subtasks: two.subtasks.map((subtask, n) => ({ ...subtask, description: n ? second : first, acceptanceTests: { ...suite, source: NEGATIVE } })) })
        : reply('Urea', { planDeltas: { base: digestIn(prompt), deltas: [{ kind: 'suite.split', target: 1, into: [
          { description: second!, acceptanceTests: { ...suite, source: NEGATIVE } },
          { description: `${second!} (second part)`, acceptanceTests: suite },
        ] }] } });
    };
    const ctx = makeCtx({ llm: routedLlm([reply('Urea', two), copy], [refusal, approval(shape === 'a whole plan' ? 2 : 3)]) });
    const plan = vi.spyOn(cell, 'plan');
    const execute = vi.spyOn(cell, 'execute').mockResolvedValue(delivered);
    vi.spyOn(tissue, 'validateResult').mockResolvedValue({ approved: true, reasoning: 'the phase holds' });

    await superviseLoop(tissue, cell, task, ctx, hooks);

    const stored = await plan.mock.results[0]!.value as Plan;
    const executed = execute.mock.calls[0]?.[1] as Plan;
    for (const subtask of executed.subtasks) {
      expect(subtask.description).not.toContain(SHARED_CONTRACT_BLOCK_REFERENCE);
      expect(subtask.description.split(LITERAL_CONTRACT_MARKER)).toHaveLength(2);
      expect(subtask.description.endsWith(`\n\n${LITERAL_CONTRACT_MARKER}\n${clauses}`)).toBe(true);
    }
    // A verbatim copy comes back byte for byte as the description it was shown from.
    expect(executed.subtasks[0]!.description).toBe(stored.subtasks[0]!.description);
    expect(executed.subtasks[1]!.description).toBe(stored.subtasks[1]!.description);
  });
});

describe('an empty delta reply in the cell loop', () => {
  const hooks: SupervisionHooks<L2Atom> = { applyByScope: child => Promise.resolve(child), branchOnEscalation: () => Promise.resolve() };

  // Run 6fe2d326 (a4645ab9, 3bca4be9): with the refused plan shown, the cell
  // planner disputed the refusal with `"deltas": []`, which the parser refused
  // as no plan, spending a plan iteration for a 148-second reply.
  it('resubmits the refused plan, which the review judges again and which then executes', async () => {
    const { tissue, cell } = actors();
    const empty = (prompt: string) => reply('Urea', { planDeltas: { base: digestIn(prompt), deltas: [] } });
    const ctx = makeCtx({ llm: routedLlm([reply('Urea', rawPlan('Urea')), empty], [refusal, approval(1)]) });
    const plan = vi.spyOn(cell, 'plan');
    const execute = vi.spyOn(cell, 'execute').mockResolvedValue(delivered);
    vi.spyOn(tissue, 'validateResult').mockResolvedValue({ approved: true, reasoning: 'the phase holds' });

    const result = await superviseLoop(tissue, cell, { description: 'Implement signed addition' }, ctx, hooks);

    expect(result.trace.some(entry => entry.kind === 'plan-unparseable')).toBe(false);
    expect(plan).toHaveBeenCalledTimes(2);
    const prompts = ctx.llm.calls.filter(call => call.role === 'plan').map(call => call.userContent);
    expect(prompts[1]).toContain('an empty list resubmits that plan unchanged');
    const first = await plan.mock.results[0]!.value as Plan;
    expect(await plan.mock.results[1]!.value as Plan).toEqual(first);
    expect(ctx.llm.calls.filter(call => call.role === 'validate-plan')).toHaveLength(2);
    expect(execute.mock.calls[0]?.[1]).toEqual(first);
  });

  // Runs 1de566c8 and 522a8046 (2026-12-01/02): the cell planner wrote its
  // deltas beside placeholder whole-plan fields and `"subtasks": []`.
  it.each([[[]], [replaceSuite]])('reads deltas beside placeholder fields and empty subtasks as deltas (%#)', async (deltas) => {
    const { tissue, cell } = actors();
    const placeholder = (prompt: string) => reply('Urea', { reasoning: 'r', delivery: 'files', subtasks: [], aggregation: { mode: 'sequential' },
      expectedOutput: 'unused-whole-plan-placeholder', planDeltas: { base: digestIn(prompt), deltas } });
    const ctx = makeCtx({ llm: routedLlm([reply('Urea', rawPlan('Urea')), placeholder], [refusal, approval(1)]) });
    const plan = vi.spyOn(cell, 'plan');
    const execute = vi.spyOn(cell, 'execute').mockResolvedValue(delivered);
    vi.spyOn(tissue, 'validateResult').mockResolvedValue({ approved: true, reasoning: 'the phase holds' });

    const result = await superviseLoop(tissue, cell, { description: 'Implement signed addition' }, ctx, hooks);

    expect(result.trace.some(entry => entry.kind === 'plan-unparseable')).toBe(false);
    expect(plan).toHaveBeenCalledTimes(2);
    const first = await plan.mock.results[0]!.value as Plan;
    expect(execute.mock.calls[0]?.[1]).toEqual(applyPlanDeltas(first, deltas));
  });
});

describe('the base superviseLoop retains', () => {
  const hooks: SupervisionHooks<L2Atom> = { applyByScope: child => Promise.resolve(child), branchOnEscalation: () => Promise.resolve() };
  const task: Task = { description: 'Implement signed addition' };
  const resultRefusal = { approved: false as const, reasoning: 'the negative case was never run', scope: 'ephemeral' as const,
    modifications: { additionalContext: 'Run the negative case.' } };

  function cellLoop(plans: (string | ((prompt: string) => string))[], reviews: string[]) {
    const { tissue, cell } = actors();
    const ctx = makeCtx({ llm: routedLlm(plans, reviews) });
    const plan = vi.spyOn(cell, 'plan');
    vi.spyOn(cell, 'execute').mockResolvedValue(delivered);
    return { tissue, cell, ctx, plan };
  }

  it('is dropped once a plan is approved: the replan after a refused result builds on nothing', async () => {
    const { tissue, cell, ctx, plan } = cellLoop([reply('Urea', rawPlan('Urea')), reply('Urea', rawPlan('Urea')), reply('Urea', rawPlan('Urea'))],
      [refusal, approval(1)]);
    vi.spyOn(tissue, 'validateResult').mockResolvedValueOnce(resultRefusal).mockResolvedValueOnce({ approved: true, reasoning: 'the phase holds' });

    await superviseLoop(tissue, cell, task, ctx, hooks);

    expect(plan).toHaveBeenCalledTimes(3);
    const first = await plan.mock.results[0]!.value as Plan;
    expect(plan.mock.calls[1]?.[3]).toEqual({ base: planBase(first) });
    expect(plan.mock.calls[2]).toHaveLength(3);
    expect(ctx.llm.calls.filter(call => call.role === 'plan')[2]?.userContent).not.toContain('PREVIOUS PLAN (');
  });

  it('is kept through an unparseable reply: the next one may still answer in deltas on it', async () => {
    const deltas = (prompt: string) => reply('Urea', { planDeltas: { base: digestIn(prompt), deltas: replaceSuite } });
    const { tissue, cell, ctx, plan } = cellLoop([reply('Urea', rawPlan('Urea')), 'not a plan', deltas], [refusal, approval(1)]);
    vi.spyOn(tissue, 'validateResult').mockResolvedValue({ approved: true, reasoning: 'the phase holds' });

    await superviseLoop(tissue, cell, task, ctx, hooks);

    expect(plan).toHaveBeenCalledTimes(3);
    const first = await plan.mock.results[0]!.value as Plan;
    expect(plan.mock.calls[1]?.[3]).toEqual({ base: planBase(first) });
    expect(plan.mock.calls[2]?.[3]).toEqual({ base: planBase(first) });
    expect((vi.mocked(cell.execute).mock.calls[0]?.[1] as Plan).subtasks[0]?.acceptanceTests?.source).toBe(NEGATIVE);
  });
});

describe('with ATOMA_REVIEW_REPAIR off', () => {
  beforeEach(() => {
    delete process.env['ATOMA_REVIEW_REPAIR'];
  });

  it('leaves the cell planner\'s prompt byte-identical with or without a retained base, and refuses a delta reply', async () => {
    const { cell } = actors();
    const base = planBase(planSchema.parse(rawPlan('Urea')));
    const ctx = makeCtx();
    ctx.llm.enqueueText(reply('Urea', rawPlan('Urea')));
    ctx.llm.enqueueText(reply('Urea', rawPlan('Urea')));
    ctx.llm.enqueueText(reply('Urea', { planDeltas: { base: base.digest, deltas: replaceSuite } }));
    const task: Task = { description: 'Implement signed addition' };
    await cell.plan(task, ctx, ['Previous plan refused']);
    await cell.plan(task, ctx, ['Previous plan refused'], { base });
    await expect(cell.plan(task, ctx, ['Previous plan refused'], { base })).rejects.toBeInstanceOf(PlanParseError);
    const prompts = ctx.llm.calls.filter(call => call.role === 'plan').map(call => call.userContent);
    expect(prompts[1]).toBe(prompts[0]);
    expect(prompts[0]).not.toContain('PREVIOUS PLAN (');
    expect(prompts[0]).not.toContain('planDeltas');
  });

  it('retains no base at the root: the planner is called as before', async () => {
    const { tissue, cellName } = actors();
    const ctx = makeCtx({ llm: routedLlm([reply(cellName, rawPlan(cellName)), reply(cellName, rawPlan(cellName))], [refusal, approval(1)]) });
    const plan = vi.spyOn(tissue, 'plan');
    vi.spyOn(tissue, 'execute').mockResolvedValue(delivered);
    await tissue.handle({ description: 'Implement signed addition' }, ctx);
    expect(plan.mock.calls.map(call => call.length)).toEqual([3, 3]);
    const plans = ctx.llm.calls.filter(call => call.role === 'plan');
    expect(plans[1]?.userContent).not.toContain('PREVIOUS PLAN (');
    expect(plans[1]?.userContent).toContain('GAP: no case rejects a non-number operand.');
  });
});
