// Runs apps-script/Code.gs in Node with small stand-ins for Google's services.

import test from 'node:test';
import assert from 'node:assert/strict';
import { loadAppsScript, loadSchema } from '../scripts/schema.mjs';
import { EVENT_COLUMNS, PUBLIC_EVENT_COLUMNS, STAGE_COLUMNS, parseCsv } from '../scripts/lib/data.mjs';
import { STAGE_TYPES, TRACKS } from '../docs/assets/deadlines.js';

const quiet = { log() {}, error() {}, warn() {} };
const ist = (day) => new Date(`${day}T00:00:00+05:30`);

function fakeSheet(name, rows) {
  return {
    rows,
    getName: () => name,
    getLastRow: () => rows.length,
    getLastColumn: () => Math.max(0, ...rows.map((r) => r.length)),
    getMaxRows: () => Math.max(rows.length, 10),
    insertRowsAfter() {},
    getRange(row, col, numRows = 1, numCols = 1) {
      return {
        getValues: () => Array.from({ length: numRows }, (_, i) =>
          Array.from({ length: numCols }, (_, j) => rows[row - 1 + i]?.[col - 1 + j] ?? '')),
        setValues(values) {
          values.forEach((r, i) => r.forEach((v, j) => {
            rows[row - 1 + i] ??= [];
            rows[row - 1 + i][col - 1 + j] = v;
          }));
          return this;
        },
      };
    },
  };
}

function fakeGoogle(tabs, files = {}) {
  const sheets = Object.fromEntries(Object.entries(tabs).map(([name, rows]) => [name, fakeSheet(name, rows)]));
  const cache = new Map();
  const fetched = [];
  const globals = {
    console: quiet,
    Date, // so that `value instanceof Date` inside Code.gs sees the test's dates
    SpreadsheetApp: {
      getActiveSpreadsheet: () => ({ getSheetByName: (n) => sheets[n] || null, getSpreadsheetTimeZone: () => 'Asia/Kolkata' }),
      getUi: () => { throw new Error('No UI in tests'); },
    },
    Utilities: {
      formatDate: (date, timeZone) => new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(date),
      parseCsv,
    },
    CacheService: { getScriptCache: () => ({ get: (k) => cache.get(k) ?? null, put: (k, v) => cache.set(k, v), remove: (k) => cache.delete(k) }) },
    ContentService: { MimeType: { JSON: 'application/json' }, createTextOutput: (text) => ({ text, setMimeType() { return this; } }) },
    PropertiesService: { getScriptProperties: () => ({ getProperty: () => null }) },
    UrlFetchApp: {
      fetch(url, options) {
        fetched.push({ url, options });
        const name = url.split('/').pop();
        return { getResponseCode: () => (name in files ? 200 : 404), getContentText: () => files[name] ?? '' };
      },
    },
  };
  return { sheets, globals, fetched };
}

const STAGE_HEADERS = [...STAGE_COLUMNS, 'days_left'];

test('Code.gs and the website agree on tabs, columns and lists', () => {
  const s = loadSchema();
  assert.deepEqual(s.TABS.Events, EVENT_COLUMNS);
  assert.deepEqual(s.TABS.Stages, STAGE_HEADERS);
  assert.deepEqual(s.PUBLIC_EVENT_COLUMNS, PUBLIC_EVENT_COLUMNS);
  assert.deepEqual(s.PUBLIC_STAGE_COLUMNS, STAGE_COLUMNS);
  assert.deepEqual(s.TRACKS, Object.keys(TRACKS));
  assert.deepEqual(s.CHOICES.Stages.stage, STAGE_TYPES);
  assert.ok(!s.PUBLIC_EVENT_COLUMNS.includes('owner'));
  for (const table of ['CHOICES', 'NUMBER_RANGES', 'DATE_COLUMNS', 'DATETIME_COLUMNS', 'FORMULA_COLUMNS', 'COLUMN_NOTES']) {
    for (const [tab, columns] of Object.entries(s[table])) {
      for (const column of Array.isArray(columns) ? columns : Object.keys(columns)) {
        assert.ok(s.TABS[tab]?.includes(column), `${table}.${tab}.${column} is not a column`);
      }
    }
  }
  for (const tab of s.EVENT_ID_TABS) assert.ok(s.TABS[tab].includes('event_id'), `${tab} has no event_id`);
});

test('the events endpoint sends only public event and stage columns', () => {
  const { globals } = fakeGoogle({
    Events: [
      EVENT_COLUMNS,
      ['gsoc', 'Google Summer of Code', 'open-source', 'https://summerofcode.withgoogle.com/', 'Students', 1, 1, 'Stipend', 'Summer coding.', '', 'lead@college.example', 'active'],
      ['secret', 'Hidden event', 'coding', '', '', '', '', '', '', '', '', 'hidden'],
      ['', '', '', '', '', '', '', '', '', '', '', ''],
    ],
    Stages: [
      STAGE_HEADERS,
      ['gsoc-apply', 'gsoc', 'apply', 'Apply', ist('2027-03-15'), ist('2027-03-30'), 'official', 'https://x.example/', ist('2026-12-25'), 95],
      ['secret-apply', 'secret', 'apply', 'Apply', '', ist('2027-01-10'), 'expected', '', '', 16],
    ],
    Students: [['email', 'name'], ['student@college.example', 'A Student']],
  });
  const gs = loadAppsScript(globals, ['doGet']);
  const out = gs.doGet({ parameter: { route: 'events' } });
  const data = JSON.parse(out.text);

  assert.deepEqual(data.events.map((e) => e.event_id), ['gsoc']);
  assert.deepEqual(Object.keys(data.events[0]), PUBLIC_EVENT_COLUMNS);
  assert.equal(data.events[0].team_min, 1);
  assert.deepEqual(data.stages, [{
    stage_id: 'gsoc-apply', event_id: 'gsoc', stage: 'apply', label: 'Apply', opens_on: '2027-03-15',
    closes_on: '2027-03-30', date_status: 'official', source_link: 'https://x.example/', checked_on: '2026-12-25',
  }]);
  assert.equal(data.data_checked_on, '2026-12-25');
  for (const secret of ['lead@college.example', 'student@college.example', 'Hidden event', 'days_left']) {
    assert.ok(!out.text.includes(secret), `the endpoint leaked ${secret}`);
  }
  assert.equal(gs.doGet({ parameter: {} }).text, out.text, 'the cached answer is the same');
  assert.match(gs.doGet({ parameter: { route: 'students' } }).text, /Unknown route/);
});

test('the seed loader adds only new rows and never writes into days_left', () => {
  const { sheets, globals, fetched } = fakeGoogle(
    {
      Events: [EVENT_COLUMNS, ['gsoc', 'GSoC, edited in the sheet', 'open-source', '', '', 1, 1, '', '', '', 'lead', 'active']],
      Stages: [STAGE_HEADERS, ['gsoc-apply', 'gsoc', 'apply', 'Apply', '', ist('2027-03-30'), 'official', '', '', 'FORMULA']],
    },
    {
      'events.csv': `${EVENT_COLUMNS.join(',')}\n`
        + 'gsoc,Google Summer of Code,open-source,,,1,1,,,,,active\n'
        + 'icpc,ICPC India,coding,,,3,3,"Fee: Rs 1,500",=HYPERLINK("https://x.example"),,,active\n',
      'stages.csv': `${STAGE_COLUMNS.join(',')}\n`
        + 'gsoc-apply,gsoc,apply,Apply again,,2027-03-31,official,,\n'
        + 'icpc-prelim,icpc,prelim,Online prelim,2027-10-03,2027-10-03,expected,,2026-12-25\n',
    },
  );
  const gs = loadAppsScript(globals, ['loadSeedFromRepo']);
  gs.loadSeedFromRepo();

  assert.equal(fetched.length, 2);
  assert.match(fetched[0].url, /^https:\/\/raw\.githubusercontent\.com\/.+\/content\/events\.csv$/);
  const events = sheets.Events.rows;
  assert.equal(events.length, 3);
  assert.equal(events[1][1], 'GSoC, edited in the sheet', 'rows already in the sheet do not change');
  assert.equal(events[2][0], 'icpc');
  assert.equal(events[2][7], 'Fee: Rs 1,500');
  assert.equal(events[2][8], '\'=HYPERLINK("https://x.example")', 'formula-like text stays text');

  const stages = sheets.Stages.rows;
  assert.equal(stages.length, 3);
  assert.equal(stages[1][3], 'Apply', 'the sheet wins over the CSV');
  assert.equal(stages[2][0], 'icpc-prelim');
  assert.ok(stages[2][4] instanceof Date, 'dates are written as real dates');
  assert.equal(stages[2][4].getFullYear(), 2027);
  assert.equal(stages[2][9], undefined, 'days_left is left to its formula');
});
