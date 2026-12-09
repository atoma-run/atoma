import { describe, expect, it } from 'vitest';
import { Atom, type Supervisor } from '../src/core/atom.js';
import { attestingExecutor, createAttestationLog } from '../src/core/attestation.js';
import { superviseLoop, type SupervisionHooks } from '../src/core/supervisor.js';
import { parentSuiteDataFiles, parentTestSuiteDigest, type ParentTestSuite } from '../src/contracts/parentTests.js';
import { renderParentTestsBlock } from '../src/atoms/parentTestsBlock.js';
import type { Plan, Result, RunContext, Task, Tier, ToolExecutor, Verdict } from '../src/core/types.js';
import { makeCtx } from './helpers.js';
import { makePlan } from './helpers/factories.js';

/**
 * Run c2a237fd (2026-12-08): a verification-only subtask's suite asserted that
 * a seed data file has a field it does not have; the cell, taking the subtask
 * over, added the field to that file and the suite passed. The host now says
 * so to the reviewers above, as a fact; nothing it decides changes.
 */

const FIXTURE = 'src/data/fixtures/dvf-commune-sample.fixture.json';
const SUITE: ParentTestSuite = {
  requirement: 'fixture files are readable and valid JSON',
  cwd: '.',
  source: [
    "import { test, expect } from 'vitest';",
    "import { readFileSync } from 'node:fs';",
    "test('fixture files are readable and valid JSON', () => {",
    `  const dvf = JSON.parse(readFileSync('${FIXTURE}', 'utf8'));`,
    "  expect(dvf[0]).toHaveProperty('mois');",
    '});',
  ].join('\n'),
};
const DIGEST = parentTestSuiteDigest(SUITE);

describe('parentSuiteDataFiles', () => {
  it('names the data files a suite reads or imports by literal path, resolved from its cwd', () => {
    expect(parentSuiteDataFiles(SUITE)).toEqual([FIXTURE]);
    expect(parentSuiteDataFiles({ ...SUITE, cwd: 'app', source: [
      "import rows from './data/rows.json' with { type: 'json' };",
      "const csv = readFileSync(`../shared/prices.csv`, 'utf8');",
      "const yaml = readFileSync('./conf/routes.yaml', 'utf8');",
    ].join('\n') })).toEqual(['app/conf/routes.yaml', 'app/data/rows.json', 'shared/prices.csv']);
  });

  it('leaves out configuration, host files, code modules and paths that climb out of the workspace', () => {
    expect(parentSuiteDataFiles({ ...SUITE, source: [
      "readFileSync('package.json', 'utf8');",
      "readFileSync('tsconfig.build.json', 'utf8');",
      "readFileSync('vite.config.json', 'utf8');",
      "readFileSync('.atoma-probes.json', 'utf8');",
      "import { render } from './src/presentation.ts';",
      "readFileSync('../outside.json', 'utf8');",
    ].join('\n') })).toEqual([]);
  });
});

class Writer extends Atom implements Supervisor<Writer> {
  readonly model = 'mock';
  constructor(readonly tier: Tier, name: string, private readonly writes: readonly string[], private readonly tool = 'edit_file', private readonly restored = false) {
    super({ name, ordinal: 0, systemPrompt: '', tools: [], params: {} });
  }
  async plan(): Promise<Plan> {
    return makePlan();
  }
  async execute(_task: Task, _plan: Plan, ctx: RunContext): Promise<Result> {
    for (const path of this.writes) await ctx.tools!.execute(this.tool, { path, old_string: 'a', new_string: 'b', content: 'x' });
    return { output: this.name, summary: this.name, trace: [], producedBy: { tier: this.tier, name: this.name, viaFallback: false },
      ...(this.restored ? { readOnlyRestoration: { restoration: { restored: [], removed: [] }, summary: this.name } as never } : {}) };
  }
  async validatePlan(): Promise<Verdict> {
    return { approved: true, reasoning: 'plan reviewed' };
  }
  async validateResult(): Promise<Verdict> {
    return { approved: true, reasoning: 'semantic review' };
  }
}

/** The fixed runner passes the suite; an edit reports what a real edit_file does. */
function workspace(status: 'passed' | 'failed' = 'passed'): ToolExecutor {
  return {
    has: (name) => name === 'run_shell' || name === 'edit_file' || name === 'write_file',
    execute: async (name, args) => name === 'edit_file' || name === 'write_file'
      ? { ok: true, path: args['path'], replacements: 1 }
      : { suiteDigest: DIGEST, workspaceDigest: 'w1', subjectDigest: 's1', status, cause: 'ran', passed: status === 'passed' ? 1 : 0,
        failed: status === 'passed' ? 0 : 1, skipped: 0, details: '[]' },
  };
}

async function supervise(writes: readonly string[], task: Task, options: {
  readonly sibling?: readonly string[]; readonly tool?: string; readonly restored?: boolean; readonly status?: 'passed' | 'failed';
} = {}) {
  const log = createAttestationLog();
  const ctx: RunContext = { ...makeCtx(), attestations: log, currentBranchId: 'lane-1', tools: attestingExecutor(workspace(options.status), log, 'lane-1') };
  // A sibling lane writing the same file at the same time is not this execution.
  for (const path of options.sibling ?? []) await attestingExecutor(workspace(), log, 'lane-2')!.execute('edit_file', { path });
  const hooks: SupervisionHooks<Writer> = { applyByScope: async (child) => child, branchOnEscalation: async () => undefined };
  const result = await superviseLoop(new Writer(2, 'Cell', []), new Writer(1, 'Molecule', writes, options.tool, options.restored), task, ctx, hooks);
  return { result, observation: result.parentTests?.at(-1) };
}

describe('a suite whose own data the execution changed (run c2a237fd)', () => {
  const TASK: Task = { description: 'Sequential integration check: run the checks and report.', acceptanceTests: SUITE };

  const FACT = `host fact: the execution this suite verified edited ${JSON.stringify(FIXTURE)}, a data file this suite reads, which its task does not declare among its outputs.`;

  it('marks the passed observation, shows it to the root as a neutral fact, and changes nothing else', async () => {
    const { result, observation } = await supervise([`./${FIXTURE}`, 'test-server.mjs'], TASK);
    expect(observation).toMatchObject({ status: 'passed', suiteDataEdited: [FIXTURE] });
    expect(result.producedBy).toMatchObject({ name: 'Molecule', viaFallback: false });
    const root = renderParentTestsBlock(result.parentTests!, { tier: 'root' });
    expect(root).toContain(FACT);
    // Framed like every line of the block: nothing a path holds can open a section.
    expect(root.split('\n').filter((line) => line.includes('host fact')).every((line) => line.startsWith('  '))).toBe(true);
    // A phase reviewer's refusal would carry it into the child's next pass: never shown there.
    expect(renderParentTestsBlock(result.parentTests!, { tier: 'phase' })).not.toContain('host fact');
  });

  it('reads the edited path the way the sandbox resolves it', async () => {
    for (const written of [`/${FIXTURE}`, 'src/data/./fixtures//dvf-commune-sample.fixture.json', 'src/data/x/../fixtures/dvf-commune-sample.fixture.json']) {
      expect((await supervise([written], TASK)).observation?.suiteDataEdited).toEqual([FIXTURE]);
    }
  });

  it('keeps a marked pass apart from an unmarked twin of the same workspace', async () => {
    const { observation } = await supervise([FIXTURE], TASK);
    const twin = { ...observation!, suiteDataEdited: undefined, observedAt: (observation!.observedAt ?? 0) + 1 };
    expect(renderParentTestsBlock([observation!, twin], { tier: 'root' })).toContain(FACT);
  });

  it('says nothing when the task declares the file or its directory, a write may create it, a read-only phase restored it, or the suite failed', async () => {
    expect((await supervise([FIXTURE], { ...TASK, outputs: ['src/data/fixtures/'] })).observation?.suiteDataEdited).toBeUndefined();
    expect((await supervise([FIXTURE], TASK, { tool: 'write_file' })).observation?.suiteDataEdited).toBeUndefined();
    expect((await supervise([FIXTURE], TASK, { restored: true })).observation?.suiteDataEdited).toBeUndefined();
    const failed = await supervise([FIXTURE], TASK, { status: 'failed' });
    expect(failed.result.parentTests?.every((observation) => observation.suiteDataEdited === undefined)).toBe(true);
  });

  it('says nothing when the task declares the file, when another file changed, or when another lane changed it', async () => {
    expect((await supervise([FIXTURE], { ...TASK, outputs: [`./${FIXTURE}`] })).observation?.suiteDataEdited).toBeUndefined();
    expect((await supervise(['src/presentation.ts', 'README.md'], TASK)).observation?.suiteDataEdited).toBeUndefined();
    expect((await supervise([], TASK, { sibling: [FIXTURE] })).observation?.suiteDataEdited).toBeUndefined();
    const plain = await supervise(['src/presentation.ts'], TASK);
    expect(renderParentTestsBlock(plain.result.parentTests!, { tier: 'root' })).not.toContain('host fact');
  });
});
