#!/usr/bin/env node
// apps-script/Code.gs is the one place where the sheet's tabs and columns are defined.
// This file runs Code.gs in a sandbox so the tests and the Excel template can read them.
//   node scripts/schema.mjs   prints the tabs, columns and dropdown lists as JSON

import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

const TABLES = [
  'TRACKS', 'TABS', 'CHOICES', 'NUMBER_RANGES', 'DATE_COLUMNS', 'DATETIME_COLUMNS',
  'EVENT_ID_TABS', 'FORMULA_COLUMNS', 'COLUMN_NOTES', 'PUBLIC_EVENT_COLUMNS', 'PUBLIC_STAGE_COLUMNS',
];

/**
 * Loads Code.gs with stand-ins for the Google services it needs.
 * Returns the tables above plus any top-level functions named in `functions`.
 */
export function loadAppsScript(globals = {}, functions = []) {
  // Apps Script runs all .gs files in one shared scope, so they are joined here, Code.gs first.
  const dir = join(root, 'apps-script');
  const files = readdirSync(dir).filter((f) => f.endsWith('.gs'))
    .sort((a, b) => (a === 'Code.gs' ? -1 : b === 'Code.gs' ? 1 : a.localeCompare(b)));
  const code = files.map((f) => readFileSync(join(dir, f), 'utf8')).join('\n;\n');
  const context = vm.createContext({ console, ...globals });
  const names = [...TABLES, ...functions].join(', ');
  return vm.runInContext(`${code}\n;({ ${names} });`, context, { filename: 'apps-script' });
}

/** The tables as plain JSON values. */
export function loadSchema() {
  return JSON.parse(JSON.stringify(loadAppsScript()));
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  process.stdout.write(`${JSON.stringify(loadSchema(), null, 2)}\n`);
}
