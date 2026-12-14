## Work is recorded as it is done

How the documentation is laid out and what each field means: [docs/README.md](docs/README.md). In short:

1. **Before work**, find its entry in `docs/work/`. No entry: add one in the same turn, state `in progress`. A new task from the owner is written down at once.
2. **Before relying on an outside fact** (terms of a service, a format, a price, a regulation), find it in `docs/facts/`. No entry, or a status weaker than `confirmed`: check the primary source and record it first, then write code.
3. **When finished**, in the same commit as the code: the state of the work, the date `updated`, what is left and what is needed from the owner. `done` only if it was checked, and `evidence` says by what. Written but not tried on the real thing: `code written` and the field `waiting`. A check that was not run is never reported as passed.
4. **Changed how the system works**: correct the reference in `docs/system/` that describes this code and set its `verified` date.
5. **The owner decided something**: a new row in `docs/decisions.md` the same day. Your own proposals go into the work entry and its `owner` field, not into the decisions log.
6. **Found that an entry is wrong**: fix it at once. A refuted fact is not deleted: status `refuted` and how things really are.

Each piece of knowledge has one place: the state of work in `docs/work/`, facts in `docs/facts/`, the design in `docs/system/`, decisions in `docs/decisions.md`. Do not start separate files with plans, reviews and reports next to them. Do not edit `docs/_html/` (built by `npm run docs`) or `docs/archive/`.

## Evidence over assertion

1. **A fix starts with a test that reproduces the bug.** The test fails, then the fix, then it passes. A bug no test can catch is recorded as a finding, with how to see it.
2. **Every step names its check.** Before starting a step, say what will prove it: a test, a command, a screenshot. A step with no check is `code written`, not `done`.
3. **Checks run through the ledger:** `npm run verify -- <name>` (names and groups: `npm run verify -- --list`; they are defined in `tools/dev/config.mjs`). The result is appended to `docs/checks/ledger.jsonl`. In the `evidence` field write `verify:<name>`: `npm run docs:check` will say if that check never passed or if the code named in the `code` field changed after it. What stands right now: `npm run status`.
4. **Do not write again what already exists.** Look for an existing helper before adding one; `npm run hygiene` does not let a new repeated block of code through. Remove only what your own change orphaned; old dead code and repeats made by others are recorded as findings, not cleaned up in passing.
5. **Found a bug, a hole, or an entry that disagrees with the code outside your task**: an entry in `docs/work/findings.md` in the same turn, with the path in the code, what is wrong, and the severity in `priority`.
6. **A guess is not a fact.** Keep apart what you read or ran yourself, what you concluded, and what you assume; name the assumptions. Change only what the task needs.

In Claude Code these are held by the hooks in `.claude/settings.json` (script `tools/dev/session.mjs`): the state summary enters the context at the start of a session; a turn does not end quietly when code changed and no work entry did; `git commit` stops on docs errors, broken types and new repeated code. When there is truly nothing to record, put the line `Docs: not needed` into the commit message.
