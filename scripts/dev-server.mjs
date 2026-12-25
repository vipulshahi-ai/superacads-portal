#!/usr/bin/env node
// Runs the whole portal on this computer, with a pretend Google Sheet kept in memory.
//   npm run dev                                    then open http://localhost:8787/
//   npm run dev -- --port 9000
// The real Apps Script code in apps-script/*.gs answers at /exec, so the Join form and
// "My events" work. To sign in as a test student, open:
//   http://localhost:8787/dev/sign-in?email=student@example.com
// Or use the real sign-in with any @example.com email. No email is sent: read the first password at
//   http://localhost:8787/dev/outbox
// To run the daily GitHub check with a pretend answer, open http://localhost:8787/dev/check-github
// Nothing is saved: stop the server and the pretend sheet is gone. This is for testing only;
// GitHub Pages serves the docs/ folder alone and never runs this file.

import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import { dirname, extname, join, normalize, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadAppsScript, loadSchema } from './schema.mjs';
import { EVENT_COLUMNS, STAGE_COLUMNS, readTable } from './lib/data.mjs';
import { fakeGoogle, ist } from '../tests/helpers/google.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const docs = join(root, 'docs');
const arg = (name, fallback) => {
  const i = process.argv.indexOf(`--${name}`);
  return i === -1 ? fallback : process.argv[i + 1];
};
const port = Number(arg('port', process.env.PORT || 8787));
const origin = `http://localhost:${port}`;

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.md': 'text/markdown; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
};

/** Every student with a GitHub username gets one merged pull request. */
function pretendGitHub(url) {
  const logins = [...url.searchParams.get('q').matchAll(/author:(\S+)/g)].map((m) => m[1]);
  return {
    code: 200,
    items: logins.map((login, i) => ({
      html_url: `https://github.com/example-org/example-project/pull/${i + 1}`,
      title: 'Fix a broken link in the guide',
      user: { login },
      pull_request: { merged_at: new Date(Date.now() - 86400000).toISOString() },
    })),
  };
}

/** Fills the pretend sheet from content/*.csv, the same rows "Load seed data" puts in the real one. */
function pretendSheet() {
  const { TABS, DATE_COLUMNS } = loadSchema();
  const read = (file, columns) => readTable(readFileSync(join(root, 'content', file), 'utf8'), columns, file);
  const toRow = (tab, record) => TABS[tab].map((column) => {
    const value = record[column] ?? '';
    if ((DATE_COLUMNS[tab] || []).includes(column) && value) return ist(value);
    if (['team_min', 'team_max'].includes(column) && value !== '') return Number(value);
    return value;
  });
  const tabs = Object.fromEntries(Object.keys(TABS).map((tab) => [tab, [TABS[tab]]]));
  tabs.Events.push(...read('events.csv', EVENT_COLUMNS).map((r) => toRow('Events', r)));
  tabs.Stages.push(...read('stages.csv', STAGE_COLUMNS).map((r) => toRow('Stages', r)));
  return fakeGoogle(tabs, { props: { SITE_URL: `${origin}/`, STUDENT_EMAIL_DOMAINS: 'example.com' }, github: pretendGitHub });
}

const google = pretendSheet();
const gs = loadAppsScript(google.globals, ['doGet', 'doPost', 'makeSessionToken_', 'checkGitHubWork']);

function send(res, status, type, body, headers = {}) {
  res.writeHead(status, { 'Content-Type': type, 'Cache-Control': 'no-store', ...headers });
  res.end(body);
}

async function readBody(req) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > 100_000) throw new Error('Too large');
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString('utf8');
}

async function serveFile(res, pathname) {
  const relative = normalize(decodeURIComponent(pathname)).replace(/^([/\\])+/, '');
  const file = join(docs, relative.endsWith(sep) || relative === '' || relative === '.' ? join(relative, 'index.html') : relative);
  if (!file.startsWith(docs + sep) && file !== docs) return send(res, 403, 'text/plain', 'Forbidden');
  try {
    const body = await readFile(file);
    return send(res, 200, TYPES[extname(file)] || 'application/octet-stream', body);
  } catch {
    return send(res, 404, 'text/plain', 'Not found');
  }
}

const server = createServer(async (req, res) => {
  const url = new URL(req.url, origin);
  try {
    if (url.pathname === '/portal-config.json') {
      return send(res, 200, TYPES['.json'], JSON.stringify({ events_api_url: `${origin}/exec` }));
    }
    if (url.pathname === '/exec' && req.method === 'GET') {
      return send(res, 200, TYPES['.json'], gs.doGet({ parameter: Object.fromEntries(url.searchParams) }).text);
    }
    if (url.pathname === '/exec' && req.method === 'POST') {
      const contents = await readBody(req);
      return send(res, 200, TYPES['.json'], gs.doPost({ postData: { contents } }).text);
    }
    if (url.pathname === '/dev/sign-in') {
      const email = url.searchParams.get('email') || 'student@example.com';
      const token = gs.makeSessionToken_(email, 1);
      return send(res, 302, 'text/plain', 'Signed in', { Location: `/me.html#session=${encodeURIComponent(token)}` });
    }
    if (url.pathname === '/dev/outbox') {
      return send(res, 200, 'text/plain; charset=utf-8', google.mails.map((m) => `To: ${m.to}\nSubject: ${m.subject}\n\n${m.body}`).join('\n\n----\n\n') || 'No emails yet.');
    }
    if (url.pathname === '/dev/check-github') {
      return send(res, 200, TYPES['.json'], JSON.stringify(gs.checkGitHubWork()));
    }
    if (url.pathname === '/dev/sheet') {
      // The pretend sheet's student tabs, to check what the web app saved.
      const tabs = ['Students', 'Registrations', 'Work', 'Logins', 'Log'];
      return send(res, 200, TYPES['.json'], JSON.stringify(Object.fromEntries(tabs.map((t) => [t, google.sheets[t].rows])), null, 2));
    }
    if (req.method !== 'GET' && req.method !== 'HEAD') return send(res, 405, 'text/plain', 'Method not allowed');
    return await serveFile(res, url.pathname);
  } catch (err) {
    console.error(err);
    return send(res, 500, 'text/plain', 'Server error');
  }
});

server.listen(port, 'localhost', () => {
  console.log(`SuperAcads on this computer: ${origin}/`);
  console.log(`Sign in as a test student:   ${origin}/dev/sign-in?email=student@example.com`);
  console.log('Press Ctrl+C to stop. Nothing is saved.');
});
