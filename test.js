import { createBoard } from './server.js'
import test from 'node:test'
import assert from 'node:assert/strict'

test('project collaboration with isolated sessions', async (t) => {
  const server = createBoard(':memory:').listen(0, '127.0.0.1')
  await new Promise((resolve) => server.once('listening', resolve))
  t.after(() => server.close())
  const base = 'http://127.0.0.1:' + server.address().port
  const health = await fetch(base + '/healthz')
  assert.deepEqual(await health.json(), { ok: true })
  assert.equal(health.headers.get('x-frame-options'), 'DENY')
  const foreign = await fetch(base + '/api/register', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-requested-with': 'tandem',
      origin: 'https://foreign.invalid',
    },
    body: '{}',
  })
  assert.equal(foreign.status, 403)
  assert.equal((await fetch(base + '/core.js')).status, 404)
  function browser() {
    let cookie = ''
    return async (path, data, status = 200) => {
      const res = await fetch('http://127.0.0.1:' + server.address().port + '/api/' + path, {
        method: data ? 'POST' : 'GET',
        headers: { cookie, 'content-type': 'application/json', 'x-requested-with': 'tandem' },
        body: JSON.stringify(data),
      })
      const result = await res.json()
      assert.equal(res.status, status, JSON.stringify(result))
      if (res.headers.has('set-cookie')) cookie = res.headers.get('set-cookie').split(';')[0]
      return result
    }
  }
  const a = browser(),
    b = browser()
  await a('projects', undefined, 401)
  const bob = { email: 'bob@example.com', name: 'Bob', password: 'password123' }
  await a('register', { ...bob, email: 'alice@example.com', name: 'Alice' })
  const guest = await b('register', bob)
  const { id } = await a('projects', { name: 'Launch' }, 201)
  const path = 'projects/' + id
  await b(path, undefined, 403)
  const task = { title: 'Test', stage: 0, priority: 'Medium', assignee: guest.id }
  await a(path + '/tasks', task, 403)
  const invite = await a(path + '/invite', {})
  await b('join', invite)
  await b('join', invite, 404)
  await b(path + '/invite', {}, 403)
  const card = await a(path + '/tasks', task, 201)
  const link = path + '/tasks/' + card.id
  await b(link + '/comments', { text: 'Ready' }, 201)
  await b(link, { version: 1, stage: 3 })
  await a(link, { version: 1, stage: 2 }, 409)
  const board = await a(path)
  assert.equal(board.tasks[0].stage, 3)
  assert.equal(board.comments[0].text, 'Ready')
  const other = await a('projects', { name: 'Private', sample: true }, 201)
  await b('projects/' + other.id + '/tasks/' + card.id, { version: 2, stage: 2 }, 403)
  await a('projects/' + other.id + '/tasks/' + card.id, { version: 2, stage: 2 }, 404)
  await a(link + '/delete', { version: 2 })
  assert.equal((await b(path)).comments.length, 0)
  await b('logout', {})
  await b(path, undefined, 401)
})
