// The website pages: the same security rules and menu on every page, and safe web app addresses.

import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { STATUS_LABELS, WORK_CHECKS, WORK_TYPES, apiUrl } from '../docs/assets/api.js';
import { loadSchema } from '../scripts/schema.mjs';

const docs = join(dirname(fileURLToPath(import.meta.url)), '..', 'docs');
const pages = readdirSync(docs).filter((f) => f.endsWith('.html')).sort();
const CSP = /<meta http-equiv="Content-Security-Policy" content="([^"]+)">/;

test('every page has the same security policy, the menu and one script that exists', () => {
  assert.deepEqual(pages, ['event.html', 'index.html', 'join.html', 'me.html', 'resources.html']);
  const policies = new Set();
  for (const page of pages) {
    const html = readFileSync(join(docs, page), 'utf8');
    const csp = CSP.exec(html);
    assert.ok(csp, `${page} has no security policy`);
    policies.add(csp[1]);
    assert.match(csp[1], /script-src 'self';/, `${page}: scripts come only from this site`);
    for (const link of ['href="./"', 'href="me.html"', 'href="resources.html"', 'href="join.html"']) {
      assert.ok(html.includes(link), `${page}: the menu has ${link}`);
    }
    const scripts = [...html.matchAll(/<script type="module" src="([^"]+)"><\/script>/g)].map((m) => m[1]);
    assert.equal(scripts.length, 1, `${page}: one script`);
    assert.ok(existsSync(join(docs, scripts[0])), `${page}: ${scripts[0]} exists`);
    assert.doesNotMatch(html, /<script(?![^>]*\bsrc=)[^>]*>/, `${page}: no inline script`);
    assert.doesNotMatch(html, /<[^>]+\son[a-z]+\s*=/i, `${page}: no inline event handler`);
  }
  assert.equal(policies.size, 1, 'all pages share one policy');
});

test('the web app address must use https, except on this computer for testing', () => {
  assert.equal(apiUrl('https://script.google.com/macros/s/abc/exec'), 'https://script.google.com/macros/s/abc/exec');
  assert.equal(apiUrl('http://localhost:8787/exec'), 'http://localhost:8787/exec');
  assert.equal(apiUrl('http://127.0.0.1:8787/exec'), 'http://127.0.0.1:8787/exec');
  assert.equal(apiUrl('http://script.google.com/macros/s/abc/exec'), '');
  assert.equal(apiUrl('javascript:alert(1)'), '');
  assert.equal(apiUrl(''), '');
  assert.equal(apiUrl(undefined), '');
});

test('the tracker statuses on the website match the sheet', () => {
  const { CHOICES } = loadSchema();
  assert.deepEqual(Object.keys(STATUS_LABELS), CHOICES.Registrations.status);
  assert.deepEqual(Object.keys(WORK_TYPES), CHOICES.Work.type);
  assert.deepEqual(Object.keys(WORK_CHECKS), ['', ...CHOICES.Work.checked_by]);
});
