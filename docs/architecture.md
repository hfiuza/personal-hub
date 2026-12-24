# Architecture

One Cloudflare Worker serves the app, its API, the calendar sync and the Claude connector. Data is in D1. Plain JavaScript modules, no build step.

## How a change travels
1. The app calls `mutate({ op: 'task.save', task: id, set: {…} })` in `public/store.js`.
2. `change()` applies it to the copy in memory, so the screen updates at once. The op waits in a queue in `localStorage`. Page texts are kept in IndexedDB, because they are too big for it.
3. `send()` posts up to 5 ops to `/api/ops`. If the server fails, they stay queued, the app says so and retries one at a time.
4. `applyOps()` in `src/ops.js` applies them. Every op has an id, kept in `op_log`, so sending one twice changes nothing.
5. `refresh()` fetches `/api/state` and rebuilds the copy, with unsent ops on top.

The Claude connector uses the same `applyOps`. **Every change goes through ops**, so a new field or rule needs both `change()` in `store.js` and the op in `src/ops.js`. Rules both sides need go in `public/core.js`.

## Browser: `public/`
| File | Job |
|---|---|
| `app.js` | Screens (`VIEW`), sidebar tree, task and event panels, command menu, actions (`A`), forms (`FORM`), shortcuts, updating itself |
| `side.js` | Sidebar width, hiding, and dragging to move or reorder |
| `map.js` | The overview map and the small drawings (`scene`) |
| `pages.js` | Page editor, shelves of pages, placing pages |
| `store.js` | Local copy, queue, sending, page texts |
| `core.js` | Shared with the server: dates, repeats, quick add, `syncDates` |
| `md.js` | Page text (Markdown) to editable blocks and back |
| `notion.js` | Reads a Notion export in the browser |
| `sw.js` | Offline copy of the app's files, reminders |
| `app.css` | All styling; colours are variables at the top |

`draw()` rebuilds the sidebar and the view as text. Buttons carry `data-a="name"`, which calls `A.name(dataset)`. Screen preferences (open branches, sidebar width, map shown) are in `localStorage` under `hub-prefs`, per device.

Addresses: `#today`, `#upcoming`, `#tree` (Overview), `#calendar`, `#settings`, `#p-ID` project, `#i-ID` initiative, `#n-ID` page, `#task-ID`, `#new`.

## Server: `src/`
| File | Job |
|---|---|
| `index.js` | Routes under `/api`, the state sent to the app, approving Claude, the scheduled job |
| `ops.js` | Every change to data, with checks |
| `db.js` | Schema steps, query helpers |
| `auth.js` | Google sign-in for the one allowed address, sessions |
| `calendar.js` | Two-way Google Calendar sync through a service account |
| `drive.js` | Page files and the nightly backup, using `drive.file` access only |
| `mcp.js` | The tools Claude sees |
| `push.js` | Reminders |
| `todoist.js` | One-time import |

The clock job runs every minute: reminders, calendar, backup, clean-up.

## Tests: `test/`
`core` (dates, repeats, quick add), `hub` (the real Worker against pretend Google and Todoist in `mock.js`), `pages` (text and Notion import), `secrets` (no keys or exports in the repo). They run one file at a time. Screens are not covered: check those in a browser.
