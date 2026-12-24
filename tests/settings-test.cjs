const fs=require('fs'),assert=require('node:assert/strict');
const html=fs.readFileSync('options.html','utf8');
const elem=()=>({style:{},dataset:{},append(){},querySelector(){return null},showModal(){this.open=true},close(){this.open=false},appendChild(){},addEventListener(k,f){this[k]=f},removeAttribute(){},setAttribute(){}});
const els={};
for(const [tag,id] of html.matchAll(/<[^>]*\sid="([^"]+)"[^>]*>/g)){
 assert(!els[id],id);els[id]={...elem(),type:tag.match(/type="([^"]+)"/)?.[1]};
}
for(const [,id] of html.matchAll(/for="([^"]+)"/g)) assert(els[id],id)
els.theme.options=[...html.match(/<select id="theme">(.+?)<\/select>/)[1].matchAll(/value="(.+?)"/g)].map(([,value])=>({value}));
const links=[...html.matchAll(/href="(#.+?)">.*?<\/svg>(.+?)<\/a>/g)].map(([,hash,textContent])=>({...elem(),hash,textContent}));
const sections=[...html.matchAll(/<section data-sec="(.+?)">\s*<h2>(.+?)<\/h2>([\s\S]+?)<\/section>/g)].map(([,sec,textContent,body])=>{
 const rows=body.split('<div class="set').slice(1).map(textContent=>({textContent}));
 return {dataset:{sec},querySelector(k){return k==='h2'?{textContent}:rows.find(r=>!r.hidden)},querySelectorAll(){return rows}}
});
assert.equal(sections.length,18);assert.equal(links.length,8);
const stored={};
Object.assign(global,{self:global,window:global,location:{hash:'#paste',search:''},chrome:{commands:{getAll:async()=>[]},runtime:{getManifest(){return {version:'3'}},sendMessage:async()=>{}},storage:{local:{get:async d=>({...d}),set:async x=>Object.assign(stored,x)},onChanged:{addListener(){}}}},document:{activeElement:null,querySelector:()=>null,getElementById:id=>els[id],querySelectorAll:k=>k==='nav a'?links:sections,createElement:elem},scrollTo(){},addEventListener(){},getComputedStyle:()=>({getPropertyValue:()=> '#111111'}),confirm:()=>true});
require(process.cwd()+'/idb.js');require(process.cwd()+'/formats.js');require(process.cwd()+'/options.js');
setImmediate(async()=>{
 assert.equal(els.heading.textContent,'Smart Paste');
 assert.equal(els.smartMB.value,24.99);assert(els.smartPaste.checked);assert(!els.smartPrep.checked);
 for(const value of ['24.999','0','100','25','NaN','-1']){els.smartMB.value=value;await els.smartMB.change();assert.equal(els.smartMB.value,24.99)}
 els.smartMB.value='20.22';await els.smartMB.change();assert.equal(stored.smartMB,20.22);
 els.smartPaste.checked=false;await els.smartPaste.change();assert(els.smartMB.disabled);
 els.theme.value='aurora';await els.theme.change();assert.equal(stored.theme,'aurora');
 els.accent.value='#123456';await els.accent.change();assert.equal(stored.accent,'#123456');
 await els.clearAccent.onclick();assert.equal(stored.accent,'');
 els.q.value='Facebook MB';els.q.input();assert(!els.none.hidden===false);
 els.q.value='unknownabc';els.q.input();assert(!els.none.hidden);
 els.q.value='';for(const link of links){location.hash=link.hash;els.q.input();assert.equal(els.heading.textContent,link.textContent);assert(els.none.hidden)}
 els.file.files=[{size:100,text:async()=>JSON.stringify({app:'reel-catcher',values:{accent:'url(x)',theme:'x',smartMB:100,smartPrep:true,constructor:'x'}})}];await els.file.onchange();
 // 5.0 shows what a file would change first: nothing is stored until Restore is pressed
 assert(els.impBox.open);assert(!stored.smartPrep);await els.impGo.onclick();assert(!els.impBox.open);assert.equal(stored.settingsUndo.values.smartPrep,false);
 assert.equal(stored.theme,'aurora');assert.equal(stored.smartMB,20.22);assert.equal(stored.accent,'');assert(stored.smartPrep);
 await els.reset.onclick();assert.equal(stored.smartMB,24.99);assert.equal(stored.theme,'system');assert(!stored.smartPrep);
 console.log("Settings checks passed");process.exit()
})
