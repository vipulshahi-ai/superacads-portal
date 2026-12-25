#!/usr/bin/env node
// Checks content/events.csv and content/stages.csv, then writes docs/data/events.json.
//   node scripts/build-data.mjs           write the JSON
//   node scripts/build-data.mjs --check   fail if the CSVs have problems or the JSON is out of date

import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { EVENT_COLUMNS, STAGE_COLUMNS, buildPayload, readTable, validate } from './lib/data.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const check = process.argv.includes('--check');

const events = readTable(readFileSync(join(root, 'content/events.csv'), 'utf8'), EVENT_COLUMNS, 'events.csv');
const stages = readTable(readFileSync(join(root, 'content/stages.csv'), 'utf8'), STAGE_COLUMNS, 'stages.csv');

const problems = validate(events, stages);
if (problems.length) {
  console.error(`Found ${problems.length} problem(s):`);
  for (const p of problems) console.error(`  - ${p}`);
  process.exit(1);
}

const out = join(root, 'docs/data/events.json');
const json = `${JSON.stringify(buildPayload(events, stages), null, 2)}\n`;

if (check) {
  const current = existsSync(out) ? readFileSync(out, 'utf8') : '';
  if (current !== json) {
    console.error('docs/data/events.json is out of date. Run: node scripts/build-data.mjs');
    process.exit(1);
  }
  console.log(`OK: ${events.length} events, ${stages.length} stages, JSON up to date.`);
} else {
  writeFileSync(out, json);
  console.log(`Wrote docs/data/events.json: ${events.length} events, ${stages.length} stages.`);
}
