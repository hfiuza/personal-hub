// Finding pages, and where each one belongs.
import { esc, norm } from '../core.js';
import { S, bodies } from '../store.js';
import { app } from './context.js';

export const page = id => S.pages.find(p => p.id === id);

export const theme = id =>
  S.themes.find(t => t.id === id) || { id: '', name: 'Unsorted', color: 5, icon: 'folder' };

export const find = (title, id) =>
  (id && page(id) ? id : S.pages.find(p => norm(p.title) === norm(title))?.id) || '';

const haystack = p =>
  norm([p.title, ...p.tags, ...p.props.flat(), bodies.get(p.id)?.body || p.excerpt].join(' '));

export const search = q =>
  S.pages
    .filter(p => q.split(' ').every(w => haystack(p).includes(w)))
    .sort((a, b) => norm(b.title).includes(q) - norm(a.title).includes(q));

/** A subpage belongs where its topmost page belongs. */
export function place(p) {
  for (let i = 0; p?.parent_id && page(p.parent_id) && i < 12; i++) p = page(p.parent_id);
  const project = S.projects.find(x => x.id === p?.project_id) || null,
    initiative =
      S.initiatives.find(x => x.id === (project ? project.initiative_id : p?.initiative_id)) || null;
  return { project, initiative };
}

export const pair = v => ({
  initiative_id: v[0] === 'i' ? v.slice(2) : '',
  project_id: v[0] === 'p' ? v.slice(2) : '',
});

export const code = p => (p.project_id ? 'p-' + p.project_id : p.initiative_id ? 'i-' + p.initiative_id : '');

/** Choices for a select: every initiative, with its projects under it. */
export function placeOptions(sel, first = [['', 'Not sorted yet']]) {
  const ps = S.projects.filter(x => x.status !== 'archived' && x.id !== 'inbox'),
    loose = ps.filter(x => !S.initiatives.some(i => i.id === x.initiative_id));
  return (
    app.options(first, sel) +
    S.initiatives
      .map(
        i =>
          `<optgroup label="${esc(i.name)}">${app.options([['i-' + i.id, `${i.name} (the initiative itself)`], ...ps.filter(x => x.initiative_id === i.id).map(x => ['p-' + x.id, x.name])], sel)}</optgroup>`,
      )
      .join('') +
    (loose.length
      ? `<optgroup label="Projects without an initiative">${app.options(
          loose.map(x => ['p-' + x.id, x.name]),
          sel,
        )}</optgroup>`
      : '')
  );
}

export const inside = where =>
  S.pages
    .filter(p => !page(p.parent_id) && code(p) === where)
    .sort((a, b) => b.pinned - a.pinned || a.sort - b.sort || a.title.localeCompare(b.title));
