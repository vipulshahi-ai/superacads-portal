// Join page: the student's sign-up form, and later the place to edit the profile.

import { TRACKS } from './deadlines.js';
import { el, loadConfig } from './data.js';
import { callApi, getSession, signOut, takeSessionFromLink } from './api.js';
import { renderSignIn } from './signin.js';

const PROFILE_SITES = [
  ['github', 'GitHub'],
  ['codeforces', 'Codeforces'],
  ['kaggle', 'Kaggle'],
  ['leetcode', 'LeetCode'],
];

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

function renderForm(config, email, student) {
  const s = student || {};
  const inputs = {
    name: el('input', { name: 'name', required: true, maxlength: 80, autocomplete: 'name', value: s.name || '' }),
    roll_no: el('input', { name: 'roll_no', required: true, maxlength: 20, value: s.roll_no || '' }),
    branch: el('input', { name: 'branch', required: true, maxlength: 40, value: s.branch || '' }),
    year: el('select', { name: 'year', required: true },
      el('option', { value: '' }, 'Pick your year'),
      [1, 2, 3, 4, 5].map((y) => el('option', { value: String(y), selected: s.year === y }, `Year ${y}`))),
  };
  const trackBoxes = Object.entries(TRACKS).map(([key, label]) =>
    el('input', { type: 'checkbox', name: 'tracks', value: key, checked: (s.tracks || []).includes(key), 'aria-label': label }));
  const sites = Object.fromEntries(PROFILE_SITES.map(([key]) =>
    [key, el('input', { name: key, maxlength: 80, autocomplete: 'off', value: s[key] || '' })]));
  const consent = el('input', { type: 'checkbox', name: 'consent', checked: Boolean(student) });
  const message = el('div', { 'aria-live': 'polite' });
  const save = el('button', { type: 'submit', className: 'button' }, student ? 'Save my profile' : 'Join SuperAcads');

  const form = el('form', { className: 'panel form', novalidate: true },
    el('h1', {}, student ? 'My profile' : 'Join SuperAcads'),
    el('p', { className: 'meta' }, `Signed in as ${email}. `,
      el('button', { type: 'button', className: 'link', onclick: signOut }, 'Sign out')),
    message,
    field('Full name', inputs.name),
    field('Roll number', inputs.roll_no, 'Example: 22CS041'),
    field('Branch', inputs.branch, 'Example: CSE'),
    field('Year of study', inputs.year),
    el('fieldset', { className: 'field' },
      el('legend', { className: 'field-label' }, 'Tracks you want to follow'),
      el('div', { className: 'checks' }, trackBoxes.map((input, i) =>
        el('label', { className: 'check' }, input, Object.values(TRACKS)[i])))),
    el('fieldset', { className: 'field' },
      el('legend', { className: 'field-label' }, 'Your profiles (you can skip these)'),
      el('p', { className: 'hint' }, 'Type your username, or paste the link to your profile.'),
      PROFILE_SITES.map(([key, label]) => field(label, sites[key],
        key === 'github' ? 'We use it to find your public merged pull requests every day.' : null))),
    el('label', { className: 'check consent' }, consent,
      'My mentors and the SuperAcads faculty can see my profile and my progress.'),
    el('p', {}, save));

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    save.disabled = true;
    message.replaceChildren(el('p', { className: 'meta' }, 'Saving…'));
    const profile = {
      name: inputs.name.value,
      roll_no: inputs.roll_no.value,
      branch: inputs.branch.value,
      year: inputs.year.value,
      tracks: trackBoxes.filter((b) => b.checked).map((b) => b.value),
      ...Object.fromEntries(PROFILE_SITES.map(([key]) => [key, sites[key].value])),
      consent: consent.checked,
    };
    const answer = await callApi(config, 'signup', { profile });
    save.disabled = false;
    if (answer.login) return renderSignIn(box(), { message: answer.problems?.[0] });
    if (!answer.ok) {
      message.replaceChildren(problemsBox(answer.problems || ['Please try again.']));
      message.scrollIntoView({ block: 'nearest' });
      return undefined;
    }
    box().replaceChildren(el('section', { className: 'panel' },
      el('h1', {}, answer.created ? 'Welcome to SuperAcads!' : 'Profile saved'),
      el('p', {}, answer.created ? 'You are in. Next, pick the events you want to track.' : 'Your changes are saved.'),
      el('p', {}, el('a', { href: 'me.html', className: 'button' }, 'Go to my events'))));
    return undefined;
  });
  box().replaceChildren(form);
}

async function main() {
  takeSessionFromLink();
  if (!getSession()) return renderSignIn(box());
  const config = await loadConfig();
  const me = await callApi(config, 'me');
  if (!me.ok) {
    if (me.login) return renderSignIn(box(), { message: me.problems?.[0] });
    return box().replaceChildren(el('p', { className: 'notice error' }, (me.problems || []).join(' ')));
  }
  return renderForm(config, me.email, me.signed_up ? me.student : null);
}

main();
