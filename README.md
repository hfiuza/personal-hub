# Personal hub

A private home for tasks, projects and Google Calendar. One person, one login, no AI inside, and designed to fit Cloudflare's free plan.

- **Initiatives → projects → tasks**, with IDs (`HOME-12`), statuses, priorities, subtasks, labels, comments, repeats, list and board views, a command menu (Ctrl K) and keyboard shortcuts (`?`)
- **Knowledge projects** for notes that aren't work to do
- **Pages** grouped in themes, with subpages, fields, tags, tables, images, templates, links between pages and earlier versions
- **Google Drive** for images and a nightly backup, and a one-time **Notion import**
- **Quick add:** `Pay rent every 5th 18:00 #home p1`, in English or Portuguese
- **Google Calendar, both ways**, with every overwritten version kept so it can be restored
- **Todoist import**, safe to repeat
- **Works offline**, installs on Android and desktop, sends task reminders
- **Private connector (MCP)** so Claude can read and edit the hub once its owner approves it

## Set it up
Follow [docs/SETUP.md](docs/SETUP.md).

## What is stored where
This repository holds code only. Tasks, events and comments live in the owner's private Cloudflare D1 database. Keys live in Cloudflare Secrets. Never commit exports, `.dev.vars` or key files; `npm test` fails if one gets in.

## How it is built
| Part | File |
|---|---|
| Dates, repeats, quick add (shared by app and server) | `public/core.js` |
| App, offline copy and queue, notifications | `public/app.js`, `public/store.js`, `public/sw.js` |
| Routing, connector approval | `src/index.js` |
| Every change to data | `src/ops.js` |
| Pages: library and editor, text format | `public/pages.js`, `public/md.js` |
| Notion import (runs in the browser) | `public/notion.js` |
| Drive files and backup | `src/drive.js` |
| Calendar sync | `src/calendar.js` |
| Claude connector | `src/mcp.js` |
| Todoist import, reminders, sign-in, schema | `src/todoist.js`, `src/push.js`, `src/auth.js`, `src/db.js` |

`npm test` runs the real Worker on your computer against pretend Google and Todoist servers. No build step.

## Known limits
- Guests are invited in Google Calendar, because the robot account isn't allowed to.
- Moving a whole repeating event to another weekday is done in Google Calendar. Its time, title and place can be changed here.
- Events are shown from about a month back to 13 months ahead.

What may come next: [docs/BACKLOG.md](docs/BACKLOG.md).

MIT licence.
