---
name: showcase-english-2026-12-06
description: The public showcase prints runs from an English rendition written by the platform's naming model (live 2026-12-06, DVF listed and translated); two diagnosis mistakes to avoid
metadata:
  type: project
---

2026-12-06, owner request ("Affiche une traduction anglaise"): commits `00b032ce` (feature) and `b144deb5` (one writer per host). A delivered run carries `project_runs.english_json` (`src/contracts/runEnglish.ts`): `{language:'en'}` or title/request/text answer in English, written by `src/projects/runEnglish.ts` on the host's `api:` tier-1 model (prod: `api:zai:glm-4.5-air`), platform-paid, receipt in `english_receipt_json`. `src/viz/showcase.ts` queues runs without a settled record (one call at a time), prints "Translated from <language> by a model.", and holds back a record-less run only while its end or its project's `updated_at` is under 10 min old.

State 2026-12-06 13:28 UTC: the 60 runs the showcase shows were all recorded `en` within 70 s of the first deploy; DVF (ece9be4a) is LISTED again, 7 deliveries translated from French and 2 English, read on the public page (translations faithful, quoted interface labels left in French by design, no private detail). Cost under one cent in all.

Two things I got wrong and corrected (`c0545c11`): (1) I reported a production stall ("60 of 97, two queues blocking each other") that was a MISCOUNT: my SQL counted delivered runs of listed projects in every organisation, while the showcase only shows the platform admin's founded organisation; the other 37 are never shown and never queued. `b144deb5` (no writer in `EXECUTOR_MODE`, re-read before paying) stays, as a hazard by construction, not an observed failure. (2) The real defect: the writer only ran on a page read, so a project listed with no visitor waited (DVF: 4.5 min) while its 10-minute hold ran; my monitor used `curl` without `-L` on `/showcase`, which redirects to `/` and reads nothing. Fixed by `keepShowcaseWritten` (the server reads the showcase once per TTL).

**Why:** owner rule [[showcase-english-only]].

**How to apply:** after listing a non-English project, read the public story (`curl -L`, the page is served at `/` and `/showcase/<id>`) and judge the translation; count showcase runs with the founder join of `listShowcaseRuns`, never with a bare `showcase = listed` filter (records are written once per `RUN_ENGLISH_VERSION`; a bad one needs a version bump). Not covered: file names, a non-English answer to an English request, request and answer share one call. Any feature that runs background work from `src/viz/server.ts` must check `EXECUTOR_MODE`: that file runs in two processes on the host. Related: [[showcase-curation]].
