#!/usr/bin/env node
// Installs dev-ledger into a project:  node install.mjs <project>
// The project must be a git repository. Run it again later to update the scripts.
//
// What is installed: the docs check and builder (tools/docs), the ledger of checks, the repeated-code check, the
// session summary and the Claude Code hooks (tools/dev), the git hooks (.githooks), their tests, a skeleton of docs/
// and the rules for the agent. Nothing the project already has is overwritten, except the kit's own scripts.
// The project's settings — tools/dev/config.mjs — are written once and then belong to the project.
// No network, no dependencies, nothing of the project is run.
import { chmodSync, cpSync, existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const FILES = join(HERE, 'files');
const TEMPLATES = join(HERE, 'templates');

/** The kit's own scripts: the same in every project, replaced on every install. */
export const SCRIPTS = [
  'tools/docs/lib.mjs', 'tools/docs/check.mjs', 'tools/docs/build.mjs',
  'tools/dev/ledger.mjs', 'tools/dev/verify.mjs', 'tools/dev/hygiene.mjs', 'tools/dev/status.mjs', 'tools/dev/session.mjs',
  'tools/test/docs.test.mjs', 'tools/test/dev.test.mjs',
  '.githooks/pre-commit', '.githooks/pre-push', '.githooks/post-commit', '.githooks/post-merge',
];
/** Written only when the project has none: after that they are the project's. */
const ONCE = ['docs/README.md', 'docs/decisions.md', 'docs/work/main.md', 'docs/work/findings.md', 'docs/facts/main.md', 'docs/system/tooling.md'];
const NPM_SCRIPTS = {
  docs: 'node tools/docs/build.mjs', 'docs:check': 'node tools/docs/check.mjs', verify: 'node tools/dev/verify.mjs',
  hygiene: 'node tools/dev/hygiene.mjs', status: 'node tools/dev/status.mjs', hooks: 'git config core.hooksPath .githooks',
};
const HOOKS = {
  SessionStart: { matcher: 'startup|resume|clear|compact', command: 'node "$CLAUDE_PROJECT_DIR"/tools/dev/session.mjs start', timeout: 60 },
  Stop: { command: 'node "$CLAUDE_PROJECT_DIR"/tools/dev/session.mjs stop', timeout: 180 },
  PreToolUse: { matcher: 'Bash', command: 'node "$CLAUDE_PROJECT_DIR"/tools/dev/session.mjs commit-gate', timeout: 300 },
};
const DENY = ['Edit(/docs/archive/**)', 'Edit(/docs/_html/**)'];
const MARK = ['<!-- dev-ledger:start (managed by the installer; edit outside these marks) -->', '<!-- dev-ledger:end -->'];

const readJson = (file, fallback) => { try { return JSON.parse(readFileSync(file, 'utf8')); } catch { return fallback; } };
const writeJson = (file, value) => writeFileSync(file, JSON.stringify(value, null, 2) + '\n');
const put = (file, text) => { mkdirSync(dirname(file), { recursive: true }); writeFileSync(file, text); };

/** The project's own settings, guessed from what the project has; the project edits them afterwards. */
export function configFor({ name, scripts = {}, python = false }) {
  const checks = [
    "  docs: { cmd: ['node', 'tools/docs/check.mjs'], title: 'docs' },",
    "  hygiene: { cmd: ['node', 'tools/dev/hygiene.mjs'], title: 'repeated code' },",
    "  tools: { cmd: ['node', '--test', 'tools/test/dev.test.mjs', 'tools/test/docs.test.mjs'], title: 'tests of these tools' },",
  ];
  const typecheck = ['typecheck', 'type-check', 'tsc', 'types'].find((s) => scripts[s]);
  if (typecheck) checks.unshift(`  types: { cmd: ['npm', 'run', '${typecheck}'], title: 'types' },`);
  if (scripts.lint) checks.push("  lint: { cmd: ['npm', 'run', 'lint'], title: 'linter' },");
  if (scripts.test && !/no test specified/.test(scripts.test)) checks.push("  unit: { cmd: ['npm', 'test'], title: 'tests', slow: true },");
  if (python) checks.push("  pytest: { cmd: ['python3', '-m', 'pytest', '-q'], title: 'Python tests', slow: true },");
  for (const e2e of ['e2e', 'smoke', 'test:e2e']) if (scripts[e2e]) checks.push(`  ${e2e.replace(/\W/g, '_')}: { cmd: ['npm', 'run', '${e2e}'], title: 'end-to-end', slow: true, e2e: true },`);
  return `// Everything in tools/dev that is this project's own lives here. The other scripts in tools/dev and tools/docs
// are the same in every project and are replaced when dev-ledger is installed again; this file is written once.

/** How the project is called in the session summary and on the docs pages. */
export const PROJECT = ${JSON.stringify(name)};

/** Paths that are code: a change here makes an earlier run of a check stale and asks for a work entry. */
export const CODE_RE = /^(?!docs\\/|\\.|node_modules\\/).+\\.(ts|tsx|js|jsx|mjs|cjs|py|go|rs|java|kt|rb|php|cs|c|h|cpp|swift|sql|sh|css|scss|html|vue|svelte|json|ya?ml|toml)$/;

/** Paths that are the living documentation: a change here answers «the work is recorded». */
export const DOCS_RE = /^docs\\/(work|system|facts)\\/|^docs\\/decisions\\.md$/;

/**
 * Named checks: what \`npm run verify -- <name>\` runs and writes into the ledger. Add the project's own here.
 * Names are lower-case letters and underscores. \`slow\` ones are left out of the group «fast»; the group «all» is
 * everything but \`e2e\` ones; «full» is everything.
 */
export const CHECKS = {
${checks.join('\n')}
};

/** The quick type check run when a session or a commit touched such files; null when the project has none. */
export const TYPES = ${typecheck ? `{ when: /\\.tsx?$/, cmd: ['npm', 'run', '--silent', '${typecheck}'] }` : 'null'};

/** Where repeated code is looked for, which files are code, and which are left out (tests repeat set-ups by design). */
export const HYGIENE = {
  roots: ['.'],
  code: /\\.(ts|tsx|js|jsx|mjs|cjs|py|go|rs|java|kt|rb|php|cs|swift)$/,
  skip: /(^|\\/)(tests?|__tests__|node_modules|dist|build|vendor|docs)\\/|\\.(test|spec)\\.[a-z]+$|(^|\\/)test_[^/]*\\.py$|\\.min\\.js$/,
};
`;
}

/** Adds the kit's hooks and bans to Claude Code settings, keeping whatever the project already has there. */
export function mergeSettings(settings = {}) {
  const out = structuredClone(settings);
  out.permissions ??= {};
  out.permissions.deny = [...new Set([...(out.permissions.deny ?? []), ...DENY])];
  out.hooks ??= {};
  for (const [event, { matcher, command, timeout }] of Object.entries(HOOKS)) {
    const groups = (out.hooks[event] ??= []);
    if (groups.some((g) => (g.hooks ?? []).some((h) => h.command === command))) continue;
    groups.push({ ...(matcher ? { matcher } : {}), hooks: [{ type: 'command', command, timeout }] });
  }
  return out;
}

/** Puts the rules between the kit's marks into the text of AGENTS.md or CLAUDE.md: replaced when there, added when not. */
export function mergeRules(text, rules) {
  const block = `${MARK[0]}\n${rules.trim()}\n${MARK[1]}`;
  const from = text.indexOf(MARK[0]);
  const to = text.indexOf(MARK[1]);
  if (from !== -1 && to > from) return text.slice(0, from) + block + text.slice(to + MARK[1].length);
  return (text.trim() ? text.trimEnd() + '\n\n' : '') + block + '\n';
}

export function install(target, log = console.log) {
  if (!existsSync(target) || !statSync(target).isDirectory()) throw new Error(`no such folder: ${target}`);
  try { execFileSync('git', ['rev-parse', '--git-dir'], { cwd: target, stdio: 'ignore' }); }
  catch { throw new Error(`${target} is not a git repository: run git init first (the ledger and the hooks stand on git)`); }
  if (resolve(target) === resolve(HERE)) throw new Error('this is the kit itself');
  const done = [];

  for (const f of SCRIPTS) {
    cpSync(join(FILES, f), join(target, f));
    if (f.startsWith('.githooks/')) chmodSync(join(target, f), 0o755);
  }
  done.push(`scripts: ${SCRIPTS.length} files in tools/docs, tools/dev, tools/test, .githooks`);

  const pkgFile = join(target, 'package.json');
  const pkg = readJson(pkgFile, null) ?? { name: basename(resolve(target)).toLowerCase().replace(/[^a-z0-9._-]+/g, '-') || 'project', private: true };
  const hadScripts = { ...(pkg.scripts ?? {}) };
  pkg.scripts ??= {};
  const added = Object.entries(NPM_SCRIPTS).filter(([k]) => !(k in pkg.scripts)).map(([k, v]) => { pkg.scripts[k] = v; return k; });
  if (added.length || !existsSync(pkgFile)) { writeJson(pkgFile, pkg); done.push(`package.json: scripts ${added.join(', ')}`); }

  const name = pkg.name || basename(resolve(target));
  const configFile = join(target, 'tools/dev/config.mjs');
  if (!existsSync(configFile)) {
    const python = ['pyproject.toml', 'pytest.ini', 'setup.py', 'requirements.txt'].some((f) => existsSync(join(target, f)));
    put(configFile, configFor({ name, scripts: hadScripts, python }));
    done.push('tools/dev/config.mjs: the project settings (what counts as code, which checks exist) — look them over');
  }

  const today = new Date().toISOString().slice(0, 10);
  for (const place of ONCE) {
    if (existsSync(join(target, place))) continue;
    put(join(target, place), readFileSync(join(TEMPLATES, place), 'utf8').replaceAll('{{today}}', today).replaceAll('{{project}}', name));
    done.push(`${place}: starter`);
  }

  // Claude Code reads AGENTS.md by itself only when there is no CLAUDE.md, so the rules go where they will be read.
  const rulesFile = existsSync(join(target, 'CLAUDE.md')) ? 'CLAUDE.md' : 'AGENTS.md';
  const before = existsSync(join(target, rulesFile)) ? readFileSync(join(target, rulesFile), 'utf8') : '';
  const after = mergeRules(before, readFileSync(join(TEMPLATES, 'rules.md'), 'utf8'));
  if (after !== before) { put(join(target, rulesFile), after); done.push(`${rulesFile}: the working rules, between the kit's marks`); }

  const settingsFile = join(target, '.claude/settings.json');
  const had = readJson(settingsFile, {});
  const merged = mergeSettings(had);
  if (JSON.stringify(merged) !== JSON.stringify(had)) { mkdirSync(dirname(settingsFile), { recursive: true }); writeJson(settingsFile, merged); done.push('.claude/settings.json: hooks for session start, end of turn and commit; docs/archive and docs/_html are read-only'); }

  const ignoreFile = join(target, '.gitignore');
  const ignore = existsSync(ignoreFile) ? readFileSync(ignoreFile, 'utf8') : '';
  if (!/^\/?docs\/_html\/?$/m.test(ignore)) { writeFileSync(ignoreFile, (ignore && !ignore.endsWith('\n') ? ignore + '\n' : ignore) + 'docs/_html/\n'); done.push('.gitignore: docs/_html/'); }

  const baseline = join(target, 'tools/dev/hygiene-baseline.json');
  if (!existsSync(baseline)) {
    try { execFileSync(process.execPath, ['tools/dev/hygiene.mjs', '--update'], { cwd: target, stdio: 'ignore' }); done.push('tools/dev/hygiene-baseline.json: the repeated code there is today is recorded as known'); } catch { /* the project runs it itself */ }
  }

  log(`dev-ledger is installed in ${resolve(target)}:`);
  for (const d of done) log(`  - ${d}`);
  log(['', 'Next, in the project:',
    '  1. npm run hooks              turn the git hooks on (once per clone)',
    '  2. look over tools/dev/config.mjs: what counts as code, which checks the project has',
    '  3. commit what was installed',
    '  4. npm run verify -- fast     the first lines of the ledger',
    '  5. npm run status             what Claude Code will see at the start of every session',
    'The HTML pages (npm run docs) need the package `marked`: npm install --save-dev marked.',
    'The rules are in docs/README.md.'].join('\n'));
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const target = process.argv[2];
  if (!target || target.startsWith('-')) { console.error('usage: node install.mjs <project folder>'); process.exit(2); }
  try { install(resolve(target)); } catch (e) { console.error(`Not installed: ${e.message}`); process.exit(1); }
}
