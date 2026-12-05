import { describe, expect, it } from 'vitest';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { snapshotDeliveredWorkspace, snapshotStartingWorkspace } from '../src/run/workspace.js';
import { reviewAcceptanceCriteria } from '../src/atoms/criteriaReview.js';
import { phaseCriteriaOf } from '../src/contracts/acceptanceChecklist.js';
import { DEPENDENCY_LANDING_INPUT, remediationTask } from '../src/run/depth.js';
import { textReviewReference } from '../src/atoms/textReview.js';
import { RESULT_VERDICT_PARAMS } from '../src/atoms/verdict.js';
import { acceptRootResult } from '../src/atoms/rootAcceptance.js';
import { L1Atom } from '../src/atoms/L1Atom.js';
import { markLanded } from '../src/atoms/dispatch.js';
import { WEB_DELIVERY_GUIDANCE, ASSERTION_EVIDENCE_GUIDANCE } from '../src/atoms/prompts.js';
import { DELEGATED_SCOPE_GUIDANCE } from '../src/atoms/taskContext.js';
import type { LlmCompletionResponse, Result } from '../src/core/types.js';
import { makeCtx, jsonText } from './helpers.js';

const checklist = [
  { id: 'c4', behaviour: 'tests/spec.test.js verifies conflicting duplicate IDs preserve existing outputs.', check: { kind: 'review' as const } },
  { id: 'c6', behaviour: 'tests/spec.test.js asserts deterministic stock.csv and audit.json across repeated executions.', check: { kind: 'review' as const } },
];
const reply = (criteria: Array<{ id: string; met: boolean; reason?: string }>, approved = true): LlmCompletionResponse => ({
  text: jsonText({ approved, reasoning: 'Fixture verdict', scope: 'ephemeral', modifications: {}, criteria }),
  stopReason: 'end_turn', usage: { inputTokens: 1, outputTokens: 1 },
});
const met = checklist.map(item => ({ id: item.id, met: true, reason: 'Observed assertions establish this requirement.' }));
const missing = checklist.map(item => ({ id: item.id, met: false, reason: `${item.id}: required assertion is absent.` }));
const task = { description: 'Build and verify the reconciliation CLI.' };
const result: Result = { output: { files: ['tests/spec.test.js'] }, summary: 'MODEL_SUCCESS_SENTINEL: all requirements passed.', trace: [],
  producedBy: { tier: 1, name: 'Methane', viaFallback: false } };
const actor = new L1Atom({ name: 'Methane', ordinal: 1, systemPrompt: '', tools: [], params: {} });

describe('focused criterion review', () => {
  it.each(['missing', 'reason'] as const)('retains complete criterion judgments with %s global reasoning without another call', async form => {
    const ctx = makeCtx();
    const text = jsonText({ approved: true, criteria: met, ...(form === 'reason' ? { reason: 'Both recorded assertions establish these criteria.' } : {}) });
    ctx.llm.enqueue({ ...reply(met), text });
    const reviewed = await reviewAcceptanceCriteria({ ctx, task, checklist, evidence: 'host evidence' });
    expect(reviewed).toMatchObject({ approved: true, criteria: met });
    expect(ctx.llm.calls).toHaveLength(1);
    expect(ctx.llm.calls[0]?.tools).toBeUndefined();
    expect(ctx.llm.calls[0]?.params).toEqual(RESULT_VERDICT_PARAMS);
  });

  it.each(['missing', 'reason'] as const)('preserves a negative criterion and refusal with %s global reasoning', async form => {
    const ctx = makeCtx();
    const text = jsonText({ approved: false, criteria: missing, ...(form === 'reason' ? { reason: 'Recorded assertions fail.' } : {}) });
    ctx.llm.enqueue({ ...reply(missing, false), text });
    const reviewed = await reviewAcceptanceCriteria({ ctx, task, checklist, evidence: 'host evidence' });
    expect(reviewed).toMatchObject({ approved: false, criteria: missing });
    expect(ctx.llm.calls).toHaveLength(1);
  });

  it('does not turn a missing global reason into coverage for missing or unexplained criteria', async () => {
    for (const criteria of [[], [met[0]!], [met[0]!, met[0]!], met.map(({ id, met }) => ({ id, met }))]) {
      const ctx = makeCtx();
      ctx.llm.enqueue({ ...reply(met), text: jsonText({ approved: true, criteria }) });
      expect((await reviewAcceptanceCriteria({ ctx, task, checklist, evidence: 'host evidence' })).approved).toBe(false);
      expect(ctx.llm.calls).toHaveLength(1);
    }
  });

  it.each(['missing', 'reason'] as const)('keeps a failed focused criterion binding at root with %s global reasoning', async form => {
    const ctx = makeCtx();
    const judged = [met[0]!, missing[1]!];
    ctx.llm.enqueue(reply(met));
    ctx.llm.enqueue({ ...reply(judged), text: jsonText({ approved: true, criteria: judged,
      ...(form === 'reason' ? { reason: 'A global approval cannot erase the failed criterion.' } : {}) }) });
    const accepted = await acceptRootResult({ actor, task, result: { ...result, output: {} }, ctx,
      floor: [], phaseCoverage: [], checklist, checklistOrigin: { source: 'user' } });
    expect(accepted.approved).toBe(false);
    expect(accepted.checklist?.map(item => item.judgement)).toEqual(judged.map(({ met, reason }) => ({ met, reason })));
    expect(ctx.llm.calls).toHaveLength(2);
  });

  // One after the other, a clean acceptance waited for the shorter review too.
  it('runs the focused reviews while the root review is still pending, the root call first', async () => {
    const ctx = makeCtx();
    let releaseRoot: (value: LlmCompletionResponse) => void = () => {};
    const rootPending = new Promise<LlmCompletionResponse>((resolve) => { releaseRoot = resolve; });
    let focusedStartedWhileRootPending = false;
    ctx.llm.enqueue(() => rootPending);
    ctx.llm.enqueue(() => { focusedStartedWhileRootPending = true; releaseRoot(reply(met)); return reply(met); });
    const accepted = await acceptRootResult({ actor, task, result: { ...result, output: {} }, ctx,
      floor: [], phaseCoverage: [], checklist, checklistOrigin: { source: 'user' } });
    expect(focusedStartedWhileRootPending).toBe(true);
    expect(ctx.llm.calls.map(call => call.actor?.name)).toEqual(['run-root', 'run-criteria']);
    expect(accepted.approved).toBe(true);
  });

  it('throws the root review\'s own error only after the focused review has settled', async () => {
    const ctx = makeCtx();
    let focusedSettled = false;
    ctx.llm.enqueue(() => { throw new Error('root transport failed'); });
    ctx.llm.enqueue(async () => { await new Promise((resolve) => setTimeout(resolve, 20)); focusedSettled = true; return reply(met); });
    await expect(acceptRootResult({ actor, task, result: { ...result, output: {} }, ctx,
      floor: [], phaseCoverage: [], checklist, checklistOrigin: { source: 'user' } })).rejects.toThrow('root transport failed');
    expect(focusedSettled).toBe(true);
    expect(ctx.llm.calls).toHaveLength(2);
  });

  it('still fails the acceptance when a focused review fails beside an approving root', async () => {
    const ctx = makeCtx();
    ctx.llm.enqueue(reply(met));
    ctx.llm.enqueue(() => { throw new Error('focused transport failed'); });
    await expect(acceptRootResult({ actor, task, result: { ...result, output: {} }, ctx,
      floor: [], phaseCoverage: [], checklist, checklistOrigin: { source: 'user' } })).rejects.toThrow('focused transport failed');
  });

  it('carries the shared evidence policy to each bounded review and retains all compound gaps', async () => {
    const ctx = makeCtx();
    const required = [
      { id: 'c1', behaviour: 'Executed tests separately assert subtotal, tax and total for JPY and KWD.', check: { kind: 'review' as const } },
      { id: 'c2', behaviour: 'Executed tests compare both report.csv and audit.json across runs.', check: { kind: 'review' as const } },
      { id: 'c3', behaviour: 'Implementation applies the discount before adding the fixed fee.', check: { kind: 'review' as const } },
    ];
    const judgments = [
      { id: 'c1', met: false, reason: 'Only totals asserted; JPY and KWD subtotal and tax remain unverified.' },
      { id: 'c2', met: false, reason: 'Only report.csv compared; audit.json bytes remain unverified.' },
      { id: 'c3', met: true, reason: 'Source applies discount before fee; no executed distinguishing test was required.' },
    ];
    for (const batch of [judgments.slice(0, 2), judgments.slice(2)]) ctx.llm.enqueue(request => {
      // This verifies policy delivery and propagation, not model understanding.
      // Real semantic judgments are retained in the paired benchmark replay.
      expect(request.systemPrompt).toContain(ASSERTION_EVIDENCE_GUIDANCE);
      expect(request.systemPrompt).toContain(WEB_DELIVERY_GUIDANCE);
      expect(request.systemPrompt).toContain('Report every unsupported part');
      expect(request.tools).toBeUndefined();
      expect(request.executor).toBeUndefined();
      return reply(batch, batch.every(item => item.met));
    });
    const review = await reviewAcceptanceCriteria({ ctx, task, checklist: required, evidence: 'Bounded fixture evidence.' });
    expect(review.criteria).toEqual(judgments);
    expect(review.reasoning).toContain(judgments[0]!.reason);
    expect(review.reasoning).toContain(judgments[1]!.reason);
    expect(review.approved).toBe(false);
    expect(ctx.llm.calls).toHaveLength(2);
  });

  it.each([false, true])('shares the bounded readback across files without losing assertions (over budget=%s)', async overBudget => {
    const paths = ['stock-reconcile.js', 'test/stock-reconcile.test.js'];
    const files = new Map(paths.map(path => [path, overBudget ? (path.startsWith('test/') ? 't' : 's').repeat(60_000)
      : readFileSync(new URL(`../benchmark/warehouse-repair-2026-10-05/artifact/${path.replace('/', '-')}.txt`, import.meta.url), 'utf8')]));
    const ctx = { ...makeCtx(), tools: {
      has: (name: string) => name === 'read_file',
      execute: async (_name: string, args: Record<string, unknown>) => ({ content: files.get(String(args['path'])) }),
    } };
    const listed = paths.map((path, i) => ({ id: `c${i + 1}`, behaviour: `${path} implements and tests the required behavior.`, check: { kind: 'review' as const } }));
    const judgments = listed.map(item => ({ id: item.id, met: true, reason: 'Fixture accepts observed behavior.' }));
    for (let call = 0; call < 2; call++) ctx.llm.enqueue(req => {
      if (overBudget) {
        expect(req.userContent).toContain(JSON.stringify(files.get(paths[1]!)!));
        expect(req.userContent).not.toContain(JSON.stringify(files.get(paths[0]!)!));
        // Complete assertions borrow 12k; implementation keeps 36k, within 96k total.
        expect(req.userContent).toContain('cut at 36000 of 60000 chars');
      } else for (const content of files.values()) expect(req.userContent).toContain(JSON.stringify(content));
      return reply(judgments);
    });
    await acceptRootResult({ actor, task, result: { ...result, output: {} }, ctx, floor: [], phaseCoverage: [],
      checklist: listed, checklistOrigin: { source: 'user' } });
    expect(ctx.llm.calls).toHaveLength(2);
  });

  it.each(['spec.test.js', 'tests/spec.test.js'])('keeps the archived missing assertions in %s visible and blocks a global false approval through real root acceptance', async testPath => {
    const source = readFileSync(new URL('../benchmark/stock-reconcile-2026-10-05/published/stock-reconcile.test.js.txt', import.meta.url), 'utf8');
    const ctx = { ...makeCtx(), tools: {
      has: (name: string) => name === 'read_file',
      execute: async (_name: string, args: Record<string, unknown>) => {
        if (args['path'] !== testPath) throw new Error('ENOENT');
        return { content: source };
      },
    } };
    ctx.llm.enqueue(reply(met)); // Reproduce the global false positive.
    ctx.llm.enqueue(request => {
      expect(request.actor?.name).toBe('run-criteria');
      expect(request.userContent).not.toContain(DELEGATED_SCOPE_GUIDANCE);
      expect(request.userContent).toContain(JSON.stringify(source));
      expect(request.userContent).not.toContain('MODEL_SUCCESS_SENTINEL');
      expect(request.tools).toBeUndefined();
      expect(request.executor).toBeUndefined();
      // Even contradictory approved:true cannot override met:false.
      return reply(missing);
    });
    const accepted = await acceptRootResult({ actor, task, result: { ...result, output: { files: [testPath] } }, ctx, floor: [], phaseCoverage: [],
      checklist: checklist.map(item => ({ ...item, behaviour: item.behaviour.replace('tests/spec.test.js', testPath) })),
      checklistOrigin: { source: 'user' } });
    expect(accepted.approved).toBe(false);
    expect(accepted.checklist?.map(item => item.judgement)).toEqual(missing.map(({ met, reason }) => ({ met, reason })));
    expect(accepted.reasoning).toContain('required assertion is absent');
    expect(ctx.llm.calls).toHaveLength(2);
  });

  it('allows a supported delivery and preserves focused reasons instead of the global prose', async () => {
    const ctx = makeCtx();
    ctx.llm.enqueue(reply(met.map(j => ({ ...j, reason: 'global claim' }))));
    ctx.llm.enqueue(reply(met));
    const accepted = await acceptRootResult({ actor, task, result: { ...result, output: {} }, ctx,
      floor: [], phaseCoverage: [], checklist, checklistOrigin: { source: 'user' } });
    expect(accepted.approved).toBe(true);
    expect(accepted.checklist?.every(item => item.judgement?.reason === met[0]!.reason)).toBe(true);
  });

  it.each([
    'not json',
    jsonText({ criteria: met }),
    reply([]).text,
    reply([met[0]!]).text,
    reply([met[0]!, met[0]!]).text,
    reply([met[0]!, { ...met[1]!, id: 'c9' }]).text,
    reply(met.map(({ id, met }) => ({ id, met }))).text,
    reply(met.map(j => ({ ...j, reason: '   ' }))).text,
  ])('never accepts an incomplete criterion response: %s', async text => {
    const ctx = makeCtx();
    ctx.llm.enqueue({ ...reply(met), text });
    const reviewed = await reviewAcceptanceCriteria({ ctx, task, checklist, evidence: 'host evidence' });
    expect(reviewed.approved).toBe(false);
    expect(reviewed.criteria.map(c => c.id)).toEqual(['c4', 'c6']);
    expect(reviewed.criteria.every(c => !c.met && c.reason?.includes('no implementation defect'))).toBe(true);
  });

  // Run 81a243ed (2026-12-02): two batches judged their criteria met, quoted a
  // stylesheet excerpt in a fence before the verdict, and the delivery was
  // refused on "invalid verdict JSON". The first brace of the reply is CSS.
  const WRAPPED = [
    'Based on the host-supplied evidence, both criteria hold.',
    '```css',
    '.chart-year-label { font-size: 12px; }',
    '@media (max-width: 600px) {',
    '  .chart-year-label { font-size: 10px; }',
    '}',
    '```',
    'Year labels at positions [8.3%, 25%] are visible.',
    '```json',
    JSON.stringify({ approved: true, reasoning: 'Both criteria verified.', criteria: met }, null, 2),
    '```',
  ].join('\n');

  it('re-emits a prose-wrapped verdict once, tool-free, and keeps its decision', async () => {
    const ctx = makeCtx();
    ctx.llm.enqueue({ ...reply(met), text: WRAPPED });
    ctx.llm.enqueue(reply(met));
    const reviewed = await reviewAcceptanceCriteria({ ctx, task, checklist, evidence: 'host evidence' });
    expect(reviewed).toMatchObject({ approved: true, reasoning: '' });
    expect(ctx.llm.calls).toHaveLength(2);
    const repair = ctx.llm.calls[1];
    expect(repair?.role).toBe('verdict-repair');
    expect(repair?.actor?.name).toBe('run-criteria');
    expect(repair?.tools).toBeUndefined();
    expect(repair?.userContent).toContain(JSON.stringify(WRAPPED));
    expect(repair?.userContent).not.toContain('host evidence');
  });

  it('keeps a refusal a refusal through the reformat, and an unrepaired reply incomplete', async () => {
    const unmet = met.map((j, index) => index === 0 ? { ...j, met: false, reason: 'The required assertion is absent.' } : j);
    const refused = makeCtx();
    refused.llm.enqueue({ ...reply(met), text: WRAPPED });
    refused.llm.enqueue(reply(unmet, false));
    const kept = await reviewAcceptanceCriteria({ ctx: refused, task, checklist, evidence: '' });
    expect(kept.approved).toBe(false);
    expect(kept.reasoning).toContain('required assertion is absent');
    for (const second of [{ ...reply(met), text: 'still not json' }, { ...reply(met), stopReason: 'max_tokens' as const }]) {
      const ctx = makeCtx();
      ctx.llm.enqueue({ ...reply(met), text: WRAPPED });
      ctx.llm.enqueue(second);
      const reviewed = await reviewAcceptanceCriteria({ ctx, task, checklist, evidence: '' });
      expect(reviewed.approved).toBe(false);
      expect(reviewed.reasoning).toContain('invalid verdict JSON');
      expect(ctx.llm.calls).toHaveLength(2);
    }
  });

  // Runs 299627a9 and cb3843c6 (2026-10-09): the evidence lists the whole
  // checklist, the batch {c1, c2} answered c1, c2 and c3, all met, and each run
  // replayed its whole workflow on "Criterion review incomplete".
  const three = [...checklist, { id: 'c7', behaviour: 'README.md documents the reserve cards.', check: { kind: 'review' as const } }];
  const observed = (ids: string[], value = true) => ids.map(id => ({ id, met: value, reason: `Observed evidence for ${id}.` }));

  it('drops judgments of other batches instead of calling the review incomplete', async () => {
    const ctx = makeCtx();
    ctx.llm.enqueue(reply(observed(['c4', 'c6', 'c7'])));
    ctx.llm.enqueue(reply(observed(['c7'])));
    const reviewed = await reviewAcceptanceCriteria({ ctx, task, checklist: three, evidence: 'host evidence' });
    expect(reviewed).toMatchObject({ approved: true, reasoning: '' });
    expect(reviewed.criteria.map(c => c.id)).toEqual(['c4', 'c6', 'c7']);
    expect(ctx.llm.calls).toHaveLength(2);
  });

  it('never lets an out-of-batch judgment stand in for its own batch', async () => {
    const ctx = makeCtx();
    // c7 judged unmet out of turn and met in its own batch: only its own batch counts.
    ctx.llm.enqueue(reply([...observed(['c4', 'c6']), ...observed(['c7'], false)]));
    ctx.llm.enqueue(reply(observed(['c7'])));
    const own = await reviewAcceptanceCriteria({ ctx, task, checklist: three, evidence: '' });
    expect(own.criteria.find(c => c.id === 'c7')?.met).toBe(true);
    // A batch that skips one of its own ids stays incomplete, whatever else it judged.
    const skipped = makeCtx();
    skipped.llm.enqueue(reply(observed(['c4', 'c7'])));
    skipped.llm.enqueue(reply(observed(['c7'])));
    const incomplete = await reviewAcceptanceCriteria({ ctx: skipped, task, checklist: three, evidence: '' });
    expect(incomplete.approved).toBe(false);
    expect(incomplete.criteria.filter(c => c.id !== 'c7').every(c => !c.met && c.reason?.includes('no implementation defect'))).toBe(true);
  });

  it('accepts a supported root delivery whose first focused batch over-answers', async () => {
    const ctx = makeCtx();
    ctx.llm.enqueue(reply(observed(['c4', 'c6', 'c7'])));
    ctx.llm.enqueue(req => {
      // The production evidence shows every criterion, which is what invites the extra judgment.
      expect(req.userContent).toContain('README.md documents the reserve cards.');
      return reply(observed(['c4', 'c6', 'c7']));
    });
    ctx.llm.enqueue(reply(observed(['c7'])));
    const accepted = await acceptRootResult({ actor, task, result: { ...result, output: {} }, ctx,
      floor: [], phaseCoverage: [], checklist: three, checklistOrigin: { source: 'user' } });
    expect(accepted.approved).toBe(true);
    expect(accepted.checklist?.map(item => item.judgement?.met)).toEqual([true, true, true]);
  });

  it('rejects a truncated but parseable response without retrying or inventing proof', async () => {
    const ctx = makeCtx();
    ctx.llm.enqueue({ ...reply(met), stopReason: 'max_tokens' });
    expect((await reviewAcceptanceCriteria({ ctx, task, checklist, evidence: '' })).approved).toBe(false);
    expect(ctx.llm.calls).toHaveLength(1);
  });

  it('reviews every batch, excluding earlier verdicts and phase summaries without dropping original input data', async () => {
    const ctx = makeCtx();
    const many = Array.from({ length: 5 }, (_, i) => ({ id: `c${i + 1}`, behaviour: `Required behavior ${i + 1}`, check: { kind: 'review' as const } }));
    for (const group of [many.slice(0, 2), many.slice(2, 4), many.slice(4)]) ctx.llm.enqueue(req => {
      expect(req.userContent).not.toContain('UNTRUSTED_SUCCESS_SENTINEL');
      expect(req.userContent).toContain('original source data');
      for (const item of group) expect(req.userContent).toContain(item.behaviour);
      for (const item of many.filter(i => !group.includes(i))) expect(req.userContent).not.toContain(item.behaviour);
      return reply(group.map(item => ({ id: item.id, met: item.id !== 'c1', reason: 'Observed outcome for this criterion.' })));
    });
    const reviewed = await reviewAcceptanceCriteria({ ctx, checklist: many, evidence: 'observed data',
      task: { ...task, inputs: { data: 'original source data', previousStepSummary: 'UNTRUSTED_SUCCESS_SENTINEL', rootAcceptanceRefusal: 'UNTRUSTED_SUCCESS_SENTINEL' } } });
    expect(reviewed.approved).toBe(false);
    expect(reviewed.criteria).toHaveLength(5);
    expect(ctx.llm.calls).toHaveLength(3);
  });

  // G1 (2026-10-16): the extra pass after a dependency landing carries that
  // landing's failing checks; a report-blind reviewer must judge the work.
  it('hides a dependency landing\'s failing checks from the focused review and the text reference', async () => {
    const landing = { [DEPENDENCY_LANDING_INPUT]: { notStarted: ['wire the CLI'], instruction: 'complete it',
      checks: [{ status: 'failed', details: 'LANDING_FAILURE_SENTINEL' }] } };
    const followUp = { ...task, inputs: { data: 'original source data', ...landing } };
    const ctx = makeCtx();
    ctx.llm.enqueue(reply(met));
    ctx.llm.enqueue(reply(met));

    await acceptRootResult({ actor, task: followUp, result: { ...result, output: {} }, ctx, floor: [], phaseCoverage: [],
      checklist, checklistOrigin: { source: 'user' } });

    const focused = ctx.llm.calls.filter(call => call.actor?.name === 'run-criteria');
    expect(focused).toHaveLength(1);
    expect(focused[0]!.userContent).toContain('original source data');
    expect(focused[0]!.userContent).not.toContain('LANDING_FAILURE_SENTINEL');
    expect(focused[0]!.userContent).not.toContain(DEPENDENCY_LANDING_INPUT);
    const reference = makeCtx();
    reference.llm.enqueueText('the reference answer');
    await textReviewReference(reference, followUp, checklist);
    expect(reference.llm.calls[0]!.userContent).toContain('original source data');
    expect(reference.llm.calls[0]!.userContent).not.toContain('LANDING_FAILURE_SENTINEL');
    // A file delivery's root verdict and criteria reviews name the effort; the
    // text reference is a derivation stamped validate-result and names none.
    expect(ctx.llm.calls.length).toBeGreaterThan(0);
    for (const call of ctx.llm.calls) expect(call.params).toEqual(RESULT_VERDICT_PARAMS);
    expect(reference.llm.calls[0]!.role).toBe('validate-result');
    expect(reference.llm.calls[0]!.params).toEqual({ temperature: 0, maxTokens: 4096 });
  });

  // Run 3a171cf3 (2026-12-05): one batch answered `approved: false`, judged both
  // of its criteria met, and the delivery went through a remediation pass
  // nothing asked for. The reviewer now settles its own contradiction once.
  const contradictory = { ...reply(met), text: jsonText({ approved: false, criteria: met,
    reasoning: 'c4 is supported. However one width was not measured, but the criteria name only two widths, so that is sufficient.' }) };

  it('asks the reviewer to settle a reply that says false beside every criterion met, and takes its approval', async () => {
    const ctx = makeCtx();
    ctx.llm.enqueue(contradictory);
    ctx.llm.enqueue(reply(met));
    const reviewed = await reviewAcceptanceCriteria({ ctx, task, checklist, evidence: 'HOST_EVIDENCE_SENTINEL' });
    expect(reviewed).toEqual({ approved: true, reasoning: '', criteria: met });
    expect(ctx.llm.calls).toHaveLength(2);
    const settle = ctx.llm.calls[1]!;
    expect(settle.role).toBe('verdict-repair');
    expect(settle.tools).toBeUndefined();
    expect(settle.params).toEqual(RESULT_VERDICT_PARAMS);
    // The decision is asked for last: asked for first, the settling turn repeated the slip it settles.
    expect(settle.systemPrompt).toMatch(/then reasoning \(concise\); then approved \(boolean\)\.$/);
    // Its own reply and the batch, and nothing else: no evidence, no task.
    expect(settle.userContent).toContain('that is sufficient');
    expect(settle.userContent).toContain(JSON.stringify(checklist));
    expect(settle.userContent).not.toContain('HOST_EVIDENCE_SENTINEL');
    expect(settle.userContent).not.toContain(task.description);
  });

  it('takes the unmet criterion the reviewer names when it settles the other way', async () => {
    const ctx = makeCtx();
    const settled = [met[0]!, { id: 'c6', met: false, reason: 'The repeat assertion was flagged unverified.' }];
    ctx.llm.enqueue(contradictory);
    ctx.llm.enqueue(reply(settled, false));
    const reviewed = await reviewAcceptanceCriteria({ ctx, task, checklist, evidence: '' });
    expect(reviewed).toEqual({ approved: false, reasoning: 'c6: The repeat assertion was flagged unverified.', criteria: settled });
  });

  it.each([
    ['is contradictory again', () => reply(met, false)],
    ['does not finish', () => ({ ...reply(met), stopReason: 'max_tokens' as const })],
    ['is not a verdict', () => ({ ...reply(met), text: 'I would approve it.' })],
    ['judges another id', () => reply([met[0]!, { id: 'c9', met: true, reason: 'Unknown id.' }])],
    ['omits a reason', () => reply([met[0]!, { id: 'c6', met: true, reason: ' ' }])],
    ['fails in transport', () => { throw new Error('provider unavailable'); }],
  ])('keeps the refusal when the settling turn %s', async (_label, second) => {
    const ctx = makeCtx();
    ctx.llm.enqueue(contradictory);
    ctx.llm.enqueue(second);
    const reviewed = await reviewAcceptanceCriteria({ ctx, task, checklist, evidence: '' });
    expect(reviewed.approved).toBe(false);
    expect(reviewed.reasoning).toMatch(/^Focused review refused c4, c6: /);
    expect(reviewed.criteria).toEqual(met);
    expect(ctx.llm.calls).toHaveLength(2);
  });

  it('settles nothing for a consistent refusal, a consistent approval or a reply too long to resend', async () => {
    for (const first of [reply(missing, false), reply(met), reply([met[0]!, missing[1]!], true)]) {
      const ctx = makeCtx();
      ctx.llm.enqueue(first);
      await reviewAcceptanceCriteria({ ctx, task, checklist, evidence: '' });
      expect(ctx.llm.calls).toHaveLength(1);
    }
    const ctx = makeCtx();
    ctx.llm.enqueue({ ...reply(met), text: jsonText({ approved: false, reasoning: 'x'.repeat(24_001), criteria: met }) });
    expect((await reviewAcceptanceCriteria({ ctx, task, checklist, evidence: '' })).approved).toBe(false);
    expect(ctx.llm.calls).toHaveLength(1);
  });

  it('propagates a cancellation raised during the settling turn', async () => {
    const controller = new AbortController();
    const ctx = { ...makeCtx(), signal: controller.signal };
    ctx.llm.enqueue(contradictory);
    ctx.llm.enqueue(() => { controller.abort(new Error('cancelled')); throw new Error('aborted'); });
    await expect(reviewAcceptanceCriteria({ ctx, task, checklist, evidence: '' })).rejects.toThrow('cancelled');
  });

  it('refuses a batch that says true beside an unmet criterion, whatever its flag', async () => {
    const ctx = makeCtx();
    const mixed = [met[0]!, missing[1]!];
    ctx.llm.enqueue(reply(mixed, true));
    const reviewed = await reviewAcceptanceCriteria({ ctx, task, checklist, evidence: '' });
    expect(reviewed).toEqual({ approved: false, reasoning: `c6: ${missing[1]!.reason}`, criteria: mixed });
  });

  // The production path of the incident: root approval, three concurrent
  // batches, one of them contradictory, then its settling turn.
  it('delivers through root acceptance once the contradictory batch is settled as approved, and refuses when it is not', async () => {
    const required = Array.from({ length: 3 }, (_, i) => ({ id: `c${i + 1}`, behaviour: `Required behavior ${i + 1}`, check: { kind: 'review' as const } }));
    const judged = (ids: typeof required) => ids.map(item => ({ id: item.id, met: true, reason: `Focused evidence for ${item.id}` }));
    for (const settledApproval of [true, false]) {
      const ctx = makeCtx();
      ctx.llm.enqueue(reply(judged(required)));
      ctx.llm.enqueue({ ...reply([]), text: jsonText({ approved: false, reasoning: 'Both are supported; one doubt raised and dismissed.', criteria: judged(required.slice(0, 2)) }) });
      ctx.llm.enqueue(reply(judged(required.slice(2))));
      ctx.llm.enqueue(reply(judged(required.slice(0, 2)), settledApproval));
      const accepted = await acceptRootResult({ actor, task, result, ctx, floor: [], phaseCoverage: [],
        checklist: required, checklistOrigin: { source: 'user' } });
      expect(ctx.llm.calls).toHaveLength(4);
      expect(ctx.llm.calls[3]!.role).toBe('verdict-repair');
      expect(accepted.approved).toBe(settledApproval);
      expect(accepted.checklist?.map(item => item.judgement?.met)).toEqual([true, true, true]);
    }
  });

  it('propagates transport failure and cancellation instead of fabricating an approval', async () => {
    const ctx = makeCtx();
    ctx.llm.enqueue(() => { throw new Error('provider unavailable'); });
    await expect(reviewAcceptanceCriteria({ ctx, task, checklist, evidence: '' })).rejects.toThrow('provider unavailable');
    const aborted = { ...makeCtx(), signal: AbortSignal.abort(new Error('cancelled')) };
    await expect(reviewAcceptanceCriteria({ ctx: aborted, task, checklist, evidence: '' })).rejects.toThrow('cancelled');
    expect(aborted.llm.calls).toHaveLength(0);
  });

  it.each([true, false])('reviews every criterion after a global refusal and preserves it (focused approval=%s)', async focusedApproval => {
    const ctx = makeCtx();
    const required = Array.from({ length: 5 }, (_, i) => ({ id: `c${i + 1}`, behaviour: `Required behavior ${i + 1}`, check: { kind: 'review' as const } }));
    ctx.llm.enqueue({ ...reply(required.map(item => ({ id: item.id, met: true, reason: 'global claim' })), false),
      text: jsonText({ approved: false, reasoning: 'GLOBAL_DEFECT_SENTINEL', scope: 'ephemeral', modifications: {} }) });
    for (const batch of [required.slice(0, 2), required.slice(2, 4), required.slice(4)]) ctx.llm.enqueue(req => {
      expect(req.userContent).not.toContain('GLOBAL_DEFECT_SENTINEL');
      expect(req.userContent).not.toContain('MODEL_SUCCESS_SENTINEL');
      return reply(batch.map(item => ({ id: item.id, met: focusedApproval, reason: `Focused evidence for ${item.id}` })), focusedApproval);
    });
    const accepted = await acceptRootResult({ actor, task, result, ctx, floor: [], phaseCoverage: [],
      checklist: required, checklistOrigin: { source: 'user' } });
    expect(ctx.llm.calls).toHaveLength(4);
    expect(accepted.approved).toBe(false);
    expect(accepted.reasoning).toContain('GLOBAL_DEFECT_SENTINEL');
    expect(accepted.checklist?.map(item => item.judgement?.met)).toEqual(Array(5).fill(focusedApproval));
    const remediation = remediationTask(task, accepted);
    expect(remediation.inputs?.['rootAcceptanceRefusal']).toBe(accepted.reasoning);
    if (!focusedApproval) {
      for (const item of required) expect(accepted.reasoning).toContain(`Focused evidence for ${item.id}`);
      expect(remediation.inputs).not.toHaveProperty('rootRemediationScope');
    }
  });

  // Run c6193f29 (2026-12-01): the remediation repaired a failing suite, the
  // host recorded three passing ones, and the acceptor refused the delivery on
  // the first pass's failure, quoted from the refusal left in `inputs`.
  it('judges the pass after a refusal without the earlier pass\'s refusal, scope or landing', async () => {
    const ctx = makeCtx();
    ctx.llm.enqueue(reply(missing, false));
    ctx.llm.enqueue(reply(missing, false));
    const refused = await acceptRootResult({ actor, task: { ...task, inputs: { data: 'original source data' } }, result, ctx,
      floor: [], phaseCoverage: [], checklist, checklistOrigin: { source: 'user' } });
    const answered = remediationTask({ ...task, inputs: { data: 'original source data' } },
      { ...refused, reasoning: 'STALE_REFUSAL_SENTINEL' });
    const followUp = { ...answered, inputs: { ...answered.inputs, rootRemediationScope: { instruction: 'STALE_SCOPE_SENTINEL' },
      inheritedChecksNoLongerPassing: [{ id: 'i1', summary: 'STALE_LISTING_SENTINEL' }],
      [DEPENDENCY_LANDING_INPUT]: { notStarted: [], instruction: 'complete it', checks: [{ status: 'failed', details: 'STALE_LANDING_SENTINEL' }] } } };
    expect(answered.inputs?.['rootAcceptanceRefusal']).toBe('STALE_REFUSAL_SENTINEL');
    const second = makeCtx();
    second.llm.enqueue(reply(met));
    second.llm.enqueue(reply(met));
    const accepted = await acceptRootResult({ actor, task: followUp, result, ctx: second, floor: [], phaseCoverage: [],
      checklist, checklistOrigin: { source: 'user' } });
    expect(accepted.approved).toBe(true);
    expect(second.llm.calls).toHaveLength(2);
    for (const call of second.llm.calls) {
      for (const stale of ['STALE_REFUSAL_SENTINEL', 'STALE_SCOPE_SENTINEL', 'STALE_LANDING_SENTINEL', 'rootAcceptanceRefusal'])
        expect(call.userContent).not.toContain(stale);
      expect(call.userContent).toContain('original source data');
    }
    // The acceptor reads the typed inherited block, never the earlier listing.
    expect(second.llm.calls[0]?.userContent).not.toContain('STALE_LISTING_SENTINEL');
    // The planner of that pass still reads all three.
    expect(followUp.inputs).toHaveProperty('rootAcceptanceRefusal');
  });

  it('does not add paid checks to a drafted or landed delivery', async () => {
    for (const mode of ['drafted', 'landed'] as const) {
      const ctx = makeCtx();
      ctx.llm.enqueue(reply(mode === 'landed' ? missing : met));
      const accepted = await acceptRootResult({ actor, task, result: mode === 'landed' ? markLanded(result, [{ description: 'pending' }]) : result,
        ctx, floor: [], phaseCoverage: [], checklist, checklistOrigin: { source: mode === 'drafted' ? 'drafted' : 'user' } });
      expect(accepted.approved).toBe(true);
      expect(ctx.llm.calls).toHaveLength(1);
    }
  });
});


describe('root review disagreement on observed evidence', () => {
  const fixture = JSON.parse(readFileSync(new URL('./fixtures/reading-log-review-2026-10-11.json', import.meta.url), 'utf8')) as {
    observation: string; globalVerdict: { approved: boolean; reasoning: string; criteria: Array<{id: string; met: boolean; reason: string}> };
    focusedCriterion: { id: string; behaviour: string; judgement: { met: boolean; reason: string } };
  };
  const required = [{ id: 'c7', behaviour: fixture.focusedCriterion.behaviour, check: { kind: 'review' as const } }];
  const supported = [{ id: 'c7', ...fixture.focusedCriterion.judgement }];
  const candidate: Result = { ...result, output: {}, evidence: [{ source: 'transport-observed',
    eventId: '41d53d99-f274-414d-a650-2d684a078e23', tool: 'validate_html', observed: fixture.observation }] };
  const accept = (ctx: ReturnType<typeof makeCtx>) => acceptRootResult({ actor, task, result: candidate, ctx,
    floor: [], phaseCoverage: [], checklist: required, checklistOrigin: { source: 'user' } });
  const prepare = () => {
    const ctx = makeCtx();
    ctx.llm.enqueue({ ...reply(supported, false), text: jsonText({ ...fixture.globalVerdict, scope: 'ephemeral', modifications: {} }) });
    ctx.llm.enqueue(reply(supported));
    return ctx;
  };

  it.each([true, false])('re-reads the production conflict once and honors a remaining whole-task defect (approval=%s)', async approved => {
    const ctx = prepare();
    ctx.llm.enqueue(req => {
      expect(req.userContent).toContain(fixture.observation);
      expect(req.userContent).toContain('ROOT REVIEW DISAGREEMENT');
      expect(req.userContent).toContain(fixture.focusedCriterion.judgement.reason);
      expect(req.userContent).toContain('including problems outside the checklist');
      expect(req.tools).toBeUndefined();
      expect(req.executor).toBeUndefined();
      return { ...reply(supported, approved), text: jsonText({ approved, reasoning: approved ? 'The cited 1280px assertion passed.' : 'The plain-text title executes an injected handler.',
        criteria: supported, scope: 'ephemeral', modifications: {} }) };
    });
    const verdict = await accept(ctx);
    expect(verdict.approved).toBe(approved);
    if (!approved) expect(verdict.reasoning).toContain('injected handler');
    expect(ctx.llm.calls).toHaveLength(3);
  });

  it.each(['invalid', 'truncated', 'missing', 'duplicate', 'unmet', 'provider'])('retains refusal after an unusable reread: %s', async mode => {
    const ctx = prepare();
    ctx.llm.enqueue(() => {
      if (mode === 'provider') throw new Error('provider unavailable');
      if (mode === 'invalid') return { ...reply(supported), text: 'not JSON' };
      if (mode === 'truncated') return { ...reply(supported), stopReason: 'max_tokens' };
      return reply(mode === 'missing' ? [] : mode === 'duplicate' ? [...supported, ...supported] : supported.map(j => ({ ...j, met: false })));
    });
    const verdict = await accept(ctx);
    expect(verdict.approved).toBe(false);
    if (mode === 'unmet') expect(verdict.checklist?.[0]?.judgement?.met).toBe(false);
    // An unparseable reread gets one reformat turn (2026-10-24), answered here
    // by the same non-JSON reply; the refusal still stands.
    expect(ctx.llm.calls).toHaveLength(mode === 'invalid' ? 4 : 3);
  });

  it('propagates cancellation from the conflict reread', async () => {
    const controller = new AbortController();
    const ctx = { ...prepare(), signal: controller.signal };
    ctx.llm.enqueue(() => { controller.abort(new Error('cancelled')); throw controller.signal.reason; });
    await expect(accept(ctx)).rejects.toThrow('cancelled');
  });

  it('does not reopen acceptance over a listed inherited regression', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'atoma-review-inherited-'));
    try {
      writeFileSync(join(dir, 'index.html'), '<button id="keep">Keep</button>');
      const start = snapshotStartingWorkspace(dir);
      writeFileSync(join(dir, 'index.html'), '<p>Removed</p>');
      const baseline = { selected: 1, considered: 1, kept: 1, cannotRun: 0 };
      const ctx = { ...prepare(), startingWorkspace: { start, now: () => snapshotDeliveredWorkspace(dir, start) },
        inheritedChecks: { ready: Promise.resolve(), baseline: async () => baseline,
          compare: async () => ({ baseline, replayed: 1, stillPassing: 0, flaky: 0, notReplayed: 0,
            listed: [{ check: { file: 'index.html', interactions: [{ type: 'click' as const, selector: '#keep' }], smoke: '(() => ({ok: true}))()' },
              cause: 'element-missing' as const, detail: 'Keep button is missing' }] }),
          reseeded: () => undefined, waiting: () => undefined } };
      expect((await accept(ctx)).approved).toBe(false);
      expect(ctx.llm.calls).toHaveLength(2);
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });
});


describe('refused criterion disagreements reach remediation', () => {
  it('does not let a holistic approval discharge a missing temporal assertion', async () => {
    const ctx = makeCtx();
    const required = [{ id: 'c1', behaviour: 'Refresh rows and retain errors without a transient stale overwrite', check: { kind: 'review' as const } }];
    const reason = 'Final fresh rows cannot exclude an old response rendering before them. Assert after consumption while fresh response is blocked.';
    ctx.llm.enqueue(reply([{ id: 'c1', met: true, reason: 'Suite passed' }]));
    ctx.llm.enqueue(reply([{ id: 'c1', met: false, reason }], false));
    const original = { description: required[0]!.behaviour, criteria: phaseCriteriaOf(required, 'user') };
    const verdict = await acceptRootResult({ actor, task: original, result, ctx, floor: [], phaseCoverage: [],
      checklist: required, checklistOrigin: { source: 'user' } });
    expect(verdict.approved).toBe(false);
    expect(verdict.checklist?.[0]?.judgement?.met).toBe(false);
    expect(remediationTask(original, verdict).criteria).toEqual(original.criteria);
    expect(ctx.llm.calls).toHaveLength(2);
  });
  const fixture = JSON.parse(readFileSync(new URL('./fixtures/attica-criterion-disagreement-2026-10-21.json', import.meta.url), 'utf8')) as {
    goal: string;
    checklist: Array<{ id: string; behaviour: string; check: { kind: 'review' } }>;
    globalVerdict: { approved: boolean; reasoning: string };
    focusedVerdicts: Array<{ approved: boolean; reasoning: string }>;
  };

  it('keeps the recorded test-coverage disagreement open beside the rejected entrypoint criterion', async () => {
    const ctx = makeCtx();
    for (const verdict of [fixture.globalVerdict, ...fixture.focusedVerdicts]) {
      ctx.llm.enqueue({ ...reply([]), text: jsonText(verdict) });
    }
    const original = { description: fixture.goal, criteria: phaseCriteriaOf(fixture.checklist, 'user') };
    const accepted = await acceptRootResult({ actor, task: original, result, ctx, floor: [], phaseCoverage: [],
      checklist: fixture.checklist, checklistOrigin: { source: 'user' } });
    expect(accepted.approved).toBe(false);
    expect(accepted.reasoning).toContain('excludes actual suites');
    expect(accepted.checklist?.find(item => item.id === 'c3')?.judgement?.met).toBe(false);
    expect(accepted.checklist?.find(item => item.id === 'c4')?.judgement).toBeUndefined();
    const followUp = remediationTask(original, accepted);
    expect(followUp.criteria?.map(item => item.id)).toEqual(['c3', 'c4']);
    expect(followUp.inputs).not.toHaveProperty('rootRemediationScope');
    expect(ctx.llm.calls).toHaveLength(3);
  });

  it('does not record a focused approval as resolved when the existing disagreement reread fails', async () => {
    const ctx = makeCtx();
    const required = [{ id: 'c1', behaviour: 'The existing browser assertion passes.', check: { kind: 'review' as const } }];
    ctx.llm.enqueue(reply([{ id: 'c1', met: false, reason: 'The assertion is missing.' }], false));
    ctx.llm.enqueue(reply([{ id: 'c1', met: true, reason: 'The assertion is visible.' }]));
    ctx.llm.enqueue(() => { throw new Error('provider unavailable'); });
    const original = { description: 'Preserve browser coverage.', criteria: phaseCriteriaOf(required, 'user') };
    const accepted = await acceptRootResult({ actor, task: original, result, ctx, floor: [], phaseCoverage: [],
      checklist: required, checklistOrigin: { source: 'user' } });
    expect(accepted.approved).toBe(false);
    expect(accepted.checklist?.[0]?.judgement).toBeUndefined();
    expect(remediationTask(original, accepted).criteria).toEqual(phaseCriteriaOf(required, 'user'));
    expect(ctx.llm.calls).toHaveLength(3);
  });
});
