export const $ = (q) => document.querySelector(q)
export const esc = (v) =>
  String(v ?? '').replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
  )
export const icon = (name) =>
  `<svg class="glyph" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" width="20" height="20" viewBox="0 0 24 24"><use href="/icons.svg#${name}"/></svg>`
export const icons = () =>
  document
    .querySelectorAll('i[data-lucide]')
    .forEach((el) => (el.outerHTML = icon(el.dataset.lucide)))
export const dialog = $('dialog')
dialog.addEventListener('click', (e) => {
  if (e.target !== dialog) return
  const r = dialog.getBoundingClientRect()
  if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom)
    dialog.close()
})
export function modal(content, kind = '') {
  dialog.className = kind
  dialog.innerHTML = `<button type="button" data-do="close" class="close" aria-label="Close">${icon('x')}</button>${content}<p id="error" role="alert"></p>`
  icons()
  if (!dialog.open) dialog.showModal()
  dialog.scrollTop = 0
  dialog.querySelector('[autofocus]')?.focus()
}
export function message(text) {
  const el = $('#notice')
  el.textContent = text
  clearTimeout(message.timer)
  message.timer = setTimeout(() => (el.textContent = ''), 3400)
}
export function fail(e) {
  if (dialog.open) $('#error').textContent = e.message
  else message(e.message)
}
export const client = (namespace) => async (path, body) => {
  const response = await fetch(
    '/api/' + path,
    body === undefined
      ? {}
      : {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-Requested-With': namespace },
          body: JSON.stringify(body),
        },
  )
  if (!response.ok) throw new Error((await response.json()).error || 'Try again.')
  return response.json()
}
export function authForm(register, sub = '') {
  return `<h2 id="title">${register ? 'Create account' : 'Sign in'}</h2><p>${sub}</p>
  <form id="${register ? 'register' : 'login'}">
  ${register ? '<label>Name<input name="name" autocomplete="name" required maxlength="50"></label>' : ''}
  <label>Email<input type="email" name="email" autocomplete="email" required maxlength="254"></label>
  <label>Password<input type="password" name="password" minlength="8" maxlength="128" autocomplete="${register ? 'new' : 'current'}-password" placeholder="At least 8 characters" required></label>
  <button class="primary">${register ? 'Create account' : 'Sign in'}</button></form>
  <button class="link" data-do="${register ? 'login' : 'register'}">${register ? 'Already a member? Sign in' : 'New here? Create account'}</button>`
}
export function bind(actions, forms) {
  document.addEventListener('click', async (event) => {
    const button = event.target.closest('[data-do]')
    if (!button) return
    if (button.dataset.do === 'close') return dialog.close()
    try {
      await actions[button.dataset.do](button.dataset.id, button)
    } catch (e) {
      fail(e)
    }
  })
  document.addEventListener('submit', async (event) => {
    event.preventDefault()
    const form = event.target
    if (form.dataset.busy) return
    form.dataset.busy = 'yes'
    const submit = event.submitter
    if (submit) submit.disabled = true
    try {
      await forms[form.getAttribute('id')](Object.fromEntries(new FormData(form)), form)
    } catch (e) {
      fail(e)
    } finally {
      delete form.dataset.busy
      if (submit) submit.disabled = false
    }
  })
}
