---
title: Development tooling
order: 90
code: tools/dev, tools/docs, .githooks
verified: {{today}}
---

# Development tooling

What makes sure that work is recorded and proved. The rules are in [docs/README.md](../README.md).

| What | Where | What it does |
|---|---|---|
| Docs check | `tools/docs/check.mjs`, `npm run docs:check` | The shape of entries, ids, dates, paths, links; what lags |
| Docs pages | `tools/docs/build.mjs`, `npm run docs` | Builds `docs/_html/` (needs the package `marked`) |
| Ledger of checks | `tools/dev/verify.mjs`, `tools/dev/ledger.mjs`, `npm run verify` | Runs named checks and writes the result to `docs/checks/ledger.jsonl`; a run stands while the code lies the same |
| Repeated code | `tools/dev/hygiene.mjs`, `npm run hygiene` | Does not let new repeated blocks of code through |
| Summary | `tools/dev/status.mjs`, `npm run status` | What does not stand, what is in progress, what waits for the owner |
| Claude Code hooks | `.claude/settings.json`, `tools/dev/session.mjs` | The summary at the start of a session; a turn does not end without a work record; a commit does not go through with errors |
| Git hooks | `.githooks`, `npm run hooks` | A commit with docs errors and a push of code with no record are stopped |

The project's own settings are in `tools/dev/config.mjs`: the name, what counts as code, the list of checks, the type check, where to look for repeated code. The other scripts are the same in every project and are replaced when dev-ledger is installed again.
