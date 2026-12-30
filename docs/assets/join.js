// Join page: the student's sign-up form, and later the place to edit the profile.

import { el, loadConfig, loadData, meanings } from './data.js';
import { STATUS_LABELS, STATUS_MEANINGS, callApi, getSession, signOut, takeSessionFromLink } from './api.js';
import { renderSignIn } from './signin.js';

// portal-config.json can change this list with "join_programs".
const DEFAULT_PROGRAMS = ['swoc', 'woc6'];

const box = () => document.getElementById('join');

function field(label, input, hint) {
  return el('label', { className: 'field' },
    el('span', { className: 'field-label' }, label),
    input,
    hint ? el('span', { className: 'hint' }, hint) : null);
}

function problemsBox(problems) {
  return el('div', { className: 'notice error', role: 'alert' },
    el('p', {}, 'Please fix these:'),
    el('ul', {}, problems.map((p) => el('li', {}, p))));
}

/** The programs the form always shows, then a place to pick one more. */
function programFields(config, data, registrations) {
  const status = new Map(registrations.map((r) => [r.event_id, r.status]));
  const events = (data.events || []).filter((e) => e.status !== 'hidden');
  const main = (config.join_programs || DEFAULT_PROGRAMS).map((id) => events.find((e) => e.event_id === id)).filter(Boolean);
  const others = events
    .filter((e) => e.track === 'open-source' && !main.includes(e) && !status.has(e.event_id))
    .sort((a, b) => a.name.localeCompare(b.name));

  // "Not registered yet" saves nothing, so a student who already has a status does not see it.
  const statusSelect = (label, value) => el('select', { 'aria-label': label },
    value ? null : el('option', { value: '' }, 'Not registered yet'),
    Object.entries(STATUS_LABELS).map(([key, text]) => el('option', { value: key, selected: key === value }, text)));

  const rows = main.map((e) => ({ event: e, old: status.get(e.event_id) || '', select: statusSelect(`Status for ${e.name}`, status.get(e.event_id)) }));
  const other = el('select', { 'aria-label': 'Another program' },
    el('option', { value: '' }, 'Pick another program'),
    others.map((e) => el('option', { value: e.event_id }, e.name)));
  const otherStatus = el('select', { 'aria-label': 'Status for the other program' },
    el('option', { value: '' }, 'Pick your status'),
    Object.entries(STATUS_LABELS).map(([key, text]) => el('option', { value: key }, text)));

  return {
    node: el('fieldset', { className: 'field' },
      el('legend', { className: 'field-label' }, 'Your programs'),
      el('p', { className: 'hint' }, 'Pick your status now. Come back and change it when it changes.'),
      meanings(STATUS_MEANINGS),
      rows.map((r) => field(r.event.name, r.select)),
      others.length ? el('div', { className: 'field' },
        el('span', { className: 'field-label' }, 'Another program (you can skip it)'), other, otherStatus) : null),
    /** Only what changed: [{ event_id, status }]. */
    changes: () => [
      ...rows.filter((r) => r.select.value && r.select.value !== r.old).map((r) => ({ event_id: r.event.event_id, status: r.select.value })),
      ...(other.value ? [{ event_id: other.value, status: otherStatus.value }] : []),
    ],
  };
}

function renderForm(config, data, me) {
  const student = me.signed_up ? me.student : null;
  const s = student || {};
  const inputs = {
    name: el('input', { name: 'name', required: true, maxlength: 80, autocomplete: 'name', value: s.name || '' }),
    roll_no: el('input', { name: 'roll_no', required: true, maxlength: 20, autocomplete: 'off', autocapitalize: 'characters', value: s.roll_no || '' }),
    phone: el('input', { name: 'phone', type: 'tel', inputmode: 'tel', required: true, maxlength: 25, autocomplete: 'tel', value: s.phone || '' }),
    github: el('input', { name: 'github', maxlength: 80, autocomplete: 'off', autocapitalize: 'none', spellcheck: 'false', value: s.github || '' }),
  };
  const programs = programFields(config, data, me.registrations || []);
  const consent = el('input', { type: 'checkbox', name: 'consent', checked: Boolean(student) });
  const message = el('div', { 'aria-live': 'polite' });
  const save = el('button', { type: 'submit', className: 'button' }, student ? 'Save' : 'Join SuperAcads');

  const form = el('form', { className: 'panel form', novalidate: true },
    el('h1', {}, student ? 'My profile' : 'Join SuperAcads'),
    el('p', { className: 'meta' }, `Signed in as ${me.email}. `,
      el('button', { type: 'button', className: 'link', onclick: signOut }, 'Sign out')),
    field('Full name', inputs.name),
    field('Roll number', inputs.roll_no),
    field('Mobile number', inputs.phone, '10 digits. If it is not an Indian number, start with + and the country code.'),
    field('GitHub username', inputs.github, 'No account yet? Leave it empty and add it later. We use it to find your merged pull requests.'),
    programs.node,
    el('label', { className: 'check consent' }, consent,
      'My mentors and the SuperAcads faculty can see my profile and my progress.'),
    message,
    el('p', {}, save));

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    save.disabled = true;
    message.replaceChildren(el('p', { className: 'meta' }, 'Saving…'));
    const profile = {
      name: inputs.name.value,
      roll_no: inputs.roll_no.value,
      phone: inputs.phone.value,
      github: inputs.github.value,
      consent: consent.checked,
    };
    const answer = await callApi(config, 'signup', { profile, programs: programs.changes() });
    save.disabled = false;
    if (answer.login) return renderSignIn(box(), { message: answer.problems?.[0] });
    if (!answer.ok) {
      message.replaceChildren(problemsBox(answer.problems || ['Please try again.']));
      message.scrollIntoView({ block: 'nearest' });
      return undefined;
    }
    box().replaceChildren(el('section', { className: 'panel' },
      el('h1', {}, answer.created ? 'Welcome to SuperAcads!' : 'Saved'),
      el('p', {}, 'We saved your details. In My events you can change a status, add a proof link and add your work.'),
      el('p', {}, el('a', { href: 'me.html', className: 'button' }, 'Go to my events'))));
    window.scrollTo(0, 0);
    return undefined;
  });
  box().replaceChildren(form);
}

async function main() {
  takeSessionFromLink();
  if (!getSession()) return renderSignIn(box());
  const config = await loadConfig();
  // The form still works without the calendar: it only leaves out the programs.
  const [me, data] = await Promise.all([callApi(config, 'me'), loadData(config).catch(() => ({ events: [] }))]);
  if (!me.ok) {
    if (me.login) return renderSignIn(box(), { message: me.problems?.[0] });
    return box().replaceChildren(el('p', { className: 'notice error' }, (me.problems || []).join(' ')));
  }
  return renderForm(config, data, me);
}

main();
