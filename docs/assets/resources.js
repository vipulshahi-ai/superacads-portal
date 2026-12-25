// Resources page: courses, practice, guides and tools for each track, plus templates to copy.
//   resources.html                    everything
//   resources.html?track=open-source  one track
//   resources.html?template=proposal  one template, with a copy button

import { TRACKS } from './deadlines.js';
import { el, outLink } from './data.js';
import { KINDS, LEVELS, groupResources } from './library.js';
import { renderMarkdown } from './markdown.js';

const root = document.getElementById('resources');
const params = new URLSearchParams(location.search);
const state = { track: Object.hasOwn(TRACKS, params.get('track') || '') ? params.get('track') : 'all', query: '' };

function fail(message) {
  root.replaceChildren(el('p', { className: 'empty' }, message, ' ', el('a', { href: 'resources.html' }, 'See all resources')));
}

async function fetchOk(url) {
  const response = await fetch(url, { cache: 'no-cache' });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return response;
}

function card(resource) {
  const title = resource.kind === 'template'
    ? el('a', { href: `resources.html?template=${encodeURIComponent(resource.resource_id)}`, className: 'event-name' }, resource.title)
    : outLink(resource.link, resource.title, 'event-name');
  return el('li', { className: 'always-item' },
    title,
    el('p', {}, resource.summary),
    el('div', { className: 'row-meta' },
      el('span', { className: `track track-${resource.track}` }, TRACKS[resource.track]),
      el('span', { className: `level level-${resource.level}` }, LEVELS[resource.level])));
}

function showLibrary(resources) {
  const filters = el('div', { className: 'filters', role: 'group', 'aria-label': 'Filter by track' });
  const list = el('section', { 'aria-live': 'polite' });

  const renderList = () => {
    const groups = groupResources(resources, state);
    list.replaceChildren(...groups.flatMap(({ kind, items }) => [
      el('h2', { className: 'month' }, KINDS[kind]),
      el('ul', { className: 'always-list' }, items.map(card)),
    ]));
    if (!groups.length) list.append(el('p', { className: 'empty' }, 'No resources match this filter.'));
  };

  for (const [key, label] of [['all', 'All tracks'], ...Object.entries(TRACKS)]) {
    filters.append(el('button', {
      type: 'button',
      className: 'filter',
      'aria-pressed': String(state.track === key),
      dataset: { track: key },
      onclick: () => {
        state.track = key;
        for (const b of filters.children) b.setAttribute('aria-pressed', String(b.dataset.track === key));
        history.replaceState(null, '', key === 'all' ? 'resources.html' : `resources.html?track=${key}`);
        renderList();
      },
    }, label));
  }

  root.replaceChildren(
    el('section', { className: 'intro' },
      el('h1', {}, 'Resources'),
      el('p', {}, 'Pick your track. Do one “Start here” item first. Then open a template when you need to write.')),
    el('section', { className: 'controls', 'aria-label': 'Filters' },
      filters,
      el('div', { className: 'controls-row' },
        el('input', {
          type: 'search',
          id: 'q',
          placeholder: 'Search resources',
          'aria-label': 'Search resources',
          oninput: (e) => {
            state.query = e.target.value;
            renderList();
          },
        }))),
    list);
  renderList();
}

async function showTemplate(resource) {
  let text;
  try {
    text = await (await fetchOk(`templates/${resource.resource_id}.md`)).text();
  } catch {
    return fail('The template could not load. Please refresh the page.');
  }
  document.title = `${resource.title} · SuperAcads`;
  const note = el('span', { className: 'row-note', role: 'status' });
  const copy = el('button', {
    type: 'button',
    className: 'button',
    onclick: async () => {
      try {
        await navigator.clipboard.writeText(text);
        note.textContent = 'Copied. Paste it into your document.';
      } catch {
        note.textContent = 'Your browser blocked the copy. Select the text and copy it.';
      }
    },
  }, 'Copy the template');
  root.replaceChildren(el('article', {},
    el('p', { className: 'crumb' }, el('a', { href: 'resources.html' }, '← All resources')),
    el('h1', {}, resource.title),
    el('p', { className: 'lead' }, resource.summary),
    el('p', {}, 'Copy it. Then replace the words in [brackets] with your own.'),
    el('p', { className: 'actions template-actions' }, copy, note),
    el('div', { className: 'panel template' }, renderMarkdown(text))));
}

async function main() {
  let resources;
  try {
    ({ resources } = await (await fetchOk('data/resources.json')).json());
  } catch {
    return fail('The resources could not load. Please refresh the page.');
  }
  const id = params.get('template');
  if (id === null) return showLibrary(resources);
  const template = resources.find((r) => r.kind === 'template' && r.resource_id === id);
  return template ? showTemplate(template) : fail('We could not find this template.');
}

main();
