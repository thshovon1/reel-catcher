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

  const code = fs.readFileSync('downloads.js','utf8');
  const write = vm.runInNewContext('('+code.slice(code.indexOf('async function writeFolder'),code.indexOf('async function start('))+')');
  const order = [];
  const dir = {getFileHandle:async name=>({createWritable:async()=>({
    async write(){},async close(){order.push(name)},async abort(){}
  })})};
  await write(dir,clips,async clip=>{order.push(clip.id);return files[clip.id]},new AbortController().signal,()=>{});
  assert.deepEqual(order,[0,files[0].name,1,files[1].name]);
  console.log('PASS bounded ZIP checksums, lazy archive/folder ordering, UTF-8 round trip, cancellation and overflow');
})();
