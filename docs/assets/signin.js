// The sign-in box. The login method is not chosen yet (Google sign-in, an email code,
// or an ID and password), so for now this box explains that sign-in opens soon.
// Faculty can still test every page with a test sign-in link from the SuperAcads sheet menu.

import { el } from './data.js';

export function renderSignIn(box, { message } = {}) {
  box.replaceChildren(
    el('section', { className: 'panel' },
      el('h1', {}, 'Sign in'),
      message ? el('p', { className: 'notice', role: 'status' }, message) : null,
      el('p', {}, 'Student sign-in opens soon. You will sign in once, then track your events here.'),
      el('p', {}, 'Until then, browse the calendar and the event guides.'),
      el('p', {}, el('a', { href: './', className: 'button' }, 'Open the calendar'))));
}
