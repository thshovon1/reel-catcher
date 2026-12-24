// Regression for H1: a paste on a generic (non-Facebook) site must never attach the clip to a
// file input outside the composer's own form / dialog / main region (e.g. a profile-photo uploader).
// Executes the real content script with a small DOM substitute, like pastetest.cjs.
const fs = require('node:fs'), assert = require('node:assert/strict')
let onMessage
const keys = []
const sel = s => s.split(',').map(x => x.trim())
function matches(el, s) {
  return sel(s).some(one => {
    const m = one.match(/^([a-z]*)(?:\[([a-z-]+)(?:="([^"]*)")?\])?$/i)
    if (!m) return false
    const [, tag, attr, val] = m
    if (tag && el.tagName !== tag.toUpperCase()) return false
    if (attr === 'role') return el.role === val
    if (attr === 'contenteditable') return !!el.isContentEditable && (val === undefined || val === 'true')
    if (attr === 'type') return el.type === val
    return !attr
  })
}
class El {
  constructor(tag, props = {}) {
    Object.assign(this, { tagName: tag.toUpperCase(), nodeType: 1, style: {}, isConnected: true, children: [],
      parentElement: null, classList: { toggle() {}, contains() { return false } }, dataset: {}, className: '' }, props)
    this.events = []
  }
  append(...kids) { for (const k of kids) if (k instanceof El) { k.parentElement = this; this.children.push(k) } }
  appendChild(k) { this.append(k); return k }
  remove() {}
  setAttribute() {}
  addEventListener() {}
  focus() {}
  getBoundingClientRect() { return { left: 0, top: 0, width: 100, height: 35, bottom: 35 } }
  getClientRects() { return [1] }
  attachShadow() { return new El('shadow') }
  getRootNode() { return this }
  descendants() { return this.children.flatMap(c => [c, ...c.descendants()]) }
  querySelectorAll(s) { return this.descendants().filter(e => matches(e, s)) }
  querySelector(s) { return this.querySelectorAll(s)[0] || null }
  closest(s) { for (let n = this; n; n = n.parentElement) if (matches(n, s)) return n; return null }
  contains(el) { for (let n = el; n; n = n.parentElement) if (n === this) return true; return false }
  dispatchEvent(e) { this.events.push(e.type); return !e.defaultPrevented }
}
class Ev { constructor(type, o = {}) { this.type = type; Object.assign(this, o); this.defaultPrevented = false } }
globalThis.ClipboardEvent = Ev
globalThis.DragEvent = Ev
globalThis.window = globalThis.top = globalThis
globalThis.addEventListener = (t, fn) => { if (t === 'keydown') keys.push(fn) }
globalThis.location = new URL('https://forum.example.org/thread/1')
const html = new El('html'), body = new El('body')
html.append(body)
globalThis.document = {
  activeElement: null, documentElement: html, body,
  addEventListener() {}, querySelectorAll: s => html.querySelectorAll(s),
  createElement: t => new El(t), createElementNS: (_, t) => new El(t), createTextNode: s => s,
  execCommand: () => false
}
globalThis.DataTransfer = class { files = []; items = { add: f => this.files.push(f) }; setData() {} }
globalThis.getSelection = () => ({ selectAllChildren() {}, collapseToEnd() {} })
globalThis.requestAnimationFrame = f => setTimeout(f, 0)
const sendMessage = async msg => {
  if (msg.type === 'get') return { clip: { id: 'test', mime: 'video/mp4', name: 'Clip' }, size: 4, big: 'b', limit: 0, mime: 'video/mp4' }
  if (msg.type === 'pull') return { ok: true, data: btoa('test') }
  return { ok: true }
}
globalThis.chrome = { runtime: { id: 'app', sendMessage, onMessage: { addListener: f => onMessage = f } },
  storage: { local: { get: async () => ({}) }, onChanged: { addListener() {} } } }
require('node:vm').runInThisContext(fs.readFileSync('content.js', 'utf8'))

const fileInput = (accept = 'image/*,video/*') => new El('input', { type: 'file', accept, files: [] })
const composer = () => new El('div', { isContentEditable: true, role: 'textbox' })
const paste = () => new Promise(resolve => onMessage({ type: 'paste', mode: 'paste', fromPopup: true, id: 'test' }, {}, resolve))
function page(build) {
  body.children = []
  const parts = build()
  document.activeElement = parts.box
  return parts
}
;(async () => {
  // A. Composer in <main> with no file input of its own; unrelated uploader elsewhere on the page.
  let p = page(() => {
    const profile = new El('section'), avatar = fileInput(), main = new El('main'), box = composer()
    profile.append(avatar); main.append(box); body.append(profile, main)
    return { box, avatar }
  })
  let r = await paste()
  assert.equal(p.avatar.files.length, 0, 'clip attached to an unrelated file input outside the composer region')
  assert(!p.avatar.events.includes('change'), 'unrelated input received a change event')

  // B. Composer with no form/main/dialog around it at all: never fall back to a page-wide input.
  p = page(() => {
    const avatar = fileInput(), wrap = new El('div'), box = composer()
    wrap.append(box); body.append(avatar, wrap)
    return { box, avatar }
  })
  r = await paste()
  assert.equal(p.avatar.files.length, 0, 'clip attached to a page-wide file input when the composer has no region')

  // C. Composer inside a form with its own attachment input: still attached there.
  p = page(() => {
    const avatar = fileInput(), form = new El('form'), own = fileInput('video/*'), box = composer()
    form.append(box, own); body.append(avatar, form)
    return { box, avatar, own }
  })
  r = await paste()
  assert.equal(r.ok, true, JSON.stringify(r))
  assert.equal(p.own.files.length, 1)
  assert.equal(p.avatar.files.length, 0)

  // A shared main region alone cannot establish ownership, even for one input.
  for (const tag of ['form','div']) {
    p = page(() => {
      const main = new El('main'), bar = new El(tag), avatar = fileInput(), box = composer()
      bar.append(avatar); main.append(box, bar); body.append(main)
      return { box, avatar }
    })
    r = await paste()
    assert.equal(p.avatar.files.length, 0, 'wrong attachment in shared main: '+tag)
    assert(!p.avatar.events.includes('change'))
    assert(p.box.events.includes('paste'))
    assert.equal(r.ok, false)
  }
  for (const [accept, expected] of [['video/webm',0],['.mp4x',0],['video/mp4',1],['image/*, .MP4',1],['video/*',1],['',1]]) {
    p = page(() => {
      const form = new El('form'), bar = new El('div'), own = fileInput(accept), box = composer()
      bar.append(own); form.append(box, bar); body.append(form)
      return {box, own}
    })
    r = await paste()
    assert.equal(p.own.files.length, expected, accept)
    assert.equal(r.ok, !!expected)
  }
  console.log('PASS generic-site paste stays inside the composer region, own inputs still used')
  process.exit(0)
})().catch(e => { console.error(e); process.exit(1) })
