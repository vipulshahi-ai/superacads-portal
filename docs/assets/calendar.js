// Calendar page: every stage with the days left to act, newest action first.

import { TRACKS, buildTimeline, formatDate, formatRange, monthLabel, todayIST, undatedEvents } from './deadlines.js';
import { el, loadConfig, loadData, outLink } from './data.js';

const state = { track: 'all', showClosed: false, query: '', data: null, today: todayIST() };

function chip(status) {
  return el('span', { className: `chip tone-${status.tone}${status.expected ? ' expected' : ''}` }, status.text);
}

function trackTag(track) {
  return el('span', { className: `track track-${track}` }, TRACKS[track] || track);
}

function matches(event) {
  if (state.track !== 'all' && event.track !== state.track) return false;
  if (!state.query) return true;
  const hay = `${event.name} ${event.summary || ''} ${TRACKS[event.track] || ''}`.toLowerCase();
  return hay.includes(state.query);
}

function stageRow({ stage, event, status }) {
  const name = el('a', { href: `event.html?id=${encodeURIComponent(event.event_id)}`, className: 'event-name' }, event.name);
  return el('li', { className: `row state-${status.state}` },
    el('div', { className: 'row-when' }, chip(status)),
    el('div', { className: 'row-what' },
      el('div', { className: 'row-title' }, name),
      el('div', { className: 'row-meta' },
        el('span', { className: 'stage-label' }, stage.label || stage.stage),
        el('span', { className: 'dates' }, formatRange(stage.opens_on, stage.closes_on)),
        trackTag(event.track),
        status.expected ? el('span', { className: 'tag-expected', title: 'Based on last year. Check the official site.' }, 'Expected date') : null,
      ),
    ),
  );
}

function renderList() {
  const list = document.getElementById('list');
  const rows = buildTimeline(state.data, state.today, { showClosed: state.showClosed }).filter((r) => matches(r.event));
  list.replaceChildren();
  if (!rows.length) {
    list.append(el('p', { className: 'empty' }, 'No dates match this filter.'));
    return;
  }
  let currentGroup = '';
  let ul = null;
  for (const row of rows) {
    const group = row.status.state === 'closed' ? 'Closed' : monthLabel(row.status.sortDate);
    if (group !== currentGroup) {
      currentGroup = group;
      ul = el('ul', { className: 'rows' });
      list.append(el('h2', { className: 'month' }, group), ul);
    }
    ul.append(stageRow(row));
  }
}

function renderAlways() {
  const items = undatedEvents(state.data).filter(matches);
  const box = document.getElementById('always');
  const ul = document.getElementById('always-list');
  ul.replaceChildren(...items.map((event) =>
    el('li', { className: 'always-item' },
      el('a', { href: `event.html?id=${encodeURIComponent(event.event_id)}`, className: 'event-name' }, event.name),
      trackTag(event.track),
      el('p', {}, event.summary || ''),
    )));
  box.hidden = items.length === 0;
}

function renderFilters() {
  const bar = document.getElementById('tracks');
  const options = [['all', 'All tracks'], ...Object.entries(TRACKS)];
  bar.replaceChildren(...options.map(([key, label]) =>
    el('button', {
      type: 'button',
      className: 'filter',
      'aria-pressed': String(state.track === key),
      onclick: () => {
        state.track = key;
        renderFilters();
        render();
      },
    }, label)));
}

function render() {
  renderList();
  renderAlways();
}

async function main() {
  const config = await loadConfig();
  const join = document.getElementById('join-link');
  if (config.signup_form_url) {
    const link = outLink(config.signup_form_url, 'Join SuperAcads', 'button');
    join.replaceWith(link);
  }
  try {
    state.data = await loadData(config);
  } catch {
    document.getElementById('list').replaceChildren(el('p', { className: 'empty' }, 'The calendar could not load. Please refresh the page.'));
    return;
  }
  const meta = document.getElementById('meta');
  const checked = state.data.data_checked_on ? `Dates checked on ${formatDate(state.data.data_checked_on)}. ` : '';
  meta.textContent = `Today is ${formatDate(state.today)} (India time). ${checked}${state.data.source === 'sheet' ? 'Live from the SuperAcads sheet.' : 'Showing the saved copy of the dates.'}`;

  document.getElementById('show-closed').addEventListener('change', (e) => {
    state.showClosed = e.target.checked;
    render();
  });
  document.getElementById('q').addEventListener('input', (e) => {
    state.query = e.target.value.trim().toLowerCase();
    render();
  });
  renderFilters();
  render();
}

main();
