// Run from the extension directory. No page network, filesystem downloads or real media required.
const fs = require('node:fs'), vm = require('node:vm'), assert = require('node:assert/strict');
const downloads = [], requests = [], prefs = {};
class El {
  constructor(tag) { this.tag = tag; this.children = []; }
  append(...children) { this.children.push(...children); }
  setAttribute() {}
  replaceChildren(...children) { this.children = children; }
  focus() {}
  click() { this.onclick({isTrusted:true}); }
}
function video(id) {
  const src = n => 'https://example.test/'+id+'/'+n+'.mp4';
  return {currentSrc:src(360), isConnected:true, videoHeight:360, duration:10,
    querySelectorAll:()=>[360,1080].map(n=>({src:src(n), getAttribute:k=>k==='height'?n:null})),
    getClientRects:()=>[{}]};
}
const shadow = new El('shadow'), one = video('a'), two = video('b');
const videos = [one,two,video('a'),{...video('c'),mediaKeys:{}},{...video('d'),srcObject:{}}];
global.location = new URL('https://example.test/list');
global.document = {createElement:tag=>new El(tag),querySelectorAll:()=>videos};
global.chrome = {storage:{local:{get:async()=>prefs,set:async obj=>Object.assign(prefs,obj)}}};
for (const f of ['zipstore','filenames','capture']) vm.runInThisContext(fs.readFileSync(f+'.js','utf8'));
global.saveBlob = (blob,name)=>downloads.push({blob,name});
let fail = false, cancel = false, privateMode = false;
RCCapture.init({ui:()=>shadow, privateMode:()=>privateMode,remember:()=>!privateMode,
  playingUrls:el=>el.querySelectorAll().map(s=>s.src), guessTitle:()=> 'Example', thumbOf:()=>'', toast:()=>{},
  exportVideo:async (el,url,signal,progress)=>{
    requests.push(url);
    if (fail && el===two) throw Error('Failed');
    if (cancel) RCCapture.cancel();
    progress('Working',0.5);
    return new Blob(['sample'],{type:'video/mp4'});
  }
});
const settle = () => new Promise(resolve=>setImmediate(resolve));
(async()=>{
  await RCCapture.open();
  const [box] = shadow.children, [,,,controls,list,footer] = box.children;
  assert.equal(list.children.length,2);
  const [all,,quality] = controls.children, [,,save] = footer.children;
  quality.value='highest'; await quality.onchange(); all.click(); save.click(); await settle();
  assert.deepEqual(requests,['https://example.test/a/1080.mp4','https://example.test/b/1080.mp4']);
  assert.deepEqual((await ZipStore.read(downloads[0].blob)).map(f=>f.name),['Example.mp4','Example (2).mp4']);
  fail=true; save.click(); await settle();
  assert.equal(save.textContent,'Retry failed');
  fail=false; save.click(); await settle(); assert.equal(requests.length,5);
  assert.equal(downloads.length,3);
  cancel=true; await RCCapture.quick(one); assert.equal(downloads.length,3);
  cancel=false; await RCCapture.quick(one); assert.equal(requests.at(-1),'https://example.test/a/1080.mp4');
  privateMode=true; await RCCapture.quick(one); assert.equal(requests.at(-1),'');
  assert.equal(downloads.at(-1).name,'Video 1.mp4');
  console.log('PASS source discovery, quality, duplicate and protected-player filtering, ZIP naming, retry, cancellation and private quick save');
})();
