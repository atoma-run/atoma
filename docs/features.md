# Features

[← back to the README](../README.md) · [Use cases](use-cases.md) · [How atoma works](how-it-works.md)

What a run can carry, how its models are chosen, where its results go and how
an existing agent drives it, feature by feature. atoma is offered for auditing
how agent work was produced and checked, not for producing it at the lowest
cost: the README states [what a run leaves to audit](../README.md#what-a-run-leaves-to-audit)
and [what was measured](../README.md#the-cost-premise-measured).

## Acceptance criteria you approve before launch

A project run can carry up to twelve criteria, supplied through MCP or the
CLI (`--criteria <file>`). A line such as
`GET /api/items` is an HTTP check; any other line is judged by review. The host
stores the list before planning starts and nothing can change it afterwards.
The planner is told the user wrote it, and the final check is told which HTTP
checks were actually observed on servers the run itself started.

Without a list, the run drafts one from the goal with a single call to the
cheapest model. A drafted list can only add to what the final check looks for;
it can never make a run pass.

## Finished work is never thrown away

A run that exhausts its budget after completing at least one phase, or whose
result the final check refuses after one remediation attempt, is kept as
**incomplete** rather than discarded — including when the deadline falls while
its finished work is still being checked. Its finished phases stay in the
workspace, and the console explains in plain language why it stopped and what
to do next, with the technical reasons one click away. In a project created in
atoma, the next run starts from that workspace and is told why the previous one
stopped; a project imported from GitHub starts each run from its default
branch, so unpublished changes are not carried over.

## Choose the models, then compare them

Each tier (workers, supervisors, planners) takes its own model selector, of the
form `<api|sub|own>:<vendor>:<model>`, across Anthropic, OpenAI, Google
DeepMind, xAI, Meta, Mistral, Alibaba Qwen, DeepSeek, Moonshot, Z.ai and a
self-hosted Ollama: `api:` bills a key, `sub:` the host's Claude or ChatGPT subscription,
and `own:` the member's own ChatGPT account, whose available models Settings
lists, or their own Claude Code token (beta). The operator can delegate the host subscription to named members without
making them administrators. The offered models and their per-token prices are
one versioned file, `src/core/modelCatalog.json`, kept current with
`npm run models -- refresh`: prices are a dated history, so a vendor's change
applies from its day without re-pricing what came before.

Every run records the models it was pinned to and the models the provider
actually served. A delivered or incomplete run of a project created in atoma can
be **rerun on other models** through the API or MCP: same goal, same acceptance
criteria, same starting workspace. The
rerun sits beside the project's history, so you can compare cost, time and
result; it never publishes and never seeds a later run.

## Start from your repository, publish back to it

Install the GitHub App to import a repository into a project or create a new
one, then publish delivered results to it. A project's earlier deliverables,
including Markdown, CSV, PDF and Office documents, are indexed so later runs
can search them and cite exact passages. TypeScript/JavaScript sources also expose symbols and resolved local imports through Haystack; clients use `atoma_run_search` to inspect saved versions ([scope and evaluation](code-retrieval.md)). See [GitHub App setup](github-app-setup.md).

## Verification you can read

Supervisors check results with evidence the run produced: files, command
exit codes, HTTP probes, and browser checks laid out at the viewport widths the
goal asks for. They never replay shell commands a model wrote. Every verdict,
retry and refusal is in the timeline, and the console is available in thirteen
languages, on desktop and mobile.

For an existing static page, the host also replays browser checks recorded by
earlier runs before editing begins and again before delivery. Regressions go
to the final review, which distinguishes requested changes from lost behaviour.
Read-only phases restore the files they changed, and workers read existing
files before editing them. See [inherited browser checks](decisions/inherited-checks-replay-2026-10-01.md).

## Decision handles bounded decisions

**Decision**, TypeSafe's Jev model, helps choose an agent or recipe, approve intermediate plans
and results when the evidence permits it, and avoid learning equivalent
recipes twice. It answers structured questions; the run's models still plan,
write code and explain refusals. Uncertain or unavailable answers go back to
those models, and final delivery acceptance stays independent of Decision.

The initial goal and starting repository guide the root tissue choice. Decision
selects a suitable registered L3; if the choice is uncertain or no tissue fits,
a bounded model call reuses one or requests a new capability. New tissue prompts
are authored by the platform's pinned L3 model using the platform's credentials.
The legacy `run:build` command also accepts analysis and explanation tasks.

Decision is enabled for every organisation when the host has `TYPESAFE_API_KEY`,
unless the operator sets `ATOMA_JEV=0`. Decision context, including task text
and evidence excerpts, is sent to TypeSafe as described in the
[service terms](platform-commons-terms.md#decisions-taken-by-typesafe).
The timeline records its decisions, latency and separate cost; a sample of
approvals is reviewed by the model for comparison. See the
[architecture guide](how-it-works.md#decision-bounded-decisions-beside-the-model-tiers).

## Adjust run limits without redeploying

Platform administrators can change run budgets, token and spend ceilings,
call timeouts and tool-iteration limits in Settings or with `npm run settings`.
Changes are recorded in the audit journal and apply to new runs. A token or
spend ceiling stops further model calls and preserves completed phases as an
incomplete run. See [operating run limits](automatic-deployment.md#run-limits-without-a-redeployment).

## Connect an existing agent through MCP

The console serves an HTTP MCP endpoint at `https://<your-instance>/mcp`.
Compatible clients such as Claude Code or Codex can create projects, draft run
goals from the conversation and repository context, start runs, pass acceptance
criteria, request reruns and read traces, costs and diagnostics. The Web console
also provides an integrated assistant for customers without an external agent,
and remains the place to review projects and results. Choose a personal subscription, organisation API key or configured platform API
connection; conversation usage is accounted separately from runs; see [setup and limits](integrated-assistant.md).
Conversations can continue in either direction between Atoma and an MCP client.
Use **Continue in Claude or another agent** to copy the continuation prompt;
shared messages and proposals remain private to the same account and organisation.

One endpoint supports both MCP protocol revisions 2025-11-25 and 2026-07-28.
OAuth clients can connect through browser consent, including clients identified
by a metadata URL. Project run tasks survive a client reconnect, and results
link to run resources that compatible clients can open or follow.

**One catalogue, tiered by role.** The visible subset depends on the caller's role, and the
[README](../README.md#use-it) states how many tools it holds. Compact
searchable menus, recorded progress and saved-file readers keep the workflow
inside the conversation. Versioned project briefs and client-confirmed decisions
are captured per run through `atoma_project_context` and `atoma_project_context_update`.
Model suggestions remain proposals until the client confirms them. Sequential
project runs can pause for a blocking client choice, receive an answer through
`atoma_run_answer`, and resume saved work through `atoma_run_resume`. `atoma_run_review` assembles bounded saved evidence before
client acceptance, without running tests or opening a preview. Clients can pause and resume validated work and compare
saved file inventories between runs. `atoma_run_start` accepts `baseRunId` to
iterate a specific saved version; status and readiness expose the accepted reference. Deliveries await client testing and explicit
acceptance before GitHub publication. Hosts supporting MCP Apps can also display an inline
run view; every client retains text results and file resource links.
See the [MCP connection and authorization guide](mcp-oauth.md).

## A platform that reviews its own runs

Three background services watch the platform itself. The **sentinel** watches
runs in flight for cost overruns and drifting trajectories. The **analyst**
writes a cited post-mortem verdict for each finished run. The **mender** turns a
verdict that names a code defect into a pull request, which a person reviews and
merges. Read the [supervisor design](supervisor-design.md).
