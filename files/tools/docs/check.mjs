#!/usr/bin/env node
// Docs check: npm run docs:check. Errors exit with code 1; warnings are only printed.
import { check } from './lib.mjs';
import { evidenceWarnings } from '../dev/ledger.mjs';

const quiet = process.argv.includes('--quiet');
const { errors, warnings, data } = check();
// The ledger of checks speaks here too: a failing check, and a «done» whose named check does not stand.
warnings.push(...evidenceWarnings(data.workEntries));

if (errors.length) {
  console.error(`Docs: ${errors.length} error(s)`);
  for (const e of errors) console.error('  ✗ ' + e);
}
if (warnings.length && !quiet) {
  console.error(`Docs need attention — ${warnings.length}:`);
  for (const w of warnings) console.error('  ! ' + w);
}
if (!errors.length && !quiet) {
  console.log(`Docs are in order: ${data.workEntries.length} work entries, ${data.factEntries.length} facts, ${data.system.length} references.`);
}
process.exit(errors.length ? 1 : 0);
