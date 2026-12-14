import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { dirtyFiles, evidenceWarnings, lastRuns, standing, workingBlobs } from '../dev/ledger.mjs';
import { groupPlaces, repeats, sameNames, significant } from '../dev/hygiene.mjs';
import { sessionDelta, unrecorded } from '../dev/session.mjs';

// The ledger of checks, repeated code, what a session changed. Each test works in a repository of its own.
function repo() {
  const dir = mkdtempSync(join(tmpdir(), 'dev-ledger-'));
  const git = (...args) => execFileSync('git', args, { cwd: dir, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  git('init', '-q');
  git('config', 'user.email', 'test@example.invalid');
  git('config', 'user.name', 'Test');
  git('config', 'commit.gpgsign', 'false');
  const write = (file, text) => { mkdirSync(join(dir, file, '..'), { recursive: true }); writeFileSync(join(dir, file), text); };
  const commit = (message) => { git('add', '-A'); git('commit', '-q', '-m', message); return git('rev-parse', 'HEAD'); };
  write('src/a/a.ts', 'export const a = 1;\n');
  write('src/b/b.ts', 'export const b = 1;\n');
  write('docs/work/x.md', '---\ntitle: Area\n---\n\nAn entry.\n');
  const first = commit('first');
  return { dir, git, write, commit, first };
}
// `docs` is the one check every project's config has.
const run = (r, ok = true) => ({ check: 'docs', ok, commit: r.git('rev-parse', 'HEAD'), dirty: workingBlobs(dirtyFiles(r.dir).filter((f) => f.startsWith('src/')), r.dir), at: '2026-01-14T10:00:00.000Z' });

test('a run made on uncommitted code stands once exactly that code is committed, and falls when the code changes', () => {
  const r = repo();
  r.write('src/a/a.ts', 'export const a = 2;\n');
  const entry = run(r);
  assert.equal(standing(entry, [], r.dir).state, 'ok');
  r.commit('the same code');
  assert.equal(standing(entry, [], r.dir).state, 'ok', 'the commit of what was checked keeps the run');
  r.write('docs/work/x.md', '---\ntitle: Area\n---\n\nThe entry has changed.\n');
  assert.equal(standing(entry, [], r.dir).state, 'ok', 'documentation is not the code under check');
  r.write('src/a/a.ts', 'export const a = 3;\n');
  const stale = standing(entry, [], r.dir);
  assert.equal(stale.state, 'stale');
  assert.match(stale.why, /src\/a\/a\.ts/);
  r.commit('later change');
  assert.equal(standing(entry, [], r.dir).state, 'stale');
  // A file whose name is not ASCII is seen like any other.
  const fresh = run(r);
  r.write('src/a/r\u00e9sum\u00e9.ts', 'export const c = 1;\n');
  r.commit('a file with an accented name');
  assert.match(standing(fresh, [], r.dir).why, /r\u00e9sum\u00e9\.ts/);
});

test('a run speaks only for the paths asked about; a failed run and no run are told apart', () => {
  const r = repo();
  const entry = run(r);
  r.write('src/b/b.ts', 'export const b = 2;\n');
  r.commit('b changes');
  assert.equal(standing(entry, ['src/a'], r.dir).state, 'ok');
  assert.equal(standing(entry, ['src/b'], r.dir).state, 'stale');
  assert.equal(standing(run(r, false), [], r.dir).state, 'failed');
  assert.equal(standing(undefined, [], r.dir).state, 'never');
  assert.equal(standing({ ...entry, commit: '0'.repeat(40) }, [], r.dir).state, 'stale');
});

test('the docs check hears the ledger: a failing check, and «done» whose named check does not stand', () => {
  const r = repo();
  const passed = run(r);
  const work = (fields) => ({ id: 'T1', title: 'Work', fields });
  const done = work({ state: 'done', evidence: '2026-01-14: verify:docs', code: 'src/a' });
  assert.deepEqual(evidenceWarnings([done], { entries: [passed], cwd: r.dir }), []);
  assert.match(evidenceWarnings([done], { entries: [], cwd: r.dir })[0], /verify:docs does not stand — never run/);
  assert.match(evidenceWarnings([work({ ...done.fields, evidence: 'verify:nosuch' })], { entries: [passed], cwd: r.dir })[0], /unknown check/);
  assert.deepEqual(evidenceWarnings([work({ ...done.fields, state: 'code written' })], { entries: [], cwd: r.dir }), [], 'only «done» is held to the ledger');
  r.write('src/a/a.ts', 'export const a = 9;\n');
  assert.match(evidenceWarnings([done], { entries: [passed], cwd: r.dir })[0], /the code has changed since/);
  const failing = evidenceWarnings([], { entries: [passed, { ...passed, ok: false }], cwd: r.dir });
  assert.match(failing[0], /the check «docs» fails/);
  assert.equal(lastRuns([passed, { ...passed, ok: false }]).docs.ok, false);
});

test('a session answers for what it changed, not for what lay changed before it', () => {
  const r = repo();
  r.write('src/a/a.ts', 'export const a = 5;\n'); // changed before the session
  const baseline = { head: r.first, dirty: workingBlobs(dirtyFiles(r.dir), r.dir) };
  assert.deepEqual(sessionDelta(baseline, r.dir), { code: [], docs: [], messages: '' });
  r.write('src/b/b.ts', 'export const b = 5;\n');
  assert.deepEqual(sessionDelta(baseline, r.dir).code, ['src/b/b.ts']);
  r.write('docs/work/x.md', '---\ntitle: Area\n---\n\nThe work is recorded.\n');
  assert.deepEqual(sessionDelta(baseline, r.dir).docs, ['docs/work/x.md']);
  r.commit('work\n\nDocs: not needed');
  const after = sessionDelta(baseline, r.dir);
  assert.ok(after.code.includes('src/b/b.ts'), 'a commit of the session is still its change');
  assert.match(after.messages, /Docs: not needed/);
});

test('a push with code and no word in the living docs is unrecorded; a work entry or the line in a message records it', () => {
  assert.equal(unrecorded(['src/a/a.ts'], 'fix'), true);
  assert.equal(unrecorded(['src/a/a.ts', 'docs/work/x.md'], 'fix'), false);
  assert.equal(unrecorded(['src/a/a.ts', 'docs/archive/old.md'], 'fix'), true, 'the archive is not the living docs');
  assert.equal(unrecorded(['src/a/a.ts'], 'fix\n\nDocs: not needed'), false);
  assert.equal(unrecorded(['README.md'], 'words'), false, 'no code, nothing to record');
});

test('repeated blocks of code are found across files; comments, imports and short lines do not count', () => {
  const block = ['const total = items.reduce((sum, item) => sum + item.price, 0);', 'const withTax = Math.round(total * (1 + rate) * 100) / 100;',
    'if (withTax > limit) throw new Error(`over the limit: ${withTax}`);', 'const lines = items.map((item) => `${item.name}: ${item.price}`);',
    'const header = `Invoice ${number} of ${date}, ${items.length} items`;', 'return [header, ...lines, `Total: ${withTax}`].join("\\n");'].join('\n');
  const files = [
    { file: 'a.ts', text: `import x from 'y';\n// a comment that is long enough to count as a line\n${block}\n` },
    { file: 'b.ts', text: `function other() {\n  ${block.split('\n').join('\n  ')}\n}\n` },
    { file: 'c.ts', text: 'export function squash(s) { return s; }\nconst unrelated = "nothing here repeats anything at all";\n' },
  ];
  assert.equal(significant(files[0].text).length, 6);
  const found = repeats(files);
  assert.equal(found.size, 1);
  assert.deepEqual([...found.values()][0].map((p) => p.file).sort(), ['a.ts', 'b.ts']);
  assert.equal(groupPlaces(found)[0].files, 'a.ts ↔ b.ts');
  assert.equal(repeats([files[0], files[2]]).size, 0);
  const helpers = ['a', 'b', 'c'].map((n) => ({ file: `${n}.ts`, text: 'export function squash(s) { return s; }\n' }));
  assert.deepEqual(sameNames(helpers), [{ name: 'squash', files: ['a.ts', 'b.ts', 'c.ts'] }]);
  assert.deepEqual(sameNames(helpers.slice(0, 2)), []);
});
