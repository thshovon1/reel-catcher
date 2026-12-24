// HLS (.m3u8) support: finds the playlist that matches the video being played, downloads its segments in parallel.
(() => {
  const abs = (u, b) => new URL(u, b).toString();
  const attrs = l => {
    const o = {}, re = /([A-Z0-9-]+)=("[^"]*"|[^,]*)/g; let m;
    const body = l.slice(l.indexOf(':') + 1);
    while ((m = re.exec(body))) o[m[1]] = m[2].replace(/^"|"$/g, '');
    return o;
  };
  const rangeOf = s => { const [n, o] = String(s).split('@'); return { len: +n, off: o !== undefined ? +o : null }; };

  function parse(text, base) {
    const lines = text.split(/\r?\n/).map(l => l.trim()).filter(Boolean);
    const r = { master: false, variants: [], audios: [], segments: [], map: null, endlist: false, encrypted: false, total: 0 };
    let dur = 0, br = null, lastEnd = 0, pv = null;
    for (const l of lines) {
      if (l.startsWith('#EXT-X-STREAM-INF:')) { r.master = true; const a = attrs(l); pv = { bw: +a.BANDWIDTH || 0, audio: a.AUDIO }; }
      else if (l.startsWith('#EXT-X-MEDIA:')) {
        const a = attrs(l);
        if (a.TYPE === 'AUDIO' && a.URI) r.audios.push({ group: a['GROUP-ID'], url: abs(a.URI, base), def: a.DEFAULT === 'YES' });
      }
      else if (l.startsWith('#EXTINF:')) dur = parseFloat(l.slice(8)) || 0;
      else if (l.startsWith('#EXT-X-BYTERANGE:')) {
        const q = rangeOf(l.slice(17)); br = { len: q.len, off: q.off !== null ? q.off : lastEnd }; lastEnd = br.off + br.len;
      }
      else if (l.startsWith('#EXT-X-MAP:')) {
        const a = attrs(l); const rg = a.BYTERANGE ? rangeOf(a.BYTERANGE) : null;
        r.map = { url: abs(a.URI, base), range: rg && { len: rg.len, off: rg.off || 0 } };
      }
      else if (l.startsWith('#EXT-X-KEY:')) { const a = attrs(l); if (a.METHOD && a.METHOD !== 'NONE') r.encrypted = true; }
      else if (l === '#EXT-X-ENDLIST') r.endlist = true;
      else if (!l.startsWith('#')) {
        if (pv) { r.variants.push({ ...pv, url: abs(l, base) }); pv = null; }
        else { r.segments.push({ url: abs(l, base), dur, range: br }); br = null; dur = 0; }
      }
    }
    r.total = r.segments.reduce((a, s) => a + s.dur, 0);
    return r;
  }

  async function download(pl, fetchBytes) {
    const parts = [];
    const jobs = [];
    if (pl.map) jobs.push({ url: pl.map.url, range: pl.map.range });
    pl.segments.forEach(s => jobs.push({ url: s.url, range: s.range }));
    const out = new Array(jobs.length); let next = 0;
    await Promise.all(Array.from({ length: 6 }, async () => {
      while (next < jobs.length) {
        const i = next++;
        out[i] = await fetchBytes(jobs[i].url, jobs[i].range);
        if (!out[i]) throw new Error('segment download failed');
      }
    }));
    const isTs = !pl.map && /\.ts(\?|$)/i.test(pl.segments[0] && pl.segments[0].url || '');
    return new Blob(out, { type: isTs ? 'video/mp2t' : 'video/mp4' });
  }

  // fingerprint of a clip's setup ("moov"), the same one the page helper takes of what the player was fed (mpd.js too)
  function moovHash(u8) {
    let o = 0;
    while (u8 && o + 8 <= u8.length) {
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
  }
  const pathKey = u => { try { const x = new URL(u); return x.origin + x.pathname; } catch (_) { return String(u); } };
  const AUDIO_URL = /(^|[/_.-])(aud|audio)([/_.-]|$)|mp4a/i;

  // urls: m3u8 URLs seen on the page, oldest -> newest. inits: Set of moovHash the player was fed (when known).
  // Returns { blobs:[video, audio?], reason? }
  //
  // A player loads the master playlist first, then one quality's playlist, then (X, Reddit) a separate AUDIO playlist.
  // Each of those has the clip's length, so "the newest playlist of the right length" used to be the audio one or a
  // low-quality one: copies came out without picture or sound, blurry, or as another clip of the feed. Now playlists
  // that belong to a master are only used through it (best quality + its audio), and when several clips are
  // possible the one whose setup bytes match what this player was fed wins.
  async function grab({ urls, duration, fetchText, fetchBytes, inits }) {
    const cache = new Map();
    const get = u => { if (!cache.has(u)) cache.set(u, fetchText(u).then(t => parse(t, u)).catch(() => null)); return cache.get(u); };
    const tol = Math.max(1.5, (duration || 0) * 0.03);
    const list = [...new Set(urls)].slice(-60);
    const parsed = [];
    for (let i = 0; i < list.length; i++) { const pl = await get(list[i]); if (pl) parsed.push({ u: list[i], pl, order: i }); }
    const children = new Set();
    for (const { pl } of parsed) if (pl.master) { pl.variants.forEach(v => children.add(pathKey(v.url))); pl.audios.forEach(a => children.add(pathKey(a.url))); }

    const found = [];
    for (const { u, pl, order } of parsed) {
      if (pl.master || pl.variants.length) {
        const vars = [...pl.variants].sort((a, b) => b.bw - a.bw); if (!vars.length) continue;
        const best = vars[0];
        const vp = await get(best.url); if (!vp || vp.master) continue;
        let ap = null;
        if (best.audio) {
          const au = pl.audios.find(a => a.group === best.audio && a.def) || pl.audios.find(a => a.group === best.audio);
          if (au) { ap = await get(au.url); if (!ap) continue; }
        }
        found.push({ url: best.url, vp, ap, vars, order, master: true });
      } else if (!children.has(pathKey(u)) && !AUDIO_URL.test(pathKey(u))) {
        found.push({ url: u, vp: pl, ap: null, vars: null, order, master: false });   // a lone playlist (no master seen)
      }
    }
    const ok = found.filter(f => f.vp.endlist && !f.vp.encrypted && f.vp.segments.length && !(f.ap && f.ap.encrypted) &&
      (!isFinite(duration) || !duration || Math.abs(f.vp.total - duration) <= tol));
    if (!found.length) return { reason: 'no stream playlist found' };
    if (!ok.length) {
      if (found.some(f => f.vp.encrypted)) return { reason: 'stream is encrypted' };
      return { reason: 'no playlist matches this video\'s length' };
    }
    // which one is this player's? its setup bytes (fMP4 streams) — checked over every quality of a master
    let pick = null;
    if (inits && inits.size) {
      let tries = 0;
      outer: for (const f of ok.slice().sort((a, b) => b.order - a.order)) {
        const pls = f.vars ? f.vars.map(v => v.url) : [f.url];
        for (const vu of pls) {
          if (++tries > 24) break outer;
          const vp = await get(vu);
          if (!vp || !vp.map) continue;
          const b = await fetchBytes(vp.map.url, vp.map.range).catch(() => null);
          if (b && inits.has(moovHash(b))) { pick = f; break outer; }
        }
      }
    }
    if (!pick) {
      // closest length; a master (it has the sound) before a lone playlist; then the newest
      const d = f => (isFinite(duration) && duration ? Math.abs(f.vp.total - duration) : 0);
      const best = Math.min(...ok.map(d));
      const near = ok.filter(f => d(f) <= best + 0.5);
      // two different clips of (almost) the same length and nothing to tell them apart: guessing would copy the wrong one
      if (new Set(near.map(f => pathKey(f.url))).size > 1 && near.filter(f => f.master).length !== 1)
        return { reason: 'several clips of this length on the page, cannot tell which one is this video' };
      pick = near.sort((a, b) => (b.master - a.master) || (b.order - a.order))[0];
    }
    const vBlob = await download(pick.vp, fetchBytes);
    const blobs = [vBlob];
    if (pick.ap) blobs.push(await download(pick.ap, fetchBytes));
    return { blobs, separateAudio: !!pick.ap, ts: vBlob.type === 'video/mp2t' };
  }
  globalThis.__vcpHls = { grab, parse, moovHash };
})();
