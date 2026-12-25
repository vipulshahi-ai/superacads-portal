import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildTimeline, daysBetween, formatRange, isIsoDate, monthLabel, safeUrl, stageStatus, todayIST, toneFor, undatedEvents,
} from '../docs/assets/deadlines.js';

const apply = (opens_on, closes_on, date_status = 'official') => ({ stage: 'apply', opens_on, closes_on, date_status });
const work = (opens_on, closes_on, date_status = 'official') => ({ stage: 'work', opens_on, closes_on, date_status });

test('today is computed in India time', () => {
  assert.equal(todayIST(new Date('2026-12-25T18:29:00Z')), '2026-12-25');
  assert.equal(todayIST(new Date('2026-12-25T18:30:00Z')), '2026-12-26');
});

test('dates are checked strictly', () => {
  assert.ok(isIsoDate('2027-03-15'));
  assert.ok(!isIsoDate('2027-02-30'));
  assert.ok(!isIsoDate('15-03-2027'));
  assert.equal(daysBetween('2026-12-25', '2027-01-01'), 7);
});

test('before the opening date the chip is grey', () => {
  const s = stageStatus(apply('2027-03-15', '2027-03-30'), '2027-03-10');
  assert.equal(s.state, 'upcoming');
  assert.equal(s.tone, 'grey');
  assert.equal(s.text, 'Opens in 5 days');
  const w = stageStatus(work('2027-05-24', '2027-08-23'), '2027-05-23');
  assert.equal(w.text, 'Starts in 1 day');
});

test('colour bands follow the plan: green, yellow, orange, red', () => {
  assert.equal(toneFor(31), 'green');
  assert.equal(toneFor(30), 'yellow');
  assert.equal(toneFor(8), 'yellow');
  assert.equal(toneFor(7), 'orange');
  assert.equal(toneFor(4), 'orange');
  assert.equal(toneFor(3), 'red');
  assert.equal(toneFor(0), 'red');
});

test('an open application counts down and says apply now near the end', () => {
  assert.equal(stageStatus(apply('', '2026-12-31'), '2026-12-25').text, '6 days left');
  assert.equal(stageStatus(apply('', '2026-12-31'), '2026-12-25').tone, 'orange');
  assert.equal(stageStatus(apply('', '2026-12-31'), '2026-12-28').text, '3 days left. Apply now.');
  assert.equal(stageStatus(apply('', '2026-12-31'), '2026-12-30').text, '1 day left. Apply now.');
  assert.equal(stageStatus(apply('', '2026-12-31'), '2026-12-31').text, 'Closes today. Apply now.');
});

test('after the closing date the stage is closed', () => {
  const s = stageStatus(apply('', '2026-12-31'), '2027-01-01');
  assert.equal(s.state, 'closed');
  assert.equal(s.text, 'Closed');
  assert.equal(stageStatus(work('2027-01-01', '2027-01-02'), '2027-01-03').text, 'Ended');
});

test('a running contest shows how long it has left', () => {
  assert.equal(stageStatus(work('2027-05-24', '2027-08-23'), '2027-08-13').text, 'On now. Ends in 10 days');
  assert.equal(stageStatus(work('2027-05-24', '2027-08-23'), '2027-08-23').text, 'Ends today');
  assert.equal(stageStatus({ stage: 'prelim', opens_on: '2027-10-03', closes_on: '2027-10-03', date_status: 'expected' }, '2027-10-03').text, 'Today');
});

test('a stage with no closing date stays open', () => {
  const s = stageStatus({ stage: 'register', opens_on: '2027-01-20', closes_on: '', date_status: 'expected' }, '2027-02-01');
  assert.equal(s.text, 'Open now');
  assert.equal(s.expected, true);
});

test('expected dates are flagged', () => {
  assert.equal(stageStatus(apply('', '2027-02-15', 'expected'), '2027-01-01').expected, true);
  assert.equal(stageStatus(apply('', '2027-02-15', 'official'), '2027-01-01').expected, false);
});

test('date ranges read naturally', () => {
  assert.equal(formatRange('2027-03-15', '2027-03-30'), '15 to 30 Mar 2027');
  assert.equal(formatRange('2027-02-18', '2027-03-19'), '18 Feb to 19 Mar 2027');
  assert.equal(formatRange('2026-12-01', '2027-02-28'), '1 Dec 2026 to 28 Feb 2027');
  assert.equal(formatRange('', '2026-12-31'), 'By 31 Dec 2026');
  assert.equal(formatRange('2027-01-20', ''), 'From 20 Jan 2027');
  assert.equal(formatRange('2027-01-10', '2027-01-10'), '10 Jan 2027');
  assert.equal(monthLabel('2027-01-10'), 'January 2027');
  assert.equal(monthLabel('9999-12-31'), 'Open, no end date');
});

test('the timeline hides closed and hidden items and sorts by the next date', () => {
  const data = {
    events: [
      { event_id: 'a', name: 'A', status: 'active' },
      { event_id: 'b', name: 'B', status: 'active' },
      { event_id: 'h', name: 'Hidden', status: 'hidden' },
      { event_id: 'u', name: 'Undated', status: 'active' },
    ],
    stages: [
      { stage_id: 'a1', event_id: 'a', stage: 'apply', opens_on: '', closes_on: '2027-01-14', date_status: 'official' },
      { stage_id: 'b1', event_id: 'b', stage: 'apply', opens_on: '', closes_on: '2026-12-31', date_status: 'official' },
      { stage_id: 'b0', event_id: 'b', stage: 'apply', opens_on: '', closes_on: '2026-12-01', date_status: 'official' },
      { stage_id: 'h1', event_id: 'h', stage: 'apply', opens_on: '', closes_on: '2027-01-05', date_status: 'official' },
    ],
  };
  const rows = buildTimeline(data, '2026-12-25');
  assert.deepEqual(rows.map((r) => r.stage.stage_id), ['b1', 'a1']);
  const all = buildTimeline(data, '2026-12-25', { showClosed: true });
  assert.deepEqual(all.map((r) => r.stage.stage_id), ['b1', 'a1', 'b0']);
  assert.deepEqual(undatedEvents(data).map((e) => e.event_id), ['u']);
});

test('only https links are allowed', () => {
  assert.equal(safeUrl('https://example.org/x'), 'https://example.org/x');
  assert.equal(safeUrl('javascript:alert(1)'), '');
  assert.equal(safeUrl('http://example.org'), '');
  assert.equal(safeUrl(''), '');
});
