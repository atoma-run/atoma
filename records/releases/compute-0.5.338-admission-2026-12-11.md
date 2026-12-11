# Compute 0.5.338: published unnoticed, admitted a day late — 2026-12-11

## What happened

- 2026-12-10 10:09 UTC — `d3a2e672` was pushed. Its Compute desktop run
  published 0.5.337 at 10:25, and that version was admitted in production at
  10:26.
- 10:10 UTC — while that run was building, the translation job committed
  `57ec9ec6` (`chore(i18n): auto-translate missing locale values [skip ci]`).
  The twelve target catalogs under `src/viz/client/locales/` are part of the
  desktop bundle, so the bundle's content hash changed. `[skip ci]` means no
  workflow ran on that commit.
- 10:27 UTC — `de082701`, a push that only added a file under `records/`, ran
  the Compute desktop workflow. Its content gate compared the built bundle with
  the last published one, found the translated catalogs, and published
  0.5.338 (`compute-desktop-preview-de082701ad7c`). The public "current"
  download moved to it.
- Nobody admitted 0.5.338. The server kept announcing 0.5.337 on
  `/api/compute/desktop/version`, and an installation made from the public
  download between 2026-12-10 and 2026-12-11 could not connect.

The two versions differ only in translated strings: content hashes
`a4ec031e…32c4cd` (0.5.337) and `3703cb63…98a700` (0.5.338). The worker image
pins did not change. Pushes `d8c5f48e` and `27712883` built the same bundle as
0.5.338 and published nothing.

## What was done

On 2026-12-11 18:22 UTC, `0.5.338` was appended to
`ATOMA_COMPUTE_APP_VERSIONS` in `/home/atoma/config/atoma.env` (25 entries of
the 32 allowed), with the backup
`atoma.env.before-compute-0.5.338-20261211T182250Z`. This revision is the
ordinary compatible deployment that loads the new value in the web process and
in a new executor generation, without restarting an executor that is finishing
a run.

## Left open

A release can still be published by a push whose own diff has nothing to do
with the desktop application, whenever a `[skip ci]` commit changed the bundle
before it. The person pushing sees a records-only diff and has no reason to
look for a new version to admit.

Closed the same day for the translation job: a push with values awaiting
translation no longer publishes, and the job starts the Compute desktop
workflow on the commit it lands (`after_translation`). One release per copy
change, published by a run that names its cause. Admission stays manual.
