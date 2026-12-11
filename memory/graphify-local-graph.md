---
name: graphify-local-graph
description: "A local code graph of this repo lives in graphify-out/ on the Mac; query it for symbol structure before grepping, and know what it does not cover"
metadata:
  node_type: memory
  type: reference
  originSessionId: 7bfe24eb-8fcb-4d52-9ac7-483f22ee4f0d
  modified: 2026-12-10T19:42:35.663Z
---

A local Graphify graph of this checkout lives in `graphify-out/graph.json` (Mac only, built 2026-12-10, not tracked: listed in `.git/info/exclude`). Query it with the uv-installed CLI:

- `~/.local/share/uv/tools/graphifyy/bin/graphify explain "<symbol>"` — definition (file and line), importers, callers, linked tests. About 500 bytes for a symbol that otherwise costs several greps and file excerpts.
- `graphify path "<A>" "<B>"` — shortest link between two symbols or concepts.
- `graphify query "<question>" --budget N` — broad neighbourhood; noisy on hub symbols (392 nodes for `startTaskInternal`), so prefer `explain` on a named symbol.

**Use it for:** where a symbol is defined, who imports or calls it, which tests import it, which `docs/` decision or subsystem `AGENTS.md` names it. **Do not use it for:** literal strings, config values, anything about to be edited (read the code), or `calls` edges marked `INFERRED` (verify in source; same-named methods are only told apart by a numeric suffix).

**Coverage (since 2026-12-11):** all code, including `src/viz/client-gl/`, `scripts/` and the viz tests; only `records/`, `benchmark/` and `scripts/demo-film/` are out. `.graphifyignore` (pushed for the hosted Graphify's 25,000-node Free limit) still excludes those folders, and the local graph re-includes them through negated patterns in `graphify-out/.graphify_build.json` (`excludes`: `!scripts/`, `!src/viz/client-gl/`, `!tests/**/*viz*`, `scripts/demo-film/`) — the hook and incremental updates read that file; `.graphify_build_state.json` is a different file and editing its `excludes` does nothing. Documents only from `docs/` and `src/**/AGENTS.md`. `memory/`, the root README and plugin docs were never read into it.

**Freshness:** `graphify hook install` put four untracked hooks in `.husky/` (post-commit, post-checkout, post-merge, post-rewrite; also in `.git/info/exclude`). After a commit they re-extract the changed code files in the background, no model, about 10 s; log in `~/.cache/graphify-rebuild.log`. Documents are not refreshed by the hook: that needs `/graphify . --update`, which spends subagent tokens (the first build cost about 1.87M, see [[shared-claude-session-limit]]). Uncommitted edits are not in the graph.

**Why:** the owner asked on 2026-12-10 for a way to spend fewer tokens walking the code.

**How to apply:** check `graphify-out/graph.json` exists, then try `explain` first for a structural question about a named symbol; fall back to grep when the answer is empty, the file is in an excluded folder, or the file changed since the last commit. `graphify hook install` also edits the tracked `.gitattributes` and sets `merge.graphify.*` in git config; both were reverted here because `graph.json` is not tracked — revert them again after any reinstall. A script that calls `graphify.extract.extract` needs an `if __name__ == '__main__':` guard, or its worker processes re-run the whole script.

The hosted Graphify (MCP `graphify`, workspace on the Free plan, repository `atoma-run/atoma`) is separate: it indexes `main` on GitHub and produced the duplicate-body findings; an Obsidian export of the local graph is at `~/vaults/atoma-graph` and is a frozen copy.
