// Shared part of the docs checker and builder: reads the sources in docs/, parses entries, compares with git.
// The source format is described in docs/README.md. No dependencies here; the builder alone needs `marked`.
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { join, dirname, resolve, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
export const DOCS = join(ROOT, 'docs');

/** Work states, in display order. */
export const WORK_STATES = ['in progress', 'code written', 'queued', 'deferred', 'done', 'dropped'];
/** States in which a work item is still open. */
export const OPEN_STATES = ['in progress', 'code written', 'queued', 'deferred'];
/** Fact statuses. */
export const FACT_STATUSES = ['confirmed', 'secondary sources', 'unconfirmed', 'disputed', 'refuted', 'outdated'];
/** Priorities: P1 — before release, P2 — quality and security, P3 — later. */
export const PRIORITIES = ['P1', 'P2', 'P3'];

const WORK_FIELDS = ['state', 'priority', 'waiting', 'owner', 'code', 'updated', 'size', 'evidence', 'origin'];
const FACT_FIELDS = ['status', 'source', 'checked', 'recheck', 'affects', 'origin'];
const FIELD_RE = /^([a-z][a-z ]*[a-z]):\s*(.*)$/i;
/** «## ID - Title»; a middle dot or a dash in place of the hyphen is taken as well. */
const ENTRY_RE = /^## (\S+) (?:-|·|–|—) (.+)$/;
export const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
/** Files of the living docs outside work/, facts/ and system/ whose links are checked too. */
export const LIVE_FILES = ['README.md', 'decisions.md'];

export function listMd(dir) {
  const abs = join(DOCS, dir);
  if (!existsSync(abs)) return [];
  return readdirSync(abs).filter((f) => f.endsWith('.md')).sort().map((f) => join(abs, f));
}

/** The file's header between «---» lines: «key: value». */
export function readDoc(file) {
  const text = readFileSync(file, 'utf8');
  const meta = {};
  let body = text;
  let bodyLine = 1;
  if (text.startsWith('---\n')) {
    const end = text.indexOf('\n---\n', 4);
    if (end !== -1) {
      for (const line of text.slice(4, end).split('\n')) {
        const m = FIELD_RE.exec(line.trim());
        if (m) meta[m[1].toLowerCase()] = m[2].trim();
      }
      body = text.slice(end + 5);
      bodyLine = text.slice(0, end + 5).split('\n').length;
    }
  }
  return { file, rel: relative(ROOT, file), meta, body, bodyLine, hasMeta: body !== text };
}

/** A file's entries: «# Group», «## ID - Title», fields right under the heading, free text after them. */
export function parseEntries(doc, kind) {
  const allowed = kind === 'work' ? WORK_FIELDS : FACT_FIELDS;
  const entries = [];
  const problems = [];
  const lines = doc.body.split('\n');
  let group = '';
  let cur = null;
  let inFields = false;
  let fence = false;
  const intro = [];
  lines.forEach((line, i) => {
    const lineNo = doc.bodyLine + i;
    if (/^```/.test(line)) fence = !fence;
    if (!fence && /^# /.test(line)) { group = line.slice(2).trim(); cur = null; return; }
    if (!fence && /^## /.test(line)) {
      const m = ENTRY_RE.exec(line);
      if (!m) { problems.push(`${doc.rel}:${lineNo}: an entry heading must read «## ID - Title»: ${line}`); cur = null; return; }
      cur = { id: m[1], title: m[2].trim(), group, fields: {}, body: [], file: doc.rel, line: lineNo, section: doc.meta.title || doc.rel };
      entries.push(cur);
      inFields = true;
      return;
    }
    if (!cur) { if (!group) intro.push(line); return; }
    if (inFields) {
      const m = FIELD_RE.exec(line);
      if (m && allowed.includes(m[1].toLowerCase())) { cur.fields[m[1].toLowerCase()] = m[2].trim(); return; }
      if (m && line.trim() && Object.keys(cur.fields).length === 0) {
        problems.push(`${doc.rel}:${lineNo}: unknown field «${m[1]}» (allowed: ${allowed.join(', ')})`);
      }
      inFields = false;
      if (!line.trim()) return;
    }
    cur.body.push(line);
  });
  for (const e of entries) e.body = e.body.join('\n').trim();
  return { entries, problems, intro: intro.join('\n').trim() };
}

export function loadAll() {
  const work = listMd('work').map(readDoc);
  const facts = listMd('facts').map(readDoc);
  const system = listMd('system').map(readDoc);
  const byOrder = (a, b) => (Number(a.meta.order || 999) - Number(b.meta.order || 999)) || a.rel.localeCompare(b.rel);
  work.sort(byOrder); facts.sort(byOrder); system.sort(byOrder);
  const problems = [];
  const parse = (docs, kind) => docs.flatMap((d) => {
    const r = parseEntries(d, kind);
    problems.push(...r.problems);
    d.intro = r.intro;
    d.entries = r.entries;
    return r.entries;
  });
  return { work, facts, system, workEntries: parse(work, 'work'), factEntries: parse(facts, 'facts'), problems };
}

/** Runs git in the repository (or in `cwd`); null when it fails. `raw` keeps the output as it is, for `-z` lists. */
export function git(args, { cwd = ROOT, raw = false } = {}) {
  try {
    // quotepath off: file names outside ASCII come as they are, not as escaped bytes.
    const out = execFileSync('git', ['-c', 'core.quotepath=off', ...args], { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
    return raw ? out : out.trim();
  } catch { return null; }
}

export function splitList(v) { return (v || '').split(',').map((s) => s.trim()).filter(Boolean); }

/** How many commits touched the paths after the given day; null if git is unavailable. */
export function commitsAfter(date, paths) {
  if (!paths.length) return 0;
  const out = git(['rev-list', '--count', `--since=${date}T23:59:59`, 'HEAD', '--', ...paths]);
  return out === null ? null : Number(out);
}

/** Cyrillic letters that look like Latin ones: «A7» typed on either keyboard must not be two different entries. */
const LOOKALIKE = { '\u0410': 'A', '\u0412': 'B', '\u0421': 'C', '\u0415': 'E', '\u041d': 'H', '\u041a': 'K', '\u041c': 'M', '\u041e': 'O', '\u0420': 'P', '\u0422': 'T', '\u0425': 'X', '\u0423': 'Y' };
export function sameLooking(id) { return id.toUpperCase().replace(/[\u0410\u0412\u0421\u0415\u041d\u041a\u041c\u041e\u0420\u0422\u0425\u0423]/g, (c) => LOOKALIKE[c]); }

export function today() { return new Date().toISOString().slice(0, 10); }
export function daysBetween(a, b) { return Math.round((Date.parse(b) - Date.parse(a)) / 86400000); }

/**
 * Checks the sources. Errors fail the build and the commit; warnings are shown on the summary page
 * («needs attention») and block nothing.
 */
export function check(data = loadAll()) {
  const errors = [...data.problems];
  const warnings = [];
  const now = today();

  const need = (doc, key) => { if (!doc.meta[key]) errors.push(`${doc.rel}: the file header has no «${key}»`); };
  for (const d of [...data.work, ...data.facts, ...data.system]) {
    if (!d.hasMeta) errors.push(`${d.rel}: no header between «---» lines`);
    need(d, 'title');
  }

  const seen = new Map();
  const unique = (e) => {
    const key = sameLooking(e.id);
    if (seen.has(key)) errors.push(`${e.file}:${e.line}: the id «${e.id}» is already taken in ${seen.get(key)} (or looks the same)`);
    else seen.set(key, `${e.file}:${e.line}`);
  };
  const dateField = (e, key, required, futureOk = false) => {
    const v = e.fields[key];
    if (!v) { if (required) errors.push(`${e.file}:${e.line}: «${e.id}» has no «${key}»`); return null; }
    const d = v.slice(0, 10);
    if (!DATE_RE.test(d) || Number.isNaN(Date.parse(d))) { errors.push(`${e.file}:${e.line}: «${key}» of «${e.id}» must be a date YYYY-MM-DD, found «${v}»`); return null; }
    if (d > now && !futureOk) errors.push(`${e.file}:${e.line}: «${key}» of «${e.id}» is in the future: ${d}`);
    return d;
  };

  for (const e of data.workEntries) {
    unique(e);
    const st = e.fields.state;
    if (!WORK_STATES.includes(st)) errors.push(`${e.file}:${e.line}: «${e.id}» has the state «${st ?? ''}», allowed: ${WORK_STATES.join(', ')}`);
    const pr = e.fields.priority;
    if (pr && !PRIORITIES.includes(pr)) errors.push(`${e.file}:${e.line}: «${e.id}» has the priority «${pr}», allowed: ${PRIORITIES.join(', ')}`);
    const upd = dateField(e, 'updated', true);
    for (const p of splitList(e.fields.code)) if (!existsSync(join(ROOT, p))) errors.push(`${e.file}:${e.line}: «code» of «${e.id}» names a path that does not exist: ${p}`);
    if (st === 'in progress' && upd && daysBetween(upd, now) > 14) warnings.push(`${e.id} «${e.title}» is «in progress», but the entry has not been touched for ${daysBetween(upd, now)} days`);
    if (st === 'code written' && !e.fields.waiting) warnings.push(`${e.id} «${e.title}»: «code written», but it does not say which trial it waits for (field «waiting»)`);
    if (st === 'done' && !e.fields.evidence) warnings.push(`${e.id} «${e.title}»: «done», but it does not say what proved it (field «evidence»)`);
  }

  seen.clear();
  for (const e of data.factEntries) {
    unique(e);
    const st = e.fields.status;
    if (!FACT_STATUSES.includes(st)) errors.push(`${e.file}:${e.line}: «${e.id}» has the status «${st ?? ''}», allowed: ${FACT_STATUSES.join(', ')}`);
    dateField(e, 'checked', true);
    if (st !== 'unconfirmed' && !e.fields.source) errors.push(`${e.file}:${e.line}: «${e.id}» has no «source»`);
    const re = dateField(e, 'recheck', false, true);
    if (re && re <= now) warnings.push(`${e.id} «${e.title}»: due for a recheck (${re})`);
  }

  for (const d of data.system) {
    need(d, 'verified');
    const date = (d.meta.verified || '').slice(0, 10);
    if (d.meta.verified && !DATE_RE.test(date)) { errors.push(`${d.rel}: «verified» must be a date YYYY-MM-DD`); continue; }
    const paths = splitList(d.meta.code);
    for (const p of paths) if (!existsSync(join(ROOT, p))) errors.push(`${d.rel}: «code» names a path that does not exist: ${p}`);
    const live = paths.filter((p) => existsSync(join(ROOT, p)));
    if (date && live.length) {
      const n = commitsAfter(date, live);
      d.staleCommits = n;
      if (n) warnings.push(`${d.rel} «${d.meta.title}» was verified against the code on ${date}; the code has changed since: ${n} commit(s) in ${live.join(', ')}`);
    }
  }

  // links to files inside the living docs
  const linkRe = /\]\(([^)\s]+?)(#[^)]*)?\)/g;
  for (const d of [...data.work, ...data.facts, ...data.system, ...LIVE_FILES.map((f) => join(DOCS, f)).filter(existsSync).map(readDoc)]) {
    let m;
    while ((m = linkRe.exec(d.body))) {
      const href = m[1];
      if (/^[a-z]+:/i.test(href) || href.startsWith('#')) continue;
      let target;
      try { target = resolve(dirname(d.file), decodeURIComponent(href)); } catch { target = resolve(dirname(d.file), href); }
      if (!existsSync(target)) errors.push(`${d.rel}: the link leads nowhere: ${href}`);
    }
  }
  return { errors, warnings, data };
}
