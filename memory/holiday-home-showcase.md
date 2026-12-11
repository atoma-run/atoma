---
name: holiday-home-showcase
description: 2026-11-15 a private client app is on the public showcase anonymously as project holiday-home-app; what was fixed in Atoma to get there and what stays open
metadata:
  node_type: memory
  type: project
  originSessionId: ed0e619e-717f-4dc3-a2d0-e76e4cacb380
  modified: 2026-11-15T20:01:19.534Z
---

2026-11-15, owner request: put the holiday-home management application (private client app, Next.js, v0.3.0) on the public showcase, ANONYMOUSLY (no client name), under a name that says what it is, with a dummy run. Done: project `holiday-home-app` (9d466870-1308-44c2-a3dd-d3d2cf4b401d) is LISTED; run 0792f9fd (short depth, read-only architecture answer, text delivery, $0.22, 153 s, 3/3 criteria) shows as "Architecture overview of holiday-home management web app". Checked on the public pages: no client, person, place or repository name, no file name.

How it got there:
- The original private repository cannot be imported: a source document is 11.4 MiB, over the 10 MiB import limit. Owner chose a copy: private repo a private import repository (one commit 69526fa, 425 files, without `docs/`, `notes/`, `deploy/`). It still holds the client's name in content and in `public/brand/`, and property names in `public/photos/`.
- First run ff1027b6 landed partial: the starting snapshot stopped at 400 files and the 25 past the cap were listed as new. Fixed in 2b12fdc2 (snapshot records files past 400 by digest, no schema change; showcase lists no file name for a text answer), deployed with f24f4431 (hono audit fix).
- The story page showed the answer as raw JSON (`{files, probes, answer}`): fixed in 552ddea3 (answer string extracted, escaped Markdown subset rendered), deployed and checked on the live page.

Open:
- The mgtf GitHub App installation is "selected repositories" on GitHub while the store says `all`; each new repo must be added by the owner in the GitHub App installation settings.
- Orphan project `holiday-home-management` (1a1ac223-8a83-4802-9675-2863d5a10998), bound to the original repository, hidden, one failed import run; no MCP tool archives it.
- A FILE delivery on this project would show the first 12 workspace file names on the showcase, including `public/brand/` and property folders. Before any run that writes files there: rename those in the copy, or hide the project.
- Not fixed, seen in ff1027b6: an extra root pass that only ran a shell command is judged a file delivery (`observedDelivery`), and the report-blind criteria review then sees no answer.

**Why:** the owner wants a real business app on the showcase without exposing the client. **How to apply:** every delivered run of this listed project is published; check title, request, answer and file names for the client's or properties' names, and hide the project first if a run will write files. Related: [[showcase-curation]].
