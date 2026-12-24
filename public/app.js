import { addDays, describeRepeat, isOpen, KIND, localDate, localTime, norm, parseQuick, parseRepeat, PRIORITY, PROJECT_STATUS, STATUS, toRRule, weekday, zonedToUtc } from './core.js';
import * as PG from './pages.js';
import { S, ask, forget, mutate, net, onChange, onProblem, refresh, send, uid, upload, waiting } from './store.js';
const $ = i => document.getElementById(i), esc = s => String(s ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const DARK = ['#0e6f78', '#9c430f', '#3458b8', '#665900', '#54479a', '#475f6b', '#256b45', '#933a31'], COLORS = ['Teal', 'Orange', 'Blue', 'Olive', 'Violet', 'Slate', 'Green', 'Brick'];
const COL = ['#0f8a94', '#c2561a', '#4a74d8', '#9a8300', '#7a6bd0', '#6b8593', '#2f8f5b', '#b0483c'];
const tz = () => S?.tz || Intl.DateTimeFormat().resolvedOptions().timeZone, today = () => localDate(tz());
const fmt = (d, o) => new Date(d + 'T12:00:00').toLocaleDateString('en-GB', o);
const nice = d => !d ? '' : d === today() ? 'Today' : d === addDays(today(), 1) ? 'Tomorrow' : d === addDays(today(), -1) ? 'Yesterday' : fmt(d, { weekday: 'short', day: 'numeric', month: 'short', ...(d.slice(0, 4) !== today().slice(0, 4) ? { year: 'numeric' } : {}) });
const prefs = (() => { try { return JSON.parse(localStorage.getItem('hub-prefs')) || {}; } catch { return {}; } })();
const keepPrefs = () => { try { localStorage.setItem('hub-prefs', JSON.stringify(prefs)); } catch {} };
let route = 'today', sel = '', undo = null, toastTimer, setup = null, busy = '', limits = {}, notion = null;
const project = id => S.projects.find(p => p.id === id) || { id: '', key: '?', name: 'Unknown', color: 5, kind: 'tasks' }, taskBy = id => S.tasks.find(t => t.id === id), eventBy = (cal, id) => S.events.find(e => e.id === id && e.cal === cal);
const ref = t => t.num ? `${project(t.project_id).key}-${t.num}` : project(t.project_id).key;
const isWork = t => project(t.project_id).kind !== 'knowledge' && project(t.project_id).status !== 'archived';
const order = (a, b) => (a.due_date || '9').localeCompare(b.due_date || '9') || (a.due_time || '99').localeCompare(b.due_time || '99') || (a.priority || 9) - (b.priority || 9) || a.sort - b.sort;
const options = (list, v) => list.map(([k, n]) => `<option value="${esc(k)}" ${String(k) === String(v) ? 'selected' : ''}>${esc(n)}</option>`).join('');
const live = () => S.projects.filter(p => p.status !== 'archived');
const evDay = e => e.all_day ? e.start : localDate(tz(), Date.parse(e.start)), evTime = v => localTime(tz(), Date.parse(v));
const toast = (m, u) => { undo = u || null; $('toast').hidden = false; $('toast').firstElementChild.textContent = m; $('toast').lastElementChild.hidden = !u; clearTimeout(toastTimer); toastTimer = setTimeout(() => { $('toast').hidden = true; undo = null; }, u ? 8000 : 5000); };
const guard = async f => { try { return await f(); } catch (e) { toast(e.message); } };

/* ---- actions ---- */
const FIELDS = ['project_id', 'parent_id', 'title', 'notes', 'status', 'priority', 'labels', 'section', 'due_date', 'due_time', 'deadline', 'duration', 'repeat', 'remind_before', 'sort'];
const copyOf = t => Object.fromEntries(FIELDS.map(k => [k, structuredClone(t[k])]));
const saveTask = (id, set, msg) => { const t = taskBy(id), old = Object.fromEntries(Object.keys(set).map(k => [k, structuredClone(t[k])])); mutate({ op: 'task.save', task: id, set }); if (msg) toast(msg, () => mutate({ op: 'task.save', task: id, set: old })); };
function complete(id) {
  const t = taskBy(id); if (!t) return;
  if (!isOpen(t)) return saveTask(id, { status: 'todo' }, 'Reopened');
  const old = copyOf(t), [op] = mutate({ op: 'task.complete', task: id }), n = taskBy(id);
  toast(t.repeat || old.repeat ? `Done. Next: ${nice(n.due_date)}` : 'Done', () => mutate({ op: 'task.uncomplete', task: id, completion: op.id, set: old }));
}
function removeTask(id) { const t = taskBy(id); if (!t) return; const gone = S.tasks.filter(x => { for (let p = x, i = 0; p && i < 20; i++) { if (p.id === id) return true; p = taskBy(p.parent_id); } }).map(x => ['tasks', x]); $('panel').close(); mutate({ op: 'task.delete', task: id }); toast('Deleted', () => mutate({ op: 'task.restore', task: id, back: gone })); }
function quick(text, event) {
  const cur = route.startsWith('p-') ? route.slice(2) : 'inbox', r = parseQuick(text, today(), live());
  if (!r.title) return toast('Add a title too');
  if (event) {
    const cal = S.calendars.find(c => ['owner', 'writer'].includes(c.role)) || S.calendars[0]; if (!cal) return toast('Connect a calendar in Settings first');
    const d = r.due_date || today(), set = { title: r.title, ...span(d, r.due_time, '', d) }; if (r.repeat) set.rrule = toRRule(r.repeat);
    const id = 'h' + uid(); mutate({ op: 'event.save', cal: cal.id, event: id, set }); return toast(`Event added: ${nice(d)}${r.due_time ? ' ' + r.due_time : ''}`, r.repeat ? null : () => mutate({ op: 'event.delete', cal: cal.id, event: id }));
  }
  const id = uid(); mutate({ op: 'task.save', task: id, set: { ...r, project_id: r.project_id || cur, ...(route === 'today' && !r.due_date ? { due_date: today() } : {}) } });
  toast(`Added to ${project(taskBy(id).project_id).name}`, () => mutate({ op: 'task.delete', task: id }));
}
/** Date and times from the form → stored event times. No start time means all day. */
function span(d, t, endT, endD) {
  if (!t) return { all_day: true, start: d, end: addDays(endD && endD > d ? endD : d, 1) };
  const s = zonedToUtc(d, t, tz()), e = endT ? zonedToUtc(endD || d, endT, tz()) : s + 36e5;
  return { all_day: false, start: new Date(s).toISOString(), end: new Date(e <= s ? e + 864e5 : e).toISOString(), tz: tz() };
}

/* ---- pieces ---- */
const ICON = { backlog: '<circle cx="10" cy="10" r="7.500" stroke-dasharray="2.500 2.500"/>', todo: '<circle cx="10" cy="10" r="7.500"/>', doing: '<circle cx="10" cy="10" r="7.500"/><path d="M10 5.500a4.500 4.500 0 0 1 0 9z" fill="currentColor" stroke="none"/>', done: '<circle cx="10" cy="10" r="8.500" fill="currentColor" stroke="none"/><path d="M6.500 10.300l2.500 2.400 4.500-5" stroke="var(--card)"/>', canceled: '<circle cx="10" cy="10" r="7.500"/><path d="M7.500 7.500l5 5m0-5l-5 5"/>' };
const statusIcon = t => `<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="2" style="color:${t.priority === 1 ? 'var(--late)' : t.status === 'todo' || t.status === 'backlog' ? 'var(--soft)' : 'var(--ac)'}" aria-hidden="true">${ICON[t.status]}</svg>`;
function row(t, o = {}) {
  const know = project(t.project_id).kind === 'knowledge', kids = S.tasks.filter(x => x.parent_id === t.id), late = isOpen(t) && t.due_date && t.due_date < today();
  const meta = [t.due_date && `<span class="${late ? 'late' : ''}">${nice(t.due_date)}${t.due_time ? ' ' + t.due_time : ''}</span>`, t.repeat && describeRepeat(t.repeat), t.repeat_text && !t.repeat && `<span class="late">Check repeat: ${esc(t.repeat_text)}</span>`, t.priority > 0 && t.priority < 3 && PRIORITY.find(p => p[0] === t.priority)[1], kids.length && `${kids.filter(k => !isOpen(k)).length}/${kids.length} subtasks`, t.comments && `${t.comments} comment${t.comments > 1 ? 's' : ''}`, !o.project && esc(project(t.project_id).name), ...t.labels.map(l => `<span class="tag">${esc(l)}</span>`)].filter(Boolean);
  return `<div class="row ${isOpen(t) ? '' : 'done'} ${sel === t.id ? 'sel' : ''} ${o.sub ? 'sub' : ''}" data-row="${t.id}">${know ? '<span style="width:12px"></span>' : `<button class="st" data-a="complete" data-id="${t.id}" aria-label="${isOpen(t) ? 'Complete' : 'Reopen'} ${esc(t.title)}">${statusIcon(t)}</button>`}<button class="go" data-a="task" data-id="${t.id}">${know ? '' : `<span class="id">${ref(t)}</span>`}<span class="t">${esc(t.title)}</span><span class="m">${meta.join(' <span></span>')}</span></button></div>`;
}
const list = (a, o, none) => `<div class="list">${a.map(t => row(t, o)).join('') || `<p class="empty">${none || 'Nothing here.'}</p>`}</div>`;
/** Subtasks sit right under their parent when both are in the same list. */
function nest(a) { const ids = new Set(a.map(t => t.id)), out = [], put = (t, sub) => { out.push([t, sub]); a.filter(x => x.parent_id === t.id).forEach(x => put(x, true)); }; a.filter(t => !ids.has(t.parent_id)).forEach(t => put(t, false)); return out; }
const evRow = e => `<div class="row"><span class="time">${e.all_day ? 'All day' : evTime(e.start)}</span><button class="go" data-a="event" data-id="${esc(e.id)}" data-cal="${esc(e.cal)}"><span class="t">${esc(e.title)}</span><span class="m">${[!e.all_day && 'until ' + evTime(e.end), esc(e.location), (e.series || e.rrule) && 'repeats', e.pending && 'waiting for Google'].filter(Boolean).join(' <span></span>')}</span></button></div>`;
const eventsOn = d => S.events.filter(e => e.all_day ? e.start <= d && e.end > d : evDay(e) <= d && localDate(tz(), Date.parse(e.end) - 1) >= d).sort((a, b) => b.all_day - a.all_day || a.start.localeCompare(b.start));

/* ---- views ---- */
function taskView(title, all, key, inProject, extra = '') {
  const v = prefs[key] ||= { by: 'status', board: false, done: false }, cols = STATUS.filter(s => v.done || !['done', 'canceled'].includes(s[0]) || v.board && s[0] === 'done');
  const shown = all.filter(t => v.done || isOpen(t) || v.board && t.status === 'done').sort(order);
  const tools = `<div class="tools"><select data-pref="by" data-key="${key}" aria-label="Group by">${options([['status', 'By status'], ['due', 'By date'], ['priority', 'By priority'], [inProject ? 'section' : 'project', inProject ? 'By section' : 'By project'], ['label', 'By label']], v.by)}</select><button class="btn" data-a="board" data-id="${key}" aria-pressed="${v.board}">${v.board ? 'List' : 'Board'}</button><button class="btn" data-a="showdone" data-id="${key}">${v.done ? 'Hide done' : 'Show done'}</button>${extra}</div>`;
  let body;
  if (v.board) body = `<div class="board">${cols.map(([k, n]) => { const a = shown.filter(t => t.status === k), c = k === 'done' ? a.sort((x, y) => y.done_at - x.done_at).slice(0, 30) : a; return `<section class="col" data-col="${k}"><h2>${n} <small>${a.length}</small></h2>${c.map(t => `<div class="kard" draggable="true" data-drag="${t.id}">${row(t, { project: inProject })}</div>`).join('')}</section>`; }).join('')}</div>`;
  else {
    const g = new Map(), t0 = today(), put = (k, t) => g.set(k, [...(g.get(k) || []), t]);
    const heads = { status: cols.map(s => s[1]), priority: PRIORITY.map(p => p[1]), due: ['Overdue', 'Today', 'Next 7 days', 'Later', 'No date', 'Done'], project: S.projects.map(p => p.name) }[v.by];
    for (const t of shown) if (v.by === 'status') put(STATUS.find(s => s[0] === t.status)[1], t); else if (v.by === 'priority') put(PRIORITY.find(p => p[0] === t.priority)[1], t); else if (v.by === 'due') put(!isOpen(t) ? 'Done' : !t.due_date ? 'No date' : t.due_date < t0 ? 'Overdue' : t.due_date === t0 ? 'Today' : t.due_date <= addDays(t0, 7) ? 'Next 7 days' : 'Later', t); else if (v.by === 'label') (t.labels.length ? t.labels : ['No label']).forEach(l => put(l, t)); else put(v.by === 'project' ? project(t.project_id).name : t.section || 'No section', t);
    const keys = heads ? heads.filter((h, i) => g.has(h) && heads.indexOf(h) === i) : [...g.keys()].sort((a, b) => a.startsWith('No ') - b.startsWith('No ') || a.localeCompare(b));
    let left = limits[key] || 300; const total = shown.length;
    body = keys.map(k => { const a = nest(g.get(k)).slice(0, left); left -= a.length; return a.length ? `<section class="grp"><h2>${esc(k)} <small>${g.get(k).length}</small></h2><div class="list">${a.map(([t, sub]) => row(t, { project: inProject, sub })).join('')}</div></section>` : ''; }).join('') || '<div class="list"><p class="empty">No open tasks. Type in the box above to add one.</p></div>';
    if (total > (limits[key] || 300)) body += `<button class="btn" data-a="more" data-id="${key}">Show more</button>`;
  }
  return `<div class="head"><h1>${title}</h1>${tools}</div>${body}`;
}
const projectCard = p => { const a = S.tasks.filter(t => t.project_id === p.id), o = a.filter(isOpen).length, g = S.pages.filter(x => x.project_id === p.id).length; return `<button class="kbtn" data-a="go" data-id="p-${p.id}"><b><i class="dot" style="--c:${COL[p.color]}"></i>${esc(p.name)}</b><small>${[p.kind === 'knowledge' ? o && `${o} note${o === 1 ? '' : 's'}` : `${o} open task${o === 1 ? '' : 's'}`, g && `${g} page${g === 1 ? '' : 's'}`, p.status !== 'active' && PROJECT_STATUS.find(s => s[0] === p.status)[1], p.target_date && 'by ' + nice(p.target_date)].filter(Boolean).join(' · ') || 'Empty'}</small>${p.kind === 'knowledge' ? '' : `<span class="prog"><i style="width:${a.length ? Math.round(100 - o / a.length * 100) : 0}%"></i></span>`}</button>`; };
const VIEW = {
  today() {
    const t0 = today(), due = S.tasks.filter(t => isOpen(t) && t.due_date && t.due_date <= t0 && project(t.project_id).status !== 'archived').sort(order), doing = S.tasks.filter(t => t.status === 'doing' && isWork(t) && !due.includes(t)).sort(order), soon = S.tasks.filter(t => isOpen(t) && t.due_date > t0 && t.due_date <= addDays(t0, 7) && project(t.project_id).status !== 'archived').sort(order);
    return `<div class="head"><h1>${fmt(t0, { weekday: 'long', day: 'numeric', month: 'long' })}</h1></div><div class="two"><div><section class="grp"><h2>Tasks due <small>${due.length || ''}</small></h2>${list(due, {}, 'All clear for today.')}</section>${doing.length ? `<section class="grp"><h2>In progress</h2>${list(doing)}</section>` : ''}<section class="grp"><h2>Next 7 days</h2>${list(soon, {}, 'Nothing coming up.')}</section></div><div>${[0, 1].map(n => addDays(t0, n)).map(d => `<section class="grp"><h2>${d === t0 ? "Today's events" : 'Tomorrow'}</h2><div class="list">${eventsOn(d).map(evRow).join('') || `<p class="empty">${S.calendars.length ? 'No events.' : 'Connect Google Calendar in Settings to see events here.'}</p>`}</div></section>`).join('')}</div></div>`;
  },
  pages: () => PG.library(),
  tasks: () => taskView('All tasks', S.tasks.filter(isWork), 'all', false),
  projects() {
    const g = [...S.initiatives.map(i => [i, live().filter(p => p.initiative_id === i.id)]), [null, live().filter(p => !S.initiatives.some(i => i.id === p.initiative_id))]], arch = S.projects.filter(p => p.status === 'archived');
    return `<div class="head"><h1>Projects</h1><div class="tools"><button class="btn" data-a="newinit">New initiative</button><button class="btn main" data-a="newproject">New project</button></div></div>${g.filter(([i, a]) => i || a.length).map(([i, a]) => `<section class="grp"><h2>${i ? `<button data-a="go" data-id="i-${i.id}" style="padding:0;min-height:32px;font-weight:600">${esc(i.name)}</button>` : S.initiatives.length ? 'No initiative' : 'All projects'}</h2><div class="cards">${a.map(projectCard).join('') || '<p class="soft">No projects in this initiative yet.</p>'}</div></section>`).join('')}${arch.length ? `<details><summary>Archived (${arch.length})</summary><div class="cards" style="margin-top:10px">${arch.map(projectCard).join('')}</div></details>` : ''}`;
  },
  calendar() {
    const from = prefs.calFrom && prefs.calFrom >= addDays(today(), -31) ? prefs.calFrom : today(), days = [...Array(28)].map((_, i) => addDays(from, i)).filter(d => d === today() || eventsOn(d).length);
    return `<div class="head"><h1>Calendar</h1><div class="tools"><button class="btn" data-a="calmove" data-n="-28">Earlier</button><button class="btn" data-a="calmove" data-n="0">Today</button><button class="btn" data-a="calmove" data-n="28">Later</button><button class="btn main" data-a="newevent">New event</button></div></div>${S.calendars.filter(c => c.error).map(c => `<div class="bar"><span><b>${esc(c.name)}</b> isn't syncing: ${esc(c.error)}</span><button class="btn" data-a="sync">Try again</button></div>`).join('')}${S.conflicts.map(c => `<div class="bar"><span>${{ newer_in_google: 'Google had a newer edit, so your version was set aside', newer_in_hub: 'Your edit was newer, so Google’s version was set aside', deleted_in_google: 'This event was deleted in Google after you edited it' }[c.reason] || 'Google ' + esc(c.reason)}: <b>${esc(c.data.title)}</b>, ${nice(evDay(c.data))}${c.data.all_day ? '' : ' ' + evTime(c.data.start)}</span><span class="tools"><button class="btn" data-a="restore" data-id="${c.id}">Use this version</button><button class="btn" data-a="dismiss" data-id="${c.id}">Dismiss</button></span></div>`).join('')}${days.map(d => `<section class="grp"><h2>${nice(d)}</h2><div class="list">${eventsOn(d).map(evRow).join('') || '<p class="empty">No events.</p>'}</div></section>`).join('')}`;
  },
  settings() {
    if (!setup) { ask('setup').then(s => { setup = s; draw(); }).catch(() => {}); return '<div class="head"><h1>Settings</h1></div><p>Loading. This page needs a connection.</p>'; }
    const im = setup.import, st = im.stored;
    return `<div class="head"><h1>Settings</h1></div>
<section class="set"><h2>Google Calendar</h2>${calendarBox()}</section>
<section class="set"><h2>Import from Todoist</h2>${im.done || im.step ? `<p>${busy ? `Working: ${esc(im.step)}…` : im.done ? 'Import finished.' : 'Import paused.'} Found in Todoist → now in the hub: open tasks ${im.seen.open} → ${st.open || 0}, completed ${im.seen.done} → ${st.done || 0}, projects ${im.seen.projects} → ${st.projects}, comments ${im.seen.comments} → ${st.comments}.</p>${st.unclear ? `<p class="late">${st.unclear} repeating tasks have a rule I couldn't read. They are marked “Check repeat” in your lists.</p>` : ''}` : `<p>${im.ready ? 'Copies projects, sections, tasks, labels, repeats, comments and completed tasks. Nothing changes in Todoist.' : 'Add the TODOIST_TOKEN secret in Cloudflare first, then reload this page.'}</p>`}${im.ready ? `<button class="btn main" data-a="import" ${busy ? 'disabled' : ''}>${busy ? 'Importing…' : im.done ? 'Check for new items' : im.step ? 'Continue' : 'Start import'}</button>` : ''}</section>
<section class="set"><h2>Tasks or knowledge?</h2><p>Knowledge projects hold notes about people, places and ideas. They have no checkboxes and stay out of your task lists, and you can turn them into full pages from the project itself. Items with a date, such as a birthday, still show on Today. You can switch at any time.</p>${live().filter(p => p.id !== 'inbox').map(p => { const a = S.tasks.filter(t => t.project_id === p.id && isOpen(t)); return `<label><input type="checkbox" data-kind="${p.id}" ${p.kind === 'knowledge' ? 'checked' : ''}><span>${esc(p.name)} <small>${a.length} items, ${a.filter(t => t.due_date).length} with a date</small></span></label>`; }).join('') || '<p class="soft">Your projects will be listed here.</p>'}</section>
<section class="set"><h2>Import from Notion</h2>${notionBox()}</section>
<section class="set"><h2>Google Drive</h2>${S.drive === 'on' ? `<p>Connected. Images and files you add to pages go to the “Personal hub” folder in your Drive. The hub can only see files it put there itself.</p><p>${setup.backup?.running ? 'A backup is being written now.' : setup.backup?.last ? `Last backup: ${new Date(setup.backup.last).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' })}.` : 'No backup yet.'} A new one is made every night, and kept for 30 days.</p><div class="inline"><button class="btn" data-a="backup">Back up now</button><button class="btn" data-a="driveoff">Disconnect</button></div>` : `<p>${S.drive === 'error' ? '<span class="late">Google ended the connection. Please connect again.</span>' : 'Needed for images in pages and for the nightly backup. The hub asks only for access to files it creates itself.'}</p><a class="btn main" href="/auth/drive">Connect Google Drive</a>`}</section>
<section class="set"><h2>Reminders on this device</h2><p>You get a notification when a task with a time is due.</p><div class="inline"><button class="btn main" data-a="push">Turn on</button><button class="btn" data-a="pushoff">Turn off</button></div></section>
<section class="set"><h2>Edit from Claude</h2><p>In Claude, add a custom connector with this address, then approve it here:</p><code>${esc(setup.origin)}/mcp</code><p>In Claude Code:</p><code>claude mcp add --transport http hub ${esc(setup.origin)}/mcp</code></section>
<section class="set"><h2>Time zone and account</h2><form class="inline" data-form="tz"><input id="tz" value="${esc(tz())}" aria-label="Time zone"><button class="btn">Save</button></form><div class="inline"><a class="btn" href="/api/export">Download a backup</a><button class="btn" data-a="logout">Sign out</button><button class="btn danger" data-a="logoutall">Sign out everywhere</button></div></section>`;
  },
};
let calError = '';
const ext = (u, t) => `<a href="${u}" target="_blank" rel="noopener noreferrer">${t}</a>`;
function calendarBox() {
  if (!setup.robot) return '<p class="late">The hub has no Google key yet.</p><p>Add the secret <b>GOOGLE_SERVICE_ACCOUNT</b> in Cloudflare, press Deploy there, then reload this page.</p>';
  const list = S.calendars.map(c => { const rw = ['owner', 'writer'].includes(c.role), n = S.events.filter(e => e.cal === c.id).length; return `<div class="bar" style="background:var(--bg);margin:0"><span><b>${esc(c.name)}</b><br><small class="${c.error || !rw ? 'late' : ''}">${c.error ? 'Not syncing: ' + esc(c.error) : c.loading ? 'Loading events…' : rw ? `Connected, both ways. ${n} event${n === 1 ? '' : 's'} loaded.` : 'The hub can read this calendar but not change it. In step 2, set the permission to “Make changes to events”, then press Sync now.'}</small></span><button class="btn" data-a="disconnect" data-id="${esc(c.id)}">Disconnect</button></div>`; }).join('');
  const steps = `<p>Do this on a computer: Google's phone app can't share calendars. It takes three steps.</p><ol class="steps">
<li><b>Pick the calendar.</b> To try the hub safely first, ${ext('https://calendar.google.com/calendar/u/0/r/settings/createcalendar', 'create a spare calendar')}, name it “Hub test” and press <b>Create calendar</b>. Your real calendar can come later.</li>
<li><b>Let the hub in.</b> The hub has its own Google address. You share the calendar with it, as you would with a person.<div class="inline"><code>${esc(setup.robot)}</code><button class="btn" data-a="copyrobot">Copy address</button></div><ul><li>Open ${ext('https://calendar.google.com/calendar/u/0/r/settings', 'Google Calendar settings')}. In the left column, under <b>Settings for my calendars</b>, click the calendar's name.</li><li>Scroll to <b>Shared with</b> (or “Share with specific people or groups”) and press <b>Add people and groups</b>.</li><li>Paste the address. Under <b>Permissions</b>, choose <b>Make changes to events</b>. Press <b>Send</b>.</li></ul></li>
<li><b>Tell the hub which calendar it is.</b> On that same Google page, scroll down to <b>Integrate calendar</b> and copy the <b>Calendar ID</b>. For a spare calendar it is long and ends in <b>@group.calendar.google.com</b>. For your main calendar it is just your Gmail address. Paste it here:<form class="inline" data-form="cal"><input id="calid" placeholder="…@group.calendar.google.com" aria-label="Calendar ID" autocomplete="off" spellcheck="false"><button class="btn main">Connect</button></form>${calError ? `<p class="late" role="alert">${esc(calError)}</p>` : ''}</li></ol>`;
  return S.calendars.length ? `${list}<button class="btn" data-a="sync">Sync now</button><details ${calError ? 'open' : ''}><summary>Connect another calendar</summary>${steps}</details>` : steps;
}
function notionBox() {
  const n = notion;
  if (!n) return `<p>In Notion: <b>Settings → General → Export all workspace content</b>, as <b>Markdown &amp; CSV</b> with subpages. Then choose the .zip here, as it is. Nothing changes in Notion.</p><label class="btn main" for="nzip" style="justify-self:start">Choose the .zip</label><input type="file" id="nzip" accept=".zip,application/zip" class="off">`;
  if (n.busy) return `<p role="status">${esc(n.busy)}</p><p class="soft">Keep this page open.</p>`;
  if (n.done) return `<p>Imported ${n.done.pages} pages and ${n.done.files} files.</p>${n.done.failed.length ? `<p class="late">${n.done.failed.length} files could not be copied:</p><p class="soft">${n.done.failed.slice(0, 20).map(esc).join('<br>')}</p>` : ''}<div class="inline"><button class="btn main" data-a="go" data-id="pages">See my pages</button><button class="btn" data-a="notionreset">Import another file</button></div>`;
  const mb = n.plan.bytes / 1048576;
  return `<p>Found ${n.plan.nodes.length} pages in ${n.plan.texts} files. You don't have to sort them now: leave “Sort later” and move them afterwards, or ask Claude to.</p>${n.plan.roots.map(r => `<label class="pickrow"><span>${esc(r.title)} <small>${r.pages} page${r.pages === 1 ? '' : 's'}${r.db ? ', table' : ''}</small></span><select data-root="${r.id}">${PG.placeOptions(n.choice[r.id], [['keep', 'Sort later'], ['', 'Don’t import']])}</select></label>`).join('')}${n.plan.files.length ? `<p>${n.plan.files.length} images and files (${mb < 1 ? 'under 1' : Math.round(mb)} MB). ${S.drive === 'on' ? 'They will be copied to your Google Drive.' : '<span class="late">Connect Google Drive below first, or they will be left out.</span>'}</p>` : ''}<div class="inline"><button class="btn main" data-a="notionrun">Import</button><button class="btn" data-a="notionreset">Cancel</button></div>`;
}
function projectView(id) {
  const p = S.projects.find(x => x.id === id); if (!p) return '<h1>Project not found</h1>';
  const a = S.tasks.filter(t => t.project_id === id), i = S.initiatives.find(x => x.id === p.initiative_id), edit = `<button class="btn" data-a="editproject" data-id="${id}">Edit</button>`, about = `${i ? `<p><button data-a="go" data-id="i-${i.id}" style="padding:0;color:var(--ac)">${esc(i.name)}</button></p>` : ''}${p.summary ? `<p class="notes" style="cursor:auto;margin-bottom:12px;background:var(--card)">${links(p.summary)}</p>` : ''}`;
  if (p.kind !== 'knowledge') return `${about}<div class="head"><h1>${esc(p.name)}</h1><div class="tools">${edit}</div></div>${id === 'inbox' ? '' : PG.shelf('p-' + id)}${taskView('Tasks', a, 'p-' + id, true).replace('<h1>', '<h2>').replace('</h1>', '</h2>')}`;
  const g = Map.groupBy(a.filter(isOpen).sort((x, y) => x.sort - y.sort), t => t.section);
  return `${about}<div class="head"><h1>${esc(p.name)}</h1><div class="tools">${a.some(isOpen) ? `<button class="btn main" data-a="topages" data-id="${id}">Turn into pages</button>` : ''}${edit}</div></div>${PG.shelf('p-' + id)}${[...g].sort((x, y) => !!x[0] - !!y[0]).map(([k, x]) => `<section class="grp">${k ? `<h2>${esc(k)}</h2>` : ''}<div class="list">${nest(x).map(([t, sub]) => row(t, { project: true, sub })).join('')}</div></section>`).join('')}`;
}
function initiativeView(id) {
  const i = S.initiatives.find(x => x.id === id); if (!i) return '<h1>Initiative not found</h1>';
  const ps = live().filter(p => p.initiative_id === id), ids = new Set(ps.map(p => p.id)), tasks = S.tasks.filter(t => ids.has(t.project_id) && isWork(t)); prefs['i-' + id] ||= { by: 'project', board: false, done: false };
  return `<div class="head"><h1>${esc(i.name)}</h1><div class="tools"><button class="btn" data-a="editinit" data-id="${id}">Edit</button><button class="btn main" data-a="newproject" data-init="${id}">New project</button></div></div>${i.summary ? `<p class="notes" style="cursor:auto;margin-bottom:12px;background:var(--card)">${links(i.summary)}</p>` : ''}<section class="grp"><h2>Projects <small>${ps.length || ''}</small></h2>${ps.length ? `<div class="cards">${ps.map(projectCard).join('')}</div>` : '<div class="list"><p class="empty">No projects in this initiative yet.</p></div>'}</section>${PG.shelf('i-' + id)}${tasks.length ? taskView('Tasks', tasks, 'i-' + id, false).replace('<h1>', '<h2>').replace('</h1>', '</h2>') : ''}`;
}
const links = s => esc(s).replace(/\[([^\]\n]+)\]\((https?:&#47;&#47;|https?:\/\/)([^\s)]+)\)|(https?:\/\/[^\s<]+[^\s<.,;:!?)])/g, (m, n, a, b, u) => `<a href="${u || a + b}" target="_blank" rel="noopener noreferrer">${n || u}</a>`);

/* ---- page frame ---- */
function draw() {
  const root = $('root');
  if (!S || net.signedOut) {
    root.innerHTML = `<main class="login"><h1>Hub</h1><p>${net.signedOut ? 'Your tasks, projects and calendar in one private place.' : net.online ? 'Loading…' : 'Connect to the internet to open the hub for the first time.'}</p>${net.signedOut ? `<a class="btn main" href="/auth/login">Sign in with Google</a>${waiting() ? `<p>${waiting()} changes are waiting and will be sent after you sign in.</p>` : ''}` : ''}</main>`; return;
  }
  if (!$('main')) root.innerHTML = `<nav id="side" aria-label="Sections"></nav><div id="main"><div id="add"><form data-form="quick"><button type="button" id="burger" data-a="nav" aria-label="Open projects">☰</button><input id="q" autocomplete="off" aria-label="Quick add"><select id="qk" aria-label="Type"><option value="">Task</option><option value="e">Event</option></select><button class="btn main">Add</button></form><div id="hint"></div></div><main id="view"></main></div><nav id="tabs" aria-label="Main"></nav>`;
  const cur = id => route === id ? 'aria-current="page"' : '', n = f => S.tasks.filter(t => isOpen(t) && f(t)).length, t0 = today();
  const pb = (p, inn) => `<button class="${inn ? 'in' : ''}" data-a="go" data-id="p-${p.id}" ${cur('p-' + p.id)}><i class="dot" style="--c:${COL[p.color]}"></i>${esc(p.name)}${p.kind === 'knowledge' ? '' : `<span class="n">${n(t => t.project_id === p.id) || ''}</span>`}</button>`;
  const act = live().filter(p => p.id !== 'inbox' && p.status !== 'done'), loose = act.filter(p => !S.initiatives.some(i => i.id === p.initiative_id && i.status !== 'archived'));
  const top = $('side').scrollTop;
  $('side').innerHTML = `${[['today', 'Today', n(t => t.due_date && t.due_date <= t0)], ['p-inbox', 'Inbox', n(t => t.project_id === 'inbox')], ['tasks', 'All tasks', ''], ['pages', 'Pages', ''], ['calendar', 'Calendar', ''], ['projects', 'Projects', '']].map(([id, l, c]) => `<button data-a="go" data-id="${id}" ${cur(id)}>${l}<span class="n">${c || ''}</span></button>`).join('')}<button data-a="menu">Search<span class="n">Ctrl K</span></button>${S.initiatives.filter(i => i.status !== 'archived').map(i => `<h3><button data-a="go" data-id="i-${i.id}" ${cur('i-' + i.id)}>${esc(i.name)}</button></h3>${act.filter(p => p.initiative_id === i.id).map(p => pb(p, 1)).join('')}`).join('')}${loose.length || !S.initiatives.length ? `<h3>${S.initiatives.length ? 'Other projects' : 'Projects'}<button data-a="newproject">Add</button></h3>${loose.map(p => pb(p)).join('')}` : ''}<h3></h3><button data-a="go" data-id="settings" ${cur('settings')}>Settings</button>`;
  $('side').scrollTop = top;
  $('tabs').innerHTML = [['today', 'Today'], ['tasks', 'Tasks'], ['pages', 'Pages'], ['calendar', 'Calendar']].map(([id, l]) => `<button data-a="go" data-id="${id}" ${cur(id)}>${l}</button>`).join('') + '<button data-a="menu">Search</button>';
  $('burger').hidden = matchMedia('(min-width:900px)').matches;
  $('q').placeholder = route === 'calendar' ? 'Add: Dinner fri 20:00' : 'Add: Pay rent every 5th 18:00 #home p1';
  if (route.startsWith('n-') && PG.isOpen_(route.slice(2))) { hint(); return PG.update(); }
  const a = document.activeElement, keep = a?.id && $('view').contains(a) ? [a.id, a.value] : null, scroll = $('main').scrollTop;
  $('view').innerHTML = `${net.problem && waiting() ? `<div class="bar"><span><b>${waiting()} change${waiting() === 1 ? '' : 's'} not saved to the server yet:</b> ${esc(net.problem)} They are kept on this device and the hub keeps trying.</span><button class="btn" data-a="retry">Try now</button></div>` : ''}${!net.online || waiting() && !net.online ? `<div class="bar"><span>Offline.${waiting() ? ` ${waiting()} change${waiting() === 1 ? '' : 's'} will be sent when you reconnect.` : ' You can keep working.'}</span></div>` : ''}${route.startsWith('p-') ? projectView(route.slice(2)) : route.startsWith('i-') ? initiativeView(route.slice(2)) : route.startsWith('n-') ? PG.view(route.slice(2)) : route.startsWith('t-') ? PG.library(route.slice(2)) : (VIEW[route] || VIEW.today)()}`;
  if (keep && $(keep[0])) { $(keep[0]).value = keep[1]; $(keep[0]).focus(); }
  $('main').scrollTop = scroll;
  hint();
}
function hint() {
  const v = $('q')?.value.trim(); if (!$('hint')) return; if (!v) { $('hint').textContent = ''; return; }
  const r = parseQuick(v, today(), live()), ev = $('qk').value;
  $('hint').textContent = [r.title || '…', nice(r.due_date) || (ev || route === 'today' ? 'Today' : ''), r.due_time || (ev ? 'all day' : ''), describeRepeat(r.repeat), !ev && r.project_id && project(r.project_id).name, !ev && r.priority && PRIORITY.find(p => p[0] === r.priority)[1], !ev && r.labels.map(l => '@' + l).join(' ')].filter(Boolean).join(' · ');
}
function go(to, replace) { PG.flush(); PG.closeMenu(); if (to !== route) lib.libq = ''; route = to; sel = ''; $('root').classList.remove('nav'); if (location.hash.slice(1) !== to) history[replace ? 'replaceState' : 'pushState'](null, '', '#' + to); if (to === 'calendar' && $('qk')) $('qk').value = 'e'; else if ($('qk')) $('qk').value = ''; if (to === 'settings') setup = null; draw(); if ($('main')) $('main').scrollTop = 0; }
function fromHash() { PG.flush(); PG.closeMenu(); const h = decodeURIComponent(location.hash.slice(1)); if (h.startsWith('task-')) { go('today', true); return openTask(h.slice(5)); } if (h === 'new') { go('today', true); return $('q')?.focus(); } route = VIEW[h] || /^[pint]-/.test(h) ? h : 'today'; draw(); }

/* ---- side panel ---- */
const panel = html => { const p = $('panel'); p.innerHTML = html; if (!p.open) p.showModal(); };
const REMIND = [[0, 'At the time'], [10, '10 minutes before'], [30, '30 minutes before'], [60, '1 hour before'], [1440, '1 day before']];
function openTask(id) {
  const t = taskBy(id); if (!t) return ask('done?q=').then(d => { const x = d.find(x => x.id === id); if (x) { S.tasks.push({ comments: 0, ...x }); openTask(id); } else toast('That task is no longer here'); }).catch(e => toast(e.message));
  const know = project(t.project_id).kind === 'knowledge', kids = S.tasks.filter(x => x.parent_id === id).sort((a, b) => a.sort - b.sort), par = taskBy(t.parent_id), rep = describeRepeat(t.repeat);
  const REP = [['', 'Never'], ['every day', 'Every day'], ['every weekday', 'Every weekday'], ['every week', 'Every week'], ['every month', 'Every month'], ['every year', 'Every year']]; if (rep && !REP.some(r => r[0] === rep)) REP.push([rep, rep[0].toUpperCase() + rep.slice(1)]); REP.push(['?', 'Other…']);
  sel = id;
  panel(`<div data-task="${id}"><div class="top"><span>${esc(project(t.project_id).name)}${know ? '' : ' · ' + ref(t)}${par ? ` · in <button data-a="task" data-id="${par.id}" style="padding:0;color:var(--ac)">${esc(par.title)}</button>` : ''}</span><button data-a="close">Close</button></div>
<textarea class="title" id="ptitle" data-f="title" rows="1" aria-label="Title">${esc(t.title)}</textarea>
<div class="f">${know ? '' : `<label>Status<select id="pstatus" data-f="status">${options(STATUS, t.status)}</select></label><label>Priority<select id="ppri" data-f="priority">${options(PRIORITY, t.priority)}</select></label>`}<label class="w">Project<select id="pproj" data-f="project_id">${options(S.projects.filter(p => p.status !== 'archived' || p.id === t.project_id).map(p => [p.id, p.name]), t.project_id)}</select></label><label>Date<input type="date" id="pdate" data-f="due_date" value="${t.due_date}"></label><label>Time<input type="time" id="ptime" data-f="due_time" value="${t.due_time}"></label>${t.due_date ? `<label>Repeat<select id="prep" data-f="repeat">${options(REP, rep)}</select></label>${t.due_time ? `<label>Reminder<select id="prem" data-f="remind_before">${options(REMIND.some(r => r[0] === t.remind_before) ? REMIND : [...REMIND, [t.remind_before, t.remind_before + ' minutes before']], t.remind_before)}</select></label>` : ''}` : ''}${t.repeat_text && !t.repeat ? `<p class="w late">In Todoist this repeated “${esc(t.repeat_text)}”. Choose a repeat above.</p>` : ''}<label>Deadline<input type="date" id="pdead" data-f="deadline" value="${t.deadline}"></label><label>Section<input id="psec" data-f="section" value="${esc(t.section)}" list="secs"></label><datalist id="secs">${[...new Set(S.tasks.filter(x => x.project_id === t.project_id && x.section).map(x => x.section))].map(s => `<option value="${esc(s)}">`).join('')}</datalist><label class="w">Labels, separated by commas<input id="plab" data-f="labels" value="${esc(t.labels.join(', '))}"></label></div>
<h2>Notes</h2><div id="nview" class="notes" tabindex="0" role="button" aria-label="Edit notes" data-a="notes">${t.notes ? links(t.notes) : '<span class="soft">Add notes</span>'}</div><textarea id="notes" data-f="notes" hidden aria-label="Notes">${esc(t.notes)}</textarea>
<h2>${know ? 'Inside' : 'Subtasks'}</h2>${kids.length ? list(kids, { project: true }) : ''}<form data-form="sub" class="inline" style="margin-top:8px"><input id="subq" placeholder="${know ? 'Add a note inside' : 'Add a subtask'}" aria-label="Add inside this" autocomplete="off"><button class="btn">Add</button></form>
<h2>Comments</h2><div id="cms">${t.comments ? '<p class="soft">Loading…</p>' : ''}</div><form data-form="comment" style="display:grid;gap:8px"><textarea id="cbody" rows="2" aria-label="Write a comment" placeholder="Write a comment"></textarea><div><button class="btn">Comment</button></div></form>
<div class="end">${know ? '' : `<button class="btn main" data-a="complete" data-id="${id}">${isOpen(t) ? 'Complete' : 'Reopen'}</button>`}<button class="btn danger" data-a="deltask" data-id="${id}">Delete</button></div></div>`);
  if (t.comments) loadComments(id);
}
const loadComments = id => ask('comments?task=' + encodeURIComponent(id)).then(c => { if (document.querySelector(`[data-task="${id}"]`)) $('cms').innerHTML = c.map(x => `<div class="cm"><small>${new Date(x.created_at).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' })}</small> <button data-a="delcomment" data-id="${x.id}" data-task="${id}" class="soft" style="min-height:28px">Delete</button><br>${links(x.body)}${/^https?:/.test(x.file_url) ? `<br><a href="${esc(x.file_url)}" target="_blank" rel="noopener noreferrer">${esc(x.file_name || 'Attachment')}</a>` : ''}</div>`).join(''); }).catch(e => { if ($('cms')) $('cms').textContent = e.message; });
function setField(el) {
  const id = el.closest('[data-task]').dataset.task, t = taskBy(id), f = el.dataset.f; let v = el.value; if (!t) return;
  if (f === 'title' && !v.trim()) { el.value = t.title; return; }
  if (f === 'priority' || f === 'remind_before') v = +v;
  if (f === 'labels') v = [...new Set(v.split(',').map(x => x.trim()).filter(Boolean))];
  if (f === 'repeat') {
    if (v === '?') { el.outerHTML = '<input id="prep" data-f="repeat" placeholder="every mon, thu" value="">'; $('prep').focus(); return; }
    const r = v ? parseRepeat(v) : null; if (v && !r) return toast('Try “every 2 weeks”, “every mon, thu” or “every 15th”'); v = r;
  }
  if (JSON.stringify(v) === JSON.stringify(t[f])) return;
  if (f === 'status' && v === 'done') { complete(id); return openTask(id); }
  const set = { [f]: v }; if (f === 'due_time' && v && !t.due_date) set.due_date = today();
  saveTask(id, set);
  if (f !== 'title' && f !== 'notes') { const top = $('panel').scrollTop, a = document.activeElement?.id; openTask(id); $('panel').scrollTop = top; if (a && $(a)) $(a).focus(); }
}
function openEvent(cal, id) {
  const e = id ? eventBy(cal, id) : null; if (id && !e) return toast('That event is no longer here');
  const w = S.calendars.filter(c => ['owner', 'writer'].includes(c.role)); if (!e && !w.length) return toast('Connect a calendar in Settings first');
  const d = e ? evDay(e) : today(), last = e ? e.all_day ? addDays(e.end, -1) : localDate(tz(), Date.parse(e.end)) : d, off = e?.locked ? 'disabled' : '';
  panel(`<form data-form="event" data-cal="${esc(cal || '')}" data-id="${esc(id || '')}"><div class="top"><span>${e ? 'Event' : 'New event'}${e ? ' · ' + esc(S.calendars.find(c => c.id === cal)?.name) : ''}</span><button type="button" data-a="close">Close</button></div><div class="f"><label class="w">Title<input id="et" required value="${esc(e?.title)}" ${off}></label><label>Starts<input type="date" id="ed" required value="${d}" ${off}></label><label>Time (empty for all day)<input type="time" id="eh" value="${e ? e.all_day ? '' : evTime(e.start) : '09:00'}" ${off}></label><label>Ends<input type="date" id="ed2" required value="${last}" ${off}></label><label>Time<input type="time" id="eh2" value="${e ? e.all_day ? '' : evTime(e.end) : '10:00'}" ${off}></label><label class="w">Place<input id="el" value="${esc(e?.location)}" ${off}></label>${e ? '' : `<label>Repeat<input id="er" placeholder="every week"></label><label>Calendar<select id="ec">${options(w.map(c => [c.id, c.name]))}</select></label>`}<label class="w">Notes<textarea id="en" rows="4" ${off}>${esc(e?.notes)}</textarea></label>${e?.series ? `<label class="w">This event repeats. Apply to<select id="es" ${off}><option value="">Only this one</option><option value="all">Every one</option></select></label>` : ''}</div>${e?.locked ? '<p class="soft">Only the organiser can change this event.</p>' : ''}${e?.guests ? `<p class="soft">${e.guests} guests. Manage them in Google Calendar.</p>` : ''}<div class="end">${e?.locked ? '' : '<button class="btn main">Save</button>'}${e?.link ? `<a class="btn" href="${esc(e.link)}" target="_blank" rel="noopener noreferrer">Open in Google</a>` : ''}${e && !e.locked ? '<button type="button" class="btn danger" data-a="delevent">Delete</button>' : ''}</div></form>`);
}
function openThing(kind, id, init = '') {
  const x = id ? S[kind + 's'].find(y => y.id === id) : null, p = kind === 'project';
  panel(`<form data-form="thing" data-kind2="${kind}" data-id="${id || ''}"><div class="top"><span>${x ? 'Edit' : 'New'} ${kind}</span><button type="button" data-a="close">Close</button></div><div class="f"><label class="w">Name<input id="tn" required value="${esc(x?.name)}"></label>${p ? `<label class="w">Initiative<select id="ti">${options([['', 'None'], ...S.initiatives.map(i => [i.id, i.name])], x?.initiative_id || init)}</select></label><label>Holds<select id="tk">${options(KIND, x?.kind || 'tasks')}</select></label><label>ID prefix<input id="tkey" maxlength="6" placeholder="Automatic" value="${esc(x?.key)}"></label>` : ''}${id === 'inbox' ? '' : `<label>State<select id="ts">${options(PROJECT_STATUS, x?.status || 'active')}</select></label>`}<label>Target date<input type="date" id="td" value="${x?.target_date || ''}"></label><label>Colour<select id="tc">${options(COLORS.map((n, i) => [i, n]), x?.color ?? 0)}</select></label><label class="w">About<textarea id="ta" rows="6">${esc(x?.summary)}</textarea></label></div><div class="end"><button class="btn main">Save</button>${x && id !== 'inbox' ? '<button type="button" class="btn danger" data-a="delthing">Delete</button>' : ''}</div></form>`);
  if (!x) $('tn').focus();
}

/* ---- command menu ---- */
let opts = [], pickAt = 0, extra = [];
function openMenu() { $('menu').innerHTML = '<input id="mq" autocomplete="off" placeholder="Search or type a command" aria-label="Search or type a command"><div class="opts" role="listbox"></div>'; extra = []; $('menu').showModal(); fillMenu(); }
let doneTimer;
function fillMenu() {
  const q = norm($('mq').value).trim(), hit = s => q.split(' ').every(w => norm(s).includes(w)), t = taskBy(sel);
  const cmds = [...(t ? [[`Complete ${ref(t)}`, () => complete(t.id), 'E'], ...STATUS.filter(s => s[0] !== 'done').map(s => [`Set ${ref(t)} to ${s[1]}`, () => saveTask(t.id, { status: s[0] }, s[1])])] : []), ['New task', () => { $('q').focus(); }, 'C'], ['New event', () => openEvent()], ['New page', () => PG.actions.newpage({})], ['New project', () => openThing('project')], ['New initiative', () => openThing('initiative')], ...[['today', 'Today', 'G T'], ['p-inbox', 'Inbox', 'G I'], ['tasks', 'All tasks', 'G A'], ['pages', 'Pages', 'G N'], ['projects', 'Projects', 'G P'], ['calendar', 'Calendar', 'G C'], ['settings', 'Settings', 'G S']].map(([id, n, k]) => [`Go to ${n}`, () => go(id), k]), ['Sync Google Calendar', () => A.sync()], ['Keyboard shortcuts', () => help(), '?']];
  opts = cmds.filter(c => hit(c[0])).slice(0, q ? 6 : 14);
  if (q) opts = [...S.tasks.filter(t => hit(`${ref(t)} ${t.title} ${t.notes} ${t.labels.join(' ')}`)).sort((a, b) => isOpen(b) - isOpen(a) || hit2(b, q) - hit2(a, q)).slice(0, 20).map(t => [t.title, () => openTask(t.id), isOpen(t) ? ref(t) : 'Done']), ...PG.search(q).slice(0, 12).map(p => [p.title, () => go('n-' + p.id), (w => w.project?.name || w.initiative?.name || 'Page')(PG.place(p))]), ...S.projects.filter(p => hit(p.name)).slice(0, 6).map(p => [p.name, () => go('p-' + p.id), 'Project']), ...S.initiatives.filter(p => hit(p.name)).map(p => [p.name, () => go('i-' + p.id), 'Initiative']), ...S.events.filter(e => hit(e.title + ' ' + e.location)).slice(0, 8).map(e => [e.title, () => openEvent(e.cal, e.id), nice(evDay(e))]), ...opts, ...extra.filter(t => !taskBy(t.id)).map(t => [t.title, () => { S.tasks.push({ comments: 0, ...t }); openTask(t.id); }, 'Done'])];
  pickAt = Math.min(pickAt, Math.max(0, opts.length - 1)); paintMenu();
}
const hit2 = (t, q) => norm(t.title).includes(q) + (norm(ref(t)) === q) * 2;
const paintMenu = () => { document.querySelector('#menu .opts').innerHTML = opts.map((o, i) => `<button role="option" data-opt="${i}" aria-selected="${i === pickAt}"><span>${esc(o[0])}</span>${o[2] ? `<kbd>${esc(o[2])}</kbd>` : ''}</button>`).join('') || '<p class="empty">Nothing found.</p>'; document.querySelector('#menu [aria-selected=true]')?.scrollIntoView({ block: 'nearest' }); };
const choose = i => { const o = opts[i]; if (!o) return; $('menu').close(); o[1](); };
const help = () => panel(`<div class="top"><h2 style="margin:0">Keyboard shortcuts</h2><button data-a="close">Close</button></div>${[['Ctrl K', 'Search and commands'], ['C', 'New task'], ['J / K', 'Next or previous task'], ['Enter', 'Open the task'], ['E', 'Complete'], ['1 to 4, 0', 'Priority'], ['S', 'Next status'], ['D', 'Due today'], ['Delete', 'Delete'], ['B', 'Board or list'], ['G then T, I, A, N, P, C, S', 'Go to Today, Inbox, All tasks, Pages, Projects, Calendar, Settings'], ['Ctrl Z', 'Undo, while the message shows']].map(([k, d]) => `<p style="padding:8px 0"><kbd>${k}</kbd> ${d}</p>`).join('')}`);

/* ---- events ---- */
const A = {
  go: d => go(d.id), nav: () => $('root').classList.toggle('nav'), menu: () => { $('root').classList.remove('nav'); openMenu(); }, close: () => $('panel').close(), task: d => openTask(d.id), event: d => openEvent(d.cal, d.id), newevent: () => openEvent(), complete: d => { complete(d.id); if ($('panel').open) document.querySelector(`#panel [data-task="${d.id}"]`) ? $('panel').close() : openTask(document.querySelector('#panel [data-task]').dataset.task); }, deltask: d => removeTask(d.id),
  board: d => { prefs[d.id].board = !prefs[d.id].board; keepPrefs(); draw(); }, showdone: d => { prefs[d.id].done = !prefs[d.id].done; keepPrefs(); draw(); }, more: d => { limits[d.id] = (limits[d.id] || 300) + 500; draw(); },
  notes: () => { $('nview').hidden = true; $('notes').hidden = false; $('notes').focus(); }, delcomment: d => { mutate({ op: 'comment.delete', comment: d.id, task: d.task }); setTimeout(() => loadComments(d.task), 600); },
  newproject: d => { $('root').classList.remove('nav'); openThing('project', '', d.init); }, editproject: d => openThing('project', d.id), newinit: () => openThing('initiative'), editinit: d => openThing('initiative', d.id),
  delthing: () => { const { kind2: k, id } = $('panel').querySelector('form').dataset, back = [[k + 's', S[k + 's'].find(x => x.id === id)], ...(k === 'project' ? S.tasks.filter(t => t.project_id === id).map(t => ['tasks', t]) : [])]; $('panel').close(); go('projects'); mutate({ op: k + '.delete', [k]: id }); toast(k === 'project' ? 'Project and its tasks deleted. Its pages are now unsorted.' : 'Initiative deleted, its projects stay', () => mutate({ op: k + '.restore', [k]: id, back })); },
  delevent: () => guard(async () => { const { cal, id } = $('panel').querySelector('form').dataset, e = eventBy(cal, id); if ($('es')?.value) { await ask('series', { cal, event: id, remove: true }); refresh(true); toast('The whole series was deleted'); } else { mutate({ op: 'event.delete', cal, event: id }); toast('Event deleted', () => mutate({ op: 'event.save', cal, event: 'h' + uid(), set: { title: e.title, start: e.start, end: e.end, all_day: !!e.all_day, location: e.location, notes: e.notes, tz: tz() } })); } $('panel').close(); }),
  calmove: d => { prefs.calFrom = +d.n ? addDays(prefs.calFrom || today(), +d.n) : ''; draw(); }, dismiss: d => mutate({ op: 'conflict.dismiss', conflict: d.id }), restore: d => { mutate({ op: 'conflict.restore', conflict: d.id }); toast('Restored'); },
  sync: () => guard(async () => { toast('Syncing…'); for (let i = 0; i < 40; i++) { const r = await ask('sync', {}); await refresh(true); if (r.off) return toast('Google Calendar is not set up yet'); if (!r.more) { if (r.busy && i < 5) { await new Promise(f => setTimeout(f, 1500)); continue; } break; } } toast(S.calendars.some(c => c.error) ? 'Sync had a problem. See Calendar.' : 'Calendar is up to date'); }),
  disconnect: d => guard(async () => { await ask('calendars/remove', { id: d.id }); await refresh(true); toast('Disconnected. Events stay in Google.'); }),
  import: () => guard(async () => { busy = 'import'; try { let r = await ask('import', { restart: !!setup.import.done }); for (let i = 0; i < 3000 && !r.done; i++) { setup.import = r; draw(); r = await ask('import', {}); } setup.import = r; await refresh(true); toast('Import finished'); } finally { busy = ''; draw(); } }),
  push: () => guard(async () => { if (!('PushManager' in window)) return toast('This browser has no notifications. On Android, use Chrome and install the app.'); if (await Notification.requestPermission() !== 'granted') return toast('Notifications are blocked for this site in your browser settings'); const reg = await navigator.serviceWorker.ready, old = await reg.pushManager.getSubscription(), s = old || await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: setup.key }); await ask('push/on', { endpoint: s.endpoint }); await ask('push/test', {}); toast('On. A test notification is on its way.'); }),
  pushoff: () => guard(async () => { const s = await (await navigator.serviceWorker.ready).pushManager.getSubscription(); if (s) { await ask('push/off', { endpoint: s.endpoint }); await s.unsubscribe(); } toast('Reminders are off on this device'); }),
  ...PG.actions,
  copyrobot: () => navigator.clipboard.writeText(setup.robot).then(() => toast('Address copied. Paste it in Google Calendar.'), () => toast('Select the address and copy it by hand')),
  topages: d => guard(async () => { if (busy) return; busy = 'pages'; try { const p = project(d.id); toast('Turning notes into pages…'); const r = await PG.convert(d.id); go('p-' + d.id); toast(`${r.pages} pages made from ${p.name}.${r.kept ? ` ${r.kept} dated items also stay as reminders.` : ''}`, () => { r.undo(); go('p-' + d.id); }); } finally { busy = ''; } }),
  retry: () => send(), notionreset: () => { notion = null; draw(); },
  notionrun: () => guard(async () => { const n = notion, m = await import('./notion.js'); if (n.plan.files.length && S.drive !== 'on' && !n.sure) { n.sure = true; return toast('Drive is not connected, so images will be left out. Press Import again to go on anyway.'); } const say = (a, b) => { n.busy = `Importing page ${a} of ${b}…`; const el = document.querySelector('#view [role=status]'); if (el) el.textContent = n.busy; }; say(0, n.plan.nodes.length); draw(); try { n.done = await m.run(n.plan, n.choice, { S: () => S, mutate, upload, uid, progress: say, withFiles: S.drive === 'on', settle: async () => { for (let i = 0; waiting() && i < 240; i++) { await send(); if (waiting()) await new Promise(f => setTimeout(f, 500)); } if (waiting()) throw new Error(net.problem || 'The connection dropped. Import the same file again to continue: finished pages are skipped.'); } }); } finally { n.busy = ''; draw(); } }),
  backup: () => guard(async () => { toast('Backing up…'); let b = await ask('backup', { start: true }); for (let i = 0; i < 400 && b.folder && !b.done; i++) b = await ask('backup', {}); setup = null; draw(); toast('Backup saved in your Google Drive'); }),
  driveoff: () => guard(async () => { await ask('drive/off', {}); await refresh(true); setup = null; draw(); toast('Disconnected. Your files stay in Google Drive.'); }),
  logout: () => leave(false), logoutall: () => leave(true),
};
const leave = all => guard(async () => { if (waiting()) return toast('Some changes are still waiting to be sent. Connect first.'); await ask('logout', { everywhere: all }); await forget(); location.hash = ''; location.reload(); });
const FORM = {
  ...PG.forms,
  quick: () => { const v = $('q').value.trim(); if (!v) return; $('q').value = ''; quick(v, $('qk').value); hint(); },
  sub: f => { const id = f.closest('[data-task]').dataset.task, r = parseQuick($('subq').value, today(), live()); if (!r.title) return; mutate({ op: 'task.save', task: uid(), set: { ...r, parent_id: id, project_id: taskBy(id).project_id } }); openTask(id); $('subq').focus(); },
  comment: f => { const id = f.closest('[data-task]').dataset.task, body = $('cbody').value.trim(); if (!body) return; mutate({ op: 'comment.save', task: id, comment: uid(), body }); $('cbody').value = ''; $('cms').insertAdjacentHTML('beforeend', `<div class="cm">${links(body)}</div>`); },
  event: f => guard(async () => {
    const { cal, id } = f.dataset, set = { title: $('et').value.trim(), location: $('el').value, notes: $('en').value, ...span($('ed').value, $('eh').value, $('eh2').value, $('ed2').value) };
    if ($('ed2').value < $('ed').value) return toast('The end is before the start');
    if ($('es')?.value) { await ask('series', { cal, event: id, set }); await refresh(true); toast('The whole series was updated'); }
    else {
      const e = id && eventBy(cal, id); if ($('er')?.value) { const r = parseRepeat($('er').value); if (!r) return toast('Try “every week” or “every mon, thu”'); set.rrule = toRRule(r); }
      if (e && e.all_day == set.all_day && e.start === set.start && e.end === set.end) for (const k of ['start', 'end', 'all_day', 'tz']) delete set[k];
      mutate({ op: 'event.save', cal: id ? cal : $('ec').value, event: id || 'h' + uid(), set });
      const old = e && { title: e.title, start: e.start, end: e.end, all_day: !!e.all_day, location: e.location, notes: e.notes, tz: tz() }; toast('Saved', old && (() => mutate({ op: 'event.save', cal, event: id, set: old })));
    }
    $('panel').close();
  }),
  thing: f => { const { kind2: k, id } = f.dataset, set = { name: $('tn').value.trim(), summary: $('ta').value, target_date: $('td').value, color: +$('tc').value, ...($('ts') ? { status: $('ts').value } : {}) }, nid = id || uid(); if (k === 'project') { set.initiative_id = $('ti').value; set.kind = $('tk').value; if ($('tkey').value) set.key = $('tkey').value.toUpperCase(); } $('panel').close(); mutate({ op: k + '.save', [k]: nid, set }); if (!id) go((k === 'project' ? 'p-' : 'i-') + nid); },
  cal: async () => {
    const id = $('calid').value.trim(); if (!id) { calError = 'Paste the Calendar ID first.'; return draw(); }
    if (id === setup.robot) { calError = "That is the hub's own address. It goes in step 2. Here you need the Calendar ID, from “Integrate calendar”."; return draw(); }
    if (!/^[^\s/]+@[^\s/]+$/.test(id)) { calError = 'That is not a Calendar ID. It contains an @ and is not a web link: use the line called “Calendar ID”, not the public address or embed code.'; return draw(); }
    calError = ''; toast('Connecting…');
    try { const r = await ask('calendars/add', { id }); $('calid').value = ''; await refresh(true); if (r.writable) toast(`Connected ${r.name}. Loading events…`); await A.sync(); } catch (e) { calError = e.message; draw(); toast('Not connected yet. See the message in step 3.'); }
  },
  tz: () => { mutate({ op: 'settings.save', tz: $('tz').value.trim() }); toast('Saved'); },
};
let wasIn = null; document.addEventListener('pointerdown', () => { wasIn = document.activeElement?.closest?.('.ln') || null; }, true); // a click on a link opens it, unless you're already writing on that line
document.addEventListener('click', e => {
  if (!e.target.closest('#lm,.grip')) PG.closeMenu();
  const o = e.target.closest('[data-opt]'); if (o) return choose(+o.dataset.opt);
  if (e.target === $('panel') || e.target === $('menu')) return e.target.close();
  if ($('root').classList.contains('nav') && !e.target.closest('#side,#burger')) $('root').classList.remove('nav');
  if (e.target.closest('.notes a')) return; if (wasIn && e.target.closest('.ln') === wasIn && e.target.closest('.lk') && !e.ctrlKey && !e.metaKey) return;
  const b = e.target.closest('[data-a]'); if (b) { if (b.closest('.row') && b.dataset.a === 'task') sel = b.dataset.id; A[b.dataset.a](b.dataset); }
});
document.addEventListener('submit', e => { const f = e.target.dataset.form; if (f) { e.preventDefault(); FORM[f](e.target); } });
document.addEventListener('input', e => { if (e.target.closest?.('#view') && PG.onInput(e.target)) return; if (e.target.id === 'lq') { lib.libq = e.target.value; $('lg').innerHTML = PG.groups(route.startsWith('t-') ? route.slice(2) : ''); } if (e.target.id === 'q') hint(); if (e.target.id === 'mq') { pickAt = 0; extra = []; fillMenu(); clearTimeout(doneTimer); const q = e.target.value.trim(); if (q.length > 2) doneTimer = setTimeout(() => ask('done?q=' + encodeURIComponent(q)).then(d => { if ($('menu').open && $('mq').value.trim() === q) { extra = d; fillMenu(); } }).catch(() => {}), 300); } });
document.addEventListener('change', e => { const t = e.target; if (t.dataset.chk) return PG.onCheck(t); if (t.id === 'llink' && t.value) return PG.linkPick(t.value); if (t.id === 'lby') { prefs.lib.by = t.value; keepPrefs(); $('lg').innerHTML = PG.groups(); } if (t.dataset.root) notion.choice[t.dataset.root] = t.value; if (t.id === 'nzip' && t.files[0]) readNotion(t.files[0]); if (t.dataset.f) setField(t); if (t.dataset.pref) { prefs[t.dataset.key][t.dataset.pref] = t.value; keepPrefs(); draw(); } if (t.dataset.kind) mutate({ op: 'project.save', project: t.dataset.kind, set: { kind: t.checked ? 'knowledge' : 'tasks' } }); if (t.id === 'qk') hint(); });
document.addEventListener('focusout', e => { if (e.target.closest?.('#view')) PG.onBlur(e.target); if (e.target.id === 'notes') { const t = taskBy(e.target.closest('[data-task]')?.dataset.task); if (t && $('nview')) { $('nview').innerHTML = e.target.value ? links(e.target.value) : '<span class="soft">Add notes</span>'; $('nview').hidden = false; e.target.hidden = true; } } });
$('panel').addEventListener('close', () => { if (S) draw(); });
$('toast').lastElementChild.onclick = () => { const u = undo; $('toast').hidden = true; undo = null; u?.(); };
let drag = ''; document.addEventListener('dragstart', e => { drag = e.target.closest?.('[data-drag]')?.dataset.drag || ''; });
document.addEventListener('dragover', e => { const c = e.target.closest('[data-col]'); document.querySelectorAll('.over').forEach(x => x !== c && x.classList.remove('over')); if (drag && c) { e.preventDefault(); c.classList.add('over'); } });
document.addEventListener('drop', e => { const c = e.target.closest('[data-col]'); if (!drag || !c) return; e.preventDefault(); const id = drag; drag = ''; if (taskBy(id).status !== c.dataset.col) c.dataset.col === 'done' ? complete(id) : saveTask(id, { status: c.dataset.col }, STATUS.find(s => s[0] === c.dataset.col)[1]); else c.classList.remove('over'); });
let g = 0;
document.addEventListener('keydown', e => {
  const k = e.key.toLowerCase(), typing = /INPUT|TEXTAREA|SELECT/.test(e.target.tagName) || e.target.isContentEditable;
  if ((e.ctrlKey || e.metaKey) && k === 'k' && S) { e.preventDefault(); $('panel').open && $('panel').close(); return $('menu').open ? $('menu').close() : openMenu(); }
  if (!$('menu').open && !$('panel').open && PG.onKey(e)) return;
  if ($('menu').open) { if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); pickAt = (pickAt + (e.key === 'ArrowDown' ? 1 : -1) + opts.length) % (opts.length || 1); paintMenu(); } if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); choose(pickAt); } return; }
  if (e.target.id === 'nview' && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); return A.notes(); }
  if (typing) { if (e.key === 'Escape' && e.target.id === 'q') e.target.blur(); if (e.target.id === 'ptitle' && e.key === 'Enter') { e.preventDefault(); e.target.blur(); } if (e.target.id === 'cbody' && e.key === 'Enter' && (e.ctrlKey || e.metaKey)) FORM.comment(e.target.form); return; }
  if ((e.ctrlKey || e.metaKey) && k === 'z' && undo) { e.preventDefault(); return $('toast').lastElementChild.click(); }
  if (e.ctrlKey || e.metaKey || e.altKey || $('panel').open || !S) return;
  if (g > Date.now() - 1200) { g = 0; const to = { t: 'today', i: 'p-inbox', a: 'tasks', n: 'pages', p: 'projects', c: 'calendar', s: 'settings' }[k]; if (to) { e.preventDefault(); return go(to); } }
  const rows = [...document.querySelectorAll('#view [data-row]')].map(x => x.dataset.row), i = rows.indexOf(sel), move = n => { e.preventDefault(); if (!rows.length) return; sel = rows[Math.min(rows.length - 1, Math.max(0, i < 0 ? 0 : i + n))]; document.querySelectorAll('.sel').forEach(x => x.classList.remove('sel')); const r = document.querySelector(`#view [data-row="${sel}"]`); r.classList.add('sel'); r.scrollIntoView({ block: 'nearest' }); };
  if (k === 'c' || k === 'n') { e.preventDefault(); return $('q').focus(); }
  if (k === 'g') { g = Date.now(); return; } if (k === '/') { e.preventDefault(); return openMenu(); } if (k === '?') return help();
  if (k === 'j' || k === 'arrowdown') return move(1); if (k === 'k' || k === 'arrowup') return move(-1);
  if (k === 'b') { const key = document.querySelector('[data-a=board]')?.dataset.id; if (key) A.board({ id: key }); return; }
  const t = taskBy(sel); if (!t || i < 0) return;
  if (e.key === 'Enter' && !e.target.closest('button,a')) { e.preventDefault(); openTask(sel); } else if (k === 'e') { const n = rows[i + 1] || rows[i - 1] || ''; complete(sel); sel = n; draw(); } else if (/^[0-4]$/.test(k)) saveTask(sel, { priority: +k }, PRIORITY.find(p => p[0] === +k)[1]); else if (k === 's') { const o = ['backlog', 'todo', 'doing'], n = o[(o.indexOf(t.status) + 1) % 3]; saveTask(sel, { status: n }, STATUS.find(s => s[0] === n)[1]); } else if (k === 'd') saveTask(sel, { due_date: today() }, 'Due today'); else if (e.key === 'Delete' || e.key === 'Backspace') removeTask(sel);
});

const readNotion = f => guard(async () => { notion = { busy: 'Reading the file…', choice: {} }; draw(); try { const m = await import('./notion.js'), p = await m.plan(await m.readZip(f)); if (!p.nodes.length) throw new Error('No pages found. Export as “Markdown & CSV”, not HTML or PDF.'); notion.plan = p; for (const r of p.roots) notion.choice[r.id] = r.skip ? '' : 'keep'; notion.busy = ''; } catch (e) { notion = null; throw e; } finally { draw(); } });
const lib = { esc, prefs, keepPrefs, options, toast, go, draw, panel, row, order, uid, today, DARK, COLORS, libq: '', redrawPage: () => { const s = $('main').scrollTop; PG.flush(); $('view').innerHTML = PG.view(route.slice(2)); $('main').scrollTop = s; } };
PG.init(lib);
document.addEventListener('paste', PG.onPaste); document.addEventListener('drop', e => { if (!drag) PG.onDrop(e); }); document.addEventListener('dragover', e => { if (e.dataTransfer?.types.includes('Files') && $('doc')) e.preventDefault(); });
addEventListener('pagehide', PG.flush);

/* ---- start ---- */
onChange(() => { if (!$('panel').open) draw(); else if (net.signedOut) { $('panel').close(); draw(); } }); onProblem(m => toast('Not saved: ' + m));
addEventListener('popstate', fromHash); addEventListener('hashchange', fromHash);
addEventListener('online', () => { send(); }); document.addEventListener('visibilitychange', () => { document.hidden ? PG.flush() : refresh(); });
setInterval(() => { if (!document.hidden && !net.signedOut) refresh(); }, 30000);
navigator.serviceWorker?.addEventListener('message', e => e.data?.open && openTask(e.data.open));
navigator.serviceWorker?.register('/sw.js').catch(() => {});
fromHash(); refresh();
