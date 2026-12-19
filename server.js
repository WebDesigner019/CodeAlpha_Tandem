import { setup, check, field } from './core.js'
import { pathToFileURL } from 'node:url'
import { randomBytes, createHash } from 'node:crypto'
const inviteDigest = (code) => createHash('sha256').update(code).digest('hex')

const sample = [
  [
    'Build the creator press kit',
    'Gather product stills and a short studio bio.',
    'Content',
    0,
    'High',
    2,
  ],
  [
    'Check contrast on mobile',
    'Review the navigation and footer on small screens.',
    'Design',
    0,
    'Medium',
    3,
  ],
  ['Draft the launch email', 'Write a short intro for subscribers.', 'Content', 0, 'Low', 6],
  [
    'Art direction for the campaign',
    'Choose imagery and colors for the first collection.',
    'Design',
    1,
    'High',
    1,
  ],
  [
    'Polish the checkout flow',
    'Review totals, delivery copy and form validation.',
    'Engineering',
    1,
    'Medium',
    4,
  ],
  [
    'Approve the new wordmark',
    'Compare the compact and full logo lockups.',
    'Design',
    2,
    'Medium',
    3,
  ],
  [
    'Test the storefront on Safari',
    'Check the collection grid and product pages.',
    'Engineering',
    2,
    'High',
    5,
  ],
  ['Define the color system', 'Collect reusable tokens for the brand.', 'Design', 3, 'Low', 0],
  ['Set up analytics', 'Document events for the first release.', 'Engineering', 3, 'Medium', 0],
]
export function createBoard(file = 'tandem.sqlite') {
  const { app, db, one, all, run, transaction, protect, finish } = setup(file, 'tandem', [
    'dm-sans',
  ])
  db.exec(`CREATE TABLE IF NOT EXISTS projects(id INTEGER PRIMARY KEY, name TEXT, owner INTEGER REFERENCES users, invite TEXT UNIQUE, expires INTEGER);
    CREATE TABLE IF NOT EXISTS members(project INTEGER REFERENCES projects, user INTEGER REFERENCES users, PRIMARY KEY(project,user));
    CREATE TABLE IF NOT EXISTS tasks(id INTEGER PRIMARY KEY AUTOINCREMENT, project INTEGER REFERENCES projects, title TEXT, description TEXT,
      label TEXT, stage INTEGER, priority TEXT, due TEXT, assignee INTEGER REFERENCES users, version INTEGER DEFAULT 1);
    CREATE TABLE IF NOT EXISTS comments(id INTEGER PRIMARY KEY, task INTEGER REFERENCES tasks ON DELETE CASCADE,
      author INTEGER REFERENCES users, text TEXT, created INTEGER);
    CREATE INDEX IF NOT EXISTS task_project ON tasks(project);
    CREATE INDEX IF NOT EXISTS comment_task ON comments(task);`)
  protect()
  // Clients receive invalidation events only. Every read rechecks project membership.
  for (const row of all('SELECT id,invite FROM projects WHERE length(invite)=32')) {
    run('UPDATE projects SET invite=? WHERE id=?', inviteDigest(row.invite), row.id)
  }
  const streams = new Map()
  function notify(id) {
    for (const res of streams.get(id) || []) res.write('data: changed\n\n')
  }
  function member(id, user) {
    check(
      one('SELECT 1 FROM members WHERE project=? AND user=?', id, user),
      'Project membership required.',
      403,
    )
  }
  function insert(project, t) {
    return run(
      'INSERT INTO tasks(project,title,description,label,stage,priority,due,assignee) VALUES(?,?,?,?,?,?,?,?)',
      project,
      ...t,
    )
  }
  function makeProject(name, user, example = false) {
    return transaction(() => {
      const id = run('INSERT INTO projects(name,owner) VALUES(?,?)', name, user)
      run('INSERT INTO members VALUES(?,?)', id, user)
      if (example)
        sample.forEach(([title, desc, label, stage, priority, days], i) => {
          const date = new Date(Date.now() + days * 86400000).toISOString().slice(0, 10)
          insert(id, [title, desc, label, stage, priority, date, i % 3 === 1 ? null : user])
        })
      return id
    })
  }
  app.get('/api/projects', (req, res) => {
    const list = () =>
      all(
        'SELECT id,name,owner FROM projects JOIN members ON project=id WHERE user=? ORDER BY id',
        req.user.id,
      )
    res.json(list())
  })
  app.post('/api/projects', (req, res) => {
    res.status(201).json({
      id: makeProject(
        field(req.body.name, 'Project name', 64),
        req.user.id,
        req.body.sample === true,
      ),
    })
  })
  app.post('/api/join', (req, res) => {
    const code = field(req.body.code, 'Invitation', 32, 32)
    const { id } = transaction(() => {
      const p = one(
        'SELECT id FROM projects WHERE invite=? AND expires>?',
        inviteDigest(code),
        Date.now(),
      )
      check(p, 'Invitation expired, used or invalid.', 404)
      check(
        !one('SELECT 1 FROM members WHERE project=? AND user=?', p.id, req.user.id),
        'Already a member.',
        409,
      )
      run('INSERT INTO members VALUES(?,?)', p.id, req.user.id)
      run('UPDATE projects SET invite=NULL WHERE id=?', p.id)
      return p
    })
    notify(id)
    res.json({ id })
  })
  app.use('/api/projects/:id', (req, res, next) => {
    req.project = Number(req.params.id)
    check(Number.isSafeInteger(req.project))
    member(req.project, req.user.id)
    next()
  })
  app.post('/api/projects/:id/invite', (req, res) => {
    check(
      one('SELECT 1 FROM projects WHERE id=? AND owner=?', req.project, req.user.id),
      'Only the owner can invite members.',
      403,
    )
    const code = randomBytes(16).toString('hex')
    run(
      'UPDATE projects SET invite=?, expires=? WHERE id=?',
      inviteDigest(code),
      Date.now() + 86400000,
      req.project,
    )
    res.json({ code })
  })
  app.get('/api/projects/:id/stream', (req, res) => {
    const id = req.project
    if (!streams.has(id)) streams.set(id, new Set())
    const group = streams.get(id)
    group.add(res)
    res.set({ 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache' })
    res.flushHeaders()
    res.write(': connected\n\n')
    const timer = setInterval(() => {
      if (!one('SELECT 1 FROM sessions WHERE key=? AND expiry>?', req.key, Date.now())) res.end()
      else res.write(': ping\n\n')
    }, 20000)
    res.on('close', () => {
      clearInterval(timer)
      group.delete(res)
      if (!group.size) streams.delete(id)
    })
  })
  app.get('/api/projects/:id', (req, res) => {
    const id = req.project
    res.json({
      members: all(
        'SELECT id,name FROM users JOIN members ON user=id WHERE project=? ORDER BY id',
        id,
      ),
      tasks: all('SELECT * FROM tasks WHERE project=? ORDER BY id DESC', id),
      comments: all(
        'SELECT c.* FROM comments c JOIN tasks t ON t.id=c.task WHERE t.project=? ORDER BY c.id',
        id,
      ),
    })
  })
  function values(project, t) {
    const title = field(t.title, 'Task title', 120)
    const description = field(t.description ?? '', 'Description', 1400, 0)
    const label = field(t.label ?? 'General', 'Label', 24)
    check(Number.isInteger(t.stage) && t.stage >= 0 && t.stage <= 3, 'Choose a status.')
    check(['High', 'Medium', 'Low'].includes(t.priority), 'Choose a priority.')
    const due = t.due ?? ''
    check(
      typeof due === 'string' &&
        (!due ||
          (/^\d{4}-\d\d-\d\d$/.test(due) &&
            Number.isFinite(Date.parse(due)) &&
            new Date(due).toISOString().startsWith(due))),
      'Invalid date.',
    )
    const assignee = t.assignee ?? null
    if (assignee !== null) {
      check(Number.isSafeInteger(assignee))
      member(project, assignee)
    }
    return [title, description, label, t.stage, t.priority, due, assignee]
  }
  app.post('/api/projects/:id/tasks', (req, res) => {
    const id = insert(req.project, values(req.project, req.body))
    notify(req.project)
    res.status(201).json({ id })
  })
  app.use('/api/projects/:id/tasks/:task', (req, res, next) => {
    req.task = one('SELECT * FROM tasks WHERE project=? AND id=?', req.project, req.params.task)
    check(req.task, 'Task not found.', 404)
    next()
  })
  app.post('/api/projects/:id/tasks/:task/comments', (req, res) => {
    const id = run(
      'INSERT INTO comments(task,author,text,created) VALUES(?,?,?,?)',
      req.task.id,
      req.user.id,
      field(req.body.text, 'Comment', 1200),
      Date.now(),
    )
    notify(req.project)
    res.status(201).json({ id })
  })
  app.post(
    ['/api/projects/:id/tasks/:task', '/api/projects/:id/tasks/:task/delete'],
    (req, res) => {
      const t = req.task
      check(
        req.body.version === t.version,
        'This task changed. Reopen it to see the latest version.',
        409,
      )
      if (req.path.endsWith('/delete')) run('DELETE FROM tasks WHERE id=?', t.id)
      else
        run(
          'UPDATE tasks SET title=?,description=?,label=?,stage=?,priority=?,due=?,assignee=?,version=version+1 WHERE id=?',
          ...values(req.project, { ...t, ...req.body }),
          t.id,
        )
      notify(req.project)
      res.json({ id: t.id })
    },
  )
  return finish()
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const port = Number(process.env.PORT || 4312)
  const host = process.env.HOST || '127.0.0.1'
  const file = process.env.DB_PATH || 'tandem.sqlite'
  createBoard(file).listen(port, host, () =>
    console.log('Tandem listening on ' + host + ':' + port),
  )
}
