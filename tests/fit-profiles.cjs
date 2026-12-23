// Run in the extension folder with node ../tests/fit-profiles.cjs.
const assert = require('node:assert/strict');
const path = require('node:path');
global.self = global;
require(path.resolve('fit-engine.js'));

const mp4 = new Blob(['0000ftyp'], { type: 'video/mp4' });
const broken = new Blob(['bad'], { type: 'video/webm' });
const large = new Blob(['lots of bytes'], { type: 'video/mp4' });
const observed = [];
const media = {
  open: blob => ({
    getPrimaryVideoTrack: async () => ({ codec: blob === mp4 ? 'avc' : 'vp9', displayWidth: 1920, displayHeight: 1080 }),
    getPrimaryAudioTrack: async () => ({ codec: 'aac' }),
  }),
  analyze: async () => ({ w: 1920, h: 1080, dur: 10 * 8 * .93 / 2e6, a: null }),
  encode: async (input, opts) => {
    observed.push(opts.video);
    return mp4;
  },
  even: v => Math.round(v / 2) * 2,
  repair: async () => ({ blob: mp4 }),
};
const run = (blob, quality, hooks = {}) => fitVideo(blob, { quality, repair: true, maxBytes: 10 },
  () => {}, new AbortController().signal, { ...media, ...hooks });

(async () => {
  assert((await run(mp4)).unchanged);
  assert.equal((await run(broken)).blob, mp4);
  await assert.rejects(run(broken, 'balanced', { repair: async () => ({ blob: broken }) }), /H.264/);
  for (const profile of ['balanced', 'detail', 'compact']) await run(large, profile);
  const [balanced, detail, compact] = observed;
  assert.equal(balanced.height, 720);
  assert.equal(detail.height, 1080);
  assert(compact.bitrate < balanced.bitrate);
  assert(compact.height <= balanced.height);
  console.log('PASS compatible copy, MP4 repair, failed repair, balanced, detail and compact profiles');
})();
