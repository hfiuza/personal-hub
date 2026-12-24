# Setup

Everything here is free. Use personal accounts, and enter keys only in Cloudflare.

## 1. Put the hub online
1. In [Cloudflare](https://dash.cloudflare.com), open **Workers & Pages → Create application → Import a repository** and connect GitHub. Give Cloudflare access to this repository only.
2. Choose this repository. Keep the name `personal-hub`, leave the build command empty, and use `npx wrangler deploy` as the deploy command.
3. Deploy. Cloudflare creates the database and storage on its own. If the log says a D1 database or KV namespace is missing, create one of each under **Storage & Databases** and bind them to the Worker as `DB` and `OAUTH_KV`, then deploy again.
4. Note the address, such as `https://personal-hub.YOURNAME.workers.dev`.

## 2. Sign in with Google
In [Google Cloud](https://console.cloud.google.com), in your project:
1. Open **Google Auth Platform** and fill in the app name and your email. Choose **External**, and add yourself under **Audience → Test users**. It can stay in "Testing": the hub only asks who you are.
2. **Clients → Create client → Web application**. Under *Authorised redirect URIs* add your hub's address followed by `/auth/callback`.

In Cloudflare, open the Worker, then **Settings → Variables and Secrets**, and add these with type **Secret**:

| Name | Value |
|---|---|
| `ALLOWED_EMAIL` | The one Google address allowed in |
| `GOOGLE_CLIENT_ID` | From the client you created |
| `GOOGLE_CLIENT_SECRET` | From the client you created |

Open the hub and sign in.

## 3. Google Calendar
1. In Google Cloud, enable the **Google Calendar API**.
2. **IAM & Admin → Service Accounts → Create**. No roles are needed. Then **Keys → Add key → JSON**.
3. In Cloudflare add the secret `GOOGLE_SERVICE_ACCOUNT` with the whole content of that file, then delete the file.
4. In Google Calendar, open a calendar's **Settings → Share with specific people**, add the robot's address and choose **Make changes to events**. Start with a spare calendar.
5. In the hub, **Settings → Google Calendar**, paste the calendar ID and connect.

## 4. Todoist
1. Add the secret `TODOIST_TOKEN` (Todoist: **Settings → Integrations → Developer**).
2. In the hub, **Settings → Import from Todoist → Start import**, and keep the page open.
3. Compare the counts, look for "Check repeat", and tick your knowledge projects.
4. When you're happy, delete the `TODOIST_TOKEN` secret.

## 5. Google Drive, for images and nightly backups
1. In your Google Cloud project, enable the **Google Drive API**.
2. In **Google Auth Platform → Audience**, click **Publish app**. While an app is in "Testing", Google ends its Drive access every 7 days. The hub still lets in only `ALLOWED_EMAIL`.
3. In the hub, **Settings → Connect Google Drive**, and tick the Drive permission. The hub can only see files it creates itself.

Backups are readable JSON files in **Personal hub → Backups**, one folder per night, kept for 30 days (the first of each month is kept for good).

## 6. Notion, once
1. In Notion: **Settings → General → Export all workspace content**, as **Markdown & CSV**, with subpages and folders for subpages.
2. In the hub, connect Drive first if you want images, then **Settings → Import from Notion** and choose the .zip as it is.

## 7. Phone, reminders and Claude
- **Android:** open the hub in Chrome, then menu → **Add to home screen → Install**. In the hub, **Settings → Reminders → Turn on**.
- **Claude:** add a custom connector with your hub's address followed by `/mcp`, and approve it on the page that opens.
- **Claude Code:** `claude mcp add --transport http hub https://YOUR-ADDRESS/mcp`, then `/mcp` to sign in.

## Staying free
Don't add a payment card or upgrade the Workers plan. If a daily limit is ever reached, the hub pauses until midnight UTC.
