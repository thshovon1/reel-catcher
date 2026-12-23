// Test the actual offscreen listener with controllable worker and timer boundaries.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
let receive, reads = 0, closed = 0;
const timers = new Set(), instances = [], replies = [];
class Worker {
  constructor() { instances.push(this); }
  postMessage() { assert(!this.stopped); }
  terminate() { this.stopped = true; }
  reply(job, type = 'done') { this.onmessage({data:{job, type}}); }
}
const gif = {
  type: 'image/gif',
  async arrayBuffer() { reads++; return Uint8Array.of(71,73,70,0,0,0,1,0,1,0,0,0,0,59).buffer; }
};
vm.runInNewContext(fs.readFileSync('offscreen.js', 'utf8'), {
  Worker, setTimeout: cb => { timers.add(cb); return cb; }, clearTimeout: cb => timers.delete(cb),
  chrome: { runtime:{onMessage:{addListener:fn=>receive=fn}, sendMessage:async m=>replies.push(m.data)} },
  ClipDB:{ getMeta:async()=>({}), getData:async()=>gif },
  ImageDecoder: class {
    tracks = {ready:Promise.resolve(), selectedTrack:{frameCount:2}};
    async decode() { return {image:{ close:()=>closed++ }}; }
    close() { closed++; }
  },
  document:{createElement:()=>({getContext:()=>({drawImage(){throw Error('draw failed');}})})},
});
const request = (job,op='fitSize') => receive({target:'offscreen', payload:{op,job}}, {}, r=>assert(r.ok));
(async () => {
  await new Promise(resolve=>receive({target:'offscreen', probe:'gif'}, {}, resolve));
  assert.equal(reads,1);
  assert.equal(closed,2);
  request('gone','cancel');
  assert.equal(instances.length,0);
  request('a'); request('b');
  assert.equal(instances.length,1);
  const [worker] = instances;
  worker.reply('a'); worker.reply('b','progress');
  assert.equal(timers.size,0);
  worker.reply('b');
  assert.equal(timers.size,1);
  request('c');
  assert.equal(timers.size,0);
  worker.reply('c');
  [...timers][0]();
  assert(worker.stopped);
  request('d');
  instances[1].onerror();
  assert.equal(replies.at(-1).job,'d');
  assert.equal(replies.at(-1).ok,false);
  request('e');
  assert.equal(instances.length,3);
  console.log('PASS single-read GIF, decoder cleanup, lazy worker reuse, idle termination and recovery');
})();
