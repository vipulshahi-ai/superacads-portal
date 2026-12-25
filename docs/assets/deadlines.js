// Days-left rules from the SuperAcads plan (section 9, "How days left works").
// Pure functions, shared by the web pages and the Node tests.

export const TRACKS = {
  'open-source': 'Open source',
  coding: 'Coding',
  hackathons: 'Hackathons',
  'data-ai': 'Data and AI',
  quant: 'Quant',
  research: 'Research',
};

export const STAGE_TYPES = ['register', 'apply', 'prelim', 'final', 'work'];

// Stages where the student must act before the date: these say "Opens" and "Apply now".
export const ACTION_STAGES = new Set(['apply', 'register']);

const DAY_MS = 86400000;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/** True for a real calendar date written as YYYY-MM-DD. */
export function isIsoDate(value) {
  if (typeof value !== 'string' || !DATE_RE.test(value)) return false;
  const d = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === value;
}

/** Today's date in India time (IST), as YYYY-MM-DD. */
export function todayIST(now = new Date()) {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now);
}

/** Whole days from one YYYY-MM-DD date to another. */
export function daysBetween(from, to) {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY_MS);
}

const plural = (n) => `${n} ${n === 1 ? 'day' : 'days'}`;

/** Colour band for N days left: green above 30, yellow 8 to 30, orange 4 to 7, red 0 to 3. */
export function toneFor(daysLeft) {
  if (daysLeft > 30) return 'green';
  if (daysLeft >= 8) return 'yellow';
  if (daysLeft >= 4) return 'orange';
  return 'red';
}

/**
 * What the portal shows for one stage on a given day.
 * Returns { state, tone, days, text, expected, sortDate }.
 *   state: upcoming | open | live | closed
 *   tone:  grey | green | yellow | orange | red | live | closed
 */
export function stageStatus(stage, today) {
  const isAction = ACTION_STAGES.has(stage.stage);
  const expected = stage.date_status !== 'official';
  const opens = stage.opens_on || '';
  const closes = stage.closes_on || '';

  if (opens && today < opens) {
    const n = daysBetween(today, opens);
    return {
      state: 'upcoming',
      tone: 'grey',
      days: n,
      text: `${isAction ? 'Opens' : 'Starts'} in ${plural(n)}`,
      expected,
      sortDate: opens,
    };
  }

  if (!closes) {
    return { state: 'open', tone: 'green', days: null, text: isAction ? 'Open now' : 'On now', expected, sortDate: '9999-12-31' };
  }

  if (today > closes) {
    return { state: 'closed', tone: 'closed', days: null, text: isAction ? 'Closed' : 'Ended', expected, sortDate: closes };
  }

  const n = daysBetween(today, closes);
  if (isAction) {
    let text = `${plural(n)} left`;
    if (n === 0) text = 'Closes today. Apply now.';
    else if (n <= 3) text = `${plural(n)} left. Apply now.`;
    return { state: 'open', tone: toneFor(n), days: n, text, expected, sortDate: closes };
  }

  // A contest or work period that is running today.
  let text = `On now. Ends in ${plural(n)}`;
  if (opens === closes || (!opens && n === 0)) text = 'Today';
  else if (n === 0) text = 'Ends today';
  return { state: 'live', tone: 'live', days: n, text, expected, sortDate: closes };
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** "14 Jan 2027" */
export function formatDate(iso) {
  if (!isIsoDate(iso)) return '';
  const [y, m, d] = iso.split('-').map(Number);
  return `${d} ${MONTHS[m - 1]} ${y}`;
}

/** "15 to 30 Mar 2027", "By 31 Dec 2026", "From 20 Jan 2027", "10 Jan 2027" */
export function formatRange(opens, closes) {
  if (opens && closes) {
    if (opens === closes) return formatDate(opens);
    const [oy, om] = opens.split('-');
    const [cy, cm] = closes.split('-');
    const od = Number(opens.slice(8));
    if (oy === cy && om === cm) return `${od} to ${formatDate(closes)}`;
    if (oy === cy) return `${od} ${MONTHS[Number(om) - 1]} to ${formatDate(closes)}`;
    return `${formatDate(opens)} to ${formatDate(closes)}`;
  }
  if (closes) return `By ${formatDate(closes)}`;
  if (opens) return `From ${formatDate(opens)}`;
  return 'Date not announced';
}

/** "December 2026" for grouping a list by month. */
export function monthLabel(iso) {
  if (!isIsoDate(iso) || iso.startsWith('9999')) return 'Open, no end date';
  const names = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  const [y, m] = iso.split('-').map(Number);
  return `${names[m - 1]} ${y}`;
}

/**
 * Joins stages to their events and sorts them by the next date that matters.
 * Hidden events and stages of unknown events are left out.
 */
export function buildTimeline(data, today, { showClosed = false } = {}) {
  const events = new Map((data.events || []).filter((e) => e.status !== 'hidden').map((e) => [e.event_id, e]));
  const rows = [];
  for (const stage of data.stages || []) {
    const event = events.get(stage.event_id);
    if (!event) continue;
    const status = stageStatus(stage, today);
    if (status.state === 'closed' && !showClosed) continue;
    rows.push({ stage, event, status });
  }
  const rank = { closed: 1 };
  rows.sort((a, b) =>
    (rank[a.status.state] || 0) - (rank[b.status.state] || 0) ||
    (a.status.state === 'closed' ? b.status.sortDate.localeCompare(a.status.sortDate) : a.status.sortDate.localeCompare(b.status.sortDate)) ||
    a.event.name.localeCompare(b.event.name));
  return rows;
}

/** Events with no dated stage: all-year contests and programs without announced dates. */
export function undatedEvents(data) {
  const dated = new Set((data.stages || []).map((s) => s.event_id));
  return (data.events || []).filter((e) => e.status !== 'hidden' && !dated.has(e.event_id));
}

/** Only https links are shown. Returns the URL or ''. */
export function safeUrl(value) {
  try {
    const url = new URL(String(value || '').trim());
    return url.protocol === 'https:' ? url.href : '';
  } catch {
    return '';
  }
}
