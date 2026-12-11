---
name: commit-message-skip-marker
description: "2026-12-11: a commit message that quotes the bracketed skip-ci marker anywhere, even in prose, starts no CI and no deploy; 901c9f78 never deployed"
metadata:
  node_type: memory
  type: feedback
  originSessionId: 7bfe24eb-8fcb-4d52-9ac7-483f22ee4f0d
  modified: 2026-12-11T18:31:16.118Z
---

On 2026-12-11 I pushed `901c9f78` to activate the admission of Compute 0.5.338. Its message body described the translation bot's commit and quoted the marker literally (bracket, "skip ci", bracket). GitHub matched it: only "Push on main" ran, no CI, no Compute desktop, no deploy. I found out only when the announced version was still 0.5.337, and the admission went live with the next push (`df13768d`).

**Why:** GitHub skips push and pull_request workflows when the head commit message contains any of the bracketed markers (skip ci, ci skip, no ci, skip actions, actions skip) anywhere in the message, not only in the subject. Deploy follows CI, so a skipped CI is a skipped production deploy.

**How to apply:**
- Never write a bracketed skip marker in a commit message unless the skip is the intent. To talk about it, write "the skip marker" or "a commit that starts no workflow".
- After every push to main, confirm that a CI run exists for the pushed SHA before waiting on it; an empty run list is the signal, not a delay.
- Files and docs may quote the marker freely: only the commit message counts.
- Related: [[push-to-prod-authorized]], [[compute-admission-standing]].
