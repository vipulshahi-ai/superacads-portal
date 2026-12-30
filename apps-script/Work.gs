/**
 * SuperAcads portal: students' work and recognitions, and the Progress tab for mentors.
 *
 * Web routes (called from doPost in Portal.gs):
 *   route "addwork"     the student adds one piece of work or one recognition, with a link
 *   route "removework"  the student removes a row that nobody has checked yet
 *
 * checkGitHubWork() runs once a day. It looks up each student's GitHub username and adds their
 * merged pull requests to the Work tab. It reads only public pull requests, and it skips pull
 * requests in the student's own repositories.
 *
 * checked_by in the Work tab: empty = waiting for a mentor, auto = found on GitHub,
 * mentor = a mentor checked it, not accepted = a mentor did not accept it.
 */

const RECOGNITION_TYPES = ['certificate', 'award'];
const MAX_WAITING_WORK = 30;

const GITHUB_SEARCH_URL = 'https://api.github.com/search/issues';
const GITHUB_DAYS_BACK = 90;
const GITHUB_BATCH = 5; // usernames in one search
const GITHUB_MAX_PAGES = 3;
const GITHUB_CURSOR = 'GITHUB_CURSOR';
const RUN_LIMIT_MS = 4.5 * 60000; // Google stops a script after 6 minutes

/* ---------------------------------------------------------------- web app routes */

function addWork_(email, input) {
  const type = String(input.type || '').trim();
  const title = String(input.title || '').replace(/\s+/g, ' ').trim().slice(0, 120);
  const eventId = String(input.event_id || '').trim();
  const link = String(input.link || '').trim();
  const date = String(input.date || '').trim() || today_();
  const events = calendarEvents_();
  const problems = [];
  if (CHOICES.Work.type.indexOf(type) === -1) problems.push('Pick a type from the list.');
  if (title.length < 3) problems.push('Type a short title.');
  if (eventId && !events[eventId]) problems.push('This event is not on the calendar.');
  if (!/^https:\/\/\S+$/.test(link) || link.length > MAX_TEXT) problems.push('Add a link that starts with https://');
  else if (type === 'PR' && !prKey_(link)) problems.push('Paste the link of the pull request, like https://github.com/owner/project/pull/12');
  if (!isDay_(date) || date > today_()) problems.push('Pick a date. It cannot be in the future.');
  if (problems.length) return { ok: false, problems: problems };

  return withLock_(() => {
    const students = table_('Students');
    if (findRowIndex_(students, (r) => r.email.toLowerCase() === email) === -1) {
      return { ok: false, signup: true, problems: ['Please sign up first.'] };
    }
    const table = table_('Work');
    const mine = workRows_(table).filter((r) => r.email.toLowerCase() === email);
    if (mine.some((r) => linkKey_(r.link) === linkKey_(link))) return { ok: false, problems: ['You already added this link.'] };
    if (mine.filter((r) => !r.checked_by).length >= MAX_WAITING_WORK) {
      return { ok: false, problems: ['Many of your items still wait for a mentor. Please add more after they are checked.'] };
    }
    const record = { work_id: workId_(), email: email, event_id: eventId, type: type, title: title, link: link, checked_by: '', points: '', date: date };
    saveRecord_(table, -1, record);
    log_(email, 'add work', `${type}: ${link}`);
    return { ok: true, work: workView_(record, events) };
  });
}

/** Students can remove their own rows only while nobody has checked them. */
function removeWork_(email, workId) {
  return withLock_(() => {
    const table = table_('Work');
    const index = findRowIndex_(table, (r) => r.work_id && r.work_id === String(workId || '') && r.email.toLowerCase() === email);
    if (index === -1) return { ok: false, problems: ['We could not find this item.'] };
    const record = recordAt_(table, index);
    if (record.checked_by) return { ok: false, problems: ['This item is already checked. Ask your mentor to change it.'] };
    table.sheet.deleteRow(index + 2);
    log_(email, 'remove work', `${record.type}: ${record.link}`);
    return { ok: true };
  });
}

/** The student's own work, newest first. */
function myWork_(email, events) {
  return workRows_(table_('Work'))
    .filter((r) => r.email.toLowerCase() === email)
    .map((r) => workView_(r, events))
    .sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));
}

function workView_(r, events) {
  return {
    work_id: r.work_id,
    event_id: r.event_id,
    event_name: r.event_id ? (events[r.event_id] ? events[r.event_id].name : r.event_id) : '',
    type: r.type,
    title: r.title || r.link,
    link: r.link,
    checked_by: r.checked_by,
    date: r.date,
  };
}

function workRows_(table) {
  return table.rows.map((row, i) => recordAt_(table, i)).filter((r) => r.email);
}

function workId_() {
  return 'w-' + Utilities.getUuid().slice(0, 13);
}

function isDay_(text) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text);
  if (!m) return false;
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  return d.toISOString().slice(0, 10) === text;
}

/** "owner/project/12" for a GitHub pull request link, or "". */
function prKey_(link) {
  const m = /^https:\/\/github\.com\/([\w.-]+)\/([\w.-]+)\/pull\/(\d+)(?:[/?#].*)?$/i.exec(String(link));
  return m ? `${m[1]}/${m[2]}/${m[3]}`.toLowerCase() : '';
}

/** Two links to the same page give the same key. */
function linkKey_(link) {
  return prKey_(link) || String(link).replace(/#.*$/, '').replace(/\/+$/, '');
}

/* ---------------------------------------------------------------- daily GitHub check */

/** Menu: runs checkGitHubWork every morning. Safe to click again: there is only ever one daily run. */
function turnOnDailyCheck() {
  ScriptApp.getProjectTriggers()
    .filter((t) => t.getHandlerFunction() === 'checkGitHubWork')
    .forEach((t) => ScriptApp.deleteTrigger(t));
  ScriptApp.newTrigger('checkGitHubWork').timeBased().everyDays(1).atHour(5).create();
  notify_('The daily GitHub check is on. It runs between 5 and 6 in the morning.');
}

/** Menu: runs the check now and shows the result. */
function checkGitHubNow() {
  const result = checkGitHubWork();
  notify_(`Looked up ${result.checked} of ${result.students} students with a GitHub username. `
    + `Added ${result.added} merged pull requests.${result.stopped ? ' ' + result.stopped : ''}`);
}

/**
 * Adds each student's merged pull requests from the last 90 days. Running it again adds nothing twice.
 * If GitHub or the time limit stops it, the next run starts with the students who are left.
 */
function checkGitHubWork() {
  const started = Date.now();
  const props = PropertiesService.getScriptProperties();
  const token = props.getProperty('GITHUB_TOKEN');
  const students = githubStudents_();
  const result = { students: students.length, checked: 0, added: 0, stopped: '' };
  if (!students.length) return result;

  // Start after the student where the last run stopped.
  const cursor = props.getProperty(GITHUB_CURSOR) || '';
  const from = Math.max(0, students.findIndex((s) => s.login > cursor));
  const queue = students.slice(from).concat(students.slice(0, from));
  const since = Utilities.formatDate(new Date(started - GITHUB_DAYS_BACK * 86400000), Session.getScriptTimeZone(), 'yyyy-MM-dd');

  for (let i = 0; i < queue.length; i += GITHUB_BATCH) {
    if (Date.now() - started > RUN_LIMIT_MS) {
      result.stopped = 'Time ran out. The next run continues with the other students.';
      break;
    }
    const batch = queue.slice(i, i + GITHUB_BATCH);
    const found = searchMergedPrs_(batch.map((s) => s.login), since, token);
    if (!found) {
      result.stopped = 'GitHub asked us to wait. The next run continues with the other students.';
      break;
    }
    result.added += saveMergedPrs_(batch, found);
    result.checked += batch.length;
    props.setProperty(GITHUB_CURSOR, batch[batch.length - 1].login);
  }
  log_('daily check', 'github', `${result.checked} of ${result.students} students, ${result.added} new. ${result.stopped}`);
  return result;
}

/** Students with a GitHub username, sorted by it. A username that two students use is left out. */
function githubStudents_() {
  const byLogin = {};
  const table = table_('Students');
  table.rows.forEach((row, i) => {
    const r = recordAt_(table, i);
    const login = r.github.toLowerCase();
    if (!r.email || !USERNAME_RULES.github.test(login)) return;
    (byLogin[login] = byLogin[login] || []).push(r.email.toLowerCase());
  });
  return Object.keys(byLogin).sort().filter((login) => {
    if (byLogin[login].length === 1) return true;
    log_('daily check', 'same github username', `${login}: ${byLogin[login].join(', ')}`);
    return false;
  }).map((login) => ({ login: login, email: byLogin[login][0] }));
}

/** Merged public pull requests by these usernames, or null when GitHub does not answer the search. */
function searchMergedPrs_(logins, since, token) {
  const query = ['type:pr', 'is:merged', 'is:public', 'merged:>=' + since].concat(logins.map((l) => 'author:' + l)).join(' ');
  const headers = { Accept: 'application/vnd.github+json' };
  if (token) headers.Authorization = 'Bearer ' + token;
  const out = [];
  for (let page = 1; page <= GITHUB_MAX_PAGES; page += 1) {
    // GitHub allows 30 searches a minute with a token, and 10 without one.
    Utilities.sleep(token ? 2100 : 6500);
    const response = UrlFetchApp.fetch(`${GITHUB_SEARCH_URL}?per_page=100&page=${page}&q=${encodeURIComponent(query)}`,
      { headers: headers, muteHttpExceptions: true });
    const code = response.getResponseCode();
    if (code === 422) return out; // none of these usernames exist
    if (code !== 200) {
      console.error(`GitHub search answered HTTP ${code}`);
      return null;
    }
    const items = JSON.parse(response.getContentText()).items || [];
    items.forEach((item) => {
      const key = prKey_(item.html_url);
      const mergedAt = item.pull_request && item.pull_request.merged_at;
      if (!key || !mergedAt || !item.user) return;
      const login = String(item.user.login).toLowerCase();
      if (key.split('/')[0] === login) return; // their own repository
      out.push({ login: login, link: item.html_url, title: `${key.split('/')[1]}: ${item.title}`.slice(0, 120), merged_at: mergedAt });
    });
    if (items.length < 100) break;
  }
  return out;
}

/** Adds new pull requests. A row the student typed for the same pull request becomes "auto". */
function saveMergedPrs_(batch, found) {
  if (!found.length) return 0;
  const emails = {};
  batch.forEach((s) => { emails[s.login] = s.email; });
  return withLock_(() => {
    const table = table_('Work');
    const known = {};
    table.rows.forEach((row, i) => {
      const r = recordAt_(table, i);
      if (r.email && r.link) known[r.email.toLowerCase() + ' ' + linkKey_(r.link)] = i;
    });
    let added = 0;
    found.forEach((pr) => {
      const email = emails[pr.login];
      if (!email) return;
      const id = email + ' ' + linkKey_(pr.link);
      if (known[id] !== undefined) {
        const old = known[id] === -1 ? null : recordAt_(table, known[id]);
        if (old && !old.checked_by) saveRecord_(table, known[id], Object.assign(old, { checked_by: 'auto', type: 'PR' }));
        known[id] = -1;
        return;
      }
      saveRecord_(table, -1, {
        work_id: workId_(), email: email, event_id: '', type: 'PR', title: pr.title, link: pr.link, checked_by: 'auto', points: '',
        date: Utilities.formatDate(new Date(pr.merged_at), Session.getScriptTimeZone(), 'yyyy-MM-dd'),
      });
      known[id] = -1;
      added += 1;
    });
    return added;
  });
}

/* ---------------------------------------------------------------- Progress tab */

/**
 * The Progress tab has one row per student: where they are, and what we can prove.
 * Formulas fill it, so it is rebuilt each time "Set up tabs" runs.
 */
function addProgressTab_(ss) {
  const sheet = ss.getSheetByName('Progress') || ss.insertSheet('Progress');
  const range = (tab, header) => {
    const c = columnLetter_(headerRow_(ss.getSheetByName(tab)).indexOf(header) + 1);
    return `${tab}!$${c}$2:$${c}`;
  };
  const regEmail = range('Registrations', 'email');
  const regStatus = range('Registrations', 'status');
  const workEmail = range('Work', 'email');
  const workType = range('Work', 'type');
  const workCheck = range('Work', 'checked_by');
  const perStudent = (formula) => `=ARRAYFORMULA(IF($A2:$A="",,${formula}))`;
  const student = (header) => perStudent(`IFERROR(VLOOKUP($A2:$A, {${range('Students', 'email')}, ${range('Students', header)}}, 2, FALSE), "")`);
  const regs = (statuses) => statuses.map((s) => `COUNTIFS(${regEmail}, $A2:$A, ${regStatus}, "${s}")`).join('+');
  // Only checked work counts: found on GitHub (auto) or checked by a mentor.
  const work = (types) => types.map((t) => ['auto', 'mentor']
    .map((by) => `COUNTIFS(${workEmail}, $A2:$A, ${workType}, "${t}", ${workCheck}, "${by}")`).join('+')).join('+');
  const otherWork = CHOICES.Work.type.filter((t) => t !== 'PR' && RECOGNITION_TYPES.indexOf(t) === -1);
  const dates = `{${regEmail}, ${range('Registrations', 'updated_on')}; ${workEmail}, ${range('Work', 'date')}}`;

  const columns = [
    ['email', `=IFERROR(SORT(FILTER(${range('Students', 'email')}, ${range('Students', 'email')}<>"")), "")`],
    ['name', student('name')],
    ['roll_no', student('roll_no')],
    ['year', student('year')],
    ['mentor_email', student('mentor_email')],
    ['step', perStudent('IF($I2:$I+$L2:$L>0, "4 Recognised", IF($J2:$J+$K2:$K>0, "3 Working", IF($H2:$H>0, "2 Registered", IF($G2:$G>0, "1 Interested", "0 Not started"))))')],
    ['events_tracked', perStudent(`COUNTIF(${regEmail}, $A2:$A)`)],
    ['events_registered', perStudent(regs(['registered', 'applied', 'selected', 'not selected']))],
    ['selected', perStudent(regs(['selected']))],
    ['merged_prs', perStudent(work(['PR']))],
    ['other_work', perStudent(work(otherWork))],
    ['recognitions', perStudent(work(RECOGNITION_TYPES))],
    ['waiting_for_mentor', perStudent(`COUNTIFS(${workEmail}, $A2:$A, ${workCheck}, "")`)],
    ['last_activity', perStudent(`IFERROR(VLOOKUP($A2:$A, SORT(${dates}, 2, FALSE), 2, FALSE), "")`)],
  ];
  sheet.clearContents();
  sheet.getRange(1, 1, 1, columns.length).setValues([columns.map((c) => c[0])]).setFontWeight('bold').setBackground('#eef0f3');
  sheet.setFrozenRows(1);
  columns.forEach((c, i) => { sheet.getRange(`${columnLetter_(i + 1)}2`).setFormula(c[1]); });
  sheet.getRange(2, columns.length, Math.max(sheet.getMaxRows() - 1, 1), 1).setNumberFormat('yyyy-mm-dd');
  sheet.getRange(1, 1).setNote('Made by "Set up tabs". One row per student. Do not type here. "selected" is what the student told us: check the proof_link in Registrations.');
}

/**
 * The Programs tab answers "who registered and who got selected": one row per student and program,
 * in the same order as the Registrations tab. Formulas fill it, so it is rebuilt each time "Set up tabs" runs.
 */
function addProgramsTab_(ss) {
  const sheet = ss.getSheetByName('Programs') || ss.insertSheet('Programs');
  const range = (tab, header) => {
    const c = columnLetter_(headerRow_(ss.getSheetByName(tab)).indexOf(header) + 1);
    return `${tab}!$${c}$2:$${c}`;
  };
  const email = range('Registrations', 'email');
  const perRow = (formula) => `=ARRAYFORMULA(IF(${email}="",,${formula}))`;
  const look = (key, tab, id, header) => perRow(`IFERROR(VLOOKUP(${key}, {${range(tab, id)}, ${range(tab, header)}}, 2, FALSE), "")`);
  const student = (header) => look(email, 'Students', 'email', header);
  const prs = ['auto', 'mentor']
    .map((by) => `COUNTIFS(${range('Work', 'email')}, ${email}, ${range('Work', 'type')}, "PR", ${range('Work', 'checked_by')}, "${by}")`).join('+');
  const columns = [
    ['name', student('name')],
    ['roll_no', student('roll_no')],
    ['program', look(range('Registrations', 'event_id'), 'Events', 'event_id', 'name')],
    ['status', perRow(range('Registrations', 'status'))],
    ['updated_on', perRow(range('Registrations', 'updated_on'))],
    ['proof_link', perRow(range('Registrations', 'proof_link'))],
    ['github', student('github')],
    ['merged_prs', perRow(prs)],
    ['email', perRow(email)],
    ['phone', student('phone')],
  ];
  sheet.clearContents();
  sheet.getRange(1, 1, 1, columns.length).setValues([columns.map((c) => c[0])]).setFontWeight('bold').setBackground('#eef0f3');
  sheet.setFrozenRows(1);
  columns.forEach((c, i) => { sheet.getRange(`${columnLetter_(i + 1)}2`).setFormula(c[1]); });
  const dates = columns.findIndex((c) => c[0] === 'updated_on') + 1;
  sheet.getRange(2, dates, Math.max(sheet.getMaxRows() - 1, 1), 1).setNumberFormat('yyyy-mm-dd');
  sheet.getRange(1, 1).setNote('Made by "Set up tabs". One row per student and program. Do not type here. The status is what the student told us. merged_prs counts all their merged pull requests, not only this program.');
}
