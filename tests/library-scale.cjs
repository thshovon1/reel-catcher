// From the unpacked extension root: node path/to/tests/library-scale.cjs
// 4.0 required every card of a large library to end up in the page. 5.0 replaces that on purpose with something stricter:
// a bounded number of cards at any scroll position, the right card at every position, the keyboard target always
// present, and a search or its clearing never building more than a screenful.
const fs=require('fs'),vm=require('vm'),assert=require('node:assert/strict');
const html=fs.readFileSync('popup.html','utf8');
const js=fs.readFileSync('popup.js','utf8');
let built=0;
class El {
 constructor(){this.dataset={};this.value='';this.children=[];this.style={};this.classes=new Set();this.classList={toggle:(k,b)=>b?this.classes.add(k):this.classes.delete(k),contains:k=>this.classes.has(k)};this.sub={};}
 addListener(f){this.listener=f}
 appendChild(el){if(el.fragment){for (const child of [...el.children])this.insertBefore(child,null)}else this.insertBefore(el,null)}
 addEventListener(k,f){this[k]=f}
 setAttribute(){}
 insertAdjacentHTML(){}
 querySelector(q){return q==='.empty'?null:this.sub[q]??=new El()}
 insertBefore(node,before){node.remove();this.children.splice(before?this.children.indexOf(before):this.children.length,0,node);node.parent=this}
 replaceWith(node){this.parent.insertBefore(node,this);this.remove()}
 remove(){if(this.parent){const sib=this.parent.children;sib.splice(sib.indexOf(this),1);this.parent=null}}
 set innerHTML(text){this.html=text;for(const c of this.children)c.parent=null;this.children=[]}
 get innerHTML(){return this.html}
}
const ids={};
for(const [tag,id] of html.matchAll(/<[^>]*\sid="([^"]+)"[^>]*>/g)){const node=ids[id]=new El();node.dataset.k=tag.match(/data-k="(\w+)"/)?.[1]}
global.document=Object.assign(new El(),{getElementById:id=>ids[id],createElement:()=>(built++,new El()),createDocumentFragment:()=>Object.assign(new El(),{fragment:true}),body:new El(),documentElement:new El(),querySelectorAll:()=>Object.values(ids).filter(n=>n.dataset.k),querySelector:()=>new El()});
global.localStorage={getItem(){},setItem(){}};
global.self=global;
global.location={search:'?panel=1'};
global.addEventListener=global.setInterval=()=>{};
const N=5000, favs=Array.from({length:N},(_,i)=>({id:'b'+i,kind:'video',created:N-i,fav:true,name:'Video '+i,size:1000+i}));
const lib={clips:[],favs,stats:{bytes:1,count:N}};
global.chrome={runtime:{sendMessage:async m=>m.type==='list'?lib:{},getManifest:()=>({version:'4'})},storage:{local:{get:async()=>({})},onChanged:new El()},windows:{getCurrent:async()=>({id:1})},tabs:{query:async()=>[],onActivated:new El(),onUpdated:new El()}};
vm.runInThisContext(fs.readFileSync('formats.js','utf8'));
vm.runInThisContext(fs.readFileSync('filenames.js','utf8'));
vm.runInThisContext(fs.readFileSync('focus.js','utf8'));
vm.runInThisContext(js);
const exec=code=>vm.runInThisContext(code), list=ids.list, idsOf=()=>list.children.map(c=>c.dataset.id);
const MAX=24, STEP=101;
setImmediate(()=>{
 const main=ids.main; main.clientHeight=420;
 const at=y=>{main.scrollTop=y;exec('drawWindow()');return idsOf()};
 const height=()=>parseFloat(list.style.height);
 let got=at(0);
 assert.equal(got[0],'b0');assert(got.length<=MAX,'mounted '+got.length);
 assert.equal(height(),N*STEP-9,'the list is as tall as all of its cards');
 // Every clip is reachable: walk the whole library a screen at a time and require each visible card in place.
 const seen=new Set();
 for(let y=0;y<height();y+=400){got=at(y);got.forEach(id=>seen.add(id));assert(got.length<=MAX,'mounted '+got.length+' at '+y);
  for(let k=Math.ceil(y/STEP);k*STEP+92<=y+400&&k<N;k++){const c=list.children.find(c=>c.dataset.id==='b'+k);assert(c,'card '+k+' missing at '+y);assert.equal(c.style.transform,'translate(0px,'+k*STEP+'px)')}
  const nums=got.map(id=>+id.slice(1));assert.deepEqual(nums,[...nums].sort((a,b)=>a-b),'reading order')}
 assert.equal(seen.size,N,'every clip can be reached');
 assert(exec('cards.size')<=48,'cards kept in memory');
 at(0);built=0;ids.q.value='video 4999';ids.q.input();assert.deepEqual(idsOf(),['b4999']);
 ids.q.value='';ids.q.input();assert(built<=MAX+1,'search and clear built '+built);assert.equal(idsOf()[0],'b0');
 exec('selMode=true;kb=3210;render()');
 let target=list.children.find(c=>c.dataset.id==='b3210');assert(target&&target.classes.has('kb'),'keyboard target present before scrolling');
 exec('showIndex(3210)');assert(main.scrollTop>3000*STEP);assert(idsOf().includes('b3210')&&idsOf().length<=MAX);
 exec('selMode=false;kb=-1;render()');
 console.log('PASS library scale: 5,000 clips all reachable, at most '+MAX+' cards mounted, bounded memory, search and clear, keyboard target');
});
