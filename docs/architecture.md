# Architecture

One Cloudflare Worker serves the app, its API, the calendar sync and the Claude connector. Data is in D1. Plain JavaScript modules, no build step.

## How a change travels
1. The app calls `mutate({ op: 'task.save', task: id, set: {…} })` in `public/store.js`.
2. `change()` applies it to the copy in memory, so the screen updates at once. The op waits in a queue in `localStorage`. Page texts are kept in IndexedDB, because they are too big for it.
3. `send()` posts up to 5 ops to `/api/ops`. If the server fails, they stay queued, the app says so and retries one at a time.
4. `applyOps()` in `src/ops/index.js` applies them. Every op has an id, kept in `op_log`, so sending one twice changes nothing.
5. `refresh()` fetches `/api/state` and rebuilds the copy, with unsent ops on top.

The Claude connector uses the same `applyOps`. **Every change goes through ops**, so a new field or rule needs both `public/local-changes.js` and `src/ops/`. Rules both sides need go in `public/core.js`.

## Browser: `public/`
| File | Job |
|---|---|
| `app.js` | Starts the app: listeners for clicks, keys and typing, updating itself |
| `store.js` | Local copy, queue, sending, page texts |
| `local-changes.js` | What each op does to the local copy, one function per op |
| `core.js` | Shared with the server: dates, repeats, quick add, `syncDates`, `moveOn` |
| `journey.js`, `ui/journey.js`, `ui/journey-tasks.js` | The Journey: its rules (goal, places, weeks), its page and the line on Today, and the list of tasks behind the road |
| `md.js` | Page text (Markdown) to editable blocks and back |
| `ui/frame.js` | `draw()`, the frame around each screen, moving between addresses |
| `ui/views.js`, `ui/settings.js`, `ui/task-view.js`, `ui/tree.js`, `ui/pieces.js` | The screens and the pieces they share |
| `ui/task-panel.js`, `ui/event-panel.js`, `ui/structure-panel.js` | Panels, with their own buttons and forms |
| `ui/task-changes.js` | Complete, skip, delete, quick add: each with its message and Undo |
| `ui/menu.js` | Command menu and shortcut list |
| `ui/actions.js` | Every button and form by name |
| `ui/state.js`, `ui/lookup.js`, `ui/look.js`, `ui/dom.js` | What is on screen, questions about the data, colours and icons, small helpers |
| `pages/` | Page editor, shelves of pages, placing pages. The rest of the app uses only `pages/index.js` |
| `side.js` | Sidebar width, hiding, and dragging to move or reorder |
| `map.js` | The overview map and the small drawings (`scene`) |
| `notion.js` | Reads a Notion export in the browser |
| `sw.js` | Offline copy of the app's files, reminders |
| `app.css` | All styling; colours are variables at the top |

`draw()` rebuilds the sidebar and the view as text. Buttons carry `data-a="name"`, which calls `actions.name(dataset)`. Screen preferences (open branches, sidebar width, map shown) are in `localStorage` under `hub-prefs`, per device.

Addresses: `#today`, `#upcoming`, `#tree` (Overview), `#calendar`, `#journey`, `#settings`, `#p-ID` project, `#i-ID` initiative, `#n-ID` page, `#task-ID` (a task, by its lasting id or its number, as in `#task-HOME-12`), `#new`.

## Server: `src/`
| File | Job |
|---|---|
| `index.js` | Sends each request to the right place; the clock job |
| `api.js` | The app's API, as a table of routes |
| `state.js`, `journey.js` | What the app loads; the totals and tasks behind the Journey |
| `ops/` | Every change to data. `index.js` applies them, `fields.js` checks values, the rest is by subject |
| `mcp/` | The tools Claude sees. `schema.js` describes them, `lookup.js` finds things by name, the rest is by subject |
| `calendar/` | Two-way Google Calendar sync: `push.js` sends, `pull.js` fetches, `index.js` runs both |
| `drive/` | Files of pages and tasks, and the nightly backup, using `drive.file` access only |
| `auth.js`, `authorize.js` | Google sign-in for the one allowed address; approving Claude |
| `db.js` | Schema steps, query helpers |
| `errors.js`, `encoding.js`, `http.js` | `UserError` and `bad()`, base64url, JSON replies |
| `push.js` | Reminders |
| `todoist.js` | One-time import |

The clock job runs every minute: reminders, calendar, backup, clean-up.

## Tests: `test/`
`npm run check` runs the linter, the format check and these tests: `core` (dates, repeats, quick add), `local-changes` (the app's copy), `journey` (weeks, goals, places), `hub` (the real Worker against pretend Google and Todoist in `mock.js`), `pages` (text and Notion import), `shell` (the offline file list) and `secrets` (no keys or exports in the repo). They run one file at a time.

`npm run test:browser` uses the app in Chrome, at phone width and wide: adding, completing, skipping, the calendar and working offline. GitHub runs both on every push.
