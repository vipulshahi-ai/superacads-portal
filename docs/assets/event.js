// Event page: facts, every stage with days left, and the playbook if one exists.

import { TRACKS, formatDate, formatRange, stageStatus, todayIST } from './deadlines.js';
import { el, loadConfig, loadData, outLink } from './data.js';
import { renderMarkdown } from './markdown.js';

const EVENT_ID = /^[a-z0-9][a-z0-9-]{0,40}$/;

function teamText(event) {
  const min = Number(event.team_min) || null;
  const max = Number(event.team_max) || null;
  if (min === 1 && max === 1) return 'Solo';
  if (min && max && min === max) return `Exactly ${min}`;
  if (min && max) return `${min} to ${max}`;
  if (max) return `Up to ${max}`;
  if (min === 1) return 'Solo or team';
  return '';
}

async function loadPlaybook(id) {
  try {
    const response = await fetch(`events/${id}.md`, { cache: 'no-cache' });
    if (!response.ok) return null;
    return await response.text();
  } catch {
    return null;
  }
}

function fail(message) {
  document.getElementById('event').replaceChildren(
    el('p', { className: 'empty' }, message, ' ', el('a', { href: './' }, 'Back to the calendar')));
}

async function main() {
  const id = new URLSearchParams(location.search).get('id') || '';
  if (!EVENT_ID.test(id)) return fail('This event link is not valid.');

  const config = await loadConfig();
  let data;
  try {
    data = await loadData(config);
  } catch {
    return fail('The event could not load. Please refresh the page.');
  }
  const event = (data.events || []).find((e) => e.event_id === id && e.status !== 'hidden');
  if (!event) return fail('We could not find this event.');

  document.title = `${event.name} · SuperAcads`;
  const today = todayIST();
  const stages = (data.stages || [])
    .filter((s) => s.event_id === id)
    .sort((a, b) => (a.opens_on || a.closes_on || '').localeCompare(b.opens_on || b.closes_on || ''));

  const facts = [
    ['Track', TRACKS[event.track] || event.track],
    ['Who can apply', event.who_can_apply],
    ['Team', teamText(event)],
    ['Money or prize', event.money],
  ].filter(([, value]) => value);

  const stageList = stages.length
    ? el('ul', { className: 'rows' }, stages.map((stage) => {
      const status = stageStatus(stage, today);
      return el('li', { className: `row state-${status.state}` },
        el('div', { className: 'row-when' },
          el('span', { className: `chip tone-${status.tone}${status.expected ? ' expected' : ''}` }, status.text)),
        el('div', { className: 'row-what' },
          el('div', { className: 'row-title' }, stage.label || stage.stage),
          el('div', { className: 'row-meta' },
            el('span', { className: 'dates' }, formatRange(stage.opens_on, stage.closes_on)),
            status.expected ? el('span', { className: 'tag-expected' }, 'Expected date') : el('span', { className: 'tag-official' }, 'Official date'),
            stage.source_link ? outLink(stage.source_link, 'Source', 'source') : null,
            stage.checked_on ? el('span', { className: 'checked' }, `Checked ${formatDate(stage.checked_on)}`) : null)));
    }))
    : el('p', { className: 'empty' }, 'No dates yet. This runs all year, or the next dates are not announced.');

  const article = el('article', {},
    el('p', { className: 'crumb' }, el('a', { href: './' }, '← All events')),
    el('h1', {}, event.name),
    event.summary ? el('p', { className: 'lead' }, event.summary) : null,
    el('p', { className: 'actions' }, outLink(event.website, 'Official site', 'button'),
      el('a', { href: `me.html?add=${encodeURIComponent(id)}`, className: 'button secondary' }, 'Track this event')),
    el('dl', { className: 'facts' }, facts.flatMap(([k, v]) => [el('dt', {}, k), el('dd', {}, v)])),
    el('h2', {}, 'Dates'),
    stageList,
  );

  const playbook = await loadPlaybook(id);
  if (playbook) {
    article.append(el('h2', {}, 'How to prepare'), renderMarkdown(playbook));
  }
  if (Object.hasOwn(TRACKS, event.track)) {
    article.append(el('p', { className: 'actions' },
      el('a', { href: `resources.html?track=${encodeURIComponent(event.track)}`, className: 'button secondary' }, `${TRACKS[event.track]} resources and templates`)));
  }
  document.getElementById('event').replaceChildren(article);
}

main();
