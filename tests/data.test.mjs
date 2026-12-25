import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { EVENT_COLUMNS, STAGE_COLUMNS, buildPayload, parseCsv, readTable, validate } from '../scripts/lib/data.mjs';
import { renderMarkdown } from '../docs/assets/markdown.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

test('CSV parser handles quotes, commas and line breaks', () => {
  const rows = parseCsv('a,b,c\n"x, y","say ""hi""","line1\nline2"\r\n1,,3\n');
  assert.deepEqual(rows, [['a', 'b', 'c'], ['x, y', 'say "hi"', 'line1\nline2'], ['1', '', '3']]);
  assert.throws(() => parseCsv('a\n"open'), /unclosed quote/);
});

test('the seed CSVs are clean and the JSON snapshot is up to date', () => {
  const events = readTable(readFileSync(join(root, 'content/events.csv'), 'utf8'), EVENT_COLUMNS, 'events.csv');
  const stages = readTable(readFileSync(join(root, 'content/stages.csv'), 'utf8'), STAGE_COLUMNS, 'stages.csv');
  assert.deepEqual(validate(events, stages), []);
  const snapshot = JSON.parse(readFileSync(join(root, 'docs/data/events.json'), 'utf8'));
  assert.deepEqual(snapshot, buildPayload(events, stages));
});

test('validation catches bad rows', () => {
  const events = [
    { event_id: 'ok', name: 'OK', track: 'coding', website: 'https://x.org', team_min: '1', team_max: '3', status: 'active' },
    { event_id: 'ok', name: '', track: 'chess', website: 'http://x.org', team_min: '4', team_max: '2', status: 'gone' },
  ];
  const stages = [
    { stage_id: 's1', event_id: 'ok', stage: 'apply', opens_on: '2027-03-30', closes_on: '2027-03-15', date_status: 'official', source_link: '', checked_on: '' },
    { stage_id: 's2', event_id: 'nope', stage: 'party', opens_on: '', closes_on: '', date_status: 'maybe', source_link: '', checked_on: '31/12/2026' },
  ];
  const problems = validate(events, stages).join('\n');
  for (const words of ['used twice', 'name is empty', 'track must be', 'website must start', 'team_min is larger', 'status must be', 'opens_on is after', 'not in events.csv', 'stage must be', 'give opens_on', 'date_status must be', 'checked_on must be a date']) {
    assert.match(problems, new RegExp(words));
  }
});

// A tiny stand-in for the browser DOM, enough for the Markdown renderer.
function fakeDocument() {
  class Node {
    constructor(tag) {
      this.tagName = tag;
      this.children = [];
      this.attrs = {};
      this._text = '';
    }
    append(...nodes) {
      for (const n of nodes) {
        if (n.isFragment) this.children.push(...n.children);
        else this.children.push(n);
      }
    }
    set textContent(v) { this._text = String(v); this.children = []; }
    get textContent() { return this._text + this.children.map((c) => c.textContent).join(''); }
    set href(v) { this.attrs.href = v; }
    get href() { return this.attrs.href; }
  }
  return {
    createElement: (tag) => new Node(tag.toUpperCase()),
    createTextNode: (text) => { const n = new Node('#text'); n._text = text; return n; },
    createDocumentFragment: () => { const n = new Node('#fragment'); n.isFragment = true; return n; },
  };
}

test('Markdown playbooks render as safe elements', () => {
  const doc = fakeDocument();
  const root = renderMarkdown('# Steps\n\n1. Read **this**\n2. Open [site](https://example.org)\n\n- [bad](javascript:alert(1))\n\n<script>alert(1)</script>', doc);
  const tags = root.children.map((c) => c.tagName);
  assert.deepEqual(tags, ['H2', 'OL', 'UL', 'P']);
  const link = root.children[1].children[1].children[1];
  assert.equal(link.tagName, 'A');
  assert.equal(link.href, 'https://example.org/');
  const bad = root.children[2].children[0].children[0];
  assert.equal(bad.tagName, '#text');
  assert.equal(root.children[3].textContent, '<script>alert(1)</script>');
});

test('the snapshot leaves out hidden events, their stages and the owner column', () => {
  const base = { track: 'coding', website: '', who_can_apply: '', team_min: '1', team_max: '', money: '', summary: '', playbook_link: '', owner: 'lead@college.example' };
  const events = [{ ...base, event_id: 'a', name: 'A', status: 'active' }, { ...base, event_id: 'b', name: 'B', status: 'hidden' }];
  const stage = { stage: 'apply', label: 'Apply', opens_on: '', closes_on: '2027-01-10', date_status: 'expected', source_link: '', checked_on: '2026-12-25' };
  const stages = [{ ...stage, stage_id: 'a-apply', event_id: 'a' }, { ...stage, stage_id: 'b-apply', event_id: 'b' }];
  const out = buildPayload(events, stages);
  assert.deepEqual(out.events.map((e) => e.event_id), ['a']);
  assert.ok(!('owner' in out.events[0]));
  assert.equal(out.events[0].team_min, 1);
  assert.equal(out.events[0].team_max, null);
  assert.deepEqual(out.stages.map((s) => s.stage_id), ['a-apply']);
  assert.ok(!JSON.stringify(out).includes('lead@college.example'));
});

test('validation rejects line breaks, which Apps Script cannot read', () => {
  const events = [{ event_id: 'a', name: 'Line\nbreak', track: 'coding', website: '', team_min: '', team_max: '', status: 'active' }];
  assert.match(validate(events, []).join('\n'), /name has a line break/);
});

test('every playbook belongs to an event and renders safely', async () => {
  const { readdirSync } = await import('node:fs');
  const events = readTable(readFileSync(join(root, 'content/events.csv'), 'utf8'), EVENT_COLUMNS, 'events.csv');
  const ids = new Set(events.map((e) => e.event_id));
  const files = readdirSync(join(root, 'docs/events')).filter((f) => f.endsWith('.md'));
  assert.ok(files.length > 0);
  for (const file of files) {
    const id = file.replace(/\.md$/, '');
    assert.ok(ids.has(id), `${file} has no event with event_id ${id}`);
    const text = readFileSync(join(root, 'docs/events', file), 'utf8');
    for (const [, url] of text.matchAll(/\]\(([^)]*)\)/g)) assert.match(url, /^https:\/\//, `${file}: links must use https`);
    const html = renderMarkdown(text, fakeDocument());
    assert.ok(html.children.length > 0, `${file} renders to nothing`);
  }
});
