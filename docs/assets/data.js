// Loads events and stages. The Google Sheet (through the Apps Script web app) is the
// source of truth. When no web app URL is set, or it fails, the page uses the snapshot
// in data/events.json that is built from content/*.csv.

import { safeUrl } from './deadlines.js';
import { apiUrl } from './api.js';

async function readJson(url, options) {
  const response = await fetch(url, options);
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return response.json();
}

export async function loadConfig() {
  try {
    return await readJson('portal-config.json', { cache: 'no-cache' });
  } catch {
    return {};
  }
}

export async function loadData(config) {
  const api = apiUrl(config.events_api_url);
  if (api) {
    try {
      const url = new URL(api);
      url.searchParams.set('route', 'events');
      const data = await readJson(url.href, { cache: 'no-store' });
      if (data && Array.isArray(data.events) && Array.isArray(data.stages)) {
        return { ...data, source: 'sheet' };
      }
    } catch {
      // Fall back to the snapshot below.
    }
  }
  const snapshot = await readJson('data/events.json', { cache: 'no-cache' });
  return { ...snapshot, source: 'snapshot' };
}

/** Small DOM helper: el('a', { href, className }, 'text', child). Text is always set as text. */
export function el(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (value === undefined || value === null || value === false) continue;
    if (key === 'className') node.className = value;
    else if (key === 'dataset') Object.assign(node.dataset, value);
    else if (key.startsWith('on') && typeof value === 'function') node.addEventListener(key.slice(2), value);
    else node.setAttribute(key, value === true ? '' : String(value));
  }
  for (const child of children.flat()) {
    if (child === undefined || child === null || child === false) continue;
    node.append(child instanceof Node ? child : document.createTextNode(String(child)));
  }
  return node;
}

/** A short list of words and what they mean: [["Registered", "you signed up."], ...]. */
export function meanings(pairs) {
  return el('ul', { className: 'hint meanings' }, pairs.map(([word, text]) => el('li', {}, el('strong', {}, word), `: ${text}`)));
}

/** A link that opens outside the portal, or plain text when the URL is not https. */
export function outLink(href, text, className) {
  const url = safeUrl(href);
  if (!url) return el('span', { className }, text);
  return el('a', { href: url, target: '_blank', rel: 'noopener noreferrer', className }, text);
}
