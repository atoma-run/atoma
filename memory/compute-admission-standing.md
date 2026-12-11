---
name: compute-admission-standing
description: "2026-12-08 owner standing order: always admit the newest published Atoma Compute desktop version in prod (ATOMA_COMPUTE_APP_VERSIONS) without asking"
metadata:
  node_type: memory
  type: feedback
  originSessionId: ae78f008-5418-42c1-8196-51747c536f0a
  modified: 2026-12-08T09:11:49.095Z
---

Always admit the newest Atoma Compute desktop version once its release is published and CI/deploy are green; do not ask the owner first. Owner, 2026-12-08: "Oui admets, et note de TOUJOURS admettre la derniere version... Tu me demandes à chaque update".

**Why:** every content push publishes a preview that the server refuses until it is admitted. Asking each time was friction, and an unadmitted preview cannot connect at all. From 84d45094 on, a preview also shows "available" only for admitted versions, so a version left unadmitted is invisible to the owner.

**How to apply (changed 2026-12-11, commit 7d0dea38):** the "Compute desktop" workflow now admits what it publishes: its `admit` job (environment `production`) sends `admit-compute <version>` over the deployment key, the host records a row in `compute_app_admissions`, the server reads rows at every check (no restart, no env edit), and the job fails unless `/api/compute/desktop/version` announces the version. So the routine is: after a push that publishes, check the `admit` job is green. If it is red, re-run that job, or on the host run `npm run projects -- admit-compute <version>` from the current release as the service user (`withdraw-compute` removes a record). The env list `ATOMA_COMPUTE_APP_VERSIONS` stays as the base list (25 entries, last 0.5.338); do not append to it any more.

Still manual: a new worker image digest (`ATOMA_COMPUTE_IMAGE_DIGESTS`, env file + a deployment) — the `admit` job passes while computers stay `version-incompatible` until it is added ([[compute-worker-release-2026-12-05]]). The host scripts `/usr/local/sbin/atoma-deploy` and `/usr/local/sbin/atoma-deploy-ssh` are installed by hand; after editing `deploy/host-deploy.sh` or `deploy/ssh-command.sh`, reinstall them ([[prod-image-retention-2026-12-06]]). Decision: `docs/decisions/compute-auto-admission-2026-12-11.md`. Prod SSH rules: [[prod-ssh-authorized]].
