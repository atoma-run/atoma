---
name: prod-root-disk-openclaw-2026-11-10
description: "2026-11-10 — atoma.run root disk (sdb1, 38 GB) hit 100% and every run failed in 8 s with 'database or disk is full'; cause was OpenClaw's update loop in ~mgf/.nvm; 9 GB freed with owner approval, the loop is not fixed"
metadata:
  node_type: memory
  type: project
  originSessionId: 808b5c4f-37cd-4efc-a375-b758b2567011
  modified: 2026-11-10T10:23:58.649Z
---

On 2026-11-10 run 528561b5 failed in 8 s: the runner log showed `[ledger] write failed: database or disk is full` and a SQLite savepoint error. `/home/atoma` (sda) had 20 GB free; the ROOT filesystem `/dev/sdb1` was at 100%. `du` of `/` times out before reaching `/home/mgf`; size `/home/mgf` alone (28 GB, of which `~/.nvm` was 14 GB).

The cause was OpenClaw (Node v24.13.1 under nvm). Its self-update had looped since 2026-11-03 and left `~/.nvm/versions/node/v24.13.1/lib/node_modules/.openclaw.package-backup-*.databases` (16 of about 470 MB each) plus `.openclaw.update-stage-*` directories. With the owner's approval I deleted the 16 large backups and three idle stages after an `lsof +D` check showed none open. I kept `openclaw/` (2026.10.9 in use) and the current day's stage. The disk went from 100% to 76% (8.9 GB free).

**Why:** Atoma's runs share the root disk with the owner's OpenClaw, so its leak stops the product.

**How to apply:** a run failing within seconds with "disk is full" means checking `df -h /` on the host before anything else. The OpenClaw update loop still creates a backup about every two hours and will refill the disk; it needs fixing or disabling on the OpenClaw side, which is the owner's call. Related: [[prod-ssh-authorized]], [[showcase-curation]].
