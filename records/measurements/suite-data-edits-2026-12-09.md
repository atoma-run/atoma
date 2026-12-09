# Executions that edit what their own suite reads — census, 2026-12-09

Run `c2a237fd` (2026-12-08) delivered with a seed data file changed: a
verification-only subtask's suite asserted a field the file does not have,
and the cell, taking the subtask over, added the field so the suite passed.
This census sized the pattern before a rule was built
([decision](../../docs/decisions/parent-owned-tests-2026-10-16.md#a-pass-on-data-the-execution-edited-2026-12-09)).

All 590 production traces on the host, read on 2026-12-09 by scripts over the
trace events (tool calls with their branch and the model call that made them,
plan replies with their subtasks' `outputs` and suites).

| Question | Count |
|---|---|
| Executions with a subtask found whose writes fell outside its declared `outputs` | 259 of 1,031 (223 molecule, 36 takeovers) |
| Subtasks declaring no outputs whose executor EDITED a file that existed before it started | 14 executions in 10 runs |
| Edits of pre-existing test or fixture files no plan assigned | 154 run/file pairs in 90 runs, mostly one project |
| Branches whose own suite names a data file by literal path | 75 |
| Of those, an execution that edited such a file outside the subtask's `outputs` | 1 (`c2a237fd`) |

Twenty of the test and fixture edits, the most suspect by their diff, were
read by hand: 2 changed a test's data or meaning to make it pass
(`c2a237fd`; `760fef4c`, a root takeover that renamed and inverted a budget
test while told to restore two source files only), 2 weakened an assertion
(`c6193f29`, `2f2643d5`), and about 16 maintained test support for the change
the task asked for (fixture servers, types, helpers, local origins).

Reading: a rule on every write outside `outputs`, or on every test-file edit,
would mostly name legitimate test maintenance. The narrow predicate (an edit
of data the subtask's own suite names, outside its outputs, followed by a
pass) fired once, on the incident, with no other firing to classify. Its
false-positive rate is therefore unmeasured beyond that zero; it is shown to
the root only, as a neutral fact.

Check over the next 50 production runs: every firing, read by hand as
legitimate or not. Two legitimate firings in a row reopen the wording or the
predicate.
