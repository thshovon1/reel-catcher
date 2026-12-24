// Regression for M1: Smart Paste rate control with an encoder that has a bitrate floor per
// picture size (measured on Chrome 158's software H.264 encoder: noisy 720p never went below
// ~3.86-4.07 Mb/s however low the request; 480p and 360p matched requests to within 1%).
// Run in the extension folder: node ../tests/fit-rate.cjs
const assert = require('node:assert/strict');
const path = require('node:path');
global.self = global;
require(path.resolve('fit-engine.js'));

const AUDIO = 8400;
function media(w, h, dur, floors, log) {
  return {
    open: () => { throw new Error('not used without repair'); },
    analyze: async () => ({ w, h, dur, aac: true, aBps: AUDIO, a: { codec: 'aac' } }),
    encode: async (input, { video }) => {
      const achieved = Math.max(video.bitrate * (floors.over || 1), floors[Math.min(video.width, video.height)] || 0);
      const size = Math.round((achieved + AUDIO) * dur / 8 + 30000);
      log.push({ side: Math.min(video.width, video.height), bitrate: video.bitrate, size });
      return { size, type: 'video/mp4' };
    },
    even: v => Math.round(v / 2) * 2,
    codec: c => c.toUpperCase(),
  };
}
const fit = (maxBytes, m) => fitVideo({ size: 30e6, type: 'video/mp4' }, { maxBytes, quality: 'balanced', repair: false },
  () => {}, new AbortController().signal, m);
const NOISY = { 1080: 8.0e6, 720: 4.02e6 };

(async () => {
  // A. 20 s noisy 720p at a 10 MB cap: the floor sits just above the budget.
  let log = [];
  let out = await fit(10e6, media(1280, 720, 20, NOISY, log)).catch(e => ({ error: e.message, log }));
  assert(!out.error, 'failed: ' + out.error + ' ' + JSON.stringify(log));
  assert(out.blob.size <= 10e6);

  // B. 60 s noisy 720p at a 10 MB cap: must not overcorrect far below the cap.
  log = [];
  out = await fit(10e6, media(1280, 720, 60, NOISY, log));
  assert(out.blob.size <= 10e6);
  assert(out.blob.size >= 6.5e6, 'used only ' + out.blob.size + ' of 10 MB ' + JSON.stringify(log));

  // C. Encoder that honours every request: one pass, request unchanged from the budget formula.
  log = [];
  out = await fit(24.99e6, media(1280, 720, 20, {}, log));
  assert.equal(log.length, 1);
  assert.equal(log[0].bitrate, Math.round(24.99e6 * 8 * .93 / 20 - AUDIO));
  assert.equal(log[0].side, 720);

  // D. Noisy 1080p at 24.99 MB: the floor is below the budget, so one pass at full size.
  log = [];
  out = await fit(24.99e6, media(1920, 1080, 20, NOISY, log));
  assert.equal(log.length, 1);
  assert.equal(log[0].side, 1080);
  // E. Encoder that overshoots every request by 25% at every size (no floor): must still fit.
  log = [];
  out = await fit(24.99e6, media(1280, 720, 20, { over: 1.25 }, log)).catch(e => ({ error: e.message }));
  assert(!out.error, 'failed: ' + out.error + ' ' + JSON.stringify(log));
  assert(out.blob.size <= 24.99e6);
  // F. After a step down the room is used: one more pass at the same size, thrown away when it does not fit.
  log = [];
  out = await fit(10e6, media(1280, 720, 60, NOISY, log));
  assert(out.blob.size >= 8.5e6 && out.blob.size <= 10e6 && log.length <= 4, 'used ' + out.blob.size + ' ' + JSON.stringify(log));
  log = []; const jumpy = media(1280, 720, 60, NOISY, log), plain = jumpy.encode; let small = 0;
  jumpy.encode = async (input, o) => { const b = await plain(input, o); if (o.video.height < 720 && small++) b.size = 10.2e6; return b; };
  out = await fit(10e6, jumpy); assert(out.blob.size <= 10e6 && log.length === 3, JSON.stringify([out.blob.size, log]));
  console.log('PASS rate control: encoder floor handled, no overcorrection, single pass when honoured');
})().catch(e => { console.error(e); process.exit(1); });
