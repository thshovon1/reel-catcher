// Reel Catcher processing worker (runs inside the extension's offscreen document, never on a website):
// conversion to standard MP4, GIF making, Telegram fitting and thumbnails.
import { normalize, toGif, thumb, isGifBlob, TG_GIF_MAX, estimateGif, probe, cut, cutFx, cleanFx, shrink } from './core.js';
importScripts('idb.js');
const DB = self.ClipDB;
const QNAME = { std: 'chat size', high: 'high quality', max: 'max quality', tg: 'Telegram-ready' };
const ctl = new Map();                       // job -> AbortController
const isCancel = e => e && (e.cancelled || e.message === 'Cancelled' || e.name === 'AbortError');

async function processClip(blob, o, signal, prog, T) {
  if (o.isImage) {                           // GIF / animated WebP-PNG-AVIF picture
    const gif = await isGifBlob(blob);
    if (gif && !(o.tgMode && blob.size > TG_GIF_MAX)) return { blob, info: 'GIF · original', kind: 'gif' };
    const q = o.tgMode ? 'tg' : o.gifQ;
    prog(gif ? '🎞 Fitting GIF for Telegram' : '🎞 Converting to GIF', 0.3);
    const g = await T('gif', () => toGif(gif ? new Blob([blob], { type: 'image/gif' }) : blob, { quality: q, signal, force: true,
      onProgress: p => prog(gif ? '🎞 Fitting GIF for Telegram' : '🎞 Converting to GIF', 0.3 + p * 0.65) }));
    return { blob: g.blob, info: g.info + ' · ' + QNAME[q], kind: 'gif' };
  }
  // what is it? (reads only the file's header)
  let facts = null;
  try { facts = await T('probe', () => probe(blob)); } catch (e) { if (isCancel(e) || signal.aborted) throw e; }
  if (!facts && isFinite(o.expectDur) && o.expectDur > 0) {     // can't read it: maybe only part of the file
    throw new Error('the downloaded file could not be read');
  }
  if (facts && isFinite(o.expectDur) && o.expectDur > 0 && Math.abs(facts.dur - o.expectDur) > 1.5) {
    const e = new Error('the downloaded file is a different clip (' + facts.dur.toFixed(1) + ' s, the player shows ' + o.expectDur.toFixed(1) + ' s)');
    e.mismatch = true; throw e;
  }
  let n = null;
  const norm = async () => {                 // quick re-pack into MP4; any slow re-encoding happens later
    if (n) return n;
    try { prog('🔧 Packing', 0.5); n = await T('remux', () => normalize(blob, p => prog('🔧 Packing', 0.5 + p * 0.45), signal, { transcode: false })); }
    catch (e) { if (isCancel(e) || signal.aborted) throw e; n = { blob, info: 'original format' }; }
    return n;
  };
  const dur = facts ? facts.dur : (isFinite(o.srcDuration) && o.srcDuration > 0 ? o.srcDuration : null);
  let gifish = o.gifish || o.forceGif;
  if (!gifish && !o.asVideo && facts && !facts.audio && (dur === null || dur <= 30)) gifish = true;   // silent short loop = GIF-style clip
  const video = () => ({ blob: n.blob, info: n.info, kind: 'video', upgrade: !!n.upgrade });
  if (!gifish) { await norm(); return video(); }
  const gq = o.tgMode ? 'tg' : o.gifQ;
  const make = src => T('gif', () => toGif(src, { quality: gq, signal, onProgress: (p, step) => prog('🎞 Making GIF' + (step ? ' (smaller)' : ''), 0.5 + p * 0.45) }));
  const ok = g => ({ blob: g.blob, info: g.info + ' · ' + (QNAME[gq] || QNAME.std), kind: 'gif' });
  if (o.forceGif) {                          // "Copy as GIF": a GIF, or the video plus the reason it couldn't be one
    prog('🎞 Making GIF', 0.5);
    let why = '';
    try { return ok(await make(blob)); } catch (e) { if (isCancel(e) || signal.aborted) throw e; why = e.message || String(e); }
    await norm();
    if (!/too long|larger than/.test(why) && n.blob !== blob) {
      try { return ok(await make(n.blob)); } catch (e) { if (isCancel(e) || signal.aborted) throw e; why = e.message || String(e); }
    }
    return Object.assign(video(), { note: why, notGif: true });
  }
  if (o.gifFmt !== 'mp4' || o.tgMode) {
    prog('🎞 Making GIF', 0.5);
    let why = '';
    try { return ok(await make(blob)); } catch (e) { if (isCancel(e) || signal.aborted) throw e; why = e.message || String(e); }
    if (!/too long|larger than/.test(why)) {
      await norm();
      if (n.blob !== blob) { try { return ok(await make(n.blob)); } catch (e) { if (isCancel(e) || signal.aborted) throw e; why = e.message || String(e); } }
    }
    await norm();
    return { blob: n.blob, info: n.info + ' · kept as MP4 (' + why + ')', kind: 'gif', note: why, upgrade: !!n.upgrade };
  }
  await norm();
  return { blob: n.blob, info: n.info + ' · MP4 loop', kind: 'gif', upgrade: !!n.upgrade };
}

// editor / "Copy as GIF" settings → GIF maker options. limit: 'tg' | '15' | '30' | 'none'; side/fps: 0 = automatic
const LIMITS = { tg: ['tg', TG_GIF_MAX], 15: ['std', 14.5 * 1048576], 30: ['high', 30 * 1048576], none: ['max', 100 * 1048576] };
function gifOpts(o, signal) {
  const [quality, maxBytes] = LIMITS[o.limit] || [o.quality || 'std', 0];
  const r = { quality, signal, force: true, maxSec: o.maxSec || (LIMITS[o.limit] ? 60 : 0) };
  if (maxBytes) r.maxBytes = maxBytes;
  if (o.start !== undefined) { r.start = +o.start; r.end = +o.end; }
  if (+o.side) r.side = +o.side;
  if (+o.fps) r.fps = +o.fps;
  const fx = cleanFx(o.fx); if (fx) r.fx = fx;      // clip studio: crop, speed, boomerang, caption
  return r;
}
async function gifFrom(blob, o, signal, prog) {
  const opts = gifOpts(o, signal);
  opts.onProgress = (p, step) => prog(p, step);
  const g = await toGif(blob, opts);
  const lim = LIMITS[o.limit];
  return Object.assign(g, { info: g.info + (o.start !== undefined ? ' · ' + (+o.end - +o.start).toFixed(1) + ' s part' : '') + (lim ? '' : ' · ' + (QNAME[opts.quality] || QNAME.std)) });
}

self.onmessage = async ev => {
  const m = ev.data || {};
  if (m.op === 'cancel') { const c = ctl.get(m.job); if (c) c.abort(); return; }
  const c = new AbortController(); ctl.set(m.job, c);
  let last = 0;
  const prog = (text, p) => {
    if (c.signal.aborted) { const e = new Error('Cancelled'); e.cancelled = true; throw e; }
    const t = Date.now(); if (t - last < 200) return; last = t;
    postMessage({ type: 'progress', job: m.job, text, p });
  };
  const times = {};
  const T = async (k, f) => { const t0 = performance.now(); try { return await f(); } finally { times[k] = (times[k] || 0) + Math.round(performance.now() - t0); } };
  try {
    let out;
    if (m.op === 'ping') { postMessage({ type: 'pong', job: m.job }); return; }
    if (m.op === 'process') {
      const blob = await T('read', () => DB.workGet(m.inKey));
      if (!blob) throw new Error('the copied file went missing — try again');
      out = await processClip(blob, m.opts || {}, c.signal, prog, T);
      out.thumb = m.opts && m.opts.hasThumb ? '' : await T('thumb', () => thumb(out.blob));
    } else if (m.op === 'upgrade') {         // after the copy is saved: re-encode to H.264/AAC for chat apps
      const blob = await DB.getData(m.id);
      if (!blob) throw new Error('clip not found');
      const r = await T('transcode', () => normalize(blob, p => prog('Converting to H.264', p), c.signal, { transcode: true }));
      out = { blob: r.blob, info: r.info, kind: 'video' };
    } else if (m.op === 'fit') {             // paste-time Telegram fitting of a stored clip
      const blob = await DB.getData(m.id);
      if (!blob) throw new Error('clip not found');
      const g = await toGif(blob, { quality: 'tg', signal: c.signal, force: !(await isGifBlob(blob)) || blob.size > TG_GIF_MAX,
        onProgress: p => prog('Making it Telegram-ready', p) });
      out = { blob: g.blob, info: g.info, kind: 'gif' };
    } else if (m.op === 'gif') {             // GIF from a stored clip: whole, or a chosen part with chosen settings (editor)
      const blob = m.inKey ? await DB.workGet(m.inKey) : await DB.getData(m.id);
      if (!blob) throw new Error('that clip is gone (it may have expired)');
      const g = await gifFrom(blob, m.opts || {}, c.signal, p => prog('🎞 Making GIF', p));
      out = { blob: g.blob, info: g.info, kind: 'gif', note: g.reduced ? 'made smaller to fit the size limit' : '' };
      out.thumb = await thumb(out.blob);
    } else if (m.op === 'cut') {             // editor: the chosen part as a video, with its sound
      const blob = m.inKey ? await DB.workGet(m.inKey) : await DB.getData(m.id);
      if (!blob) throw new Error('that clip is gone (it may have expired)');
      const fx = cleanFx(m.fx);
      const r = await T('cut', () => fx ? cutFx(blob, +m.start, +m.end, fx, p => prog('✂ Making the part', p), c.signal)
        : cut(blob, +m.start, +m.end, p => prog('✂ Cutting the part', p), c.signal));
      out = { blob: r.blob, info: r.info + ' · ' + (m.end - m.start).toFixed(1) + ' s part', kind: 'video' };
      out.thumb = await thumb(out.blob);
    } else if (m.op === 'fitSize') {         // paste-time: a copy small enough for the site's upload limit
      const blob = await DB.getData(m.id);
      if (!blob) throw new Error('clip not found');
      const label = 'Shrinking it to fit ' + m.mb + ' MB';
      if (await isGifBlob(blob)) {
        const g = await toGif(blob, { quality: 'std', maxBytes: m.maxBytes, maxSec: 120, signal: c.signal, force: true, onProgress: p => prog(label, p) });
        out = { blob: g.blob, info: g.info, kind: 'gif' };
      } else {
        const r = await T('shrink', () => shrink(blob, m.maxBytes, p => prog(label, p), c.signal));
        out = { blob: r.blob, info: r.info, kind: 'video' };
      }
    } else if (m.op === 'estimate') {        // editor: how big will it be?
      const blob = m.blob || await DB.getData(m.id);
      if (!blob) throw new Error('that clip is gone');
      const r = await estimateGif(blob, gifOpts(m.opts || {}, c.signal));
      postMessage({ type: 'estimate', job: m.job, ok: true, r });
      return;
    } else if (m.op === 'probe') {
      const blob = m.blob || await DB.getData(m.id);
      if (!blob) throw new Error('that clip is gone');
      postMessage({ type: 'probe', job: m.job, ok: true, r: await probe(blob) });
      return;
    } else throw new Error('unknown job');
    await T('write', () => DB.workPut(m.outKey, out.blob));
    postMessage({ type: 'done', job: m.job, ok: true, outKey: m.outKey, kind: out.kind, mime: out.blob.type || 'video/mp4',
      size: out.blob.size, info: out.info, note: out.note || '', thumb: out.thumb || '', upgrade: !!out.upgrade, times });
  } catch (e) {
    postMessage({ type: m.op === 'estimate' || m.op === 'probe' ? m.op : 'done', job: m.job, ok: false, mismatch: !!(e && e.mismatch),
      cancelled: isCancel(e) || c.signal.aborted, reason: String(e && e.message || e), times });
  } finally { ctl.delete(m.job); if (m.inKey && (m.op === 'process' || m.op === 'gif' || m.op === 'cut')) DB.workDel([m.inKey]).catch(() => {}); }
};
