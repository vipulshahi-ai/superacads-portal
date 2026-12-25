// Reads and checks the seed CSVs in content/, and builds docs/data/events.json.

import { STAGE_TYPES, TRACKS, isIsoDate } from '../../docs/assets/deadlines.js';
import { KINDS, LEVELS } from '../../docs/assets/library.js';

export const EVENT_COLUMNS = ['event_id', 'name', 'track', 'website', 'who_can_apply', 'team_min', 'team_max', 'money', 'summary', 'playbook_link', 'owner', 'status'];
export const STAGE_COLUMNS = ['stage_id', 'event_id', 'stage', 'label', 'opens_on', 'closes_on', 'date_status', 'source_link', 'checked_on'];
// Columns the public pages may show. Keep in step with PUBLIC_EVENT_COLUMNS in apps-script/Code.gs.
export const PUBLIC_EVENT_COLUMNS = EVENT_COLUMNS.filter((c) => c !== 'owner');
export const RESOURCE_COLUMNS = ['resource_id', 'title', 'track', 'kind', 'level', 'link', 'summary', 'checked_on'];
export const EVENT_STATUSES = ['active', 'hidden'];
export const DATE_STATUSES = ['official', 'expected'];

const ID_RE = /^[a-z0-9][a-z0-9-]{0,40}$/;

/** RFC 4180 CSV: quoted fields, doubled quotes, commas and line breaks inside quotes. */
export function parseCsv(text) {
  const rows = [];
  let row = [];
  let field = '';
  let quoted = false;
  const src = String(text).replace(/^\uFEFF/, '');
  for (let i = 0; i < src.length; i += 1) {
    const ch = src[i];
    if (quoted) {
      if (ch === '"') {
        if (src[i + 1] === '"') {
          field += '"';
          i += 1;
        } else {
          quoted = false;
        }
      } else {
        field += ch;
      }
    } else if (ch === '"' && field === '') {
      quoted = true;
    } else if (ch === ',') {
      row.push(field);
      field = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && src[i + 1] === '\n') i += 1;
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else {
      field += ch;
    }
  }
  if (quoted) throw new Error('CSV has an unclosed quote');
  if (field !== '' || row.length) {
    row.push(field);
    rows.push(row);
  }
  return rows.filter((r) => !(r.length === 1 && r[0] === ''));
}

/** CSV text to objects, checking the header row. */
export function readTable(text, columns, name) {
  const [header, ...body] = parseCsv(text);
  const missing = columns.filter((c) => !header || !header.includes(c));
  if (missing.length) throw new Error(`${name}: missing columns ${missing.join(', ')}`);
  return body.map((cells) => Object.fromEntries(header.map((h, i) => [h, (cells[i] ?? '').trim()])));
}

function isHttps(value) {
  try {
    return new URL(value).protocol === 'https:';
  } catch {
    return false;
  }
}

function lineBreaks(rows, file, idKey) {
  const problems = [];
  rows.forEach((row, i) => {
    for (const [key, value] of Object.entries(row)) {
      // Apps Script's CSV reader cannot read line breaks inside a field.
      if (/[\r\n]/.test(value)) problems.push(`${file} row ${i + 2} (${row[idKey] || 'no id'}): ${key} has a line break`);
    }
  });
  return problems;
}

/** Returns a list of problems. An empty list means the data is clean. */
export function validate(events, stages) {
  const problems = [...lineBreaks(events, 'events.csv', 'event_id'), ...lineBreaks(stages, 'stages.csv', 'stage_id')];
  const eventIds = new Set();
  events.forEach((e, i) => {
    const where = `events.csv row ${i + 2} (${e.event_id || 'no id'})`;
    if (!ID_RE.test(e.event_id)) problems.push(`${where}: event_id must use a to z, 0 to 9 and dashes`);
    if (eventIds.has(e.event_id)) problems.push(`${where}: event_id is used twice`);
    eventIds.add(e.event_id);
    if (!e.name) problems.push(`${where}: name is empty`);
    if (!(e.track in TRACKS)) problems.push(`${where}: track must be one of ${Object.keys(TRACKS).join(', ')}`);
    if (e.website && !isHttps(e.website)) problems.push(`${where}: website must start with https://`);
    if (e.playbook_link && !isHttps(e.playbook_link)) problems.push(`${where}: playbook_link must start with https://`);
    for (const key of ['team_min', 'team_max']) {
      if (e[key] && !/^\d{1,2}$/.test(e[key])) problems.push(`${where}: ${key} must be a whole number`);
    }
    if (e.team_min && e.team_max && Number(e.team_min) > Number(e.team_max)) problems.push(`${where}: team_min is larger than team_max`);
    if (!EVENT_STATUSES.includes(e.status)) problems.push(`${where}: status must be active or hidden`);
  });

  const stageIds = new Set();
  stages.forEach((s, i) => {
    const where = `stages.csv row ${i + 2} (${s.stage_id || 'no id'})`;
    if (!ID_RE.test(s.stage_id)) problems.push(`${where}: stage_id must use a to z, 0 to 9 and dashes`);
    if (stageIds.has(s.stage_id)) problems.push(`${where}: stage_id is used twice`);
    stageIds.add(s.stage_id);
    if (!eventIds.has(s.event_id)) problems.push(`${where}: event_id ${s.event_id} is not in events.csv`);
    if (!STAGE_TYPES.includes(s.stage)) problems.push(`${where}: stage must be one of ${STAGE_TYPES.join(', ')}`);
    for (const key of ['opens_on', 'closes_on', 'checked_on']) {
      if (s[key] && !isIsoDate(s[key])) problems.push(`${where}: ${key} must be a date like 2027-03-15`);
    }
    if (!s.opens_on && !s.closes_on) problems.push(`${where}: give opens_on, closes_on or both`);
    if (s.opens_on && s.closes_on && s.opens_on > s.closes_on) problems.push(`${where}: opens_on is after closes_on`);
    if (!DATE_STATUSES.includes(s.date_status)) problems.push(`${where}: date_status must be official or expected`);
    if (s.source_link && !isHttps(s.source_link)) problems.push(`${where}: source_link must start with https://`);
  });
  return problems;
}

/**
 * Checks content/resources.csv. A template has no link: its text is docs/templates/(resource_id).md,
 * and `templateIds` lists the files that exist.
 */
export function validateResources(resources, templateIds) {
  const problems = lineBreaks(resources, 'resources.csv', 'resource_id');
  const ids = new Set();
  resources.forEach((r, i) => {
    const where = `resources.csv row ${i + 2} (${r.resource_id || 'no id'})`;
    if (!ID_RE.test(r.resource_id)) problems.push(`${where}: resource_id must use a to z, 0 to 9 and dashes`);
    if (ids.has(r.resource_id)) problems.push(`${where}: resource_id is used twice`);
    ids.add(r.resource_id);
    if (!r.title) problems.push(`${where}: title is empty`);
    if (!r.summary) problems.push(`${where}: summary is empty`);
    if (!Object.hasOwn(TRACKS, r.track)) problems.push(`${where}: track must be one of ${Object.keys(TRACKS).join(', ')}`);
    if (!Object.hasOwn(KINDS, r.kind)) problems.push(`${where}: kind must be one of ${Object.keys(KINDS).join(', ')}`);
    if (!Object.hasOwn(LEVELS, r.level)) problems.push(`${where}: level must be one of ${Object.keys(LEVELS).join(', ')}`);
    if (!isIsoDate(r.checked_on)) problems.push(`${where}: checked_on must be a date like 2027-03-15`);
    if (r.kind === 'template') {
      if (r.link) problems.push(`${where}: a template has no link`);
      if (!templateIds.includes(r.resource_id)) problems.push(`${where}: docs/templates/${r.resource_id}.md is missing`);
    } else if (!isHttps(r.link)) {
      problems.push(`${where}: link must start with https://`);
    }
  });
  const templates = new Set(resources.filter((r) => r.kind === 'template').map((r) => r.resource_id));
  for (const id of templateIds) {
    if (!templates.has(id)) problems.push(`docs/templates/${id}.md has no template row in resources.csv`);
  }
  return problems;
}

/** The JSON the Resources page reads. */
export function buildResources(resources) {
  return { resources: resources.map((r) => pick(r, RESOURCE_COLUMNS)) };
}

const pick = (row, columns) => Object.fromEntries(columns.map((c) => [c, row[c] ?? '']));

/**
 * The JSON the web pages read, with the same shape and columns as the Apps Script endpoint:
 * hidden events and their stages are left out, and so is the private owner column.
 */
export function buildPayload(events, stages) {
  const shown = events.filter((e) => e.status !== 'hidden');
  const ids = new Set(shown.map((e) => e.event_id));
  const publicStages = stages.filter((s) => ids.has(s.event_id)).map((s) => pick(s, STAGE_COLUMNS));
  const checked = publicStages.map((s) => s.checked_on).filter(Boolean).sort();
  const num = (v) => (v === '' || Number.isNaN(Number(v)) ? null : Number(v));
  return {
    data_checked_on: checked.at(-1) || null,
    events: shown.map((e) => ({ ...pick(e, PUBLIC_EVENT_COLUMNS), team_min: num(e.team_min), team_max: num(e.team_max) })),
    stages: publicStages,
  };
}
