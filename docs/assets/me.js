// My events: the registration tracker. Each event moves through
// Interested, Registered, Applied, then Selected or Not selected.

import { buildTimeline, formatDate, formatRange, todayIST } from './deadlines.js';
import { el, loadConfig, loadData } from './data.js';
import { STATUS_LABELS, callApi, getSession, signOut, takeSessionFromLink } from './api.js';
import { renderSignIn } from './signin.js';

const FINAL = new Set(['selected', 'not selected', 'withdrawn']);
const state = { config: null, data: null, me: null, today: todayIST() };
const box = () => document.getElementById('me');

function fail(message) {
  box().replaceChildren(el('p', { className: 'notice error', role: 'alert' }, message));
}

/** The next open or upcoming date of each event, from the public calendar. */
function nextStages() {
  const next = new Map();
  for (const row of buildTimeline(state.data, state.today)) {
    if (!next.has(row.event.event_id)) next.set(row.event.event_id, row);
  }
  return next;
}

function statusSelect(value) {
  return el('select', { 'aria-label': 'Status' },
    Object.entries(STATUS_LABELS).map(([key, label]) => el('option', { value: key, selected: key === value }, label)));
}

function chipFor(row) {
  if (!row) return el('span', { className: 'chip tone-grey' }, 'No dates yet');
  return el('span', { className: `chip tone-${row.status.tone}${row.status.expected ? ' expected' : ''}` }, row.status.text);
}

function onLoginError(answer) {
  renderSignIn(box(), { message: answer.problems?.[0] });
}

function trackedRow(reg, next) {
  const status = statusSelect(reg.status);
  const proof = el('input', {
    type: 'url', maxlength: 300, value: reg.proof_link || '', 'aria-label': 'Proof link',
    placeholder: 'Proof link, https://… (you can skip it)',
  });
  const note = el('span', { className: 'row-note', 'aria-live': 'polite' }, reg.updated_on ? `Updated ${formatDate(reg.updated_on)}` : '');
  const save = el('button', { type: 'submit', className: 'button small' }, 'Save');
  const form = el('form', { className: 'tracker-form', novalidate: true }, status, proof, save, note);
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    save.disabled = true;
    note.textContent = 'Saving…';
    note.classList.remove('bad');
    const answer = await callApi(state.config, 'register', {
      registration: { event_id: reg.event_id, status: status.value, proof_link: proof.value.trim() },
    });
    save.disabled = false;
    if (answer.login) return onLoginError(answer);
    note.textContent = answer.ok ? 'Saved.' : (answer.problems || ['Please try again.']).join(' ');
    note.classList.toggle('bad', !answer.ok);
    return undefined;
  });
  const row = next.get(reg.event_id);
  return el('li', { className: `row tracked${FINAL.has(reg.status) ? ' done' : ''}` },
    el('div', { className: 'row-when' }, chipFor(row)),
    el('div', { className: 'row-what' },
      el('div', { className: 'row-title' },
        el('a', { href: `event.html?id=${encodeURIComponent(reg.event_id)}`, className: 'event-name' }, reg.event_name)),
      row ? el('div', { className: 'row-meta' },
        el('span', { className: 'stage-label' }, row.stage.label || row.stage.stage),
        el('span', { className: 'dates' }, formatRange(row.stage.opens_on, row.stage.closes_on))) : null,
      form));
}

function addForm(tracked) {
  const wanted = new URLSearchParams(location.search).get('add') || '';
  const events = (state.data.events || [])
    .filter((e) => e.status !== 'hidden' && !tracked.has(e.event_id))
    .sort((a, b) => a.name.localeCompare(b.name));
  if (!events.length) return null;
  const select = el('select', { 'aria-label': 'Event' },
    el('option', { value: '' }, 'Pick an event'),
    events.map((e) => el('option', { value: e.event_id, selected: e.event_id === wanted }, e.name)));
  const status = statusSelect('interested');
  const note = el('span', { className: 'row-note', 'aria-live': 'polite' });
  const add = el('button', { type: 'submit', className: 'button small' }, 'Track');
  const form = el('form', { className: 'panel add-form', novalidate: true },
    el('h2', {}, 'Track an event'),
    el('div', { className: 'tracker-form' }, select, status, add, note));
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (!select.value) {
      note.textContent = 'Pick an event first.';
      return undefined;
    }
    add.disabled = true;
    note.textContent = 'Saving…';
    const answer = await callApi(state.config, 'register', { registration: { event_id: select.value, status: status.value } });
    add.disabled = false;
    if (answer.login) return onLoginError(answer);
    if (!answer.ok) {
      note.textContent = (answer.problems || ['Please try again.']).join(' ');
      return undefined;
    }
    history.replaceState(null, '', location.pathname);
    return refresh();
  });
  return form;
}

function render() {
  const { student, registrations } = state.me;
  const next = nextStages();
  const tracked = new Set(registrations.map((r) => r.event_id));
  const sortDate = (r) => next.get(r.event_id)?.status.sortDate || '9999-12-31';
  const regs = [...registrations].sort((a, b) =>
    (FINAL.has(a.status) - FINAL.has(b.status)) || sortDate(a).localeCompare(sortDate(b)));
  const firstName = String(student.name || '').split(' ')[0] || 'there';

  box().replaceChildren(
    el('section', { className: 'intro' },
      el('h1', {}, `Hi, ${firstName}`),
      el('p', { className: 'meta' },
        `Level: ${student.level}. `,
        student.mentor_email ? `Mentor: ${student.mentor_email}. ` : 'Your mentor comes soon. ',
        el('a', { href: 'join.html' }, 'Edit my profile'), ' · ',
        el('button', { type: 'button', className: 'link', onclick: signOut }, 'Sign out'))),
    addForm(tracked),
    el('h2', { className: 'month' }, `My events (${regs.length})`),
    el('p', { className: 'hint' }, 'Move each event along: Interested, Registered, Applied, then Selected or Not selected. Add a proof link when you have one.'),
    regs.length
      ? el('ul', { className: 'rows' }, regs.map((r) => trackedRow(r, next)))
      : el('p', { className: 'empty' }, 'You track no events yet. Pick one above, or open an event on the calendar.'));
}

async function refresh() {
  const me = await callApi(state.config, 'me');
  if (!me.ok) {
    if (me.login) return onLoginError(me);
    return fail((me.problems || ['Please try again.']).join(' '));
  }
  if (!me.signed_up) {
    return box().replaceChildren(el('section', { className: 'panel' },
      el('h1', {}, 'Join SuperAcads first'),
      el('p', {}, 'Tell us a little about you. It takes 2 minutes.'),
      el('p', {}, el('a', { href: 'join.html', className: 'button' }, 'Join SuperAcads'))));
  }
  state.me = me;
  return render();
}

async function main() {
  takeSessionFromLink();
  if (!getSession()) return renderSignIn(box());
  state.config = await loadConfig();
  try {
    state.data = await loadData(state.config);
  } catch {
    return fail('The calendar could not load. Please refresh the page.');
  }
  return refresh();
}

main();
