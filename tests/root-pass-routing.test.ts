import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { L2Atom } from '../src/atoms/L2Atom.js';
import { L3Atom } from '../src/atoms/L3Atom.js';
import { TaskChildrenMemo } from '../src/atoms/cost.js';
import { delegatedTaskContext, rootPassOf, ROOT_PASS_INPUT } from '../src/atoms/taskContext.js';
import { remediationTask } from '../src/run/depth.js';
import { shortRootHandle } from '../src/run/runner.js';
import { AtomRegistry } from '../src/registry/atomRegistry.js';
import { openDb } from '../src/registry/db.js';
import { setLedgerScope } from '../src/core/ledger.js';
import { DEFAULT_LIMITS } from '../src/core/limits.js';
import type { AcceptanceInfo } from '../src/contracts/depthRouting.js';
import type { LlmClient, LlmCompletionRequest, RunContext, Task } from '../src/core/types.js';
import { makeCtx, jsonText, silentLogger } from './helpers.js';
import { makePlan } from './helpers/factories.js';
import { mockOtherProofReview } from './helpers/delegationReview.js';
import { FALLBACK_OPUS } from './tier-pins.js';

const EXCLUSION = 'Already tried and failed THIS task';

const refusal: AcceptanceInfo = {
  attempt: 1, approved: false, reasoning: 'The report misstates which files this pass edited.',
  acceptor: { name: 'run-root', tier: 3, role: 'root-acceptor' },
  executor: { name: 'cell', tier: 2, viaFallback: false },
  gates: [], probe: { requiresReview: false, contradiction: false },
  floorCoverage: [], phaseCoverage: [], basis: 'validation-call',
};

describe('TaskChildrenMemo across root passes', () => {
  it('keeps an approved child excluded inside the pass that approved it', () => {
    const memo = new TaskChildrenMemo();
    memo.beginTask('goal', 0);
    memo.mark('Sucrose');
    memo.approve('Sucrose');
    memo.beginTask('goal', 0);
    expect([...memo.excluded()]).toEqual(['Sucrose']);
  });

  it('gives an approved child back at the next root pass, and only that one', () => {
    const memo = new TaskChildrenMemo();
    memo.beginTask('goal', 0);
    memo.mark('Sucrose');
    memo.approve('Sucrose');
    memo.mark('Glucose');
    memo.beginTask('goal', 1);
    expect([...memo.excluded()]).toEqual(['Glucose']);
    // The approval was spent on that boundary: a mark in the new pass holds.
    memo.mark('Sucrose');
    memo.beginTask('goal', 1);
    expect(memo.excluded().has('Sucrose')).toBe(true);
    memo.beginTask('goal', 2);
    expect(memo.excluded().has('Sucrose')).toBe(true);
  });

  // One type can serve two subtasks, and parallel dispatch settles them in any order.
  it.each([['approve', 'fail'], ['fail', 'approve']] as const)('keeps a child that also failed in the pass, %s then %s', (first, second) => {
    const memo = new TaskChildrenMemo();
    memo.beginTask('goal', 0);
    memo.mark('Benzene');
    memo[first]('Benzene');
    memo[second]('Benzene');
    memo.beginTask('goal', 1);
    expect([...memo.excluded()]).toEqual(['Benzene']);
    // A failure is the pass's, not the run's: an approval in the next pass counts.
    memo.approve('Benzene');
    memo.beginTask('goal', 2);
    expect(memo.excluded().size).toBe(0);
  });

  it('still clears everything on another task', () => {
    const memo = new TaskChildrenMemo();
    memo.beginTask('goal', 1);
    memo.mark('Glucose');
    memo.beginTask('another goal', 1);
    expect(memo.excluded().size).toBe(0);
  });
});

describe('the root pass count is host-owned', () => {
  it('reaches a subtask from its parent, never from the plan', () => {
    const parent: Task = { description: 'goal', inputs: { [ROOT_PASS_INPUT]: 1 } };
    expect(rootPassOf(delegatedTaskContext(parent, { description: 'phase', inputs: { [ROOT_PASS_INPUT]: 7 } }))).toBe(1);
    expect(rootPassOf(delegatedTaskContext({ description: 'goal' }, { description: 'phase', inputs: { [ROOT_PASS_INPUT]: 7 } }))).toBe(0);
  });
});

describe('a root remediation is routed with the molecule the cell approved', () => {
  const seed = { tools: [], params: {}, createdBy: 'test' };
  let db: ReturnType<typeof openDb>;
  let registry: AtomRegistry;
  let cell: L2Atom;
  let builder: string;
  let other: string;
  const task: Task = { description: 'Show the share beside each bar and rebuild the page' };

  beforeEach(() => {
    db = openDb(':memory:');
    registry = new AtomRegistry(db);
    cell = L2Atom.fromType(registry.create(2, { ...seed, description: 'Supervise repairs', systemPrompt: 'Supervise.' }), registry);
    // Distinct prompts: equivalent rows are one capability, listed and excluded together.
    builder = registry.create(1, { ...seed, description: 'Repair a Node-served page and run its build', systemPrompt: 'Repair the app and run its build.' }).name;
    other = registry.create(1, { ...seed, description: 'Write a single static page', systemPrompt: 'Write one static page.' }).name;
    setLedgerScope({ orgId: 'org', projectId: 'project', runId: 'run', actorType: 'principal', actorId: 'person' });
  });
  afterEach(() => {
    setLedgerScope(null);
    db.close();
  });

  function queueAttempt(ctx: ReturnType<typeof makeCtx>, approved: boolean): void {
    ctx.llm.enqueueText(jsonText({ reasoning: 'r', proposedAction: 'repair and rebuild', expectedOutput: 'e' }));
    ctx.llm.enqueueText(jsonText({ approved: true, reasoning: 'plan ok' }));
    ctx.llm.enqueueText(jsonText({ output: approved ? 'done' : 'wrong', summary: approved ? 'ok' : 'nope' }));
    ctx.llm.enqueueText(jsonText(approved ? { approved: true, reasoning: 'ok' }
      : { approved: false, reasoning: 'the page is not rebuilt', scope: 'ephemeral' }));
  }
  const pick = (ctx: ReturnType<typeof makeCtx>, target: string) =>
    ctx.llm.enqueueText(jsonText({ kind: 'reuse', target, confidence: 'high', reasoning: 'type' }));
  const routingOf = (ctx: ReturnType<typeof makeCtx>): LlmCompletionRequest => {
    const call = ctx.llm.calls[0]!;
    expect(call.role).toBe('prefilter');
    return call;
  };

  // Compute withholds shared credit before its hooks return: the routing
  // memo must hear the approval on both paths (run c0bebc3d ran on a device).
  it.each(['hosted', 'customer-device'] as const)('offers the builder again after a root refusal (%s)', async (provenance) => {
    // The short root's own handle, on ONE cell across both passes, as `runDepthTask` holds it.
    const handle = shortRootHandle(cell);
    const first = { ...makeCtx(), executionProvenance: provenance };
    pick(first, builder);
    queueAttempt(first, true);
    expect((await handle(task, first)).summary).toBe('ok');

    // The host's own next task: same description, one more judged root pass.
    const repair = remediationTask(task, refusal);
    expect(repair.description).toBe(task.description);
    expect(rootPassOf(repair)).toBe(1);

    const second = { ...makeCtx(), executionProvenance: provenance };
    pick(second, builder);
    queueAttempt(second, true);
    await handle(repair, second);
    const routing = routingOf(second);
    expect(routing.userContent).toContain(`- ${builder}:`);
    expect(routing.userContent).toContain(`- ${other}:`);
    expect(routing.userContent).not.toContain(EXCLUSION);
  });

  it('keeps the exclusion when the same pass plans again', async () => {
    const first = makeCtx();
    pick(first, builder);
    queueAttempt(first, true);
    await shortRootHandle(cell)(task, first);

    const again = makeCtx();
    pick(again, other);
    await cell.plan(task, again);
    const routing = routingOf(again);
    expect(routing.userContent).toContain(`${EXCLUSION} (do NOT pick these): ${builder}`);
    expect(routing.userContent).not.toContain(`- ${builder}:`);
  });
});

describe('a tissue gives its approved cells back to the next root pass', () => {
  it('lists the cell that ran the first pass when the remediation plans', async () => {
    const db = openDb(':memory:');
    try {
      const registry = new AtomRegistry(db);
      const seed = { tools: [], params: {}, createdBy: 'test' };
      const tissue = L3Atom.buildWithModel(registry.create(3, { ...seed, description: 'Build applications', systemPrompt: 'Decompose.' }), registry, FALLBACK_OPUS);
      const cellName = registry.create(2, { ...seed, description: 'Supervise page repairs', systemPrompt: 'Supervise repairs.' }).name;
      const leafName = registry.create(1, { ...seed, description: 'Repair a page', systemPrompt: 'Repair.' }).name;
      const calls: LlmCompletionRequest[] = [];
      const llm: LlmClient = { complete: async (req) => {
        calls.push(req);
        let reply: unknown;
        if (req.role === 'prefilter') reply = { kind: 'reuse', target: req.actor?.tier === 3 ? cellName : leafName, confidence: 'high', reasoning: 'fits' };
        else if (req.role === 'validate-plan') reply = { approved: true, reasoning: 'ok', ...mockOtherProofReview(req) };
        else if (req.role === 'validate-result') reply = { approved: true, reasoning: 'ok' };
        else if (req.role === 'plan' && req.actor?.tier === 3) reply = [
          { strategy: 'reuse', target: cellName, reasoning: 'one phase' },
          makePlan({ subtasks: [{ description: 'Repair the page', outputs: ['page.html'] }], aggregation: { mode: 'sequential' } }),
        ];
        else if (req.role === 'plan' && req.actor?.tier === 2) reply = [
          { strategy: 'reuse', target: leafName, reasoning: 'one leaf' },
          makePlan({ subtasks: [{ description: 'Repair the page', outputs: ['page.html'] }] }),
        ];
        else if (req.role === 'plan') reply = { reasoning: 'r', proposedAction: 'repair', expectedOutput: 'e' };
        else if (req.role === 'execute') reply = { output: 'done', summary: 'ok' };
        else throw new Error(`Unexpected request: ${String(req.role)}`);
        return { text: JSON.stringify(reply), stopReason: 'end_turn', usage: { inputTokens: 1, outputTokens: 1 } };
      } };
      const ctx: RunContext = { llm, logger: silentLogger(), signal: new AbortController().signal, limits: DEFAULT_LIMITS };
      const task: Task = { description: 'Repair the page of the application' };
      await tissue.handle(task, ctx);
      const tissuePlans = () => calls.filter((req) => req.actor?.tier === 3 && (req.role === 'plan' || req.role === 'prefilter'));
      const firstPass = tissuePlans().length;
      expect(firstPass).toBeGreaterThan(0);

      await tissue.handle(remediationTask(task, refusal), ctx);
      const second = tissuePlans().slice(firstPass);
      expect(second.length).toBeGreaterThan(0);
      for (const req of second) {
        expect(req.userContent).toContain(cellName);
        expect(req.userContent).not.toContain(EXCLUSION);
      }
    } finally {
      db.close();
    }
  });
});
