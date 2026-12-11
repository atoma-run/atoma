---
name: compute-worker-release-2026-12-05
description: Compute 0.5.312 with the edit_file look-alike-space note is published, admitted and connected on the owner's Mac (2026-12-06); no run on the new worker yet
metadata:
  node_type: memory
  type: project
  originSessionId: e5cadb6b-26b6-4c4d-98ae-6c7919e7beec
  modified: 2026-12-06T11:19:11.312Z
---

Published 2026-12-06 on the owner's explicit consent ("Accord pour atoma.env, publie la 0.5.312").

Done: tag `compute-images-20261205-lookalike-spaces` on `78d533c4`, images workflow run 47567679531; worker pins arm64 `sha256:f599ed90…105ff`, amd64 `sha256:8364f2b7…6af08` committed as `5253c8d1` (receipts under `records/releases/compute-lookalike-spaces-2026-12-05/`). `/home/atoma/config/atoma.env` edited with backup `atoma.env.before-compute-0.5.312-20261206T110602Z`: `0.5.312` appended to `ATOMA_COMPUTE_APP_VERSIONS`, the two digests to `ATOMA_COMPUTE_IMAGE_DIGESTS`. CI, CodeQL, Deploy production and Compute desktop (run 311) green; release `compute-desktop-preview-5253c8d1ca0c` = "Compute 0.5.312 — preview". The control plane and executor generation `5253c8d1` hold the new admission in their environment (checked in /proc).

The owner installed 0.5.312 on the Mac the same day. Checked 2026-12-06 11:19 UTC: `compute_devices` holds the device connected (session `76534b25…`, generation 429, accepting, lease live) with `appVersion` 0.5.312 and `imageDigest` `sha256:f599ed90…`; the Mac's `connection.log` shows the same session, no close after it. No run has used the new worker yet, so the edit_file note is still unobserved in a real run.

**Why:** worker fixes reach a customer device only through a new pinned image in a new desktop release (src/launcher/AGENTS.md); admission is operator-owned config.

**How to apply:** the installer version is the desktop workflow's run number + 1; recompute from `gh run list --workflow "Compute desktop"` just before the pin push. `tests/desktop-compute.test.ts` skips its five engine tests unless BOTH `ATOMA_TEST_WORKSPACE_IMAGE` and `ATOMA_TEST_WORKER_IMAGE` are set. Pre-existing and unchanged: every application-content push to main publishes an unsigned preview and moves the public "current" download to it; 0.5.298, 0.5.301, 0.5.305 and 0.5.311 are published and not admitted, and the next such push will again publish a version the server refuses until someone admits it. See [[run-speed-plan-2026-10-29]].

Measured 2026-12-06: the desktop content gate hashes the BUILT bundle (`dist/compute-desktop`, not minified, comments kept). `src/atoms` is not in it; `src/contracts/skillLearning.ts` is, and a comment edit there is what published preview 0.5.311 with `c097404b`. Before pushing a change that should not ship a Compute release, build `npm run compute:desktop:build` at main and on the change and compare `runtime.mjs` / `main.cjs` (a symlinked node_modules changes module paths: normalise them). `c94fbf2d` left that file alone and the desktop job was skipped; its doc comment on `uncappedEffort` still names the first execution only, to fix with the next intended Compute release.
