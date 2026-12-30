// Settings: connections, imports, reminders and the account.
import { esc, isOpen } from '../core.js';
import * as PG from '../pages/index.js';
import { S, ask, forget, mutate, net, refresh, send, uid, upload, waiting } from '../store.js';
import { eventActions } from './event-panel.js';
import { $, ext, guard, toast } from './dom.js';
import { draw } from './frame.js';
import { live, tz } from './lookup.js';
import { ui } from './state.js';

export const settingsView = {
  settings() {
    if (!ui.setup) {
      ask('setup')
        .then(s => {
          ui.setup = s;
          draw();
        })
        .catch(() => {});
      return '<div class="head"><h1>Settings</h1></div><p>Loading. This page needs a connection.</p>';
    }
    const im = ui.setup.import,
      st = im.stored;
    return `<div class="head"><h1>Settings</h1></div>
<section class="set"><h2>Google Calendar</h2>${calendarBox()}</section>
<section class="set"><h2>Import from Todoist</h2>${im.done || im.step ? `<p>${ui.busy ? `Working: ${esc(im.step)}…` : im.done ? 'Import finished.' : 'Import paused.'} Found in Todoist → now in the hub: open tasks ${im.seen.open} → ${st.open || 0}, completed ${im.seen.done} → ${st.done || 0}, projects ${im.seen.projects} → ${st.projects}, comments ${im.seen.comments} → ${st.comments}.</p>${st.unclear ? `<p class="late">${st.unclear} repeating tasks have a rule I couldn't read. They are marked “Check repeat” in your lists.</p>` : ''}` : `<p>${im.ready ? 'Copies projects, sections, tasks, labels, repeats, comments and completed tasks. Nothing changes in Todoist.' : 'Add the TODOIST_TOKEN secret in Cloudflare first, then reload this page.'}</p>`}${im.ready ? `<button class="btn main" data-a="import" ${ui.busy ? 'disabled' : ''}>${ui.busy ? 'Importing…' : im.done ? 'Check for new items' : im.step ? 'Continue' : 'Start import'}</button>` : ''}</section>
<section class="set"><h2>Tasks or knowledge?</h2><p>Knowledge projects hold notes about people, places and ideas. They have no checkboxes and stay out of your task lists, and you can turn them into full pages from the project itself. Items with a date, such as a birthday, still show on Today. You can switch at any time.</p>${
      live()
        .filter(p => p.id !== 'inbox')
        .map(p => {
          const a = S.tasks.filter(t => t.project_id === p.id && isOpen(t));
          return `<label><input type="checkbox" data-kind="${p.id}" ${p.kind === 'knowledge' ? 'checked' : ''}><span>${esc(p.name)} <small>${a.length} items, ${a.filter(t => t.due_date).length} with a date</small></span></label>`;
        })
        .join('') || '<p class="soft">Your projects will be listed here.</p>'
    }</section>
<section class="set"><h2>Import from Notion</h2>${notionBox()}</section>
<section class="set"><h2>Google Drive</h2>${S.drive === 'on' ? `<p>Connected. Images and files you add to pages go to the “Personal hub” folder in your Drive. The hub can only see files it put there itself.</p><p>${ui.setup.backup?.running ? 'A backup is being written now.' : ui.setup.backup?.last ? `Last backup: ${new Date(ui.setup.backup.last).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' })}.` : 'No backup yet.'} A new one is made every night, and kept for 30 days.</p><div class="inline"><button class="btn" data-a="backup">Back up now</button><button class="btn" data-a="driveoff">Disconnect</button></div>` : `<p>${S.drive === 'error' ? '<span class="late">Google ended the connection. Please connect again.</span>' : 'Needed for images in pages and for the nightly backup. The hub asks only for access to files it creates itself.'}</p><a class="btn main" href="/auth/drive">Connect Google Drive</a>`}</section>
<section class="set"><h2>Reminders on this device</h2><p>You get a notification when a task with a time is due.</p><div class="inline"><button class="btn main" data-a="push">Turn on</button><button class="btn" data-a="pushoff">Turn off</button></div></section>
<section class="set"><h2>Edit from Claude</h2><p>In Claude, add a custom connector with this address, then approve it here:</p><code>${esc(ui.setup.origin)}/mcp</code><p>In Claude Code:</p><code>claude mcp add --transport http hub ${esc(ui.setup.origin)}/mcp</code></section>
<section class="set"><h2>Time zone and account</h2><form class="inline" data-form="tz"><input id="tz" value="${esc(tz())}" aria-label="Time zone"><button class="btn">Save</button></form><div class="inline"><a class="btn" href="/api/export">Download a backup</a><button class="btn" data-a="logout">Sign out</button><button class="btn danger" data-a="logoutall">Sign out everywhere</button></div></section>`;
  },
};

function calendarBox() {
  if (!ui.setup.robot)
    return '<p class="late">The hub has no Google key yet.</p><p>Add the secret <b>GOOGLE_SERVICE_ACCOUNT</b> in Cloudflare, press Deploy there, then reload this page.</p>';
  const list = S.calendars
    .map(c => {
      const rw = ['owner', 'writer'].includes(c.role),
        n = S.events.filter(e => e.cal === c.id).length;
      return `<div class="bar" style="background:var(--bg);margin:0"><span><b>${esc(c.name)}</b><br><small class="${c.error || !rw ? 'late' : ''}">${c.error ? 'Not syncing: ' + esc(c.error) : c.loading ? 'Loading events…' : rw ? `Connected, both ways. ${n} event${n === 1 ? '' : 's'} loaded.` : 'The hub can read this calendar but not change it. In step 2, set the permission to “Make changes to events”, then press Sync now.'}</small></span><button class="btn" data-a="disconnect" data-id="${esc(c.id)}">Disconnect</button></div>`;
    })
    .join('');
  const steps = `<p>Do this on a computer: Google's phone app can't share calendars. It takes three steps.</p><ol class="steps">
<li><b>Pick the calendar.</b> To try the hub safely first, ${ext('https://calendar.google.com/calendar/u/0/r/settings/createcalendar', 'create a spare calendar')}, name it “Hub test” and press <b>Create calendar</b>. Your real calendar can come later.</li>
<li><b>Let the hub in.</b> The hub has its own Google address. You share the calendar with it, as you would with a person.<div class="inline"><code>${esc(ui.setup.robot)}</code><button class="btn" data-a="copyrobot">Copy address</button></div><ul><li>Open ${ext('https://calendar.google.com/calendar/u/0/r/settings', 'Google Calendar settings')}. In the left column, under <b>Settings for my calendars</b>, click the calendar's name.</li><li>Scroll to <b>Shared with</b> (or “Share with specific people or groups”) and press <b>Add people and groups</b>.</li><li>Paste the address. Under <b>Permissions</b>, choose <b>Make changes to events</b>. Press <b>Send</b>.</li></ul></li>
<li><b>Tell the hub which calendar it is.</b> On that same Google page, scroll down to <b>Integrate calendar</b> and copy the <b>Calendar ID</b>. For a spare calendar it is long and ends in <b>@group.calendar.google.com</b>. For your main calendar it is just your Gmail address. Paste it here:<form class="inline" data-form="cal"><input id="calid" placeholder="…@group.calendar.google.com" aria-label="Calendar ID" autocomplete="off" spellcheck="false"><button class="btn main">Connect</button></form>${ui.calendarError ? `<p class="late" role="alert">${esc(ui.calendarError)}</p>` : ''}</li></ol>`;
  return S.calendars.length
    ? `${list}<button class="btn" data-a="sync">Sync now</button><details ${ui.calendarError ? 'open' : ''}><summary>Connect another calendar</summary>${steps}</details>`
    : steps;
}

function notionBox() {
  const n = ui.notion;
  if (!n)
    return `<p>In Notion: <b>Settings → General → Export all workspace content</b>, as <b>Markdown &amp; CSV</b> with subpages. Then choose the .zip here, as it is. Nothing changes in Notion.</p><label class="btn main" for="nzip" style="justify-self:start">Choose the .zip</label><input type="file" id="nzip" accept=".zip,application/zip" class="off">`;
  if (n.busy) return `<p role="status">${esc(n.busy)}</p><p class="soft">Keep this page open.</p>`;
  if (n.done)
    return `<p>Imported ${n.done.pages} pages and ${n.done.files} files.</p>${n.done.failed.length ? `<p class="late">${n.done.failed.length} files could not be copied:</p><p class="soft">${n.done.failed.slice(0, 20).map(esc).join('<br>')}</p>` : ''}<div class="inline"><button class="btn main" data-a="go" data-id="tree">See my pages</button><button class="btn" data-a="notionreset">Import another file</button></div>`;
  const mb = n.plan.bytes / 1048576;
  return `<p>Found ${n.plan.nodes.length} pages in ${n.plan.texts} files. You don't have to sort them now: leave “Sort later” and move them afterwards, or ask Claude to.</p>${n.plan.roots
    .map(
      r =>
        `<label class="pickrow"><span>${esc(r.title)} <small>${r.pages} page${r.pages === 1 ? '' : 's'}${r.db ? ', table' : ''}</small></span><select data-root="${r.id}">${PG.placeOptions(
          n.choice[r.id],
          [
            ['keep', 'Sort later'],
            ['', 'Don’t import'],
          ],
        )}</select></label>`,
    )
    .join(
      '',
    )}${n.plan.files.length ? `<p>${n.plan.files.length} images and files (${mb < 1 ? 'under 1' : Math.round(mb)} MB). ${S.drive === 'on' ? 'They will be copied to your Google Drive.' : '<span class="late">Connect Google Drive below first, or they will be left out.</span>'}</p>` : ''}<div class="inline"><button class="btn main" data-a="notionrun">Import</button><button class="btn" data-a="notionreset">Cancel</button></div>`;
}

export const settingsActions = {
  import: () =>
    guard(async () => {
      ui.busy = 'import';
      try {
        let r = await ask('import', { restart: !!ui.setup.import.done });
        for (let i = 0; i < 3000 && !r.done; i++) {
          ui.setup.import = r;
          draw();
          r = await ask('import', {});
        }
        ui.setup.import = r;
        await refresh(true);
        toast('Import finished');
      } finally {
        ui.busy = '';
        draw();
      }
    }),
  push: () =>
    guard(async () => {
      if (!('PushManager' in window))
        return toast('This browser has no notifications. On Android, use Chrome and install the app.');
      if ((await Notification.requestPermission()) !== 'granted')
        return toast('Notifications are blocked for this site in your browser settings');
      const reg = await navigator.serviceWorker.ready,
        old = await reg.pushManager.getSubscription(),
        s =
          old ||
          (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: ui.setup.key }));
      await ask('push/on', { endpoint: s.endpoint });
      await ask('push/test', {});
      toast('On. A test notification is on its way.');
    }),
  pushoff: () =>
    guard(async () => {
      const s = await (await navigator.serviceWorker.ready).pushManager.getSubscription();
      if (s) {
        await ask('push/off', { endpoint: s.endpoint });
        await s.unsubscribe();
      }
      toast('Reminders are off on this device');
    }),
  copyrobot: () =>
    navigator.clipboard.writeText(ui.setup.robot).then(
      () => toast('Address copied. Paste it in Google Calendar.'),
      () => toast('Select the address and copy it by hand'),
    ),
  notionreset: () => {
    ui.notion = null;
    draw();
  },
  notionrun: () =>
    guard(async () => {
      const n = ui.notion,
        m = await import('./notion.js');
      if (n.plan.files.length && S.drive !== 'on' && !n.sure) {
        n.sure = true;
        return toast(
          'Drive is not connected, so images will be left out. Press Import again to go on anyway.',
        );
      }
      const say = (a, b) => {
        n.busy = `Importing page ${a} of ${b}…`;
        const el = document.querySelector('#view [role=status]');
        if (el) el.textContent = n.busy;
      };
      say(0, n.plan.nodes.length);
      draw();
      try {
        n.done = await m.run(n.plan, n.choice, {
          S: () => S,
          mutate,
          upload,
          uid,
          progress: say,
          withFiles: S.drive === 'on',
          settle: async () => {
            for (let i = 0; waiting() && i < 240; i++) {
              await send();
              if (waiting()) await new Promise(f => setTimeout(f, 500));
            }
            if (waiting())
              throw new Error(
                net.problem ||
                  'The connection dropped. Import the same file again to continue: finished pages are skipped.',
              );
          },
        });
      } finally {
        n.busy = '';
        draw();
      }
    }),
  backup: () =>
    guard(async () => {
      toast('Backing up…');
      let b = await ask('backup', { start: true });
      for (let i = 0; i < 400 && b.folder && !b.done; i++) b = await ask('backup', {});
      ui.setup = null;
      draw();
      toast('Backup saved in your Google Drive');
    }),
  driveoff: () =>
    guard(async () => {
      await ask('drive/off', {});
      await refresh(true);
      ui.setup = null;
      draw();
      toast('Disconnected. Your files stay in Google Drive.');
    }),
  logout: () => leave(false),
  logoutall: () => leave(true),
};

const leave = all =>
  guard(async () => {
    if (waiting()) return toast('Some changes are still waiting to be sent. Connect first.');
    await ask('logout', { everywhere: all });
    await forget();
    location.hash = '';
    location.reload();
  });

export const settingsForms = {
  cal: async () => {
    const id = $('calid').value.trim();
    if (!id) {
      ui.calendarError = 'Paste the Calendar ID first.';
      return draw();
    }
    if (id === ui.setup.robot) {
      ui.calendarError =
        "That is the hub's own address. It goes in step 2. Here you need the Calendar ID, from “Integrate calendar”.";
      return draw();
    }
    if (!/^[^\s/]+@[^\s/]+$/.test(id)) {
      ui.calendarError =
        'That is not a Calendar ID. It contains an @ and is not a web link: use the line called “Calendar ID”, not the public address or embed code.';
      return draw();
    }
    ui.calendarError = '';
    toast('Connecting…');
    try {
      const r = await ask('calendars/add', { id });
      $('calid').value = '';
      await refresh(true);
      if (r.writable) toast(`Connected ${r.name}. Loading events…`);
      await eventActions.sync();
    } catch (e) {
      ui.calendarError = e.message;
      draw();
      toast('Not connected yet. See the message in step 3.');
    }
  },
  tz: () => {
    mutate({ op: 'settings.save', tz: $('tz').value.trim() });
    toast('Saved');
  },
};

export const readNotion = f =>
  guard(async () => {
    ui.notion = { busy: 'Reading the file…', choice: {} };
    draw();
    try {
      const m = await import('./notion.js'),
        p = await m.plan(await m.readZip(f));
      if (!p.nodes.length) throw new Error('No pages found. Export as “Markdown & CSV”, not HTML or PDF.');
      ui.notion.plan = p;
      for (const r of p.roots) ui.notion.choice[r.id] = r.skip ? '' : 'keep';
      ui.notion.busy = '';
    } catch (e) {
      ui.notion = null;
      throw e;
    } finally {
      draw();
    }
  });
