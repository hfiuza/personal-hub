# Decisions

What was chosen and why. Add a line when something is settled; change it if it is reopened.

| Decision | Why |
|---|---|
| Cloudflare Workers and D1 | Fits the free plan, runs all the time, and stops at its limits instead of charging |
| Own app instead of a paid one | Tasks, calendar and notes in one private place, shaped by its owner |
| Public code, private data | Code is here; data is in D1, keys in Secrets, backups in the owner's Drive |
| No AI inside the hub | The owner manages it by asking Claude, through the connector |
| One allowed Google account | Nobody else can sign in, even knowing the address |
| Calendar through a service account | Only calendars shared with it are visible. It cannot invite guests; that is done in Google Calendar |
| Drive access limited to files the hub made | It never sees the rest of the owner's Drive |
| No framework, no build step | Fewer parts to break or update |
| Prettier, ESLint and Chrome tests, for development only | One style, and mistakes found before they go live. Nothing extra reaches the browser |
| Every change is an op with an id | Works offline, and is safe to send twice |
| The deadline leads, and a date equals it | One day per task |
| Initiatives → projects → tasks and pages | Replaced themes as the way to organise |
| Todoist and Notion were imported once | The hub replaced them; nothing stays in sync |
| Documentation in the repo, not GitHub's Wiki tab | It changes in the same commit as the code |
| Progress is a road, with a weekly goal instead of daily streaks | It should encourage. A bad day or week costs nothing, and adding tasks earns nothing |
| News, sharing from the phone, message inboxes | Later: see [BACKLOG.md](BACKLOG.md) |
