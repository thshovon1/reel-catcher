// ================= binary transport (messages are JSON: bytes travel as base64 in 8 MB pieces) =================
function b64(u8) {
  let bin = '';
  for (let i = 0; i < u8.length; i += 0x8000) bin += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000));
  return btoa(bin);
}
function unb64(s) {
  const bin = atob(s), u = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
  return u;
}
// The fallback channel is used only if the direct Blob bridge is unavailable.
const bigs = new Map(), ups = new Map(), bridges = new Map();
function sweep() {
  const now = Date.now();
  for (const [k, v] of bigs) if (now - v.t > 600000) bigs.delete(k);
  for (const [k, v] of ups) if (now - v.t > 120000) ups.delete(k);
  for (const [k, v] of bridges) if (now - v.t > 30000) bridges.delete(k);
}
function offer(src) {
  if (bigs.size >= 64) sweep();
  if (bigs.size >= 64) throw new Error('Too many active transfers. Finish one and retry.');
  const id = crypto.randomUUID();
  bigs.set(id, { src, t: Date.now() });
  return { big: id, size: src.size ?? src.length };
}
function issueBridge(tabId) {
  if (bridges.size >= 128) sweep();
  if (bridges.size >= 128) throw new Error('Too many transfers waiting for a connection.');
  const nonce = crypto.randomUUID();
  bridges.set(nonce, { tabId, t: Date.now() });
  return nonce;
}
// Different tabs can hand over chunks concurrently, and each transfer may arrive out of order.
function transferKey(msg, sender) {
  if (typeof msg.up !== 'string' || !/^[a-zA-Z0-9_-]{1,80}$/.test(msg.up)) throw new Error('Invalid transfer ID');
  return (sender.documentId || sender.tab?.id + '/' + sender.frameId) + ':' + msg.up;
}
function acceptChunk(msg, sender) {
  const key = transferKey(msg, sender);
  const off = msg.off ?? 0;
  if (!Number.isSafeInteger(off) || off < 0 || off >= MAX_FILE || typeof msg.data !== 'string'
      || !msg.data || msg.data.length > 4 * Math.ceil(CHUNK / 3)) throw new Error('Invalid transfer chunk');
  if (!ups.has(key) && ups.size >= 6) sweep();
  if (!ups.has(key) && ups.size >= 6) throw new Error('Too many uploads. Finish one and retry.');
  const u = ups.get(key) || { parts: [], size: 0 };
  const part = unb64(msg.data);
  if (!part.length || part.length > CHUNK || off + part.length > MAX_FILE || u.parts.length >= 128 ||
      u.parts.some(p => p.off < off + part.length && off < p.off + p.blob.size)) {
    ups.delete(key);
    throw new Error('Invalid or overlapping transfer chunk');
  }
  u.parts.push({ off, blob: new Blob([part]) });
  u.size += part.length;
  u.t = Date.now();
  ups.set(key, u);
}
function takeUpload(msg, sender) {
  const key = transferKey(msg, sender), u = ups.get(key);
  ups.delete(key);
  if (!u) throw new Error('Upload lost. Please retry.');
  u.parts.sort((a,b) => a.off - b.off);
  const last = u.parts.at(-1);
  if (last.off + last.blob.size !== u.size) throw new Error('Incomplete upload. Please retry.');
  return new Blob(u.parts.map(p => p.blob), { type: msg.mime || 'video/mp4' });
}
async function piece(id, off, len) {
  if (!Number.isSafeInteger(off) || off < 0 || !Number.isSafeInteger(len) || len < 1 || len > CHUNK) throw new Error('invalid transfer range');
  const b = bigs.get(id); if (!b) throw new Error('transfer expired');
  b.t = Date.now();
  const end = Math.min(off + len, b.src.size !== undefined ? b.src.size : b.src.length);
  const u8 = b.src instanceof Blob ? new Uint8Array(await b.src.slice(off, end).arrayBuffer()) : b.src.subarray(off, end);
  return b64(u8);
}

// ================= cancellable downloads =================
const jobCtl = new Map(), dead = new Set();
function ctlFor(job) {
  const c = new AbortController();
  if (job) { if (dead.has(job)) c.abort(); if (!jobCtl.has(job)) jobCtl.set(job, new Set()); jobCtl.get(job).add(c); }
  return c;
}
function release(job, c) { const s = job && jobCtl.get(job); if (s) { s.delete(c); if (!s.size) jobCtl.delete(job); } }
function abortJob(job) {
  dead.add(job); if (dead.size > 500) dead.delete(dead.values().next().value);
  const s = jobCtl.get(job); if (s) s.forEach(c => c.abort());
  jobCtl.delete(job);
}
async function download(url, { range, limit = MAX_FILE, timeout = 180000, job, onProgress } = {}) {
  const ctl = ctlFor(job), to = setTimeout(() => ctl.abort('timeout'), timeout);
  try {
    const h = {};
    if (range) h.Range = 'bytes=' + range.off + '-' + (range.off + range.len - 1);
    const r = await fetch(url, { credentials: 'omit', signal: ctl.signal, headers: h });
    if (!r.ok && r.status !== 206) return { ok: false, status: r.status, reason: 'HTTP ' + r.status };
    const len = +r.headers.get('content-length') || 0;
    if (len > limit) { ctl.abort(); return { ok: false, reason: 'file too large (' + Math.round(len / MB) + ' MB, limit ' + Math.round(limit / MB) + ' MB)' }; }
    // the file is collected as a Blob (the browser may keep it on disk), never as one big array in memory
    let blob;
    if (r.body) {
      const rd = r.body.getReader(), done8 = []; let parts = [], held = 0, got = 0, last = 0;
      for (;;) {
        const { done, value } = await rd.read();
        if (done) break;
        parts.push(value); got += value.length; held += value.length;
        if (got > limit) { ctl.abort(); return { ok: false, reason: 'file too large (limit ' + Math.round(limit / MB) + ' MB)' }; }
        if (held >= CHUNK) { done8.push(new Blob(parts)); parts = []; held = 0; }
        if (onProgress && len && Date.now() - last > 250) { last = Date.now(); try { onProgress(Math.min(1, got / len)); } catch (_) {} }
      }
      if (parts.length) done8.push(new Blob(parts));
      blob = done8.length === 1 ? done8[0] : new Blob(done8);
    } else blob = await r.blob();
    if (blob.size > limit) return { ok: false, reason: 'file too large (limit ' + Math.round(limit / MB) + ' MB)' };
    return { ok: true, blob, size: blob.size, head: new Uint8Array(await blob.slice(0, 16).arrayBuffer()) };
  } catch (e) {
    if (job && dead.has(job)) return { ok: false, reason: 'Cancelled' };
    return { ok: false, reason: ctl.signal.aborted ? 'timed out' : String(e && e.message || e) };
  } finally { clearTimeout(to); release(job, ctl); }
}

const looksLikeVideo = u => u && u.length > 12 && (
  /^(ftyp|styp|moov|mdat|free|wide)$/.test(String.fromCharCode(u[4], u[5], u[6], u[7])) ||
  (u[0] === 0x1A && u[1] === 0x45 && u[2] === 0xDF && u[3] === 0xA3));
