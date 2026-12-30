/**
 * SuperAcads portal: Google Apps Script backend, Phase 1.
 *
 * Bind this script to the "SuperAcads DB" Google Sheet (Extensions > Apps Script).
 * The web app sends the public events and stages as JSON to the GitHub Pages calendar:
 *   <web app URL>?route=events
 *
 * Rules:
 * - The Google Sheet is the source of truth. content/*.csv in the repo is only the seed.
 * - The endpoint sends only the public columns of the Events and Stages tabs.
 *   Student tabs never leave the sheet.
 * - Secrets (for example GITHUB_TOKEN) live in Script Properties, never in code or cells.
 * - Helpers end in "_", so nobody can run them from outside.
 *
 * TABS, CHOICES and the other tables below are the one place where the sheet's columns are
 * defined. scripts/schema.mjs reads them for the tests and for the Excel template.
 * Portal.gs holds student sign-up and the registration tracker (doPost). Login.gs holds sign-in.
 * Work.gs holds students' work, the daily GitHub check and the Progress tab.
 */

const CACHE_KEY = 'events_payload_v1';
const CACHE_SECONDS = 300;

// The seed CSVs in the GitHub repo. Set SEED_BASE_URL in Script Properties if the repo moves.
const DEFAULT_SEED_BASE_URL = 'https://raw.githubusercontent.com/vipulshahi-ai/superacads-portal/main/content/';

const TRACKS = ['open-source', 'coding', 'hackathons', 'data-ai', 'quant', 'research'];

// One tab per table, as in section 8 of the SuperAcads plan.
const TABS = {
  Events: ['event_id', 'name', 'track', 'website', 'who_can_apply', 'team_min', 'team_max', 'money', 'summary', 'playbook_link', 'owner', 'status'],
  Stages: ['stage_id', 'event_id', 'stage', 'label', 'opens_on', 'closes_on', 'date_status', 'source_link', 'checked_on', 'days_left'],
  Students: ['email', 'name', 'roll_no', 'branch', 'year', 'tracks', 'github', 'codeforces', 'kaggle', 'leetcode', 'mentor_email', 'level', 'joined_on', 'consent', 'phone'],
  Mentors: ['email', 'name', 'type', 'tracks', 'max_mentees'],
  Registrations: ['reg_id', 'email', 'event_id', 'status', 'proof_link', 'team_id', 'updated_on'],
  Teams: ['team_id', 'event_id', 'team_name', 'member_emails', 'captain', 'coach_email', 'status'],
  CheckIns: ['week', 'email', 'done', 'hours', 'next', 'blocker', 'links', 'mood'],
  Work: ['work_id', 'email', 'event_id', 'type', 'title', 'link', 'checked_by', 'points', 'date'],
  Feedback: ['from_email', 'to_email', 'about', 'score', 'text', 'date'],
  Tickets: ['ticket_id', 'email', 'topic', 'text', 'status', 'owner', 'opened_on', 'closed_on'],
  Points: ['email', 'reason', 'points', 'date'],
  Log: ['time', 'user', 'action', 'details'],
  Logins: ['email', 'salt', 'password_hash', 'set_on', 'first_salt', 'first_hash', 'first_expires'],
  Contests: ['contest_id', 'track', 'platform', 'name', 'starts_at', 'ends_at', 'length_min', 'level', 'link', 'added_by'],
  ContestEntries: ['email', 'contest_id', 'team', 'joined', 'rank', 'solved', 'rating_before', 'rating_after', 'medal', 'upsolved'],
};

// Dropdowns for columns with fixed values.
const CHOICES = {
  Events: { track: TRACKS, status: ['active', 'hidden'] },
  Stages: { stage: ['register', 'apply', 'prelim', 'final', 'work'], date_status: ['official', 'expected'] },
  Students: { level: ['Explorer', 'Builder', 'Achiever', 'Mentor'], consent: ['yes', 'no'] },
  Mentors: { type: ['faculty', 'peer'] },
  Registrations: { status: ['interested', 'registered', 'applied', 'selected', 'not selected', 'withdrawn'] },
  Teams: { status: ['forming', 'registered', 'competing', 'done', 'withdrawn'] },
  Work: { type: ['PR', 'contest', 'notebook', 'proposal', 'certificate', 'award'], checked_by: ['auto', 'mentor', 'not accepted'] },
  Feedback: { about: ['check-in', 'proposal', 'session'] },
  Tickets: { status: ['open', 'in progress', 'closed'] },
  Contests: { track: TRACKS, added_by: ['auto', 'rule', 'hand'] },
  ContestEntries: { joined: ['yes', 'no'], medal: ['gold', 'silver', 'bronze'] },
};

// Whole numbers allowed in a column: [smallest, largest].
const NUMBER_RANGES = {
  Events: { team_min: [1, 99], team_max: [1, 99] },
  Students: { year: [1, 5] },
  Mentors: { max_mentees: [0, 50] },
  CheckIns: { hours: [0, 80], mood: [1, 5] },
  Feedback: { score: [1, 5] },
};

const DATE_COLUMNS = {
  Stages: ['opens_on', 'closes_on', 'checked_on'],
  Students: ['joined_on'],
  Registrations: ['updated_on'],
  CheckIns: ['week'],
  Work: ['date'],
  Feedback: ['date'],
  Tickets: ['opened_on', 'closed_on'],
  Points: ['date'],
  Logins: ['set_on'],
};

const DATETIME_COLUMNS = {
  Log: ['time'],
  Contests: ['starts_at', 'ends_at'],
};

// Kept as text, so Sheets does not turn 007 into 7 or 12E5 into 1200000.
// Add a column only if its values always start with a letter or a number: safeCell_ marks the others with '.
const TEXT_COLUMNS = { Students: ['roll_no', 'github', 'phone'] };

// Tabs whose event_id must match a row in Events.
const EVENT_ID_TABS = ['Stages', 'Registrations', 'Teams', 'Work'];

// Columns the scripts fill. People should not type in them.
const FORMULA_COLUMNS = { Stages: ['days_left'] };

// Help notes on the header cells.
const COLUMN_NOTES = {
  Events: {
    event_id: 'Short id: lowercase letters, numbers and dashes. Example: gsoc. Do not change it later.',
    track: 'Pick one track from the list.',
    website: 'Official website. It must start with https://',
    team_min: 'Smallest team size. 1 means solo.',
    team_max: 'Largest team size.',
    money: 'Stipend, prize or fee, in a few words.',
    summary: 'One or two short sentences for students.',
    playbook_link: 'Optional link to a full guide. It must start with https://',
    owner: 'Faculty or mentor in charge. The calendar does not show this column.',
    status: 'active = show on the calendar. hidden = do not show.',
  },
  Stages: {
    stage_id: 'Short id: event id and stage. Example: gsoc-apply.',
    event_id: 'Must match an event_id in the Events tab.',
    stage: 'register, apply, prelim, final or work.',
    label: 'What students see. Example: Apply on the GSoC site.',
    opens_on: 'First day, as YYYY-MM-DD. Leave it empty if nobody knows yet.',
    closes_on: 'Last day, as YYYY-MM-DD. days_left counts down to this day.',
    date_status: 'official = from the event site. expected = our guess from last year.',
    source_link: 'Where you found the date. It must start with https://',
    checked_on: 'The day someone last checked this date on the official site.',
    days_left: 'Fills itself: days until closes_on, or Closed. Do not type here.',
  },
  Students: {
    email: 'College email. One row per student.',
    year: 'Year of study: 1 to 5.',
    tracks: 'One or more tracks, with commas. Example: open-source, coding',
    github: 'Username only, not a link.',
    mentor_email: 'Email of the mentor from the Mentors tab.',
    level: 'Explorer, Builder, Achiever or Mentor.',
    consent: 'yes = the student agreed that mentors can see this data.',
    phone: 'Mobile number, digits only. 10 digits = India. More digits = with the country code. Do not share it outside SuperAcads.',
  },
  Registrations: {
    reg_id: 'Short id. Example: gsoc-22cs041.',
    status: 'interested, registered, applied, selected, not selected or withdrawn (the student stopped).',
    proof_link: 'Link to the confirmation email, form or profile.',
  },
  CheckIns: {
    week: 'Monday of the week, as YYYY-MM-DD.',
    hours: 'Hours of work this week.',
    mood: '1 = stuck, 5 = going great.',
  },
  Work: {
    work_id: 'Filled by the script.',
    link: 'Link to the PR, contest profile, notebook, proposal, certificate or award.',
    checked_by: 'Empty = waiting for a mentor. Open the link, then pick mentor or not accepted. auto = found on GitHub.',
    points: 'Points given for this proof.',
  },
  Feedback: { score: '1 to 5.' },
  Log: { time: 'Date and time, India time.' },
  Logins: { email: 'Filled by the script. It holds scrambled codes, never passwords. To make a student start again, delete their row.' },
  Contests: { starts_at: 'Date and time, India time.', ends_at: 'Date and time, India time.', added_by: 'auto = import, rule = weekly rule, hand = typed by a person.' },
};

// Only these columns are ever sent to the public calendar.
const PUBLIC_EVENT_COLUMNS = ['event_id', 'name', 'track', 'website', 'who_can_apply', 'team_min', 'team_max', 'money', 'summary', 'playbook_link', 'status'];
const PUBLIC_STAGE_COLUMNS = ['stage_id', 'event_id', 'stage', 'label', 'opens_on', 'closes_on', 'date_status', 'source_link', 'checked_on'];

/* ---------------------------------------------------------------- web app */

function doGet(e) {
  const route = (e && e.parameter && e.parameter.route) || 'events';
  try {
    if (route === 'events') return json_(eventsPayloadCached_());
    if (route === 'health') return json_({ ok: true });
    return json_({ error: 'Unknown route' });
  } catch (err) {
    console.error(err);
    return json_({ error: 'The portal could not read the sheet.' });
  }
}

function json_(value) {
  return ContentService.createTextOutput(JSON.stringify(value)).setMimeType(ContentService.MimeType.JSON);
}

function eventsPayloadCached_() {
  const cache = CacheService.getScriptCache();
  const hit = cache.get(CACHE_KEY);
  if (hit) return JSON.parse(hit);
  const payload = eventsPayload_();
  const text = JSON.stringify(payload);
  if (text.length < 90000) cache.put(CACHE_KEY, text, CACHE_SECONDS);
  return payload;
}

/** The same shape as docs/data/events.json, which scripts/build-data.mjs makes from the CSVs. */
function eventsPayload_() {
  const toNumber = (v) => (v === '' || isNaN(Number(v)) ? null : Number(v));
  const events = readTable_('Events')
    .filter((row) => row.event_id && row.status !== 'hidden')
    .map((row) => {
      const out = pick_(row, PUBLIC_EVENT_COLUMNS);
      out.team_min = toNumber(out.team_min);
      out.team_max = toNumber(out.team_max);
      return out;
    });
  const visible = new Set(events.map((row) => row.event_id));
  const stages = readTable_('Stages')
    .filter((row) => row.stage_id && visible.has(row.event_id))
    .map((row) => pick_(row, PUBLIC_STAGE_COLUMNS));
  const checked = stages.map((row) => row.checked_on).filter(String).sort();
  return { data_checked_on: checked.length ? checked[checked.length - 1] : null, events: events, stages: stages };
}

/** Simple trigger: any edit clears the cached JSON, so the calendar shows it within seconds. */
function onEdit() {
  clearCache_();
}

function clearCache_() {
  CacheService.getScriptCache().remove(CACHE_KEY);
}

/* ---------------------------------------------------------------- menu */

function onOpen() {
  SpreadsheetApp.getUi()
    .createMenu('SuperAcads')
    .addItem('Set up tabs', 'setupTabs')
    .addItem('Add new events from GitHub', 'loadSeedFromRepo')
    .addItem('Check the data', 'checkData')
    .addSeparator()
    .addItem('Turn on the daily GitHub check', 'turnOnDailyCheck')
    .addItem('Check GitHub now', 'checkGitHubNow')
    .addSeparator()
    .addItem('Make a test sign-in link', 'makeTestSignInLink')
    .addToUi();
}

/**
 * Creates any missing tab and adds missing column headers at the end. Adds dropdowns, date
 * formats, header notes and the days_left formula. Sets the sheet to India time.
 * It never deletes rows or moves columns, so it is safe to run again.
 */
function setupTabs() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  ss.setSpreadsheetTimeZone(Session.getScriptTimeZone());
  Object.keys(TABS).forEach((name) => {
    const sheet = ss.getSheetByName(name) || ss.insertSheet(name);
    const headers = headerRow_(sheet);
    const missing = TABS[name].filter((h) => headers.indexOf(h) === -1);
    if (missing.length) sheet.getRange(1, headers.length + 1, 1, missing.length).setValues([missing]);
    sheet.setFrozenRows(1);
    sheet.getRange(1, 1, 1, sheet.getLastColumn()).setFontWeight('bold').setBackground('#eef0f3');
    applyFormats_(sheet, name);
  });
  addDaysLeftFormula_(ss.getSheetByName('Stages'));
  addFunnelTab_(ss);
  addProgressTab_(ss);
  addProgramsTab_(ss);
  ss.getSheetByName('Logins').hideSheet();
  clearCache_();
  notify_('SuperAcads tabs are ready.');
}

function applyFormats_(sheet, name) {
  const headers = headerRow_(sheet);
  const rows = Math.max(sheet.getMaxRows() - 1, 1);
  const col = (h) => headers.indexOf(h) + 1;
  const body = (h) => sheet.getRange(2, col(h), rows, 1);
  const rule = () => SpreadsheetApp.newDataValidation().setAllowInvalid(false);

  Object.keys(CHOICES[name] || {}).forEach((h) => {
    if (col(h)) body(h).setDataValidation(rule().requireValueInList(CHOICES[name][h], true).setHelpText('Pick a value from the list.').build());
  });
  Object.keys(NUMBER_RANGES[name] || {}).forEach((h) => {
    const range = NUMBER_RANGES[name][h];
    if (col(h)) body(h).setDataValidation(rule().requireNumberBetween(range[0], range[1]).setHelpText(`Type a number from ${range[0]} to ${range[1]}.`).build());
  });
  if (EVENT_ID_TABS.indexOf(name) !== -1 && col('event_id')) {
    const events = sheet.getParent().getSheetByName('Events');
    const idCol = events ? headerRow_(events).indexOf('event_id') + 1 : 0;
    if (idCol) {
      const ids = events.getRange(2, idCol, Math.max(events.getMaxRows() - 1, 1), 1);
      body('event_id').setDataValidation(rule().requireValueInRange(ids, true).setHelpText('Pick an event_id from the Events tab.').build());
    }
  }
  (DATE_COLUMNS[name] || []).forEach((h) => { if (col(h)) body(h).setNumberFormat('yyyy-mm-dd'); });
  (DATETIME_COLUMNS[name] || []).forEach((h) => { if (col(h)) body(h).setNumberFormat('yyyy-mm-dd hh:mm'); });
  (TEXT_COLUMNS[name] || []).forEach((h) => { if (col(h)) body(h).setNumberFormat('@'); });
  Object.keys(COLUMN_NOTES[name] || {}).forEach((h) => {
    if (col(h)) sheet.getRange(1, col(h)).setNote(COLUMN_NOTES[name][h]);
  });
}

/**
 * days_left = closes_on minus today, or "Closed", as in the plan.
 * One formula in row 2 fills the whole column, so new rows get it too.
 */
function addDaysLeftFormula_(sheet) {
  const headers = headerRow_(sheet);
  const target = headers.indexOf('days_left') + 1;
  const closes = headers.indexOf('closes_on') + 1;
  if (!target || !closes) return;
  const c = columnLetter_(closes);
  const formula = `=ARRAYFORMULA(IF(${c}2:${c}="",,IF(TODAY()>${c}2:${c},"Closed",${c}2:${c}-TODAY())))`;
  // days_left is worked out, never typed, so clearing old values here loses nothing.
  sheet.getRange(2, target, Math.max(sheet.getMaxRows() - 1, 1), 1).clearContent().setNumberFormat('0');
  sheet.getRange(2, target).setFormula(formula);
}

/**
 * The Funnel tab counts students per event and status, for mentors and faculty.
 * Its formulas fill it, so it is rebuilt each time "Set up tabs" runs.
 */
function addFunnelTab_(ss) {
  const sheet = ss.getSheetByName('Funnel') || ss.insertSheet('Funnel');
  const statuses = CHOICES.Registrations.status;
  const regHeaders = headerRow_(ss.getSheetByName('Registrations'));
  const evHeaders = headerRow_(ss.getSheetByName('Events'));
  const ev = columnLetter_(regHeaders.indexOf('event_id') + 1);
  const st = columnLetter_(regHeaders.indexOf('status') + 1);
  const evId = columnLetter_(evHeaders.indexOf('event_id') + 1);
  const evName = columnLetter_(evHeaders.indexOf('name') + 1);
  const ids = `Registrations!$${ev}$2:$${ev}`;
  const headers = ['event_id', 'name'].concat(statuses, ['total']);
  sheet.clearContents();
  sheet.getRange(1, 1, 1, headers.length).setValues([headers]).setFontWeight('bold').setBackground('#eef0f3');
  sheet.setFrozenRows(1);
  sheet.getRange('A2').setFormula(`=IFERROR(SORT(UNIQUE(FILTER(${ids}, ${ids}<>""))), "")`);
  sheet.getRange('B2').setFormula(`=ARRAYFORMULA(IF(A2:A="",,IFERROR(VLOOKUP(A2:A, {Events!$${evId}$2:$${evId}, Events!$${evName}$2:$${evName}}, 2, FALSE), "")))`);
  statuses.forEach((status, i) => {
    const col = columnLetter_(3 + i);
    sheet.getRange(`${col}2`).setFormula(`=ARRAYFORMULA(IF($A2:$A="",,COUNTIFS(${ids}, $A2:$A, Registrations!$${st}$2:$${st}, ${col}$1)))`);
  });
  sheet.getRange(`${columnLetter_(3 + statuses.length)}2`).setFormula(`=ARRAYFORMULA(IF($A2:$A="",,COUNTIF(${ids}, $A2:$A)))`);
  sheet.getRange(1, 1).setNote('Made by "Set up tabs". It counts students per event and status. Do not type here.');
}

/**
 * Adds events and stages from the repo's content/*.csv that the sheet does not have yet.
 * It never changes or deletes rows that are already in the sheet: the sheet wins.
 * For a private repo, put a read-only GITHUB_TOKEN in Script Properties.
 */
function loadSeedFromRepo() {
  const props = PropertiesService.getScriptProperties();
  let base = props.getProperty('SEED_BASE_URL') || DEFAULT_SEED_BASE_URL;
  if (!/^https:\/\//.test(base)) throw new Error('SEED_BASE_URL must start with https://');
  if (!/\/$/.test(base)) base += '/';
  const token = props.getProperty('GITHUB_TOKEN');
  const headers = token ? { Authorization: 'token ' + token } : {};
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const events = addMissing_(ss.getSheetByName('Events'), 'event_id', fetchCsv_(base + 'events.csv', headers));
  const stages = addMissing_(ss.getSheetByName('Stages'), 'stage_id', fetchCsv_(base + 'stages.csv', headers));
  clearCache_();
  notify_(`Added ${events} new events and ${stages} new stages. Rows already in the sheet did not change.`);
}

function fetchCsv_(url, headers) {
  const response = UrlFetchApp.fetch(url, { headers: headers, muteHttpExceptions: true });
  if (response.getResponseCode() !== 200) {
    throw new Error(`Could not read ${url} (HTTP ${response.getResponseCode()}). For a private repo, set GITHUB_TOKEN in Script Properties.`);
  }
  return csvToObjects_(response.getContentText('UTF-8'));
}

function csvToObjects_(text) {
  const rows = Utilities.parseCsv(text.replace(/^\uFEFF/, ''));
  const head = rows.shift().map((h) => String(h).trim());
  return rows
    .filter((r) => r.some((v) => String(v).trim() !== ''))
    .map((r) => {
      const obj = {};
      head.forEach((h, i) => { obj[h] = String(r[i] === undefined ? '' : r[i]).trim(); });
      return obj;
    });
}

/** Appends rows whose id is not in the sheet yet. Returns how many it added. */
function addMissing_(sheet, idColumn, incoming) {
  if (!sheet) throw new Error('Run "Set up tabs" first.');
  const name = sheet.getName();
  const headers = headerRow_(sheet);
  const idCol = headers.indexOf(idColumn) + 1;
  if (!idCol) throw new Error(`The ${name} tab has no ${idColumn} column.`);
  const skip = (FORMULA_COLUMNS[name] || []).map((h) => headers.indexOf(h)).filter((i) => i !== -1);
  const all = sheet.getRange(1, 1, sheet.getMaxRows(), headers.length).getValues();
  const existing = new Set(all.slice(1).map((r) => String(r[idCol - 1]).trim()).filter(String));
  const fresh = incoming.filter((row) => row[idColumn] && !existing.has(row[idColumn]));
  if (!fresh.length) return 0;

  const dates = DATE_COLUMNS[name] || [];
  const values = fresh.map((row) => headers.map((h) => {
    const v = row[h] === undefined ? '' : row[h];
    if (dates.indexOf(h) !== -1 && v) return toDate_(v);
    return safeCell_(v);
  }));
  const start = lastDataRow_(all, skip) + 1;
  const need = start + values.length - 1 - sheet.getMaxRows();
  if (need > 0) sheet.insertRowsAfter(sheet.getMaxRows(), need);
  writeSkipping_(sheet, start, values, skip);
  return fresh.length;
}

/** The last row that has any value outside the formula columns. Row 1 is the header. */
function lastDataRow_(values, skip) {
  for (let r = values.length - 1; r >= 1; r -= 1) {
    if (values[r].some((v, c) => skip.indexOf(c) === -1 && v !== '')) return r + 1;
  }
  return 1;
}

/** Writes rows but leaves the formula columns alone, so their formula keeps working. */
function writeSkipping_(sheet, start, values, skip) {
  const width = values[0].length;
  let c = 0;
  while (c < width) {
    if (skip.indexOf(c) !== -1) { c += 1; continue; }
    let end = c;
    while (end + 1 < width && skip.indexOf(end + 1) === -1) end += 1;
    const from = c;
    sheet.getRange(start, from + 1, values.length, end - from + 1).setValues(values.map((r) => r.slice(from, end + 1)));
    c = end + 1;
  }
}

/** Text that starts like a formula (=, +, -, @) stays text. */
function safeCell_(value) {
  const v = String(value);
  if (/^[=+@]/.test(v) || /^-[^0-9]/.test(v)) return "'" + v;
  return v;
}

/* ---------------------------------------------------------------- checks */

/** Lists problems in the Events and Stages tabs, or says "No problems found". */
function checkData() {
  const problems = [];
  const idOk = /^[a-z0-9][a-z0-9-]{0,40}$/;
  const dateOk = /^\d{4}-\d{2}-\d{2}$/;
  const httpsOk = (v) => !v || /^https:\/\//.test(v);
  const ids = new Set();
  readTable_('Events').forEach((e, i) => {
    const where = `Events row ${i + 2}`;
    if (!idOk.test(e.event_id)) problems.push(`${where}: event_id must use a to z, 0 to 9 and dashes`);
    else if (ids.has(e.event_id)) problems.push(`${where}: event_id ${e.event_id} is used twice`);
    ids.add(e.event_id);
    if (TRACKS.indexOf(e.track) === -1) problems.push(`${where}: track "${e.track}" is not in the list`);
    if (!httpsOk(e.website)) problems.push(`${where}: website must start with https://`);
    if (!httpsOk(e.playbook_link)) problems.push(`${where}: playbook_link must start with https://`);
    if (['active', 'hidden'].indexOf(e.status) === -1) problems.push(`${where}: status must be active or hidden`);
  });
  const stageIds = new Set();
  readTable_('Stages').forEach((s, i) => {
    const where = `Stages row ${i + 2}`;
    if (!idOk.test(s.stage_id)) problems.push(`${where}: stage_id must use a to z, 0 to 9 and dashes`);
    else if (stageIds.has(s.stage_id)) problems.push(`${where}: stage_id ${s.stage_id} is used twice`);
    stageIds.add(s.stage_id);
    if (!ids.has(s.event_id)) problems.push(`${where}: event_id "${s.event_id}" is not in Events`);
    if (CHOICES.Stages.stage.indexOf(s.stage) === -1) problems.push(`${where}: stage "${s.stage}" is not in the list`);
    ['opens_on', 'closes_on', 'checked_on'].forEach((c) => {
      if (s[c] && !dateOk.test(s[c])) problems.push(`${where}: ${c} is not a date`);
    });
    if (!s.opens_on && !s.closes_on) problems.push(`${where}: give opens_on, closes_on or both`);
    if (s.opens_on && s.closes_on && s.opens_on > s.closes_on) problems.push(`${where}: opens_on is after closes_on`);
    if (CHOICES.Stages.date_status.indexOf(s.date_status) === -1) problems.push(`${where}: date_status must be official or expected`);
    if (!httpsOk(s.source_link)) problems.push(`${where}: source_link must start with https://`);
  });
  notify_(problems.length ? `Found ${problems.length} problem(s):\n` + problems.slice(0, 30).join('\n') : 'No problems found.');
  return problems;
}

/* ---------------------------------------------------------------- helpers */

function headerRow_(sheet) {
  const width = sheet.getLastColumn();
  if (!width) return [];
  const row = sheet.getRange(1, 1, 1, width).getValues()[0].map((h) => String(h).trim());
  while (row.length && !row[row.length - 1]) row.pop();
  return row;
}

/** Rows of a tab as objects. Dates become YYYY-MM-DD text in the sheet's time zone. */
function readTable_(name) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sheet = ss.getSheetByName(name);
  if (!sheet || sheet.getLastRow() < 2) return [];
  const tz = ss.getSpreadsheetTimeZone();
  const values = sheet.getRange(1, 1, sheet.getLastRow(), sheet.getLastColumn()).getValues();
  const head = values.shift().map((h) => String(h).trim());
  return values
    .filter((r) => r.some((v) => v !== ''))
    .map((r) => {
      const obj = {};
      head.forEach((h, i) => {
        if (!h) return;
        const v = r[i];
        obj[h] = v instanceof Date ? Utilities.formatDate(v, tz, 'yyyy-MM-dd') : String(v).trim();
      });
      return obj;
    });
}

function pick_(row, columns) {
  const out = {};
  columns.forEach((c) => { out[c] = row[c] === undefined ? '' : row[c]; });
  return out;
}

/** "2027-03-15" becomes a date at midnight in the script's time zone (India). */
function toDate_(text) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text);
  return m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : safeCell_(text);
}

function columnLetter_(n) {
  let s = '';
  while (n > 0) {
    const r = (n - 1) % 26;
    s = String.fromCharCode(65 + r) + s;
    n = Math.floor((n - 1) / 26);
  }
  return s;
}

function notify_(message) {
  try {
    SpreadsheetApp.getUi().alert(message);
  } catch (err) {
    console.log(message); // run from the editor or a trigger, with no sheet open
  }
}
