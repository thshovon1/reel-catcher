const assert=require('assert/strict'),fs=require('node:fs'),vm=require('node:vm')
const html=fs.readFileSync('editor.html','utf8')
const ids=Array.from(html.matchAll(/id="([^"]+)"/g),m=>m[1])
assert.equal(ids.length,new Set(ids).size)
const js=fs.readFileSync('editor.js','utf8')
for (const [,k] of js.matchAll(/\$\('([^']+)'\)/g)) assert(ids.includes(k),k)
function el(){return {
 style:{setProperty(){}}, dataset:{}, classList:{toggle(){}},setAttribute(){},
 videoWidth:640,videoHeight:360,duration:5,paused:true,value:'',clientWidth:0,clientHeight:0,append(){},appendChild(){},
 addEventListener(k,f){this[k]=f},pause(){},querySelectorAll(){return []},querySelector(){return null},
 set onloadedmetadata(fn){queueMicrotask(fn)},getBoundingClientRect(){return {width:640,height:360,x:0,y:0}}
}}
async function run(incog){
const d=Object.fromEntries(ids.map(k=>[k,el()]))
const ev={}
let read=false
const context={document:{getElementById:k=>d[k],createElement:el},location:{search:'?id=thing'},URL,URLSearchParams,
 devicePixelRatio:1, ClipDB:{getMeta:async()=>({name:'Private',incog}),getData:async()=>{read=true;return new Blob(['test'])}},
 chrome:{windows:{getCurrent:async()=>({incognito:false})},runtime:{onMessage:{addListener(){}}},storage:{local:{set:async()=>{},get:async()=>({})}}},
 addEventListener:(k,fn)=>ev[k]=fn,setTimeout(){},clearTimeout(){}}
vm.runInNewContext(js,context)
await new Promise(setImmediate)
if(incog){assert.equal(read,false);assert(d.stageMsg.textContent.includes("private window"));return}
assert(read)
assert.equal(d.preset.value,'balanced')
assert.equal(d.undo.disabled,true)
d.capText.value='test';d.capText.input();d.capText.change()
d.preset.onchange({target:{value:'detail'}})
assert.equal(d.preset.value,'detail')
d.undo.onclick()
assert.equal(d.preset.value,'balanced')
d.undo.onclick()
assert.equal(d.capText.value,'')
d.redo.onclick()
assert.equal(d.capText.value,'test')
d.zoom.value=4;d.zoom.oninput()
assert.equal(d.tl.style.width,'400%')
d.v.currentTime=2;d.setIn.onclick()
assert.equal(d.inS.value,'2.0')
assert.equal(d.redo.disabled,true)
d.undo.onclick();assert.equal(d.inS.value,'0.0')
d.cropSeg.click({target:{closest:()=>({dataset:{v:'1'}})}})
assert(d.cropHint.textContent)
d.undo.onclick();assert.equal(d.cropHint.textContent,'')
}
Promise.all([run(true),run(false)]).then(()=>console.log('Studio smoke passed'))
