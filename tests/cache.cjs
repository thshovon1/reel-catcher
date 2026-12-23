// Run from the unpacked extension directory: node ../tests/cache.cjs
const fs = require('node:fs');
const vm = require('node:vm');
const assert = require('node:assert/strict');

const ctx = vm.createContext({
  Blob, crypto, atob, btoa, console,
  chrome: { windows: { onRemoved: { addListener() {} } } },
  settings: async () => ({ slots: 2 }),
  EXPIRED_KEEP: 10, TRASH_MS: 35000, CHUNK: 8 * 1048576, MAX_FILE: 200 * 1048576,
  fitting: new Map(), jobs: new Map()
});
ctx.self = ctx;
for (const file of ['idb', 'library', 'transfers']) {
  vm.runInContext(fs.readFileSync(file + '.js','utf8'), ctx, {filename:file+'.js'});
}
const clip = {id:'clip', created:100};
const profile = (n,id = clip.id) => 'fit:b' + n + '-balanced-1:' + id;
const stale = (...args) => Array.from(ctx.staleWork(...args));
const pending = new Set(['fit:tg:running']);
const keys = ['in:work','out:work','fit:24.99:clip','fit:tg:gone','fit:tg:running','fit:tg:clip', profile(12)];
assert.deepEqual(stale(keys, [clip], false, pending), keys.slice(2,4));
assert.deepEqual(stale(keys, [clip], true, pending), keys.slice(0,4));
const profiles = Array.from({ length: 7 }, (_, i) => profile(i+1));
assert.deepEqual(stale(profiles, [clip], true, pending), profiles.slice(4));
ctx.touchFit(profiles.at(-1));
assert(!stale(profiles, [clip], false, pending).includes(profiles.at(-1)));
const clips = Array.from({length: 60}, (_, i) => ({id:'item'+i,created:i}));
const all = clips.map(c => profile(42, c.id));
assert.deepEqual(stale(all, clips, false, pending).sort(), all.slice(0,12).sort());
assert.equal(ctx.VCP_DEFAULTS.dockEnabled, false);

(async () => {
  const deleted = [];
  let writes = 0;
  Object.assign(ctx.ClipDB, {
    allMeta: async () => [clip], workKeys: async () => keys,
    workDel: async list => deleted.push(...list),
    expire: async list => { writes++; assert.deepEqual(Array.from(list,c=>c.id),['item0','item1']); }
  });
  ctx.fitting.set('fit:tg:running',{});
  ctx.jobs.set('work',{});
  await ctx.cleanWork(true);
  assert.deepEqual(deleted, keys.slice(2,4));
  ctx.jobs.clear();
  deleted.length = 0;
  await ctx.cleanWork(true);
  assert.deepEqual(deleted, keys.slice(0,4));

  ctx.ClipDB.allMeta = async () => clips.slice(0,4).map(c=>({...c,expires:Date.now()+30000}));
  assert(await ctx.enforce('video',0));
  assert.equal(writes,1);
  const sender={documentId:'one'};
  const msg={up:'job'};
  const part=(data,off)=>ctx.acceptChunk({...msg,data:btoa(data),off},sender);
  part('world',6); part('hello ',0);
  assert.throws(()=>ctx.takeUpload(msg,{documentId:'two'}),/Upload lost/);
  assert.equal(await ctx.takeUpload(msg,sender).text(), 'hello world');
  part('data',1);
  assert.throws(()=>ctx.takeUpload(msg,sender),/Incomplete/);
  part('data',0);
  assert.throws(()=>part('new',1),/overlapping/);
  console.log('PASS startup cleanup, cache retention and limits, batched expiry, isolated chunk assembly');
})();
