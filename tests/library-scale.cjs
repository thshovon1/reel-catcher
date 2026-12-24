// From the unpacked extension root: node path/to/tests/library-scale.cjs
// A 5,000-clip library must open and clear a search without building every card at once,
// still end with every card attached in order, keep the keyboard target attached, and
// keep lists of up to 1,000 cards attached in one go.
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
vm.runInThisContext(fs.readFileSync('filenames.js','utf8'));
vm.runInThisContext(fs.readFileSync('focus.js','utf8'));
vm.runInThisContext(js);
const exec=code=>vm.runInThisContext(code), list=ids.list, idsOf=()=>list.children.map(c=>c.dataset.id);
const settle=()=>new Promise(r=>setTimeout(r,50));
const inOrder=n=>{const got=idsOf();assert.equal(got.length,n);got.forEach((id,k)=>assert.equal(id,'b'+k,'order at '+k))};
async function allAttached(n){for(let k=0;k<200&&list.children.length<n;k++)await settle();inOrder(n)}
setImmediate(async()=>{
 // Opening: the first screenful at once, not the whole library.
 assert(list.children.length>=20,'first screen attached');
 assert(list.children.length<=1000,'opening attached '+list.children.length+' of '+N+' cards in one task');
 assert.equal(list.children[0].dataset.id,'b0');
 await allAttached(N);
 // Search narrows synchronously; clearing it builds only the first screenful in this task.
 ids.q.value='video 4999';ids.q.input();assert.deepEqual(idsOf(),['b4999']);
 built=0;ids.q.value='';ids.q.input();
 assert(built<=1000,'clearing the search built '+built+' cards in one task');
 assert(list.children.length<=1000&&list.children[0].dataset.id==='b0');
 // A new search while the list is still filling cancels the rest of the fill.
 ids.q.value='video 4321';ids.q.input();await settle();await settle();assert.deepEqual(idsOf(),['b4321']);
 ids.q.value='';ids.q.input();await allAttached(N);
 // The keyboard target is attached at once even far down a filling list.
 ids.q.value='video 1';ids.q.input();ids.q.value='';ids.q.input();
 exec('selMode=true;kb=3210;render()');
 const target=list.children.find(c=>c.dataset.id==='b3210');
 assert(target&&target.classes.has('kb'),'keyboard target attached');
 await allAttached(N);
 exec('selMode=false;kb=-1;render()');
 // Up to 1,000 cards still attach in one go.
 lib.favs.splice(1000);await exec('load()');
 ids.q.value='video 999';ids.q.input();ids.q.value='';ids.q.input();inOrder(1000);
 console.log('PASS library scale: first screen at once, ordered fill, cancelled fill, keyboard target, small lists in one go');
});
