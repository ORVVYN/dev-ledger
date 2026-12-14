#!/usr/bin/env node
// Repeated code: npm run hygiene. Finds blocks of six significant lines that occur more than once in the code, and
// helpers of the same name defined in several files.
// «No worse than it was»: blocks listed in tools/dev/hygiene-baseline.json are known; a NEW repeated block fails
// the check. `--update` rewrites the baseline (after the repeat is removed or accepted in a work entry);
// `--report` prints everything known and exits 0. No dependencies: plain text comparison, not a parser.
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { HYGIENE } from './config.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
export const WINDOW = 6;

/** Lines that carry code: trimmed, spaces squeezed, without comments, imports and short lines. */
export function significant(text) {
  const out = [];
  text.split('\n').forEach((raw, i) => {
    const s = raw.trim().replace(/\s+/g, ' ');
    if (s.length < 25 || /^(\/\/|#|\*|\/\*|import |from |export \{)/.test(s)) return;
    out.push({ line: i + 1, s });
  });
  return out;
}

/** Repeated blocks among the files: hash → places [{ file, line }], only hashes seen in more than one place. */
export function repeats(files) {
  const seen = new Map();
  for (const { file, text } of files) {
    const lines = significant(text);
    for (let k = 0; k + WINDOW <= lines.length; k++) {
      const h = createHash('sha1').update(lines.slice(k, k + WINDOW).map((l) => l.s).join('\n')).digest('hex').slice(0, 16);
      if (!seen.has(h)) seen.set(h, []);
      seen.get(h).push({ file, line: lines[k].line });
    }
  }
  return new Map([...seen].filter(([, places]) => places.length > 1));
}

/** Top-level functions of the same name defined in three or more files: a helper written again instead of shared. */
export function sameNames(files, min = 3) {
  const names = new Map();
  for (const { file, text } of files) {
    for (const m of text.matchAll(/^(?:export )?(?:async )?function (\w+)|^(?:export )?const (\w+) = (?:async )?\(/gm)) {
      const name = m[1] ?? m[2];
      if (!names.has(name)) names.set(name, new Set());
      names.get(name).add(file);
    }
  }
  return [...names].filter(([name, set]) => set.size >= min && name !== 'main').map(([name, set]) => ({ name, files: [...set].sort() })).sort((a, b) => b.files.length - a.files.length);
}

/** Neighbouring windows of one repeat merge into one place per file pair, so a 40-line clone is one finding, not 35. */
export function groupPlaces(found) {
  const groups = new Map();
  for (const [hash, places] of found) {
    const key = [...new Set(places.map((p) => p.file))].sort().join(' ↔ ');
    if (!groups.has(key)) groups.set(key, { files: key, blocks: 0, first: places, hashes: [] });
    const g = groups.get(key);
    g.blocks++;
    g.hashes.push(hash);
  }
  return [...groups.values()].sort((a, b) => b.blocks - a.blocks);
}

function main() {
  const root = resolve(HERE, '../..');
  const baselinePath = join(HERE, 'hygiene-baseline.json');
  const list = execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard', ...HYGIENE.roots.filter((d) => existsSync(join(root, d)))], { cwd: root, encoding: 'utf8' })
    .split('\n').filter((f) => HYGIENE.code.test(f) && !HYGIENE.skip.test(f) && existsSync(join(root, f)));
  const files = list.map((file) => ({ file, text: readFileSync(join(root, file), 'utf8') }));
  const found = repeats(files);
  const total = files.reduce((n, f) => n + significant(f.text).length, 0);
  const starts = new Set([...found.values()].flatMap((places) => places.map((p) => `${p.file}:${p.line}`))).size;
  const share = total ? ((100 * starts) / total).toFixed(1) : '0.0';

  if (process.argv.includes('--update')) {
    writeFileSync(baselinePath, JSON.stringify({ window: WINDOW, known: [...found.keys()].sort() }, null, 1) + '\n');
    console.log(`Repeated code: ${found.size} block(s) recorded as known — ${share}% of significant lines.`);
    return 0;
  }
  const known = new Set(existsSync(baselinePath) ? JSON.parse(readFileSync(baselinePath, 'utf8')).known : []);
  const fresh = new Map([...found].filter(([h]) => !known.has(h)));
  const report = process.argv.includes('--report');
  if (report) {
    console.log(`Repeated code: ${found.size} block(s) of ${WINDOW} lines, ${share}% of significant lines in ${files.length} files.`);
    for (const g of groupPlaces(found)) console.log(`  ${String(g.blocks).padStart(4)}  ${g.files}  (from ${g.first.map((p) => `${p.file.split('/').pop()}:${p.line}`).join(' and ')})`);
    const names = sameNames(files);
    if (names.length) console.log(`Helpers of the same name in three or more files — ${names.length}:`);
    for (const n of names) console.log(`  ${n.name}: ${n.files.join(', ')}`);
    return 0;
  }
  if (fresh.size) {
    console.error(`Repeated code: ${fresh.size} new block(s) (${found.size - fresh.size} known). This code already exists: share it or call what is there.`);
    for (const g of groupPlaces(fresh).slice(0, 20)) console.error(`  ✗ ${g.files}: ${g.blocks} block(s), the first at ${g.first.map((p) => `${p.file}:${p.line}`).join(' and ')}`);
    console.error('If the repeat is justified: an entry in docs/work/ and `npm run hygiene -- --update`.');
    return 1;
  }
  console.log(`Repeated code: nothing new; ${found.size} known block(s) (${share}% of significant lines). Details: npm run hygiene -- --report`);
  return 0;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) process.exit(main());
