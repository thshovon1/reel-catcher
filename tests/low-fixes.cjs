// Run in the extension folder with node ../tests/low-fixes.cjs.
// L8 by behaviour; L1, L2, L3, L7 by source checks (the browser checks live in the QA evidence).
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path');
global.self = global;
require(path.resolve('fit-engine.js'));
const read = f => fs.readFileSync(f, 'utf8');

(async () => {
  // L8: an unreadable or truncated file says it may be damaged, on both the repair and the fit path.
  const blob = new Blob(['0000ftyp'], { type: 'video/mp4' });
  const media = {
    open: () => ({ getPrimaryVideoTrack: async () => null, getPrimaryAudioTrack: async () => null }),
    analyze: async () => { throw new Error('no video track'); },
  };
  const run = (size, repair) => fitVideo(Object.defineProperty(blob, 'size', { value: size, configurable: true }),
    { quality: 'balanced', repair, maxBytes: 24990000 }, () => {}, new AbortController().signal, media);
  await assert.rejects(run(1e6, true), /damaged or incomplete/);
  await assert.rejects(run(3e7, false), /damaged or incomplete/);
  // L1: the settings toast is hidden until it has something to say.
  assert.match(read('options.css'), /#snack\{display:none;/);
  // L2: one player is "1 player".
  assert.match(read('capture.js'), /entries\.length === 1 \? ' player' : ' players'/);
  // L3: the Smaller files tip matches the profile (bitrate cut, picture capped at 720p).
  assert.match(read('options.html'), /Smaller files uses about 30% less bitrate and keeps the picture at 720p or below/);
  // L7: limits shown and site rules use decimal MB, like every other size in the interface.
  const bg = read('background.js');
  assert(!/MAX_FILE \/ MB \+ ' MB/.test(bg), 'file limit message in MiB');
  assert.match(read('fitting.js'), /Math\.min\(mb, MAX_FILE \/ 1e6\)/);
  console.log('PASS damaged-file message, hidden settings toast, player count, Smaller files tip, decimal MB limits');
})().catch(e => { console.error(e); process.exit(1); });
