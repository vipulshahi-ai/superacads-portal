#!/usr/bin/env node
// Checks the CSV files in content/, then writes docs/data/events.json and docs/data/resources.json.
//   node scripts/build-data.mjs           write the JSON
//   node scripts/build-data.mjs --check   fail if the CSVs have problems or the JSON is out of date

import { readFileSync, readdirSync, writeFileSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  EVENT_COLUMNS, RESOURCE_COLUMNS, STAGE_COLUMNS, buildPayload, buildResources, readTable, validate, validateResources,
} from './lib/data.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const check = process.argv.includes('--check');
const read = (file, columns) => readTable(readFileSync(join(root, 'content', file), 'utf8'), columns, file);

const events = read('events.csv', EVENT_COLUMNS);
const stages = read('stages.csv', STAGE_COLUMNS);
const resources = read('resources.csv', RESOURCE_COLUMNS);
const templateIds = readdirSync(join(root, 'docs/templates')).filter((f) => f.endsWith('.md')).map((f) => f.slice(0, -3));

const problems = [...validate(events, stages), ...validateResources(resources, templateIds)];
if (problems.length) {
  console.error(`Found ${problems.length} problem(s):`);
  for (const p of problems) console.error(`  - ${p}`);
  process.exit(1);
}

const outputs = [
  ['docs/data/events.json', buildPayload(events, stages), `${events.length} events, ${stages.length} stages`],
  ['docs/data/resources.json', buildResources(resources), `${resources.length} resources`],
];
for (const [file, value, count] of outputs) {
  const out = join(root, file);
  const json = `${JSON.stringify(value, null, 2)}\n`;
  if (!check) {
    writeFileSync(out, json);
    console.log(`Wrote ${file}: ${count}.`);
  } else if (!existsSync(out) || readFileSync(out, 'utf8') !== json) {
    console.error(`${file} is out of date. Run: npm run build`);
    process.exitCode = 1;
  } else {
    console.log(`OK: ${file} is up to date, ${count}.`);
  }
}
