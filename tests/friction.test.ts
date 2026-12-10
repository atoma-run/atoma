import { describe, it, expect, afterEach } from 'vitest';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  frictionSignature,
  extractFrictionEvents,
  computeFrictionRows,
  familyMapFromCsvText,
  runWasApproved,
} from '../src/viz/friction.js';
import { friction } from '../src/mcp/readers.js';
import type { VizRun } from '../src/viz/trace.js';

/**
 * The friction REPORT (the diagnostic stage that survived the 2026-08-07
 * adversarial pass — the runtime sensor itself was rejected, 0/6 root-caused
 * friction classes were learnable technique). The normalisation cases below
 * are the refutation's literal counter-examples: signatures that fragmented
 * when they should group, and pseudo-recurrences that grouped when they
 * should be told apart.
 */

function toolEv(over: Record<string, unknown>): Record<string, unknown> {
  return { id: 'e', ts: 1, kind: 'tool', llmEventId: 'l', name: 'run_shell', args: {}, durationMs: 1, ...over };
}

function run(events: Record<string, unknown>[], over: Partial<VizRun> = {}): VizRun {
  return {
    id: over.id ?? 'r1',
    label: 'test',
    task: { description: 't' },
    startedAt: '2026-08-07T00:00:00Z',
    endedAt: '2026-08-07T00:01:00Z',
    events: events as never,
    ...over,
  };
}

describe('frictionSignature — the refutation counter-examples', () => {
  it('groups the edit_file class across DIFFERENT quoted filenames, keeping the extension', () => {
    const a = frictionSignature('edit_file', 'edit_file: old_string not found in "index.html". It must match…');
    const b = frictionSignature('edit_file', 'edit_file: old_string not found in "other.html". It must match…');
    const c = frictionSignature('edit_file', 'edit_file: old_string not found in ".atoma-probes.json". It must match…');
    expect(a).toBe(b);
    expect(a).not.toBe(c); // extension survives: .html class ≠ .json class
    expect(a).toContain('"<file.html>"');
    expect(c).toContain('"<file.json>"');
  });

  it('groups the ESM class across line numbers (single digit!), harness prefixes and paths', () => {
    const a = frictionSignature(
      'run_shell',
      '[SERVER ERR] file:///Users/x/dev/atoma/build/app/server.js:1\nconst http = require(\'http\');\nReferenceError: require is not defined'
    );
    const b = frictionSignature(
      'run_shell',
      '[server error] file:///Users/x/dev/atoma/build/app.prev3/server.js:12\nconst http = require(\'http\');\nReferenceError: require is not defined'
    );
    expect(a).toBe(b);
  });

  it('collapses ports, PIDs and hex ids', () => {
    const a = frictionSignature('run_shell', 'Error: listen EADDRINUSE: address already in use :::8000');
    const b = frictionSignature('run_shell', 'Error: listen EADDRINUSE: address already in use :::52341');
    expect(a).toBe(b);
    expect(frictionSignature('t', 'run deadbeef01 failed')).toBe(frictionSignature('t', 'run 01beefdead failed'));
  });

  it('does NOT mistake version strings for filenames (letter-initial extension rule)', () => {
    const s = frictionSignature('run_shell', 'expected "1.0.0" in output');
    expect(s).not.toContain('<file.');
  });
});

describe('extractFrictionEvents — severity tiers', () => {
  it('thrown = hard; run_shell exit≠0 = soft; fetch_url non-2xx results NEVER count', () => {
    const r = run([
      toolEv({ name: 'edit_file', error: 'edit_file: old_string not found in "x.json".' }),
      toolEv({ name: 'run_shell', result: { exitCode: 1, stdout: '', stderr: 'boom' } }),
      toolEv({ name: 'run_shell', result: { exitCode: 0, stdout: 'ok', stderr: '' } }),
      // Deliberate error-case probe: a 404 the harness EXPECTS. Not friction.
      toolEv({ name: 'fetch_url', result: { ok: false, status: 404, body: 'not found' } }),
      toolEv({ name: 'fetch_url', error: 'timeout after 10000ms' }), // thrown DOES count
      toolEv({ name: 'validate_html', result: { ok: false, errors: ['smoke check failed: false'] } }),
    ]);
    const evs = extractFrictionEvents(r, 'r1.json');
    expect(evs.map((e) => [e.tool, e.severity])).toEqual([
      ['edit_file', 'hard'],
      ['run_shell', 'soft'],
      ['fetch_url', 'hard'],
      ['validate_html', 'soft'],
    ]);
  });
});

describe('computeFrictionRows — pseudo-recurrence unmasking', () => {
  it('validate_html smoke failures share one signature but distinctArgs exposes them', () => {
    const r = run([
      toolEv({ name: 'validate_html', args: { smoke: 'window.__test.score === 3' }, result: { ok: false, errors: ['smoke check failed: false'] } }),
      toolEv({ name: 'validate_html', args: { smoke: 'document.title.length > 0' }, result: { ok: false, errors: ['smoke check failed: false'] } }),
      toolEv({ name: 'validate_html', args: { smoke: 'grid.cells === 64' }, result: { ok: false, errors: ['smoke check failed: false'] } }),
    ]);
    const rows = computeFrictionRows(extractFrictionEvents(r, 'r1.json'));
    expect(rows).toHaveLength(1);
    expect(rows[0]!.events).toBe(3);
    expect(rows[0]!.distinctArgs).toBe(3); // one text, three unrelated assertions
  });

  it('aggregates across runs and counts approved runs separately', () => {
    const err = { name: 'edit_file', error: 'edit_file: old_string not found in "a.json".' };
    const approved = run([toolEv(err)], { id: 'rA' });
    const rejected = run(
      [
        toolEv(err),
        { id: 'v', ts: 2, kind: 'llm', role: 'validate-result', response: '{"approved": false, "reasoning": "no"}' },
      ],
      { id: 'rB' }
    );
    const cancelled = run([toolEv(err)], { id: 'rC', cancelled: true });
    const evs = [
      ...extractFrictionEvents(approved, 'a.json'),
      ...extractFrictionEvents(rejected, 'b.json'),
      ...extractFrictionEvents(cancelled, 'c.json'),
    ];
    const rows = computeFrictionRows(evs, new Map([['a.json', 'http'], ['b.json', 'cli']]));
    expect(rows).toHaveLength(1);
    expect(rows[0]!.runs).toBe(3);
    expect(rows[0]!.approvedRuns).toBe(1); // only rA
    expect(rows[0]!.families).toEqual(['?', 'cli', 'http']);
  });
});

describe('runWasApproved', () => {
  it('mirrors the learning machinery exclusions: cancelled, degraded, errored, rejected', () => {
    expect(runWasApproved(run([]))).toBe(true);
    expect(runWasApproved(run([], { cancelled: true }))).toBe(false);
    expect(runWasApproved(run([], { degraded: true }))).toBe(false);
    expect(runWasApproved(run([], { error: 'watchdog' }))).toBe(false);
    expect(runWasApproved({ ...run([]), endedAt: undefined })).toBe(false);
    const rej = run([{ id: 'v', ts: 1, kind: 'llm', role: 'validate-plan', response: '{"approved": false}' }]);
    expect(runWasApproved(rej)).toBe(false);
    const appr = run([{ id: 'v', ts: 1, kind: 'llm', role: 'validate-plan', response: '{"approved": true}' }]);
    expect(runWasApproved(appr)).toBe(true);
  });
});

describe('familyMapFromCsvText — the burn-in CSV parser both reports share', () => {
  it('reads trace → family by header name, in any column order, trimming cells', () => {
    const csv = 'id, trace ,cost,family\n1, a.json ,0.1, http \n2,b.json,0.2,cli\n';
    expect([...familyMapFromCsvText(csv)]).toEqual([
      ['a.json', 'http'],
      ['b.json', 'cli'],
    ]);
  });

  it('skips blank lines and rows with an empty trace or family', () => {
    const csv = 'trace,family\n\na.json,http\n,cli\nc.json,\n   \n';
    expect([...familyMapFromCsvText(csv)]).toEqual([['a.json', 'http']]);
  });

  it('is empty for an absent file, a header alone, or a header missing either column', () => {
    expect(familyMapFromCsvText('').size).toBe(0);
    expect(familyMapFromCsvText('trace,family\n').size).toBe(0);
    expect(familyMapFromCsvText('trace,cost\na.json,1\n').size).toBe(0);
    expect(familyMapFromCsvText('family,cost\nhttp,1\n').size).toBe(0);
  });
});

describe('friction family attribution through both production readers', () => {
  const cwd = process.cwd();
  const savedRuns = process.env['ATOMA_RUNS_DIR'];
  let root: string | undefined;

  afterEach(() => {
    process.chdir(cwd);
    if (savedRuns === undefined) delete process.env['ATOMA_RUNS_DIR'];
    else process.env['ATOMA_RUNS_DIR'] = savedRuns;
    if (root) rmSync(root, { recursive: true, force: true });
    root = undefined;
  });

  function fixture(): { runs: string; csv: string } {
    root = mkdtempSync(join(tmpdir(), 'atoma-friction-family-'));
    const runs = join(root, 'runs');
    mkdirSync(runs);
    mkdirSync(join(root, 'burnin'));
    const failing = toolEv({ name: 'edit_file', error: 'edit_file: old_string not found in "x.json".' });
    writeFileSync(join(runs, 'a.json'), JSON.stringify(run([failing], { id: 'rA' })));
    writeFileSync(join(runs, 'b.json'), JSON.stringify(run([failing], { id: 'rB' })));
    const csv = join(root, 'burnin', 'results.csv');
    writeFileSync(csv, 'family,cost,trace\nhttp,0.1,a.json\n');
    return { runs, csv };
  }

  it('the MCP friction reader names families from the cwd-relative burn-in CSV', () => {
    const { runs } = fixture();
    process.env['ATOMA_RUNS_DIR'] = runs;
    process.chdir(root!);
    const report = friction() as { hard: { families: string[] }[] };
    expect(report.hard).toHaveLength(1);
    expect(report.hard[0]!.families).toEqual(['?', 'http']);
  });

  it('npm run friction names families from its --csv file', () => {
    const { runs, csv } = fixture();
    const child = spawnSync('npx', ['tsx', 'src/cli/friction.ts', '--dir', runs, '--csv', csv, '--tier', 'hard'], {
      cwd,
      encoding: 'utf8',
    });
    expect(child.status, child.stderr).toBe(0);
    expect(child.stdout).toContain('[families: ?,http]');
  });
});
