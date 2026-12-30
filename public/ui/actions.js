// Every button and form by name: `data-a="name"` calls actions.name, `data-form="name"` calls forms.name.
import { addDays } from '../core.js';
import * as PG from '../pages/index.js';
import * as SB from '../side.js';
import { S, send } from '../store.js';
import { $, wide } from './dom.js';
import { eventActions, eventForms } from './event-panel.js';
import { draw, go } from './frame.js';
import { journeyActions } from './journey.js';
import { today } from './lookup.js';
import { openMenu } from './menu.js';
import { settingsActions, settingsForms } from './settings.js';
import { keepPrefs, prefs } from './state.js';
import { structureActions, thingForms } from './structure-panel.js';
import { taskActions, taskForms } from './task-panel.js';

const navigationActions = {
  go: d => go(d.id),
  nav: () => (wide() ? SB.toggle() : $('root').classList.toggle('nav')),
  hideside: () => (wide() ? SB.toggle() : $('root').classList.remove('nav')),
  menu: () => {
    $('root').classList.remove('nav');
    openMenu();
  },
  close: () => $('panel').close(),
  twist: d => {
    (prefs.tree ||= {})[d.id] = !d.shut;
    keepPrefs();
    draw();
    document
      .querySelector(`${d.id[0] === 's' ? '#side' : '#view'} [data-a=twist][data-id="${d.id}"]`)
      ?.focus({ preventScroll: true });
  },
  twistall: d => {
    for (const p of S.projects) (prefs.tree ||= {})['m' + p.id] = d.id === 'shut';
    keepPrefs();
    draw();
  },
  chart: () => {
    prefs.chart = !(prefs.chart ?? wide());
    keepPrefs();
    draw();
  },
  calmove: d => {
    prefs.calFrom = +d.n ? addDays(prefs.calFrom || today(), +d.n) : '';
    draw();
  },
  retry: () => send(),
};

export const actions = {
  ...navigationActions,
  ...taskActions,
  ...structureActions,
  ...eventActions,
  ...settingsActions,
  ...journeyActions,
  ...PG.actions,
};

export const forms = { ...taskForms, ...thingForms, ...eventForms, ...settingsForms, ...PG.forms };
