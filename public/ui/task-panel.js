// The panel of one task.
import { PRIORITY, STATUS, describeRepeat, esc, isOpen, parseQuick, parseRepeat } from '../core.js';
import { fileMark } from '../md.js';
import { S, ask, mutate, uid, upload } from '../store.js';
import { $, links, options, panel, toast } from './dom.js';
import { draw, go, hint } from './frame.js';
import { branches, day, live, project, ref, taskBy, taskNamed, today } from './lookup.js';
import { list, path } from './pieces.js';
import { keepPrefs, prefs, ui } from './state.js';
import { complete, quick, removeTask, saveTask, skip } from './task-changes.js';

const REMIND = [
  [0, 'At the time'],
  [10, '10 minutes before'],
  [30, '30 minutes before'],
  [60, '1 hour before'],
  [1440, '1 day before'],
];

export function openTask(id) {
  const t = taskNamed(id);
  if (!t)
    return ask('done?q=')
      .then(d => {
        const x = d.find(x => x.id === id || (x.num && ref(x) === id.toUpperCase()));
        if (x) {
          S.tasks.push({ comments: 0, ...x });
          openTask(x.id);
        } else toast('That task is no longer here');
      })
      .catch(e => toast(e.message));
  id = t.id;
  const know = project(t.project_id).kind === 'knowledge',
    kids = S.tasks.filter(x => x.parent_id === id).sort((a, b) => a.sort - b.sort),
    par = taskBy(t.parent_id),
    rep = describeRepeat(t.repeat);
  const REP = [
    ['', 'Never'],
    ['every day', 'Every day'],
    ['every weekday', 'Every weekday'],
    ['every week', 'Every week'],
    ['every month', 'Every month'],
    ['every year', 'Every year'],
  ];
  if (rep && !REP.some(r => r[0] === rep)) REP.push([rep, rep[0].toUpperCase() + rep.slice(1)]);
  REP.push(['?', 'Other…']);
  ui.selected = id;
  panel(`<div data-task="${id}"><div class="top"><span class="where">${path(project(t.project_id))}${know ? '' : `<span>${ref(t)}</span>`}${par ? ` · in <button data-a="task" data-id="${par.id}" style="padding:0;color:var(--ac)">${esc(par.title)}</button>` : ''}</span><button data-a="close">Close</button></div>
<textarea class="title" id="ptitle" data-f="title" rows="1" aria-label="Title">${esc(t.title)}</textarea>
<div class="f">${know ? '' : `<label>Status<select id="pstatus" data-f="status">${options(STATUS, t.status)}</select></label><label>Priority<select id="ppri" data-f="priority">${options(PRIORITY, t.priority)}</select></label>`}<label class="w">Project<select id="pproj" data-f="project_id">${options([['inbox', 'No project']], t.project_id)}${branches()
    .map(([i, ps]) => {
      const a = ps.filter(p => p.id !== 'inbox');
      return a.length
        ? `<optgroup label="${esc(i ? i.name : 'Not sorted yet')}">${options(
            a.map(p => [p.id, p.name]),
            t.project_id,
          )}</optgroup>`
        : '';
    })
    .join(
      '',
    )}${project(t.project_id).status === 'archived' ? options([[t.project_id, project(t.project_id).name]], t.project_id) : ''}</select></label><label class="lead">Deadline<input type="date" id="pdead" data-f="deadline" value="${t.deadline}"></label><label>Date, same day as the deadline<input type="date" id="pdate" data-f="due_date" value="${t.due_date}"></label><label>Time<input type="time" id="ptime" data-f="due_time" value="${t.due_time}"></label>${t.due_date ? `<label>Repeat<select id="prep" data-f="repeat">${options(REP, rep)}</select></label>${t.due_time ? `<label>Reminder<select id="prem" data-f="remind_before">${options(REMIND.some(r => r[0] === t.remind_before) ? REMIND : [...REMIND, [t.remind_before, t.remind_before + ' minutes before']], t.remind_before)}</select></label>` : ''}` : ''}${t.repeat_text && !t.repeat ? `<p class="w late">In Todoist this repeated “${esc(t.repeat_text)}”. Choose a repeat above.</p>` : ''}<label>Section<input id="psec" data-f="section" value="${esc(t.section)}" list="secs"></label><datalist id="secs">${[...new Set(S.tasks.filter(x => x.project_id === t.project_id && x.section).map(x => x.section))].map(s => `<option value="${esc(s)}">`).join('')}</datalist><label class="w">Labels, separated by commas<input id="plab" data-f="labels" value="${esc(t.labels.join(', '))}"></label></div>
<h2>Notes</h2><div id="nview" class="notes" tabindex="0" role="button" aria-label="Edit notes" data-a="notes">${t.notes ? links(t.notes) : '<span class="soft">Add notes</span>'}</div><textarea id="notes" data-f="notes" hidden aria-label="Notes">${esc(t.notes)}</textarea><label class="btn" for="nfile" style="margin-top:8px">Add image or file</label><input type="file" id="nfile" multiple class="off">
<h2>${know ? 'Inside' : 'Subtasks'}</h2>${kids.length ? list(kids, { project: true }) : ''}<form data-form="sub" class="inline" style="margin-top:8px"><input id="subq" placeholder="${know ? 'Add a note inside' : 'Add a subtask'}" aria-label="Add inside this" autocomplete="off"><button class="btn">Add</button></form>
<h2>Comments</h2><div id="cms">${t.comments ? '<p class="soft">Loading…</p>' : ''}</div><form data-form="comment" style="display:grid;gap:8px"><textarea id="cbody" rows="2" aria-label="Write a comment" placeholder="Write a comment"></textarea><div><button class="btn">Comment</button></div></form>
<div class="end">${know ? '' : `<button class="btn main" data-a="complete" data-id="${id}">${isOpen(t) ? 'Complete' : 'Reopen'}</button>`}${!know && t.repeat && isOpen(t) ? `<button class="btn" data-a="skip" data-id="${id}">Skip this time</button>` : ''}<button class="btn danger" data-a="deltask" data-id="${id}">Delete</button></div></div>`);
  if (t.comments) loadComments(id);
}

/** Uploads images and files and puts them at the end of the notes of the open task. */
export async function attach(files) {
  const id = document.querySelector('#panel[open] [data-task]')?.dataset.task;
  if (!id || !files.length) return;
  if (S.drive !== 'on') return toast('Connect Google Drive in Settings to add images and files');
  for (const f of files) {
    toast(`Uploading ${f.name || 'image'}…`);
    try {
      const mark = fileMark(await upload(f, f.name)),
        here = document.querySelector(`#panel[open] [data-task="${id}"]`), // the panel may show another task by now
        old = here ? $('notes').value : taskBy(id)?.notes;
      if (old === undefined) return toast('That task is no longer here');
      const notes = old.trimEnd() + (old.trim() ? '\n\n' : '') + mark;
      saveTask(id, { notes });
      if (here) {
        $('notes').value = notes;
        $('nview').innerHTML = links(notes);
      }
      toast('Added');
    } catch (e) {
      return toast(e.message);
    }
  }
}

const loadComments = id =>
  ask('comments?task=' + encodeURIComponent(id))
    .then(c => {
      if (document.querySelector(`[data-task="${id}"]`))
        $('cms').innerHTML = c
          .map(
            x =>
              `<div class="cm"><small>${new Date(x.created_at).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' })}</small> <button data-a="delcomment" data-id="${x.id}" data-task="${id}" class="soft" style="min-height:28px">Delete</button><br>${links(x.body)}${/^https?:/.test(x.file_url) ? `<br><a href="${esc(x.file_url)}" target="_blank" rel="noopener noreferrer">${esc(x.file_name || 'Attachment')}</a>` : ''}</div>`,
          )
          .join('');
    })
    .catch(e => {
      if ($('cms')) $('cms').textContent = e.message;
    });

export function setField(el) {
  const id = el.closest('[data-task]').dataset.task,
    t = taskBy(id),
    f = el.dataset.f;
  let v = el.value;
  if (!t) return;
  if (f === 'title' && !v.trim()) {
    el.value = t.title;
    return;
  }
  if (f === 'priority' || f === 'remind_before') v = +v;
  if (f === 'labels')
    v = [
      ...new Set(
        v
          .split(',')
          .map(x => x.trim())
          .filter(Boolean),
      ),
    ];
  if (f === 'repeat') {
    if (v === '?') {
      el.outerHTML = '<input id="prep" data-f="repeat" placeholder="every mon, thu" value="">';
      $('prep').focus();
      return;
    }
    const r = v ? parseRepeat(v) : null;
    if (v && !r) return toast('Try “every 2 weeks”, “every mon, thu” or “every 15th”');
    v = r;
  }
  if (JSON.stringify(v) === JSON.stringify(t[f])) return;
  if (f === 'status' && v === 'done') {
    complete(id);
    return openTask(id);
  }
  const set = { [f]: v };
  if (f === 'due_time' && v && !t.due_date) set.due_date = day(t) || today();
  saveTask(id, set);
  if (f !== 'title' && f !== 'notes') {
    const top = $('panel').scrollTop,
      a = document.activeElement?.id;
    openTask(id);
    $('panel').scrollTop = top;
    if (a && $(a)) $(a).focus();
  }
}

export const taskActions = {
  task: d => openTask(d.id),
  complete: d => {
    complete(d.id);
    if ($('panel').open)
      document.querySelector(`#panel [data-task="${d.id}"]`)
        ? $('panel').close()
        : openTask(document.querySelector('#panel [data-task]').dataset.task);
  },
  skip: d => {
    skip(d.id);
    $('panel').close();
  },
  deltask: d => removeTask(d.id),
  notes: () => {
    $('nview').hidden = true;
    $('notes').hidden = false;
    $('notes').focus();
  },
  delcomment: d => {
    mutate({ op: 'comment.delete', comment: d.id, task: d.task });
    setTimeout(() => loadComments(d.task), 600);
  },
  addto: d => {
    go('p-' + d.id);
    $('q').focus();
  },
  board: d => {
    prefs[d.id].board = !prefs[d.id].board;
    keepPrefs();
    draw();
  },
  showdone: d => {
    prefs[d.id].done = !prefs[d.id].done;
    keepPrefs();
    draw();
  },
  more: d => {
    ui.limits[d.id] = (ui.limits[d.id] || 300) + 500;
    draw();
  },
};

export const taskForms = {
  quick: () => {
    if (quick($('q').value.trim(), $('qk').value)) $('q').value = '';
    else $('q').focus();
    hint();
  },
  sub: f => {
    const id = f.closest('[data-task]').dataset.task,
      r = parseQuick($('subq').value, today(), live());
    if (!r.title) return $('subq').focus();
    mutate({ op: 'task.save', task: uid(), set: { ...r, parent_id: id, project_id: taskBy(id).project_id } });
    openTask(id);
    $('subq').focus();
  },
  comment: f => {
    const id = f.closest('[data-task]').dataset.task,
      body = $('cbody').value.trim();
    if (!body) return;
    mutate({ op: 'comment.save', task: id, comment: uid(), body });
    $('cbody').value = '';
    $('cms').insertAdjacentHTML('beforeend', `<div class="cm">${links(body)}</div>`);
  },
};
