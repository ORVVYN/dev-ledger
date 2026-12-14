#!/usr/bin/env node
// Builds HTML from the sources in docs/: npm run docs. Output goes to docs/_html/ (not in git); open index.html.
import { mkdirSync, writeFileSync, rmSync, existsSync } from 'node:fs';
import { join, dirname, resolve, relative, basename } from 'node:path';
import { ROOT, DOCS, WORK_STATES, OPEN_STATES, FACT_STATUSES, PRIORITIES, check, git, today, readDoc, listMd } from './lib.mjs';
import { evidenceWarnings } from '../dev/ledger.mjs';
import { PROJECT } from '../dev/config.mjs';

// The only dependency of the docs tools; the check works without it.
const { marked } = await import('marked').catch(() => {
  console.error('Building the pages needs the package `marked` (a dev dependency): npm install --save-dev marked');
  process.exit(1);
});

const OUT = join(DOCS, '_html');
const { errors, warnings, data } = check();
warnings.push(...evidenceWarnings(data.workEntries));
const quiet = process.argv.includes('--quiet');

const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const slug = (file) => basename(file, '.md');
/** ADR files: docs/decisions/NNN-name.md. */
const ADR_RE = /^decisions\/\d{3}-[^/]+\.md$/;

/** Where a link to a source file points in the built pages. */
function outPathFor(absTarget) {
  const rel = relative(DOCS, absTarget);
  if (rel.startsWith('work/')) return join(OUT, 'work.html');
  if (rel.startsWith('facts/')) return join(OUT, 'facts.html');
  if (rel.startsWith('system/') && rel.endsWith('.md')) return join(OUT, 'system', slug(rel) + '.html');
  if (ADR_RE.test(rel)) return join(OUT, 'adr', slug(rel) + '.html');
  if (rel === 'decisions.md') return join(OUT, 'decisions.html');
  if (rel === 'README.md') return join(OUT, 'rules.html');
  return absTarget; // anything else: as it lies in the repository
}

let ctx = { src: DOCS, out: OUT };
marked.use({
  gfm: true,
  walkTokens(token) {
    if (token.type !== 'link' && token.type !== 'image') return;
    const href = token.href || '';
    if (/^[a-z]+:/i.test(href) || href.startsWith('#')) return;
    const [path, hash] = href.split('#');
    let abs;
    try { abs = resolve(ctx.src, decodeURIComponent(path)); } catch { abs = resolve(ctx.src, path); }
    const target = outPathFor(abs);
    token.href = relative(dirname(ctx.out), target).split('/').map(encodeURIComponent).join('/') + (hash ? '#' + hash : '');
  },
});
function md(text, srcFile, outFile) {
  ctx = { src: dirname(srcFile), out: outFile };
  return marked.parse(text || '');
}

const CSS = `
:root{--bg:#f1f5f4;--panel:#fff;--ink:#0c1b29;--mute:#465564;--line:#dce3e2;--accent:#2a7569;--ok:#1d7a46;--warn:#9a5b00;--bad:#b3261e;--idle:#5d6d7a;--chip:#e7eeed}
@media(prefers-color-scheme:dark){:root{--bg:#0a1621;--panel:#0f2130;--ink:#e7eeed;--mute:#a3b4b9;--line:#1f3647;--accent:#8fd3c6;--ok:#6fcf97;--warn:#f0b35a;--bad:#ff8a80;--idle:#a3b4b9;--chip:#152b3c}}
*{box-sizing:border-box}html{-webkit-text-size-adjust:100%}
body{margin:0;background:var(--bg);color:var(--ink);font:16px/1.55 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif}
a{color:var(--accent)}
header.top{position:sticky;top:0;z-index:5;background:var(--panel);border-bottom:1px solid var(--line)}
header.top nav{max-width:1100px;margin:0 auto;padding:10px 20px;display:flex;gap:6px 18px;flex-wrap:wrap;align-items:baseline}
header.top b{margin-right:8px}header.top a{text-decoration:none;color:var(--mute)}header.top a.on{color:var(--ink);font-weight:600}
header.top small{margin-left:auto;color:var(--mute)}
main{max-width:1100px;margin:0 auto;padding:24px 20px 80px}
h1{font-size:28px;line-height:1.2;margin:8px 0 6px}h2{font-size:21px;margin:34px 0 10px}h3{font-size:17px;margin:22px 0 8px}
p.lead{color:var(--mute);margin:0 0 18px;max-width:75ch}
.grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:10px;margin:14px 0}
.stat{background:var(--panel);border:1px solid var(--line);border-radius:10px;padding:12px 14px;text-decoration:none;color:inherit;display:block}
.stat b{display:block;font-size:26px;line-height:1.1}.stat span{color:var(--mute);font-size:14px}
.card{background:var(--panel);border:1px solid var(--line);border-radius:10px;padding:14px 16px;margin:10px 0}
.card h3{margin:0 0 6px;font-size:17px}.card h3 code{font-size:13px;color:var(--mute);background:none;padding:0;margin-right:6px}
.card .body{max-width:80ch}.card .body>:first-child{margin-top:8px}.card .body>:last-child{margin-bottom:0}
dl.f{display:grid;grid-template-columns:max-content 1fr;gap:2px 12px;margin:6px 0 0;font-size:14px}dl.f dt{color:var(--mute)}dl.f dd{margin:0;overflow-wrap:anywhere}
.chip{display:inline-block;border-radius:999px;padding:1px 10px;font-size:13px;background:var(--chip);white-space:nowrap;vertical-align:middle}
.chip.ok{color:var(--ok)}.chip.warn{color:var(--warn)}.chip.bad{color:var(--bad)}.chip.idle{color:var(--idle)}.chip.act{color:var(--accent)}
.owner{border-left:3px solid var(--warn);padding-left:10px;margin-top:8px}
.bar{display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin:14px 0;position:sticky;top:44px;background:var(--bg);padding:8px 0;z-index:4}
.bar button{font:inherit;font-size:14px;border:1px solid var(--line);background:var(--panel);color:var(--ink);border-radius:999px;padding:3px 12px;cursor:pointer}
.bar button.on{background:var(--ink);color:var(--bg);border-color:var(--ink)}
.bar input{font:inherit;font-size:14px;padding:5px 10px;border:1px solid var(--line);border-radius:8px;background:var(--panel);color:var(--ink);min-width:220px;flex:1}
ul.plain{list-style:none;padding:0;margin:8px 0}ul.plain li{padding:7px 0;border-bottom:1px solid var(--line)}
ul.plain li small{color:var(--mute)}
.note{background:var(--panel);border:1px solid var(--line);border-left:3px solid var(--warn);border-radius:8px;padding:10px 14px;margin:14px 0}
.doc{max-width:80ch}.doc table,.card table{border-collapse:collapse;display:block;overflow-x:auto;max-width:100%;margin:12px 0;font-size:14.5px}
th,td{border:1px solid var(--line);padding:6px 10px;text-align:left;vertical-align:top}th{background:var(--chip)}
.wide .doc{max-width:none}
code{background:var(--chip);padding:1px 5px;border-radius:4px;font-size:.9em}pre{background:var(--chip);padding:12px;border-radius:8px;overflow-x:auto}pre code{padding:0;background:none}
.hidden{display:none!important}
`;

const NAV = [
  ['index.html', 'Summary'], ['work.html', 'Work'], ['facts.html', 'Facts'], ['system.html', 'How it works'],
  ['decisions.html', 'Decisions'], ['rules.html', 'Rules'],
];
const head = git(['log', '-1', '--format=%h of %cs']) || '';

function page(outRel, title, body, { wide = false, script = '' } = {}) {
  const out = join(OUT, outRel);
  const up = relative(dirname(out), OUT) || '.';
  const on = (href) => href === outRel || (href === 'system.html' && outRel.startsWith('system/')) || (href === 'decisions.html' && outRel.startsWith('adr/'));
  const nav = NAV.map(([href, name]) => `<a href="${up}/${href}"${on(href) ? ' class="on"' : ''}>${name}</a>`).join('');
  const html = `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(title)} — ${esc(PROJECT)}</title><style>${CSS}</style></head>
<body${wide ? ' class="wide"' : ''}><header class="top"><nav><b>${esc(PROJECT)}</b>${nav}<small>built ${today()}${head ? ', commit ' + esc(head) : ''}</small></nav></header>
<main>${body}</main>${script ? `<script>${script}</script>` : ''}</body></html>
`;
  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(out, html);
}

const STATE_CLASS = { 'in progress': 'act', 'code written': 'warn', queued: 'idle', deferred: 'idle', done: 'ok', dropped: 'idle' };
const FACT_CLASS = { confirmed: 'ok', 'secondary sources': 'warn', unconfirmed: 'warn', disputed: 'warn', refuted: 'bad', outdated: 'bad' };
const chip = (text, cls) => `<span class="chip ${cls || 'idle'}">${esc(text)}</span>`;

function entryCard(e, kind, outFile) {
  const state = kind === 'work' ? e.fields.state : e.fields.status;
  const cls = (kind === 'work' ? STATE_CLASS : FACT_CLASS)[state];
  const skip = kind === 'work' ? ['state', 'priority', 'owner'] : ['status'];
  const rows = Object.entries(e.fields).filter(([k]) => !skip.includes(k))
    .map(([k, v]) => `<dt>${esc(k)}</dt><dd>${marked.parseInline(v)}</dd>`).join('');
  const owner = e.fields.owner ? `<div class="owner"><b>Needed from the owner:</b> ${marked.parseInline(e.fields.owner)}</div>` : '';
  const prio = kind === 'work' && e.fields.priority ? ' ' + chip(e.fields.priority, e.fields.priority === 'P1' ? 'warn' : 'idle') : '';
  const text = (e.id + ' ' + e.title + ' ' + Object.values(e.fields).join(' ') + ' ' + e.body).toLowerCase();
  return `<article class="card" id="${esc(e.id)}" data-state="${esc(state)}" data-text="${esc(text)}">
<h3><code>${esc(e.id)}</code>${esc(e.title)} ${chip(state, cls)}${prio}</h3>
${owner}<dl class="f">${rows}</dl><div class="body">${md(e.body, join(ROOT, e.file), outFile)}</div></article>`;
}

const FILTER_JS = `
const cards=[...document.querySelectorAll('article.card')],btns=[...document.querySelectorAll('.bar button')],q=document.querySelector('.bar input');
let state=new URLSearchParams(location.search).get('s')||'';
function apply(){const t=q.value.trim().toLowerCase();
cards.forEach(c=>c.classList.toggle('hidden',!((!state||(state==='open'?${JSON.stringify(OPEN_STATES)}.includes(c.dataset.state):c.dataset.state===state))&&(!t||c.dataset.text.includes(t)))));
btns.forEach(b=>b.classList.toggle('on',b.dataset.s===state));
document.querySelectorAll('section.grp').forEach(s=>s.classList.toggle('hidden',!s.querySelector('article.card:not(.hidden)')));}
btns.forEach(b=>b.onclick=()=>{state=b.dataset.s;apply()});q.oninput=apply;apply();
if(location.hash){const el=document.getElementById(decodeURIComponent(location.hash.slice(1)));if(el){el.classList.remove('hidden');el.scrollIntoView()}}
`;

function listPage(outRel, title, lead, docs, entries, kind) {
  const outFile = join(OUT, outRel);
  const states = kind === 'work' ? WORK_STATES : FACT_STATUSES;
  const key = kind === 'work' ? 'state' : 'status';
  const count = (s) => entries.filter((e) => e.fields[key] === s).length;
  const buttons = [`<button data-s="">all · ${entries.length}</button>`]
    .concat(kind === 'work' ? [`<button data-s="open">open · ${entries.filter((e) => OPEN_STATES.includes(e.fields[key])).length}</button>`] : [])
    .concat(states.filter(count).map((s) => `<button data-s="${esc(s)}">${esc(s)} · ${count(s)}</button>`)).join('');
  let body = `<h1>${esc(title)}</h1><p class="lead">${lead}</p><div class="bar">${buttons}<input type="search" placeholder="Search the text and ids"></div>`;
  for (const d of docs) {
    let group = null;
    let open = false;
    body += `<h2 id="${esc(slug(d.file))}">${esc(d.meta.title || slug(d.file))}</h2>`;
    if (d.intro) body += `<div class="doc">${md(d.intro, d.file, outFile)}</div>`;
    for (const e of d.entries) {
      if (e.group !== group) { if (open) body += '</section>'; body += `<section class="grp">${e.group ? `<h3>${esc(e.group)}</h3>` : ''}`; open = true; group = e.group; }
      body += entryCard(e, kind, outFile);
    }
    if (open) body += '</section>';
  }
  if (!entries.length) body += '<p class="note">No entries yet.</p>';
  page(outRel, title, body, { script: FILTER_JS });
}

// ── build ─────────────────────────────────────────────────────────────────────────────────────────
rmSync(OUT, { recursive: true, force: true });
mkdirSync(OUT, { recursive: true });

const W = data.workEntries;
const open = W.filter((e) => OPEN_STATES.includes(e.fields.state));
const byState = (s) => W.filter((e) => e.fields.state === s);
const li = (e, extra = '') => `<li><a href="work.html#${encodeURIComponent(e.id)}"><code>${esc(e.id)}</code> ${esc(e.title)}</a> <small>· ${esc(e.section)}${extra}</small></li>`;

let home = `<h1>${esc(PROJECT)}: state of the work and the docs</h1>
<p class="lead">These pages are built from the sources in <code>docs/</code>. Edit the sources, not the pages: the rules are on the «Rules» tab.</p>`;
if (errors.length) home += `<div class="note"><b>Errors in the sources (${errors.length}):</b><ul>${errors.map((e) => `<li>${esc(e)}</li>`).join('')}</ul></div>`;
home += `<div class="grid">${WORK_STATES.map((s) => `<a class="stat" href="work.html?s=${encodeURIComponent(s)}"><b>${byState(s).length}</b><span>${esc(s)}</span></a>`).join('')}</div>`;

// Owner's list: by priority (P1 first), then in file order; within a priority a group called «Urgent» comes first.
const rank = (e) => (PRIORITIES.indexOf(e.fields.priority) + 1 || 9) * 10 + (/urgent/i.test(e.group) ? 0 : 1);
const owner = open.filter((e) => e.fields.owner).map((e, i) => [e, i]).sort(([a, i], [b, j]) => rank(a) - rank(b) || i - j).map(([e]) => e);
home += `<h2>Needed from the owner · ${owner.length}</h2>` + (owner.length
  ? `<ul class="plain">${owner.map((e) => `<li><a href="work.html#${encodeURIComponent(e.id)}"><code>${esc(e.id)}</code> ${esc(e.title)}</a>${e.fields.priority ? ' ' + chip(e.fields.priority, e.fields.priority === 'P1' ? 'warn' : 'idle') : ''}<br>${marked.parseInline(e.fields.owner)}</li>`).join('')}</ul>`
  : '<p class="lead">Nothing waits for a decision or an action of the owner.</p>');
home += `<h2>In progress · ${byState('in progress').length}</h2><ul class="plain">${byState('in progress').map((e) => li(e, ', updated ' + esc(e.fields.updated))).join('') || '<li>—</li>'}</ul>`;
home += `<h2>Code written, not tried · ${byState('code written').length}</h2><ul class="plain">${byState('code written').map((e) => li(e, e.fields.waiting ? ' · waiting: ' + esc(e.fields.waiting) : '')).join('') || '<li>—</li>'}</ul>`;

const F = data.factEntries;
const weak = F.filter((e) => ['unconfirmed', 'disputed', 'secondary sources'].includes(e.fields.status));
home += `<h2>Facts · ${F.length}</h2><div class="grid">${FACT_STATUSES.map((s) => `<a class="stat" href="facts.html?s=${encodeURIComponent(s)}"><b>${F.filter((e) => e.fields.status === s).length}</b><span>${esc(s)}</span></a>`).join('')}</div>`;
if (weak.length) home += `<p class="lead">Not backed by a primary source: ${weak.length}. Check them before work that depends on them.</p>`;
home += `<h2>Needs attention · ${warnings.length}</h2>` + (warnings.length
  ? `<ul class="plain">${warnings.map((w) => `<li>${esc(w)}</li>`).join('')}</ul>`
  : '<p class="lead">The references keep up with the code, no fact is due for a recheck, every check stands.</p>');
const recent = [...W].sort((a, b) => (b.fields.updated || '').localeCompare(a.fields.updated || '')).slice(0, 12);
home += `<h2>Latest changes in the work</h2><ul class="plain">${recent.map((e) => `<li>${esc(e.fields.updated)} · <a href="work.html#${encodeURIComponent(e.id)}"><code>${esc(e.id)}</code> ${esc(e.title)}</a> ${chip(e.fields.state, STATE_CLASS[e.fields.state])}</li>`).join('')}</ul>`;
page('index.html', 'Summary', home);

listPage('work.html', 'Work', 'Everything done, going on and ahead. «Done» is proved by a test or by hand; «code written» is written and passes its own tests but has not been tried on the real thing.', data.work, W, 'work');
listPage('facts.html', 'Facts', 'Outside facts the code and the decisions rest on: terms of services, formats, prices, regulations. Each has a source, the date it was checked and a status. Refuted ones are kept so that the mistake does not come back.', data.facts, F, 'facts');

let sys = '<h1>How it works</h1><p class="lead">References on how the system works now. Each names the code it describes; when that code changes after the reference was verified, the reference is marked as lagging.</p>';
sys += '<ul class="plain">';
for (const d of data.system) {
  const out = `system/${slug(d.file)}.html`;
  const stale = d.staleCommits ? chip(`lagging: ${d.staleCommits} commit(s) since verified`, 'bad') : chip('verified ' + (d.meta.verified || '?'), 'ok');
  sys += `<li><a href="${out}">${esc(d.meta.title)}</a> ${stale}${d.meta.code ? `<br><small>${esc(d.meta.code)}</small>` : ''}</li>`;
  const banner = d.staleCommits
    ? `<div class="note">Verified against the code on ${esc(d.meta.verified)}. The code it describes has changed since (${d.staleCommits} commit(s)): the text may lag.</div>`
    : `<p class="lead">Verified against the code on ${esc(d.meta.verified || '—')}${d.meta.code ? ': <code>' + esc(d.meta.code) + '</code>' : ''}</p>`;
  page(out, d.meta.title, `<h1>${esc(d.meta.title)}</h1>${banner}<div class="doc">${md(d.body, d.file, join(OUT, out))}</div>`);
}
sys += data.system.length ? '</ul>' : '</ul><p class="note">No references yet.</p>';
page('system.html', 'How it works', sys);

for (const [src, out, title] of [['decisions.md', 'decisions.html', 'Decisions'], ['README.md', 'rules.html', 'Rules']]) {
  const file = join(DOCS, src);
  if (!existsSync(file)) continue;
  const d = readDoc(file);
  page(out, title, `<div class="doc">${md(d.body, file, join(OUT, out))}</div>`, { wide: src === 'decisions.md' });
}
// ADRs: the full reasoning behind the decisions the journal links to.
for (const file of listMd('decisions').filter((f) => ADR_RE.test(relative(DOCS, f)))) {
  const d = readDoc(file);
  const out = `adr/${slug(file)}.html`;
  const title = (/^# (.+)$/m.exec(d.body)?.[1] || slug(file)).trim();
  page(out, title, `<div class="doc">${md(d.body, file, join(OUT, out))}</div>`);
}

if (!quiet) {
  console.log(`Built: ${relative(ROOT, OUT)}/index.html — ${W.length} work entries, ${F.length} facts, ${data.system.length} references.`);
  if (errors.length) console.error(`Errors in the sources: ${errors.length} — npm run docs:check`);
  else if (warnings.length) console.log(`Needs attention: ${warnings.length} — see «Needs attention» on the summary page.`);
}
