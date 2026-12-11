import { afterEach, describe, expect, it } from 'vitest';
import Database from 'better-sqlite3';
import { existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { AuthStore } from '../src/auth/store.js';
import { closeStoreHandles, skillsDirPath } from '../src/core/stores.js';
import { ProjectRunCoordinator } from '../src/projects/coordinator.js';
import { ProjectStore } from '../src/projects/store.js';
import { IMPORTED_META_FILENAME } from '../src/skills/metaStore.js';
import { LEGACY_META_FILENAME } from '../src/skills/registry.js';

/**
 * A coordinator's startup reconciliation imports legacy counter sidecars into
 * its store and renames them. Run against the wrong catalog, that is a loss:
 * the suite once reconciled the developer's `./skills` into per-test stores
 * that were deleted with the test (2026-12-11).
 */
const roots: string[] = [];

afterEach(() => {
  closeStoreHandles();
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

function plant(catalog: string): string {
  const dir = join(catalog, 'molecule-a', 'recipe');
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'SKILL.md'), '---\nid: recipe\ndescription: A recipe.\nkind: llm\n---\nBody.\n', 'utf8');
  writeFileSync(join(dir, LEGACY_META_FILENAME), JSON.stringify({ successes: 3, failures: 1, updatedAt: '2026-01-01T00:00:00.000Z' }), 'utf8');
  return dir;
}

describe('the catalog a coordinator reconciles', () => {
  it('is isolated from the working directory in every test', () => {
    expect(resolve(skillsDirPath())).not.toBe(resolve('./skills'));
    expect(resolve(skillsDirPath()).startsWith(realpathSync(tmpdir())) || resolve(skillsDirPath()).startsWith(tmpdir())).toBe(true);
  });

  it('is the process catalog when the run environment does not name one', () => {
    const root = realpathSync(mkdtempSync(join(tmpdir(), 'atoma-coordinator-skills-')));
    roots.push(root);
    const dbPath = join(root, 'atoma.db');
    AuthStore.open(dbPath);
    const recipe = plant(skillsDirPath());
    // The shape the suite uses everywhere: an environment built for the run's
    // child, and no `skillsDir`.
    new ProjectRunCoordinator({
      store: ProjectStore.open(dbPath),
      dbPath,
      projectsRoot: root,
      hostEnv: { PATH: process.env['PATH'] },
    });
    expect(existsSync(join(recipe, LEGACY_META_FILENAME))).toBe(false);
    expect(existsSync(join(recipe, IMPORTED_META_FILENAME))).toBe(true);
    const db = new Database(dbPath, { readonly: true });
    try {
      expect(db.prepare('SELECT successes, failures FROM skill_meta WHERE namespace = ? AND skill_id = ?').get('molecule-a', 'recipe'))
        .toEqual({ successes: 3, failures: 1 });
    } finally {
      db.close();
    }
  });

  it('is the one the run environment names, before the process catalog', () => {
    const root = realpathSync(mkdtempSync(join(tmpdir(), 'atoma-coordinator-skills-')));
    roots.push(root);
    const dbPath = join(root, 'atoma.db');
    AuthStore.open(dbPath);
    const named = plant(join(root, 'named-skills'));
    const processRecipe = plant(skillsDirPath());
    new ProjectRunCoordinator({
      store: ProjectStore.open(dbPath),
      dbPath,
      projectsRoot: root,
      hostEnv: { PATH: process.env['PATH'], ATOMA_SKILLS_DIR: join(root, 'named-skills') },
    });
    expect(existsSync(join(named, IMPORTED_META_FILENAME))).toBe(true);
    expect(existsSync(join(processRecipe, LEGACY_META_FILENAME))).toBe(true);
  });
});
