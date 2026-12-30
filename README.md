# Personal hub

A private home for tasks, projects and Google Calendar. One person, one login, no AI inside, and designed to fit Cloudflare's free plan.

- **Initiatives → projects → tasks**, with IDs (`HOME-12`), statuses, priorities, subtasks, labels, comments, repeats, list and board views, a command menu (Ctrl K) and keyboard shortcuts (`?`)
- **Knowledge projects** for notes that aren't work to do
- **Pages** in an initiative or project, with subpages, fields, tags, tables, images, templates, links between pages and earlier versions
- **Google Drive** for images and files in pages and tasks, and a nightly backup, and a one-time **Notion import**
- **Quick add:** `Pay rent every 5th 18:00 #home p1`, in English or Portuguese
- **Google Calendar, both ways**, with every overwritten version kept so it can be restored
- **Todoist import**, safe to repeat
- **Works offline**, installs on Android and desktop, sends task reminders
- **Private connector (MCP)** so Claude can read and edit the hub once its owner approves it
- **The Journey:** finished tasks move you along a road, by week, month and project
- **An overview drawn as an old map**, with a road through what is due

## Set it up
Follow [docs/SETUP.md](docs/SETUP.md).

## What is stored where
This repository holds code only. Tasks, events and comments live in the owner's private Cloudflare D1 database. Keys live in Cloudflare Secrets. Never commit exports, `.dev.vars` or key files; `npm test` fails if one gets in.

## How it is built
Plain JavaScript on one Cloudflare Worker, no build step. Start with [CLAUDE.md](CLAUDE.md), which leads to pages on the [architecture](docs/architecture.md), [data](docs/data-model.md), [design](docs/design.md), [decisions](docs/decisions.md) and [lessons](docs/lessons.md).

`npm test` runs the real Worker on your computer against pretend Google and Todoist servers.

## Known limits
- Guests are invited in Google Calendar, because the robot account isn't allowed to.
- Moving a whole repeating event to another weekday is done in Google Calendar. Its time, title and place can be changed here.
- Events are shown from about a month back to 13 months ahead.

What may come next: [docs/BACKLOG.md](docs/BACKLOG.md).

MIT licence.
