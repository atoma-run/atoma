# Use cases

[← back to the README](../README.md) · [Features](features.md) · [How atoma works](how-it-works.md)

What teams ask atoma for, and how a run goes from a request to a result they
keep. atoma is offered for auditing how that work was produced and checked,
not for producing it at the lowest cost: see
[what was measured](../README.md#the-cost-premise-measured).

## From a business need to a tool you can use

An operations team needs a dashboard. An agency needs a client demo. A product
team needs an API prototype. atoma turns those requests into software: web
applications, HTTP APIs, command-line tools and their technical documentation.

Start at **[atoma.run](https://atoma.run)**. The web console brings projects,
AI execution, acceptance criteria, result previews, model choice and run history
into one place. This repository contains the open-source engine and console for
teams that want to inspect, extend or self-host them.

<img width="1920" height="902" alt="A project in the atoma web console, with its runs and their cost" src="https://github.com/user-attachments/assets/a3fc105c-46e6-4447-a169-cba9b351c370" />

## What could your team build?

These are example project briefs, not prebuilt industry integrations or
customer deployment claims.

| Team or industry | Example project | What it helps you do |
| --- | --- | --- |
| Agencies & consulting | An interactive client demo or project estimator | Turn a proposal into something a client can try |
| Retail & e-commerce | A sales dashboard from exported CSV files | Explore product performance and share a clear view with the team |
| Logistics & operations | An inventory viewer or shipment-status prototype using sample data | Test a workflow before connecting operational systems |
| SaaS & product teams | A web app prototype or HTTP JSON API | Explore a feature and hand working code to engineering |
| Data & engineering teams | A CSV-to-JSON CLI, validation utility or technical documentation | Package a repetitive task into a reusable tool |

For example:

> Build a sales dashboard that lets me upload a CSV with date, product, region
> and revenue columns. Add filters, monthly totals and a chart by region.
> Include sample data and instructions to run it locally.

## A run, step by step

1. **Open Projects → Talk to Atoma**, or connect your existing agent through
   MCP from Settings. Describe the project you want to create or the change
   you want to make. The integrated assistant uses the saved project brief
   and latest run to prepare a proposal.
2. **Review the agent's proposal** for a new or existing project, the run goal
   and optional acceptance criteria. In the integrated assistant, creation and
   run launch have separate confirmation buttons. Both use the existing MCP.
   Without criteria, the run drafts its own
   checklist from the goal.
3. **Follow the run** as agents plan, write files, start servers and check their
   work, with the model, tokens and cost behind every step.
4. **Preview web results** in a temporary, isolated environment, including a
   snapshot while the run is still building.
5. **Keep the deliverable**, with its verification record, and publish it to a
   connected GitHub repository. The project's next run continues from it; a
   project imported from GitHub starts each run from its default branch.

Previews are review environments; deploying the generated application is a
separate step. Project runs use the configured model accounts and consume model
quota or incur API charges.
