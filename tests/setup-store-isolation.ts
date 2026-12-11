import { afterEach, beforeEach } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { closeStoreHandles } from '../src/core/stores.js';

/**
 * ONE FRESH STORE PER TEST for every default reader and writer.
 *
 * Both names of the product store are pinned to the same per-test file:
 * `ATOMA_LEDGER_DB` (the handle-less writers) and `ATOMA_DB_PATH` (every
 * `storeDbPath()` caller — the MCP readers, `PlatformSettingsStore.open()`,
 * the runner's default). Pinning only the first left the second on
 * `./atoma.db`: an MCP operator-run start validated its input through
 * `platformLimitsFor()`, which CREATED a partial `./atoma.db` holding only
 * `platform_settings`, and a later `atoma_registry_list` in another file read
 * it and failed on "no such table" — an order-dependent suite that, in a
 * developer checkout, opened the real store (code review 2026-10-09 1.10).
 *
 * `vitest.config.ts` pins `ATOMA_LEDGER_DB` to one file under `node_modules`
 * so that no test appends to the developer's real store. That was enough
 * while the file only received lifecycle events, which nothing counts except
 * in tests that set their own path. Since 2026-09-18 (W4) skill trust is rows
 * in that same store, keyed by fixed-string namespaces the suite reuses
 * everywhere (`Water/s`, `Ammonia/x`, `molecule-a/…`) — and those rows outlive
 * the per-test `mkdtemp` roots, because `rmSync` deletes bodies, not rows.
 * Shared across files running in parallel forks, the one file would make
 * every exact-count assertion order- and worker-dependent.
 *
 * So each test gets its own store, structurally, the way it always got its
 * own skills root. A test that sets `ATOMA_LEDGER_DB` in its own `beforeEach`
 * still wins: file-level hooks run before a describe's. Cached handles are
 * closed BEFORE the path changes, so no registry can hold a connection to a
 * store the next test no longer names; every default handle is re-resolved
 * per call through `openStoreHandle`'s path-keyed cache for exactly this
 * reason. A handle opened in `beforeAll` or at module scope would be closed
 * after the first test — none does today, and one that did would be wrong.
 *
 * THE SKILLS ROOT IS PINNED WITH THE STORE, since 2026-12-11. "The way it
 * always got its own skills root" was true only of tests that passed one. A
 * project coordinator built without `skillsDir` resolved `./skills`, and its
 * startup reconciliation imported the developer's real legacy counter
 * sidecars into this per-test store, renamed them `_meta.imported.json`, and
 * the store was deleted with the test: the counters were gone and the files
 * said they had been imported. Eighteen test files did it. One store pairs
 * with one catalog, so the pair is isolated together.
 */
let current: string | undefined;

beforeEach(() => {
  closeStoreHandles();
  current = mkdtempSync(join(tmpdir(), 'atoma-test-store-'));
  process.env['ATOMA_LEDGER_DB'] = join(current, 'store.db');
  process.env['ATOMA_DB_PATH'] = join(current, 'store.db');
  process.env['ATOMA_SKILLS_DIR'] = join(current, 'skills');
});

afterEach(() => {
  closeStoreHandles();
  if (current) {
    // Windows keeps a file busy while any non-cached handle is open; the
    // temp directory is disposable either way.
    try { rmSync(current, { recursive: true, force: true }); } catch { /* EBUSY/EPERM */ }
    current = undefined;
  }
});
