#!/usr/bin/env node
// What a session must know before it starts: npm run status. The SessionStart hook prints it into the context of
// every Claude Code session, so it is short: checks that do not stand, work in progress, what waits for the owner,
// documentation that lags. Details stay in docs/ and in `npm run docs`.
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { OPEN_STATES, check, git } from '../docs/lib.mjs';
import { PROJECT } from './config.mjs';
import { CHECKS, dirtyFiles, evidenceWarnings, lastRuns, standing } from './ledger.mjs';

const cut = (s, n) => (s.length > n ? s.slice(0, n - 1).trimEnd() + '…' : s);

export function statusText({ limit = 9000 } = {}) {
  const { errors, warnings, data } = check();
  // Failing checks are listed with the checks below, not twice.
  warnings.push(...evidenceWarnings(data.workEntries).filter((w) => !w.startsWith('the check «')));
  const lines = [];
  const head = git(['log', '-1', '--format=%h %cs %s']) ?? 'no commits yet';
  const dirty = dirtyFiles();
  lines.push(`${PROJECT}: at commit ${cut(head, 90)}${dirty.length ? `; uncommitted files: ${dirty.length}` : ''}.`);

  const last = lastRuns();
  const bad = [];
  let good = 0;
  for (const name of Object.keys(CHECKS)) {
    const s = standing(last[name]);
    if (s.state === 'ok') good++; else bad.push(`${name} (${CHECKS[name].title}) — ${s.why}`);
  }
  lines.push('', `Checks (ledger: docs/checks/ledger.jsonl; run: npm run verify -- <name>): ${good} of ${good + bad.length} stand.`);
  for (const b of bad) lines.push(`  ✗ ${b}`);

  const by = (st) => data.workEntries.filter((e) => e.fields.state === st);
  const open = data.workEntries.filter((e) => OPEN_STATES.includes(e.fields.state));
  lines.push('', `Work: ${['in progress', 'code written', 'queued', 'done'].map((st) => `${st} — ${by(st).length}`).join(', ')}.`);
  for (const e of by('in progress')) lines.push(`  in progress: ${e.id} ${cut(e.title, 80)} (${e.file})`);
  const p1 = open.filter((e) => e.fields.priority === 'P1' && e.fields.state !== 'in progress' && !e.fields.owner);
  if (p1.length) lines.push(`  P1 not waiting for the owner: ${p1.map((e) => e.id).join(', ')}`);
  const owner = open.filter((e) => e.fields.owner);
  if (owner.length) lines.push(`  waiting for the owner (${owner.length}): ${owner.map((e) => e.id).join(', ')}`);

  if (errors.length) { lines.push('', `Docs: ${errors.length} ERROR(S) — a commit will not go through:`); for (const e of errors.slice(0, 8)) lines.push(`  ✗ ${cut(e, 200)}`); }
  if (warnings.length) { lines.push('', `Docs need attention — ${warnings.length}:`); for (const w of warnings.slice(0, 12)) lines.push(`  ! ${cut(w, 170)}`); }

  lines.push('', 'Rules: docs/README.md and the agent rules file (AGENTS.md or CLAUDE.md). Work is recorded in docs/work/ before it starts; «done» only with a check that stands in the ledger.');
  return cut(lines.join('\n'), limit);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) console.log(statusText());
