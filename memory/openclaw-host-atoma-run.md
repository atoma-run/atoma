---
name: openclaw-host-atoma-run
description: "OpenClaw gateway on the atoma.run VPS; 2026-12-06 updated to 2026.12.3, all four agents on the Claude subscription via claude-cli, auto-update paused, backup weekly with 3-week retention; WhatsApp relinked"
metadata:
  node_type: memory
  type: project
  originSessionId: 1756d934-2ac0-4f58-8702-b7ae9a1ebddb
  modified: 2026-12-06T12:55:36.686Z
---

OpenClaw (2026.12.3 since 2026-12-06) runs on the same Hetzner VPS as atoma (`ssh mgf@atoma.run`,
config `~/.openclaw/openclaw.json`, WhatsApp account `greek`, agents
main/maria/atoma/compta). It is the SYSTEM unit `openclaw-gateway.service`
(user mgf, `bash -lc "source nvm.sh && openclaw gateway run"`); the CLI lives in
the nvm v24.13.1 tree but re-executes under `/usr/bin/node` — call it with
`PATH=/usr/bin:$PATH`.

**2026-12-06, owner request: every agent on the Claude subscription.**
Route = the bundled `anthropic` plugin's `claude-cli` runtime (the real
`claude` binary, `/usr/bin/claude` on the gateway PATH), never an API key.
Applied with `openclaw config patch`: `anthropic` added to `plugins.allow`,
`agentRuntime: {id: "claude-cli"}` on `anthropic/claude-{opus,sonnet,haiku}-5-5`
and `anthropic/*`; main = opus-5-5, atoma + subagents + default = sonnet-5-5,
maria + compta + utilityModel = haiku-5-5 (owner chose this tiering). Backup
`openclaw.json.before-claude-20261206T123915Z`. The dead `openai/*` entries
remain only in `modelPolicy.allow`; the OpenAI API key stays for voice-note STT.

The owner logged in as mgf at 12:49 UTC (`/login` in a session on the host;
`oc.iotanet.net` is the same machine as atoma.run, with a local forward of
port 18789). Verified with real turns (`openclaw agent --agent <id>
--session-key verify-claude-20261206 --json -m <marker>`): maria, atoma and
compta answer through `claude-cli`, marker found under `~/.claude/projects`,
no Anthropic API key anywhere. `openclaw models status` still prints
`status=missing`/`indeterminate` for the native login — trust the turn.

main (Opus 5.5) first failed with "Claude Code 2.1.278 does not support this
model; 2.1.280 or newer is required": the gateway resolves `/usr/bin/claude`
first (root-owned global npm package). My `sudo npm install -g
@anthropic-ai/claude-code@latest` was refused by the session's permission
classifier; the owner ran it (2.1.337) and main answered on Opus 5.5 with NO
gateway restart. All four agents verified at 12:55 UTC. Atoma is unaffected by
that binary: it uses the Agent SDK's bundled executable.

**What I found on the way (2026-12-06):**
- The gateway had been dead since 2026-11-16 19:19 UTC: an auto-update attempt
  filled the root disk, the state DB closed, and it logged "state database read
  admission changed" every 5 s for three weeks. A restart cured it.
- The auto-update fails every 2 h since 2026-11-03 because
  `~/.cache` is group-writable (`database-schema-preflight` refuses: "No safe
  OpenClaw temp root"). With the owner's approval I set
  `update.auto.enabled: false`; `chmod g-w ~/.cache` then a manual
  `openclaw update` (to 2026.12.3) is the owner's call. See
  [[prod-root-disk-openclaw-2026-11-10]].
- WhatsApp `greek` has refused to connect since 2026-11-30 (status 405);
  after the update it reports "not linked". Needs `openclaw channels login`
  with the phone. Not fixed.

**Update to 2026.12.3 (same day, owner request).** Two blockers, in order:
(1) `~/.cache` and `~/.openclaw/tmp` were group-writable (umask 0002) —
`chmod go-w` on both; (2) the validation phase starts a CANDIDATE gateway, and
with the live gateway holding ~3 GB on an 8 GB host with full swap it never
finished (469 s, then my own `timeout 560` killed it — never wrap
`openclaw update` in a timeout). What worked: a detached script
(`nohup setsid`) that stops `openclaw-gateway.service`, runs
`openclaw update --yes`, then starts the service; 14 minutes, validation 51 s.
The Claude config and `update.auto.enabled: false` survived. It left ~3.5 GB
on the root disk (`~/.openclaw.update-captures`, three
`lib/openclaw-update-runtime-*`), which `openclaw doctor --fix` or
`openclaw update cleanup` is meant to clear. `doctor --fix` (run on owner
request, gateway stopped — it refuses while the gateway holds the state DB)
completed but freed NOTHING: its process census is "incomplete" on this
shared host, so it retains every `openclaw-update-runtime-*` (107 dirs; the
105 from 2026-10-27..11-13 = 4.4 GB, unreferenced by any process). My
`find … -exec rm -rf` of them was refused by the permission classifier;
handed to the owner.

**Automations after the switch (2026-12-06).** Agent-turn jobs without a
model follow their agent (now Claude). `compta:collecte-quotidienne`
(856e1b81) was pinned to `openai/gpt-5.6-sol`: moved to
`anthropic/claude-opus-5-5` (Sol→Opus, the owner's tiering), definition saved
in `~/.openclaw/tmp/cron-856e1b81.before-claude-20261206.json`; a manual run
succeeded through claude-cli and caught up 11–25 Nov itself. Still on the z.ai
API key, untouched pending the owner: `atoma:digest` 29eac8cf, `atoma:scout`
b7fcae29 (glm-5.3), `email:urgent-alerts` 8626fe18 (glm-4.7). The two
`atoma:digest` and two `atoma:scout` jobs are NOT duplicates (different
prompts). `openclaw automations status` → `reauthorizationRequired: 0`; the
"12 need reauthorization" doctor warning during the update was transient.
WhatsApp relinked by the owner the same day.

**main's MEMORY.md "untrusted" (analysed 2026-12-06, owner worried).**
Trust records live in `~/.openclaw/state/openclaw.sqlite`, table
`plugin_state_entries`, plugin `core:memory-artifact-provenance`. The last
write (2026-11-03 09:11, dashboard session 6ba2e05d, transcript in
`agents/main/sessions/cold/715d452e….jsonl.zst`) was the owner asking to stop
the job search: benign, no web tools; the file's sha256 still equals the
recorded hash. The quarantining cause predates it and is not recorded. The
content is the owner's own rules; the safety ones (contacts = Matthieu only,
Ioanna, casino-frontend read-only, no code to third parties) are duplicated in
USER.md, so they still load. No documented command re-trusts a file. Owner
decision pending on what to do.

**Backups (owner decision 2026-12-06: weekly, three weeks kept).** Job
`backup:openclaw-weekly` (id 48777e94…, `30 3 * * 0` Europe/Athens) runs
`~/backups/openclaw-backup.sh` into `~/openclaw-backups-private` (on sdc);
retention is `-mtime +21` in that script (previous version kept beside it).
It snapshots only the global, main and maria databases — atoma and compta are
not covered; I told the owner, no decision yet.

**How to apply:**
- `sudo -n` works for mgf (journalctl, systemctl). The owner approved this
  restart; ask again before another one.
- `openclaw config patch --file x.json --dry-run` validates before writing;
  arrays replace, `null` deletes. Plugin allow-list changes need a restart.
- The owner works on the VPS in parallel (Control UI): re-read the config
  before editing.
- OpenClaw turns draw on the same Claude limit as Atoma prod runs and my
  subagents ([[shared-claude-session-limit]], [[host-models-claude-2026-11-27]]).
See [[public-domain-atoma-run]].

2026-12-06 (another session's note, read by me the same day): between 12:43 and 13:44 UTC, before the gateway restart that put it on Claude, OpenClaw made 109 GLM calls (107 on glm-5.3), about one a minute, on the Z.ai key named "OC" (`~/.openclaw/.env` and `gateway.systemd.env`, `ZAI_API_KEY`). None since the restart. `zai/*` models remain listed in `openclaw.json` (catalogue and allow list), not as primary or fallback.
