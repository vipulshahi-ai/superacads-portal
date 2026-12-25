// The resource library: the CSV, the templates and the grouping on the page.

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { RESOURCE_COLUMNS, buildResources, readTable, validateResources } from '../scripts/lib/data.mjs';
import { TRACKS } from '../docs/assets/deadlines.js';
import { groupResources } from '../docs/assets/library.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const resources = readTable(readFileSync(join(root, 'content/resources.csv'), 'utf8'), RESOURCE_COLUMNS, 'resources.csv');
const templateIds = readdirSync(join(root, 'docs/templates')).filter((f) => f.endsWith('.md')).map((f) => f.slice(0, -3));

test('the resources are clean, the JSON is up to date and every track has a place to start', () => {
  assert.deepEqual(validateResources(resources, templateIds), []);
  assert.deepEqual(JSON.parse(readFileSync(join(root, 'docs/data/resources.json'), 'utf8')), buildResources(resources));
  for (const track of Object.keys(TRACKS)) {
    assert.ok(resources.some((r) => r.track === track && r.level === 'start'), `${track} has no "Start here" item`);
  }
});

test('validation catches bad resources and stray templates', () => {
  const good = { resource_id: 'a', title: 'A', track: 'coding', kind: 'course', level: 'start', link: 'https://x.org', summary: 'S', checked_on: '2026-12-25' };
  assert.deepEqual(validateResources([good], []), []);
  const problems = validateResources([
    good,
    { ...good, link: 'http://x.org', track: 'chess', kind: 'toString', level: 'hard', title: '', summary: '', checked_on: 'today' },
    { ...good, resource_id: 't1', kind: 'template' },
    { ...good, resource_id: 't2', kind: 'template', link: '' },
  ], ['t1', 'stray']).join('\n');
  for (const words of ['used twice', 'title is empty', 'summary is empty', 'track must be', 'kind must be', 'level must be',
    'checked_on must be', 'link must start', 'a template has no link', 't2.md is missing', 'stray.md has no template row']) {
    assert.ok(problems.includes(words), `missing: ${words}`);
  }
});

test('resources group by kind, with "Start here" first, and follow the filters', () => {
  const r = (resource_id, track, kind, level) => ({ resource_id, track, kind, level, title: `Title ${resource_id}`, summary: 'Git basics' });
  const all = [r('t', 'coding', 'template', 'start'), r('late', 'coding', 'course', 'next'), r('early', 'coding', 'course', 'start'), r('q', 'quant', 'course', 'start')];
  const ids = (options) => groupResources(all, options).map((g) => [g.kind, g.items.map((x) => x.resource_id)]);
  assert.deepEqual(ids({ track: 'coding' }), [['course', ['early', 'late']], ['template', ['t']]]);
  assert.deepEqual(ids({ query: ' TITLE Q ' }), [['course', ['q']]]);
  assert.deepEqual(ids({ track: 'quant', query: 'late' }), []);
});
