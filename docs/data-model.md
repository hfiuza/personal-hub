# Data model

**Initiatives → projects → tasks and pages.** An initiative can also hold pages directly. The schema is in `src/db.js`.

| Table | Notes |
|---|---|
| `initiatives` | `color` 0 means "none chosen": the app gives it the next free colour |
| `projects` | `key` is the prefix of task IDs. `kind`: `tasks`, or `knowledge` for notes kept out of task lists |
| `tasks` | `num` + project key = the ID (`HOME-12`). `parent_id` makes a subtask |
| `completions` | One row each time a task is completed. `repeated` marks repeating tasks: the Journey counts those here, and all others by `done_at`. Kept for good |
| `comments` | On tasks |
| `pages` | `body` is Markdown, `props` are named fields, `rev` counts edits |
| `page_versions` | Earlier texts, the latest 40 per page. One is kept at most every 10 minutes, but always when someone else (another device, or Claude) wrote the text being replaced |
| `themes` | Older way to group pages. Still works, but pages now belong to a project or initiative |
| `events`, `calendars`, `conflicts` | Copy of Google Calendar, and overwritten versions |
| `files` | Index of files kept in Google Drive. Page texts and task notes show them as `![name](/api/file/ID)` |
| `kv`, `sessions`, `push_subs`, `op_log` | Settings, sign-ins, devices, ops already applied |

## Rules
- **The deadline leads.** `deadline` is the main date. `due_date`, when set, is always the same day; it adds a time, reminder or repeat. `syncDates` in `public/core.js` enforces it:
  - set the date → the deadline moves with it;
  - set the deadline → an existing date moves with it;
  - clear the deadline → the date goes too; clear the date → the deadline stays;
  - both given → the deadline wins.
- A repeating task moves to its next date when completed, instead of closing. Skipping it moves it the same way, without a completion.
- Moving a task to another project gives it a new number and takes up to 8 direct subtasks along.
- A page has one home: a parent page, else a project, else an initiative. A subpage lives where its parent lives.
- The project `inbox` is built in, can't be deleted, and holds tasks nobody has placed. The app hides it while it is empty.
- Deleting sets `deleted_at`, so it can be undone. Deleting an initiative leaves its projects without one.
- `sort` is a decimal. Dragging puts an item halfway between its neighbours, or renumbers the list if there is no room.
- Dates are `YYYY-MM-DD` in the owner's time zone; moments are milliseconds.

## The Journey
- 1 league for each task done, 1 more if it was done by its deadline. Creating and skipping earn nothing, and nothing is ever taken away for a missed week.
- The long road counts from the day in `kv.journey_start`, set when its database step ran. A week or a month always counts all its days, also those before that. Deleted tasks and knowledge projects don't count, so archive a finished project instead of deleting it.
- The week starts on Sunday with a goal of 10; the month on the 1st with 10 a week for its days. The numbers are at the top of `public/journey.js`.

## Limits
5 ops per request from the app, 8 tasks per call from Claude (4 when turning tasks into pages). D1's free plan allows 5 million rows read and 100,000 written a day; past that it stops until the next day, it doesn't charge.
