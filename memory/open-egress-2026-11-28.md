---
name: open-egress-2026-11-28
description: "2026-11-28 owner decision: applications Atoma serves reach any public destination by default; shipped 13053a39 + 5628daf9, Compute 0.5.292 admitted"
metadata:
  node_type: memory
  type: project
  originSessionId: e5cadb6b-26b6-4c4d-98ae-6c7919e7beec
  modified: 2026-11-28T09:54:20.793Z
---

2026-11-28: the owner chose OPEN egress by default over a per-project allowlist ("Ouvre tout par défaut"), after the DVF dashboard could not call a public API without an operator edit. Shipped and deployed:

- 13053a39: preview and hosted PAGES admit every HTTPS destination (CSP `https:`/`wss:`), hosted Node previews get a `*` proxy. `ATOMA_PREVIEW_ALLOWED_HOSTS` set to a list (even empty) restores the exact-list mode; prod leaves it unset.
- 5628daf9: a persistently hosted Node server gets a public-only proxy (decided by the hosting launcher from ITS env, `hosting.env`); Compute devices get `openEgress` only when they advertise `preview-open-egress`.
- Also 7da8f1e1: a Compute Vite source classified `static` is built when its root page loads a `.ts/.tsx/.jsx/.vue` module (blank DVF preview).

Production actions done with the owner's consent that day: `0.5.292` plus worker digests `48857c0a…`/`13c97be3…` admitted in `atoma.env` (backup `atoma.env.before-compute-0.5.292-20261128T094845Z`, executor + web restarted); `hosting.env` re-pinned to the existing image `atoma-hosting:recovery-20261111` (`sha256:98ac8cd1…`, backup `hosting.env.before-image-20261128T095009Z`) because the old pin `sha256:7057759b…` no longer existed on the host, so no Node/static app could be hosted. Compute 0.5.292 installed on the Mac (0.5.284 kept in `~/.atoma/compute-app-backups`).

**Why:** a customer's application must work without asking anyone to approve a domain.
**How to apply:** do not re-propose per-host approval; each of the three commits went through an adversarial review ([[no-cooling-off]]). A hosted app's egress proxy is never part of "running". Not covered: raw-socket clients (no proxy), a running hosted deployment until its next update. Worktree git hooks do not run (no `.husky/_`): lint by hand; CI's `invalidate-range` blanks stale locales. Related: [[host-models-claude-2026-11-27]].
