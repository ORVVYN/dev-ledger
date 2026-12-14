#!/usr/bin/env node
// Runs named checks and writes each result into the ledger: npm run verify -- <name|group>...
// The names come from tools/dev/config.mjs. Groups: fast (not slow), all (everything but end-to-end), full.
// The exit code is 1 when any check failed. `--list` prints what stands now and changes nothing.
import { spawnSync } from 'node:child_process';
import { arch, platform } from 'node:os';
import { git } from '../docs/lib.mjs';
import { CHECKS, CODE_RE, GROUPS, ROOT, appendLedger, dirtyFiles, lastRuns, standing, workingBlobs } from './ledger.mjs';

const args = process.argv.slice(2);
if (args.includes('--list') || args.length === 0) {
  const last = lastRuns();
  const width = Math.max(...Object.keys(CHECKS).map((n) => n.length));
  for (const name of Object.keys(CHECKS)) {
    const s = standing(last[name]);
    console.log(`${s.state === 'ok' ? '✓' : s.state === 'failed' ? '✗' : '·'} ${name.padEnd(width)}  ${CHECKS[name].title}: ${s.why}`);
  }
  if (args.length === 0) console.log(`\nRun: npm run verify -- <${Object.keys(GROUPS).join('|')}|name>`);
  process.exit(0);
}

const names = [...new Set(args.flatMap((a) => GROUPS[a] ?? [a]))];
const unknown = names.filter((n) => !CHECKS[n]);
if (unknown.length) { console.error(`unknown check: ${unknown.join(', ')}; there are: ${Object.keys(CHECKS).join(', ')}; groups: ${Object.keys(GROUPS).join(', ')}`); process.exit(2); }

let failed = 0;
for (const name of names) {
  const commit = git(['rev-parse', 'HEAD']) ?? 'unknown';
  // Uncommitted code is recorded by content, so the run stands once exactly that code is committed.
  const dirtyList = dirtyFiles().filter((f) => CODE_RE.test(f));
  const dirty = workingBlobs(dirtyList);
  const t0 = Date.now();
  console.error(`\n── ${name}: ${CHECKS[name].cmd.join(' ')}`);
  const r = spawnSync(CHECKS[name].cmd[0], CHECKS[name].cmd.slice(1), { cwd: ROOT, stdio: 'inherit' });
  const ok = r.status === 0;
  if (!ok) failed++;
  const seconds = Math.round((Date.now() - t0) / 1000);
  appendLedger({ check: name, ok, commit, dirty, seconds, at: new Date().toISOString(), on: `${platform()}-${arch()}` });
  console.error(`── ${name}: ${ok ? 'passed' : 'FAILED'} in ${seconds} s${dirtyList.length ? `; uncommitted code files: ${dirtyList.length}` : ''}`);
}
process.exit(failed ? 1 : 0);
