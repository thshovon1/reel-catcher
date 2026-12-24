const vm=require('vm'),fs=require('fs'),assert=require('node:assert/strict')
const stub=new Proxy(()=>Promise.resolve([]),{get(){return stub}})
const saved={smartRepair:false},nodes={},calls=[]
const tab={id:7,url:'https://chat.example.org/conversation/1',windowId:42}
const store={async get(obj){return typeof obj==='string'?{[obj]:saved[obj]}:{...obj,...saved}},async set(obj){Object.assign(saved,obj)}, async remove(keys){for(const k of [].concat(keys))delete saved[k]}}
const runtime={id:'app',onInstalled:stub,onStartup:stub,onMessage:stub,onConnect:stub,getURL:path=>'chrome-extension://app/'+path,sendMessage:stub}
const chrome={runtime,windows:{onRemoved:stub,getCurrent:async()=>({incognito:false})},tabs:{get:async()=>tab},storage:{session:store,local:store},declarativeNetRequest:stub,scripting:stub,action:stub,commands:stub,alarms:stub,contextMenus:stub}
const ctx={chrome,TextEncoder,TextDecoder,Blob,URL,URLSearchParams,btoa,atob,crypto,console,importScripts(...files){for(const name of files)if(name!=='idb.js')run(fs.readFileSync(name,'utf8'))},setTimeout,clearTimeout,location:{search:''},document:{getElementById:id=>nodes[id]??={style:{}}},assert}
ctx.self=ctx
const run=code=>vm.runInNewContext(code,ctx)
const load=file=>run(fs.readFileSync(file+'.js','utf8'))
load('idb')
let clips=[{id:'priv',name:'hidden',incog:true,fav:true},{id:'pub',name:'keep',fav:true,size:40},{id:'ex',expires:1}]
ctx.ClipDB={allMeta:async()=>clips,expire:async list=>calls.push('expired '+list[0].id),workKeys:async()=>['fit:24.99:ex','fit:tg:pub'],workDel:async keys=>calls.push('deleted '+keys.join(',')),wipeAll:async()=>{clips=[]},put:async c=>clips.push(c)}
load('background')
const message=(type,opts={})=>new Promise(resolve=>ctx.onMessage({type,...opts},{id:'app',url:runtime.getURL('popup.html')},resolve))
;(async()=>{
  const d=await message('list')
  assert.equal(d.favs.length,1); assert.equal(d.favs[0].id,'pub')
  assert.deepEqual(calls,['expired ex','deleted fit:24.99:ex'])
  const sender={tab,url:tab.url,documentId:'test'}
  await ctx.noteChat(sender,false,{})
  assert.equal((await ctx.chatFor(false,0)).tabId,7)
  tab.url='https://chat.example.org/conversation/2'
  assert.equal(await ctx.chatFor(false,0),null)
  load('zipstore');load('pack')
  await new Promise(r=>setTimeout(r,10))
  assert.match(nodes.expInfo.textContent,/^1 favourite/)
  const head={app:'reel-catcher',pack:1,clips:[{file:'clips/name.gif',name:'test',mime:'image/gif',kind:'gif'}]}
  const pack=await ctx.ZipStore.write([{name:'pack.json',blob:new Blob([JSON.stringify(head)])},{name:'clips/name.gif',blob:new Blob(['GIF89a...'])}])
  nodes.file.files=[pack];await nodes.file.onchange()
  assert.match(nodes.impMsg.textContent,/1 clip added/)
  assert.equal(clips.at(-1).incog,false)
  await checkSmartPaste()
  await message('wipeNow')
  assert.equal(clips.length,0)
  assert.equal(saved.lastChat,undefined)
  console.log('PASS privacy, expiry, destination changes, pack round trip, wipe')
})()

async function checkSmartPaste() {
  const sender = { id: 'app', tab, frameId: 0, url: 'https://www.facebook.com/messages/t/42' }
  const request = opts => new Promise(resolve => ctx.onMessage(opts, sender, resolve))
  const get = token => request({type:'get', fit:'site', id:'pub', token})
  const cap = (h, s = {}) => ctx.siteLimit({url:'https://' + h}, s)
  assert.equal(cap('www.facebook.com'), 24.99)
  assert.equal(cap('messenger.com'), 24.99)
  assert.equal((await message('pasteInfo',{origin:'https://www.messenger.com'})).bytes,24990000)
  assert.equal((await request({type:'pasteInfo',origin:'https://www.messenger.com'})).ok,false)
  assert.equal(cap('facebook.com.evil.example'), 0)
  assert.equal(cap('fakemessenger.com'), 0)
  assert.equal(cap('facebook.com', {smartPaste:false}), 0)
  assert.equal(cap('facebook.com', {fitRules:'facebook.com 5'}), 5)
  assert.equal(cap('facebook.com', {fitRules:'facebook.com 50'}), 24.99)
  assert.equal(cap('chat.discord.com', {fitRules:'discord.com 10'}), 10)
  const work = new Map()
  const original = {size:24990000, type:'video/mp4'}
  Object.assign(ctx.ClipDB, {
    getData:async()=>original,
    getMeta:async id=>clips.find(c=>c.id===id),
    workGet:async key=>work.get(key),
    workDel:async keys=>keys.forEach(k=>work.delete(k))
  })
  let runs = 0, suspend = false, overshoot = false
  ctx.toWorker = async data => {
    if (data.op === 'cancel') return
    assert.equal(data.maxBytes, 24990000)
    runs++
    if (suspend) return
    work.set(data.outKey, {size:data.maxBytes+(overshoot ? 1 : -10), type:'video/mp4'})
    await ctx.onWorker({type:'done', ok:true, job:data.job})
  }
  assert.equal((await get('test')).size, 24990000)
  assert.equal(runs, 0)
  original.size++
  const [a,b] = await Promise.all([get('a'), get('b')])
  assert.equal(a.size,24989990)
  assert.equal(b.fitted,'size')
  assert.equal((await get('cached')).size,a.size)
  assert.equal(runs,1)
  const exp = await new Promise(resolve => ctx.onMessage({type:'get',fit:'export',limit:24.99,id:'pub',token:'export'},
    {...sender,url:runtime.getURL('downloads.html')},resolve))
  assert.equal(exp.ref.store,'work')
  assert.equal(work.get(exp.ref.key).size,a.size)
  assert.equal(exp.big,undefined)
  work.clear()
  overshoot = true
  const fail = await get('oversized')
  assert.equal(fail.clip,null)
  assert.ok(fail.fitError)
  assert.equal(fail.big,undefined)
  assert.equal(work.size,0)
  suspend = true
  const pending = get('stop')
  await new Promise(resolve=>setImmediate(resolve))
  await request({type:'cancelFit',token:'stop'})
  const cancelled = await pending
  assert.equal(cancelled.clip,null)
  assert.match(cancelled.fitError,/Cancelled/)
  assert.equal(original.size,24990001)
  console.log('PASS Smart Paste destinations, decimal byte limit, unchanged original, shared conversion, cache, overshoot refusal and cancellation')
}
