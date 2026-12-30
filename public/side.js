// The sidebar with a mouse: drag its edge to resize it, drag what is in it to move or reorder.
import { S, mutate } from './store.js';
const $ = i => document.getElementById(i),
  MIN = 220,
  MAX = 640,
  START = 300,
  LIST = { i: 'initiatives', p: 'projects', t: 'tasks', n: 'pages' };
const OP = {
  i: (id, set) => ({ op: 'initiative.save', initiative: id, set }),
  p: (id, set) => ({ op: 'project.save', project: id, set }),
  t: (id, set) => ({ op: 'task.save', task: id, set }),
  n: (id, set) => ({ op: 'page.save', page: id, set }),
};
const get = (k, id) => S[LIST[k]].find(x => x.id === id),
  split = v => [v[0], v.slice(2)];
let C;

/* ---- width ---- */
export const hidden = () => !!C.prefs.side?.hide;
export function width(w) {
  const s = (C.prefs.side ||= {});
  if (w !== undefined) {
    s.hide = w < MIN * 0.6;
    if (!s.hide) s.w = Math.round(Math.min(MAX, Math.max(MIN, w)));
  }
  const v = s.w || START;
  $('root').style.setProperty('--sw', v + 'px');
  $('root').classList.toggle('noside', !!s.hide);
  $('grab')?.setAttribute('aria-valuenow', v);
}
export const toggle = () => {
  const s = (C.prefs.side ||= {});
  s.hide = !s.hide;
  width();
  C.keepPrefs();
  C.draw();
};
export const grab = `<div id="grab" role="separator" tabindex="0" aria-orientation="vertical" aria-label="Sidebar width" aria-valuemin="${MIN}" aria-valuemax="${MAX}" title="Drag to resize. Double-click to reset."></div>`;

/* ---- moving things: where = { init | project, near, after } ---- */
/** New sort numbers that put `x` next to `near` (or last), touching as few items as possible. */
export function sorted(list, x, near, after) {
  const a = list.filter(y => y.id !== x.id),
    at = near ? a.findIndex(y => y.id === near) + (after ? 1 : 0) : a.length,
    l = a[at - 1],
    r = a[at];
  if (!l && !r) return { [x.id]: x.sort };
  const m = !l ? r.sort - 1000 : !r ? l.sort + 1000 : (l.sort + r.sort) / 2;
  if ((!l || l.sort < m) && (!r || m < r.sort) && a.every((y, i) => !i || a[i - 1].sort <= y.sort))
    return { [x.id]: m };
  return Object.fromEntries([...a.slice(0, at), x, ...a.slice(at)].map((y, i) => [y.id, (i + 1) * 1000]));
}
function commit(k, sets, msg) {
  const ids = Object.keys(sets).filter(id => Object.entries(sets[id]).some(([f, v]) => get(k, id)[f] !== v));
  if (!ids.length) return;
  const back = ids.map(id =>
    OP[k](id, Object.fromEntries(Object.keys(sets[id]).map(f => [f, get(k, id)[f]]))),
  );
  mutate(...ids.map(id => OP[k](id, sets[id])));
  C.toast(msg, () => mutate(...back));
}
export function move(k, id, w) {
  const x = get(k, id),
    sets = {};
  if (!x) return;
  const put = (a, more) => {
    for (const [i, sort] of Object.entries(sorted(a, x, w.near, w.after))) sets[i] = { sort };
    Object.assign((sets[id] ||= {}), more);
  };
  if (k === 'i') {
    put(S.initiatives);
    for (const i of S.initiatives) if (!i.color && C.toneNo(i)) (sets[i.id] ||= {}).color = C.toneNo(i);
    return commit(k, sets, `${x.name} moved`);
  } // colours stay with their initiative
  if (k === 'p') {
    put(
      S.projects.filter(p => p.initiative_id === w.init),
      { initiative_id: w.init },
    );
    return commit(
      k,
      sets,
      x.initiative_id === w.init
        ? `${x.name} moved`
        : `${x.name} moved to ${get('i', w.init)?.name || 'Not sorted yet'}`,
    );
  }
  if (k === 't') {
    if (x.project_id !== w.project)
      commit(k, { [id]: { project_id: w.project, parent_id: '' } }, `Moved to ${get('p', w.project).name}`);
    return;
  }
  const set = w.project
      ? { project_id: w.project, initiative_id: '' }
      : { project_id: '', initiative_id: w.init },
    same = x.project_id === set.project_id && x.initiative_id === set.initiative_id;
  if (same && !w.near) return;
  put(
    S.pages.filter(
      p => !p.parent_id && p.project_id === set.project_id && p.initiative_id === set.initiative_id,
    ),
    { ...set, parent_id: '' },
  );
  commit(
    k,
    sets,
    same
      ? `${x.title} moved`
      : `Moved to ${get(w.project ? 'p' : 'i', w.project || w.init)?.name || 'Not sorted yet'}`,
  );
}
/** What would happen if `k:id` were dropped on this element, and where to draw the mark. */
function target(k, id, el, y) {
  if (!el?.closest('#side .map')) return null;
  const half = b => {
      const r = b.getBoundingClientRect();
      return y > r.top + r.height / 2;
    },
    ini = el.closest('.ini'),
    proj = el.closest('.proj'),
    init = ini?.dataset.init,
    pid = proj?.dataset.proj,
    leaf = el.closest('.lp');
  if (!ini) return null;
  if (k === 'i') {
    if (!init || init === id) return null;
    const after = half(ini);
    return { el: ini, mark: after ? 'after' : 'before', w: { near: init, after } };
  }
  if (k === 'p') {
    if (pid === id) return null;
    if (proj) {
      const after = half(proj);
      return { el: proj, mark: after ? 'after' : 'before', w: { init, near: pid, after } };
    }
    return { el: ini.firstElementChild, mark: 'in', w: { init } };
  }
  if (k === 't')
    return proj && pid !== get('t', id)?.project_id ? { el: proj, mark: 'in', w: { project: pid } } : null;
  const to = proj ? { project: pid } : { init };
  if (leaf) {
    const near = split(leaf.dataset.mv)[1];
    if (near === id) return null;
    const after = half(leaf);
    return { el: leaf, mark: after ? 'after' : 'before', w: { ...to, near, after } };
  }
  return { el: proj || ini.firstElementChild, mark: 'in', w: to };
}
const MARKS = ['dz-in', 'dz-before', 'dz-after'],
  clear = () =>
    document.querySelectorAll('.dz-in,.dz-before,.dz-after').forEach(x => x.classList.remove(...MARKS));

export function start(ctx) {
  C = ctx;
  let d = null,
    skip = false;
  const stop = () => {
    if (d?.ghost) d.ghost.remove();
    clearInterval(d?.timer);
    d = null;
    clear();
    document.documentElement.classList.remove('dragging', 'resizing');
  };
  const show = () => {
    clear();
    d.to = target(d.k, d.id, document.elementFromPoint(d.x, d.y), d.y);
    d.to?.el.classList.add('dz-' + d.to.mark);
  };
  document.addEventListener('pointerdown', e => {
    skip = false;
    if (e.button || !e.isPrimary) return;
    if (e.target.id === 'grab') {
      e.preventDefault();
      d = { size: true };
      document.documentElement.classList.add('resizing');
      return;
    }
    const m =
      e.pointerType === 'mouse' && !e.target.closest('.tw,.hv') && e.target.closest('#side [data-mv]');
    if (!m) return;
    const [k, id] = split(m.dataset.mv);
    d = { k, id, x0: e.clientX, y0: e.clientY, name: m.dataset.name };
  });
  document.addEventListener('pointermove', e => {
    if (!d) return;
    if (!e.buttons) return stop();
    if (d.size) return width(e.clientX);
    d.x = e.clientX;
    d.y = e.clientY;
    if (!d.ghost) {
      if (Math.hypot(d.x - d.x0, d.y - d.y0) < 6) return;
      d.ghost = Object.assign(document.createElement('div'), { id: 'ghost', textContent: d.name });
      document.body.append(d.ghost);
      document.documentElement.classList.add('dragging');
      d.timer = setInterval(() => {
        const s = $('side'),
          r = s.getBoundingClientRect(),
          n = d.y < r.top + 50 ? -14 : d.y > r.bottom - 50 ? 14 : 0;
        if (n) {
          s.scrollTop += n;
          show();
        }
      }, 30);
    }
    d.ghost.style.transform = `translate(${d.x + 14}px,${d.y + 10}px)`;
    show();
  });
  document.addEventListener('pointerup', () => {
    if (!d) return;
    const { size, ghost, k, id, to } = d;
    stop();
    if (size) {
      C.keepPrefs();
      C.draw();
    } else if (ghost) {
      skip = true;
      setTimeout(() => {
        skip = false;
      });
      if (to) move(k, id, to.w);
    }
  });
  document.addEventListener('pointercancel', stop);
  document.addEventListener(
    'click',
    e => {
      if (skip) {
        skip = false;
        e.preventDefault();
        e.stopImmediatePropagation();
      }
    },
    true,
  ); // letting go is not a click
  document.addEventListener('dblclick', e => {
    if (e.target.id === 'grab') {
      width(START);
      C.keepPrefs();
    }
  });
  document.addEventListener(
    'keydown',
    e => {
      if (e.key === 'Escape' && d) {
        e.preventDefault();
        e.stopImmediatePropagation();
        return stop();
      }
      if ((e.ctrlKey || e.metaKey) && e.key === '\\') {
        e.preventDefault();
        return toggle();
      }
      const n = { ArrowLeft: -20, ArrowRight: 20 }[e.key];
      if (e.target.id === 'grab' && n) {
        e.preventDefault();
        width(Math.max(MIN, (C.prefs.side?.w || START) + n));
        return C.keepPrefs();
      }
      const m = e.altKey && /^Arrow(Up|Down)$/.test(e.key) && e.target.closest('#side [data-mv]');
      if (!m) return;
      const [k, id] = split(m.dataset.mv),
        down = e.key === 'ArrowDown',
        box = { i: '.ini', p: '.proj', n: '.lp' }[k];
      if (!box) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      const own = m.closest(box);
      let o = own;
      do o = down ? o.nextElementSibling : o.previousElementSibling;
      while (o && !o.matches(box));
      if (!o || (k === 'i' && !o.dataset.init)) return;
      const near = k === 'i' ? o.dataset.init : k === 'p' ? o.dataset.proj : split(o.dataset.mv)[1],
        proj = own.closest('.proj')?.dataset.proj,
        init = own.closest('.ini').dataset.init;
      move(k, id, { near, after: down, init, ...(k === 'n' && proj ? { project: proj } : {}) });
      const q = document.querySelector(`#side [data-mv="${m.dataset.mv}"]`);
      (q?.matches('button') ? q : q?.querySelector('.in,.pn'))?.focus();
    },
    true,
  );
}
