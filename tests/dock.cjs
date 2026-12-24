// Run node tests/dock.cjs from the project root. Isolated-world DOM test doubles.
const assert = require('node:assert/strict');
const file = require('node:path').resolve(process.env.REEL_APP || __dirname + '/../extension', 'dock.js');
class ElementStub {
  constructor() {
    this.children = []; this.style = {}; this.events = {};
  }
  append(el) { this.children.push(el); el.parent = this; }
  setAttribute(k,v) { this[k]=v; }
  addEventListener(k,f) { this.events[k]=f; }
  replaceChildren(...els) { this.children=els; }
  remove() { this.parent.children=this.parent.children.filter(x=>x!==this); }
  send(k,opts={}) { return this.events[k]({isTrusted:true,...opts}); }
  find(cls) { return this.children.find(x=>x.className===cls); }
}
const calls = [];
let changed;
const root = new ElementStub();root.mode='closed';
global.chrome={storage:{local:{get:async p=>p},onChanged:{addListener(fn){changed=fn;}}}};
global.self=global.top=global.window=new ElementStub();
global.document=Object.assign(new ElementStub(),{createElement:()=>new ElementStub()});
global.innerWidth=1024; global.innerHeight=768;
global.location={protocol:'https:'};
require(file);
(async()=>{
 const api = self.RCDock;
 const clip = {id:'fixture',name:'hidden-name',size:3};
 await api.init({
    ui:()=>root,
    send:async m=>{
      calls.push(m.type);
      return m.type==='list'?{clips:[clip],favs:[]}:{clip};
    },
    paste:async(...args)=>calls.push(args),
    takeBlob:async()=>({blob:new Blob(['abc'],{type:'video/mp4'})})
 });
 assert.equal(root.children.length,0);
 changed({dockEnabled:{newValue:true},privacy:{newValue:true}},'local');
 const dock=root.find('rcDock'),grip=dock.find('grip');
 const panel=dock.children.at(-1),tiles=panel.find('clips');
 const [paste,drag]=panel.find('row actions').children;
 grip.send('click',{isTrusted:false});
 assert.deepEqual(calls,[]);
 const choose=async()=>{
   grip.send('click');
   await new Promise(setImmediate);
   assert.equal(tiles.children.length,1);
   assert.ok(!tiles.children[0].title.includes('hidden-name'));
   tiles.children[0].onclick({isTrusted:true});
 };
 await choose();
 paste.send('click',{isTrusted:false}); assert.deepEqual(calls,['list']);
 await paste.send('click');assert.deepEqual(calls.at(-1),['paste',false,'fixture']);
 assert.ok(panel.hidden);
 await choose();
 await drag.send('click');assert.ok(drag.draggable);
 let f;
 drag.send('dragstart',{dataTransfer:{clearData(){},items:{add(file){f=file;}}}});
 assert.equal(f.name,'clip.mp4');
 api.progress(1,.5);assert.equal(grip.find('meter').style.width,'50%');
 api.progress(1,null);assert.equal(grip.find('meter').style.width,'0');
 changed({libRev:{newValue:2}},'local');
 assert.ok(panel.hidden);assert.equal(drag.draggable,false);
 changed({dockEnabled:{newValue:false}},'local');
 assert.equal(root.children.length,0);
 console.log('Dock checks passed.');
})().catch(e=>{console.error(e);process.exitCode=1;});
