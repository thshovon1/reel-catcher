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
// Whole files wait for a free place (Settings: at most N at once, and N per site). Pieces of a stream and small pictures do not:
// their callers already limit themselves.
const lanes = { all: 0, hosts: new Map(), queue: [] };
const hostOf = u => { try { return new URL(u).hostname; } catch (_) { return ''; } };
function nextLane() {
  for (let i = 0; i < lanes.queue.length; i++) {
    const w = lanes.queue[i], n = lanes.hosts.get(w.host) || 0;
    if (lanes.all >= w.max) return;
    if (n >= w.perHost) continue;
    lanes.queue.splice(i--, 1); lanes.all++; lanes.hosts.set(w.host, n + 1); w.go();
  }
}
async function takeLane(host, signal) {
  const S = await settings(), lim = (v, d, m) => Math.max(1, Math.min(m, Math.round(+v) || d));
  await new Promise((go, no) => {
    const w = { host, max: lim(S.dlGlobal, 4, 8), perHost: lim(S.dlHost, 2, 6), go: () => { signal.removeEventListener('abort', off); go(); } };
    const off = () => { const i = lanes.queue.indexOf(w); if (i >= 0) { lanes.queue.splice(i, 1); no(new DOMException('stopped', 'AbortError')); } };
    if (signal.aborted) return no(new DOMException('stopped', 'AbortError'));
    signal.addEventListener('abort', off, { once: true }); lanes.queue.push(w); nextLane();
  });
  let held = true;
  return () => { if (!held) return; held = false; lanes.all--; const n = lanes.hosts.get(host) - 1; n ? lanes.hosts.set(host, n) : lanes.hosts.delete(host); nextLane(); };
}
// what is being downloaded now, for the popup: site, bytes, speed. Never an address or a title.
const transfers = new Map();
const PAUSE_MAX = 10 * 60000;
function transferList(priv) { return [...transfers.values()].filter(t => !t.incog === !priv).map(({ id, host, state, got, len, speed, eta, tries, resumed }) => ({ id, host, state, got, len, speed, eta, tries, resumed })); }
function transferOp(id, op, priv) {
  const t = transfers.get(id); if (!t || !t.incog !== !priv) return false;
  if (op === 'pause' && !t.paused) { t.paused = true; t.state = 'paused'; t.stop?.('pause'); }
  if (op === 'resume' && t.paused) { t.paused = false; t.state = 'waiting'; t.wake?.(); }
  if (op === 'cancel') { if (t.job) cancelJob(t.job); else t.ctl.abort(); }
  return true;
}
const strongTag = h => { const e = h.get('etag'); return e && !/^W\//.test(e) ? e : h.get('last-modified') || ''; };
const retryable = s => s === 408 || s === 425 || s === 429 || s >= 500 && s !== 501 && s !== 505;
// One file. A cut connection continues where it stopped, but only if the server proves it is still the same file
// (same validator, same total, exactly the asked position); otherwise it starts again. The length is checked at the end.
async function download(url, { range, limit = MAX_FILE, timeout = 180000, job, incog, onProgress } = {}) {
  const ctl = ctlFor(job), signal = ctl.signal, whole = !range && timeout >= 60000, stall = Math.min(timeout, 30000);
  const t = { id: crypto.randomUUID().slice(0, 8), job, incog: !!incog, host: hostOf(url), state: 'waiting', got: 0, len: 0, speed: 0, eta: 0, tries: 0, resumed: 0, paused: false, ctl };
  const big = () => ({ ok: false, reason: 'file too large (limit ' + Math.round(limit / MB) + ' MB)' });
  const sleep = ms => new Promise((ok, no) => { const id = setTimeout(done, ms); function done() { clearTimeout(id); signal.removeEventListener('abort', bad); ok(); } function bad() { clearTimeout(id); no(new DOMException('stopped', 'AbortError')); } signal.addEventListener('abort', bad, { once: true }); });
  let done8 = [], parts = [], held = 0, tag = '', free = null, last = 0, mark = [];
  const reset = () => { done8 = []; parts = []; held = 0; t.got = 0; tag = ''; };
  const total = Date.now(), CAP = whole ? 60 * 60000 : timeout;
  if (whole) transfers.set(t.id, t);
  try {
    const S = whole ? await settings() : {}, most = whole ? Math.max(0, Math.min(8, S.dlRetries === undefined ? 3 : Math.round(+S.dlRetries) || 0)) : 0;
    for (;;) {
      if (t.paused) {                              // pausing gives the place to the next file and keeps what was received
        free?.(); free = null; const beat = setInterval(() => chrome.runtime.getPlatformInfo?.(() => {}), 20000), end = setTimeout(() => ctl.abort(), PAUSE_MAX);
        try { await new Promise((ok, no) => { t.wake = ok; signal.addEventListener('abort', () => no(new DOMException('stopped', 'AbortError')), { once: true }); }); } finally { clearInterval(beat); clearTimeout(end); }
      }
      if (whole && !free) { t.state = 'waiting'; free = await takeLane(t.host, signal); if (t.paused) continue; }
      signal.throwIfAborted();
      const one = new AbortController(), stop = why => one.abort(why), out = () => stop('cancel'); signal.addEventListener('abort', out, { once: true }); t.stop = stop;
      let to = setTimeout(() => stop('timeout'), stall), why = '', wait = 0;
      const beat = () => { clearTimeout(to); to = setTimeout(() => stop('timeout'), stall); };
      try {
        const h = {}, from = t.got;
        if (range) h.Range = 'bytes=' + range.off + '-' + (range.off + range.len - 1);
        else if (from && tag) { h.Range = 'bytes=' + from + '-'; h['If-Range'] = tag; }
        t.state = 'running';
        const r = await fetch(url, { credentials: 'omit', signal: one.signal, headers: h });
        beat();
        if (from && !range) {
          const cr = /^bytes (\d+)-(\d+)\/(\d+)$/.exec(r.headers.get('content-range') || '');
          if (r.status === 206 && cr && +cr[1] === from && +cr[3] === t.len && strongTag(r.headers) === tag) t.resumed++;
          else if (r.status === 200) reset();
          else if (r.ok || r.status === 416) { reset(); one.abort('changed'); throw new Error('changed'); }
        }
        if (!r.ok && r.status !== 206) {
          if (!retryable(r.status)) return { ok: false, status: r.status, reason: 'HTTP ' + r.status };
          wait = Math.min(15000, (+r.headers.get('retry-after') || 0) * 1000); const e = new Error('HTTP ' + r.status); e.status = r.status; throw e;
        }
        if (!t.got) {
          t.len = +r.headers.get('content-length') || 0; if (r.headers.get('content-encoding')) t.len = 0;
          if (t.len > limit) { stop('cancel'); return { ok: false, reason: 'file too large (' + Math.round(t.len / MB) + ' MB, limit ' + Math.round(limit / MB) + ' MB)' }; }
          tag = whole && t.len && r.headers.get('accept-ranges') !== 'none' ? strongTag(r.headers) : '';
        }
        // the file is collected as a Blob (the browser may keep it on disk), never as one big array in memory
        if (r.body) {
          const rd = r.body.getReader(); mark = [[Date.now(), t.got]];
          for (;;) {
            const { done, value } = await rd.read();
            if (done) break;
            beat(); parts.push(value); t.got += value.length; held += value.length;
            if (t.got > limit) { stop('cancel'); return big(); }
            if (Date.now() - total > CAP) { stop('cancel'); return { ok: false, reason: 'timed out' }; }
            if (held >= CHUNK) { done8.push(new Blob(parts)); parts = []; held = 0; }
            const now = Date.now();
            if (now - last > 250) {
              last = now; mark.push([now, t.got]); if (mark.length > 12) mark.shift();
              const [t0, g0] = mark[0]; t.speed = now > t0 ? Math.round((t.got - g0) / (now - t0) * 1000) : 0; t.eta = t.speed && t.len ? Math.max(0, Math.round((t.len - t.got) / t.speed)) : 0;
              if (onProgress && t.len) try { onProgress(Math.min(1, t.got / t.len), t); } catch (_) {}
            }
          }
        } else { const b = await r.blob(); done8.push(b); t.got += b.size; }
        if (t.len && t.got < t.len) throw new Error('the connection was cut');
        if (parts.length) { done8.push(new Blob(parts)); parts = []; held = 0; }
        const blob = done8.length === 1 ? done8[0] : new Blob(done8);
        if (blob.size > limit) return big();
        return { ok: true, blob, size: blob.size, head: new Uint8Array(await blob.slice(0, 16).arrayBuffer()), tries: t.tries, resumed: t.resumed };
      } catch (e) {
        if (signal.aborted) throw e;
        if (one.signal.reason === 'pause') continue;
        why = one.signal.reason === 'timeout' ? 'timed out' : String(e && e.message || e);
        if (!tag) reset();                         // no proof the file stays the same: never join two halves
        if (t.tries >= most) return Object.assign({ ok: false, reason: why }, e.status ? { status: e.status } : {});
      } finally { clearTimeout(to); signal.removeEventListener('abort', out); t.stop = null; }
      t.tries++; t.state = 'retrying'; t.speed = t.eta = 0; free?.(); free = null;
      await sleep(Math.max(wait, Math.min(8000, 400 * 2 ** (t.tries - 1)) * (.75 + Math.random() / 2)));
    }
  } catch (e) {
    return { ok: false, reason: 'Cancelled' };
  } finally { free?.(); transfers.delete(t.id); release(job, ctl); }
}
const rateText = t => (t.speed ? ' · ' + F.size(t.speed) + '/s' : '') + (t.eta > 1 ? ' · ' + (t.eta > 90 ? Math.round(t.eta / 60) + ' min' : t.eta + ' s') + ' left' : '');

const looksLikeVideo = u => u && u.length > 12 && (
  /^(ftyp|styp|moov|mdat|free|wide)$/.test(String.fromCharCode(u[4], u[5], u[6], u[7])) ||
  (u[0] === 0x1A && u[1] === 0x45 && u[2] === 0xDF && u[3] === 0xA3));
