#!/usr/bin/env node
// Claude Code hooks, set in .claude/settings.json. One file, three moments of a session:
//   start        SessionStart: remembers what lay changed before the session and prints `npm run status` into the context;
//   stop         Stop: code changed in this session but no work entry did, or the types do not hold — the turn goes on once;
//   commit-gate  PreToolUse on `git commit`: docs errors, broken types or new repeated code stop the commit with the reason;
//   push-gate    not a Claude Code hook: the git hook pre-push calls it, so «what is code» is said in one place.
// A hook receives JSON on stdin. Exit 2 with text on stderr sends the text to the model; exit 0 lets things be.
// Nothing here replaces the git hooks and CI: those also see commits made by hand.
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, unlinkSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ROOT, check, git } from '../docs/lib.mjs';
import { CODE_RE, DOCS_RE, TYPES } from './config.mjs';
import { dirtyFiles, workingBlobs } from './ledger.mjs';

const NO_DOCS = /Docs: not needed/i;

function input() {
  try { return JSON.parse(readFileSync(0, 'utf8') || '{}'); } catch { return {}; }
}

function baselinePath(sessionId) {
  const dir = git(['rev-parse', '--git-path', 'dev-sessions']);
  if (!dir) return null;
  mkdirSync(join(ROOT, dir), { recursive: true });
  return join(ROOT, dir, `${String(sessionId || 'unknown').replace(/[^\w-]/g, '_')}.json`);
}

/** What the session changed: files that lie differently than at its start, and files of commits made since. */
export function sessionDelta(baseline, cwd = ROOT) {
  const dirtyNow = workingBlobs(dirtyFiles(cwd), cwd);
  const changed = new Set();
  for (const [f, blob] of Object.entries(dirtyNow)) if (!(f in baseline.dirty) || baseline.dirty[f] !== blob) changed.add(f);
  for (const f of Object.keys(baseline.dirty)) if (!(f in dirtyNow)) changed.add(f); // committed or put back since
  let messages = '';
  const head = git(['rev-parse', 'HEAD'], { cwd });
  if (baseline.head && head && head !== baseline.head) {
    for (const f of (git(['diff', '--name-only', baseline.head, head], { cwd }) ?? '').split('\n').filter(Boolean)) changed.add(f);
    messages = git(['log', '--format=%B', `${baseline.head}..${head}`], { cwd }) ?? '';
  }
  const files = [...changed];
  return { code: files.filter((f) => CODE_RE.test(f)), docs: files.filter((f) => DOCS_RE.test(f)), messages };
}

function start() {
  const hook = input();
  const file = baselinePath(hook.session_id);
  // A resumed or compacted session keeps its first baseline: what it changed before still counts as its own.
  if (file && !existsSync(file)) {
    writeFileSync(file, JSON.stringify({ head: git(['rev-parse', 'HEAD']), dirty: workingBlobs(dirtyFiles()), at: new Date().toISOString() }));
    // Baselines of sessions a month old are of no use to anyone.
    for (const old of readdirSync(dirname(file))) {
      const path = join(dirname(file), old);
      try { if (Date.now() - statSync(path).mtimeMs > 30 * 86400000) unlinkSync(path); } catch { /* not ours to insist */ }
    }
  }
  return import('./status.mjs').then(({ statusText }) => { console.log(statusText()); return 0; }, () => 0);
}

function stop() {
  const hook = input();
  if (hook.stop_hook_active) return 0; // said once already: the turn is not held twice
  const file = baselinePath(hook.session_id);
  if (!file || !existsSync(file)) return 0;
  const delta = sessionDelta(JSON.parse(readFileSync(file, 'utf8')));
  if (!delta.code.length) return 0;
  const say = [];
  if (!delta.docs.length && !NO_DOCS.test(delta.messages)) {
    say.push(`This session changed code (${delta.code.length} file(s): ${delta.code.slice(0, 5).join(', ')}${delta.code.length > 5 ? '…' : ''}) but nothing in docs/work/, docs/system/, docs/facts/ or docs/decisions.md.`,
      'By the rules of the project (docs/README.md): record the work in docs/work/ (state, «updated», what is left, what is needed from the owner) and correct the reference in docs/system/ if the design changed. If there is truly nothing to record, say so to the owner plainly.');
  }
  if (TYPES && delta.code.some((f) => TYPES.when.test(f))) {
    const r = spawnSync(TYPES.cmd[0], TYPES.cmd.slice(1), { cwd: ROOT, encoding: 'utf8' });
    if (r.status !== 0) say.push('The type check fails after the changes of this session:', `${r.stdout ?? ''}${r.stderr ?? ''}`.trim().split('\n').slice(0, 25).join('\n'));
  }
  if (!say.length) return 0;
  console.error(say.join('\n'));
  return 2;
}

function commitGate() {
  // The hook is called for every shell command of the session; only a commit is its business.
  const command = String(input().tool_input?.command ?? '');
  if (!/(^|[\s;&|(])git\b[^;&|]*\bcommit\b/.test(command)) return 0;
  const say = [];
  const { errors } = check();
  if (errors.length) say.push(`Docs: ${errors.length} error(s):`, ...errors.slice(0, 15).map((e) => '  ✗ ' + e));
  // `git add … && git commit` and `git commit -a` stage in the same command: then everything changed may go in.
  const stagesItself = /\bgit\b[^;&|]*\badd\b/.test(command) || /\bcommit\b[^;&|]*\s-[a-zA-Z]*a/.test(command);
  const staged = [...new Set([...(git(['diff', '--cached', '--name-only']) ?? '').split('\n').filter(Boolean), ...(stagesItself ? dirtyFiles() : [])])];
  if (TYPES && staged.some((f) => TYPES.when.test(f))) {
    const r = spawnSync(TYPES.cmd[0], TYPES.cmd.slice(1), { cwd: ROOT, encoding: 'utf8' });
    if (r.status !== 0) say.push('The type check fails:', `${r.stdout ?? ''}${r.stderr ?? ''}`.trim().split('\n').slice(0, 25).join('\n'));
  }
  if (staged.some((f) => CODE_RE.test(f))) {
    const r = spawnSync('node', ['tools/dev/hygiene.mjs'], { cwd: ROOT, encoding: 'utf8' });
    if (r.status !== 0) say.push(`${r.stderr ?? ''}`.trim());
  }
  if (!say.length) return 0;
  console.error(['Commit stopped:', ...say].join('\n'));
  return 2;
}

/** Whether pushed commits change code and say nothing in the living docs: files and messages between two commits. */
export function unrecorded(files, messages) {
  return files.some((f) => CODE_RE.test(f)) && !files.some((f) => DOCS_RE.test(f)) && !NO_DOCS.test(messages);
}

/** The git hook pre-push: stdin is «local ref, local sha, remote ref, remote sha» per line; the remote's name is argv[3]. */
function pushGate() {
  const zero = /^0+$/;
  const remote = process.argv[3] || 'origin';
  for (const line of readFileSync(0, 'utf8').split('\n').filter(Boolean)) {
    const [, localSha, , remoteSha] = line.split(' ');
    if (!localSha || zero.test(localSha)) continue; // a branch is deleted
    let base = remoteSha;
    if (zero.test(remoteSha ?? '0')) { // a new branch: what it adds to the remote's main line
      const main = git(['symbolic-ref', '--short', `refs/remotes/${remote}/HEAD`]) ?? `${remote}/main`;
      base = git(['merge-base', localSha, main]);
    }
    if (!base || git(['cat-file', '-e', base]) === null) continue;
    const files = (git(['diff', '--name-only', base, localSha]) ?? '').split('\n').filter(Boolean);
    if (!unrecorded(files, git(['log', '--format=%B', `${base}..${localSha}`]) ?? '')) continue;
    console.error(['Push stopped: the commits change code and nothing in the docs.',
      '  • record the work in docs/work/ (and docs/system/ if the design changed), or',
      '  • add the line «Docs: not needed» to a commit message.',
      'Rules: docs/README.md.'].join('\n'));
    return 1;
  }
  return 0;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const mode = process.argv[2];
  const run = { start, stop, 'commit-gate': commitGate, 'push-gate': pushGate }[mode];
  if (!run) { console.error('usage: session.mjs start|stop|commit-gate|push-gate'); process.exit(1); }
  // A fault of the hook itself must not hold a session or a commit: it is reported and lets things be.
  Promise.resolve().then(run).then((code) => process.exit(code ?? 0), (e) => { console.error(`hook ${mode}: ${e?.message ?? e}`); process.exit(0); });
}
