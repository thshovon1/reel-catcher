// From the unpacked extension root: node path/to/tests/popup.cjs (uses a DOM and chrome API stub)
const fs=require('fs'),vm=require('vm'),assert=require('node:assert/strict');
const html=fs.readFileSync('popup.html','utf8');
const js=fs.readFileSync('popup.js','utf8');
class El {
 constructor(){this.dataset={};this.value='';this.children=[];this.style={};this.classes=new Set();this.classList={toggle:(k,b)=>b?this.classes.add(k):this.classes.delete(k),contains:k=>this.classes.has(k)};this.sub={};}
 addListener(){}
 addEventListener(k,f){this[k]=f}
 setAttribute(){}
 insertAdjacentHTML(){}
 querySelector(q){return q==='.empty'?null:this.sub[q]??=new El()}
 insertBefore(node,before){node.remove();this.children.splice(before?this.children.indexOf(before):this.children.length,0,node);node.parent=this}
 replaceWith(node){this.parent.insertBefore(node,this);this.remove()}
 remove(){if(this.parent){const sib=this.parent.children;sib.splice(sib.indexOf(this),1);this.parent=null}}
 set innerHTML(text){this.html=text;this.children=[]}
 get innerHTML(){return this.html}
}
const ids={};
for(const [tag,id] of html.matchAll(/<[^>]*\sid="([^"]+)"[^>]*>/g)){
 assert(!ids[id],id);const node=ids[id]=new El();node.dataset.k=tag.match(/data-k="(\w+)"/)?.[1]
}
for(const [,id] of js.matchAll(/\$\('([^']+)'\)/g))assert(ids[id],id);
global.document=Object.assign(new El(),{getElementById:id=>ids[id],createElement:()=>new El(),body:new El(),documentElement:new El(),querySelectorAll:()=>Object.values(ids).filter(n=>n.dataset.k)});
global.localStorage={getItem(){},setItem(){}};
global.self=global;
global.location={search:'?panel=1'};
global.addEventListener=global.setInterval=()=>{};
const clips=[{id:'2',kind:'video',created:2,name:'Demo',size:10000,selected:true,site:'Example'},{id:'1',kind:'gif',created:1,name:'Other',size:10240,site:'Other'}];
const favs=[{id:'3',kind:'video',created:3,fav:true,name:'<script>',tags:'album',size:12345}];
const lib={clips,favs,stats:{bytes:33333,count:3}};
global.chrome={runtime:{sendMessage:async m=>m.type==='list'?lib:{},getManifest:()=>({version:'3'})},storage:{local:{get:async()=>({})},onChanged:new El()},windows:{getCurrent:async()=>({id:12})},tabs:{query:async()=>[],onActivated:new El(),onUpdated:new El()}};
vm.runInThisContext(fs.readFileSync("filenames.js","utf8"));
vm.runInThisContext(js);
setImmediate(()=>{
 assert.equal(ids.list.children.length,3);
 assert.ok(ids.list.children[0].html.includes('&lt;script&gt;'));
 const orig=ids.list.children[1];assert.equal(orig.dataset.id,'2');
 assert.equal(ids.pasteSelected.dataset.id,'2');
 ids.viewBtn.onclick();assert(document.body.classes.has('tiles'));
 ids.selBtn.onclick();ids.bAll.onclick();assert.equal(ids.bulkN.textContent,'3 selected');
 ids.bX.onclick();assert.equal(ids.list.children[1],orig);
 ids.q.value='album';ids.q.input();assert.equal(ids.list.children.length,1);assert.equal(ids.list.children[0].dataset.id,'3');
 ids.q.value='';ids.q.input();assert.equal(ids.list.children.length,3);
 ids.q.value='none';ids.q.input();assert(ids.list.html.includes('No matching clips'));
 console.log('popup tests passed');
});
