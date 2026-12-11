import { describe, expect, it } from 'vitest';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { AtomRegistry } from '../src/registry/atomRegistry.js';
import { openDb } from '../src/registry/db.js';
import { renderTable } from '../src/cli/table.js';
import { makeTools } from './helpers/factories.js';

describe('renderTable', () => {
  it('sizes each column to its widest cell and rules the header', () => {
    const out = renderTable(
      ['name', 'n'],
      [
        ['Water', '1'],
        ['Carbon dioxide', '12'],
      ]
    );
    expect(out.split('\n')).toEqual([
      'name            n ',
      '--------------  --',
      'Water           1 ',
      'Carbon dioxide  12',
    ]);
  });

  it('keeps the header width when every cell is narrower', () => {
    expect(renderTable(['created_at', 'v'], [['x', 'v10']]).split('\n')).toEqual([
      'created_at  v  ',
      '----------  ---',
      'x           v10',
    ]);
  });

  it('prints only the header and its rule for no rows', () => {
    expect(renderTable(['a', 'bb'], [])).toBe('a  bb\n-  --');
  });
});

describe('the operator CLIs print through the shared table', () => {
  it('registry list renders a seeded store as one aligned table', () => {
    const root = mkdtempSync(join(tmpdir(), 'atoma-cli-table-'));
    try {
      const dbPath = join(root, 'atoma.db');
      const db = openDb(dbPath);
      const seed = (description: string) => ({
        description,
        systemPrompt: 'Write the file.',
        tools: makeTools(['read_file']),
        params: {},
        createdBy: 'test',
      });
      const registry = new AtomRegistry(db);
      registry.create(1, seed('file scribe'));
      registry.create(2, seed('a supervisor with a longer description'));
      db.close();
      const run = spawnSync('npx', ['tsx', 'src/cli/registry.ts', 'list', '--db', dbPath], {
        encoding: 'utf8',
      });
      expect(run.status).toBe(0);
      const lines = run.stdout.trimEnd().split('\n');
      expect(lines[0]).toMatch(/^tier {2}rank +name +ord /);
      expect(lines[1]).toMatch(/^-{4} {2}-+ {2}-+/);
      expect(lines).toHaveLength(4);
      const width = lines[0]!.length;
      for (const line of lines) expect(line.length).toBe(width);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  }, 60_000);
});
