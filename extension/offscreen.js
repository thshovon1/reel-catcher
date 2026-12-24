// Hidden extension page that hosts the processing worker (so conversions never run on a website's page).
// It also measures stored clips (length, picture size) for the badges in the popup and the Alt+G picker.
// Metadata-only probes need no codec worker.
// Jobs run in a small pool: at most `workers` at once (Eco 1 · Balanced 2 · Performance 3), the rest wait in line.
// A paste or click may use one extra slot, so a long batch never holds it up. Very large files run alone.
const pool = [], waiting = [];
const HEAVY = 100e6;
let limit = 1;
const forward = data => chrome.runtime.sendMessage({ type: 'proc', data }).catch(() => {});
function release(slot) {
  clearTimeout(slot.timer);
  slot.worker.terminate();
  if (pool.includes(slot)) pool.splice(pool.indexOf(slot), 1);
}
function spawn() {
  const worker = new Worker('worker.js'), slot = { worker, job: null, timer: 0 };
  pool.push(slot);
  worker.onmessage = ({ data }) => {
    if (!pool.includes(slot)) return;
    if (data.type !== 'progress' && slot.job && data.job === slot.job.job) {
      slot.job = null;
      // its decoder and picture memory goes back after half a minute, or at once when the work was cancelled and none is waiting
      if (data.cancelled && !waiting.length) release(slot); else slot.timer = setTimeout(() => release(slot), 30000);
    }
    forward(data);
    next();
  };
  worker.onerror = worker.onmessageerror = () => {
    if (!pool.includes(slot)) return;
    const { job } = slot;
    release(slot);
    if (job) forward({ type: 'done', job: job.job, ok: false, reason: 'The converter stopped. Please retry.' });
    next();
  };
  return slot;
}
function next() {
  while (waiting.length) {
    const busy = pool.filter(s => s.job), at = Math.max(0, waiting.findIndex(t => t.urgent)), task = waiting[at];
    const room = limit + (task.urgent ? 1 : 0);
    if (busy.length >= room || busy.length && !task.urgent && (task.heavy > HEAVY || busy.some(s => s.job.heavy > HEAVY))) return;
    waiting.splice(at, 1);
    const slot = pool.find(s => !s.job) || spawn();
    clearTimeout(slot.timer);
    slot.job = task;
    slot.worker.postMessage(task);
  }
}
chrome.runtime.onMessage.addListener((msg, _s, send) => {
  if (msg.target !== 'offscreen') return;
  if (msg.probe) { probe(msg.probe).then(send, e => send({ ok: false, reason: String(e && e.message || e) })); return true; }
  if (msg.running) return void send({ jobs: pool.map(s => s.job).concat(waiting).filter(Boolean).map(t => t.job) });
  const task = msg.payload;
  if (task.op === 'cancel') {
    const at = waiting.findIndex(t => t.job === task.job);
    if (at >= 0) { waiting.splice(at, 1); forward({ type: 'done', job: task.job, ok: false, cancelled: true, reason: 'Cancelled' }); }
    else pool.find(s => s.job && s.job.job === task.job)?.worker.postMessage(task);
  } else {
    if (task.workers) limit = Math.max(1, Math.min(4, task.workers));
    waiting.push(task);
    next();
    if (waiting.includes(task)) forward({ type: 'progress', job: task.job, text: 'Waiting for a free slot', p: 0 });
  }
  send({ ok: true });
});

// GIF: size from the header, length = sum of the frame delays (0 or 1 hundredth is shown as 10 by browsers)
function gifInfo(u8) {
  if (u8[0] !== 0x47 || u8[1] !== 0x49 || u8[2] !== 0x46) return null;
  const w = u8[6] | u8[7] << 8, h = u8[8] | u8[9] << 8;
  let p = 13, dur = 0, frames = 0, delay = 0;
  if (u8[10] & 0x80) p += 3 * (1 << ((u8[10] & 7) + 1));
  const skip = () => { while (p < u8.length) { const n = u8[p++]; if (!n) break; p += n; } };
  while (p < u8.length) {
    const b = u8[p++];
    if (b === 0x3B) break;
    if (b === 0x21) {
      const label = u8[p++];
      if (label === 0xF9 && u8[p] >= 4) delay = u8[p + 2] | u8[p + 3] << 8;
      skip();
    } else if (b === 0x2C) {
      const pf = u8[p + 8]; p += 9;
      if (pf & 0x80) p += 3 * (1 << ((pf & 7) + 1));
      p++; skip();
      frames++; dur += delay <= 1 ? 10 : delay; delay = 0;
    } else break;
  }
  return { ok: true, w, h, dur: dur / 100, frames };
}
const until = (el, ok, bad, ms) => new Promise((res, rej) => {
  const t = setTimeout(() => { done(); rej(new Error('timed out')); }, ms);
  const y = () => { done(); res(); }, n = () => { done(); rej(new Error('the browser cannot read this file')); };
  const done = () => { clearTimeout(t); el.removeEventListener(ok, y); if (bad) el.removeEventListener(bad, n); };
  el.addEventListener(ok, y); if (bad) el.addEventListener(bad, n);
});
// the moving preview of the Alt+G picker: N frames side by side in one small JPEG (a "strip")
const STRIP_N = 8, STRIP_H = 128;
function stripCanvas(w, h) {
  const fw = Math.max(40, Math.min(240, Math.round(STRIP_H * (w / h || 1))));
  const cv = document.createElement('canvas'); cv.width = fw * STRIP_N; cv.height = STRIP_H;
  return { cv, ctx: cv.getContext('2d', { willReadFrequently: true }), fw };
}
function stripOut(cv) {
  for (const q of [0.62, 0.45, 0.3]) { const u = cv.toDataURL('image/jpeg', q); if (u.length < 300000) return u; }
  return '';
}
async function gifStrip(data, w, h) {
  if (typeof ImageDecoder === 'undefined') return '';
  const dec = new ImageDecoder({ data, type: 'image/gif' });
  try {
    await dec.tracks.ready;
    const n = dec.tracks.selectedTrack.frameCount;
    if (n < 2) return '';
    const { cv, ctx, fw } = stripCanvas(w, h);
    for (let i = 0; i < STRIP_N; i++) {
      const { image } = await dec.decode({ frameIndex: Math.min(n - 1, Math.floor((i + 0.5) * n / STRIP_N)) });
      try { await FrameReader.still(image, ctx, i * fw, 0, fw, STRIP_H); } finally { image.close(); }
    }
    return stripOut(cv);
  } finally { dec.close(); }
}
async function videoStrip(v) {
  const d = v.duration;
  if (!(d > 0.3) || !v.videoWidth) return '';
  const { cv, ctx, fw } = stripCanvas(v.videoWidth, v.videoHeight);
  for (let i = 0; i < STRIP_N; i++) {
    v.currentTime = Math.min(d - 0.05, d * (i + 0.5) / STRIP_N);
    await until(v, 'seeked', 'error', 5000);
    await FrameReader.still(v, ctx, i * fw, 0, fw, STRIP_H);
  }
  return stripOut(cv);
}
async function probe(id) {
  const [m, blob] = await Promise.all([ClipDB.getMeta(id), ClipDB.getData(id)]);
  if (!blob) return { ok: false, reason: 'no file' };
  const mime = blob.type || (m && m.mime) || '';
  if (/gif/.test(mime)) {
    const data = new Uint8Array(await blob.arrayBuffer());
    const g = gifInfo(data);
    if (!g) return { ok: false, reason: 'not a GIF' };
    try { g.strip = await gifStrip(data, g.w, g.h); g.n = STRIP_N; } catch (_) {}
    return g;
  }
  if (/^image\//.test(mime)) { const b = await createImageBitmap(blob); const r = { ok: true, dur: 0, w: b.width, h: b.height }; b.close(); return r; }
  const url = URL.createObjectURL(blob), v = document.createElement('video');
  v.muted = true; v.preload = 'auto';
  try {
    v.src = url;
    await until(v, 'loadedmetadata', 'error', 15000);
    let d = v.duration;
    if (!isFinite(d)) {                            // a WebM without a length in its header: jump to the end to learn it
      v.currentTime = 1e9;
      await until(v, 'durationchange', null, 4000).catch(() => {});
      d = v.duration;
    }
    const r = { ok: true, dur: isFinite(d) ? d : 0, w: v.videoWidth, h: v.videoHeight };
    try { r.strip = await videoStrip(v); r.n = STRIP_N; } catch (_) {}
    return r;
  } finally { v.removeAttribute('src'); v.load(); URL.revokeObjectURL(url); }
}
