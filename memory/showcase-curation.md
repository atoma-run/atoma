---
name: showcase-curation
description: Public showcase is opt-in since 2026-10-10 (new projects default hidden); which campaign projects I hid and why
metadata:
  node_type: memory
  type: project
  originSessionId: 57bf42e4-89cd-4dcd-aed3-1bcd2d8d2e37
  modified: 2026-11-10T10:24:02.995Z
---

2026-10-10, at owner request: test runs must not reach the public showcase by default. `createProjectInputSchema.showcase` now defaults to `hidden` (pass `showcase: 'listed'` to publish). NULL rows (pre-2026-10-06) still read listed. Curation is PER PROJECT only: a listed project shows every delivered run as an episode, including flawed v1s and "continue from partial run…" repair goals — continuing a listed project still publishes.

Hidden on 2026-10-10 via atoma_project_showcase (reversible, journaled): Foldsmith, Shadow atlas zine, Last Cabinet EPUB, Signal Orchard, Moss kit (documented broken v1 deliverables, repairs partial/failed), Transit explorer and Typing studio (opening builds partial, every shown episode is a repair/proof note; transit 779d854c had a false F5 "reload" proof).
Kept: Touchmarks, Lantern archipelago, Shuttle Bloom (repairs delivered, v1 still shown), duplicate finder, Canopy Accord, markdown auditor, Pantry Ledger, Tidewatch, NDJSON redactor. Owner's call left open: Six Moving Lanterns (thin, small doc contradictions), Recipe scaling (f6ec6a20 changed index.js despite "do not change behaviour", validator said unchanged).

2026-11-10, at owner request: four runs in the owner's org, created hidden then reviewed. Listed: Regional sales dashboard (5842d0dc, $0.68, 6/6 criteria), Witnessed sales report (8d0c43dc, $1.09, Wit check passes; the sample CSV has one deliberate quoted row "North, Central", which shows as its own region), Shipment status API (d2d3db88, $0.46, 5/5). The sales-dashboard project also has failed run 528561b5 (disk full), which is not delivered and does not appear. Kept hidden: Project estimator (0c42b064 partial, print view unverified, $1.89).

**Why:** campaigns of 2026-10-09/10 put everything on the page. **How to apply:** create test projects without showcase; list only after reviewing deliveries. Related: [[production-runs-2026-09-26]].

2026-12-06, at owner request ("Ajoute le projet DVF au showcase"): project Analyse immobilière DVF (ece9be4a) LISTED. Public story `/showcase/df8e237e-758c-4622-ba3c-44be9328f5cc`, 9 deliveries, checked on the live page: no person, e-mail, repository owner, path or secret; only the two public API hosts. The repository itself stays private. Every later delivered run of the project is published there; comparison reruns are not (`listShowcaseRuns`: delivered, not a rerun).
Hidden again the same day: the owner wants English only on the showcase and seven of its nine deliveries are in French ([[showcase-english-only]]).
Listed again 2026-12-06 13:23 UTC once the showcase printed English renditions ([[showcase-english-2026-12-06]]).
