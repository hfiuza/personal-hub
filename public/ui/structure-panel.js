// The panel of a project or an initiative.
import { KIND, PROJECT_STATUS, esc } from '../core.js';
import * as PG from '../pages/index.js';
import { S, mutate, uid } from '../store.js';
import { $, guard, options, panel, toast } from './dom.js';
import { go } from './frame.js';
import { COLORS } from './look.js';
import { project } from './lookup.js';
import { ui } from './state.js';

export function openThing(kind, id, init = '') {
  const x = id ? S[kind + 's'].find(y => y.id === id) : null,
    p = kind === 'project';
  panel(
    `<form data-form="thing" data-kind2="${kind}" data-id="${id || ''}"><div class="top"><span>${x ? 'Edit' : 'New'} ${kind}</span><button type="button" data-a="close">Close</button></div><div class="f"><label class="w">Name<input id="tn" required value="${esc(x?.name)}"></label>${p ? `<label class="w">Initiative<select id="ti">${options([['', 'None'], ...S.initiatives.map(i => [i.id, i.name])], x?.initiative_id || init)}</select></label><label>Holds<select id="tk">${options(KIND, x?.kind || 'tasks')}</select></label><label>ID prefix<input id="tkey" maxlength="6" placeholder="Automatic" value="${esc(x?.key)}"></label>` : ''}${id === 'inbox' ? '' : `<label>State<select id="ts">${options(PROJECT_STATUS, x?.status || 'active')}</select></label>`}<label>Target date<input type="date" id="td" value="${x?.target_date || ''}"></label><label>Colour<select id="tc">${options(
      COLORS.map((n, i) => [i, n]),
      x?.color ?? 0,
    )}</select></label><label class="w">About<textarea id="ta" rows="6">${esc(x?.summary)}</textarea></label></div><div class="end"><button class="btn main">Save</button>${x && id !== 'inbox' ? '<button type="button" class="btn danger" data-a="delthing">Delete</button>' : ''}</div></form>`,
  );
  if (!x) $('tn').focus();
}

export const structureActions = {
  newproject: d => {
    $('root').classList.remove('nav');
    openThing('project', '', d.init);
  },
  editproject: d => openThing('project', d.id),
  newinit: () => openThing('initiative'),
  editinit: d => openThing('initiative', d.id),
  delthing: () => {
    const { kind2: k, id } = $('panel').querySelector('form').dataset,
      back = [
        [k + 's', S[k + 's'].find(x => x.id === id)],
        ...(k === 'project' ? S.tasks.filter(t => t.project_id === id).map(t => ['tasks', t]) : []),
      ];
    $('panel').close();
    go('projects');
    mutate({ op: k + '.delete', [k]: id });
    toast(
      k === 'project'
        ? 'Project and its tasks deleted. Its pages are now unsorted.'
        : 'Initiative deleted, its projects stay',
      () => mutate({ op: k + '.restore', [k]: id, back }),
    );
  },
  topages: d =>
    guard(async () => {
      if (ui.busy) return;
      ui.busy = 'pages';
      try {
        const p = project(d.id);
        toast('Turning notes into pages…');
        const r = await PG.convert(d.id);
        go('p-' + d.id);
        toast(
          `${r.pages} pages made from ${p.name}.${r.kept ? ` ${r.kept} dated items also stay as reminders.` : ''}`,
          () => {
            r.undo();
            go('p-' + d.id);
          },
        );
      } finally {
        ui.busy = '';
      }
    }),
};

export const thingForms = {
  thing: f => {
    const { kind2: k, id } = f.dataset,
      set = {
        name: $('tn').value.trim(),
        summary: $('ta').value,
        target_date: $('td').value,
        color: +$('tc').value,
        ...($('ts') ? { status: $('ts').value } : {}),
      },
      nid = id || uid();
    if (k === 'project') {
      set.initiative_id = $('ti').value;
      set.kind = $('tk').value;
      if ($('tkey').value) set.key = $('tkey').value.toUpperCase();
    }
    $('panel').close();
    mutate({ op: k + '.save', [k]: nid, set });
    if (!id) go((k === 'project' ? 'p-' : 'i-') + nid);
  },
};
