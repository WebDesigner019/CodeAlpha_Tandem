import { $, esc, icon, icons, dialog, modal, message, fail, client, authForm, bind } from './ui.js'

const api = client('tandem')
const stages = ['To do', 'In progress', 'In review', 'Done']
const priorities = ['High', 'Medium', 'Low']
const logo = '<div class="logo"><img src="/mark.svg" width="32" height="32" alt="">Tandem</div>'
let user,
  projects = [],
  current,
  board,
  stream,
  opened,
  drag,
  request = 0,
  navigation = 0
let mode = 'Board',
  mine = false,
  query = '',
  priority = ''
const person = (id) => board.members.find((m) => m.id === id)
const task = (id) => board.tasks.find((t) => t.id === +id)
const base = () => 'projects/' + current.id
const path = (t) => base() + '/tasks/' + t.id
const button = (action, label, id = '', style = '', aria = '') =>
  `<button type="button" data-do="${action}" data-id="${id}" class="${style}" ${aria ? 'aria-label="' + aria + '"' : ''}>${label}</button>`
const option = (val, text, selected) =>
  `<option value="${esc(val)}" ${selected === val ? 'selected' : ''}>${esc(text)}</option>`
function avatar(member) {
  if (!member) return '<span class="unassigned">Unassigned</span>'
  const initials = member.name
    .split(/\s+/)
    .slice(0, 2)
    .map((s) => s[0])
    .join('')
    .toUpperCase()
  return `<span class="avatar tint${member.id % 4}" title="${esc(member.name)}" aria-label="${esc(member.name)}">${esc(initials)}</span>`
}
function landing() {
  $('#workspace').innerHTML = `<main class="landing"><section>${logo}<div class="login">
    ${authForm(false, 'Open your project workspace.').replace('id="title"', 'id="sign-in-heading"')}<div class="or">or</div>
    ${button('demo', 'Explore a sample board ' + icon('arrow-right'), '', 'secondary')}</div>
    <small>Local workspace · Data stays on this computer</small></section>
    <div class="poster"><img src="/art.svg" alt=""></div></main>`
  icons()
}
function shell() {
  if (!current) return
  $('#workspace').innerHTML = `<div class="app"><aside aria-label="Workspace">
    ${logo}
    <small>Workspace</small>
    ${button('all', icon('square-check-big') + 'All tasks', '', 'side selected')}
    ${button('mine', icon('circle-user-round') + 'My tasks', '', 'side')}
    ${button('members', icon('users') + 'Team', '', 'side')}
    <div class="row apart"><small>Projects</small>${button('newProject', icon('plus'), '', 'plain', 'New project')}</div>
    <div class="projects">${projects.map((p) => button('switch', `<span class="project-mark tint${p.id % 4}" aria-hidden="true">${esc(Array.from(p.name)[0].toUpperCase())}</span><span>${esc(p.name)}</span>`, p.id, 'side ' + (p.id === current.id ? 'selected' : ''))).join('')}</div>
    ${button('join', icon('link') + 'Join project', '', 'side')}
    <div class="profile row">${avatar(user)}<div><b>${esc(user.name)}</b><small>${esc(user.email)}</small></div>
    ${button('logout', icon('log-out'), '', 'plain', 'Sign out')}</div></aside>
    <button class="shade" data-do="menu" aria-label="Close menu"></button>
    <main class="main"><header class="row">
      ${button('menu', icon('panel-left'), '', 'plain', 'Toggle menu')}
      <span>Projects</span><span class="slash">/</span><b>${esc(current.name)}</b><span id="live" role="status"></span>
    </header><div id="canvas"></div></main></div>`
}
function empty() {
  $('#workspace').innerHTML = `<main class="onboard">
    <header class="row">${logo}<div class="row userbox">${avatar(user)} ${button('logout', 'Sign out', '', 'secondary')}</div></header>
    <section><img src="/welcome.svg" alt="" width="300" height="160">
    <h1>Welcome, ${esc(user.name.split(' ')[0])}</h1>
    <p>Where would you like to start?</p>
    <div class="paths">
     ${button('newProject', '<b>New project</b><span>Start with a blank board</span>' + icon('arrow-right'), '', 'route primary-route')}
     ${button('join', '<b>Join project</b><span>Enter an invitation code</span>' + icon('arrow-right'), '', 'route')}
    </div>
    ${button('sample', 'Try sample board', '', 'link')}
    </section></main>`
}
async function load(id) {
  const nav = ++navigation
  stream?.close()
  const list = await api('projects')
  if (nav !== navigation) return
  projects = list
  current =
    projects.find((p) => p.id === Number(id || localStorage.getItem('tandem.' + user.id))) ||
    projects[0]
  mine = false
  query = ''
  priority = ''
  mode = 'Board'
  board = null
  shell()
  if (!current) return empty()
  localStorage.setItem('tandem.' + user.id, current.id)
  $('#canvas').innerHTML = '<p class="welcome">Loading tasks…</p>'
  await refresh()
  if (!current || nav !== navigation) return
  stream = new EventSource('/api/' + base() + '/stream')
  stream.onopen = () => {
    status(true)
    refresh().catch(fail)
  }
  stream.onmessage = () => refresh().catch(fail)
  stream.onerror = () => status(false)
}
function status(online) {
  if ($('#live')) {
    $('#live').textContent = online ? 'Live' : 'Reconnecting…'
    $('#live').className = online ? 'online' : ''
  }
}
async function refresh() {
  const serial = ++request,
    project = current
  const data = await api(base())
  if (serial !== request || project !== current) return
  board = data
  if (!$('#tasks')) toolbar()
  $('#team').innerHTML = board.members.slice(0, 5).map(avatar).join('')
  const done = board.tasks.filter((t) => t.stage === 3).length
  $('#progress').innerHTML =
    `<progress aria-label="Tasks completed" max="${board.tasks.length || 1}" value="${done}"></progress> ${done} of ${board.tasks.length} complete`
  draw()
  if (dialog.open && opened && $('#thread')) {
    const latest = task(opened.id)
    if (latest) thread(latest)
    else {
      dialog.close()
      message('A teammate deleted this task.')
    }
  }
}
function toolbar() {
  $('#canvas').innerHTML = `<div class="heading row apart">
    <div><h1>${esc(current.name)}</h1><div class="row" id="progress"></div></div>
    <div class="row teamtools">${button('members', '', '', 'stack', 'View members').replace('class="stack"', 'class="stack" id="team"')}
    ${current.owner === user.id ? button('members', 'Invite', '', 'secondary') : ''}
    ${button('newTask', icon('plus') + 'New task', 0, 'primary')}</div></div>
  <div class="row bar">
    ${button('view', icon('columns-3') + 'Board', 'Board', 'tab') + button('view', icon('list') + 'List', 'List', 'tab')}
    <label class="row search">${icon('search')}<input type="search" aria-label="Search tasks" placeholder="Search" value="${esc(query)}"></label>
    <div class="choice"><select id="priority" aria-label="Filter by priority">${option('', 'All priorities', priority) + priorities.map((p) => option(p, p, priority)).join('')}</select>${icon('chevron-down')}</div>
  </div><div id="tasks"></div>`
  $('.search input').oninput = (e) => {
    query = e.target.value
    draw()
  }
  $('#priority').onchange = (e) => {
    priority = e.target.value
    draw()
  }
}
function card(t) {
  const count = commentCounts.get(t.id) || 0
  const tone = { Design: 'purple', Content: 'pink', Engineering: 'aqua' }[t.label]
  const date = t.due ? new Date(t.due + 'T12:00:00') : null
  const today = new Date()
  today.setHours(0, 0, 0, 0)
  const late = date && date < today && t.stage !== 3
  const due = date?.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    ...(date.getFullYear() !== today.getFullYear() ? { year: 'numeric' } : {}),
  })
  const member = person(t.assignee)
  return `<button class="task" draggable="true" data-do="open" data-id="${t.id}">
    <span class="taskhead row apart"><span class="tag ${typeof tone === 'string' ? tone : ''}">${esc(t.label)}</span>
    <span class="priority ${t.priority}" title="${t.priority} priority">${t.priority}</span></span>
    <strong>${esc(t.title)}</strong>
    ${t.description ? `<span class="desc">${esc(t.description)}</span>` : ''}
    <span class="row meta">
    ${date ? `<time datetime="${t.due}" class="${late ? 'late' : ''}">${late ? 'Overdue ' : 'Due '}${due}</time>` : ''}
    ${count ? `<span class="replies">${count} ${count === 1 ? 'reply' : 'replies'}</span>` : ''}
    ${avatar(member)}</span>
    </button>`
}
const commentCounts = new Map()
function draw() {
  if (!board) return
  commentCounts.clear()
  for (const c of board.comments) commentCounts.set(c.task, (commentCounts.get(c.task) || 0) + 1)
  for (const b of document.querySelectorAll('.tab')) {
    b.classList.toggle('active', b.dataset.id === mode)
    b.setAttribute('aria-pressed', String(b.dataset.id === mode))
  }
  const lastFocus = document.activeElement.closest('.task')?.dataset.id
  const rows = board.tasks.filter(
    (t) =>
      (!mine || t.assignee === user.id) &&
      (!priority || t.priority === priority) &&
      [t.title, t.description, t.label, person(t.assignee)?.name]
        .join(' ')
        .toLowerCase()
        .includes(query.trim().toLowerCase()),
  )
  $('#tasks').className = mode.toLowerCase()
  if (!rows.length && (query || mine || priority)) {
    $('#tasks').innerHTML =
      `<div class="nothing"><h2>${mine && !query && !priority ? 'No tasks assigned to you' : 'No matching tasks'}</h2>${button('reset', 'Show all tasks', '', 'secondary')}</div>`
    return
  }
  $('#tasks').innerHTML = stages
    .map((s, i) => {
      const tasks = rows.filter((t) => t.stage === i)
      return `<section class="column phase${i}" data-stage="${i}" aria-label="${s}">
    <div class="row coltitle"><i class="circle" aria-hidden="true"></i>${s}<span>${tasks.length}</span>
     ${button('newTask', icon('plus'), i, 'plain', 'Add task to ' + s)}</div>
     ${tasks.map(card).join('') || button('newTask', 'Add a task', i, 'add')}
    </section>`
    })
    .join('')
  if (lastFocus)
    document.querySelector('.task[data-id="' + lastFocus + '"]')?.focus({ preventScroll: true })
}
function setMine(value) {
  if (!current) return
  mine = value
  document
    .querySelectorAll('aside .side')
    .forEach((b) =>
      b.classList.toggle(
        'selected',
        b.dataset.do === (mine ? 'mine' : 'all') || b.dataset.id === String(current.id),
      ),
    )
  menu(false)
  draw()
}
function input(label, name, value = '', max = 120) {
  return `<label>${label}<input name="${name}" value="${esc(value)}" required maxlength="${max}"></label>`
}
function members() {
  if (!board) return message('Open a project first.')
  modal(`<h2 id="title">Project team</h2>${board.members.map((m) => `<div class="row member">${avatar(m)}${esc(m.name)}<small>${m.id === current.owner ? 'Owner' : 'Member'}</small></div>`).join('')}
   ${user.id === current.owner ? `<div id="invitation"><p>Generate a single-use code valid for 24 hours. A new code replaces the previous one.</p>${button('invite', 'Generate invite code', '', 'primary')}</div>` : ''}`)
}
function edit(t, stage = 0) {
  opened = t
  modal(
    `<h2 id="title">${t ? 'Task details' : 'New task'}</h2>
    <form id="edit">
      ${input('Title', 'title', t?.title)}
      <label>Description<textarea rows="2" maxlength="1400" name="description">${esc(t?.description)}</textarea></label>
      <div class="pair">
      <label>Status<select name="stage">${stages.map((s, i) => option(i, s, t?.stage ?? stage)).join('')}</select></label>
      <label>Assignee<select name="assignee">${option('', 'Unassigned', t?.assignee) + board.members.map((m) => option(m.id, m.name, t?.assignee)).join('')}</select></label>
      <label>Priority<select name="priority">${priorities.map((p) => option(p, p, t?.priority || 'Medium')).join('')}</select></label>
      <label>Due date<input type="date" name="due" value="${esc(t?.due)}"></label>
      ${input('Label', 'label', t?.label || 'General', 24)}
      <div class="row save">${t ? button('remove', icon('trash-2'), '', 'plain danger', 'Delete task') : ''}<button class="primary">${t ? 'Save changes' : 'Create task'}</button></div>
      </div>
    </form>
    ${t ? `<h3>Comments</h3><div id="thread"></div><form id="comment" class="row"><input required name="text" maxlength="1200" placeholder="Leave a comment" aria-label="Comment"><button class="secondary">Post</button></form>` : ''}`,
    'taskform',
  )
  if (t) thread(t)
}
function thread(t) {
  $('#thread').innerHTML =
    board.comments
      .filter((c) => c.task === t.id)
      .map(
        (c) =>
          `<div class="comment row">${avatar(person(c.author))}<div><b>${esc(person(c.author).name)}</b><small> ${new Date(c.created).toLocaleString()}</small><p>${esc(c.text)}</p></div></div>`,
      )
      .join('') || '<p>Start a conversation about this task.</p>'
}
async function project(name, sample = false) {
  const p = await api('projects', { name, sample })
  dialog.close()
  await load(p.id)
}
async function sample() {
  return project('Studio launch', true)
}
async function sign(data, form) {
  user = await api(form.id, data)
  dialog.close()
  await load()
}
async function change(t, updates) {
  await api(path(t), { ...updates, version: t.version })
  await refresh()
}
function menu(show) {
  const app = $('.app')
  if (!app) return
  const compact = matchMedia('(max-width:960px)').matches
  const side = $('aside')
  const trigger = $('[data-do=menu]')
  if (compact) {
    app.classList.toggle('reveal', show)
    $('.main').inert = show
    if (show) side.querySelector('button').focus()
    else if (side.contains(document.activeElement)) trigger.focus()
  } else if (show) app.classList.toggle('hide')
}
matchMedia('(max-width:960px)').addEventListener('change', () => {
  $('.app')?.classList.remove('reveal', 'hide')
  if ($('.main')) $('.main').inert = false
})
document.addEventListener('keydown', (e) => {
  if (dialog.open || !board) return
  if (e.key === 'Escape' && $('.app.reveal')) menu(false)
  if (
    e.key === '/' &&
    !e.ctrlKey &&
    !e.metaKey &&
    !e.altKey &&
    !e.target.closest('input,select,textarea') &&
    !$('.app.reveal')
  ) {
    e.preventDefault()
    $('.search input')?.focus()
  }
})
function gate(reg) {
  modal(authForm(reg, 'Create your own workspace or join a team.'))
}
bind(
  {
    login: () => {
      if (document.querySelector('.landing')) dialog.close()
      else gate(false)
    },
    register: () => gate(true),
    async demo() {
      const id = crypto.randomUUID()
      user = await api('register', {
        name: 'Alex Park',
        email: id + '@example.com',
        password: crypto.randomUUID(),
      })
      await sample()
      message('Temporary demo account. Sign out to leave.')
    },
    async logout() {
      await api('logout', {})
      navigation++
      stream?.close()
      user = current = board = null
      landing()
    },
    menu() {
      menu(!$('.app.reveal'))
    },
    newProject() {
      modal(
        `<h2 id="title">New project</h2><form id="project">${input('Project name', 'name', '', 64)}<button class="primary">Create project</button></form>`,
      )
    },
    join() {
      modal(
        `<h2 id="title">Join project</h2><form id="join">${input('Invite code', 'code', '', 32)}<button class="primary">Join</button></form>`,
      )
    },
    reset() {
      query = priority = ''
      $('.search input').value = ''
      $('#priority').value = ''
      setMine(false)
    },
    switch: load,
    all: () => setMine(false),
    mine: () => setMine(true),
    sample,
    members,
    async invite() {
      const { code } = await api(base() + '/invite', {})
      $('#invitation').innerHTML =
        `<label>Invite code<input id="code" readonly value="${code}"></label>${button('copy', 'Copy code', '', 'secondary')}`
    },
    async copy() {
      $('#code').select()
      await navigator.clipboard.writeText($('#code').value)
      $('[data-do=copy]').textContent = 'Copied'
    },
    view(id) {
      mode = id
      draw()
    },
    newTask(id) {
      edit(null, +id)
      if (mine) $('#edit select[name=assignee]').value = String(user.id)
    },
    open(id) {
      edit(task(id))
    },
    remove() {
      modal(`<h2 id="title">Delete this task?</h2><p>${esc(opened.title)} and its comments will be removed permanently.</p>
    <div class="row">${button('open', 'Cancel', opened.id, 'secondary') + button('confirm', 'Delete task', '', 'primary')}</div>`)
    },
    async confirm() {
      await api(path(opened) + '/delete', { version: opened.version })
      dialog.close()
      await refresh()
    },
  },
  {
    login: sign,
    register: sign,
    project: (data) => project(data.name),
    async join(data) {
      const p = await api('join', data)
      dialog.close()
      await load(p.id)
    },
    async edit(data) {
      data.stage = Number(data.stage)
      data.assignee = Number(data.assignee) || null
      if (opened) await change(opened, data)
      else {
        await api(base() + '/tasks', data)
        await refresh()
      }
      dialog.close()
    },
    async comment(data, form) {
      await api(path(opened) + '/comments', data)
      form.reset()
      await refresh()
      dialog.scrollTop = dialog.scrollHeight
    },
  },
)
document.addEventListener('dragstart', (e) => {
  const card = e.target.closest('.task')
  if (!card) return
  drag = task(card.dataset.id)
  e.dataTransfer.setData('text/plain', String(drag.id))
  e.dataTransfer.effectAllowed = 'move'
})
function unmark() {
  document.querySelectorAll('.over').forEach((el) => el.classList.remove('over'))
}
document.addEventListener('dragover', (e) => {
  const column = e.target.closest('.column')
  if (column && drag) {
    e.preventDefault()
    unmark()
    column.classList.add('over')
  }
})
document.addEventListener('dragend', () => {
  drag = null
  unmark()
})
document.addEventListener('drop', async (e) => {
  const column = e.target.closest('.column')
  if (!column || !drag) return
  e.preventDefault()
  unmark()
  const stage = +column.dataset.stage
  if (stage !== drag.stage)
    try {
      await change(drag, { stage })
    } catch (e) {
      fail(e)
    }
})
dialog.addEventListener('close', () => {
  opened = null
})
try {
  user = await api('me')
  if (user) await load()
  else landing()
} catch (e) {
  landing()
  fail(e)
}
