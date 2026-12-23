const assert = require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm')
const nodes = {}, pending = new Map()
class Element {
  constructor() { this.dataset={};this.classList={toggle(){}};this.style={} }
  replaceChildren(...children) {this.children=children;this.firstChild=children[0]}
  appendChild(node){this.replaceChildren(node)}
  close(){this.open=false}
  showModal(){this.open=true}
  setAttribute(){}
  addEventListener(name,fn){this[name]=fn}
}
const $=id=>nodes[id]??=new Element()
const clips=Array.from({length:10000},(_,id)=>({id,name:'Private name '+id,mime:'video/mp4'}))
let current,privateMode=false,stopped=0,pasted
const context={document:{createElement:()=>new Element()},matchMedia:()=>({matches:false})}
vm.runInNewContext(fs.readFileSync('focus.js','utf8'),context)
const viewer=context.createFocus({$,I:{},stopHover(){},trimPreviews(){},current:()=>current,setCurrent:c=>{current=c},clips:()=>clips,
  thumb:()=>'',describe:()=>'',privacy:()=>privateMode,paintDestination(){},
  fileUrl:id=>new Promise(resolve=>pending.set(id,resolve)),mediaEl:(c,url)=>({url,pause(){stopped++},removeAttribute(){},load(){}}),
  paste:id=>{pasted=id}})
;(async()=>{
 const slow=viewer.open(clips[2]), fast=viewer.open(clips[5000])
 pending.get(5000)('second');await fast
 pending.get(2)('first');await slow
 assert.equal($('vMedia').firstChild.url,'second')
 assert.equal($('vStrip').children.length,5)
 await $('vPaste').onclick()
 assert.equal(pasted,5000)
 privateMode=true;viewer.refresh()
 assert.equal($('vName').textContent,'Clip 5001')
 assert.equal($('vPaste').textContent,'Paste clip')
 assert($('vStrip').children.every(b=>!b.title.includes('Private')))
 const late=viewer.open(clips[9]);viewer.close();pending.get(9)('closed');await late
 assert.equal(stopped,1);assert.equal($('viewer').open,false)
 assert.equal($('vMedia').children.length,0)
 assert.equal(current,null)
 console.log('PASS 10k-item Focus strip, out-of-order loads, private labels, paste target, playback disposal and late close')
})()
