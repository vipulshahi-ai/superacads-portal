// Students' work, the daily GitHub check and the Progress tab in apps-script/Work.gs.

import test from 'node:test';
import assert from 'node:assert/strict';
import { loadAppsScript, loadSchema } from '../scripts/schema.mjs';
import { fakeGoogle, fakeSheet, ist } from './helpers/google.mjs';

const { TABS } = loadSchema();
const row = (tab, values) => TABS[tab].map((c) => values[c] ?? '');
const student = (email, github = '') => row('Students', { email, name: email.split('@')[0], github, consent: 'yes' });
const ASHA = 'asha@college.example';
const RAVI = 'ravi@college.example';

const pr = (login, repo, number, merged = '2026-12-24T20:00:00Z') => ({
  html_url: `https://github.com/${repo}/pull/${number}`, title: `Fix ${number}`, user: { login }, pull_request: { merged_at: merged },
});

function setup({ students = [student(ASHA, 'AshaRao'), student(RAVI)], work = [], github, props = {} } = {}) {
  const google = fakeGoogle({
    Events: [TABS.Events, row('Events', { event_id: 'swoc', name: 'SWoC', track: 'open-source', status: 'active' })],
    Stages: [TABS.Stages],
    Students: [TABS.Students, ...students],
    Registrations: [TABS.Registrations],
    Work: [TABS.Work, ...work],
    Log: [TABS.Log],
  }, { props, github });
  const gs = loadAppsScript(google.globals, ['doPost', 'makeSessionToken_', 'checkGitHubWork', 'turnOnDailyCheck']);
  const as = (email) => (route, extra = {}) =>
    JSON.parse(gs.doPost({ postData: { contents: JSON.stringify({ route, token: gs.makeSessionToken_(email), ...extra }) } }).text);
  const rows = () => google.sheets.Work.rows.slice(1).map((r) => Object.fromEntries(TABS.Work.map((c, i) => [c, r[i]])));
  return { ...google, gs, as, rows };
}

const CERTIFICATE = { type: 'certificate', title: 'SWoC certificate', link: 'https://www.swoc.in/badge/asha', event_id: 'swoc', date: '2026-12-20' };

test('a student adds a recognition, sees only their own, and removes it before it is checked', () => {
  const { as, rows, sheets } = setup();
  const asha = as(ASHA);
  // A student cannot mark their own work as checked or give it points.
  const added = asha('addwork', { work: { ...CERTIFICATE, checked_by: 'mentor', points: 99, email: RAVI } });
  assert.equal(added.ok, true);
  assert.equal(added.work.event_name, 'SWoC');
  const [saved] = rows();
  assert.deepEqual([saved.email, saved.checked_by, saved.points], [ASHA, '', '']);
  assert.ok(saved.date instanceof Date);

  assert.match(asha('addwork', { work: { ...CERTIFICATE, link: `${CERTIFICATE.link}/#top` } }).problems[0], /already added/);
  assert.equal(asha('me').work.length, 1);
  assert.deepEqual(as(RAVI)('me').work, []);
  assert.match(as(RAVI)('removework', { work_id: saved.work_id }).problems[0], /could not find/);

  const check = TABS.Work.indexOf('checked_by');
  sheets.Work.rows[1][check] = 'mentor';
  assert.match(asha('removework', { work_id: saved.work_id }).problems[0], /already checked/);
  sheets.Work.rows[1][check] = '';
  assert.equal(asha('removework', { work_id: saved.work_id }).ok, true);
  assert.equal(rows().length, 0);
});

test('bad work is refused in simple words', () => {
  const { as, rows } = setup();
  const bad = as(ASHA)('addwork', { work: { type: 'medal', title: 'x', link: 'javascript:alert(1)', event_id: 'nope', date: '2027-02-30' } });
  for (const words of ['type', 'title', 'https://', 'not on the calendar', 'date']) {
    assert.ok(bad.problems.some((p) => p.includes(words)), `missing problem: ${words}`);
  }
  assert.match(as(ASHA)('addwork', { work: { ...CERTIFICATE, date: '2099-01-01' } }).problems[0], /future/);
  assert.match(as(ASHA)('addwork', { work: { ...CERTIFICATE, type: 'PR' } }).problems[0], /pull request/);
  assert.equal(as('new@college.example')('addwork', { work: CERTIFICATE }).signup, true);
  assert.equal(rows().length, 0);
});

test('the daily check adds merged pull requests once, and skips own repositories', () => {
  const typed = row('Work', { work_id: 'w-1', email: ASHA, event_id: 'swoc', type: 'PR', title: 'My fix', link: 'https://github.com/Org/App/pull/7/files', date: ist('2026-12-24') });
  const { gs, rows, fetched } = setup({
    work: [typed],
    github: () => ({ code: 200, items: [pr('AshaRao', 'org/app', 7), pr('AshaRao', 'org/app', 8), pr('AshaRao', 'asharao/notes', 1), pr('stranger', 'org/app', 9)] }),
  });
  assert.deepEqual({ ...gs.checkGitHubWork() }, { students: 1, checked: 1, added: 1, stopped: '' });
  const [first, second, ...rest] = rows();
  assert.equal(rest.length, 0);
  assert.deepEqual([first.work_id, first.title, first.event_id, first.checked_by], ['w-1', 'My fix', 'swoc', 'auto'], 'a typed row is confirmed, not copied');
  assert.deepEqual([second.email, second.title, second.checked_by], [ASHA, 'app: Fix 8', 'auto']);
  assert.deepEqual([second.date.getMonth() + 1, second.date.getDate()], [12, 25], 'the merge date is in India time');

  const query = new URL(fetched[0].url).searchParams.get('q');
  assert.match(query, /^type:pr is:merged is:public merged:>=\d{4}-\d\d-\d\d author:asharao$/);
  assert.equal(fetched[0].options.headers.Authorization, undefined);
  assert.equal(gs.checkGitHubWork().added, 0, 'a second run adds nothing');
});

test('a mentor decision stays when the check finds the same pull request', () => {
  const refused = row('Work', { work_id: 'w-1', email: ASHA, type: 'PR', title: 'Spam', link: 'https://github.com/org/app/pull/7', checked_by: 'not accepted' });
  const { gs, rows } = setup({ work: [refused], github: () => ({ code: 200, items: [pr('asharao', 'org/app', 7)] }) });
  assert.equal(gs.checkGitHubWork().added, 0);
  assert.deepEqual(rows().map((r) => r.checked_by), ['not accepted']);
});

test('the check stops when GitHub says wait, then continues with the students who are left', () => {
  const students = Array.from({ length: 12 }, (_, i) => student(`s${i}@college.example`, `user${String(i).padStart(2, '0')}`));
  let calls = 0;
  const asked = [];
  const { gs, props } = setup({
    students,
    props: { GITHUB_TOKEN: 'secret-token' },
    github: (url) => {
      calls += 1;
      if (calls === 2) return { code: 403, items: [] };
      asked.push(url.searchParams.get('q').match(/author:\S+/g).length);
      return { code: calls === 3 ? 422 : 200, items: [] };
    },
  });
  const first = gs.checkGitHubWork();
  assert.equal(first.checked, 5);
  assert.match(first.stopped, /GitHub asked us to wait/);
  assert.equal(props.GITHUB_CURSOR, 'user04');
  const second = gs.checkGitHubWork();
  assert.deepEqual([second.checked, second.stopped], [12, ''], 'unknown usernames do not stop the run');
  assert.equal(props.GITHUB_CURSOR, 'user04', 'the second run started at user05 and went round');
  assert.deepEqual(asked, [5, 5, 5, 2]);
});

test('two students with one GitHub username are skipped and written in the log', () => {
  const { gs, sheets, fetched } = setup({ students: [student(ASHA, 'same'), student(RAVI, 'Same')] });
  assert.equal(gs.checkGitHubWork().students, 0);
  assert.equal(fetched.length, 0);
  assert.match(sheets.Log.rows[1].join(' '), /same github username/);
});

test('turning on the daily check keeps one trigger', () => {
  const { gs, globals } = setup();
  let triggers = ['checkGitHubWork', 'other'].map((name) => ({ getHandlerFunction: () => name }));
  const chain = (name) => ({ timeBased: () => chain(name), everyDays: () => chain(name), atHour: () => chain(name), create: () => triggers.push({ getHandlerFunction: () => name }) });
  const ScriptApp = { getProjectTriggers: () => triggers, deleteTrigger: (t) => { triggers = triggers.filter((x) => x !== t); }, newTrigger: chain };
  loadAppsScript({ ...globals, ScriptApp }, ['turnOnDailyCheck']).turnOnDailyCheck();
  assert.deepEqual(triggers.map((t) => t.getHandlerFunction()), ['other', 'checkGitHubWork']);
  assert.ok(gs);
});

test('the Progress tab points its formulas at the right columns', () => {
  const formulas = {};
  let headers = [];
  const range = (cell) => {
    const r = { setValues: (v) => { [headers] = v; return r; }, setFormula: (f) => { formulas[cell] = f; return r; } };
    for (const name of ['setFontWeight', 'setBackground', 'setNote', 'setNumberFormat']) r[name] = () => r;
    return r;
  };
  const progress = { clearContents() {}, setFrozenRows() {}, getMaxRows: () => 1000, getRange: (cell) => range(cell) };
  const tabs = Object.fromEntries(['Students', 'Registrations', 'Work'].map((n) => [n, fakeSheet(n, [TABS[n]])]));
  const gs = loadAppsScript(fakeGoogle({}).globals, ['addProgressTab_']);
  gs.addProgressTab_({ getSheetByName: (n) => tabs[n] || null, insertSheet: () => progress });

  const at = (header) => formulas[`${String.fromCharCode(65 + [...headers].indexOf(header))}2`];
  assert.equal(headers.length, Object.keys(formulas).length);
  // The step formula names its columns by letter, so their order matters.
  assert.deepEqual([...headers].slice(6, 12), ['events_tracked', 'events_registered', 'selected', 'merged_prs', 'other_work', 'recognitions']);
  assert.equal(at('merged_prs'), '=ARRAYFORMULA(IF($A2:$A="",,COUNTIFS(Work!$B$2:$B, $A2:$A, Work!$D$2:$D, "PR", Work!$G$2:$G, "auto")+COUNTIFS(Work!$B$2:$B, $A2:$A, Work!$D$2:$D, "PR", Work!$G$2:$G, "mentor")))');
  assert.match(at('recognitions'), /"certificate".*"award"/);
  assert.doesNotMatch(at('other_work'), /"PR"|"award"/);
  assert.match(at('last_activity'), /\{Registrations!\$B\$2:\$B, Registrations!\$G\$2:\$G; Work!\$B\$2:\$B, Work!\$I\$2:\$I\}/);
});

test('the Programs tab shows name, program and status from the right columns', () => {
  const formulas = {};
  let headers = [];
  const range = (cell) => {
    const r = { setValues: (v) => { [headers] = v; return r; }, setFormula: (f) => { formulas[cell] = f; return r; } };
    for (const name of ['setFontWeight', 'setBackground', 'setNote', 'setNumberFormat']) r[name] = () => r;
    return r;
  };
  const programs = { clearContents() {}, setFrozenRows() {}, getMaxRows: () => 1000, getRange: (cell) => range(cell) };
  const tabs = Object.fromEntries(['Students', 'Registrations', 'Work', 'Events'].map((n) => [n, fakeSheet(n, [TABS[n]])]));
  const gs = loadAppsScript(fakeGoogle({}).globals, ['addProgramsTab_']);
  gs.addProgramsTab_({ getSheetByName: (n) => tabs[n] || null, insertSheet: () => programs });
  assert.deepEqual([...headers], ['name', 'roll_no', 'program', 'status', 'updated_on', 'proof_link', 'github', 'merged_prs', 'email', 'phone']);
  assert.equal(formulas.A2, '=ARRAYFORMULA(IF(Registrations!$B$2:$B="",,IFERROR(VLOOKUP(Registrations!$B$2:$B, {Students!$A$2:$A, Students!$B$2:$B}, 2, FALSE), "")))');
  assert.equal(formulas.C2, '=ARRAYFORMULA(IF(Registrations!$B$2:$B="",,IFERROR(VLOOKUP(Registrations!$C$2:$C, {Events!$A$2:$A, Events!$B$2:$B}, 2, FALSE), "")))');
  assert.equal(formulas.D2, '=ARRAYFORMULA(IF(Registrations!$B$2:$B="",,Registrations!$D$2:$D))');
});
