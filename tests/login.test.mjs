// Sign-in with an emailed first password and then the student's own password (apps-script/Login.gs).

import test from 'node:test';
import assert from 'node:assert/strict';
import { loadAppsScript, loadSchema } from '../scripts/schema.mjs';
import { fakeGoogle } from './helpers/google.mjs';

const { TABS } = loadSchema();
const EMAIL = 'asha.22cs041@college.example';
const OWN = 'Blue-Mango 42';

function setup(props = { STUDENT_EMAIL_DOMAINS: 'college.example, old.example' }) {
  const google = fakeGoogle(Object.fromEntries(['Events', 'Stages', 'Students', 'Registrations', 'Logins', 'Log'].map((t) => [t, [TABS[t]]])), { props });
  const clock = { now: Date.now() };
  google.globals.Date = class extends Date {
    constructor(...args) { super(...(args.length ? args : [clock.now])); }
    static now() { return clock.now; }
  };
  const gs = loadAppsScript(google.globals, ['doPost', 'makeSessionToken_', 'passwordProblem_', 'makeFirstPassword_']);
  const post = (route, extra = {}) => JSON.parse(gs.doPost({ postData: { contents: JSON.stringify({ route, ...extra }) } }).text);
  const mailed = () => /SuperAcads is: (\S+)/.exec(google.mails.at(-1).body)[1];
  const join = (email = EMAIL, password = OWN) => {
    assert.equal(post('firstpassword', { email }).ok, true);
    const { ticket } = post('login', { email, password: mailed() });
    return post('setpassword', { ticket, password });
  };
  return { ...google, gs, post, mailed, join, clock };
}

const text = (answer) => (answer.problems || []).join(' ');

test('first password by email, then own password, then normal sign-in', () => {
  const { post, mails, mailed, sheets } = setup();
  assert.deepEqual(post('firstpassword', { email: ' Asha.22CS041@College.Example ' }), { ok: true, sent: true, hours: 24 });
  assert.equal(mails.length, 1);
  assert.equal(mails[0].to, EMAIL);
  const first = mailed();
  assert.match(first, /^[a-z2-9]{10}$/);

  const step = post('login', { email: EMAIL, password: first });
  assert.equal(step.set_password, true);
  assert.equal(step.token, undefined, 'the first password alone gives no session');
  assert.equal(post('me', { token: step.ticket }).login, true, 'the ticket is not a session');

  const done = post('setpassword', { ticket: step.ticket, password: OWN });
  assert.equal(done.ok, true);
  assert.equal(post('me', { token: done.token }).email, EMAIL);

  const again = post('login', { email: EMAIL, password: OWN });
  assert.equal(post('me', { token: again.token }).ok, true);
  assert.match(text(post('login', { email: EMAIL, password: first })), /not right/, 'the first password stops working');
  assert.match(text(post('setpassword', { ticket: step.ticket, password: 'Another-Pass-9' })), /finished/, 'the ticket works once');

  const saved = JSON.stringify([sheets.Logins.rows, sheets.Log.rows]);
  assert.ok(!saved.includes(first) && !saved.includes(OWN), 'no password in the sheet');
});

test('forgot password: the old one works until a new one is saved, then old sessions end', () => {
  const { post, mailed, join } = setup();
  const old = join();
  post('firstpassword', { email: EMAIL });
  assert.equal(post('login', { email: EMAIL, password: OWN }).ok, true, 'asking for an email changes nothing yet');
  const { ticket } = post('login', { email: EMAIL, password: mailed() });
  const fresh = post('setpassword', { ticket, password: 'Green-Papaya 77' });
  assert.match(text(post('me', { token: old.token })), /password changed/);
  assert.equal(post('me', { token: fresh.token }).ok, true);
  assert.match(text(post('login', { email: EMAIL, password: OWN })), /not right/);
});

test('only listed domains get email, and no list means no email', () => {
  const a = setup();
  assert.match(text(a.post('firstpassword', { email: 'x@gmail.example' })), /university or college email/);
  assert.match(text(a.post('firstpassword', { email: 'x@evil-college.example' })), /university or college email/);
  assert.match(text(a.post('firstpassword', { email: 'a@b.example,x@college.example' })), /full university or college email|university or college email/);
  assert.equal(a.mails.length, 0);
  assert.equal(a.post('firstpassword', { email: 'x@old.example' }).ok, true);
  const b = setup({});
  assert.match(text(b.post('firstpassword', { email: EMAIL })), /not ready/);
  assert.equal(b.mails.length, 0);
});

test('wrong tries and emails are limited, and the wait ends', () => {
  const { post, join, clock, mails } = setup();
  join();
  for (let i = 0; i < 5; i += 1) assert.match(text(post('login', { email: EMAIL, password: `wrong-${i}` })), /not right/);
  assert.match(text(post('login', { email: EMAIL, password: OWN })), /Too many tries/);
  clock.now += 16 * 60000;
  assert.equal(post('login', { email: EMAIL, password: OWN }).ok, true);

  const before = mails.length;
  const answers = Array.from({ length: 5 }, () => post('firstpassword', { email: 'ravi@college.example' }).ok);
  assert.deepEqual(answers, [true, true, true, false, false]);
  assert.equal(mails.length, before + 3);
  clock.now += 61 * 60000;
  assert.equal(post('firstpassword', { email: 'ravi@college.example' }).ok, true);
});

test('first passwords and tickets run out', () => {
  const { post, mailed, clock } = setup();
  post('firstpassword', { email: EMAIL });
  const { ticket } = post('login', { email: EMAIL, password: mailed() });
  clock.now += 16 * 60000;
  assert.match(text(post('setpassword', { ticket, password: OWN })), /too long/);
  clock.now += 24 * 3600000;
  assert.match(text(post('login', { email: EMAIL, password: mailed() })), /too old/);
});

test('weak passwords, session tokens as tickets, and unknown emails are refused', () => {
  const { gs, post, mailed } = setup();
  for (const bad of ['short', 'password123', 'aaaaaaaaaa', `${EMAIL.split('@')[0]}1`, '22cs041']) assert.ok(gs.passwordProblem_(bad, EMAIL), bad);
  assert.equal(gs.passwordProblem_(OWN, EMAIL), '');
  assert.match(text(post('setpassword', { ticket: gs.makeSessionToken_(EMAIL), password: OWN })), /too long/);
  assert.match(text(post('login', { email: 'nobody@college.example', password: 'whatever1' })), /not right/);
  post('firstpassword', { email: EMAIL });
  const { ticket } = post('login', { email: EMAIL, password: mailed() });
  assert.match(text(post('setpassword', { ticket, password: mailed() })), /not the one from the email/);
  assert.equal(new Set(Array.from({ length: 50 }, () => gs.makeFirstPassword_())).size, 50);
});
