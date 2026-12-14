# dev-ledger

Work records, a ledger of checks and Claude Code hooks for a repository where much of the code is written by an agent.

The problem it deals with is simple. An agent says "done", the tests it mentions were run three edits ago, the task list lives in a chat that is gone, and a week later nobody can tell what was actually verified. dev-ledger keeps that knowledge in the repository, in plain text, and has scripts check it:

- **Work entries** in `docs/work/`: every task has a state, and `done` has to name its evidence.
- **A ledger of checks**: `npm run verify -- unit` runs the check and appends the result to `docs/checks/ledger.jsonl`. A run counts only while the code it ran on is unchanged.
- **Facts** in `docs/facts/`: outside facts the code relies on, each with a source and the date it was checked.
- **References** in `docs/system/`: how things work now, each tied to the code it describes and flagged when that code moves on.
- **A repeated-code check** that fails on new copy-paste and leaves the existing one alone.
- **Claude Code hooks** that put the current state into every session, keep a turn from ending when code changed without a work entry, and stop a commit that would break the above.

No dependencies, no service, no database. Node 22 or newer and git.

## Install

```sh
git clone https://github.com/ORVVYN/dev-ledger.git
node dev-ledger/install.mjs /path/to/your/project
```

The project must be a git repository. The installer does not touch the network and runs nothing from the project. It:

- copies the scripts into `tools/docs`, `tools/dev`, `tools/test` and `.githooks`;
- writes `tools/dev/config.mjs` once, guessing the checks from `package.json`;
- adds the scripts `docs`, `docs:check`, `verify`, `hygiene`, `status`, `hooks` to `package.json`, leaving existing ones alone;
- adds its hooks to `.claude/settings.json`, keeping the hooks already there;
- puts the working rules into `CLAUDE.md` if the project has one, otherwise into `AGENTS.md`, between its own marks;
- creates starter files in `docs/` where there are none;
- records the repeated code that exists today as known.

Then, in the project:

```sh
npm run hooks            # turn the git hooks on, once per clone
git add -A && git commit -m "Add dev-ledger"
npm run verify -- fast   # first lines of the ledger
npm run status           # what a session will see when it starts
```

Run the installer again to update the scripts. `tools/dev/config.mjs`, your docs and your own hooks are not overwritten.

## Work entries

One file per area in `docs/work/`, one second-level heading per task:

```md
---
title: Server
order: 30
---

## T8 - Rate limiting on the public API
state: done
priority: P1
code: src/server/limits.ts
evidence: verify:unit
updated: 2026-01-15

Token bucket per API key. What is left: nothing.
```

States are `in progress`, `code written`, `queued`, `deferred`, `done` and `dropped`. The distinction that matters is between `code written` (passes its own tests, not tried on the real thing; the `waiting` field says what it waits for) and `done` (proved; `evidence` says by what). The `owner` field holds what a human has to decide or do; those lines are collected in the summary.

Findings from code review go to `docs/work/findings.md` in the same format, so they are tracked like any other work instead of scrolling away.

The full format, including facts and references, is described in the `docs/README.md` that the installer creates.

## The ledger

```sh
npm run verify -- unit        # run one check
npm run verify -- fast        # every check not marked slow
npm run verify -- --list      # what stands right now
```

Each run appends one line to `docs/checks/ledger.jsonl`: the check, whether it passed, the commit, and a fingerprint of every uncommitted code file.

A run **stands** while every code file is byte-for-byte what it was at the run. So:

- a check run before committing still stands after you commit exactly that code;
- any later edit to code makes it stale, and it has to be run again;
- a work entry that says `evidence: verify:unit` gets a warning from `npm run docs:check` when `unit` does not stand for the paths in its `code` field.

This is what turns "tests pass" from a sentence into something that can be looked up.

## Repeated code

`npm run hygiene` looks for blocks of six significant lines that occur more than once. What exists at install time goes into `tools/dev/hygiene-baseline.json`; a new repeated block fails the check and names both places.

```sh
npm run hygiene -- --report   # everything known, plus helpers defined under one name in three or more files
npm run hygiene -- --update   # accept the present state
```

It is a text comparison, not a parser: it will not see a copy with renamed variables, and it does not look for dead code.

## Claude Code hooks

The installer adds three hooks to `.claude/settings.json`, all served by `tools/dev/session.mjs`:

| Hook | What it does |
|---|---|
| `SessionStart` | Prints `npm run status` into the context: checks that do not stand, work in progress, what waits for the owner, docs that lag |
| `Stop` | If the session changed code but no work entry, or the type check fails, the turn continues once with that message |
| `PreToolUse` on shell commands | Looks only at `git commit`: stops it on docs errors, a failing type check or new repeated code |

A session answers only for what it changed itself: files that were already modified when it started do not count against it. If a hook script fails for its own reasons, it reports the error and lets the session go on.

The git hooks in `.githooks` (`npm run hooks`) cover commits made by hand: a commit with docs errors does not go through, and a push that changes code without touching `docs/work`, `docs/system`, `docs/facts` or `docs/decisions.md` stops. When there is truly nothing to record, put `Docs: not needed` in a commit message.

Nothing here depends on Claude Code being present. Without it you still have the records, the ledger, the checks and the git hooks.

## Configuration

Everything specific to a project is in `tools/dev/config.mjs`:

| Setting | Meaning |
|---|---|
| `PROJECT` | The name shown in the summary and on the docs pages |
| `CODE_RE` | Which paths are code: a change there makes checks stale and asks for a work entry |
| `DOCS_RE` | Which paths count as a work record |
| `CHECKS` | Named checks for `npm run verify`; add your linter, build or end-to-end run here |
| `TYPES` | The quick type check used by the hooks, or `null` |
| `HYGIENE` | Where to look for repeated code and what to skip |

A check looks like this:

```js
e2e: { cmd: ['npm', 'run', 'e2e'], title: 'end-to-end', slow: true, e2e: true },
```

`slow` keeps it out of the `fast` group; `e2e` keeps it out of `all`. `full` runs everything.

## HTML pages

`npm run docs` builds `docs/_html/` from the sources: a summary, the work and facts with filters and search, the references, the decisions. It needs one package, `marked`:

```sh
npm install --save-dev marked
```

The check and everything else work without it.

## Limits

- The ledger is tied to commits. In a repository with no commits yet a run is recorded but cannot stand; commit first.
- "Code" is decided by a regular expression over paths. A check goes stale when any code file changes, not only the ones it covers; this is deliberate, and crude.
- The ledger records that a command exited with zero. It cannot know whether the tests behind it are any good.
- Field names and states are fixed English words. Translating them means editing `tools/docs/lib.mjs`.

## Development

```sh
npm test
```

The tests install the kit into temporary repositories and run it there, including the tests that ship with it.

## License

MIT
