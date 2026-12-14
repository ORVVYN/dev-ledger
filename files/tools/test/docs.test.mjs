import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { check, parseEntries, readDoc, sameLooking } from '../docs/lib.mjs';

function doc(text) {
  const file = join(mkdtempSync(join(tmpdir(), 'docs-')), 'area.md');
  writeFileSync(file, text);
  return readDoc(file);
}

test('a work file parses into groups, entries, fields and free text', () => {
  const d = doc('---\ntitle: Area\norder: 10\n---\n\nIntro.\n\n# Group\n\n## T1 - First\nstate: in progress\npriority: P1\nupdated: 2026-01-07\n\nText of the work.\n');
  assert.equal(d.meta.title, 'Area');
  const { entries, problems, intro } = parseEntries(d, 'work');
  assert.deepEqual(problems, []);
  assert.equal(intro, 'Intro.');
  assert.equal(entries.length, 1);
  assert.equal(entries[0].id, 'T1');
  assert.equal(entries[0].group, 'Group');
  assert.deepEqual(entries[0].fields, { state: 'in progress', priority: 'P1', updated: '2026-01-07' });
  assert.equal(entries[0].body, 'Text of the work.');
});

test('a heading may use a hyphen, a dash or a middle dot between the id and the title', () => {
  const d = doc('---\ntitle: Area\n---\n\n## T1 - One\nstate: done\n\n## T2 · Two\nstate: done\n\n## T3 — Three\nstate: done\n');
  const { entries, problems } = parseEntries(d, 'work');
  assert.deepEqual(problems, []);
  assert.deepEqual(entries.map((e) => [e.id, e.title]), [['T1', 'One'], ['T2', 'Two'], ['T3', 'Three']]);
});

test('an unknown field and a malformed heading are reported', () => {
  const d = doc('---\ntitle: Area\n---\n\n## T1 - First\ndeadline: tomorrow\n\n## no id here\n');
  const { problems } = parseEntries(d, 'work');
  assert.equal(problems.length, 2);
  assert.match(problems[0], /unknown field «deadline»/);
  assert.match(problems[1], /an entry heading must read/);
});

test('ids that look the same in Latin and Cyrillic collide', () => {
  assert.equal(sameLooking('A7'), sameLooking('\u04107'));
  assert.equal(sameLooking('b7'), sameLooking('\u04127'));
  assert.notEqual(sameLooking('K2'), sameLooking('K8'));
});

test('the check rejects a bad state, priority, date and code path', () => {
  const d = doc('---\ntitle: Area\n---\n\n## T1 - First\nstate: almost\npriority: P9\ncode: no/such/path\nupdated: yesterday\n');
  const { entries, problems } = parseEntries(d, 'work');
  d.entries = entries;
  const { errors } = check({ work: [d], facts: [], system: [], workEntries: entries, factEntries: [], problems });
  assert.equal(errors.filter((e) => /the state «almost»|the priority «P9»|a path that does not exist|must be a date/.test(e)).length, 4);
});

test('a fact needs a status, the date it was checked and, unless unconfirmed, a source; a due recheck is a warning', () => {
  const d = doc('---\ntitle: Facts\n---\n\n## FACT-1 - With a source\nstatus: confirmed\nsource: the vendor docs\nchecked: 2026-01-02\nrecheck: 2026-01-03\n\n## FACT-2 - A guess\nstatus: unconfirmed\nchecked: 2026-01-02\n\n## FACT-3 - No source\nstatus: confirmed\nchecked: 2026-01-02\n');
  const { entries, problems } = parseEntries(d, 'facts');
  d.entries = entries;
  const { errors, warnings } = check({ work: [], facts: [d], system: [], workEntries: [], factEntries: entries, problems });
  assert.equal(errors.length, 1);
  assert.match(errors[0], /«FACT-3» has no «source»/);
  assert.match(warnings[0], /FACT-1 .* due for a recheck/);
});
