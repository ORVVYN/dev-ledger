// The ledger of checks: every run of a named check leaves a line — what ran, on which commit, how it ended.
// A work entry says «done» against this ledger, not against prose. The file is docs/checks/ledger.jsonl.
import { appendFileSync, existsSync, mkdirSync, readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { ROOT, git as gitIn } from '../docs/lib.mjs';
import { CHECKS, CODE_RE } from './config.mjs';

export { ROOT, CHECKS, CODE_RE };
export const LEDGER = join(ROOT, 'docs', 'checks', 'ledger.jsonl');

export const GROUPS = {
  fast: Object.keys(CHECKS).filter((k) => !CHECKS[k].slow),
  all: Object.keys(CHECKS).filter((k) => !CHECKS[k].e2e),
  full: Object.keys(CHECKS),
};

/** Files that differ from HEAD (changed, staged or new), as paths from the root. */
export function dirtyFiles(cwd = ROOT) {
  const out = gitIn(['status', '--porcelain', '-z', '--untracked-files=all'], { cwd, raw: true });
  if (!out) return [];
  const files = [];
  const parts = out.split('\0').filter(Boolean);
  for (let i = 0; i < parts.length; i++) {
    const code = parts[i].slice(0, 2);
    files.push(parts[i].slice(3));
    if (code[0] === 'R' || code[0] === 'C') i++; // the next part is the old name
  }
  return files;
}

export function readLedger(file = LEDGER) {
  if (!existsSync(file)) return [];
  const out = [];
  for (const line of readFileSync(file, 'utf8').split('\n')) {
    if (!line.trim()) continue;
    try { out.push(JSON.parse(line)); } catch { /* a broken line is not evidence */ }
  }
  return out;
}

export function appendLedger(entry, file = LEDGER) {
  mkdirSync(dirname(file), { recursive: true });
  appendFileSync(file, JSON.stringify(entry) + '\n');
}

/** The last run of every check. */
export function lastRuns(entries = readLedger()) {
  const last = {};
  for (const e of entries) if (e && typeof e.check === 'string') last[e.check] = e;
  return last;
}

/** Blob ids of files as they lie in the working tree; null for a file that is not there. */
export function workingBlobs(files, cwd = ROOT) {
  const out = {};
  const there = files.filter((f) => { const ok = existsSync(join(cwd, f)); if (!ok) out[f] = null; return ok; });
  if (!there.length) return out;
  let ids;
  try { ids = execFileSync('git', ['hash-object', '--stdin-paths'], { cwd, input: there.join('\n') + '\n', encoding: 'utf8', stdio: ['pipe', 'pipe', 'ignore'] }).trim().split('\n'); }
  catch { ids = []; }
  there.forEach((f, i) => { out[f] = ids[i] ?? null; });
  return out;
}

/** Blob ids of the given files in a commit; null for a file the commit does not have. */
function committedBlobs(commit, files, cwd) {
  const out = Object.fromEntries(files.map((f) => [f, null]));
  if (!files.length) return out;
  const listed = gitIn(['ls-tree', '-r', '-z', commit, '--', ...files], { cwd, raw: true });
  for (const row of (listed ?? '').split('\0').filter(Boolean)) {
    const tab = row.indexOf('\t');
    out[row.slice(tab + 1)] = row.slice(0, tab).split(' ')[2] ?? null;
  }
  return out;
}

/**
 * Whether a run still speaks for the code under `paths` (all code when empty): it must have passed, and every file
 * under them must lie now exactly as it lay at the run — committed or not. So a run made before the commit of the
 * same code stands after it, and a later change of any of those files makes it stale.
 * Returns { state: 'ok' | 'failed' | 'stale' | 'never', why }.
 */
export function standing(entry, paths = [], cwd = ROOT) {
  if (!entry) return { state: 'never', why: 'never run' };
  const under = (f) => (paths.length ? paths.some((p) => f === p || f.startsWith(p.replace(/\/$/, '') + '/')) : CODE_RE.test(f));
  const when = `${String(entry.at).slice(0, 10)} at ${String(entry.commit).slice(0, 7)}`;
  if (!entry.ok) return { state: 'failed', why: `failed ${when}` };
  const since = gitIn(['diff', '--name-only', entry.commit, 'HEAD'], { cwd });
  if (since === null) return { state: 'stale', why: `commit ${String(entry.commit).slice(0, 7)} is not found` };
  const atRun = entry.dirty ?? {};
  const files = [...new Set([...since.split('\n').filter(Boolean), ...dirtyFiles(cwd), ...Object.keys(atRun)])].filter(under);
  const now = workingBlobs(files, cwd);
  const then = committedBlobs(entry.commit, files.filter((f) => !(f in atRun)), cwd);
  const changed = files.filter((f) => (f in atRun ? atRun[f] : then[f]) !== now[f]);
  if (changed.length) return { state: 'stale', why: `the code has changed since (${changed.length} file(s)): ${changed.slice(0, 3).join(', ')}${changed.length > 3 ? '…' : ''}` };
  return { state: 'ok', why: `passed ${when}` };
}

/**
 * What the ledger says against the work entries, as warnings of the docs check: a check whose last run failed; and
 * an entry «done» whose field «evidence» names a check as `verify:name` that does not stand for the paths of the
 * entry (field «code») — never run, failed, or the code changed since.
 */
export function evidenceWarnings(workEntries, { entries = readLedger(), cwd = ROOT } = {}) {
  const warnings = [];
  const last = lastRuns(entries);
  for (const [name, e] of Object.entries(last)) {
    if (!e.ok) warnings.push(`the check «${name}» fails: last run ${String(e.at).slice(0, 10)} at ${String(e.commit).slice(0, 7)} (npm run verify -- ${name})`);
  }
  for (const w of workEntries) {
    if (w.fields.state !== 'done') continue;
    const named = [...(w.fields.evidence ?? '').matchAll(/verify:([a-z_]+)/g)].map((m) => m[1]);
    const paths = (w.fields.code ?? '').split(',').map((s) => s.trim()).filter(Boolean);
    for (const name of new Set(named)) {
      if (!CHECKS[name]) { warnings.push(`${w.id} «${w.title}»: «evidence» names an unknown check verify:${name}`); continue; }
      const s = standing(last[name], paths, cwd);
      if (s.state !== 'ok') warnings.push(`${w.id} «${w.title}»: «done», but the check verify:${name} does not stand — ${s.why}`);
    }
  }
  return warnings;
}
