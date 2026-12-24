// Run via test_fit.py. Replace storage and codecs in memory, keeping the shipped
// worker's message handling, progress, cancellation and rate control unchanged.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { join } = require('node:path');
const { execFileSync: exec } = require('node:child_process');
const worker = fs.readFileSync(join(process.argv[2], 'proc.js'), 'utf8');
const input = new Blob([fs.readFileSync('test.mp4')], { type: 'video/mp4' });
const probe = file => JSON.parse(exec('ffprobe', [
  '-v', 'error', '-show_streams', '-show_format', '-of', 'json', file,
]));

let result, output, attempts, mode;
global.self = global;
global.importScripts = file => { if (file === "fit-engine.js") require(join(process.argv[2], file)); };
global.ClipDB = {
  getData: async id => id === 'test' ? input : null,
  workPut: async (key, value) => {
    assert.equal(key, 'output');
    output = value;
  },
};
global.postMessage = message => {
  if (message.type === 'done') result = message;
};
global.inspectVideo = async file => {
  assert.equal(file, input);
  const { streams: [video, audio], format } = probe('test.mp4');
  return {
    w: video.width, h: video.height, dur: Number(format.duration),
    a: { codec: audio.codec_name }, aac: true, aBps: Number(audio.bit_rate),
  };
};
global.encodeVideo = async (file, { video, audio }, progress, signal) => {
  assert.equal(file, input);
  attempts.push(video.bitrate);
  if (mode === 'abort') await self.onmessage({ data: { op: 'cancel', job: 'A' } });
  signal.throwIfAborted();
  progress(0.5);
  if (mode === 'large') return { size: 30_000_000 };
  exec('ffmpeg', [
    '-y', '-v', 'error', '-i', 'test.mp4', '-c:v', 'libx264', '-preset', 'veryfast',
    '-b:v', String(video.bitrate), '-s', video.width + 'x' + video.height,
    '-c:a', audio.codec || 'copy', 'out.mp4',
  ]);
  return new Blob([fs.readFileSync('out.mp4')], { type: 'video/mp4' });
};

// These private symbols are specific to the bundled proc.js version.
const handler = 'self.onmessage=async r=>';
assert(worker.includes(handler), 'Update the codec adapter for this worker version');
new Function(worker.replace(handler, 'wl=globalThis.inspectVideo;gl=globalThis.encodeVideo;' + handler))();

async function run(test, maxBytes = 24_990_000) {
  mode = test;
  attempts = [];
  result = output = null;
  await self.onmessage({ data: {
    op: 'fitSize', repair: true, job: 'A', id: 'test', outKey: 'output', maxBytes, mb: maxBytes / 1e6,
  } });
  console.log({ test, attempts, result });
  if (test === 'success') {
    assert(result.ok);
    assert(output.size <= maxBytes);
    assert.deepEqual(probe('out.mp4').streams.map(s => s.codec_name), ['h264', 'aac']);
  } else {
    assert(!result.ok);
    assert.equal(output, null);
  }
}

(async () => {
  assert(input.size > 25_000_000);
  await self.onmessage({ data: { op: 'fitSize', repair: true, id: 'test', job: 'probe', maxBytes: input.size } });
  assert(result.unchanged, JSON.stringify(result));
  await run('success');
  await run('large');
  assert.equal(attempts.length, 3);
  assert(attempts[0] > attempts[1] && attempts[1] > attempts[2]);
  await run('abort');
  assert(result.cancelled);
  await run('tiny', 10);
  assert.match(result.reason, /too long/);
  assert.deepEqual(Buffer.from(await input.arrayBuffer()), fs.readFileSync('test.mp4'));
})();
