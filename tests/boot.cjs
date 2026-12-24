const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const script=fs.readFileSync('boot.js','utf8');
function setup(){
  const events={},frames=[],calls=[],plain={tagName:'P',closest:()=>null};
  let elements=[plain],receiver;
  const window={addEventListener:(t,f)=>events[t]=f,removeEventListener:t=>delete events[t]};
  window.top=window;
  const document={...window,elementsFromPoint:()=>elements};
  const chrome={runtime:{sendMessage:async m=>{calls.push(m);return {ok:true}},onMessage:{addListener:f=>receiver=f,removeListener(){}}},
    storage:{local:{get:async()=>({kbMissing:{'paste-video':true}})},onChanged:{addListener:f=>events.change=f,removeListener(){}}}};
  const ctx={window,document,chrome,requestAnimationFrame:f=>frames.push(f),cancelAnimationFrame(){}};
  vm.runInNewContext(script,ctx);
  const point=(el=plain)=>events.mousemove({clientX:10,clientY:20,target:el});
  return {events,point,calls,boot:ctx.__rcBoot,receiver,flush:(stack=elements)=>{elements=stack;frames.splice(0).forEach(f=>f())},plain};
}
(async()=>{
  const tabs=Array.from({length:50},setup);
  await Promise.resolve();
  for(const t of tabs){
    for(let i=0;i<100;i++)t.point();
    t.events.focusin({target:{nodeType:1,tagName:'TEXTAREA'}});
    t.events.keydown({isTrusted:true,code:'KeyA'});
    t.flush();
    assert.equal(t.calls.length,0);
  }
  const [a,b,c,d]=tabs;
  a.point({});a.flush([a.plain,{tagName:'VIDEO'}]);
  assert.equal(a.calls.length,1);
  b.receiver({type:'openCapture',fromPopup:true},null,()=>{});
  assert.equal(b.calls.length,1);
  c.events.change({dockEnabled:{newValue:true}},'local');
  assert.equal(c.calls.length,1);
  d.events.keydown({isTrusted:true,altKey:true,code:'KeyV',preventDefault(){},stopImmediatePropagation(){}});
  assert.equal(d.boot.pending[0].msg.command,'paste-video');
  a.boot.stop();assert(!a.events.mousemove);
  console.log('PASS 50 starter contexts, ordinary input, player overlays, capture, dock, Opera fallback and cleanup');
})()
