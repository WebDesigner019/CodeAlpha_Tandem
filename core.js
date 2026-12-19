import express from 'express'
import { DatabaseSync } from 'node:sqlite'
import { randomBytes, scrypt, createHash, timingSafeEqual } from 'node:crypto'
import { promisify } from 'node:util'
import { fileURLToPath } from 'node:url'

const derive = promisify(scrypt)
const root = fileURLToPath(new URL('.', import.meta.url))
export function check(condition, message = 'Invalid request', status = 400) {
  if (!condition) throw Object.assign(new Error(message), { status, publicMessage: message })
}
export function field(value, label, max = 120, min = 1) {
  check(
    typeof value === 'string' && value.trim().length >= min && value.trim().length <= max,
    `${label} must be ${min}–${max} characters.`,
  )
  return value.trim()
}
const digest = (token) => createHash('sha256').update(token).digest('hex')
export function setup(file, namespace, fonts) {
  const db = new DatabaseSync(file)
  const app = express()
  db.exec(`PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON; PRAGMA busy_timeout=3000;
    CREATE TABLE IF NOT EXISTS users(id INTEGER PRIMARY KEY, name TEXT NOT NULL,
      email TEXT UNIQUE NOT NULL, salt TEXT NOT NULL, hash TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS sessions(key TEXT PRIMARY KEY, user_id INTEGER REFERENCES users, expiry INTEGER);`)
  const one = (sql, ...args) => db.prepare(sql).get(...args)
  const all = (sql, ...args) => db.prepare(sql).all(...args)
  const run = (sql, ...args) => db.prepare(sql).run(...args).lastInsertRowid
  function transaction(fn) {
    db.exec('BEGIN IMMEDIATE')
    try {
      const result = fn()
      db.exec('COMMIT')
      return result
    } catch (e) {
      db.exec('ROLLBACK')
      throw e
    }
  }
  const production = process.env.NODE_ENV === 'production'
  const origin = process.env.PUBLIC_ORIGIN || process.env.RENDER_EXTERNAL_URL
  const publicOrigin = origin ? new URL(origin).origin : null
  if (production && (!publicOrigin || !publicOrigin.startsWith('https://')))
    throw Error('Set PUBLIC_ORIGIN to the HTTPS site URL.')
  if (process.env.TRUST_PROXY === '1') app.set('trust proxy', 1)
  app.disable('x-powered-by')
  app.use((req, res, next) => {
    res.set('X-Content-Type-Options', 'nosniff')
    res.set('Referrer-Policy', 'same-origin')
    res.set('X-Frame-Options', 'DENY')
    res.set('Cross-Origin-Resource-Policy', 'same-origin')
    res.set('Permissions-Policy', 'camera=(), microphone=(), geolocation=()')
    if (production) res.set('Strict-Transport-Security', 'max-age=31536000')
    res.set(
      'Content-Security-Policy',
      "default-src 'self'; object-src 'none'; style-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
    )
    next()
  })
  for (const font of fonts)
    app.use('/fonts', express.static(root + 'node_modules/@fontsource-variable/' + font + '/files'))
  app.use(express.static(root + 'public'))
  app.get('/healthz', (req, res) => res.json({ ok: one('SELECT 1 AS ok').ok === 1 }))
  const cookie = (production ? '__Host-' : '') + namespace + '_sid'
  const options = {
    httpOnly: true,
    sameSite: 'strict',
    path: '/',
    secure: production || process.env.SECURE_COOKIE === '1',
  }
  app.use('/api', express.json({ limit: '32kb' }), (req, res, next) => {
    res.set('Cache-Control', 'no-store')
    if (req.method !== 'GET') {
      const expected = publicOrigin || req.protocol + '://' + req.get('host')
      check(
        !req.get('origin') || req.get('origin') === expected,
        'Cross-origin request rejected.',
        403,
      )
      check(req.get('Sec-Fetch-Site') !== 'cross-site', 'Cross-site request rejected.', 403)
      check(
        req.get('X-Requested-With') === namespace && req.is('application/json'),
        'Use the app to submit this form.',
        403,
      )
      check(req.body && typeof req.body === 'object')
    }
    const token = (req.get('Cookie') || '')
      .split(/;\s*/)
      .find((x) => x.startsWith(cookie + '='))
      ?.slice(cookie.length + 1)
    req.key = digest(token || '')
    req.user = one(
      'SELECT id,name,email FROM users JOIN sessions ON users.id=sessions.user_id WHERE key=? AND expiry>?',
      req.key,
      Date.now(),
    )
    next()
  })
  app.get('/api/me', (req, res) => res.json(req.user || null))
  const attempts = new Map()
  app.post(['/api/login', '/api/register'], async (req, res) => {
    const now = Date.now()
    const recent = (attempts.get(req.ip) || []).filter((t) => now - t < 60000)
    check(recent.length < 25, 'Please wait a minute before trying again.', 429)
    if (attempts.size >= 10000 && !attempts.has(req.ip))
      attempts.delete(attempts.keys().next().value)
    attempts.set(req.ip, [...recent, now])
    const email = field(req.body.email, 'Email', 254).toLowerCase()
    check(/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email), 'Enter a valid email.')
    const { password } = req.body
    check(
      typeof password === 'string' && password.length >= 8 && password.length <= 128,
      'Use 8–128 characters for your password.',
    )
    const register = req.path === '/api/register'
    const user = one('SELECT * FROM users WHERE email=?', email)
    const salt = user?.salt || randomBytes(16).toString('hex')
    const hash = await derive(password, salt, 64)
    let id = user?.id
    if (register) {
      const name = field(req.body.name, 'Name', 50)
      check(
        !one('SELECT id FROM users WHERE email=?', email),
        'Email already registered. Sign in instead.',
        409,
      )
      id = run(
        'INSERT INTO users(name,email,salt,hash) VALUES(?,?,?,?)',
        name,
        email,
        salt,
        hash.toString('hex'),
      )
    } else
      check(
        user && timingSafeEqual(hash, Buffer.from(user.hash, 'hex')),
        'Check your email and password.',
        401,
      )
    const token = randomBytes(32).toString('hex'),
      maxAge = 7 * 86400000
    run('DELETE FROM sessions WHERE key=? OR expiry<=?', req.key, now)
    run('INSERT INTO sessions VALUES(?,?,?)', digest(token), id, now + maxAge)
    res
      .cookie(cookie, token, { ...options, maxAge })
      .json(one('SELECT id,name,email FROM users WHERE id=?', id))
  })
  app.post('/api/logout', (req, res) => {
    run('DELETE FROM sessions WHERE key=?', req.key)
    res.clearCookie(cookie, options).json(null)
  })
  function protect() {
    app.use('/api', (req, res, next) => {
      check(req.user, 'Sign in to continue.', 401)
      next()
    })
  }
  function finish() {
    app.use((req, res) => res.status(404).json({ error: 'Page not found.' }))
    app.use((e, req, res, next) => {
      if (!e.status) console.error(e)
      res.status(e.status || 500).json({
        error:
          e.publicMessage || (e.status ? 'Invalid input.' : 'Something went wrong. Try again.'),
      })
    })
    return app
  }
  return { db, app, one, all, run, transaction, protect, finish }
}
