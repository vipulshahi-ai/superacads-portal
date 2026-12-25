// Names and rules for the resource library. Pure functions, shared by the page and the Node checks.

export const KINDS = {
  course: 'Courses',
  practice: 'Practice and problem sets',
  guide: 'Guides',
  tool: 'Tools',
  template: 'Templates to copy',
};

export const LEVELS = { start: 'Start here', next: 'Next step' };

/** Resources that match the track and the search text, grouped by kind, with "Start here" first. */
export function groupResources(resources, { track = 'all', query = '' } = {}) {
  const words = query.trim().toLowerCase();
  const order = Object.keys(LEVELS);
  const shown = resources.filter((r) => (track === 'all' || r.track === track)
    && (!words || `${r.title} ${r.summary}`.toLowerCase().includes(words)));
  return Object.keys(KINDS)
    .map((kind) => ({
      kind,
      items: shown.filter((r) => r.kind === kind).sort((a, b) => order.indexOf(a.level) - order.indexOf(b.level)),
    }))
    .filter((group) => group.items.length);
}
