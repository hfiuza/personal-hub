// The panel of one calendar event.
import { addDays, esc, localDate, parseRepeat, toRRule } from '../core.js';
import { S, ask, mutate, refresh, uid } from '../store.js';
import { $, guard, options, panel, toast } from './dom.js';
import { evDay, evTime, eventBy, today, tz } from './lookup.js';
import { span } from './task-changes.js';

export function openEvent(cal, id) {
  const e = id ? eventBy(cal, id) : null;
  if (id && !e) return toast('That event is no longer here');
  const w = S.calendars.filter(c => ['owner', 'writer'].includes(c.role));
  if (!e && !w.length) return toast('Connect a calendar in Settings first');
  const d = e ? evDay(e) : today(),
    last = e ? (e.all_day ? addDays(e.end, -1) : localDate(tz(), Date.parse(e.end))) : d,
    off = e?.locked ? 'disabled' : '';
  panel(
    `<form data-form="event" data-cal="${esc(cal || '')}" data-id="${esc(id || '')}"><div class="top"><span>${e ? 'Event' : 'New event'}${e ? ' · ' + esc(S.calendars.find(c => c.id === cal)?.name) : ''}</span><button type="button" data-a="close">Close</button></div><div class="f"><label class="w">Title<input id="et" required value="${esc(e?.title)}" ${off}></label><label>Starts<input type="date" id="ed" required value="${d}" ${off}></label><label>Time (empty for all day)<input type="time" id="eh" value="${e ? (e.all_day ? '' : evTime(e.start)) : '09:00'}" ${off}></label><label>Ends<input type="date" id="ed2" required value="${last}" ${off}></label><label>Time<input type="time" id="eh2" value="${e ? (e.all_day ? '' : evTime(e.end)) : '10:00'}" ${off}></label><label class="w">Place<input id="el" value="${esc(e?.location)}" ${off}></label>${e ? '' : `<label>Repeat<input id="er" placeholder="every week"></label><label>Calendar<select id="ec">${options(w.map(c => [c.id, c.name]))}</select></label>`}<label class="w">Notes<textarea id="en" rows="4" ${off}>${esc(e?.notes)}</textarea></label>${e?.series ? `<label class="w">This event repeats. Apply to<select id="es" ${off}><option value="">Only this one</option><option value="all">Every one</option></select></label>` : ''}</div>${e?.locked ? '<p class="soft">Only the organiser can change this event.</p>' : ''}${e?.guests ? `<p class="soft">${e.guests} guests. Manage them in Google Calendar.</p>` : ''}<div class="end">${e?.locked ? '' : '<button class="btn main">Save</button>'}${e?.link ? `<a class="btn" href="${esc(e.link)}" target="_blank" rel="noopener noreferrer">Open in Google</a>` : ''}${e && !e.locked ? '<button type="button" class="btn danger" data-a="delevent">Delete</button>' : ''}</div></form>`,
  );
}

export const eventActions = {
  event: d => openEvent(d.cal, d.id),
  newevent: () => openEvent(),
  delevent: () =>
    guard(async () => {
      const { cal, id } = $('panel').querySelector('form').dataset,
        e = eventBy(cal, id);
      if ($('es')?.value) {
        await ask('series', { cal, event: id, remove: true });
        refresh(true);
        toast('The whole series was deleted');
      } else {
        mutate({ op: 'event.delete', cal, event: id });
        toast('Event deleted', () =>
          mutate({
            op: 'event.save',
            cal,
            event: 'h' + uid(),
            set: {
              title: e.title,
              start: e.start,
              end: e.end,
              all_day: !!e.all_day,
              location: e.location,
              notes: e.notes,
              tz: tz(),
            },
          }),
        );
      }
      $('panel').close();
    }),
  dismiss: d => mutate({ op: 'conflict.dismiss', conflict: d.id }),
  restore: d => {
    mutate({ op: 'conflict.restore', conflict: d.id });
    toast('Restored');
  },
  sync: () =>
    guard(async () => {
      toast('Syncing…');
      for (let i = 0; i < 40; i++) {
        const r = await ask('sync', {});
        await refresh(true);
        if (r.off) return toast('Google Calendar is not set up yet');
        if (!r.more) {
          if (r.busy && i < 5) {
            await new Promise(f => setTimeout(f, 1500));
            continue;
          }
          break;
        }
      }
      toast(S.calendars.some(c => c.error) ? 'Sync had a problem. See Calendar.' : 'Calendar is up to date');
    }),
  disconnect: d =>
    guard(async () => {
      await ask('calendars/remove', { id: d.id });
      await refresh(true);
      toast('Disconnected. Events stay in Google.');
    }),
};

export const eventForms = {
  event: f =>
    guard(async () => {
      const { cal, id } = f.dataset,
        set = {
          title: $('et').value.trim(),
          location: $('el').value,
          notes: $('en').value,
          ...span($('ed').value, $('eh').value, $('eh2').value, $('ed2').value),
        };
      if ($('ed2').value < $('ed').value) return toast('The end is before the start');
      if ($('es')?.value) {
        await ask('series', { cal, event: id, set });
        await refresh(true);
        toast('The whole series was updated');
      } else {
        const e = id && eventBy(cal, id);
        if ($('er')?.value) {
          const r = parseRepeat($('er').value);
          if (!r) return toast('Try “every week” or “every mon, thu”');
          set.rrule = toRRule(r);
        }
        if (e && !!e.all_day === set.all_day && e.start === set.start && e.end === set.end)
          for (const k of ['start', 'end', 'all_day', 'tz']) delete set[k];
        mutate({ op: 'event.save', cal: id ? cal : $('ec').value, event: id || 'h' + uid(), set });
        const old = e && {
          title: e.title,
          start: e.start,
          end: e.end,
          all_day: !!e.all_day,
          location: e.location,
          notes: e.notes,
          tz: tz(),
        };
        toast('Saved', old && (() => mutate({ op: 'event.save', cal, event: id, set: old })));
      }
      $('panel').close();
    }),
};
