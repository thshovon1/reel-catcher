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
// A site that said "later" (429, 503) gets no new file until then.
const lanes = { all: 0, hosts: new Map(), queue: [], hold: new Map() };
const hostOf = u => { try { return new URL(u).hostname; } catch (_) { return ''; } };
function nextLane() {
  for (let i = 0; i < lanes.queue.length; i++) {
    const w = lanes.queue[i], n = lanes.hosts.get(w.host) || 0;
    if (lanes.all >= w.max) return;
    if (n >= w.perHost || (lanes.hold.get(w.host) || 0) > Date.now()) continue;
    lanes.queue.splice(i--, 1); lanes.all++; lanes.hosts.set(w.host, n + 1); w.go();
  }
}
function holdHost(host, ms) {
  const until = Date.now() + ms; if ((lanes.hold.get(host) || 0) >= until) return;
  lanes.hold.set(host, until); setTimeout(() => { if (lanes.hold.get(host) === until) lanes.hold.delete(host); nextLane(); }, ms + 5);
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
  if (op === 'cancel') { for (const j of t.jobs()) cancelJob(j); t.ctl.abort(); }
  return true;
}
const strongTag = h => { const e = h.get('etag'); return e && !/^W\//.test(e) ? e : h.get('last-modified') || ''; };
// when to come back, in ms: seconds or a date
const later = v => { const s = +v; return v ? Math.max(0, Number.isFinite(s) ? s * 1000 : (Date.parse(v) || 0) - Date.now()) : 0; };
const HTTP_WHY = { 401: 'the site wants you to sign in', 403: 'the link has expired or the site refuses it; reload the page and try again', 404: 'the file is no longer there', 410: 'the link has expired; reload the page and try again', 429: 'the site is busy; try again later' };
const httpReason = s => 'HTTP ' + s + (HTTP_WHY[s] ? ' (' + HTTP_WHY[s] + ')' : '');
// Does a file end where it says it ends? false: it is cut. true: nothing is missing. null: it cannot tell.
const TOP_BOXES = /^(?:ftyp|styp|moov|moof|mdat|free|skip|wide|mfra|sidx|ssix|uuid|emsg|prft|pdin|meta)$/;   // bytes after the last box can also be a harmless tag
async function endsWell(blob) {
  let base = 0, buf = new Uint8Array(0);           // read in pieces, never the whole file at once
  const get = async (p, n) => { if (p < base || p + n > base + buf.length) { base = p; buf = new Uint8Array(await blob.slice(p, p + Math.max(n, 262144)).arrayBuffer()); } return buf.subarray(p - base, p - base + n); };
  const h = await get(0, 13); if (h.length < 13) return null;
  const word = (d, o) => String.fromCharCode(d[o], d[o + 1], d[o + 2], d[o + 3]), num = (d, o, n) => { let v = 0; for (let i = 0; i < n; i++) v = v * 256 + (d[o + i] || 0); return v; };
  if (word(h, 0) === 'GIF8') {                     // block by block, to the end mark
    const table = b => b & 128 ? 3 << ((b & 7) + 1) : 0; let p = 13 + table(h[10]);
    for (;;) {
      const b = await get(p, 10); if (!b.length) return null;   // every block is whole, only the end mark is missing
      if (b[0] === 0x3b) return true;
      if (b[0] === 0x21) p += 2; else if (b[0] === 0x2c) { if (b.length < 10) return false; p += 11 + table(b[9]); } else return null;
      for (let d = await get(p, 65536), o = 0; ;) { if (o >= d.length) { d = await get(p, 65536); o = 0; if (!d.length) return false; } const n = d[o]; p += n + 1; o += n + 1; if (!n) break; }
    }
  }
  if (num(h, 0, 4) === 0x1a45dfa3) {               // WebM: the size of its one big segment
    const size = (d, o) => { let n = 1, m = 128; while (n < 9 && !(d[o] & m)) { n++; m >>= 1; } if (n > 8) return null; let v = d[o] & (m - 1), full = v === m - 1; for (let i = 1; i < n; i++) { v = v * 256 + d[o + i]; full &&= d[o + i] === 255; } return { n, v: full ? NaN : v }; };
    const a = size(h, 4); if (!a || !(a.v < 4096)) return null; const p = 4 + a.n + a.v, d = await get(p, 13); if (d.length < 13 || num(d, 0, 4) !== 0x18538067) return null;
    const s = size(d, 4); return !s || !(s.v >= 0) ? null : p + 4 + s.n + s.v <= blob.size;
  }
  if (word(h, 4) !== 'ftyp' && word(h, 4) !== 'styp') return null;
  let p = 0, index = false, piece = false, ends = 0;   // piece: a stream segment, whose index is in another file · ends: what its own list of parts adds up to
  for (let i = 0; i < 20000 && p + 8 <= blob.size; i++) {
    const d = await get(p, 32), t = word(d, 4); let n = num(d, 0, 4); if (n === 1 && d.length >= 16) n = num(d, 8, 8); else if (n === 0) return index || piece || t === 'moov' ? true : null;
    if (n < 8 || !TOP_BOXES.test(t)) return index || piece ? null : p + n > blob.size ? false : null;
    if (t === 'moov') index = true; if (t === 'moof') piece = true;
    if (t === 'sidx' && n < 1e6) { const x = await get(p, n), o = x[8] ? 28 : 20; if (x.length === n) { let e = p + n + num(x, o, x[8] ? 8 : 4), k = o + (x[8] ? 8 : 4) + 2; for (let c = num(x, k, 2), q = k + 2; c-- > 0; q += 12) e += num(x, q, 4) & 0x7fffffff; ends = Math.max(ends, e); } }
    p += n;
  }
  if (p > blob.size || ends > blob.size || !index && !piece) return false;
  return p === blob.size || null;
}
const typeOf = r => (r.headers.get('content-type') || '').toLowerCase().split(';')[0].trim();
const retryable = s => s === 408 || s === 425 || s === 429 || s >= 500 && s !== 501 && s !== 505;
// One file. A cut connection continues where it stopped, but only if the server proves it is still the same file
// (same validator, same total, exactly the asked position); otherwise it starts again. The length is checked at the end.
// The same file asked for several times at once travels once; each asker can leave, the last one to leave stops it.
const shared = new Map(), isWhole = o => !o.range && (o.timeout ?? 180000) >= 60000;
async function download(url, o = {}) {
  const mine = ctlFor(o.job), none = { ok: false, reason: 'Cancelled' };
  try {
    if (mine.signal.aborted) return none;
    if (!isWhole(o)) return await transfer(url, o, mine, () => [o.job].filter(Boolean));
    const key = (o.incog ? 'private ' : '') + (o.limit || MAX_FILE) + ' ' + url, me = { job: o.job, tell: o.onProgress }; let s = shared.get(key);
    if (!s) {
      s = { users: new Set(), ctl: new AbortController() }; shared.set(key, s); const users = s.users;
      s.done = transfer(url, Object.assign({}, o, { onProgress: (p, t) => users.forEach(u => { try { u.tell?.(p, t); } catch (_) {} }) }), s.ctl, () => [...users].map(u => u.job).filter(Boolean), s).finally(() => { if (shared.get(key) === s) shared.delete(key); });
    }
    s.users.add(me); if (s.t?.paused) transferOp(s.t.id, 'resume', !!s.t.incog);   // you asked for it again: it goes on
    return await new Promise((ok, no) => {
      const leave = () => { s.users.delete(me); if (s.users.size) return ok(none); if (shared.get(key) === s) shared.delete(key); s.ctl.abort(); s.done.then(() => ok(none), () => ok(none)); };
      mine.signal.addEventListener('abort', leave, { once: true }); s.done.then(ok, no);
    });
  } finally { release(o.job, mine); }
}
async function transfer(url, { range, limit = MAX_FILE, timeout = 180000, incog, onProgress }, ctl, users, share) {
  const signal = ctl.signal, whole = isWhole({ range, timeout }), stall = Math.min(timeout, 30000);
  const t = { id: crypto.randomUUID().slice(0, 8), jobs: users, incog: !!incog, host: hostOf(url), state: 'waiting', got: 0, len: 0, speed: 0, eta: 0, tries: 0, resumed: 0, paused: false, ctl };
  const big = () => ({ ok: false, reason: 'file too large (limit ' + Math.round(limit / MB) + ' MB)' });
  const sleep = ms => new Promise((ok, no) => { const id = setTimeout(done, ms); function done() { clearTimeout(id); signal.removeEventListener('abort', bad); ok(); } function bad() { clearTimeout(id); no(new DOMException('stopped', 'AbortError')); } signal.addEventListener('abort', bad, { once: true }); });
  const beating = async (ms, f) => { const beat = ms > 20000 ? setInterval(() => chrome.runtime.getPlatformInfo?.(() => {}), 20000) : 0; try { return await f(ms); } finally { clearInterval(beat); } };   // the browser ends a silent background after 30 s
  let done8 = [], parts = [], held = 0, tag = '', free = null, last = 0, mark = [], early = -1;
  const reset = () => { done8 = []; parts = []; held = 0; t.got = 0; tag = ''; };
  const total = Date.now(), CAP = whole ? 60 * 60000 : timeout;
  if (share) share.t = t;
  if (whole) { transfers.set(t.id, t); chrome.runtime.sendMessage({ type: 'transferNew' })?.catch?.(() => {}); }   // an open panel shows it
  try {
    const S = whole ? await settings() : {}, most = whole ? Math.max(0, Math.min(8, S.dlRetries === undefined ? 3 : Math.round(+S.dlRetries) || 0)) : 0;
    for (;;) {
      if (t.paused) {                              // pausing gives the place to the next file and keeps what was received
        free?.(); free = null; const beat = setInterval(() => chrome.runtime.getPlatformInfo?.(() => {}), 20000), end = setTimeout(() => ctl.abort(), PAUSE_MAX);
        try { await new Promise((ok, no) => { t.wake = ok; signal.addEventListener('abort', () => no(new DOMException('stopped', 'AbortError')), { once: true }); }); } finally { clearInterval(beat); clearTimeout(end); }
      }
      const held8 = whole && !free ? (lanes.hold.get(t.host) || 0) - Date.now() : 0; if (held8 > 60000) return askedToWait(429, held8);   // no point in asking again before that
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
          if (!retryable(r.status)) return { ok: false, status: r.status, reason: httpReason(r.status) };
          wait = later(r.headers.get('retry-after')); if (wait && whole) holdHost(t.host, Math.min(wait, 3600000)); if (wait > 60000) return askedToWait(r.status, wait);
          const e = new Error(httpReason(r.status)); e.status = r.status; throw e;
        }
        if (range) return await part(r, one, beat);
        if (!t.got) {
          t.len = +r.headers.get('content-length') || 0; if (r.headers.get('content-encoding')) t.len = 0;
          if (r.status === 206) {                  // only a piece, though the whole file was asked for: the rest has to follow
            const cr = /^bytes 0-\d+\/(\d+)$/.exec(r.headers.get('content-range') || ''); if (!cr) { stop('cancel'); return { ok: false, reason: 'the site sent only a piece of the file' }; }
            t.len = +cr[1];
          }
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
        // no length stated: a cut connection looks like the end, so the file itself has to tell. Twice the same early end: that is all there is.
        const whole8 = whole ? await endsWell(blob) : null;
        if (whole8 === false && !t.len && early !== blob.size && t.tries < most) { early = blob.size; done8 = []; t.got = 0; throw new Error('the file ends too early'); }
        return { ok: true, blob, size: blob.size, head: new Uint8Array(await blob.slice(0, 16).arrayBuffer()), tries: t.tries, resumed: t.resumed, type: typeOf(r), partial: whole8 === false || undefined };
      } catch (e) {
        if (signal.aborted) throw e;
        if (one.signal.reason === 'pause') continue;
        why = one.signal.reason === 'timeout' ? 'timed out' : String(e && e.message || e);
        if (!tag) reset();                         // no proof the file stays the same: never join two halves
        if (t.tries >= most) return Object.assign({ ok: false, reason: why }, e.status ? { status: e.status } : {});
      } finally { clearTimeout(to); signal.removeEventListener('abort', out); t.stop = null; }
      t.tries++; t.state = 'retrying'; t.speed = t.eta = 0; free?.(); free = null;
      await beating(Math.max(wait, Math.min(8000, 400 * 2 ** (t.tries - 1)) * (.75 + Math.random() / 2)), sleep);
    }
  } catch (e) {
    return { ok: false, reason: 'Cancelled' };
  } finally { free?.(); transfers.delete(t.id); }
  // one asked-for part: exactly those bytes, whatever the server answers with
  async function part(r, one, beat) {
    const { off, len } = range, cr = /^bytes (\d+)-(\d+)\/(\d+|\*)$/.exec(r.headers.get('content-range') || ''); let skip = 0, want = len;
    if (r.status === 206) { if (cr) { if (+cr[1] !== off) { one.abort('cancel'); return { ok: false, reason: 'the site sent a different part of the file' }; } if (cr[3] !== '*') want = Math.min(len, +cr[3] - off); } }
    else skip = off;                               // the whole file came: take the asked part out of it
    if (want > limit) { one.abort('cancel'); return big(); }
    const out = []; let at = 0, n = 0, over = false; const rd = r.body.getReader();
    const to = setTimeout(() => one.abort('timeout'), timeout);
    try { while (n < want) { const { done, value } = await rd.read(); if (done) { over = true; break; } beat(); const a = Math.max(0, skip - at), v = value.subarray(a, Math.min(value.length, a + want - n)); at += value.length; if (at > skip && v.length) { out.push(v); n += v.length; } } } finally { clearTimeout(to); }
    if (over) { if (!n || r.status === 206 && n < want) return { ok: false, reason: 'the site sent less than the asked part' }; } else rd.cancel().catch(() => {});
    const blob = new Blob(out); return { ok: true, blob, size: blob.size, head: new Uint8Array(await blob.slice(0, 16).arrayBuffer()), tries: 0, resumed: 0, type: typeOf(r) };
  }
}
const askedToWait = (status, ms) => ({ ok: false, status, reason: 'HTTP ' + status + ' (the site asks to wait ' + Math.ceil(ms / 60000) + ' min)' });
const rateText = t => (t.speed ? ' · ' + F.size(t.speed) + '/s' : '') + (t.eta > 1 ? ' · ' + (t.eta > 90 ? Math.round(t.eta / 60) + ' min' : t.eta + ' s') + ' left' : '');

const looksLikeVideo = u => u && u.length > 12 && (
  /^(ftyp|styp|moov|mdat|free|wide)$/.test(String.fromCharCode(u[4], u[5], u[6], u[7])) ||
  (u[0] === 0x1A && u[1] === 0x45 && u[2] === 0xDF && u[3] === 0xA3));
