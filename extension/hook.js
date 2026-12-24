// Runs in the page (MAIN world): keeps a copy of the pieces a site feeds its video player (Media Source),
// grouped by quality level, so a complete copy of the clip can be rebuilt without downloading it again.
(() => {
  if (window.__vcpHook || typeof MediaSource === 'undefined') return;
  Object.defineProperty(window, '__vcpHook', { value: true });
  // The capture core: patches Media Source in a global scope (this page, or a worker — see hookw.js, which runs
  // this same function's source inside the page's workers) and keeps the appended pieces per player.
  function rcCore(G) {
    const CAP = 160 * 1048576;                   // per page / worker; oldest players are forgotten first
    const LIVE_AFTER = 64 * 1048576;
    const MAX_PLAYERS = 6;                       // feeds preload many players: only the most recently fed are kept
    const asBlob = typeof G.Blob === 'function';
    const sz = x => (x.size !== undefined ? x.size : x.length);
    const entries = [], byMS = new WeakMap(), byBuf = new WeakMap();
    let total = 0, seq = 0;
    const u32 = (b, o) => ((b[o] << 24) | (b[o + 1] << 16) | (b[o + 2] << 8) | b[o + 3]) >>> 0;
    const typ = (b, o) => String.fromCharCode(b[o], b[o + 1], b[o + 2], b[o + 3]);
    const isWebm = c => c && c.length > 4 && c[0] === 0x1A && c[1] === 0x45 && c[2] === 0xDF && c[3] === 0xA3;
    const findSeq = (b, seq, from) => {
      for (let i = from || 0; i <= b.length - seq.length; i++) {
        if (b[i] !== seq[0]) continue;
        let k = 1; while (k < seq.length && b[i + k] === seq[k]) k++;
        if (k === seq.length) return i;
      }
      return -1;
    };
    const CL = [0x1F, 0x43, 0xB6, 0x75];
    // Length of the "initialization" part of a chunk (codec setup), or 0 if the chunk is plain media data
    function initLen(u) {
      if (isWebm(u)) { const i = findSeq(u, CL); return i < 0 ? u.length : i; }
      let o = 0, seen = false;
      while (o + 8 <= u.length) {
        const sz = u32(u, o), t = typ(u, o + 4);
        if (t === 'ftyp' || t === 'moov') seen = true;
        else if (t === 'moof' || t === 'mdat' || t === 'styp' || t === 'sidx' || t === 'emsg') return seen ? o : 0;
        if (sz < 8) break;
        o += sz;
      }
      return seen ? Math.min(o, u.length) : 0;
    }
    const hash = u => { let h = 2166136261; for (let i = 0; i < u.length; i++) h = Math.imul(h ^ u[i], 16777619); return (h >>> 0) + ':' + u.length; };
    const entryFor = ms => {
      let e = byMS.get(ms);
      if (!e) {
        e = { id: 'm' + (++seq) + Math.random().toString(36).slice(2, 6), bufs: [], bytes: 0, t: 0,
          ms: typeof WeakRef !== 'undefined' ? new WeakRef(ms) : null, closedAt: 0 };
        byMS.set(ms, e); entries.push(e);
      }
      return e;
    };
    // forgetting a player drops the pieces it was fed but keeps its setup bytes (a few KB per quality level): pieces it
    // is fed later still land in the right quality level, and the DASH download can still tell which manifest is this
    // player's. (Dropping them too left a reel that was watched to the end impossible to copy except by recording.)
    const forget = e => {
      total -= e.bytes; e.bytes = 0;
      e.bufs.forEach(b => {
        b.gens = b.gens.filter(g => g.init);
        b.gens.forEach(g => { g.media = []; g.bytes = 0; });
        if (b.cur && !b.gens.includes(b.cur)) b.cur = null;
        b.seen = [];
      });
    };
    // the time ranges a buffer has ever held (cheap "how much of the clip do we have" for the copy button)
    const seenAdd = (rec, br) => {
      const all = (rec.seen || []).slice();
      for (let i = 0; i < br.length; i++) all.push([br.start(i), br.end(i)]);
      all.sort((a, b) => a[0] - b[0]);
      const out = [];
      for (const r of all) { const l = out[out.length - 1]; if (l && r[0] <= l[1] + 0.3) l[1] = Math.max(l[1], r[1]); else out.push(r.slice()); }
      rec.seen = out.slice(-200);
    };
    const api = { entries, entryFor, forget, onDrop: null, CAP, playing: null };
    // a player that has been taken down (its Media Source closed) can't be copied any more: free its memory
    setInterval(() => {
      const now = performance.now();
      for (let i = entries.length - 1; i >= 0; i--) {
        const e = entries[i], ms = e.ms && e.ms.deref();
        const closed = !ms || ms.readyState === 'closed';
        if (!closed) { e.closedAt = 0; continue; }
        if (!e.closedAt) { e.closedAt = now; continue; }
        if (now - e.closedAt > 20000) { forget(e); entries.splice(i, 1); if (api.onDrop) api.onDrop(e); }
      }
    }, 10000);
    // one player holding more than the cap by itself (a very long video): keep only its newest part. Such a clip
    // is over the copy limit anyway, so it is marked "cut" and the copy falls back to the other methods.
    const shrink = e => {
      if (!e) return;
      for (const b of e.bufs) for (const x of b.gens) {    // first: quality levels the player has switched away from
        if (total <= CAP) return;
        if (x === b.cur || !x.media.length) continue;
        total -= x.bytes; e.bytes -= x.bytes; x.media = []; x.bytes = 0;
      }
      let guard = 0;
      while (total > CAP && guard++ < 200000) {
        let g = null;
        for (const b of e.bufs) for (const x of b.gens) if (x.media.length && (!g || x.bytes > g.bytes)) g = x;
        if (!g) break;
        let n = 0, freed = 0;                        // drop a batch of the oldest pieces in one go
        while (n < g.media.length && total - freed > CAP * 0.9) freed += sz(g.media[n++]);
        g.media.splice(0, n); g.bytes -= freed; e.bytes -= freed; total -= freed; e.cut = true;
      }
    };
    // over the cap: forget the players fed longest ago (never the one being fed right now, whatever order the
    // players were created in — in a feed the reel you opened first is often the one still playing). They stay
    // in the list (only their pieces are dropped) so a player that is fed again keeps being counted and trimmed.
    // A player that is playing on screen goes last (a feed keeps preloading the next reels while one plays).
    const trim = cur => {
      const fed = entries.filter(e => e.bytes > 0).sort((a, b) => a.t - b.t);
      const extra = fed.length - MAX_PLAYERS;
      if (extra <= 0 && total <= CAP) return;
      let playing = () => false;                  // (looks at the page's videos: only when something must go)
      try { if (api.playing) { const set = api.playing(); playing = e => set.has(e); } } catch (_) {}
      // more players than kept: the ones fed longest ago go — but never the one playing on screen or being fed now
      // (a feed loads the reel you watch early, then keeps preloading the next ones while it plays)
      if (extra > 0) fed.filter(e => e !== cur && !playing(e)).slice(0, extra).forEach(forget);
      if (total <= CAP) return;
      const order = fed.filter(e => !playing(e)).concat(fed.filter(e => playing(e)));
      for (const e of order) { if (total <= CAP) break; if (e !== cur) forget(e); }
      if (total > CAP) shrink(cur || fed[fed.length - 1]);
    };
    if (typeof G.MediaSource === 'undefined' || !G.SourceBuffer) return api;
    const oAdd = G.MediaSource.prototype.addSourceBuffer;
    G.MediaSource.prototype.addSourceBuffer = function (mime) {
      const sb = oAdd.apply(this, arguments);
      try {
        const e = entryFor(this); const rec = { mime: String(mime), sb, gens: [], cur: null, seen: [] }; e.bufs.push(rec); byBuf.set(sb, { rec, e });
        sb.addEventListener('updateend', () => { try { if (!e.live && e.bytes) seenAdd(rec, sb.buffered); } catch (_) {} });
      } catch (_) {}
      return sb;
    };
    const oAppend = G.SourceBuffer.prototype.appendBuffer;
    G.SourceBuffer.prototype.appendBuffer = function (data) {
      try {
        const r = byBuf.get(this);
        // a live stream never ends, so nothing is kept for it. (A player that hasn't been told its length yet also
        // reports "endless" for a while — hence only once a good amount has gone by and it still has no end.)
        if (r && !r.e.live && r.e.bytes > LIVE_AFTER) {
          const ms = r.e.ms && r.e.ms.deref();
          if (ms && ms.duration === Infinity) { r.e.live = true; forget(r.e); }
        }
        if (r && !r.e.live) {
          // looked at in place (no copy); what is kept is one copy, as a Blob when possible
          const u8 = data instanceof ArrayBuffer ? new Uint8Array(data) : new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
          const keep = part => (asBlob ? new G.Blob([part]) : part.slice());
          const rec = r.rec, il = initLen(u8);
          if (il > 0) {                                // new (or repeated) quality level
            const init = u8.subarray(0, il), key = hash(init);
            let g = rec.gens.find(x => x.key === key);
            if (!g) { g = { key, init: init.slice(), media: [], bytes: 0, webm: isWebm(u8), t: 0 }; rec.gens.push(g); }
            rec.cur = g;
            if (il < u8.length) { const m = u8.subarray(il); g.media.push(keep(m)); g.bytes += m.length; }
          } else {
            if (!rec.cur) { rec.cur = { key: 'none', init: null, media: [], bytes: 0, webm: false, t: 0 }; rec.gens.push(rec.cur); }
            rec.cur.media.push(keep(u8)); rec.cur.bytes += u8.length;
          }
          rec.cur.t = r.e.t = performance.now();
          r.e.bytes += u8.length; total += u8.length; trim(r.e);
        }
      } catch (_) {}
      return oAppend.apply(this, arguments);
    };
    return api;
  }

  const core = rcCore(window);

  // ---- the private channel to Reel Catcher: key.js (which runs before any page script) takes this port and hides the
  // offer from the page. Until Reel Catcher says hello on it, the page's window is used (older setups).
  const chan = typeof MessageChannel === 'function' ? new MessageChannel() : null, port = chan && chan.port1, inbound = new Set();
  // The browser's own functions, kept before any page script runs: a page that replaces them must never get to see the port.
  const call = Reflect.apply, post = port && MessagePort.prototype.postMessage, dataOf = Object.getOwnPropertyDescriptor(MessageEvent.prototype, 'data')?.get;
  let locked = false;
  const out = (msg, transfer) => (locked ? call(post, port, [msg, transfer || []]) : window.postMessage(msg, '*', transfer || []));
  if (port) port.onmessage = ev => { const d = dataOf ? call(dataOf, ev, []) : ev.data; if (!d) return; if (d.vcp === 'hello') { locked = true; return; } inbound.forEach(f => f(d)); };
  window.addEventListener('message', ev => { if (locked || ev.source !== window || !ev.data) return; return Promise.all([...inbound].map(f => f(ev.data))); });
  if (chan) try { window.postMessage({ vcp: 'rc-port' }, '*', [chan.port2]); } catch (_) {}
  const entries = core.entries, byUrl = new Map(), byId = new Map();
  const CAP = core.CAP;
  const cat = parts => {
    let n = 0; for (const p of parts) n += p.length;
    const o = new Uint8Array(n); let off = 0;
    for (const p of parts) { o.set(p, off); off += p.length; }
    return o;
  };
  const isWebm = c => c && c.length > 4 && c[0] === 0x1A && c[1] === 0x45 && c[2] === 0xDF && c[3] === 0xA3;
  const findSeq = (b, seq, from) => {
    for (let i = from || 0; i <= b.length - seq.length; i++) {
      if (b[i] !== seq[0]) continue;
      let k = 1; while (k < seq.length && b[i + k] === seq[k]) k++;
      if (k === seq.length) return i;
    }
    return -1;
  };
  const CL = [0x1F, 0x43, 0xB6, 0x75];
  core.onDrop = e => { if (e.url) byUrl.delete(e.url); byId.delete(e.id); };
  // the captured players whose video is playing right now (only asked when a player or memory limit is reached)
  core.playing = () => {
    const set = new Set();
    if (typeof document === 'undefined') return set;
    for (const v of document.querySelectorAll('video')) {
      if (v.paused || v.ended) continue;
      const e = byUrl.get(v.currentSrc || v.src) || byId.get(v.getAttribute('data-rc-ms') || '');
      if (e) set.add(e);
    }
    return set;
  };
  const remember = e => { byId.set(e.id, e); return e; };

  const oCreate = URL.createObjectURL;
  URL.createObjectURL = function (obj) {
    const url = oCreate.apply(this, arguments);
    try { if (obj instanceof MediaSource) { const e = remember(core.entryFor(obj)); e.url = url; byUrl.set(url, e); } } catch (_) {}
    return url;
  };
  // players attached without an address (video.srcObject = mediaSource, or a handle from a worker): the element is
  // tagged so the copy can find its data later
  try {
    const d = Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype, 'srcObject');
    if (d && d.set) Object.defineProperty(HTMLMediaElement.prototype, 'srcObject', Object.assign({}, d, {
      set(v) {
        try {
          if (v && typeof MediaSource !== 'undefined' && v instanceof MediaSource) {
            const e = remember(core.entryFor(v)); this.setAttribute('data-rc-ms', e.id); this.removeAttribute('data-rc-msh');
          } else if (v && typeof MediaSourceHandle !== 'undefined' && v instanceof MediaSourceHandle) {
            this.setAttribute('data-rc-msh', String(Date.now())); this.removeAttribute('data-rc-ms');
          } else { this.removeAttribute('data-rc-ms'); this.removeAttribute('data-rc-msh'); }
        } catch (_) {}
        return d.set.call(this, v);
      }
    }));
  } catch (_) {}

  // other places that hold captured players (the page's workers, see hookw.js): each gives find(duration) → entry
  const providers = [];
  Object.defineProperty(window, '__vcpExt', { value: Object.freeze({
    coreSrc: rcCore.toString(),
    stats: () => entries.map(e => ({ id: e.id, bytes: e.bytes, t: e.t })),
    addProvider: p => { providers.push(p); }
  }) });
  // ---------------- DASH manifests the page loads (for copying by direct download, see mpd.js) ----------------
  // caught where players get them: fetch / XHR answers, and DOMParser (manifests that come inside the page's data)
  const mpds = [];
  const isMpd = t => typeof t === 'string' && t.length > 40 && t.length < 4194304 && /<(\w+:)?MPD[\s>]/.test(t.slice(0, 4096));
  const keepMpd = (text, url) => {
    try {
      if (!isMpd(text)) return;
      let h = 2166136261; for (let i = 0; i < text.length; i += 7) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
      const key = (h >>> 0) + ':' + text.length, old = mpds.findIndex(m => m.key === key);
      if (old >= 0) mpds.splice(old, 1);
      const dm = /mediaPresentationDuration="P(?:T)?(?:(\d+(?:\.\d+)?)H)?(?:(\d+(?:\.\d+)?)M)?(?:(\d+(?:\.\d+)?)S)?"/.exec(text.slice(0, 4096));
      const dur = dm ? (+dm[1] || 0) * 3600 + (+dm[2] || 0) * 60 + (+dm[3] || 0) : NaN;
      mpds.push({ key, text, url: url || location.href, t: Date.now(), dur, live: /type="dynamic"/.test(text.slice(0, 4096)) });
      while (mpds.length > 40) mpds.shift();
    } catch (_) {}
  };
  const mpdUrl = u => /\.mpd(\?|#|$)/i.test(u || '');
  const mpdType = ct => /dash\+xml/i.test(ct || '');
  try {
    const oParse = DOMParser.prototype.parseFromString;
    DOMParser.prototype.parseFromString = function (str, type) {
      try { if (typeof str === 'string' && str.length > 40 && /xml/i.test(type || '')) keepMpd(str, ''); } catch (_) {}
      return oParse.apply(this, arguments);
    };
  } catch (_) {}
  try {
    const oFetch = window.fetch;
    if (oFetch) window.fetch = function (input) {
      const p = oFetch.apply(this, arguments);
      try {
        const u = typeof input === 'string' ? input : input && input.url;
        p.then(r => { try { if (r && r.ok && (mpdUrl(u || r.url) || mpdType(r.headers.get('content-type')))) r.clone().text().then(t => keepMpd(t, r.url || u), () => {}); } catch (_) {} }, () => {});
      } catch (_) {}
      return p;
    };
  } catch (_) {}
  try {
    const oOpen = XMLHttpRequest.prototype.open;
    XMLHttpRequest.prototype.open = function (m, u) {
      try {
        if (!this.__rcMpd) {
          this.__rcMpd = true;
          this.addEventListener('load', () => {
            try {
              const url = this.responseURL || this.__rcUrl;
              if (!(mpdUrl(url) || mpdType(this.getResponseHeader('content-type')))) return;
              if (this.responseType === '' || this.responseType === 'text') keepMpd(this.responseText, url);
              else if (this.responseType === 'arraybuffer' && this.response) keepMpd(new TextDecoder().decode(this.response), url);
              else if (this.responseType === 'document' && this.response) keepMpd(new XMLSerializer().serializeToString(this.response), url);
            } catch (_) {}
          });
        }
        this.__rcUrl = String(u);
      } catch (_) {}
      return oOpen.apply(this, arguments);
    };
  } catch (_) {}
  // fingerprints of the setup ("moov") this player was fed, to tell which manifest is its own
  const moovHash = u8 => {
    let o = 0;
    while (o + 8 <= u8.length) {
      const sz = ((u8[o] << 24) | (u8[o + 1] << 16) | (u8[o + 2] << 8) | u8[o + 3]) >>> 0;
      const t = String.fromCharCode(u8[o + 4], u8[o + 5], u8[o + 6], u8[o + 7]);
      if (sz < 8) return '';
      if (t === 'moov') {
        if (o + sz > u8.length) return '';
        let h = 2166136261; for (let i = o; i < o + sz; i++) h = Math.imul(h ^ u8[i], 16777619);
        return (h >>> 0).toString(16) + ':' + sz;
      }
      o += sz;
    }
    return '';
  };

  async function entryOf(d) {
    let e = (d.src && byUrl.get(d.src)) || (d.msid && byId.get(d.msid)) || null;
    if (e) return e;
    if (!providers.length) return null;
    for (const p of providers) {                  // a worker's player: matched by length, most recently fed first
      try { const x = await p.find(d.duration, !!d.wh); if (x) return x; } catch (_) {}
    }
    return null;
  }

  // ---------------- WebM: list the clusters (blocks of a few seconds) in time order ----------------
  function ebmlId(b, o) {
    const f = b[o]; const len = f & 0x80 ? 1 : f & 0x40 ? 2 : f & 0x20 ? 3 : f & 0x10 ? 4 : 0;
    if (!len || o + len > b.length) return null;
    let id = 0; for (let i = 0; i < len; i++) id = id * 256 + b[o + i];
    return { id, len };
  }
  function vint(b, o) {
    const f = b[o]; if (f === undefined) return null;
    let len = 1, m = 0x80; while (len <= 8 && !(f & m)) { len++; m >>= 1; }
    if (len > 8 || o + len > b.length) return null;
    let v = f & (m - 1), all = v === m - 1;
    for (let i = 1; i < len; i++) { v = v * 256 + b[o + i]; if (b[o + i] !== 255) all = false; }
    return { len, v, unknown: all };
  }
  const uint = (b, o, n) => { let v = 0; for (let i = 0; i < n; i++) v = v * 256 + b[o + i]; return v; };
  function webmScan(data) {
    const out = []; let scale = 1e6, o = 0, guard = 0;
    while (o < data.length - 4 && guard++ < 200000) {
      const id = ebmlId(data, o), sz = id && vint(data, o + id.len);
      if (!id || !sz) { const n = findSeq(data, CL, o + 1); if (n < 0) break; o = n; continue; }
      const hdr = id.len + sz.len;
      if (id.id === 0x18538067) { o += hdr; continue; }                       // Segment: look inside
      let end = sz.unknown ? findSeq(data, CL, o + hdr) : o + hdr + sz.v;
      if (end < 0) end = data.length;
      if (id.id === 0x1549A966) {                                              // Info: time scale
        for (let c = o + hdr; c < Math.min(end, data.length);) {
          const ci = ebmlId(data, c), cs = ci && vint(data, c + ci.len); if (!ci || !cs) break;
          if (ci.id === 0x2AD7B1) scale = uint(data, c + ci.len + cs.len, cs.v);
          c += ci.len + cs.len + cs.v;
        }
      } else if (id.id === 0x1F43B675 && end <= data.length) {                 // Cluster: its start time
        for (let c = o + hdr, k = 0; c < end && k < 8; k++) {
          const ci = ebmlId(data, c), cs = ci && vint(data, c + ci.len); if (!ci || !cs) break;
          if (ci.id === 0xE7) { out.push({ tc: uint(data, c + ci.len + cs.len, cs.v), s: o, e: end }); break; }
          c += ci.len + cs.len + cs.v;
        }
      }
      o = end > o ? end : o + 1;
    }
    return { clusters: out, scale };
  }

  // the clusters of a WebM track, piece by piece: a cluster that runs into the next piece is joined with it (only that bit)
  function webmPieces(g) {
    const scale = webmScan(g.init).scale, out = [];
    let carry = null;
    const take = (data, last) => {
      let o = 0, guard = 0;
      while (o < data.length - 4 && guard++ < 200000) {
        const id = ebmlId(data, o), sz = id && vint(data, o + id.len);
        if (!id || !sz) { const n = findSeq(data, CL, o + 1); if (n < 0) return data.length; o = n; continue; }
        const hdr = id.len + sz.len;
        if (id.id === 0x18538067) { o += hdr; continue; }
        let end = sz.unknown ? findSeq(data, CL, o + hdr) : o + hdr + sz.v;
        if (end < 0) { if (!last) return o; end = data.length; }
        if (end > data.length) { if (!last) return o; break; }
        if (id.id === 0x1F43B675) {
          for (let c = o + hdr, k = 0; c < end && k < 8; k++) {
            const ci = ebmlId(data, c), cs = ci && vint(data, c + ci.len); if (!ci || !cs) break;
            if (ci.id === 0xE7) { out.push({ tc: uint(data, c + ci.len + cs.len, cs.v), part: data.subarray(o, end) }); break; }
            c += ci.len + cs.len + cs.v;
          }
        }
        o = end > o ? end : o + 1;
      }
      return data.length;
    };
    g.media.forEach((p, i) => {
      const data = carry ? cat([carry, p]) : p;
      const rest = take(data, i === g.media.length - 1);
      carry = rest < data.length && data.length - rest < 64 * 1048576 ? data.subarray(rest) : null;
    });
    return { clusters: out, scale };
  }
  // the kept pieces as bytes, for one copy request (the originals stay as they are)
  const bytesOf = async x => (x instanceof Uint8Array ? x : new Uint8Array(await x.arrayBuffer()));
  async function materialize(e) {
    const bufs = await Promise.all(e.bufs.map(async b => ({ mime: b.mime, sb: b.sb, gens: await Promise.all(b.gens.map(async g =>
      Object.assign({}, g, { media: await Promise.all(g.media.map(bytesOf)) }))) })));
    return Object.assign({}, e, { bufs });
  }

  // Which parts of the clip [0, D] a sorted list of block start times covers
  function coverage(starts, D) {
    if (!starts || !starts.length) return { missing: [[0, D || 1]], covered: 0, end: 0 };
    const gaps = starts.slice(1).map((x, i) => x - starts[i]);
    const med = gaps.length ? gaps.slice().sort((a, b) => a - b)[gaps.length >> 1] : 2;
    const iv = [];
    starts.forEach((t, i) => {
      const nx = starts[i + 1];
      iv.push([t, nx !== undefined && nx - t <= med * 1.6 + 0.05 ? nx : t + med]);
    });
    const missing = []; let pos = 0, covered = 0;
    for (const [a, b] of iv) {
      if (a > pos + 0.35) missing.push([pos, a]);
      covered += Math.max(0, b - Math.max(a, pos));
      pos = Math.max(pos, b);
    }
    if (isFinite(D) && D > 0 && pos < D - 0.7) missing.push([pos, D]);
    return { missing, covered, end: pos };
  }

  // the same from each fragment's real [start, end] (when the stream says how long its pieces are)
  function coverSpans(sp, D) {
    const missing = []; let pos = 0, covered = 0;
    for (const [a, b] of sp) {
      if (a > pos + 0.35) missing.push([pos, a]);
      covered += Math.max(0, b - Math.max(a, pos));
      pos = Math.max(pos, b);
    }
    if (isFinite(D) && D > 0 && pos < D - 0.7) missing.push([pos, D]);
    return { missing, covered, end: pos };
  }

  // Look at every quality level kept for one track
  function genInfo(g, D) {
    if (!g.init || !g.media.length) return null;
    if (g.webm) {
      const sc = webmPieces(g);
      const seen = new Set(), cl = [];
      for (const c of sc.clusters) if (!seen.has(c.tc)) { seen.add(c.tc); cl.push(c); }
      cl.sort((a, b) => a.tc - b.tc);
      const starts = cl.map(c => c.tc * sc.scale / 1e9);
      const cov = coverage(starts, D);
      return Object.assign(cov, { g, bps: g.bytes / Math.max(cov.covered, 0.1),
        build: () => new Blob([g.init, ...cl.map(c => c.part)]) });
    }
    let st = null, sp = null;
    try { st = window.__vcpStarts([g.init, ...g.media]); } catch (_) {}
    if (!st || !st.length) return null;
    try { sp = window.__vcpSpans ? window.__vcpSpans([g.init, ...g.media]) : null; } catch (_) {}
    // real fragment lengths when known (one long sound fragment is not "2 s + missing"), else guessed from the starts
    const covs = st.map((s, i) => (sp && sp[i] ? coverSpans(sp[i], D) : coverage(s, D)));
    const worst = covs.reduce((a, b) => (b.covered < a.covered ? b : a));
    const missing = [].concat(...covs.map(c => c.missing));
    return Object.assign({}, worst, { missing, g, bps: g.bytes / Math.max(worst.covered, 0.1), chunks: [g.init, ...g.media] });
  }
  // Prefer a complete copy at (close to) the best quality; otherwise aim to complete the current quality
  function plan(rec, D, settle) {
    const infos = rec.gens.map(g => genInfo(g, D)).filter(Boolean);
    if (!infos.length) return { need: [[0, D]], target: null };
    const best = Math.max(...infos.map(i => i.bps));
    const full = infos.filter(i => !i.missing.length).sort((a, b) => b.bps - a.bps);
    if (full.length && (settle || full[0].bps >= best * 0.85)) return { pick: full[0] };
    // the best quality level is incomplete: its missing parts get loaded (again) by the player
    const target = infos.reduce((a, b) => (b.bps > a.bps || (b.bps === a.bps && b.g.t > a.g.t) ? b : a));
    return { need: target.missing, target, fallback: full[0] || null };
  }

  // ---------------- downloading complete files (MP4 sites that stream partial byte ranges) ----------------
  const reqLog = [];
  const note = u => {
    try {
      u = String(u);
      if (/[?&]bytestart=/.test(u) || /videoplayback/.test(u) || /\.(mp4|m4s|m4v)(\?|#|$)/i.test(u.split('?')[0] + (u.includes('?') ? '?' : ''))) {
        reqLog.push(u); if (reqLog.length > 160) reqLog.shift();
      }
    } catch (_) {}
  };
  try { new PerformanceObserver(list => list.getEntries().forEach(e => note(e.name))).observe({ type: 'resource', buffered: true }); } catch (_) {}
  const stripRange = u => {
    const q = u.indexOf('?'); if (q < 0) return u;
    const parts = u.slice(q + 1).split('&').filter(p => !/^(bytestart|byteend)=/.test(p));
    return u.slice(0, q) + (parts.length ? '?' + parts.join('&') : '');
  };
  async function pageFetch(u) {
    try { const r = await fetch(u); if (!r.ok && r.status !== 206) return null; return new Uint8Array(await r.arrayBuffer()); } catch (_) { return null; }
  }
  function bgFetch(u) {                          // same download, made by the extension (only allowed while copying)
    return new Promise(res => {
      const id = Math.random().toString(36).slice(2);
      const done = v => { clearTimeout(to); inbound.delete(h); res(v); };
      const to = setTimeout(() => done(null), 30000);
      const h = d => { if (d.vcp === 'bgres' && d.id === id) done(d.ok && d.buf ? new Uint8Array(d.buf) : null); };
      inbound.add(h);
      out({ vcp: 'bgfetch', id, url: u });
    });
  }
  const getBytes = async u => (await pageFetch(u)) || (await bgFetch(u));
  async function fetchFull(u) {
    if (/([?&])range=\d+-\d*/.test(u)) {
      const CH = 4 * 1048576;
      const base = u.replace(/([?&])range=[^&]*&?/, '$1').replace(/[?&]$/, '');
      const parts = []; let off = 0, n = 0;
      while (n < 80 * 1048576) {
        const b = await getBytes(base + (base.includes('?') ? '&' : '?') + 'range=' + off + '-' + (off + CH - 1));
        if (!b || !b.length) break;
        parts.push(b); n += b.length;
        if (b.length < CH) break;
        off += CH;
      }
      return parts.length ? cat(parts) : null;
    }
    const b = await getBytes(stripRange(u));
    return b && b.length < 200 * 1048576 ? b : null;
  }
  // Complete files the page asked parts of, newest first, 3 at a time — handed to offer(file) until it says it has
  // what it needs. (A feed asks for parts of many reels: downloading them all at once took longer than the copy
  // is allowed to wait for a 1–3 minute clip, and fetched files nobody wanted.)
  async function fetchCandidates(offer, alive) {
    const keyOf = u => stripRange(u).replace(/([?&])range=[^&]*&?/, '$1').replace(/[&?](rn|rbuf)=[^&]*/g, '');
    const seen = new Set(), urls = [];
    for (const u of reqLog.slice().reverse()) { const k = keyOf(u); if (!seen.has(k)) { seen.add(k); urls.push(u); } }
    const list = urls.slice(0, 18);
    for (let i = 0; i < list.length; i += 3) {
      const got = await Promise.all(list.slice(i, i + 3).map(u => fetchFull(u).catch(() => null)));
      if (alive) alive();
      for (const f of got) if (f && offer(f)) return true;
    }
    return false;
  }

  const lastPlan = new WeakMap();                // entry -> [{ rec, ranges }] still missing
  const sbRemove = (sb, s, e) => new Promise(res => {
    let tries = 0;
    const go = () => {
      try {
        if (sb.updating) { if (tries++ < 60) return setTimeout(go, 50); return res(false); }
        sb.addEventListener('updateend', () => res(true), { once: true });
        sb.remove(s, e);
      } catch (_) { res(false); }
    };
    go();
  });
  const reply = (d, msg, transfer) => out(Object.assign({ id: d.id }, msg), transfer);

  inbound.add(async d => {
    if (d.vcp === 'evict') {                       // drop low-quality leftovers so the player loads them again
      const e = await entryOf(d), p = e && lastPlan.get(e);
      let n = 0;
      if (p) for (const { rec, ranges } of p) for (const [s, t] of ranges) if (rec.sb && await sbRemove(rec.sb, s, t)) n++;
      return reply(d, { vcp: 'evicted', n });
    }
    if (d.vcp === 'status') {                      // for the dot on the copy button: no copying, just a look
      const D = d.duration, st = { vcp: 'stat', has: false, cover: 0 };
      try {
        let e = (d.src && byUrl.get(d.src)) || (d.msid && byId.get(d.msid)) || null, seen = null;
        if (!e && d.wh) for (const p of providers) { if (!p.status) continue; const x = await p.status(D); if (x) { e = x; break; } }
        if (e) {
          st.has = e.bytes > 0; st.live = !!e.live; st.cut = !!e.cut;
          let worst = 1, any = false;
          for (const b of e.bufs) {
            if (!(b.gens ? b.gens.some(g => g.media.length) : b.has)) continue;
            any = true; let c = 0;
            for (const [a, z] of b.seen || []) c += Math.max(0, Math.min(z, D) - Math.max(a, 0));
            worst = Math.min(worst, isFinite(D) && D > 0 ? c / D : 0);
          }
          st.cover = any ? worst : 0;
        }
        st.mpd = mpds.some(m => !m.live && (!isFinite(D) || !isFinite(m.dur) || Math.abs(m.dur - D) < 1.5));
      } catch (_) {}
      return reply(d, st);
    }
    if (d.vcp === 'mpds') {                        // the manifests seen on this page + this player's setup fingerprints
      let inits = [];
      try { const e = await entryOf(d); if (e) for (const b of e.bufs) for (const g of b.gens) if (g.init && !g.webm) { const h = moovHash(g.init); if (h) inits.push(h); } } catch (_) {}
      return reply(d, { vcp: 'mpdlist', list: mpds.map(m => ({ text: m.text, url: m.url, t: m.t })), inits });
    }
    if (d.vcp !== 'req') return;
    reply(d, { vcp: 'ack' });
    try {
      const e0 = await entryOf(d);
      if (!e0) throw new Error('no data for this video yet — let it play a moment');
      if (e0.live) throw new Error('this is a live stream — Ctrl+click the Copy button to record it instead');
      const e = await materialize(e0);
      const recs = e.bufs.filter(b => b.gens.some(g => g.media.length));
      if (!recs.length) throw new Error('nothing loaded yet');
      const D = d.duration;
      const plans = recs.map(r => ({ rec: r, p: plan(r, D, d.settle) }));
      const incomplete = plans.filter(x => !x.p.pick);
      if (incomplete.length && e.cut) throw new Error('this video is too long to copy from the player (over ' + Math.round(CAP / 1048576) + ' MB loaded)');
      if (incomplete.length) {
        lastPlan.set(e0, incomplete.map(x => ({ rec: x.rec, ranges: x.p.need })));
        // MP4 sites (Instagram, Facebook): the complete files can often be downloaded directly
        const allMp4 = recs.every(r => r.gens.every(g => !g.webm));
        if (allMp4 && d.rescue) {
          try {
            const bufs = plans.map(x => ({ chunks: x.p.pick ? x.p.pick.chunks : (x.p.target || x.p.fallback).chunks }));
            const rs = window.__vcpRescuer(bufs, D);
            if (await fetchCandidates(f => rs.offer(f), () => reply(d, { vcp: 'ack' }))) {
              const out = rs.result();
              return reply(d, { vcp: 'res', ok: true, kind: 'mp4', how: 'downloaded', buf: out.buffer }, [out.buffer]);
            }
          } catch (_) {}
        }
        const need = [].concat(...incomplete.map(x => x.p.need)).sort((a, b) => a[0] - b[0]);
        return reply(d, { vcp: 'res', ok: false, reason: 'not fully loaded yet', need });
      }
      if (plans.every(x => x.p.pick.g.webm)) {      // WebM (YouTube): hand back the tracks; the page script muxes them
        const tracks = plans.map(x => ({ mime: x.rec.mime, buf: x.p.pick.build() }));
        return reply(d, { vcp: 'res', ok: true, kind: 'tracks', tracks });
      }
      if (plans.some(x => x.p.pick.g.webm)) {       // mixed containers: also hand back as tracks
        const tracks = plans.map(x => {
          const b = x.p.pick.g.webm ? x.p.pick.build() : new Blob(x.p.pick.chunks);
          return { mime: x.rec.mime, buf: b };
        });
        return reply(d, { vcp: 'res', ok: true, kind: 'tracks', tracks });
      }
      const out = window.__vcpMerge(plans.map(x => ({ chunks: x.p.pick.chunks })), D);
      reply(d, { vcp: 'res', ok: true, kind: 'mp4', how: 'buffered', buf: out.buffer }, [out.buffer]);
    } catch (err) {
      reply(d, { vcp: 'res', ok: false, reason: String(err && err.message || err) });
    }
  });
})();
