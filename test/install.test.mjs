import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { SCRIPTS, configFor, install, mergeRules, mergeSettings } from '../install.mjs';

function project(files = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'dev-ledger-project-'));
  const git = (...args) => execFileSync('git', args, { cwd: dir, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  git('init', '-q');
  git('config', 'user.email', 'test@example.invalid');
  git('config', 'user.name', 'Test');
  git('config', 'commit.gpgsign', 'false');
  for (const [file, text] of Object.entries({ 'src/index.js': 'export const one = 1;\n', ...files })) {
    mkdirSync(join(dir, file, '..'), { recursive: true });
    writeFileSync(join(dir, file), text);
  }
  git('add', '-A'); git('commit', '-q', '-m', 'first');
  // The installed tools run their own tests: a nested runner must not report into this one.
  const env = { ...process.env };
  delete env.NODE_TEST_CONTEXT;
  const node = (...args) => execFileSync(process.execPath, args, { cwd: dir, env, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  const read = (file) => readFileSync(join(dir, file), 'utf8');
  return { dir, git, node, read };
}
const quiet = () => {};

test('the settings of a project are guessed from what it has', () => {
  const plain = configFor({ name: 'app', scripts: {} });
  assert.match(plain, /export const PROJECT = "app"/);
  assert.match(plain, /export const TYPES = null/);
  assert.doesNotMatch(plain, /unit:|types:/);
  const rich = configFor({ name: 'app', scripts: { typecheck: 'tsc', test: 'vitest', lint: 'eslint .', e2e: 'playwright test' }, python: true });
  for (const name of ['types', 'unit', 'lint', 'pytest', 'e2e']) assert.match(rich, new RegExp(`\\n  ${name}: \\{`));
  assert.match(rich, /TYPES = \{ when: /);
  assert.doesNotMatch(configFor({ name: 'app', scripts: { test: 'echo "Error: no test specified" && exit 1' } }), /unit:/);
});

test('hooks and rules a project already has are kept; the kit\'s are added once', () => {
  const mine = { permissions: { allow: ['Bash(npm test)'] }, hooks: { Stop: [{ hooks: [{ type: 'command', command: 'echo mine' }] }] } };
  const merged = mergeSettings(mine);
  assert.deepEqual(merged.permissions.allow, ['Bash(npm test)']);
  assert.equal(merged.hooks.Stop.length, 2);
  assert.equal(merged.hooks.Stop[0].hooks[0].command, 'echo mine');
  assert.ok(merged.hooks.SessionStart && merged.hooks.PreToolUse && merged.permissions.deny.length === 2);
  assert.deepEqual(mergeSettings(merged), merged, 'a second install adds nothing');

  const once = mergeRules('# Mine\n\nMy rules.\n', 'Rules of the kit.');
  assert.match(once, /^# Mine\n\nMy rules\.\n\n<!-- dev-ledger:start/);
  assert.equal(mergeRules(once, 'Rules of the kit.'), once);
  const updated = mergeRules(once + '\nBelow.\n', 'Newer rules.');
  assert.match(updated, /Newer rules\./);
  assert.doesNotMatch(updated, /Rules of the kit\./);
  assert.match(updated, /Below\.\n$/);
});

test('installed into a repository, the tools work there and pass their own tests', () => {
  const p = project();
  install(p.dir, quiet);
  for (const f of [...SCRIPTS, 'tools/dev/config.mjs', 'docs/README.md', 'docs/work/main.md', 'docs/system/tooling.md', 'AGENTS.md', '.claude/settings.json', 'package.json', 'tools/dev/hygiene-baseline.json']) {
    assert.ok(existsSync(join(p.dir, f)), `${f} is installed`);
  }
  assert.match(p.node('tools/docs/check.mjs'), /Docs are in order: 1 work entries, 0 facts, 1 references/);
  assert.match(p.node('tools/dev/hygiene.mjs'), /nothing new/);
  assert.match(p.node('tools/dev/status.mjs'), /in progress: T1 /);
  p.git('add', '-A'); p.git('commit', '-q', '-m', 'dev-ledger');
  assert.match(p.node('tools/dev/verify.mjs', 'fast'), /# fail 0/);
  const list = p.node('tools/dev/verify.mjs', '--list');
  for (const name of ['docs', 'hygiene', 'tools']) assert.match(list, new RegExp(`✓ ${name} `));
  assert.match(p.node('tools/dev/status.mjs'), /3 of 3 stand/);
});

test('a second install updates the scripts and keeps what belongs to the project', () => {
  const p = project({ 'CLAUDE.md': '# Project\n\nIts own rules.\n', 'package.json': '{ "name": "sample", "scripts": { "test": "node --test", "docs": "my-docs" } }\n' });
  install(p.dir, quiet);
  assert.ok(!existsSync(join(p.dir, 'AGENTS.md')), 'the rules go into CLAUDE.md when the project has one');
  assert.match(p.read('CLAUDE.md'), /^# Project\n\nIts own rules\.\n\n<!-- dev-ledger:start/);
  assert.equal(JSON.parse(p.read('package.json')).scripts.docs, 'my-docs', 'a script the project already has is not replaced');
  assert.match(p.read('tools/dev/config.mjs'), /unit: \{ cmd: \['npm', 'test'\]/);
  writeFileSync(join(p.dir, 'tools/dev/config.mjs'), p.read('tools/dev/config.mjs').replace(/PROJECT = "[^"]*"/, 'PROJECT = "Renamed"'));
  writeFileSync(join(p.dir, 'docs/work/main.md'), p.read('docs/work/main.md').replace('Main work', 'My work'));
  writeFileSync(join(p.dir, 'tools/dev/status.mjs'), '// damaged\n');
  const rules = p.read('CLAUDE.md');
  install(p.dir, quiet);
  assert.match(p.read('tools/dev/config.mjs'), /Renamed/);
  assert.match(p.read('docs/work/main.md'), /My work/);
  assert.equal(p.read('CLAUDE.md'), rules);
  assert.match(p.node('tools/dev/status.mjs'), /^Renamed: /);
});

test('a folder that is not a git repository is refused', () => {
  const dir = mkdtempSync(join(tmpdir(), 'dev-ledger-plain-'));
  assert.throws(() => install(dir, quiet), /not a git repository/);
});
