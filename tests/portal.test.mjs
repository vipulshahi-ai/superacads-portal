// Student sign-up and the registration tracker in apps-script/Portal.gs.

import test from 'node:test';
import assert from 'node:assert/strict';
import { loadAppsScript, loadSchema } from '../scripts/schema.mjs';
import { fakeGoogle, ist } from './helpers/google.mjs';

const schema = loadSchema();
const TABS = schema.TABS;
const FUNCTIONS = ['doPost', 'makeSessionToken_', 'checkSessionToken_', 'usernameFrom_', 'phoneFrom_'];

function eventRow(id, name, status = 'active') {
  const row = Object.fromEntries(TABS.Events.map((c) => [c, '']));
  Object.assign(row, { event_id: id, name, track: 'open-source', status, team_min: 1, team_max: 1 });
  return TABS.Events.map((c) => row[c]);
}

function setup(props = {}) {
  const google = fakeGoogle({
    Events: [TABS.Events, eventRow('gsoc', 'Google Summer of Code'), eventRow('icpc', 'ICPC India'), eventRow('secret', 'Hidden event', 'hidden')],
    Stages: [TABS.Stages, ['gsoc-apply', 'gsoc', 'apply', 'Apply', ist('2027-03-15'), ist('2027-03-30'), 'official', '', ist('2026-12-25'), 95]],
    Students: [TABS.Students],
    Registrations: [TABS.Registrations],
    Work: [TABS.Work],
    Log: [TABS.Log],
  }, { props });
  const gs = loadAppsScript(google.globals, FUNCTIONS);
  const post = (body) => JSON.parse(gs.doPost({ postData: { contents: JSON.stringify(body) } }).text);
  const as = (email) => {
    const token = gs.makeSessionToken_(email);
    return (route, extra = {}) => post({ route, token, ...extra });
  };
  const rowsOf = (tab) => google.sheets[tab].rows.slice(1).map((r) => Object.fromEntries(TABS[tab].map((c, i) => [c, r[i]])));
  return { ...google, gs, post, as, rowsOf };
}

const GOOD_PROFILE = {
  name: 'Asha Rao',
  roll_no: '22cs041',
  phone: '+91 98765 43210',
  branch: 'CSE',
  year: '2',
  tracks: ['open-source', 'coding', 'chess'],
  github: 'https://github.com/asharao',
  codeforces: '@asha_rao',
  kaggle: '',
  leetcode: 'https://leetcode.com/u/asharao/',
  consent: true,
};

test('a new student row keeps the date format, and the roll number stays text', () => {
  const { as, sheets, rowsOf } = setup();
  const student = as('asha@college.example');
  assert.equal(student('signup', { profile: { ...GOOD_PROFILE, roll_no: '-12345' } }).ok, false, 'a roll number starts with a letter or a number');
  assert.equal(student('signup', { profile: { ...GOOD_PROFILE, roll_no: '0012345' } }).ok, true);
  assert.equal(rowsOf('Students')[0].roll_no, '0012345');
  const format = (column) => sheets.Students.formats[`2:${TABS.Students.indexOf(column) + 1}`];
  assert.equal(format('joined_on'), 'yyyy-mm-dd');
  assert.equal(format('roll_no'), '@');
  assert.equal(format('github'), '@');
  assert.equal(format('year'), undefined);
});

test('a signed session token names its email, and a changed or old token fails', () => {
  const { gs, post, props } = setup();
  const token = gs.makeSessionToken_('Asha@College.Example');
  assert.equal(gs.checkSessionToken_(token), 'asha@college.example');
  assert.ok(props.SESSION_SECRET, 'the signing key is kept in Script Properties');

  const [payload, signature] = token.split('.');
  const forged = Buffer.from(JSON.stringify({ e: 'admin@college.example', x: Date.now() + 1e9 })).toString('base64url');
  assert.throws(() => gs.checkSessionToken_(`${forged}.${signature}`), /sign in again/);
  assert.throws(() => gs.checkSessionToken_(`${payload}.${signature.slice(1)}x`), /sign in again/);
  assert.throws(() => gs.checkSessionToken_(gs.makeSessionToken_('asha@college.example', -1)), /session ended/);
  assert.throws(() => gs.checkSessionToken_(''), /sign in/);

  assert.deepEqual(post({ route: 'me' }), { ok: false, login: true, problems: ['Please sign in.'] });
  assert.deepEqual(JSON.parse(gs.doPost({ postData: { contents: '{not json' } }).text), { ok: false, problems: ['The request was not valid.'] });
});

test('mobile numbers become digits only, and wrong ones are refused', () => {
  const { gs, as, rowsOf } = setup();
  for (const ok of ['9876543210', '+91 98765 43210', '09876543210', '91-9876543210']) assert.equal(gs.phoneFrom_(ok), '9876543210', ok);
  assert.equal(gs.phoneFrom_('+977 981-2345678'), '9779812345678');
  for (const bad of ['', undefined, '12345', '1234567890', '98765432101', '+91 12345 67890', '98765abcde']) assert.equal(gs.phoneFrom_(bad), '', String(bad));
  const asha = as('asha@college.example');
  assert.equal(asha('signup', { profile: { ...GOOD_PROFILE, phone: '+977 9812345678' } }).student.phone, '+9779812345678');
  assert.equal(rowsOf('Students')[0].phone, '9779812345678');
});

test('profile links become usernames', () => {
  const { gs } = setup();
  assert.equal(gs.usernameFrom_('https://github.com/asharao'), 'asharao');
  assert.equal(gs.usernameFrom_('https://codeforces.com/profile/asha_rao?tab=x'), 'asha_rao');
  assert.equal(gs.usernameFrom_('https://leetcode.com/u/asharao/'), 'asharao');
  assert.equal(gs.usernameFrom_('@asharao'), 'asharao');
  assert.equal(gs.usernameFrom_('https://github.com/'), '');
  assert.equal(gs.usernameFrom_(undefined), '');
});

test('sign-up checks the form and keeps level, mentor and join date on updates', () => {
  const { as, rowsOf, sheets } = setup();
  const asha = as('asha@college.example');

  const bad = asha('signup', { profile: { name: 'A', roll_no: '22 CS 041!', year: 9, tracks: ['chess'], github: 'bad name', consent: false } });
  assert.equal(bad.ok, false);
  for (const words of ['full name', 'roll number', 'mobile number', 'year', 'github username', 'Tick the box']) {
    assert.ok(bad.problems.some((p) => p.includes(words)), `missing problem: ${words}`);
  }
  assert.equal(rowsOf('Students').length, 0, 'a bad form saves nothing');

  const first = asha('signup', { profile: GOOD_PROFILE });
  assert.equal(first.ok, true);
  assert.equal(first.created, true);
  assert.deepEqual(first.student.tracks, ['open-source', 'coding']);
  let [row] = rowsOf('Students');
  assert.equal(row.email, 'asha@college.example');
  assert.equal(row.roll_no, '22CS041');
  assert.equal(row.year, 2);
  assert.equal(row.github, 'asharao');
  assert.equal(row.codeforces, 'asha_rao');
  assert.equal(row.leetcode, 'asharao');
  assert.equal(row.level, 'Explorer');
  assert.equal(row.consent, 'yes');
  assert.ok(row.joined_on instanceof Date, 'joined_on is a real date');

  // A mentor moves the student up and assigns a mentor in the sheet.
  const levelCol = TABS.Students.indexOf('level');
  const mentorCol = TABS.Students.indexOf('mentor_email');
  sheets.Students.rows[1][levelCol] = 'Builder';
  sheets.Students.rows[1][mentorCol] = 'mentor@college.example';

  const second = asha('signup', { profile: { ...GOOD_PROFILE, branch: 'AIML', level: 'Mentor', mentor_email: 'me@x.example' } });
  assert.equal(second.ok, true);
  assert.equal(second.created, false);
  const rows = rowsOf('Students');
  assert.equal(rows.length, 1, 'still one row per student');
  [row] = rows;
  assert.equal(row.branch, 'AIML');
  assert.equal(row.level, 'Builder', 'students cannot change their level');
  assert.equal(row.mentor_email, 'mentor@college.example', 'students cannot change their mentor');
  assert.deepEqual(rowsOf('Log').map((r) => r.action), ['sign up', 'update profile']);
});

test('the short Join form saves the programs too, and keeps old columns it does not ask for', () => {
  const { as, rowsOf } = setup();
  const asha = as('asha@college.example');
  const short = { name: 'Asha Rao', roll_no: '22CS041', phone: '9876543210', github: '', consent: true };

  const bad = asha('signup', { profile: short, programs: [{ event_id: 'gsoc', status: 'registered' }, { event_id: 'icpc', status: '' }] });
  assert.equal(bad.ok, false);
  assert.match(bad.problems.join(' '), /Pick a status/);
  assert.equal(rowsOf('Students').length + rowsOf('Registrations').length, 0, 'one wrong program saves nothing');

  const good = asha('signup', { profile: short, programs: [{ event_id: 'gsoc', status: 'registered' }, { event_id: 'icpc', status: 'selected' }] });
  assert.equal(good.ok, true);
  assert.equal(good.created, true);
  assert.deepEqual(rowsOf('Registrations').map((r) => [r.reg_id, r.status]), [['gsoc-22cs041', 'registered'], ['icpc-22cs041', 'selected']]);

  asha('signup', { profile: GOOD_PROFILE });
  asha('signup', { profile: { ...short, github: 'asharao' }, programs: [{ event_id: 'gsoc', status: 'selected' }] });
  const [row] = rowsOf('Students');
  assert.deepEqual([row.branch, row.year, row.tracks, row.leetcode, row.github], ['CSE', 2, 'open-source, coding', 'asharao', 'asharao']);
  assert.deepEqual(rowsOf('Registrations').map((r) => r.status), ['selected', 'selected'], 'one row per program');
});

test('sign-up can be limited to university emails', () => {
  const { as } = setup({ STUDENT_EMAIL_DOMAINS: '@college.example' });
  assert.match(as('asha@personal.example')('signup', { profile: GOOD_PROFILE }).problems[0], /university or college email/);
  assert.equal(as('asha@college.example')('signup', { profile: GOOD_PROFILE }).ok, true);
});

test('the tracker moves one event through the statuses with one row per event', () => {
  const { as, rowsOf } = setup();
  const asha = as('asha@college.example');

  assert.equal(asha('register', { registration: { event_id: 'gsoc', status: 'interested' } }).signup, true, 'sign up first');
  asha('signup', { profile: GOOD_PROFILE });

  const interested = asha('register', { registration: { event_id: 'gsoc', status: 'interested' } });
  assert.equal(interested.ok, true);
  assert.equal(interested.registration.reg_id, 'gsoc-22cs041');
  assert.equal(interested.registration.event_name, 'Google Summer of Code');

  assert.equal(asha('register', { registration: { event_id: 'gsoc', status: 'Applied', proof_link: 'https://x.example/p' } }).ok, true);
  assert.equal(asha('register', { registration: { event_id: 'gsoc', status: 'selected' } }).ok, true);
  assert.equal(asha('register', { registration: { event_id: 'icpc', status: 'registered' } }).ok, true);

  const rows = rowsOf('Registrations');
  assert.equal(rows.length, 2, 'one row per student and event');
  assert.equal(rows[0].status, 'selected');
  assert.equal(rows[0].proof_link, 'https://x.example/p', 'the proof link stays when a later update leaves it out');
  assert.ok(rows[0].updated_on instanceof Date);

  for (const [registration, words] of [
    [{ event_id: 'nope', status: 'interested' }, 'not on the calendar'],
    [{ event_id: 'secret', status: 'interested' }, 'not on the calendar'],
    [{ event_id: 'gsoc', status: 'won' }, 'status'],
    [{ event_id: 'gsoc', status: 'applied', proof_link: 'javascript:alert(1)' }, 'https://'],
  ]) {
    const answer = asha('register', { registration });
    assert.equal(answer.ok, false);
    assert.match(answer.problems.join(' '), new RegExp(words));
  }

  const me = asha('me');
  assert.equal(me.signed_up, true);
  assert.equal(me.student.name, 'Asha Rao');
  assert.deepEqual(me.registrations.map((r) => [r.event_id, r.status]), [['gsoc', 'selected'], ['icpc', 'registered']]);

  const other = as('ravi@college.example')('me');
  assert.deepEqual(other, { ok: true, email: 'ravi@college.example', signed_up: false, registrations: [] }, 'students see only their own rows');
});

test('text that looks like a formula is saved as plain text', () => {
  const { as, rowsOf } = setup();
  as('asha@college.example')('signup', { profile: { ...GOOD_PROFILE, name: '=HYPERLINK("https://x.example","hi")', branch: '+CSE' } });
  const [row] = rowsOf('Students');
  assert.equal(row.name, '\'=HYPERLINK("https://x.example","hi")');
  assert.equal(row.branch, '\'+CSE');
});

test('the Funnel tab counts students per event and status', () => {
  const formulas = {};
  const values = {};
  const makeSheet = (name, header) => ({
    getName: () => name,
    getLastColumn: () => header.length,
    getRange(a, b, rows, cols) {
      const cell = typeof a === 'string' ? a : `${String.fromCharCode(64 + b)}${a}`;
      const range = {
        getValues: () => [header.slice(0, cols)],
        setValues: (v) => { values[cell] = v[0]; return range; },
        setFormula: (f) => { formulas[cell] = f; return range; },
        setFontWeight: () => range,
        setBackground: () => range,
        setNote: () => range,
      };
      return range;
    },
    clearContents() {},
    setFrozenRows() {},
  });
  const tabs = { Registrations: makeSheet('Registrations', TABS.Registrations), Events: makeSheet('Events', TABS.Events) };
  const ss = { getSheetByName: (n) => tabs[n] || null, insertSheet: (n) => (tabs[n] = makeSheet(n, [])) };
  const { globals } = fakeGoogle({});
  const gs = loadAppsScript(globals, ['addFunnelTab_']);
  gs.addFunnelTab_(ss);

  assert.deepEqual([...values.A1], ['event_id', 'name', 'interested', 'registered', 'applied', 'selected', 'not selected', 'withdrawn', 'total']);
  assert.equal(formulas.A2, '=IFERROR(SORT(UNIQUE(FILTER(Registrations!$C$2:$C, Registrations!$C$2:$C<>""))), "")');
  assert.match(formulas.B2, /VLOOKUP\(A2:A, \{Events!\$A\$2:\$A, Events!\$B\$2:\$B\}, 2, FALSE\)/);
  assert.equal(formulas.C2, '=ARRAYFORMULA(IF($A2:$A="",,COUNTIFS(Registrations!$C$2:$C, $A2:$A, Registrations!$D$2:$D, C$1)))');
  assert.equal(formulas.I2, '=ARRAYFORMULA(IF($A2:$A="",,COUNTIF(Registrations!$C$2:$C, $A2:$A)))');
});

test('the faculty menu shows a 1-day test sign-in link as a link', () => {
  const google = fakeGoogle({ Log: [TABS.Log] }, { props: { SITE_URL: 'https://example.github.io/portal' } });
  const shown = [];
  let typed = ' Asha@College.Example ';
  google.globals.SpreadsheetApp.getUi = () => ({
    ButtonSet: { OK_CANCEL: 'ok-cancel' },
    Button: { OK: 'ok', CANCEL: 'cancel' },
    prompt: () => ({ getSelectedButton: () => 'ok', getResponseText: () => typed }),
    alert: (message) => shown.push({ alert: message }),
    showModalDialog: (output, title) => shown.push({ title, html: output.content }),
  });
  google.globals.HtmlService = {
    createHtmlOutput: (content) => ({ content, setWidth() { return this; }, setHeight() { return this; } }),
  };
  const gs = loadAppsScript(google.globals, ['makeTestSignInLink', 'checkSessionToken_']);

  gs.makeTestSignInLink();
  assert.equal(shown[0].title, 'Test sign-in link');
  const href = /href="([^"]+)"/.exec(shown[0].html)[1];
  assert.ok(href.startsWith('https://example.github.io/portal/me.html#session='), href);
  assert.equal(gs.checkSessionToken_(decodeURIComponent(href.split('#session=')[1])), 'asha@college.example');
  assert.match(google.sheets.Log.rows[1].join(' '), /test sign-in link asha@college\.example/);

  typed = 'not an email';
  gs.makeTestSignInLink();
  assert.match(shown[1].alert, /full email address/);
  assert.equal(google.sheets.Log.rows.length, 2, 'no link, no log row');
});
