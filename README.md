<div align="center">

# <img src="src/viz/public/favicon.svg" width="40" height="40" alt="" align="top"> atoma

### Audit how AI agent work was produced and checked.

Ask for a drawing, a sound, a report, a data study, a proof or a piece of
software. atoma coordinates AI agents to produce it, checks the result against
what you asked for, and keeps a record of every step. It is offered for
auditing that work, not for producing it at the lowest cost:
[on the tasks measured](#the-cost-premise-measured), one agent was as correct
or more correct, and atoma cost 6.6 to 10.4 times as much.

**[Open atoma.run →](https://atoma.run)**

[Demo](#watch-the-demo) · [What a run leaves to audit](#what-a-run-leaves-to-audit) · [What was measured](#the-cost-premise-measured) · [Use it](#use-it) · [Features](docs/features.md) · [Status](#status) · [Documentation](#documentation)

[![CI](https://github.com/atoma-run/atoma/actions/workflows/ci.yml/badge.svg)](https://github.com/atoma-run/atoma/actions/workflows/ci.yml)
[![License: AGPL v3](https://img.shields.io/badge/License-AGPL_v3-blue.svg)](LICENSE)
[![XERJ Corpus Hub contributor](https://hub.xerj.org/contributors/mgtf/badge.svg)](https://hub.xerj.org/contributors/mgtf)

</div>

> [!WARNING]
> **atoma is under active development.** Organisations are designed to be
> isolated from one another (projects, workspaces, traces and previews), but
> the platform has not been independently audited and we cannot yet guarantee
> that isolation, or the absence of other security defects, under every
> condition. **Do not include confidential, personal or otherwise sensitive
> data in your goals, uploaded files or generated applications**, whether on
> [atoma.run](https://atoma.run) or on a self-hosted instance exposed to others.
> Use the hosted service to evaluate the product, not to process data you could
> not afford to see leak. See [SECURITY.md](SECURITY.md) to report a vulnerability.

## Watch the demo

Explore a two-run business scenario, three-tier coordination, MCP integration
and the cost breakdown by tier and model in this four-minute walkthrough. The
film predates the [measurements on the current release](#the-cost-premise-measured).
Where it says atoma helps minimise model costs, take the breakdown for what it
is: a way to see what a run spent, not a saving.

https://github.com/user-attachments/assets/3c21219f-9696-4f96-abc8-82944faf5eac

[Download the high-quality video (23 MB)](https://github.com/atoma-run/atoma/raw/refs/heads/main/screenshots/demo-film-v12/atoma-presentation-v12.mp4)

## What a run leaves to audit

Every run keeps a record of how its result was produced and checked. By
default a run goes through three tiers of agents: a planner breaks the goal
into phases, supervisors check each phase, and workers do the work with tools.
Every hand-off between tiers follows one protocol: a plan, a verdict on the
plan, the work, a verdict on the work. The record holds:

- **The criteria, fixed before planning.** A project run can carry up to
  twelve acceptance criteria. The host stores the list before planning starts
  and nothing can change it afterwards. Before delivery, a separate check
  reviews the final result against the goal and these criteria.
- **Who did each step, and what it cost.** Each step is stored with the agent
  and model behind it, its tokens and its cost.
- **The evidence behind each verdict.** Supervisors check results with
  evidence the run produced: files, command exit codes, HTTP probes and
  browser checks. They never replay shell commands a model wrote.
- **Routing and approvals.** The bounded decisions along the way, such as
  which agent takes a task or whether a plan is approved, are taken by
  [Decision](docs/features.md#decision-handles-bounded-decisions), TypeSafe's
  Jev model. The timeline records them with their latency and separate cost.
- **A post-mortem.** The analyst writes a cited post-mortem of each finished
  run.

The timeline shows all of it in order, in a console available in thirteen
languages, on desktop and mobile, and MCP clients read the same record. A
delivered or incomplete run of a project created in atoma can be rerun on
other models with the same goal, criteria and starting workspace, so you can
compare cost, time and result. Read
**[How atoma works](docs/how-it-works.md)** for the architecture, execution
boundaries and verification design, and **[Features](docs/features.md)** for
each capability in detail.

<img width="1920" height="902" alt="A project's runs in the atoma console: each run with its status, cost, tokens and calls, and the cost by model tier" src="https://github.com/user-attachments/assets/a3fc105c-46e6-4447-a169-cba9b351c370" />

## The cost premise, measured

atoma began from a premise about cost. A frontier model plans, a mid-tier
model supervises, and cheap models do the bulk of the work. Components that
keep succeeding earn the right to skip reviews, and verified work is distilled
into recipes and scripts that later runs reuse. The first runs would pay for
the supervision and later runs would recover it, until atoma cost less than
giving the same goal to one frontier agent.

**Fifteen controlled rounds** compared atoma with a single agent on build and
maintenance tasks. Rounds 1–12 (August 2026) predate the 2026-08-18 state
reset and are [historical narrative](benchmark/). Rounds 13 to 15 and a
control-only calibration (2026-10-31 and 2026-11-01) measured the current
release as it ships, three tiers on `gpt-5.6-luna`, `gpt-5.6-terra` and
`gpt-5.6-sol`, against one `gpt-5.6-terra` agent and one `gpt-5.6-sol` agent.

| Task | One agent | atoma, three tiers |
| --- | --- | --- |
| Maintenance of a three-file CLI (rounds 13 and 14) | 7 of 7 correct with either model | 6 of 7 correct, at 7.7 to 10.4 times the cost |
| Four repairs in a real repository (calibration) | 12 of 12 correct | not run: nothing was left to improve |
| An HTML detection function one agent gets wrong half the time (round 15) | 3 of 6 correct | 3 of 6 correct, at 6.6 times the cost |

**On the evidence so far, the premise does not hold.** The supervision thesis
is refuted on the whole range tested on the current release: on every task
family measured, supervision buys no correctness, and it multiplied the cost.
The overhead is the supervision itself: in round 13, planning took half of
what the runs spent and the work itself a tenth. The mechanisms meant to
recover it did not: the cost per run rose across both atoma series, and in
round 13 no phase ran without a model call. The range tested runs from a
one-minute maintenance task to repairs in a real repository. Larger builds
have not been measured on the current release.

What the three tiers do leave behind is the
[record described above](#what-a-run-leaves-to-audit). The single agent atoma
was measured against is one tool loop that certifies its own result.

That is what atoma is offered for today: **auditing how agent work was
produced and checked**, not producing it at the lowest cost. It suits
reviewing an agent workflow before relying on it, comparing model mixes on the
same goal, and keeping a verification record beside a deliverable. The rounds
measured cost and correctness. They did not measure what that record is worth.
On the tasks measured, if the cheapest correct result is the goal, one capable
agent is the better tool.

The consequence registered with round 15 was to make a single agent the
product's default. On 2026-11-10 the project owner decided against it. The
three-tier split stays the default, on [atoma.run](https://atoma.run) and in
this repository, and the single-agent default built for that consequence stays
unmerged on the
[`feat/direct-depth`](https://github.com/atoma-run/atoma/tree/feat/direct-depth)
branch. Read the [decision](docs/decisions/three-tiers-stay-2026-11-10.md),
the [protocol](benchmark/PROTOCOL.md), [round 13](benchmark/ROUND13.md),
[round 14](benchmark/ROUND14.md), [round 15](benchmark/ROUND15.md) and the
[calibration](benchmark/calibration-2026-10-31/CALIBRATION.md).

## Use it

**On atoma.run.** Start at **[atoma.run](https://atoma.run)**: open
**Projects → Talk to Atoma**, describe the project or the change you want,
review the proposed goal and acceptance criteria, then follow the run and
preview its result. Project runs use the configured model accounts and consume
model quota or incur API charges. See
[what teams ask for, and a run step by step](docs/use-cases.md).

**From your own agent, over MCP.** The console serves an HTTP MCP endpoint at
`https://<your-instance>/mcp` (`https://atoma.run/mcp` on the hosted service).
Compatible clients such as Claude Code or Codex can create projects, draft run
goals, start runs, pass acceptance criteria, request reruns and read traces,
costs and diagnostics. **Sixty-four tools.** The visible subset depends on the
caller's role. See the
[MCP connection and authorization guide](docs/mcp-oauth.md).

**On your own machine.** This repository holds the open-source engine and
console. Use the pinned Node version. Runs and the full test suite require
macOS or Linux; on Windows, use WSL2 with its own checkout on ext4.

```bash
git clone https://github.com/atoma-run/atoma.git
cd atoma
nvm install && nvm use
npm ci
npm run release:check
npm run doctor
```

The [install guide](docs/install.md) continues with model providers, a first
run and the local console. [Atoma Compute](docs/compute.md) runs the workspace
on a paired macOS or Windows computer, and the
[packaged stack](docs/packaged-stack.md) hosts an instance for others.

## Status

atoma is an evolving open-source system. Its web console, project runs,
acceptance criteria, comparison reruns, GitHub import and publication, result
previews and MCP endpoint are in use on [atoma.run](https://atoma.run). Runs
go through the three-tier split by default, and that is not changing: expect a
run to cost [several times](#the-cost-premise-measured) what one agent would
spend on the same goal. See the [changelog](CHANGELOG.md) for what changed.

**One catalogue, shared by every run.** An instance keeps one agent registry,
one skill catalogue and one set of trust counters, and every run reads and
writes them, whichever organisation started it. What one team's run works out
is offered to the next team's run. Projects, workspaces, traces and searchable
documents stay scoped to their organisation. This is the design, and it has a
price: prompts and recipes a run writes, including wording derived from a
document it was given, are readable by other organisations' runs. An instance
therefore suits teams that accept pooling what their runs learn. The hosted
service states this in its [shared-learning terms](docs/platform-commons-terms.md).

Local file-tool containment is not shell isolation; use the container backend
for isolated execution. A platform admin can read across organisations, and
mutually untrusted tenants are not a supported deployment shape. Verification
provides evidence for review, not a guarantee that a generated application is
ready for production.

<details>
<summary>Repository facts</summary>

<!-- atoma:facts:begin -->
<!-- Generated from this checkout by `npm run docs:facts -- --apply`. Do not edit by hand. -->

| Read out of this checkout | |
| --- | --- |
| Version | `0.5.1` |
| Node | 24.20+ (`.nvmrc` 24.20.0, `engines` >=24) |
| Subsystems under their own contract | 20 |
| MCP tools | 64 |
| Curated agent names | 118 molecules · 40 cells · 20 tissues |
| Controlled benchmark rounds | 15 (`benchmark/RESULT.md` + `ROUND<n>.md`) |
| Interface locales | 13 catalogs — 1 source, 12 translated |

<!-- atoma:facts:end -->

</details>

## Documentation

Browse the [documentation index](docs/README.md) for every current guide,
from [features](docs/features.md), [use cases](docs/use-cases.md) and
[how atoma works](docs/how-it-works.md) to [installation](docs/install.md),
deployment and operations, and the [archive](records/README.md) for historical
designs, reviews and release evidence.

## License

atoma is **free and open-source software** under the
[GNU Affero General Public License, version 3](LICENSE) (`AGPL-3.0-only`).
If you distribute a modified version, or run one that users interact with over
a network, you must offer those users its source under the same licence.
Unmodified use, including internal production use and hosting, carries no
obligation beyond keeping the notices. A commercial licence is available from
the author for organisations that cannot accept the AGPL; contributors grant
the rights that make this possible through the [CLA](CLA.md), which also
commits the project to remaining under an OSI-approved licence.

Contributions start with [`CONTRIBUTING.md`](CONTRIBUTING.md). Vulnerabilities
go through [`SECURITY.md`](SECURITY.md), not the issue tracker. The hosted
service at [atoma.run](https://atoma.run) publishes its
[shared-learning service terms and operator contact](docs/platform-commons-terms.md)
separately from the software licence.

Model providers are called with the credentials you supply, under each
provider's own terms. The `@anthropic-ai/claude-agent-sdk` dependency is
distributed by Anthropic under its own licence, and the 3D assets under
`src/viz/public/` carry their CC0 and CC-BY-4.0 notices beside the files.

Copyright 2026 Matthieu Foillard.

---

**[Explore atoma.run →](https://atoma.run)**
