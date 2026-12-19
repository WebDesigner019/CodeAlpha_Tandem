# Tandem

A collaborative project workspace for small teams, built for CodeAlpha Full Stack Development, Task 3.

![Studio launch project](docs/desktop.png)

## Run locally

Use Node.js 22.16 or newer with npm. No API keys, hosted services or email setup are needed. Some Node versions print an experimental warning for SQLite.

```sh
npm ci
npm start
```

Open [Tandem on port 4312](http://127.0.0.1:4312). **Explore a sample board** creates a separate demo account and nine starter tasks. It is intended for a quick tour. Signing out ends your access to that generated account. Create an account with a sample email and unique demo password for a workspace you can reopen.

[Sign-in](docs/signin.png) · [First project](docs/welcome.png) · [Assignment](docs/assign.png) · [Comments](docs/comments.png) · [List](docs/list.png) · [Mobile](docs/mobile.png)

## Try collaboration

1. Register in a regular browser window. Create a project or choose **Try sample board**.
2. Select **Invite** and generate a code. It works once, expires after 24 hours and is replaced if you generate another.
3. Open the same local URL in a private window. Register with a different sample email, select **Join project** and paste the code.
4. In the first window, create a task and choose the second account as assignee. Set a priority, label and optional deadline.
5. In the private window, select **My tasks**, open the card, add a comment and change its status. Save and watch the first board update.
6. Drag a card across columns or use the status field with a keyboard or touchscreen. Switch to the list and try the priority and text filters.

**All tasks** and **My tasks** apply to the selected project. Press / to focus search. Search covers the title, description, label and assignee. Owners manage invitations. All members can create, edit, discuss and delete tasks. Deleting a task also deletes its comments.

## Product and brand

Tandem keeps the handoff between teammates visible. Ownership, deadlines and priority appear on the card. Discussion stays with the task. The paired strokes in the mark and the interlocking forms on the sign-in screen echo the collaboration theme. A neutral canvas, violet actions, text labels and four stage indicators keep the board readable. The layout switches to a single column on small screens.

## Architecture

- The browser uses HTML, CSS, JavaScript modules, local DM Sans fonts and Lucide icons. The last project is remembered per account. Other workspace data lives in SQLite.
- `core.js` supplies Express middleware, validation, salted scrypt hashes, HTTP-only session cookies and database helpers. `server.js` implements projects, membership, tasks, invitations and comments.
- The SQLite schema relates users and projects through a membership table. The server verifies membership on every project route and checks each assignee. Comments reference a task and an author. Versioned updates reject stale edits with HTTP 409.
- The API sends a change signal over a project-specific Server-Sent Events stream. Clients fetch an authorized snapshot after a change or reconnection. Normal edits use HTTP. This avoids a separate messaging service for a single-process local demo.
- `tandem.sqlite` and journal files are excluded from version control. Even sample projects persist until the local database is retired.

| Route | Purpose |
| --- | --- |
| GET /api/me | Current account |
| POST /api/register, /api/login, /api/logout | Sessions |
| GET or POST /api/projects | List accessible projects or create one |
| POST /api/projects/:id/invite, /api/join | Generate and redeem a single-use invitation |
| GET /api/projects/:id | Team, tasks and discussion |
| GET /api/projects/:id/stream | Live change notifications |
| POST /api/projects/:id/tasks | Create a task |
| POST /api/projects/:id/tasks/:task | Edit or move a task |
| POST /api/projects/:id/tasks/:task/comments | Add a comment |
| POST /api/projects/:id/tasks/:task/delete | Delete a versioned task |

POST requests use JSON and the `X-Requested-With: tandem` header.

## Tests and deployment

`npm test` runs the integration flow with two independent sessions against an in-memory database. It checks private projects, invitation reuse, assigned users, unauthorized access, stale edits, comments and deletion.

### Hosting configuration

The app listens on 127.0.0.1 by default. Use Node 24 LTS. The local startup command is npm start. The health endpoint is GET /healthz.

For a future [Render web service](https://render.com/docs/web-services), use npm ci as the build command, npm start as the start command and /healthz as the health path. Mount a [persistent disk](https://render.com/docs/disks) at /var/data before taking public traffic. Only files on the disk persist across redeployments. A free instance cannot preserve this SQLite database. Run one instance.

| Variable | Hosted value |
| --- | --- |
| NODE_ENV | production |
| HOST | 0.0.0.0 |
| PORT | Assigned by host |
| DB_PATH | /var/data/tandem.sqlite |
| PUBLIC_ORIGIN | The exact HTTPS origin without a path. On Render the app defaults to RENDER_EXTERNAL_URL. |
| TRUST_PROXY | 1 only if the app is behind a single trusted proxy that sets forwarding headers. Otherwise leave unset. |

Use HTTPS and start with a fresh database. Keep database files, customer or team data and credentials out of version control. Back up SQLite using a consistent database backup. Enable public registration only when you are ready to handle account data. Production mode requires an HTTPS origin and sets Secure, HttpOnly, SameSite=Strict session cookies. Configure ingress limits before opening the service to the public.

Allow long-lived HTTP connections and disable buffering on the event stream. A single process distributes project updates in memory. Before a public launch, plan cleanup for generated sample accounts.

### Assets

All artwork is supplied with this repository. The local Lucide SVG sprite includes its license. Rebuild it with node icons.mjs after updating the icon list. Fonts are served locally from Fontsource.
