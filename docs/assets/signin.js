// The sign-in box. First time: the student gets a first password by email, signs in with it,
// and then chooses their own password. "Forgot my password" is the same path.
// Faculty can also use a test sign-in link from the SuperAcads sheet menu.

import { el, loadConfig } from './data.js';
import { apiUrl, callApi, setSession } from './api.js';

export async function renderSignIn(box, { message } = {}) {
  const config = await loadConfig();
  if (!apiUrl(config.events_api_url)) return renderSoon(box);
  return renderLogin(box, config, { message });
}

/** Shown while the website has no web app address yet. */
function renderSoon(box) {
  box.replaceChildren(
    el('section', { className: 'panel' },
      el('h1', {}, 'Sign in'),
      el('p', {}, 'Student sign-in opens soon. You will sign in once, then track your events here.'),
      el('p', {}, 'Until then, browse the calendar and the event guides.'),
      el('p', {}, el('a', { href: './', className: 'button' }, 'Open the calendar'))));
}

function field(label, input, hint) {
  return el('label', { className: 'field' },
    el('span', { className: 'field-label' }, label),
    input,
    hint ? el('span', { className: 'hint' }, hint) : null);
}

function emailInput(value) {
  return el('input', { type: 'email', name: 'email', required: true, maxlength: 120, autocomplete: 'username', value: value || '' });
}

function passwordInput(name, autocomplete) {
  return el('input', { type: 'password', name, required: true, maxlength: 100, autocomplete });
}

/** One small form: it sends once, shows problems, and hands a good answer to `onDone`. */
function stepForm(box, { title, intro, message, fields, button, check, send, onDone, more }) {
  const status = el('div', { 'aria-live': 'polite' }, message ? el('p', { className: 'notice' }, message) : null);
  const submit = el('button', { type: 'submit', className: 'button' }, button);
  const showProblem = (text) => status.replaceChildren(el('p', { className: 'notice error', role: 'alert' }, text));
  const form = el('form', { className: 'panel form', novalidate: true },
    el('h1', {}, title), intro ? el('p', {}, intro) : null, status, fields, el('p', {}, submit), more || null);
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    const problem = check();
    if (problem) return showProblem(problem);
    submit.disabled = true;
    status.replaceChildren(el('p', { className: 'meta' }, 'Please wait…'));
    const answer = await send();
    submit.disabled = false;
    if (!answer.ok) return showProblem((answer.problems || ['Please try again.']).join(' '));
    return onDone(answer);
  });
  box.replaceChildren(form);
  (form.querySelector('input') || submit).focus();
}

function linkButton(text, onclick) {
  return el('button', { type: 'button', className: 'link', onclick }, text);
}

function signedIn(answer) {
  setSession(answer.token);
  location.reload();
}

function renderLogin(box, config, { message, email } = {}) {
  const user = emailInput(email);
  const password = passwordInput('password', 'current-password');
  stepForm(box, {
    title: 'Sign in',
    message,
    fields: [field('University or college email', user), field('Password', password)],
    button: 'Sign in',
    check: () => (user.value.trim() && password.value ? '' : 'Type your email and your password.'),
    send: () => callApi(config, 'login', { email: user.value, password: password.value }),
    onDone: (answer) => (answer.set_password ? renderChoose(box, config, answer.ticket, user.value) : signedIn(answer)),
    more: el('p', {}, 'First time here, or forgot your password? ',
      linkButton('Email me a first password', () => renderAsk(box, config, user.value))),
  });
}

function renderAsk(box, config, email) {
  const user = emailInput(email);
  stepForm(box, {
    title: 'Get a first password',
    intro: 'We email you a first password. You use it once, then you choose your own.',
    fields: [field('University or college email', user)],
    button: 'Email me a first password',
    check: () => (user.value.trim() ? '' : 'Type your full university or college email.'),
    send: () => callApi(config, 'firstpassword', { email: user.value }),
    onDone: (answer) => renderLogin(box, config, {
      email: user.value,
      message: `Check your email for the first password. Look in the spam folder too. It works for ${answer.hours} hours.`,
    }),
    more: el('p', {}, linkButton('Back to sign in', () => renderLogin(box, config, { email: user.value }))),
  });
}

function renderChoose(box, config, ticket, email) {
  const user = emailInput(email);
  user.readOnly = true;
  const first = passwordInput('new-password', 'new-password');
  const again = passwordInput('new-password-again', 'new-password');
  stepForm(box, {
    title: 'Choose your own password',
    fields: [
      field('University or college email', user),
      field('New password', first, 'Use at least 8 letters, numbers or signs. Do not reuse your email password.'),
      field('Type it again', again),
    ],
    button: 'Save and sign in',
    check: () => {
      if (first.value.trim().length < 8) return 'Use at least 8 letters, numbers or signs.';
      return first.value === again.value ? '' : 'The two passwords are not the same.';
    },
    send: () => callApi(config, 'setpassword', { ticket, password: first.value }),
    onDone: signedIn,
  });
  first.focus();
}
