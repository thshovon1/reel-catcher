const fs = require('node:fs'), assert = require('node:assert/strict')
const events = {}, frames = new Map(), timers = new Map(), nodes = []
let seq = 0, probes = 0, reads = 0, left = 10
class El {
  constructor(tag) {
    this.tagName = tag.toUpperCase()
    this.style = { getPropertyValue(k){ return this[k] }, setProperty(k,v){ this[k]=v } }
    this.classList = {toggle() {}, remove() {}, add() {}}
    this.isConnected = true
    this.offsetHeight = 32
    nodes.push(this)
  }
  get offsetWidth(){return this.style.display === 'none' ? 0 : 60}
  addEventListener() {}
  setAttribute() {}
  append() {}
  appendChild() {}
  attachShadow(){ return new El('shadow') }
  closest(){return null}
  querySelectorAll(){return []}
}
const player = new El('video'), overlay = new El('div')
player.currentSrc = 'https://example.test/file.mp4'
player.getBoundingClientRect = () => {
  reads++
  return {left,top:10,bottom:510,right:left+500,width:500,height:500}
}
const listen = (key,fn)=>{events[key]=fn}
global.window=global.top=global
Object.assign(global,{
  innerWidth:1200,innerHeight:800,location:new URL('https://example.test'),
  addEventListener:listen,
  requestAnimationFrame:fn=>{frames.set(++seq,fn);return seq},
  cancelAnimationFrame:k=>frames.delete(k),
  setTimeout:(fn,ms)=>{timers.set(++seq,{fn,ms});return seq},
  clearTimeout:k=>timers.delete(k),
  chrome:{runtime:{id:'test',sendMessage:async()=>({}),onMessage:{addListener(){}}},
          storage:{local:{get:async()=>({})},onChanged:{addListener(){}}}},
  document:{documentElement:new El('html'),addEventListener:listen,
    createElement:t=>new El(t),createElementNS:(_,t)=>new El(t),
    elementsFromPoint(){probes++;return [overlay,player]}}
})
const tick = ()=>{
  assert.equal(frames.size,1)
  const fn = [...frames.values()][0]
  frames.clear()
  fn()
}
require('node:vm').runInThisContext(fs.readFileSync('formats.js','utf8'))
require('node:vm').runInThisContext(fs.readFileSync('content.js','utf8'))
const move = () => events.mousemove({clientX:100,clientY:100,altKey:false})
for(let i=0;i<120;i++) move()
// 5.0.1: before your settings are read nothing is looked up or shown; then all those moves count as one
assert.equal(probes,0)
assert.equal(frames.size,0)
setImmediate(()=>{
tick()
// 5.0: showing the row also checks once that it does not cover the player's controls (8 points, 2 rects).
// The number is fixed: it must not grow with pointer samples.
assert.equal(probes,9)
assert.equal(reads,3)
const btn = nodes.find(n=>n.className==='btn')
assert.equal(btn.style.left,'18px')
for(let i=0;i<4;i++) tick()
assert.equal(frames.size,0)
assert.ok([...timers.values()].some(t=>t.ms===125))
left += 20
move(); tick()
assert.equal(btn.style.left,'38px')
assert.equal(probes,10)
events.scroll()
assert.equal(frames.size,0)
assert.equal(btn.style.display,'none')
move()
events.wheel()
assert.equal(frames.size,0)
console.log('PASS overlay hover, 120 pointer samples coalesced into one probe and one player rect read, stationary sleep, move and scroll cleanup')
})
