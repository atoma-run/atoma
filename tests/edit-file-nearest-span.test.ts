import { describe, it, expect } from 'vitest';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ToolSandbox } from '../src/tools/sandbox.js';
import { editFileTool, findNearestSpan } from '../src/tools/builtin.js';

/**
 * MEASURED MOTIVATION, and the honest limit of it.
 *
 * Across 122 archived traces there were 50 `edit_file` "old_string not found"
 * failures. The double-escape branch fired on only SEVEN: in the other 43 the
 * argument un-escapes to something still absent, so the model was not
 * mis-escaping a span it had — it was reconstructing one it half-remembered.
 * 31 of those 43 were `.atoma-probes.json`, a file the model merges into and
 * which compiled verification scripts also rewrite behind its back, so any
 * remembered span goes stale.
 *
 * Those historical calls CANNOT be replayed as a regression suite: the file
 * state at the time depended on shell side effects the trace does not record
 * (a `node _skill_*.mjs` run rewriting the manifest). An attempt to replay
 * them reported an implausible 50/50 and was discarded rather than quoted.
 * These cases are therefore constructed to match the failure SHAPES observed
 * in those traces, not lifted from them.
 */
describe('findNearestSpan — hand back real bytes instead of "go read the file"', () => {
  it('recovers the true span when only indentation differs', () => {
    const file = 'function a() {\n    return 1;\n}\n';
    // The model remembers two-space indentation; the file has four.
    const got = findNearestSpan(file, 'function a() {\n  return 1;\n}');
    expect(got?.how).toBe('whitespace');
    expect(got?.span).toContain('    return 1;');
  });

  it('recovers real bytes when the remembered span diverges partway', () => {
    const file = 'const cfg = {\n  "name": "csvstat",\n  "version": "2.0.0"\n};\n';
    // Right opening, wrong version — the classic half-remembered edit.
    const got = findNearestSpan(file, 'const cfg = {\n  "name": "csvstat",\n  "version": "1.0.0"\n}');
    expect(got?.how).toBe('anchor');
    expect(got?.span).toContain('"version": "2.0.0"');
  });

  it('returns null when nothing in the file resembles the span', () => {
    // Guards against confidently echoing an irrelevant region: a wrong-file
    // edit must say so, not hand back unrelated bytes.
    expect(findNearestSpan('completely unrelated content here\n', 'export function zzz() { return 42; }')).toBeNull();
  });

  it('refuses an anchor too short to mean anything', () => {
    // "const " occurs, but six characters is not evidence of intent.
    expect(findNearestSpan('const x = 1;\n', 'const somethingEntirelyDifferentAndLong = 99;')).toBeNull();
  });

  it('does not guess when the whitespace-insensitive match is ambiguous', () => {
    const file = 'a = 1;\nb = 2;\na = 1;\n';
    const got = findNearestSpan(file, 'a  =  1;');
    // Two candidate regions — falls through to the anchor path or nothing,
    // but must never claim the unique-whitespace diagnosis.
    expect(got?.how).not.toBe('whitespace');
  });

  it('handles an empty span without throwing', () => {
    expect(findNearestSpan('anything', '')).toBeNull();
  });

  it('returns the matched region, not an earlier occurrence of its first word', () => {
    const file = 'return wrong;\nfunction f() {\n  return correct;\n}\n';
    expect(findNearestSpan(file, 'return  correct;')).toEqual({ how: 'whitespace', span: 'return correct;' });
  });
});

describe('edit_file error messages carry bytes, not instructions', () => {
  const withFile = async (content: string, fn: (t: ReturnType<typeof editFileTool>) => Promise<void>) => {
    const root = mkdtempSync(join(tmpdir(), 'atoma-edit-'));
    try {
      writeFileSync(join(root, 'f.txt'), content);
      await fn(editFileTool({ sandbox: new ToolSandbox(root) }));
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  };

  it('replays every failed edit of the third resolver run without changing a byte', async () => {
    const fixture = JSON.parse(readFileSync(new URL('../benchmark/dependency-resolver-2026-10-05/edit-cases.json', import.meta.url), 'utf8')) as {
      snapshots: string[]; cases: Array<{ eventId: string; snapshot: number; args: Record<string, unknown>; diagnosis: string }>;
    };
    expect(fixture.cases).toHaveLength(20);
    for (const entry of fixture.cases) {
      const content = fixture.snapshots[entry.snapshot]!;
      await withFile(content, async t => {
        let message = '';
        try { await t.execute({ ...entry.args, path: 'f.txt' }); }
        catch (error) { message = (error as Error).message; }
        expect(message, entry.eventId).toContain(entry.diagnosis === 'ambiguous'
          ? 'old_string matches 2 times' : 'Candidate regions ignoring whitespace');
        expect(await t.execute({ path: 'f.txt', old_string: content, new_string: content }))
          .toMatchObject({ unchanged: true });
      });
    }
  });

  it('echoes the real region when the span is misremembered', async () => {
    await withFile('const cfg = {\n  "version": "2.0.0"\n};\n', async (t) => {
      await expect(
        t.execute({ path: 'f.txt', old_string: 'const cfg = {\n  "version": "1.0.0"\n}', new_string: 'x' })
      ).rejects.toThrow(/REAL bytes[\s\S]*2\.0\.0/);
    });
  });

  it('names indentation specifically when that is the whole problem', async () => {
    await withFile('function a() {\n\t\treturn 1;\n}\n', async (t) => {
      await expect(
        t.execute({ path: 'f.txt', old_string: 'function a() {\n  return 1;\n}', new_string: 'x' })
      ).rejects.toThrow(/ignoring whitespace/);
    });
  });

  const refusal = (t: ReturnType<typeof editFileTool>, old_string: string) =>
    t.execute({ path: 'f.txt', old_string, new_string: 'x' }).then(() => { throw new Error('edit applied'); }, (error: Error) => error.message);
  const jsonSample = (message: string) => JSON.parse(/as a JSON string: (".*")$/.exec(message)?.[1] ?? '""') as string;

  // Run 3a171cf3 (2026-12-05): the echoed region held U+202F, the model read
  // it back as a plain space and re-sent the span that had just failed.
  it('names a space that only looks plain and spells it in ASCII', async () => {
    const line = (space: string) => `expect(formatSharePercent(5, 7)).toBe('71,4 %'.replace(' ', '${space}'));\n`;
    const file = `test('share', () => {\n  ${line('\u202f')}});\n`;
    await withFile(file, async (t) => {
      const failure = await refusal(t, line(' '));
      expect(failure).toContain('ignoring whitespace');
      expect(failure).toContain('U+202F (file 1, old_string 0)');
      expect(failure).toContain('in new_string wherever the replacement keeps it');
      // The escape is spelled out in ASCII, where the echo alone shows a blank,
      // and what it decodes to is the file's own text.
      expect(failure).toContain(String.raw`.replace(' ', '\u202f'));`);
      expect(file).toContain(jsonSample(failure));
      expect(jsonSample(failure)).toContain('\u202f');
    });
  });

  it('adds no such note when the spaces were sent right and the indentation was not', async () => {
    await withFile('<p>\n        Prix\u00a0: 12\u202f€ pour 3\u00a0pièces\n</p>\n', async (t) => {
      const failure = await refusal(t, '<p>\n  Prix\u00a0: 12\u202f€ pour 3\u00a0pièces\n</p>');
      expect(failure).toContain('ignoring whitespace');
      expect(failure).not.toContain('prints like a plain space');
    });
    await withFile('function a() {\n\t\treturn 1;\n}\n', async (t) => {
      expect(await refusal(t, 'function a() {\n  return 1;\n}')).not.toContain('prints like a plain space');
    });
  });

  it('counts each kind against what was sent, on a span that diverges as well', async () => {
    await withFile('const label = "Prix\u00a0: 12\u202f€ pour 3\u00a0pièces, version 2";\n', async (t) => {
      const failure = await refusal(t, 'const label = "Prix\u00a0: 12 € pour 3 pièces, version 1";');
      expect(failure).toContain('closest region');
      expect(failure).toContain('U+00A0 (file 2, old_string 1), U+202F (file 1, old_string 0)');
    });
  });

  it('finds the space past the echo cap and never splits a surrogate pair in its sample', async () => {
    const body = Array.from({ length: 40 }, (_, i) => `    step(${i}); // ${'x'.repeat(12)}`).join('\n');
    const file = `function long() {\n${body}\n    return '${'🙂'.repeat(16)}1\u202f%';\n}\n`;
    await withFile(file, async (t) => {
      const failure = await refusal(t, file.replaceAll('    ', '  ').replace('\u202f', ' ').trimEnd());
      expect(failure).toContain('truncated');
      expect(failure).toContain('U+202F (file 1, old_string 0)');
      const sample = jsonSample(failure);
      expect(file).toContain(sample);
      // No lone surrogate: every high one is followed by its low one.
      expect(sample).not.toMatch(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/);
    });
  });

  it('names an escape that arrived with two backslashes, and the reverse', async () => {
    await withFile("const pct = '71,4\u202f%';\n", async (t) => {
      const failure = await refusal(t, String.raw`const pct = '71,4\u202f%';`);
      expect(failure).toContain('two backslashes');
      expect(failure).toContain('ONE backslash');
      expect(failure).toContain('No edit was applied');
    });
    await withFile(String.raw`const pct = '71,4\u202f%';` + '\n', async (t) => {
      const failure = await refusal(t, "const pct = '71,4\u202f%';");
      expect(failure).toContain('the file holds the six characters of its source escape');
    });
  });

  it('spells look-alike spaces as escapes in ambiguous candidate regions and says what they are', async () => {
    await withFile('a\u00a0= 1;\nb = 2;\na\u00a0= 1;\n', async (t) => {
      const failure = await refusal(t, 'a  =  1;');
      expect(failure).toContain(String.raw`old_string candidate: "a\u00a0= 1;`);
      expect(failure).toContain('stands for one space character of the file');
      expect(failure).not.toContain('\u00a0');
    });
  });

  it('says "wrong file or stale content" when nothing resembles the span', async () => {
    // The one case where telling the model to re-read is the right answer.
    await withFile('totally different\n', async (t) => {
      await expect(
        t.execute({ path: 'f.txt', old_string: 'export function alpha() { return 1; }', new_string: 'x' })
      ).rejects.toThrow(/no region of the file resembles it/);
    });
  });

  it('still prefers the double-escape diagnosis when that is provable', async () => {
    await withFile('line one\nline two\n', async (t) => {
      await expect(
        t.execute({ path: 'f.txt', old_string: 'line one\\nline two', new_string: 'x' })
      ).rejects.toThrow(/DOUBLE-ESCAPED/);
    });
  });

  it('a successful edit is unaffected by any of this', async () => {
    const root = mkdtempSync(join(tmpdir(), 'atoma-edit-ok-'));
    try {
      writeFileSync(join(root, 'f.txt'), 'alpha\nbeta\n');
      const t = editFileTool({ sandbox: new ToolSandbox(root) });
      await t.execute({ path: 'f.txt', old_string: 'beta', new_string: 'gamma' });
      expect(readFileSync(join(root, 'f.txt'), 'utf8')).toBe('alpha\ngamma\n');
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it('exposes both exact source regions for the resolver whitespace/escape failure', async () => {
    const file = String.raw`const input=JSON.stringify(x)+'\\n'; const expected=JSON.stringify(y)+'\\n';`;
    await withFile(file, async t => {
      let message = '';
      try { await t.execute({ path: 'f.txt', old_string: String.raw`+ '\\n'`, new_string: String.raw`+'\n'` }); }
      catch (error) { message = (error as Error).message; }
      expect(message).toContain('Candidate regions ignoring whitespace');
      expect(message).not.toContain('no region');
      const candidates = message.split('\n').filter(line => line.startsWith('old_string candidate: '))
        .map(line => JSON.parse(line.slice('old_string candidate: '.length)) as string);
      expect(candidates).toHaveLength(2);
      for (const candidate of candidates) expect(file).toContain(candidate);
      // Correct exact payload via JSON transport, with explicit replace_all.
      await t.execute(JSON.parse(JSON.stringify({ path: 'f.txt', old_string: String.raw`+'\\n'`,
        new_string: String.raw`+'\n'`, replace_all: true })) as Record<string, unknown>);
    });
  });

  it('refuses a missing replacement instead of deleting a matched span', async () => {
    await withFile('keep me', async t => {
      await expect(t.execute({ path: 'f.txt', old_string: 'keep' })).rejects.toThrow(/new_string/);
      expect(await t.execute({ path: 'f.txt', old_string: 'keep me', new_string: 'keep me' }))
        .toMatchObject({ unchanged: true });
    });
  });
});

describe('the probe manifest is not hand-editable', () => {
  it('refuses edit_file on it and names record_probe', async () => {
    // 31 of the 50 archived failures were this one file: a merged JSON record
    // that compiled scripts also rewrite, so a remembered span is stale by
    // construction. Made impossible rather than diagnosed.
    const root = mkdtempSync(join(tmpdir(), 'atoma-edit-man-'));
    try {
      writeFileSync(join(root, '.atoma-probes.json'), '{"version":1,"entries":[]}');
      const t = editFileTool({ sandbox: new ToolSandbox(root) });
      await expect(
        t.execute({ path: '.atoma-probes.json', old_string: '[]', new_string: '[{}]' })
      ).rejects.toThrow(/record_probe/);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it('leaves every other json file editable', async () => {
    const root = mkdtempSync(join(tmpdir(), 'atoma-edit-pkg-'));
    try {
      writeFileSync(join(root, 'package.json'), '{"version":"1.0.0"}');
      const t = editFileTool({ sandbox: new ToolSandbox(root) });
      await t.execute({ path: 'package.json', old_string: '1.0.0', new_string: '2.0.0' });
      expect(readFileSync(join(root, 'package.json'), 'utf8')).toContain('2.0.0');
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});
