const fs = require('node:fs');
const assert = require('node:assert/strict');
const vm = require('node:vm');
require(process.cwd()+'/zipstore.js');
(async () => {
  const block = 1024 * 1024;
  let max = 0;
  class Observed extends Blob {
    slice(...args) {
      const piece = super.slice(...args);
      max = Math.max(max,piece.size);
      return piece;
    }
  }
  const files = [{name:'বাংলা.mp4',blob:new Observed([new Uint8Array(2*block+1)])},
                 {name:'test.txt',blob:new Blob(['123456789'])}];
  assert.equal(await ZipStore.crc32(files[1].blob),0xcbf43926);
  const clips = files.map((file,id)=>({id,size:file.blob.size*3}));
  const steps = [];
  let prior = 0, written = 0;
  const zip = await ZipStore.write(clips,(fraction,bytes) => {
    assert(fraction >= prior && fraction <= 1);
    assert(bytes > written);
    prior = fraction; written = bytes;
    steps.push('crc');
  }, async c => {steps.push(c.id); return files[c.id]});
  assert.deepEqual(steps,[0,'crc','crc','crc',1,'crc']);
  assert.equal(prior,1);
  assert.equal(written,2*block+10);
  assert.equal(max,block);
  const legacy = await ZipStore.write(files);
  assert.deepEqual(Buffer.from(await legacy.arrayBuffer()),Buffer.from(await zip.arrayBuffer()));
  const unpacked = await ZipStore.read(zip);
  assert.equal(unpacked[0].name,files[0].name);
  assert.equal(await unpacked[1].blob.text(),'123456789');
  await assert.rejects(ZipStore.write(clips,undefined,()=>({name:'oversize',blob:{size:2**32}})),/too much/);
  let count = 0;
  await assert.rejects(ZipStore.write(clips,()=>{throw new Error('cancel')},c=>{count++;return files[c.id]}),/cancel/);
  assert.equal(count,1);

  // 5.0.0: each file is written in bounded parts, then read back and compared before the next one starts.
  const code = fs.readFileSync('downloads.js','utf8'), a = code.indexOf('async function writeFile');
  const order = [];
  const write = vm.runInNewContext('('+code.slice(a,code.indexOf('let failed',a))+')',{ClipTools:{identical:async (x,y)=>{order.push('check');return x===y}}});
  let back, largest = 0;
  const dir = {getFileHandle:async name=>({getFile:async()=>back,createWritable:async()=>({
    async write(part){largest = Math.max(largest,part.size);order.push('write')},async close(){order.push('close')},async abort(){order.push('abort')}
  })})};
  const big = {name:'a.mp4',blob:new Blob([new Uint8Array(4194304*2+1)])}; back = big.blob;
  assert.equal(await write(dir,big,new AbortController().signal,()=>{}),true);
  assert.deepEqual(order,['write','write','write','close','check']); assert.equal(largest,4194304);
  back = new Blob(['x']); assert.equal(await write(dir,big,new AbortController().signal,()=>{}),false);
  order.length = 0; const stop = new AbortController();
  await assert.rejects(write(dir,big,stop.signal,()=>stop.abort()),/abort/i); assert.deepEqual(order,['write','abort']);
  console.log('PASS bounded ZIP checksums, bounded folder writes with read-back and cancellation, UTF-8 round trip and overflow');
})();
