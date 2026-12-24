// Execute the real content script with a controlled message box and mocked extension transport.
const fs = require('node:fs'), assert = require('node:assert/strict')
let onMessage, shadowMode, mode
const attached = [], keys = []
class Element {
  constructor() {
    this.nodeType = 1
    this.style = {}
    this.isConnected = true
    this.classList = {toggle() {}}
  }
  setAttribute() {}
  addEventListener() {}
  appendChild() {}
  append() {}
  remove() {}
  getBoundingClientRect() { return {width:100, height:35} }
  closest() { return composer }
  contains(el) { return el === this }
  attachShadow({mode}) { shadowMode = mode; return new Element() }
  querySelectorAll() { return [fileInput] }
}
const composer = new Element(), fileInput = new Element()
composer.isContentEditable = true
fileInput.dispatchEvent = e => { if (e.type === 'change') attached.push(fileInput.files[0].size) }
globalThis.window = globalThis.top = globalThis
globalThis.addEventListener = (t,fn) => { if (t === 'keydown') keys.push(fn) }
globalThis.location = new URL('https://www.messenger.com/t/one')
globalThis.document = {
  activeElement:composer, documentElement:new Element(),
  addEventListener(){},querySelectorAll(){return []},createElement:()=>new Element(),
  createElementNS:()=>new Element(),createTextNode:s=>s
}
globalThis.DataTransfer = class {
  files = []
  items = { add:f=>this.files.push(f) }
}
const sendMessage = async msg => {
  if (msg.type === 'get') {
    if (mode === 'change') location.pathname = '/t/new'
    if (mode === 'cancel') onMessage({type:'cancelAll'}, {}, ()=>{})
    if (mode === 'error') return {clip:null, fitError:'Unsupported codec'}
    return {clip:{id:'test',mime:'video/mp4'},size:4,big:'b',limit:mode==='oversize'?0.000003:24.99,fitted:'size'}
  }
  if (msg.type === 'pull') return {ok:true,data:btoa('test')}
  return {ok:true}
}
globalThis.chrome = {runtime:{id:'app',sendMessage,onMessage:{addListener:f=>onMessage=f}},
  storage:{local:{get:async()=>({})},onChanged:{addListener(){}}}}
require('node:vm').runInThisContext(fs.readFileSync('content.js','utf8'))
;(async()=>{
  for (const fn of keys) fn({isTrusted:false,altKey:true,code:'KeyG'})
  assert.equal(shadowMode,undefined)
  for (mode of ['ok','error','change','cancel','oversize']) {
    const result = await new Promise(resolve=>onMessage({type:'paste',mode:'paste',fromPopup:true,id:'test'},{},resolve))
    assert.equal(result.ok,mode==='ok',JSON.stringify(result))
  }
  assert.deepEqual(attached,[4])
  assert.equal(shadowMode,'closed')
  console.log('PASS content script verified paste, error, changed destination, cancellation, oversize guard and closed UI')
  process.exit(0)
})()
