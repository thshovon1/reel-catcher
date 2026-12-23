// Run in the extension folder with node ../tests/fit-aac.cjs.
// Compatibility repair on a browser without an AAC encoder: the video is still made H.264 MP4
// and the original audio is kept (under and over the size limit). Where AAC can be encoded,
// or when the repair breaks the video or drops the audio, the result is still refused.
const assert = require('node:assert/strict');
const path = require('node:path');
global.self = global;
require(path.resolve('fit-engine.js'));

const file = (name, type, video, audio, size = 8e6) => Object.defineProperty(Object.assign(new Blob(['0000ftyp'], { type }), { tracks: { video, audio } }), 'size', { value: size });
const webmSmall = file('webm', 'video/webm', 'vp9', 'opus');
const webmLarge = file('webm', 'video/webm', 'vp9', 'opus', 39e6);
const mp4Opus = file('mp4', 'video/mp4', 'avc', 'opus');
const mp4Aac = file('mp4', 'video/mp4', 'avc', 'aac');
const mp4Silent = file('mp4', 'video/mp4', 'avc', null);
const mp4Mp3 = file('mp4', 'video/mp4', 'avc', 'mp3');
const webmOut = file('webm', 'video/webm', 'vp9', 'opus');
const encodes = [];
const media = aac => ({
  open: blob => ({
    getPrimaryVideoTrack: async () => ({ codec: blob.tracks.video, displayWidth: 1280, displayHeight: 720 }),
    getPrimaryAudioTrack: async () => blob.tracks.audio ? { codec: blob.tracks.audio } : null,
  }),
  analyze: async blob => ({ w: 1280, h: 720, dur: 10, aac, aBps: 128000, a: blob.tracks.audio ? { codec: blob.tracks.audio } : null }),
  encode: async (input, opts) => { encodes.push(opts.audio); return opts.audio.codec === 'aac' ? mp4Aac : mp4Opus; },
  repair: async blob => ({ blob: aac ? mp4Aac : mp4Opus }),
  even: v => Math.round(v / 2) * 2,
  codec: c => ({ opus: 'Opus', aac: 'AAC' })[c] || c,
});
const run = (blob, aac, hooks = {}) => fitVideo(blob, { quality: 'balanced', repair: true, maxBytes: 24990000 },
  () => {}, new AbortController().signal, { ...media(aac), ...hooks });

(async () => {
  // No AAC encoder, under the limit: H.264 MP4 with the original Opus audio.
  let r = await run(webmSmall, false);
  assert.equal(r.blob, mp4Opus);
  assert.match(r.info, /H\.264 \+ Opus/);
  assert.match(r.info, /cannot encode AAC/);
  // An MP4 that is H.264 already but carries Opus audio: nothing better is possible, keep it.
  r = await run(mp4Opus, false);
  assert.equal(r.blob, mp4Opus);
  // No AAC encoder, over the limit: re-encode video only and keep the audio.
  r = await run(webmLarge, false);
  assert.equal(r.blob, mp4Opus);
  assert.deepEqual(encodes.at(-1), {});
  assert.match(r.info, /Opus/);
  // With an AAC encoder the audio is still converted, and Opus output is refused.
  r = await run(webmLarge, true);
  assert.equal(encodes.at(-1).codec, 'aac');
  assert.equal(r.blob, mp4Aac);
  await assert.rejects(run(webmSmall, true, { repair: async () => ({ blob: mp4Opus }) }), /H\.264/);
  // Without an AAC encoder a repair that is not H.264 MP4, or drops the audio, is still refused.
  await assert.rejects(run(webmSmall, false, { repair: async () => ({ blob: webmOut }) }), /H\.264/);
  await assert.rejects(run(webmSmall, false, { repair: async () => ({ blob: mp4Silent }) }), /H\.264/);
  await assert.rejects(run(webmSmall, false, { repair: async () => ({ blob: mp4Mp3 }) }), /H\.264/);
  console.log('PASS no AAC encoder: H.264 with original audio under and over the limit; strict where AAC exists or the repair is broken');
})().catch(e => { console.error(e); process.exit(1); });
