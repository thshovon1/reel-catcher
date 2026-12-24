// Reel Catcher media core — shared by the page library (muxing) and the background worker (conversion).
import {
  Input, BlobSource, ALL_FORMATS, Output, Mp4OutputFormat, BufferTarget, Conversion,
  EncodedPacketSink, EncodedVideoPacketSource, EncodedAudioPacketSource, CanvasSink, CanvasSource,
  canEncodeVideo, canEncodeAudio, QUALITY_HIGH
} from 'mediabunny';
import { quantize } from './gifenc/index.js';
import { gifWriter, lzw, newBuf } from './gifwriter.js';

const NAMES = { avc: 'H.264', hevc: 'H.265', vp9: 'VP9', av1: 'AV1', vp8: 'VP8', aac: 'AAC', opus: 'Opus', mp3: 'MP3' };
export const nm = c => NAMES[c] || c;
const open = blob => new Input({ source: new BlobSource(blob), formats: ALL_FORMATS });
const cancelled = () => { const e = new Error('Cancelled'); e.cancelled = true; return e; };
export const check = signal => { if (signal && signal.aborted) throw cancelled(); };
const mkCanvas = (w, h) => {
  if (typeof OffscreenCanvas !== 'undefined') return new OffscreenCanvas(w, h);
  const c = document.createElement('canvas'); c.width = w; c.height = h; return c;
};
const toDataURL = b => new Promise((res, rej) => { const f = new FileReader(); f.onload = () => res(f.result); f.onerror = () => rej(f.error); f.readAsDataURL(b); });
const canvasJpeg = async c => c.convertToBlob ? c.convertToBlob({ type: 'image/jpeg', quality: 0.7 })
  : new Promise(r => c.toBlob(r, 'image/jpeg', 0.7));

// The MP4 writer stamps the current time into the file (mvhd/tkhd/mdhd): set those to 0 so a copied clip
// doesn't record when you copied it
function zeroTimes(buf) {
  const u = new Uint8Array(buf), dv = new DataView(buf);
  const walk = (s, e) => {
    for (let o = s; o + 8 <= e;) {
      let size = dv.getUint32(o), hdr = 8;
      const t = String.fromCharCode(u[o + 4], u[o + 5], u[o + 6], u[o + 7]);
      if (size === 1) { size = dv.getUint32(o + 8) * 4294967296 + dv.getUint32(o + 12); hdr = 16; } else if (size === 0) size = e - o;
      if (size < hdr || o + size > e) return;
      if (t === 'moov' || t === 'trak' || t === 'mdia') walk(o + hdr, o + size);
      else if (t === 'mvhd' || t === 'tkhd' || t === 'mdhd') {
        const v1 = u[o + hdr] === 1, at = o + hdr + 4;
        u.fill(0, at, at + (v1 ? 16 : 8));
      }
      o += size;
    }
  };
  walk(0, u.length);
  return buf;
}

// ---------------- hardware video encoding (GPU), when the browser has it ----------------
// Asked once; every H.264 encode prefers it, and falls back to the normal encoder if it fails mid-way.
let hwP = null;
export function hwMode() {
  if (!hwP) hwP = (async () => {
    try {
      if (typeof VideoEncoder === 'undefined' || !VideoEncoder.isConfigSupported) return 'no-preference';
      const r = await VideoEncoder.isConfigSupported({ codec: 'avc1.4d0028', width: 1280, height: 720, bitrate: 2e6, framerate: 30, hardwareAcceleration: 'prefer-hardware' });
      return r && r.supported ? 'prefer-hardware' : 'no-preference';
    } catch (_) { return 'no-preference'; }
  })();
  return hwP;
}
const isHwFail = e => !(e && (e.cancelled || e.name === 'AbortError')) && !/cancel/i.test(String(e && e.message || ''));
// runs make(videoExtra) with the GPU preference, then without it if that fails
async function withHw(make, wantsVideoEncode, signal) {
  const hw = wantsVideoEncode ? await hwMode() : 'no-preference';
  if (hw === 'no-preference') return make({});
  try { return await make({ hardwareAcceleration: hw }); }
  catch (e) { if ((signal && signal.aborted) || !isHwFail(e)) throw e; hwP = Promise.resolve('no-preference'); return make({}); }
}

// ---------------- standard MP4 (H.264 + AAC, fast start) ----------------
// transcode: false = keep the codecs (a quick re-pack into MP4, metadata stripped) — the copy is ready at once;
// true = also turn VP9/AV1/Opus… into H.264/AAC (what every chat app plays) — slow, so it runs after the copy is saved
export async function normalize(blob, onProgress, signal, { transcode = true } = {}) {
  check(signal);
  if (transcode) return withHw(x => normalizeOnce(blob, onProgress, signal, x), true, signal);
  return normalizeOnce(blob, onProgress, signal, {}, false);
}
async function normalizeOnce(blob, onProgress, signal, hw, transcode = true) {
  check(signal);
  const input = open(blob);
  const v = await input.getPrimaryVideoTrack(), a = await input.getPrimaryAudioTrack();
  if (!v) throw new Error('no video track');
  const vIn = v.codec, aIn = a ? a.codec : null, video = {}, audio = {};
  const wantV = vIn !== 'avc' && await canEncodeVideo('avc'), wantA = !!aIn && aIn !== 'aac' && await canEncodeAudio('aac');
  if (transcode) { if (wantV) Object.assign(video, { codec: 'avc' }, hw); if (wantA) audio.codec = 'aac'; }
  const output = new Output({ format: new Mp4OutputFormat({ fastStart: 'in-memory' }), target: new BufferTarget() });
  let conv = await Conversion.init({ input, output, video, audio, showWarnings: false, tags: {} });
  if (!conv.isValid && !transcode) {                     // this codec can't go into MP4 as it is: convert now
    return normalize(blob, onProgress, signal, { transcode: true });
  }
  if (!conv.isValid) throw new Error('conversion not possible');
  if (onProgress) conv.onProgress = p => { try { onProgress(p); } catch (_) {} };
  const stop = () => conv.cancel();
  if (signal) signal.addEventListener('abort', stop, { once: true });
  try { await conv.execute(); } catch (e) { if (signal && signal.aborted) throw cancelled(); throw e; }
  finally { if (signal) signal.removeEventListener('abort', stop); }
  check(signal);
  const vOut = video.codec || vIn, aOut = aIn ? (audio.codec || aIn) : null;
  const info = nm(vOut) + (aOut ? ' + ' + nm(aOut) : ' (no audio)') + (video.codec || audio.codec ? ' · converted' + (video.codec && hw.hardwareAcceleration ? ' (GPU)' : '') : ' · remuxed');
  return { blob: new Blob([zeroTimes(output.target.buffer)], { type: 'video/mp4' }), info, vIn, aIn, vOut, aOut,
    upgrade: !transcode && (wantV || wantA) };
}

async function* packets(track) {
  const sink = new EncodedPacketSink(track);
  let p = await sink.getFirstPacket();
  while (p) { yield p; p = await sink.getNextPacket(p); }
}
// separate video + audio files -> one MP4 (no re-encoding)
export async function combine(blobs, duration, signal) {
  let v = null, a = null;
  for (const b of blobs) {
    const input = open(b);
    if (!v) v = await input.getPrimaryVideoTrack();
    if (!a) a = await input.getPrimaryAudioTrack();
  }
  if (!v) throw new Error('no video track');
  if (isFinite(duration) && duration > 0) {
    if (await v.computeDuration() < duration - 1) throw new Error('not fully buffered');
    if (a && await a.computeDuration() < duration - 1) throw new Error('not fully buffered');
  }
  const output = new Output({ format: new Mp4OutputFormat({ fastStart: 'in-memory' }), target: new BufferTarget() });
  const vs = new EncodedVideoPacketSource(v.codec); output.addVideoTrack(vs);
  const as = a ? new EncodedAudioPacketSource(a.codec) : null; if (as) output.addAudioTrack(as);
  const vc = await v.getDecoderConfig(), ac = a ? await a.getDecoderConfig() : null;
  await output.start();
  const vi = packets(v), ai = a ? packets(a) : null;
  let vn = await vi.next(), an = ai ? await ai.next() : { done: true }, vFirst = true, aFirst = true, n = 0;
  while (!vn.done || !an.done) {
    if (++n % 200 === 0) check(signal);
    if (!vn.done && (an.done || vn.value.timestamp <= an.value.timestamp)) {
      await vs.add(vn.value, vFirst ? { decoderConfig: vc } : undefined); vFirst = false; vn = await vi.next();
    } else {
      await as.add(an.value, aFirst ? { decoderConfig: ac } : undefined); aFirst = false; an = await ai.next();
    }
  }
  await output.finalize();
  return { blob: new Blob([zeroTimes(output.target.buffer)], { type: 'video/mp4' }),
    info: nm(v.codec) + (a ? ' + ' + nm(a.codec) : ' (no audio)') + ' · combined' };
}

export const duration = async blob => await open(blob).computeDuration();

// ---------------- re-encoding to H.264/AAC MP4: a chosen part, or the whole clip at a size limit ----------------
function encodeMp4(blob, opts, onProgress, signal) {
  const enc = !!(opts.video && opts.video.codec === 'avc');
  return withHw(x => encodeMp4Once(blob, enc ? Object.assign({}, opts, { video: Object.assign({}, opts.video, x) }) : opts, onProgress, signal), enc, signal);
}
async function encodeMp4Once(blob, opts, onProgress, signal) {
  check(signal);
  const input = open(blob);
  const output = new Output({ format: new Mp4OutputFormat({ fastStart: 'in-memory' }), target: new BufferTarget() });
  const conv = await Conversion.init(Object.assign({ input, output, showWarnings: false, tags: {} }, opts));
  if (!conv.isValid) throw new Error('this clip cannot be converted in this browser');
  if (onProgress) conv.onProgress = p => { try { onProgress(p); } catch (_) {} };
  const stop = () => conv.cancel();
  if (signal) signal.addEventListener('abort', stop, { once: true });
  try { await conv.execute(); } catch (e) { if (signal && signal.aborted) throw cancelled(); throw e; }
  finally { if (signal) signal.removeEventListener('abort', stop); }
  check(signal);
  return new Blob([zeroTimes(output.target.buffer)], { type: 'video/mp4' });
}
const even = n => Math.max(2, Math.round(n / 2) * 2);
async function tracksOf(blob) {
  const input = open(blob);
  const v = await input.getPrimaryVideoTrack(), a = await input.getPrimaryAudioTrack();
  if (!v) throw new Error('no video track');
  if (!(await canEncodeVideo('avc'))) throw new Error('this browser cannot make H.264 video');
  const aac = !!a && await canEncodeAudio('aac');
  let aBps = 0;
  if (a) { try { aBps = (await a.computePacketStats(120)).averageBitrate || 0; } catch (_) {} if (!(aBps > 8000)) aBps = 128000; }
  return { v, a, aac, aBps, dur: await input.computeDuration(), w: v.displayWidth, h: v.displayHeight };
}
// the part [start, end] of a clip as its own MP4, cut exactly where asked, with its sound
export async function cut(blob, start, end, onProgress, signal) {
  const t = await tracksOf(blob);
  const video = { codec: 'avc', forceTranscode: true, width: even(t.w), height: even(t.h), fit: 'fill' };
  const audio = t.a && t.a.codec !== 'aac' && t.aac ? { codec: 'aac' } : {};      // sound is kept as it is when it can be
  const out = await encodeMp4(blob, { video, audio, trim: { start: Math.max(0, start), end: Math.min(end, t.dur || end) } }, onProgress, signal);
  const aOut = t.a ? (audio.codec || t.a.codec) : null;
  return { blob: out, info: 'H.264' + (aOut ? ' + ' + nm(aOut) : ' (no audio)') + ' · ' + even(t.w) + '×' + even(t.h) };
}
// the whole clip as an MP4 of at most maxBytes: bitrate from the size budget, picture scaled down to suit it
export async function shrink(blob, maxBytes, onProgress, signal) {
  const t = await tracksOf(blob), mb = Math.round(maxBytes / 1048576 * 10) / 10;
  if (!(t.dur > 0)) throw new Error('could not read how long this clip is');
  const total = maxBytes * 8 * 0.93 / t.dur;
  // sound: kept as it is unless it would eat too much of the budget (or isn't AAC and can be converted)
  const reA = !!t.a && t.aac && (t.a.codec !== 'aac' || t.aBps > total * 0.25);
  const aBps = !t.a ? 0 : reA ? (total < 400000 ? 48000 : 96000) : t.aBps;
  let vBps = total - aBps;
  if (vBps < 90000) throw new Error('too long to fit in ' + mb + ' MB (' + Math.round(t.dur) + ' s)');
  for (let n = 0; n < 3; n++) {
    const side = vBps >= 2.5e6 ? 1080 : vBps >= 1.2e6 ? 720 : vBps >= 5e5 ? 480 : vBps >= 2.2e5 ? 360 : 240;
    const k = Math.min(1, side / Math.min(t.w, t.h)), w = even(t.w * k), h = even(t.h * k);
    const video = { codec: 'avc', forceTranscode: true, bitrate: Math.round(vBps), width: w, height: h, fit: 'fill' };
    const audio = reA ? { codec: 'aac', forceTranscode: true, bitrate: aBps } : {};
    const out = await encodeMp4(blob, { video, audio }, p => onProgress && onProgress((n + p) / (n + 1)), signal);
    if (out.size <= maxBytes) return { blob: out, info: 'H.264' + (t.a ? ' + ' + nm(reA ? 'aac' : t.a.codec) : ' (no audio)') + ' · ' + w + '×' + h + ' · fitted to ' + mb + ' MB' };
    vBps = vBps * maxBytes / out.size * 0.9;
    if (vBps < 60000) break;
  }
  throw new Error('could not get it under ' + mb + ' MB');
}

// ---------------- animated GIF ----------------
// • one palette sampled across the clip (no colour flicker), replaced at scene cuts
// • each frame stores only the rectangle that changed; unchanged pixels are transparent (= keep previous)
const TRANSP = 255;
const pause = () => new Promise(r => setTimeout(r, 0));
const sizeFor = (sw, sh, side) => {
  const s = Math.min(1, Math.sqrt((side * side * 9 / 16) / (sw * sh)));
  return [Math.max(2, Math.round(sw * s / 2) * 2), Math.max(2, Math.round(sh * s / 2) * 2)];
};
export const PRESETS = {
  std:  { maxBytes: 14.5 * 1048576, maxSec: 60,  ladder: [[540, 15], [480, 15], [420, 15], [400, 12], [340, 12], [320, 10], [260, 10], [220, 8]] },
  high: { maxBytes: 30 * 1048576,   maxSec: 90,  ladder: [[720, 20], [640, 20], [600, 15], [540, 15], [480, 15], [400, 12], [320, 10], [260, 10]] },
  max:  { maxBytes: 60 * 1048576,   maxSec: 120, ladder: [[1080, 24], [960, 24], [854, 24], [720, 24], [720, 20], [640, 15], [540, 15], [480, 12]] },
  tg:   { maxBytes: 9.6 * 1048576,  maxSec: 60,  ladder: [[720, 20], [640, 20], [540, 20], [540, 15], [480, 15], [420, 15], [400, 12], [340, 12], [320, 10], [260, 10], [220, 8], [180, 8]] }
};
export const TG_GIF_MAX = PRESETS.tg.maxBytes;
export const isGifBlob = async b => {
  if (b.type === 'image/gif') return true;
  const h = new Uint8Array(await b.slice(0, 4).arrayBuffer());
  return h[0] === 0x47 && h[1] === 0x49 && h[2] === 0x46 && h[3] === 0x38;
};
const isAnimImage = t => /^image\/(gif|webp|png|apng|avif)$/.test(t);

async function videoSource(blob) {
  const input = open(blob);
  const track = await input.getPrimaryVideoTrack();
  if (!track) throw new Error('no video track');
  if (!(await track.canDecode())) throw new Error('this browser cannot decode ' + nm(track.codec));
  const audio = await input.getPrimaryAudioTrack();
  const t0 = await track.getFirstTimestamp(), dur = Math.max(0.1, (await track.computeDuration()) - t0);
  return {
    sw: track.displayWidth, sh: track.displayHeight, dur, audio: !!audio, fps: 60,
    async *frames(ts, w, h) {
      const sink = new CanvasSink(track, { width: w, height: h, fit: 'fill', poolSize: 2 });
      for await (const wc of sink.canvasesAtTimestamps(ts.map(t => t + t0))) yield wc ? wc.canvas : null;
    }
  };
}
// existing animated images (GIF, animated WebP/PNG/AVIF), decoded by the browser
async function imageSource(blob, type) {
  if (typeof ImageDecoder === 'undefined') throw new Error('this browser cannot re-encode animated images');
  const dec = new ImageDecoder({ data: await blob.arrayBuffer(), type });
  await dec.tracks.ready;
  const n = dec.tracks.selectedTrack.frameCount;
  if (n < 2) { dec.close(); throw new Error('this picture is not animated'); }
  const starts = []; let t = 0, sw = 0, sh = 0;
  for (let i = 0; i < n; i++) {
    const { image } = await dec.decode({ frameIndex: i });
    if (!i) { sw = image.displayWidth; sh = image.displayHeight; }
    starts.push(t);
    t += (image.duration && image.duration >= 20000 ? image.duration : 100000) / 1e6;
    image.close();
  }
  const dur = Math.max(0.05, t);
  return {
    sw, sh, dur, audio: false, fps: Math.max(1, Math.round(n / dur)), close: () => dec.close(),
    async *frames(ts, w, h) {
      const c = mkCanvas(w, h), ctx = c.getContext('2d');
      let last = -1;
      for (const at of ts) {
        let k = last < 0 ? 0 : last;
        while (k + 1 < n && starts[k + 1] <= at) k++;
        if (k !== last) {
          const { image } = await dec.decode({ frameIndex: k });
          ctx.clearRect(0, 0, w, h); ctx.drawImage(image, 0, 0, w, h); image.close();
          last = k;
        }
        yield c;
      }
    }
  };
}

// only the part between start and end (seconds) of a source; frame times are relative to `start`
function subSource(src, start, end) {
  const s = Math.max(0, Math.min(start || 0, src.dur - 0.05));
  const e = Math.max(s + 0.05, Math.min(end === undefined || end === null ? src.dur : end, src.dur));
  if (s <= 0.001 && e >= src.dur - 0.001) return src;
  return Object.assign({}, src, { dur: e - s, frames: (ts, w, h) => src.frames(ts.map(t => t + s), w, h), close: src.close });
}
async function openSource(blob) {
  const fromGif = await isGifBlob(blob), type = fromGif ? 'image/gif' : blob.type;
  return { src: isAnimImage(type) ? await imageSource(blob, type) : await videoSource(blob), type, fromGif };
}
// the size/fps steps to try, best first. With a chosen size/fps (editor) the list starts there and only goes smaller.
function ladderFor(src, P, opts) {
  const { sw, sh } = src, out = [];
  let steps = P.ladder;
  if (opts.side) {
    const f0 = opts.fps || 15;
    steps = [[opts.side, f0]].concat(PRESETS.max.ladder.concat(PRESETS.tg.ladder)
      .filter(([s, f]) => s <= opts.side && f <= f0 && !(s === opts.side && f === f0))
      .sort((a, b) => b[0] * b[0] * b[1] - a[0] * a[0] * a[1]));
  } else if (opts.fps) steps = P.ladder.map(([s, f]) => [s, Math.min(f, opts.fps)]);
  for (const [side, f] of steps) {
    const st = [side, Math.min(f, src.fps)];
    const [w, h] = sizeFor(sw, sh, side);
    if (!out.some(([s2, f2]) => f2 === st[1] && sizeFor(sw, sh, s2)[0] === w && sizeFor(sw, sh, s2)[1] === h)) out.push(st);
  }
  return out;
}
export const gifDims = (sw, sh, side) => sizeFor(sw, sh, side);

export async function toGif(blob, opts = {}) {
  const P = PRESETS[opts.quality] || PRESETS.std, signal = opts.signal;
  const budget = opts.maxBytes || P.maxBytes, maxSec = opts.maxSec || P.maxSec, onProgress = opts.onProgress;
  const fromGif = await isGifBlob(blob);
  if (fromGif && blob.size <= budget && !opts.force && opts.start === undefined && opts.end === undefined) return { blob, info: 'GIF · original', unchanged: true };
  const opened = await openSource(blob), type = opened.type;
  const src = fxSource(subSource(opened.src, opts.start, opts.end), opts.fx);
  try {
    const { sw, sh, dur } = src;
    if (dur > maxSec + 0.5) throw new Error('too long for a GIF (' + Math.round(dur) + ' s, limit ' + maxSec + ' s)');
    const LADDER = ladderFor(src, P, opts);
    const est = (side, fps) => { const [w, h] = sizeFor(sw, sh, side); return w * h * dur * fps * 0.16; };
    const XS = Object.assign({ signal, keepPalette: true }, opts.exp || {});
    let k = 0;
    while (k < LADDER.length - 1 && est(...LADDER[k]) > budget) k++;
    for (; k < LADDER.length; k++) {
      const [side, fps] = LADDER[k];
      const r = await encodeGif(src, sizeFor(sw, sh, side), fps, budget,
        p => { check(signal); if (onProgress) onProgress(p, k); }, XS);
      if (r.blob) {
        const info = 'GIF · ' + r.w + '×' + r.h + ' · ' + fps + ' fps' + fxInfo(opts.fx) + (src.audio ? ' · sound dropped' : '') + (isAnimImage(type) ? ' · re-encoded' : '');
        return { blob: r.blob, info, width: r.w, height: r.h, fps, reduced: k > 0 && !!opts.side };
      }
      const need = r.projected / budget, cur = est(side, fps);
      while (k + 1 < LADDER.length - 1 && est(...LADDER[k + 1]) > cur / need) k++;
    }
    throw new Error('GIF would be larger than ' + (Math.round(budget / 1048576 * 10) / 10) + ' MB even at low quality');
  } finally { if (src.close) src.close(); }
}

// Quick size forecast for the editor: encode a few short pieces of the chosen range at the chosen settings and
// scale up (first frame = a full picture, the rest = only what changes). Typically within ±20 %.
export async function estimateGif(blob, opts = {}) {
  const P = PRESETS[opts.quality] || PRESETS.std, budget = opts.maxBytes || P.maxBytes, signal = opts.signal;
  const opened = await openSource(blob);
  try {
    const src = fxSource(subSource(opened.src, opts.start, opts.end), opts.fx), { sw, sh, dur } = src;
    const LADDER = ladderFor(src, P, opts);
    const est = (side, fps) => { const [w, h] = sizeFor(sw, sh, side); return w * h * dur * fps * 0.16; };
    let k = 0;
    if (!opts.side) while (k < LADDER.length - 1 && est(...LADDER[k]) > budget) k++;
    const HEAD = 13 + 768 + 19 + 1;
    const forecast = async (side, fps) => {
      const dims = sizeFor(sw, sh, side), N = Math.max(1, Math.round(dur * fps));
      // short range: encode it all (exact). Otherwise 4 short pieces of 4 frames each, spread over the range
      const segs = dur * fps <= 30 ? [[0, dur]] : [0.1, 0.37, 0.63, 0.9].map(f => {
        const L = 4 / fps, a = Math.max(0, Math.min(dur - L, dur * f - L / 2)); return [a, a + L]; });
      // all pieces are decoded in ONE forward pass (the decoder only jumps when a keyframe lets it skip ahead);
      // the palette and the frames then come from memory
      const heldAll = segs.map(() => []), allTs = [], owner = [];
      segs.forEach(([a, b], si) => { const n0 = Math.max(1, Math.round((b - a) * fps)); for (let i = 0; i < n0; i++) { allTs.push(a + i / fps); owner.push(si); } });
      let ix = 0;
      for await (const cv of src.frames(allTs, dims[0], dims[1])) {
        const held = heldAll[owner[ix++]], c = mkCanvas(dims[0], dims[1]);
        if (cv) c.getContext('2d').drawImage(cv, 0, 0); else if (held.length) c.getContext('2d').drawImage(held[held.length - 1], 0, 0);
        held.push(c); check(signal);
      }
      let first = 0, delta = 0, dn = 0;
      for (let si = 0; si < segs.length; si++) {
        const [a, b] = segs[si], held = heldAll[si];
        check(signal);
        if (!held.length) continue;
        const X = { stats: {}, palN: segs.length === 1 ? 10 : 4, signal };
        const mem = { sw, sh, dur: b - a, fps: src.fps, audio: false,
          async *frames(ts) { for (const t of ts) yield held[Math.max(0, Math.min(held.length - 1, Math.round(t * fps)))]; } };
        const r = await encodeGif(mem, dims, fps, Infinity, () => check(signal), X);
        if (!r.blob) continue;
        const n = Math.max(1, Math.round((b - a) * fps));
        if (segs.length === 1) return { bytes: r.blob.size, w: dims[0], h: dims[1], fps, exact: true };
        first += X.stats.first; delta += Math.max(0, r.blob.size - HEAD - X.stats.first); dn += Math.max(1, n - 1);
      }
      const f1 = first / segs.length, perFrame = dn ? delta / dn : 0;
      return { bytes: Math.round((HEAD + f1 + perFrame * (N - 1)) * 1.08), w: dims[0], h: dims[1], fps };   // pieces miss some scene cuts: lean high
    };
    let r = await forecast(...LADDER[k]);
    if (r.bytes > budget && k < LADDER.length - 1) {          // what the GIF maker would step down to
      const need = r.bytes / budget, cur = est(...LADDER[k]);
      let j = k + 1;
      while (j < LADDER.length - 1 && est(...LADDER[j]) > cur / need) j++;
      const r2 = await forecast(...LADDER[j]);
      r2.reducedFrom = { w: r.w, h: r.h, fps: r.fps, bytes: r.bytes };
      r = r2;
    }
    r.over = r.bytes > budget; r.dur = dur;
    return r;
  } finally { if (opened.src.close) opened.src.close(); }
}

// ---------------- clip studio (editor): crop, speed, boomerang, caption — for GIFs and MP4 parts ----------------
// fx = { crop: { x, y, w, h } (parts of the picture, 0–1), speed: 0.25–4, boomerang: bool, mute: bool,
//        caption: { text, pos: 'top' | 'bottom', size: 's' | 'm' | 'l' } }
const num01 = (x, d) => isFinite(+x) ? Math.max(0, Math.min(1, +x)) : d;
export function cleanFx(fx) {
  if (!fx || typeof fx !== 'object') return null;
  const out = {};
  if (fx.crop && typeof fx.crop === 'object') {
    const w = Math.max(0.05, num01(fx.crop.w, 1)), h = Math.max(0.05, num01(fx.crop.h, 1));
    if (w < 0.999 || h < 0.999) out.crop = { w, h, x: Math.min(1 - w, num01(fx.crop.x, 0)), y: Math.min(1 - h, num01(fx.crop.y, 0)) };
  }
  const sp = +fx.speed;
  if (isFinite(sp) && sp > 0 && Math.abs(sp - 1) > 0.001) out.speed = Math.max(0.25, Math.min(4, sp));
  if (fx.boomerang) out.boomerang = true;
  if (fx.mute) out.mute = true;
  const t = fx.caption && String(fx.caption.text || '').replace(/\s+/g, ' ').trim().slice(0, 140);
  if (t) out.caption = { text: t, pos: fx.caption.pos === 'top' ? 'top' : 'bottom', size: ['s', 'm', 'l'].includes(fx.caption.size) ? fx.caption.size : 'm' };
  return Object.keys(out).length ? out : null;
}
const fxInfo = fx => {
  fx = cleanFx(fx); if (!fx) return '';
  const p = [];
  if (fx.crop) p.push('cropped');
  if (fx.speed) p.push(fx.speed + '×');
  if (fx.boomerang) p.push('boomerang');
  if (fx.caption) p.push('caption');
  return p.length ? ' · ' + p.join(', ') : '';
};
export const CAPTION_K = { s: 0.075, m: 0.1, l: 0.13 };      // caption height as a part of the picture's height (editor preview too)
// white meme-style caption with a black outline, wrapped to the picture's width (at most 3 lines)
export function drawCaption(ctx, w, h, cap) {
  const text = cap && cap.text; if (!text) return;
  let size = Math.max(10, Math.round(Math.min(h * (CAPTION_K[cap.size] || CAPTION_K.m), w * 0.13)));
  const maxW = w * 0.92, words = text.split(' ');
  let lines = [];
  for (let tries = 0; tries < 8; tries++) {
    ctx.font = '900 ' + size + 'px Impact, "Arial Black", "Helvetica Neue", Arial, sans-serif';
    lines = []; let cur = '';
    for (const wd of words) { const t = cur ? cur + ' ' + wd : wd; if (ctx.measureText(t).width <= maxW || !cur) cur = t; else { lines.push(cur); cur = wd; } }
    if (cur) lines.push(cur);
    if (lines.length <= 3 && lines.every(l => ctx.measureText(l).width <= maxW)) break;
    size = Math.max(8, Math.round(size * 0.86));
  }
  lines = lines.slice(0, 3);
  const lh = size * 1.1, top = cap.pos === 'top' ? h * 0.04 : h - lines.length * lh - h * 0.05;
  ctx.save();
  ctx.textAlign = 'center'; ctx.textBaseline = 'top'; ctx.lineJoin = 'round';
  ctx.lineWidth = Math.max(2, size * 0.17); ctx.strokeStyle = '#000'; ctx.fillStyle = '#fff';
  lines.forEach((l, i) => { const y = top + i * lh + size * 0.04; ctx.strokeText(l, w / 2, y); ctx.fillText(l, w / 2, y); });
  ctx.restore();
}
// a source with the effects applied: its picture is the crop, its time runs at `speed`, a boomerang plays forward
// then backward. Backward stretches are read forward in short chunks and handed out in reverse.
export function fxSource(src, fx) {
  fx = cleanFx(fx);
  if (!fx || !(fx.crop || fx.speed || fx.boomerang || fx.caption)) return src;
  const c = fx.crop || { x: 0, y: 0, w: 1, h: 1 }, speed = fx.speed || 1, boom = !!fx.boomerang, cap = fx.caption || null;
  const base = src.dur / speed, dur = boom ? base * 2 : base;
  const at = t => { const u = boom && t > base ? 2 * base - t : t; return Math.max(0, Math.min(src.dur - 0.001, u * speed)); };
  const CHUNK = 24;
  return Object.assign({}, src, {
    sw: Math.max(2, Math.round(src.sw * c.w)), sh: Math.max(2, Math.round(src.sh * c.h)), dur,
    async *frames(ts, w, h) {
      const W = Math.max(2, Math.round(w / c.w)), H = Math.max(2, Math.round(h / c.h));   // read so the crop comes out at w×h
      const out = mkCanvas(w, h), ctx = out.getContext('2d');
      let any = false;
      const paint = cv => {
        if (cv) { ctx.clearRect(0, 0, w, h); ctx.drawImage(cv, c.x * W, c.y * H, c.w * W, c.h * H, 0, 0, w, h); if (cap) drawCaption(ctx, w, h, cap); any = true; }
        else if (!any && cap) drawCaption(ctx, w, h, cap);
        return out;
      };
      const st = ts.map(at), n = st.length;
      for (let i = 0; i < n;) {
        let j = i + 1;
        if (j < n && st[j] < st[i]) {                       // a backward stretch
          while (j < n && st[j] < st[j - 1]) j++;
          for (let a = i; a < j; a += CHUNK) {
            const part = st.slice(a, Math.min(j, a + CHUNK)).reverse(), got = [];
            for await (const cv of src.frames(part, W, H)) {
              const k = mkCanvas(W, H), g = k.getContext('2d');
              if (cv) g.drawImage(cv, 0, 0); else if (got.length) g.drawImage(got[got.length - 1], 0, 0);
              got.push(k);
            }
            for (let q = got.length - 1; q >= 0; q--) yield paint(got[q]);
          }
        } else {                                            // forward
          while (j < n && st[j] >= st[j - 1]) j++;
          for await (const cv of src.frames(st.slice(i, j), W, H)) yield paint(cv);
        }
        i = j;
      }
    }
  });
}
// the part [start, end] as an MP4 with the effects. At normal speed it is a regular conversion (sound kept unless
// muted); a speed change or a boomerang is drawn frame by frame (30 fps) and has no sound.
export async function cutFx(blob, start, end, fx, onProgress, signal) {
  fx = cleanFx(fx);
  if (!fx) return cut(blob, start, end, onProgress, signal);
  const t = await tracksOf(blob), c = fx.crop || { x: 0, y: 0, w: 1, h: 1 };
  const cw = even(t.w * c.w), ch = even(t.h * c.h);
  if (!fx.speed && !fx.boomerang) {
    const video = { codec: 'avc', forceTranscode: true, width: cw, height: ch, fit: 'fill' };
    if (fx.crop) video.crop = { left: Math.round(c.x * t.w), top: Math.round(c.y * t.h), width: Math.round(c.w * t.w), height: Math.round(c.h * t.h) };
    if (fx.caption) {
      const cv = mkCanvas(cw, ch), ctx = cv.getContext('2d');
      video.process = sample => { ctx.clearRect(0, 0, cw, ch); sample.draw(ctx, 0, 0, cw, ch); drawCaption(ctx, cw, ch, fx.caption); return cv; };
      video.processedWidth = cw; video.processedHeight = ch;
    }
    const audio = fx.mute || !t.a ? { discard: true } : t.a.codec !== 'aac' && t.aac ? { codec: 'aac' } : {};
    const out = await encodeMp4(blob, { video, audio, trim: { start: Math.max(0, start), end: Math.min(end, t.dur || end) } }, onProgress, signal);
    const aOut = t.a && !fx.mute ? (audio.codec || t.a.codec) : null;
    return { blob: out, info: 'H.264' + (aOut ? ' + ' + nm(aOut) : fx.mute && t.a ? ' (muted)' : ' (no audio)') + ' · ' + cw + '×' + ch + fxInfo(fx) };
  }
  const opened = await openSource(blob);
  const src = fxSource(subSource(opened.src, start, end), fx);
  try {
    const FPS = 30, N = Math.max(1, Math.round(src.dur * FPS)), ts = [];
    for (let i = 0; i < N; i++) ts.push(i / FPS);
    const canvas = mkCanvas(cw, ch), ctx = canvas.getContext('2d');
    const output = new Output({ format: new Mp4OutputFormat({ fastStart: 'in-memory' }), target: new BufferTarget() });
    const vs = new CanvasSource(canvas, { codec: 'avc', bitrate: QUALITY_HIGH });
    output.addVideoTrack(vs, { frameRate: FPS });
    await output.start();
    let i = 0;
    for await (const fr of src.frames(ts, cw, ch)) {
      check(signal);
      if (fr) { ctx.clearRect(0, 0, cw, ch); ctx.drawImage(fr, 0, 0); }
      await vs.add(i / FPS, 1 / FPS);
      if (onProgress && i % 5 === 0) { try { onProgress(i / N); } catch (_) {} }
      i++;
    }
    vs.close();
    await output.finalize();
    return { blob: new Blob([output.target.buffer], { type: 'video/mp4' }), info: 'H.264 (no sound: ' + (fx.boomerang ? 'boomerang' : 'speed changed') + ') · ' + cw + '×' + ch + fxInfo(fx) };
  } finally { if (opened.src.close) opened.src.close(); }
}

// basic facts about a clip (for the editor)
export async function probe(blob) {
  const { src, type } = await openSource(blob);
  try { return { w: src.sw, h: src.sh, dur: src.dur, audio: src.audio, image: isAnimImage(type) }; }
  finally { if (src.close) src.close(); }
}

async function samplePalette(src, w, h, N = 10, signal) {
  const ts = Array.from({ length: N }, (_, i) => src.dur * (i + 0.5) / N);
  const c = mkCanvas(w, h), ctx = c.getContext('2d', { willReadFrequently: true });
  const parts = [];
  for await (const cv of src.frames(ts, w, h)) {
    check(signal);
    if (!cv) continue;
    ctx.drawImage(cv, 0, 0, w, h);
    parts.push(ctx.getImageData(0, 0, w, h).data);
  }
  if (!parts.length) throw new Error('could not read video frames');
  return quantizeFast(parts);
}
// Palette from a sample of the pixels (every 4th) binned at 12-bit: measured 20–100× faster than gifenc's full
// 16-bit pass with the same or lower colour error (noisy 720p clip: 9 s → 0.1 s)
function quantizeFast(parts, stride = 4) {
  let n = 0; for (const p of parts) n += Math.floor(p.length / 4 / stride);
  const o = new Uint8Array(n * 4);
  let k = 0;
  for (const p of parts) for (let j = 0, m = Math.floor(p.length / 4 / stride); j < m; j++) {
    const q = j * stride * 4; o[k] = p[q]; o[k + 1] = p[q + 1]; o[k + 2] = p[q + 2]; o[k + 3] = 255; k += 4;
  }
  return quantize(o, 255, { format: 'rgb444' });
}
const pad256 = p => { const f = p.slice(); while (f.length < 256) f.push([0, 0, 0]); return f; };
// Colour → palette index, with one lookup table per palette that is kept for the whole clip (gifenc rebuilds it
// for every frame, which made matching colours the slowest part of GIF making)
const mappers = new WeakMap();
function mapperFor(pal) {
  let m = mappers.get(pal);
  if (m) return m;
  const n = pal.length, pr = new Int32Array(n), pg = new Int32Array(n), pb = new Int32Array(n);
  pal.forEach((c, i) => { pr[i] = c[0]; pg[i] = c[1]; pb[i] = c[2]; });
  const lut = new Int16Array(65536).fill(-1);
  m = rgba => {
    const d = new Uint32Array(rgba.buffer, rgba.byteOffset, rgba.length >> 2), len = d.length, out = new Uint8Array(len);
    for (let i = 0; i < len; i++) {
      const c = d[i], r = c & 255, g = (c >> 8) & 255, b = (c >> 16) & 255;
      const key = ((r & 0xf8) << 8) | ((g & 0xfc) << 3) | (b >> 3);
      let k = lut[key];
      if (k < 0) {
        let best = 1e9; k = 0;
        for (let j = 0; j < n; j++) {
          const dr = pr[j] - r; let dd = dr * dr; if (dd >= best) continue;
          const dg = pg[j] - g; dd += dg * dg; if (dd >= best) continue;
          const db = pb[j] - b; dd += db * db; if (dd >= best) continue;
          best = dd; k = j;
        }
        lut[key] = k;
      }
      out[i] = k;
    }
    return out;
  };
  mappers.set(pal, m);
  return m;
}
const applyPal = (rgba, pal) => mapperFor(pal)(rgba);

async function encodeGif(src, [w, h], fps, budget, onProgress, X = {}) {
  const P0 = X.palette || await samplePalette(src, w, h, X.palN || 10, X.signal);
  if (X.keepPalette) X.palette = P0;
  onProgress(0);
  const G = pad256(P0);
  const n = Math.max(1, Math.round(src.dur * fps));
  const ts = Array.from({ length: n }, (_, i) => i / fps);
  const c = mkCanvas(w, h), ctx = c.getContext('2d', { willReadFrequently: true });
  const gw = gifWriter(w, h, G);
  const px = w * h, shown = new Uint8Array(px * 3), mask = new Uint8Array(px);
  const TH = 22, CUT = 110;          // |ΔR|+|ΔG|+|ΔB|: below TH = unchanged; above CUT = a "strong" change
  const rectOn = X.rect !== false, cutMode = X.cut || 'debounce', LOSSY = X.lossy || 0;
  let pal = P0, local = null, pending = null, wrote = false, i = 0, rgba = null, lastCut = -1e9;
  // compress one frame (a w×h rectangle at x0,y0) right away, and remember what the viewer now sees
  const encode = (idx, x0, y0, bw, bh) => {
    const rgb = LOSSY ? new Uint8Array(bw * bh * 3) : null;      // true colours are only needed for lossy matching
    if (rgb) for (let y = 0, k = 0; y < bh; y++) for (let x = 0; x < bw; x++, k++) {
      const q = ((y0 + y) * w + x0 + x) * 4; rgb[k * 3] = rgba[q]; rgb[k * 3 + 1] = rgba[q + 1]; rgb[k * 3 + 2] = rgba[q + 2];
    }
    const buf = newBuf(Math.max(4096, bw * bh));
    lzw(buf, idx, rgb, pal, LOSSY);
    for (let y = 0, k = 0; y < bh; y++) for (let x = 0; x < bw; x++, k++) {
      if (idx[k] === TRANSP) continue;
      const p = (y0 + y) * w + x0 + x, col = pal[idx[k]];
      shown[p * 3] = col[0]; shown[p * 3 + 1] = col[1]; shown[p * 3 + 2] = col[2];
    }
    return buf.out();
  };
  const flush = () => {
    if (!pending) return;
    const f = pending;
    gw.frame({ data: f.data, x: f.x, y: f.y, fw: f.w, fh: f.h, pal: f.pal, delayMs: f.delay, transparent: wrote });
    wrote = true; pending = null;
  };
  for await (const cv of src.frames(ts, w, h)) {
    if (cv) { ctx.drawImage(cv, 0, 0, w, h); rgba = ctx.getImageData(0, 0, w, h).data; }
    const delay = (Math.round((i + 1) * 100 / fps) - Math.round(i * 100 / fps)) * 10;
    i++;
    if (!rgba) continue;
    if (!pending && !wrote) {                                   // first frame: the whole picture
      const idx = applyPal(rgba, P0);
      pending = { data: encode(idx, 0, 0, w, h), x: 0, y: 0, w, h, pal: null, delay };
      if (X.stats) X.stats.first = pending.data.length + 18;
    } else {
      // a pixel counts as changed only if its palette colour differs from what is on screen AND the real colour
      // moved by more than TH (otherwise palette rounding would "change" the same pixels in every frame)
      const scan = idx => {
        let changed = 0, strong = 0, x0 = w, y0 = h, x1 = -1, y1 = -1;
        for (let y = 0, p = 0; y < h; y++) {
          for (let x = 0; x < w; x++, p++) {
            const s3 = p * 3, col = pal[idx[p]];
            if (col[0] === shown[s3] && col[1] === shown[s3 + 1] && col[2] === shown[s3 + 2]) { mask[p] = 0; continue; }
            const q = p * 4;
            const d = Math.abs(rgba[q] - shown[s3]) + Math.abs(rgba[q + 1] - shown[s3 + 1]) + Math.abs(rgba[q + 2] - shown[s3 + 2]);
            if (d < TH) { mask[p] = 0; continue; }
            mask[p] = 1; changed++; if (d >= CUT) strong++;
            if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
          }
        }
        return { changed, strong, x0, y0, x1, y1 };
      };
      let idxF = applyPal(rgba, pal), sc = scan(idxF);
      if (cutMode !== 'off' && sc.strong > px * 0.45 && (cutMode === 'every' || i - lastCut > fps * 1.5)) {   // scene cut
        pal = quantizeFast([rgba], 2); local = pad256(pal); lastCut = i;
        idxF = applyPal(rgba, pal); sc = scan(idxF);
      }
      if (!sc.changed) { pending.delay += delay; }               // nothing moved: hold the previous frame longer
      else {
        let { x0, y0, x1, y1 } = sc;
        if (!rectOn) { x0 = 0; y0 = 0; x1 = w - 1; y1 = h - 1; }
        const bw = x1 - x0 + 1, bh = y1 - y0 + 1, idx = new Uint8Array(bw * bh);
        for (let y = 0, k = 0; y < bh; y++) for (let x = 0; x < bw; x++, k++) {
          const p = (y0 + y) * w + x0 + x;
          idx[k] = mask[p] ? idxF[p] : TRANSP;
        }
        const data = encode(idx, x0, y0, bw, bh);
        flush();
        pending = { data, x: x0, y: y0, w: bw, h: bh, pal: local, delay };
      }
    }
    if (onProgress) onProgress(i / n);
    if (i >= Math.max(10, n * 0.2) && i < n) {                 // watch the size: give up early if it will not fit
      const projected = (gw.length + (pending ? pending.data.length : 0)) * n / i;
      if (projected > budget * 1.1) return { projected };
    }
    if (i % 4 === 0) await pause();
  }
  if (!pending && !wrote) throw new Error('could not read video frames');
  flush();
  const bytes = gw.finish();
  if (bytes.length > budget) return { projected: bytes.length };
  return { blob: new Blob([bytes], { type: 'image/gif' }), w, h };
}

// ---------------- thumbnails ----------------
export async function thumb(blob) {
  try {
    let W, H, draw;
    if (isAnimImage(blob.type) || await isGifBlob(blob)) {
      const bmp = await createImageBitmap(blob);
      H = 164; W = Math.max(1, Math.round(bmp.width * H / bmp.height));
      draw = ctx => { ctx.drawImage(bmp, 0, 0, W, H); bmp.close && bmp.close(); };
    } else {
      const track = await open(blob).getPrimaryVideoTrack();
      if (!track || !(await track.canDecode())) return '';
      H = 164; W = Math.max(1, Math.round(track.displayWidth * H / track.displayHeight));
      const sink = new CanvasSink(track, { width: W, height: H, fit: 'fill' });
      const wc = await sink.getCanvas((await track.getFirstTimestamp()) + 0.05);
      if (!wc) return '';
      draw = ctx => ctx.drawImage(wc.canvas, 0, 0, W, H);
    }
    const c = mkCanvas(W, H); draw(c.getContext('2d'));
    return await toDataURL(await canvasJpeg(c));
  } catch (_) { return ''; }
}
