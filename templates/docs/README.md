# Project documentation: how it is laid out and how to keep it

The sources are plain text in this folder. `npm run docs` builds pages for reading into `docs/_html/` (open `docs/_html/index.html`; not kept in git; needs the package `marked`).

## What lives where

| Folder or file | What is there | When to edit |
|---|---|---|
| `work/` | Work: what is done, what is going on, what is ahead, what it needs from the owner | In the same commit as the code; a new task at once |
| `work/findings.md` | Findings of reviews: bugs, holes, entries that disagree with the code | When found |
| `facts/` | Outside facts the code and the decisions rest on, each with a source and the date it was checked | When something is learned, checked or refuted |
| `system/` | How the system works now | When the code a reference describes changes |
| `decisions.md` | The owner's decisions | On the day of the decision, as a new row at the end |
| `checks/ledger.jsonl` | The ledger of checks: which check ran, on which commit and code, how it ended | Only by `npm run verify`; never by hand |
| `archive/` | Whatever is out of date as a whole | Never; take nothing from it without checking |

One rule for everything: **each piece of knowledge has one place.** The state of work lives only in `work/`, an outside fact only in `facts/`, the design only in `system/`, a decision only in `decisions.md`. Everything else links there.

Keys, passwords and other people's personal data do not go into the docs, as they do not go into git.

## Work: `work/*.md`

One file per area. The file header gives its `title` and display `order`. A first-level heading is a group, a second-level heading is a work entry:

```
---
title: Server
order: 30
---

# Deployment

## T8 - The service on the server
state: in progress
priority: P1
waiting: the database and DNS
owner: create the database; point the domain at the server
code: deploy/server
updated: 2026-01-15

What is done, what proved it, what is left. Plain text, lists, tables.
```

The fields come right under the heading, with no blank line. `state` and `updated` are required.

| State | Meaning |
|---|---|
| `in progress` | Being done now |
| `code written` | Written and passes its own tests, but not tried on the real thing. `waiting` says which trial it waits for |
| `queued` | Decided, not started |
| `deferred` | Not now; the text says under which condition it comes back |
| `done` | Works and is proved: `evidence` says by what |
| `dropped` | Will not be done; the text says why |

The other fields:
- `priority`: `P1` needed before release, `P2` matters for quality and security, `P3` later;
- `waiting`: what or whom the work waits for;
- `owner`: what exactly the owner must decide or do; these lines are gathered on the summary page and in the session summary;
- `code`: paths in the repository, comma-separated;
- `size`: S (up to a day), M (a few days), L (a week or more);
- `evidence`: the test, script or screenshot that proved it; a check from the ledger is named `verify:<name>`;
- `origin`: where the entry came from: the owner's words, a review, a document.

**Ids.** An id never changes and is never reused. Finished work is not deleted: its state changes. Letters that look the same in Latin and Cyrillic count as one, so an id cannot be taken twice by switching the keyboard.

**Proposals apart from decisions.** A recommendation is written in the text of the work entry and in its `owner` field ("decide: ..."). It enters `decisions.md` only after the owner has said so.

What is done is judged by the code and the checks, not by the entries. When an entry disagrees with the code, the entry is the one that is wrong. A check that was not run is never written down as passed.

## Findings: `work/findings.md`

What a review of the code found, as opposed to a task from the owner. These are ordinary work entries with ids `F1`, `F2`, ...; the severity is the `priority` field, and `origin` says which review found it and whether the lines named were read again. A finding is never erased: fixed is `done` with evidence, or `code written` with what it waits for; not going to be fixed is `dropped` with the reason.

## Facts: `facts/*.md`

```
## FACT-001 - Service X accepts files up to 20 MB
status: confirmed
source: the service documentation, section "Limits", https://...
checked: 2026-01-10
recheck: 2026-07-10
affects: T8

What exactly is claimed and what follows from it for us.
```

| Status | Meaning |
|---|---|
| `confirmed` | Checked against a primary source: the text of a law, the vendor's documentation, a trial |
| `secondary sources` | Articles, forums, retellings; the primary source was not read |
| `unconfirmed` | An assumption; the text says how to check it |
| `disputed` | Sources disagree; the text says who says what |
| `refuted` | Believed so, turned out wrong; the text says how things really are |
| `outdated` | Was true, no longer is; the text says since when and what holds instead |

`status` and `checked` are required, and so is `source` for everything but `unconfirmed`. Before writing code that rests on an outside fact, find the fact here. No entry, or a status weaker than `confirmed`: check and record first.

## How it works: `system/*.md`

Plain text on how a part of the system works now. The header names the code it describes and when it was verified against it:

```
---
title: Sign-in and access
order: 20
code: src/auth, src/server/session.ts
verified: 2026-01-12
---
```

If there were commits in those paths after the `verified` date, the reference is marked as lagging. Changed the code: read the reference again, correct it, set the date.

## Decisions: `decisions.md`

A table: date, decision, origin. A new row goes at the end. A cancelled decision is not erased: a new row says what it cancels.

## What keeps things from being forgotten

- `npm run docs:check` checks the shape of entries, ids, dates, paths and links, and shows what lags: references behind the code, facts due for a recheck, work `in progress` that has not moved, `done` with no evidence.
- `npm run verify -- <name>` runs a check and appends the result to `checks/ledger.jsonl`: the commit, the fingerprints of uncommitted code files, the date, the machine. A run "stands" while the code files lie as they lay at the run: committing the same code does not cancel it, any edit does. An entry `done` whose `evidence` names `verify:<name>` gets a warning when that check does not stand for the paths in its `code` field. The project's checks are listed in `tools/dev/config.mjs`.
- `npm run hygiene` looks for repeated blocks of code. Known repeats are recorded in `tools/dev/hygiene-baseline.json`; a new one fails. `-- --report` shows everything, `-- --update` records the present state as known.
- `npm run status` is a short summary: which checks do not stand, what is in progress, what waits for the owner, what lags. In Claude Code it enters the context by itself at the start of every session.
- In Claude Code a turn does not end quietly when the session changed code and nothing in `work/`, `system/`, `facts/` or `decisions.md`. `git commit` from Claude Code stops on docs errors, broken types and new repeated code.
- The git hooks are turned on once with `npm run hooks`: a commit with docs errors does not go through; a push of code with no record in the docs stops (unless a commit message carries the line `Docs: not needed`); the pages are rebuilt after a commit.
