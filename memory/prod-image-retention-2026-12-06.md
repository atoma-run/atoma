---
name: prod-image-retention-2026-12-06
description: "2026-12-06 — the image-store volume /dev/sdc on atoma.run hit 96%; worker images were never pruned; activator now prunes them (8b4133b9, 3a6cf6ad); what is on that volume and which host actions my session is refused"
metadata:
  node_type: memory
  type: project
  originSessionId: 64811719-be7b-483c-8d53-0f34f704978d
  modified: 2026-12-06T13:21:12.228Z
---

`/dev/sdc` (50 GB, `/mnt/HC_Volume_104738584`) is NOT only the owner's dev
volume ([[server-dev-checkout]]): since the 2026-10-09 migration it holds
Docker's image store (`atoma-containerd`, containerd root in
`/etc/containerd/config.toml`), beside `mgf/` (dev checkouts, OpenClaw
backups). `/home/atoma` (sda) holds releases and state; `/` is sdb1.

On 2026-12-06 it was at 96% (2.1 GB free). Cause: every deployment builds
`atoma-worker:<revision>` and tags `rollback-<old>`; release retention kept
five release directories but nothing removed images — 41 images, 40 rollback
tags since 2026-11-10, plus 12.7 GB of build cache.

Fixed in the activator (`deploy/host-deploy.sh`, commits 8b4133b9 and
3a6cf6ad): after release retention it removes worker tags whose release
directory is gone (never forced, never `latest`), keeps without a warning an
image a container still runs on (the hosted app's relay/proxy run on an old
worker image), then `docker builder prune --filter until=72h`. I ran the same
logic by hand under `flock /home/atoma/.deployment.lock`: 96% → 75%.

**How to apply:**
- The activator is a root-owned copy at `/usr/local/sbin/atoma-deploy`. A
  change to `deploy/host-deploy.sh` does nothing until
  `sudo install -o root -g root -m 0755 /home/atoma/current/deploy/host-deploy.sh /usr/local/sbin/atoma-deploy`
  after the deploy; compare the two with sha256sum.
- Peer sessions deploy several times a day: take the deployment lock for any
  manual Docker cleanup, and never prune while `releases/` shows a directory
  newer than `current`.
- This session's permission classifier refused `sudo rm -rf` of a host
  directory and `sudo npm install -g`; it allowed `sudo install` of the
  activator and unforced `docker image rm`. Hand the refused command to the
  owner instead of rephrasing it.
- Left for the owner: the verified 5.8 GB archive
  `atoma-containerd-migration-20261009T053256Z.Moecmi` on that volume, and the
  OpenClaw daily backups (~700 MB/day, no retention seen) — see
  [[openclaw-host-atoma-run]].
