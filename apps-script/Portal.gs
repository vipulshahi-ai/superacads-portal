/**
 * SuperAcads portal: student sign-up and the registration tracker (plan modules 3 and 4).
 *
 * The website sends POST requests with a JSON body: { route, token, ... }
 *   route "me"        the student's profile and the events they track
 *   route "signup"    creates or updates the student's profile, and the status of the programs they picked
 *   route "register"  sets the student's status for one event
 *   routes "addwork" and "removework" are in Work.gs
 *   routes "firstpassword", "login" and "setpassword" are in Login.gs
 *
 * A session token proves which email is calling. Login.gs gives it out after the password check.
 *
 * Writes take a lock, so two students who press Save at the same moment do not clash.
 * This file uses tables from Code.gs only inside functions, so the file order does not matter.
 */

const SESSION_DAYS = 30;
const MAX_TEXT = 300;
const DEFAULT_SITE_URL = 'https://vipulshahi-ai.github.io/superacads-portal/';

// Usernames on profile sites. A pasted profile link also works: the last part of the link is kept.
const USERNAME_RULES = {
  github: /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$/,
  codeforces: /^[A-Za-z0-9_.-]{3,24}$/,
  kaggle: /^[A-Za-z0-9_-]{2,40}$/,
  leetcode: /^[A-Za-z0-9_-]{2,40}$/,
};

/* ---------------------------------------------------------------- web app (POST) */

function doPost(e) {
  let body;
  try {
    body = JSON.parse((e && e.postData && e.postData.contents) || '{}') || {};
  } catch (err) {
    return json_({ ok: false, problems: ['The request was not valid.'] });
  }
  try {
    const route = String(body.route || '');
    if (route === 'firstpassword') return json_(firstPassword_(body));
    if (route === 'login') return json_(login_(body));
    if (route === 'setpassword') return json_(setPassword_(body));
    const email = checkSessionToken_(body.token);
    if (route === 'me') return json_(myData_(email));
    if (route === 'signup') return json_(signUp_(email, body.profile || {}, body.programs));
    if (route === 'register') return json_(setRegistration_(email, body.registration || {}));
    if (route === 'addwork') return json_(addWork_(email, body.work || {}));
    if (route === 'removework') return json_(removeWork_(email, body.work_id));
    return json_({ ok: false, problems: ['Unknown route'] });
  } catch (err) {
    if (err && err.name === 'LoginError') return json_({ ok: false, login: true, problems: [err.message] });
    console.error(err);
    return json_({ ok: false, problems: ['Something went wrong. Please try again.'] });
  }
}

/* ---------------------------------------------------------------- sessions */

/**
 * A signed token "<payload>.<signature>". The payload holds the email and the end time.
 * `key` ties the session to the student's password (see sessionKey_), so a new password ends it.
 * Test sign-in links have no key.
 */
function makeSessionToken_(email, days, key) {
  const data = { e: normEmail_(email), x: Date.now() + (days || SESSION_DAYS) * 86400000 };
  if (key) data.k = key;
  return signed_(data);
}

function signed_(data) {
  const payload = Utilities.base64EncodeWebSafe(JSON.stringify(data));
  return payload + '.' + sign_(payload);
}

/** The data inside a signed token that has not ended, or null. */
function readSigned_(token) {
  const parts = String(token || '').split('.');
  if (parts.length !== 2 || !parts[0] || !parts[1] || !safeEqual_(sign_(parts[0]), parts[1])) return null;
  try {
    const data = JSON.parse(Utilities.newBlob(Utilities.base64DecodeWebSafe(parts[0])).getDataAsString());
    return data && Number(data.x) > Date.now() ? data : null;
  } catch (err) {
    return null;
  }
}

/** Returns the email inside a valid token. Throws a LoginError for anything else. */
function checkSessionToken_(token) {
  const parts = String(token || '').split('.');
  if (parts.length !== 2 || !parts[0] || !parts[1]) throw loginError_('Please sign in.');
  if (!safeEqual_(sign_(parts[0]), parts[1])) throw loginError_('Please sign in again.');
  let data = null;
  try {
    data = JSON.parse(Utilities.newBlob(Utilities.base64DecodeWebSafe(parts[0])).getDataAsString());
  } catch (err) {
    throw loginError_('Please sign in again.');
  }
  if (!data || typeof data.e !== 'string' || !(Number(data.x) > Date.now())) throw loginError_('Your session ended. Please sign in again.');
  const email = normEmail_(data.e);
  if (data.k) {
    const row = loginRow_(email);
    if (!row || sessionKey_(row.password_hash) !== data.k) throw loginError_('Your password changed. Please sign in again.');
  }
  return email;
}

function sign_(payload) {
  const bytes = Utilities.computeHmacSha256Signature(payload, sessionSecret_());
  return Utilities.base64EncodeWebSafe(bytes).replace(/=+$/, '');
}

/** The key that signs tokens. Made once and kept in Script Properties. Delete it to sign everyone out. */
function sessionSecret_() {
  return secret_('SESSION_SECRET');
}

/** A random key in Script Properties, made the first time it is needed. */
function secret_(name) {
  const props = PropertiesService.getScriptProperties();
  let secret = props.getProperty(name);
  if (secret) return secret;
  return withLock_(() => {
    secret = props.getProperty(name);
    if (!secret) {
      secret = Utilities.getUuid() + Utilities.getUuid();
      props.setProperty(name, secret);
    }
    return secret;
  });
}

function safeEqual_(a, b) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

function loginError_(message) {
  const err = new Error(message);
  err.name = 'LoginError';
  return err;
}

/** Menu: a sign-in link for one email, to test the pages or help a student. It works for 1 day. */
function makeTestSignInLink() {
  const ui = SpreadsheetApp.getUi();
  const answer = ui.prompt('Make a test sign-in link', 'Type the email to sign in as:', ui.ButtonSet.OK_CANCEL);
  if (answer.getSelectedButton() !== ui.Button.OK) return;
  let email;
  try {
    email = normEmail_(answer.getResponseText());
  } catch (err) {
    ui.alert('Please type a full email address, like student@college.example');
    return;
  }
  const link = siteUrl_() + 'me.html#session=' + encodeURIComponent(makeSessionToken_(email, 1));
  log_('faculty menu', 'test sign-in link', email);
  const style = 'font-family:Arial,sans-serif;font-size:14px';
  const html = HtmlService.createHtmlOutput(
    `<p style="${style}">This link signs in as <b>${escapeHtml_(email)}</b> for 1 day. Do not share it.</p>` +
    `<p style="${style}"><a href="${escapeHtml_(link)}" target="_blank" rel="noopener">Open My events</a></p>` +
    `<textarea readonly style="width:100%;height:80px" onclick="this.select()">${escapeHtml_(link)}</textarea>`)
    .setWidth(480).setHeight(230);
  ui.showModalDialog(html, 'Test sign-in link');
}

/** The website address, always with a / at the end. */
function siteUrl_() {
  return (PropertiesService.getScriptProperties().getProperty('SITE_URL') || DEFAULT_SITE_URL).replace(/\/?$/, '/');
}

function escapeHtml_(value) {
  return String(value).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
}

/* ---------------------------------------------------------------- sign-up */

/**
 * Saves the Join form. `programs` is optional: [{ event_id, status }], one for each program the student
 * told us about. Everything is checked first, so a wrong form saves nothing.
 */
function signUp_(email, input, programs) {
  if (!emailAllowed_(email)) return { ok: false, problems: ['Please sign up with your university or college email.'] };
  const cleaned = cleanProfile_(input);
  const chosen = (Array.isArray(programs) ? programs : []).slice(0, 10).map((p) => cleanRegistration_(p || {}));
  const problems = chosen.reduce((all, c) => all.concat(c.problems), cleaned.problems);
  if (problems.length) return { ok: false, problems: problems };
  const saved = saveProfile_(email, cleaned.profile);
  chosen.forEach((c) => saveRegistration_(email, c));
  return saved;
}

function saveProfile_(email, profile) {
  return withLock_(() => {
    const table = table_('Students');
    const index = findRowIndex_(table, (r) => r.email.toLowerCase() === email);
    const old = index === -1 ? null : recordAt_(table, index);
    const fresh = { level: 'Explorer', mentor_email: '', joined_on: today_() };
    // Students can change their profile, never their level, mentor or join date.
    const record = Object.assign({}, old || fresh, profile, { email: email });
    if (record.year) record.year = Number(record.year);
    saveRecord_(table, index, record);
    log_(email, old ? 'update profile' : 'sign up', record.tracks);
    return { ok: true, created: !old, student: studentView_(record) };
  });
}

/**
 * Cleans the sign-up form. Returns { profile, problems } with problems in simple English.
 * The Join form asks only for name, roll number, mobile number, GitHub and consent. The other columns are optional:
 * one that the form does not send is left out here, so the sheet keeps its old value.
 */
function cleanProfile_(input) {
  const problems = [];
  const text = (v, max) => String(v === undefined || v === null ? '' : v).replace(/\s+/g, ' ').trim().slice(0, max);
  const has = (key) => input[key] !== undefined && input[key] !== null;
  const profile = {
    name: text(input.name, 80),
    roll_no: text(input.roll_no, 20).toUpperCase(),
    consent: input.consent === true || input.consent === 'yes' ? 'yes' : 'no',
  };
  if (profile.name.length < 2) problems.push('Type your full name.');
  if (!/^[A-Z0-9][A-Z0-9/-]{2,19}$/.test(profile.roll_no)) problems.push('Type your roll number. Use letters, numbers, / or -.');
  profile.phone = phoneFrom_(input.phone);
  if (!profile.phone) problems.push('Type your mobile number: 10 digits, or + and the country code. If you do not see the box for it, refresh the page.');
  if (has('branch')) profile.branch = text(input.branch, 40);
  if (has('year') && input.year !== '') {
    profile.year = Number(input.year);
    if (!(Number.isInteger(profile.year) && profile.year >= 1 && profile.year <= 5)) problems.push('Pick your year: 1 to 5.');
  }
  if (has('tracks')) {
    const tracksIn = (Array.isArray(input.tracks) ? input.tracks : String(input.tracks).split(',')).map((t) => String(t).trim());
    profile.tracks = TRACKS.filter((t) => tracksIn.indexOf(t) !== -1).join(', ');
  }
  Object.keys(USERNAME_RULES).filter(has).forEach((site) => {
    const name = usernameFrom_(input[site]);
    if (name && !USERNAME_RULES[site].test(name)) problems.push(`Check your ${site} username.`);
    profile[site] = name;
  });
  if (profile.consent !== 'yes') problems.push('Tick the box to let your mentors see your progress.');
  return { profile: profile, problems: problems };
}

/**
 * Digits only, or "" when the number is not valid. Indian numbers become 10 digits, so "+91 98765 43210" and
 * "098765 43210" are the same. Numbers from other countries need + and the country code.
 */
function phoneFrom_(value) {
  const raw = String(value === undefined || value === null ? '' : value).trim();
  if (!/^\+?[0-9 ().-]{8,25}$/.test(raw)) return '';
  const digits = raw.replace(/[^0-9]/g, '');
  const indian = digits.replace(/^(0|91)(?=[0-9]{10}$)/, '');
  if (/^[6-9][0-9]{9}$/.test(indian)) return indian;
  return raw.charAt(0) === '+' && !/^\+\s*91/.test(raw) && /^[1-9][0-9]{10,14}$/.test(digits) ? digits : '';
}

/** "https://github.com/asha" and "@asha" both become "asha". */
function usernameFrom_(value) {
  let v = String(value === undefined || value === null ? '' : value).trim();
  if (/^https?:\/\//i.test(v)) {
    const parts = v.replace(/[?#].*$/, '').split('/').filter(String);
    v = parts.length > 2 ? parts[parts.length - 1] : '';
  }
  return v.replace(/^@/, '').slice(0, 40);
}

/** Script Property STUDENT_EMAIL_DOMAINS, for example "university.edu". It can hold more than one, with commas. */
function studentDomains_() {
  const raw = PropertiesService.getScriptProperties().getProperty('STUDENT_EMAIL_DOMAINS') || '';
  return raw.split(',').map((d) => d.trim().toLowerCase().replace(/^@/, '')).filter(String);
}

/** An empty list means any email can use a test link. Password emails need the list (see Login.gs). */
function emailAllowed_(email) {
  const domains = studentDomains_();
  return !domains.length || domains.some((d) => email.endsWith('@' + d));
}

function studentView_(r) {
  return {
    email: r.email,
    name: r.name,
    roll_no: r.roll_no,
    branch: r.branch,
    year: Number(r.year) || null,
    tracks: String(r.tracks || '').split(',').map((t) => t.trim()).filter(String),
    phone: String(r.phone || '').length > 10 ? '+' + r.phone : r.phone || '',
    github: r.github || '',
    codeforces: r.codeforces || '',
    kaggle: r.kaggle || '',
    leetcode: r.leetcode || '',
    mentor_email: r.mentor_email || '',
    level: r.level || 'Explorer',
    joined_on: r.joined_on || '',
  };
}

/* ---------------------------------------------------------------- registration tracker */

/** Sets one event's status for the student: interested, registered, applied, selected, not selected or withdrawn. */
function setRegistration_(email, input) {
  const cleaned = cleanRegistration_(input);
  return cleaned.problems.length ? { ok: false, problems: cleaned.problems } : saveRegistration_(email, cleaned);
}

/** Checks one event and status. proof is null when the form did not send a proof link. */
function cleanRegistration_(input) {
  const eventId = String(input.event_id || '').trim();
  const status = String(input.status || '').trim().toLowerCase();
  const hasProof = Object.prototype.hasOwnProperty.call(input, 'proof_link');
  const proof = String(input.proof_link || '').trim();
  const problems = [];
  const event = calendarEvents_()[eventId];
  if (!event) problems.push('This event is not on the calendar.');
  if (CHOICES.Registrations.status.indexOf(status) === -1) problems.push('Pick a status from the list.');
  if (proof && (!/^https:\/\/\S+$/.test(proof) || proof.length > MAX_TEXT)) problems.push('The proof link must start with https://');
  return { event: event, eventId: eventId, status: status, proof: hasProof ? proof : null, problems: problems };
}

function saveRegistration_(email, cleaned) {
  const event = cleaned.event;
  const eventId = cleaned.eventId;
  const status = cleaned.status;
  return withLock_(() => {
    const students = table_('Students');
    const si = findRowIndex_(students, (r) => r.email.toLowerCase() === email);
    if (si === -1) return { ok: false, signup: true, problems: ['Please sign up first.'] };
    const table = table_('Registrations');
    const index = findRowIndex_(table, (r) => r.email.toLowerCase() === email && r.event_id === eventId);
    const old = index === -1 ? null : recordAt_(table, index);
    const base = old || { reg_id: regId_(eventId, recordAt_(students, si).roll_no), team_id: '', proof_link: '' };
    const record = Object.assign({}, base, {
      email: email,
      event_id: eventId,
      status: status,
      proof_link: cleaned.proof === null ? base.proof_link : cleaned.proof,
      updated_on: today_(),
    });
    saveRecord_(table, index, record);
    log_(email, 'tracker', `${eventId}: ${old ? old.status + ' to ' : ''}${status}`);
    return { ok: true, registration: registrationView_(record, event) };
  });
}

/** "gsoc" and roll number "22CS041" make "gsoc-22cs041". */
function regId_(eventId, rollNo) {
  const roll = String(rollNo || '').toLowerCase().replace(/[^a-z0-9]/g, '');
  return `${eventId}-${roll || Utilities.getUuid().slice(0, 8)}`;
}

/** The student's profile, tracked events and work. The page adds dates from the public calendar. */
function myData_(email) {
  const students = table_('Students');
  const si = findRowIndex_(students, (r) => r.email.toLowerCase() === email);
  if (si === -1) return { ok: true, email: email, signed_up: false, registrations: [] };
  const events = calendarEvents_();
  const regs = table_('Registrations');
  const mine = [];
  for (let i = 0; i < regs.rows.length; i += 1) {
    const r = recordAt_(regs, i);
    if (r.email.toLowerCase() === email) mine.push(registrationView_(r, events[r.event_id]));
  }
  return { ok: true, email: email, signed_up: true, student: studentView_(recordAt_(students, si)), registrations: mine, work: myWork_(email, events) };
}

function registrationView_(r, event) {
  return {
    reg_id: r.reg_id,
    event_id: r.event_id,
    event_name: event ? event.name : r.event_id,
    track: event ? event.track : '',
    status: r.status,
    proof_link: r.proof_link || '',
    team_id: r.team_id || '',
    updated_on: r.updated_on || '',
  };
}

/** Events that are on the public calendar, by event_id. */
function calendarEvents_() {
  const out = {};
  eventsPayloadCached_().events.forEach((e) => { out[e.event_id] = e; });
  return out;
}

/* ---------------------------------------------------------------- sheet helpers */

function table_(name) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sheet = ss.getSheetByName(name);
  if (!sheet) throw new Error(`The ${name} tab is missing. Run "Set up tabs".`);
  const headers = headerRow_(sheet);
  const last = sheet.getLastRow();
  const rows = last > 1 ? sheet.getRange(2, 1, last - 1, headers.length).getValues() : [];
  return { name: name, sheet: sheet, headers: headers, rows: rows, tz: ss.getSpreadsheetTimeZone() };
}

/** One row as an object of text values. Dates become YYYY-MM-DD. */
function recordAt_(table, i) {
  const out = {};
  table.headers.forEach((h, c) => {
    const v = table.rows[i][c];
    out[h] = v instanceof Date ? Utilities.formatDate(v, table.tz, 'yyyy-MM-dd') : String(v === undefined || v === null ? '' : v).trim();
  });
  return out;
}

function findRowIndex_(table, match) {
  for (let i = 0; i < table.rows.length; i += 1) {
    if (match(recordAt_(table, i))) return i;
  }
  return -1;
}

/** Writes a record to its row, or adds a new row when index is -1. */
function saveRecord_(table, index, record) {
  const dates = DATE_COLUMNS[table.name] || [];
  const values = table.headers.map((h) => {
    const v = record[h] === undefined || record[h] === null ? '' : record[h];
    if (dates.indexOf(h) !== -1 && v) return toDate_(String(v));
    if (typeof v === 'number') return v;
    return safeCell_(v);
  });
  // appendRow drops the column formats, so a new row goes in by its row number and sets them first.
  const row = index === -1 ? table.sheet.getLastRow() + 1 : index + 2;
  if (row > table.sheet.getMaxRows()) table.sheet.insertRowsAfter(table.sheet.getMaxRows(), 1);
  const texts = TEXT_COLUMNS[table.name] || [];
  table.headers.forEach((h, c) => {
    const format = dates.indexOf(h) !== -1 ? 'yyyy-mm-dd' : texts.indexOf(h) !== -1 ? '@' : '';
    if (format) table.sheet.getRange(row, c + 1).setNumberFormat(format);
  });
  table.sheet.getRange(row, 1, 1, values.length).setValues([values]);
}

function withLock_(fn) {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(15000)) throw new Error('The portal is busy. Please try again.');
  try {
    return fn();
  } finally {
    lock.releaseLock();
  }
}

function log_(user, action, details) {
  const sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName('Log');
  if (sheet) sheet.appendRow([new Date(), safeCell_(user), safeCell_(action), safeCell_(String(details || '').slice(0, MAX_TEXT))]);
}

function today_() {
  return Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd');
}

/** Emails are compared in lowercase. A bad email means the token or input was not valid. */
function normEmail_(value) {
  const email = String(value || '').trim().toLowerCase();
  if (email.length > 120 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw loginError_('Please sign in again.');
  return email;
}
