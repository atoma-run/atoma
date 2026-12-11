---
name: criteria-absolute-invariants
description: In an Atoma run's acceptance criteria, state an invariant as a measured number, never as "what it had before"
metadata:
  type: feedback
---

When drafting acceptance criteria for an Atoma run, write an invariant as an absolute, measurable value ("at 1280 px the chart is 1038 x 259.5 px"), measured by me on the base run beforehand, not as "keeps the size it had before this change".

**Why:** run `3a171cf3` (2026-12-05) delivered a correct result and still ended partial: the criteria review refused "keeps the rendered width and height it had before" twice because the run held no pre-change measurement, and a remediation pass cannot produce one after the change. A partial run cannot be accepted, so the wording cost a whole follow-up run. This is my reading of one run, not an owner instruction.

**How to apply:** before `atoma_run_start`, measure the invariants on the base run's files (workspace copy from the server, headless Chrome) and put the numbers in the criterion. See [[dvf-live-run-2026-12-01]].
