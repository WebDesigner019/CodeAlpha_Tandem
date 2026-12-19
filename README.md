# Tandem

[![Watch a task move between teammates in Tandem (0:45)](docs/walkthrough-cover.png)](https://cdn.jsdelivr.net/gh/WebDesigner019/CodeAlpha_Tandem@d9d84fc/docs/walkthrough.mp4)

**[▶ Watch the walkthrough · 0:45](https://cdn.jsdelivr.net/gh/WebDesigner019/CodeAlpha_Tandem@d9d84fc/docs/walkthrough.mp4)** &nbsp; · &nbsp; [MP4 in this repository](docs/walkthrough.mp4) &nbsp; · &nbsp; [Desktop screenshot](docs/desktop.png)

Tandem is a shared project workspace for small teams. Assign a task, discuss it on the card, and move it from **To do** through **In progress** and **In review** to **Done**. Teammates see changes without refreshing the page.

[First project](docs/welcome.png) · [Task assignment](docs/assign.png) · [Discussion](docs/comments.png) · [List view](docs/list.png) · [Mobile board](docs/mobile.png)

## When two teammates edit the same task

Alice and Ben both open version 1 of a task. Ben marks it **Done**. Alice still has her original form open and moves it to **In review**. Which update should the board keep?

Tandem keeps Ben’s change. Each edit carries the version the person opened. After Ben saves, the stored version becomes 2. Alice’s request still carries version 1, so the API returns **HTTP 409 Conflict** and asks her to reopen the task. She can review the latest version before deciding what to change.

The [two-session integration test](test.js) reproduces this sequence and checks that the task stays Done and the original comment survives. The same version check applies to deletion.

## Live collaboration

The browser sends edits as JSON over HTTP. Each open project also maintains a **Server-Sent Events** connection. When a member changes a task, the server sends a short change signal to that project’s connected clients.

```mermaid
sequenceDiagram
    participant Ben
    participant API as Express API
    participant DB as SQLite
    participant Alice
    Ben->>API: Save task with version 1
    API->>DB: Check membership and task version
    API->>DB: Save Done and increment version
    API-->>Alice: Project changed (SSE)
    Alice->>API: Request latest board
    API-->>Alice: Members, tasks and comments
    Alice->>API: Submit open form with version 1
    API-->>Alice: 409 Conflict
```

Clients fetch a fresh board after a signal or reconnection. That gives the [browser](public/board.js) one way to recover current state and lets the [API](server.js) recheck membership on each read. The trade-off is a full board fetch for every change. The event connections live in one Node process, which suits small teams. Multiple instances would need a shared way to distribute events.

## Technology and architecture

| Layer | Implementation | Responsibility |
| --- | --- | --- |
| Interface | HTML, CSS, JavaScript ES modules | [Board and list views, task editing, discussion, search, and filtering](public/board.js) |
| Interaction | Native drag and drop, HTML dialogs, form controls | [Keyboard and touchscreen alternatives](public/ui.js) for working with tasks |
| API | Node.js, Express 5 | [Project membership, assignments, invitations, comments, and version checks](server.js) |
| Live updates | EventSource and Server-Sent Events | Project-specific change notifications and refresh on reconnect |
| Persistence | SQLite via node:sqlite | Users, sessions, projects, memberships, tasks, and comments |
| Identity | Node crypto and HTTP-only cookies | [Salted scrypt password hashes, token digests, session expiry, and request validation](core.js) |
| Visual system | DM Sans, Lucide, CSS | [Responsive layouts](public/style.css) and a [local SVG sprite](icons.mjs) |
| Verification | node:test, node:assert, fetch | [Integration tests](test.js) using two independent sessions and an in-memory database |

## Access and ownership

- **Project owners** issue a single-use invitation valid for 24 hours. Generating a new code replaces the previous one. SQLite stores a digest of the code. Joining adds the member and consumes the invitation in one transaction.
- **Project members** can create, edit, discuss, and delete tasks. Assignees must belong to the project. Deleting a task removes its comments.
- **Project boundaries** apply to board reads, event streams, and writes. Each task lookup includes the project ID, so membership in one workspace does not grant access to another.

## Run locally

Use Node.js 22.16 or later and npm. The repository pins Node 24.

```sh
npm ci
npm test
npm start
```

Open [Tandem](http://127.0.0.1:4312). The app creates `tandem.sqlite` on first use. Set `DB_PATH` to choose another file or `PORT` to change the port.

To see a handoff, open a project in one browser window and invite a second account in a private window. Assign a task to that account, open **My tasks**, and change its status. The first window updates automatically.

<details>
<summary>HTTP API reference</summary>

| Method | Path | Purpose |
| --- | --- | --- |
| GET | `/api/me` | Current account |
| POST | `/api/register`, `/api/login`, `/api/logout` | Account and session management |
| GET, POST | `/api/projects` | List accessible projects or create one |
| POST | `/api/projects/:id/invite`, `/api/join` | Issue or redeem an invitation |
| GET | `/api/projects/:id` | Members, tasks, and comments |
| GET | `/api/projects/:id/stream` | Project event stream |
| POST | `/api/projects/:id/tasks` | Create a task |
| POST | `/api/projects/:id/tasks/:task` | Update or move a task |
| POST | `/api/projects/:id/tasks/:task/comments` | Add a comment |
| POST | `/api/projects/:id/tasks/:task/delete` | Delete a task |
| GET | `/healthz` | Check the database connection |

POST requests use JSON and the `X-Requested-With: tandem` header. Updates and deletions must include the current task version.

</details>

---

Built by [WebDesigner019](https://github.com/WebDesigner019) during the CodeAlpha Full Stack Development internship.
