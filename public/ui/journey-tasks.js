// The tasks behind the road: what is still due in the period, then what was done in it, crossed out.
import { esc, isOpen, localDate } from '../core.js';
import { S, ask } from '../store.js';
import { draw } from './frame.js';
import { dated, fmt, isWork, plainTitle, project, taskBy, tz } from './lookup.js';
import { statusIcon } from './look.js';
import { path, row } from './pieces.js';

/* What the server listed last: the app itself only holds the latest finished tasks. */
let listed = { key: '', v: '', rows: null },
  asking = '';
async function load(key, query) {
  const want = `${key} ${S.v}`;
  if (asking === want || (listed.key === key && listed.v === S.v)) return;
  asking = want;
  const v = S.v;
  try {
    const rows = await ask('journey/tasks?' + new URLSearchParams(query));
    if (asking !== want) return; // another period was chosen meanwhile
    listed = { key, v, rows };
    if (!document.getElementById('panel').open) draw();
  } catch {
    /* offline: the finished tasks on this device are shown */
  } finally {
    if (asking === want) asking = '';
  }
}

/** Done in the period, newest first: each time for a repeating task, once for the others. */
function doneRows({ from, to, id }) {
  const here = S.tasks
    .filter(
      t =>
        t.status === 'done' &&
        t.done_at &&
        (id ? t.project_id === id : project(t.project_id).kind !== 'knowledge'),
    )
    .map(t => ({
      id: t.id,
      title: t.title,
      project: t.project_id,
      day: localDate(tz(), t.done_at),
      at: t.done_at,
    }))
    .filter(x => x.day >= from && x.day <= to);
  if (!listed.rows || listed.key !== [from, to, id].join()) return here;
  // What changed on this device since the list arrived: just finished, reopened or deleted.
  const known = new Set(listed.rows.filter(x => !x.repeated).map(x => x.id)),
    reopened = x => !x.repeated && taskBy(x.id) && isOpen(taskBy(x.id));
  return [...here.filter(x => !known.has(x.id)), ...listed.rows.filter(x => !reopened(x))].sort(
    (a, b) => b.at - a.at,
  );
}

const CHECK = statusIcon({ status: 'done' });
function doneRow(x) {
  const body = `<span class="t">${esc(plainTitle(x))}</span><span class="when">${fmt(x.day, { weekday: 'short', day: 'numeric', month: 'short' }).replace(',', '')}</span><span class="m">${path(project(x.project))}</span>`;
  return `<div class="row done"><span class="st">${CHECK}</span>${taskBy(x.id) ? `<button class="go" data-a="task" data-id="${x.id}">${body}</button>` : `<span class="go">${body}</span>`}</div>`;
}

/** `total` is how many were done, which can be more than the list holds. */
export function journeyTasks({ from, to }, id, total) {
  load([from, to, id].join(), { from, to, project: id });
  const left = dated(d => d >= from && d <= to).filter(t => (id ? t.project_id === id : isWork(t))),
    done = doneRows({ from, to, id }),
    more = total - done.length;
  return `<section class="grp"><h2>Tasks</h2><p class="soft">${left.length} to do, ${Math.max(total, done.length)} done</p>${
    left.length || done.length
      ? `<div class="list scroll" data-keep="${[from, to, id].join()}" tabindex="0" role="region" aria-label="Tasks of this period">${left.map(t => row(t)).join('')}${done.map(doneRow).join('')}${more > 0 ? `<p class="empty">${more} more done, not listed here.</p>` : ''}</div>`
      : '<p class="empty">Nothing done yet, and nothing due in this period.</p>'
  }</section>`;
}
