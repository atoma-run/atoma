---
name: host-models-claude-2026-11-27
description: "2026-11-27 owner dropped the Codex/ChatGPT subscription; prod host defaults, analyst and mender switched to Claude Code (sub:anthropic)"
metadata:
  node_type: memory
  type: project
  originSessionId: e5cadb6b-26b6-4c4d-98ae-6c7919e7beec
  modified: 2026-11-27T09:55:28.817Z
---

2026-11-27: the owner no longer has a ChatGPT/Codex subscription and switched to Claude Code. Prod config now:
`ATOMA_MODEL_L1=api:zai:glm-4.5-air`, `ATOMA_MODEL_L2=sub:anthropic:sonnet`, `ATOMA_MODEL_L3=sub:anthropic:opus`, `ATOMA_ANALYST_MODEL=sub:anthropic:sonnet` (atoma.env), `ATOMA_MENDER_MODEL=sub:anthropic:opus` (mender.env). Backups `*.before-claude-20261127T095419Z`. The owner's account pins are `own:anthropic:haiku/sonnet/opus`.

The analyst and the run host defaults are read by the EXECUTOR process (`atoma-executor@<rev>`), not `atoma.service`: an env change needs the executor restarted too (verify with `/proc/<pid>/environ`). The mender is `atoma-mender.service`.

The host Claude login is the owner's Enox Team account — the same limit as own:anthropic runs and my subagents ([[shared-claude-session-limit]]).

Also shipped 5c4e0957: `gpt-5.6-sol` retired from the host ChatGPT static list (host/analyst/mender `model/list` showed only terra+luna). The Codex logins and dedicated CODEX_HOMEs are left in place, unused. CI i18n still uses OPENAI_API_KEY (API billing, separate).

**Why:** run 645e404c failed on `request-rejected` from Sol; any leftover `sub:openai` pin now fails.
**How to apply:** do not propose `sub:openai`/`own:openai` models for this owner; check pins before relaunching runs. Related: [[run-speed-plan-2026-10-29]].

2026-12-06, confirmed with the owner's Z.ai console: the production host's `api:zai:glm-4.5-air` tier 1 (run titles, showcase English renditions; key "Atoma Pro…", `9570...4pvA`) goes to `https://api.z.ai/api/anthropic`, the GLM Coding Plan endpoint, so it spends the owner's Coding Plan quota, while Atoma prices it as a pay-as-you-go `api:` key. `src/projects/runTitle.ts` forbids sending another party's text through a subscription. Raised with the owner, no decision yet. The local `.env` (key "Atoma", `dce9...BaEw`) sets `ATOMA_ANALYST_MODEL=api:zai:glm-5.3`, unused since 2026-09-25.
