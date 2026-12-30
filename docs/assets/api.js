// Talks to the SuperAcads Apps Script web app. The session token lives in this browser only.

const SESSION_KEY = 'superacads.session';

export function getSession() {
  try {
    return localStorage.getItem(SESSION_KEY) || '';
  } catch {
    return '';
  }
}

export function setSession(token) {
  try {
    if (token) localStorage.setItem(SESSION_KEY, token);
    else localStorage.removeItem(SESSION_KEY);
  } catch {
    // Private mode or storage turned off: the student signs in again next time.
  }
}

export function signOut() {
  setSession('');
  location.href = './';
}

/** A test sign-in link carries the token after "#session=". Keep it, then clean the address bar. */
export function takeSessionFromLink() {
  const match = /(?:^#|&)session=([^&]+)/.exec(location.hash);
  if (!match) return;
  setSession(decodeURIComponent(match[1]));
  history.replaceState(null, '', location.pathname + location.search);
}

/** The web app address: https, or http on this computer for local testing. */
export function apiUrl(value) {
  try {
    const url = new URL(String(value || ''));
    const local = url.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(url.hostname);
    return url.protocol === 'https:' || local ? url.href : '';
  } catch {
    return '';
  }
}

/** Sends one request. Always answers with { ok, problems?, ... } and never throws for a bad answer. */
export async function callApi(config, route, body = {}) {
  const url = apiUrl(config.events_api_url);
  if (!url) return { ok: false, offline: true, problems: ['The portal is not connected yet. Please try again later.'] };
  try {
    const response = await fetch(url, {
      method: 'POST',
      // text/plain keeps this a simple request, so the browser sends no pre-check that Apps Script cannot answer.
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({ ...body, route, token: getSession() }),
    });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const data = await response.json();
    if (data && data.login) setSession('');
    return data && typeof data === 'object' ? data : { ok: false, problems: ['The portal sent an empty answer.'] };
  } catch {
    return { ok: false, problems: ['The portal did not answer. Check your connection and try again.'] };
  }
}

export const STATUS_LABELS = {
  interested: 'Interested',
  registered: 'Registered',
  applied: 'Applied',
  selected: 'Selected',
  'not selected': 'Not selected',
  withdrawn: 'Stopped',
};

/** [status, what it means], shown next to the status lists on Join and My events. */
export const STATUS_MEANINGS = [
  ['Registered', 'you signed up on the program website.'],
  ['Applied', 'you also sent your application or proposal.'],
  ['Selected', 'the program accepted you.'],
];

export const WORK_TYPES = {
  PR: 'Pull request',
  contest: 'Contest result',
  notebook: 'Notebook',
  proposal: 'Proposal',
  certificate: 'Certificate',
  award: 'Award or prize',
};

export const WORK_CHECKS = {
  '': 'Waiting for a mentor',
  auto: 'Found on GitHub',
  mentor: 'Checked by a mentor',
  'not accepted': 'Not accepted',
};
