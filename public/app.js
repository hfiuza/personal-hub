// Starts the app: connects clicks, keys and typing to what they do, and keeps it up to date.
import { HOUR, PRIORITY, STATUS, esc } from './core.js';
import * as PG from './pages/index.js';
import * as SB from './side.js';
import { S, mutate, net, onChange, onProblem, refresh, send, uid } from './store.js';
import { actions, forms } from './ui/actions.js';
import { $, links, options, panel, toast } from './ui/dom.js';
import { draw, fromHash, go, hint } from './ui/frame.js';
import { COLORS, DARK, tone } from './ui/look.js';
import { order, taskBy, today } from './ui/lookup.js';
import { choose, found, help, onMenuInput, openMenu, paintMenu } from './ui/menu.js';
import { row } from './ui/pieces.js';
import { readNotion } from './ui/settings.js';
import { keepPrefs, prefs, ui } from './ui/state.js';
import { complete, removeTask, saveTask } from './ui/task-changes.js';
import { attach, openTask, setField } from './ui/task-panel.js';

let wasIn = null;

document.addEventListener(
  'pointerdown',
  () => {
    wasIn = document.activeElement?.closest?.('.ln') || null;
  },
  true,
); // a click on a link opens it, unless you're already writing on that line

// Writing would start on the way down, redraw the line and move the link away before the click lands. So a press on a link doesn't start it.
document.addEventListener('mousedown', e => {
  const l = e.target.closest?.('.ln [data-a]')?.closest('.ln');
  if (l && l !== wasIn && !e.button) e.preventDefault();
});

document.addEventListener('click', e => {
  if (!e.target.closest('#lm,.grip')) PG.closeMenu();
  const o = e.target.closest('[data-opt]');
  if (o) return choose(+o.dataset.opt);
  if (e.target === $('panel') || e.target === $('menu')) return e.target.close();
  if ($('root').classList.contains('nav') && !e.target.closest('#side,#burger'))
    $('root').classList.remove('nav');
  if (e.target.closest('.notes a')) return;
  if (wasIn && e.target.closest('.ln') === wasIn && e.target.closest('.lk') && !e.ctrlKey && !e.metaKey)
    return;
  const b = e.target.closest('[data-a]');
  if (b) {
    if (b.closest('.row') && b.dataset.a === 'task') ui.selected = b.dataset.id;
    actions[b.dataset.a](b.dataset);
  }
});

document.addEventListener('keydown', e => {
  const x = e.key === 'Enter' && e.target.closest?.('.chart [data-a]');
  if (x) {
    e.preventDefault();
    actions[x.dataset.a](x.dataset);
  }
});

document.addEventListener('submit', e => {
  const f = e.target.dataset.form;
  if (f) {
    e.preventDefault();
    forms[f](e.target);
  }
});

document.addEventListener('input', e => {
  if (e.target.closest?.('#view') && PG.onInput(e.target)) return;
  if (e.target.id === 'lq') {
    lib.libq = e.target.value;
    $('lg').innerHTML = PG.groups(ui.route.startsWith('t-') ? ui.route.slice(2) : '');
  }
  if (e.target.id === 'q') hint();
  if (e.target.id === 'mq') onMenuInput(e.target.value.trim());
});

document.addEventListener('change', e => {
  const t = e.target;
  if (t.dataset.chk) return PG.onCheck(t);
  if (t.id === 'llink' && t.value) return PG.linkPick(t.value);
  if (t.id === 'lby') {
    prefs.lib.by = t.value;
    keepPrefs();
    $('lg').innerHTML = PG.groups();
  }
  if (t.dataset.root) ui.notion.choice[t.dataset.root] = t.value;
  if (t.id === 'nzip' && t.files[0]) readNotion(t.files[0]);
  if (t.id === 'nfile') {
    attach([...t.files]);
    t.value = '';
  }
  if (t.dataset.f) setField(t);
  if (t.dataset.pref) {
    prefs[t.dataset.key][t.dataset.pref] = t.value;
    keepPrefs();
    draw();
  }
  if (t.dataset.kind)
    mutate({ op: 'project.save', project: t.dataset.kind, set: { kind: t.checked ? 'knowledge' : 'tasks' } });
  if (t.id === 'qk') hint();
});

document.addEventListener('focusout', e => {
  if (e.target.closest?.('#view')) PG.onBlur(e.target);
  if (e.target.id === 'notes') {
    const t = taskBy(e.target.closest('[data-task]')?.dataset.task);
    if (t && $('nview')) {
      $('nview').innerHTML = e.target.value ? links(e.target.value) : '<span class="soft">Add notes</span>';
      $('nview').hidden = false;
      e.target.hidden = true;
    }
  }
});

$('panel').addEventListener('close', () => {
  if (S) draw();
});

$('toast').lastElementChild.onclick = () => {
  const u = ui.undo;
  $('toast').hidden = true;
  ui.undo = null;
  u?.();
};

let drag = '';

document.addEventListener('dragstart', e => {
  drag = e.target.closest?.('[data-drag]')?.dataset.drag || '';
});

document.addEventListener('dragover', e => {
  const c = e.target.closest('[data-col]');
  document.querySelectorAll('.over').forEach(x => x !== c && x.classList.remove('over'));
  if (drag && c) {
    e.preventDefault();
    c.classList.add('over');
  }
});

document.addEventListener('drop', e => {
  const c = e.target.closest('[data-col]');
  if (!drag || !c) return;
  e.preventDefault();
  const id = drag;
  drag = '';
  if (taskBy(id).status !== c.dataset.col)
    c.dataset.col === 'done'
      ? complete(id)
      : saveTask(id, { status: c.dataset.col }, STATUS.find(s => s[0] === c.dataset.col)[1]);
  else c.classList.remove('over');
});

let g = 0;

document.addEventListener('keydown', e => {
  const k = e.key.toLowerCase(),
    typing = /INPUT|TEXTAREA|SELECT/.test(e.target.tagName) || e.target.isContentEditable;
  if ((e.ctrlKey || e.metaKey) && k === 'k' && S) {
    e.preventDefault();
    $('panel').open && $('panel').close();
    return $('menu').open ? $('menu').close() : openMenu();
  }
  if (!$('menu').open && !$('panel').open && PG.onKey(e)) return;
  if ($('menu').open) {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      found.at =
        (found.at + (e.key === 'ArrowDown' ? 1 : -1) + found.options.length) % (found.options.length || 1);
      paintMenu();
    }
    if (e.key === 'Enter' && !e.isComposing) {
      e.preventDefault();
      choose(found.at);
    }
    return;
  }
  if (e.target.id === 'nview' && (e.key === 'Enter' || e.key === ' ')) {
    e.preventDefault();
    return actions.notes();
  }
  if (typing) {
    if (e.key === 'Escape' && e.target.id === 'q') e.target.blur();
    if (e.target.id === 'ptitle' && e.key === 'Enter') {
      e.preventDefault();
      e.target.blur();
    }
    if (e.target.id === 'cbody' && e.key === 'Enter' && (e.ctrlKey || e.metaKey))
      forms.comment(e.target.form);
    return;
  }
  if ((e.ctrlKey || e.metaKey) && k === 'z' && ui.undo) {
    e.preventDefault();
    return $('toast').lastElementChild.click();
  }
  if (e.ctrlKey || e.metaKey || e.altKey || $('panel').open || !S) return;
  if (g > Date.now() - 1200) {
    g = 0;
    const to = { t: 'today', u: 'upcoming', o: 'tree', c: 'calendar', j: 'journey', s: 'settings' }[k];
    if (to) {
      e.preventDefault();
      return go(to);
    }
  }
  const rows = [...document.querySelectorAll('#view [data-row]')].map(x => x.dataset.row),
    i = rows.indexOf(ui.selected),
    move = n => {
      e.preventDefault();
      if (!rows.length) return;
      ui.selected = rows[Math.min(rows.length - 1, Math.max(0, i < 0 ? 0 : i + n))];
      document.querySelectorAll('.sel').forEach(x => x.classList.remove('sel'));
      const r = document.querySelector(`#view [data-row="${ui.selected}"]`);
      r.classList.add('sel');
      r.scrollIntoView({ block: 'nearest' });
    };
  if (k === 'c' || k === 'n') {
    e.preventDefault();
    return $('q').focus();
  }
  if (k === 'g') {
    g = Date.now();
    return;
  }
  if (k === '/') {
    e.preventDefault();
    return openMenu();
  }
  if (k === '?') return help();
  if (k === 'j' || k === 'arrowdown') return move(1);
  if (k === 'k' || k === 'arrowup') return move(-1);
  if (k === 'b') {
    const key = document.querySelector('[data-a=board]')?.dataset.id;
    if (key) actions.board({ id: key });
    return;
  }
  const t = taskBy(ui.selected);
  if (!t || i < 0) return;
  if (e.key === 'Enter' && !e.target.closest('button,a')) {
    e.preventDefault();
    openTask(ui.selected);
  } else if (k === 'e') {
    const n = rows[i + 1] || rows[i - 1] || '';
    complete(ui.selected);
    ui.selected = n;
    draw();
  } else if (/^[0-4]$/.test(k)) saveTask(ui.selected, { priority: +k }, PRIORITY.find(p => p[0] === +k)[1]);
  else if (k === 's') {
    const o = ['backlog', 'todo', 'doing'],
      n = o[(o.indexOf(t.status) + 1) % 3];
    saveTask(ui.selected, { status: n }, STATUS.find(s => s[0] === n)[1]);
  } else if (k === 'd') saveTask(ui.selected, { deadline: today() }, 'Due today');
  else if (e.key === 'Delete' || e.key === 'Backspace') removeTask(ui.selected);
});

export const lib = {
  esc,
  prefs,
  keepPrefs,
  options,
  toast,
  go,
  draw,
  panel,
  row,
  order,
  uid,
  today,
  DARK,
  COLORS,
  tone: i => DARK[tone(i)],
  libq: '',
  redrawPage: () => {
    const s = $('main').scrollTop;
    PG.flush();
    $('view').innerHTML = PG.view(ui.route.slice(2));
    $('main').scrollTop = s;
  },
};

SB.start({ prefs, keepPrefs, draw, toast, toneNo: tone });

PG.init(lib);

document.addEventListener('paste', e => {
  if (!$('panel').open) return PG.onPaste(e);
  const files = [...(e.clipboardData?.files || [])];
  if (files.length && !e.clipboardData.getData('text/plain')) {
    e.preventDefault();
    attach(files);
  }
});

document.addEventListener('drop', e => {
  if (drag) return;
  if (!$('panel').open) return PG.onDrop(e);
  if (e.dataTransfer?.files.length) {
    e.preventDefault();
    attach([...e.dataTransfer.files]);
  }
});

document.addEventListener('dragover', e => {
  if (e.dataTransfer?.types.includes('Files') && ($('doc') || $('panel').open)) e.preventDefault();
});

addEventListener('pagehide', PG.flush);

onChange(() => {
  if (!$('panel').open) draw();
  else if (net.signedOut) {
    $('panel').close();
    draw();
  }
});

onProblem(m => toast('Not saved: ' + m));

addEventListener('popstate', fromHash);

addEventListener('hashchange', fromHash);

addEventListener('online', () => {
  send();
});

document.addEventListener('visibilitychange', () => {
  document.hidden ? PG.flush() : refresh();
});

setInterval(() => {
  if (!document.hidden && !net.signedOut) refresh();
}, 30000);

navigator.serviceWorker?.addEventListener('message', e => e.data?.open && openTask(e.data.open));

// A new version replaces the open one by itself, but never while something is being written or open.
const sw = navigator.serviceWorker;

let had = !!sw?.controller;

let stale = false;

const writing = () =>
  $('panel').open ||
  $('menu').open ||
  $('q')?.value ||
  document.activeElement?.isContentEditable ||
  /INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName);

const renew = () => {
  if (stale && !ui.busy && !ui.notion && !writing()) location.reload();
};

const newer = () =>
  sw
    ?.getRegistration()
    .then(r => r?.update())
    .catch(() => {});

sw?.addEventListener('controllerchange', () => {
  stale = had;
  had = true;
  renew();
});

sw?.register('/sw.js', { updateViaCache: 'none' }).catch(() => {});

document.addEventListener('visibilitychange', () => {
  if (!document.hidden) {
    renew();
    newer();
  }
});

setInterval(renew, 5000);

setInterval(newer, HOUR);

const hadData = !!S;
fromHash();
refresh().then(() => {
  if (!hadData && S) fromHash();
});
