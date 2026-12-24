// Reel Catcher — DASH (.mpd) support: reads a manifest, finds the one that belongs to the player being copied, and
// downloads the clip's segments directly (no need for the player to load anything). Loaded with content.js.
// No DOM needed (a tiny XML reader is included), so it is tested in plain Node.
(function (root) {
  // ---------- a small XML reader: elements, attributes, text; enough for MPD manifests ----------
  const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
  const dec = s => s.replace(/&(#x[0-9a-f]+|#\d+|\w+);/gi, (m, e) => e[0] === '#'
    ? String.fromCodePoint(e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10)) : (ENT[e] !== undefined ? ENT[e] : m));
  function xml(text) {
    const top = { name: '#doc', attrs: {}, kids: [], text: '' }, stack = [top];
    const re = /<!--[\s\S]*?-->|<!\[CDATA\[([\s\S]*?)\]\]>|<\?[\s\S]*?\?>|<!DOCTYPE[^>]*>|<\/\s*([^\s>]+)\s*>|<([^\s/>]+)((?:\s+[^\s=/>]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(\/?)>|([^<]+)/gi;
    let m;
    while ((m = re.exec(text))) {
      const cur = stack[stack.length - 1];
      if (m[1] !== undefined) cur.text += m[1];
      else if (m[2]) { if (stack.length > 1) stack.pop(); }
      else if (m[3]) {
        const el = { name: m[3].replace(/^.*:/, ''), attrs: {}, kids: [], text: '' };
        const ar = /([^\s=]+)\s*=\s*("([^"]*)"|'([^']*)')/g; let a;
        while ((a = ar.exec(m[4] || ''))) el.attrs[a[1].replace(/^.*:/, '')] = dec(a[3] !== undefined ? a[3] : a[4]);
        cur.kids.push(el);
        if (!m[5]) stack.push(el);
      } else if (m[6]) cur.text += dec(m[6]);
    }
    return top;
  }
  const kids = (el, n) => (el ? el.kids.filter(k => k.name === n) : []);
  const kid = (el, n) => kids(el, n)[0] || null;

  // ISO 8601 duration (PT1H2M3.5S) → seconds
  const isoDur = s => {
    const m = /^P(?:(\d+(?:\.\d+)?)D)?(?:T(?:(\d+(?:\.\d+)?)H)?(?:(\d+(?:\.\d+)?)M)?(?:(\d+(?:\.\d+)?)S)?)?$/.exec(String(s || '').trim());
    return m ? (+m[1] || 0) * 86400 + (+m[2] || 0) * 3600 + (+m[3] || 0) * 60 + (+m[4] || 0) : NaN;
  };
  const resolve = (u, base) => { try { return new URL(u, base).href; } catch (_) { return u; } };
  const baseOf = (el, base) => { const b = kid(el, 'BaseURL'); return b && b.text.trim() ? resolve(b.text.trim(), base) : base; };
  const range = s => { const m = /^(\d+)-(\d+)$/.exec(String(s || '').trim()); return m ? { off: +m[1], len: +m[2] - +m[1] + 1 } : null; };
  // $RepresentationID$ $Number%05d$ $Time$ $Bandwidth$ $$
  const fill = (t, v) => t.replace(/\$(RepresentationID|Number|Time|Bandwidth|)(?:%0(\d+)d)?\$/g, (m, k, w) => {
    if (!k) return '$';
    const x = String(v[k] !== undefined ? v[k] : m);
    return w ? x.padStart(+w, '0') : x;
  });
  // SegmentTemplate/SegmentBase/SegmentList given on the AdaptationSet are inherited (and overridden) by each Representation
  const merged = (a, b) => (!a ? b : !b ? a : { name: b.name, attrs: Object.assign({}, a.attrs, b.attrs),
    kids: b.kids.length ? b.kids : a.kids, text: '' });

  function segmentsOf(rep, set, periodDur, base) {
    const v = { RepresentationID: rep.attrs.id || '', Bandwidth: rep.attrs.bandwidth || '' };
    const tpl = merged(kid(set, 'SegmentTemplate'), kid(rep, 'SegmentTemplate'));
    if (tpl) {
      const A = tpl.attrs, ts = +A.timescale || 1, start = A.startNumber !== undefined ? +A.startNumber : 1, pto = +A.presentationTimeOffset || 0;
      const init = A.initialization ? { url: resolve(fill(A.initialization, v), base) } : null;
      const segs = [], tl = kid(tpl, 'SegmentTimeline');
      if (tl) {
        let t = 0, n = start;
        const S = kids(tl, 'S');
        S.forEach((s, i) => {
          if (s.attrs.t !== undefined) t = +s.attrs.t;
          const d = +s.attrs.d; let r = +s.attrs.r || 0;
          if (r < 0) {                                // repeat until the next S (or the end of the period)
            const next = S[i + 1] && S[i + 1].attrs.t !== undefined ? +S[i + 1].attrs.t : pto + periodDur * ts;
            r = Math.max(0, Math.ceil((next - t) / d) - 1);
          }
          for (let k = 0; k <= r && segs.length < 20000; k++) { segs.push({ url: resolve(fill(A.media, Object.assign({ Number: n, Time: t }, v)), base), t: (t - pto) / ts }); t += d; n++; }
        });
      } else if (A.duration) {
        const d = +A.duration, count = Math.ceil(periodDur * ts / d - 1e-6);
        if (!isFinite(count) || count <= 0 || count > 20000) return null;
        for (let k = 0; k < count; k++) segs.push({ url: resolve(fill(A.media, Object.assign({ Number: start + k, Time: k * d }, v)), base), t: k * d / ts });
      } else return null;
      return { init, segs };
    }
    const list = merged(kid(set, 'SegmentList'), kid(rep, 'SegmentList'));
    if (list) {
      const ini = kid(list, 'Initialization');
      const init = ini ? { url: ini.attrs.sourceURL ? resolve(ini.attrs.sourceURL, base) : base, range: range(ini.attrs.range) } : null;
      const segs = kids(list, 'SegmentURL').map(s => ({ url: s.attrs.media ? resolve(s.attrs.media, base) : base, range: range(s.attrs.mediaRange) }));
      return segs.length ? { init, segs } : null;
    }
    // SegmentBase or nothing: the whole clip is one file at the BaseURL (Instagram / Facebook style)
    const sb = merged(kid(set, 'SegmentBase'), kid(rep, 'SegmentBase'));
    const ini = sb && kid(sb, 'Initialization');
    return { whole: true, init: { url: base, range: ini ? range(ini.attrs.range) : null }, segs: [{ url: base }] };
  }

  // the clip's tracks: one entry per Representation
  function parse(text, url) {
    const doc = xml(text), mpd = kid(doc, 'MPD');
    if (!mpd) throw new Error('not a DASH manifest');
    const live = mpd.attrs.type === 'dynamic';
    const total = isoDur(mpd.attrs.mediaPresentationDuration);
    const base0 = baseOf(mpd, url || (typeof location !== 'undefined' ? location.href : 'https://invalid/'));
    const periods = kids(mpd, 'Period');
    // several periods are usually ads stitched in: keep the longest one
    let best = null;
    periods.forEach((p, i) => {
      const nx = periods[i + 1], st = isoDur(p.attrs.start) || 0;
      let d = isoDur(p.attrs.duration);
      if (!isFinite(d)) d = nx && isFinite(isoDur(nx.attrs.start)) ? isoDur(nx.attrs.start) - st : (isFinite(total) ? total - st : NaN);
      if (!best || (d || 0) > (best.d || 0)) best = { p, d };
    });
    const reps = [];
    let encrypted = false;
    if (best) {
      const pBase = baseOf(best.p, base0);
      for (const set of kids(best.p, 'AdaptationSet')) {
        if (kid(set, 'ContentProtection')) { encrypted = true; continue; }
        const sBase = baseOf(set, pBase);
        for (const rep of kids(set, 'Representation')) {
          if (kid(rep, 'ContentProtection')) { encrypted = true; continue; }
          const mime = rep.attrs.mimeType || set.attrs.mimeType || '';
          const ct = set.attrs.contentType || mime.split('/')[0] || (rep.attrs.width || set.attrs.width ? 'video' : rep.attrs.audioSamplingRate || set.attrs.audioSamplingRate ? 'audio' : '');
          if (ct !== 'video' && ct !== 'audio') continue;
          const s = segmentsOf(rep, set, best.d, baseOf(rep, sBase));
          if (!s) continue;
          reps.push({ type: ct, id: rep.attrs.id || '', set, mime, codecs: rep.attrs.codecs || set.attrs.codecs || '',
            bw: +rep.attrs.bandwidth || 0, height: +(rep.attrs.height || set.attrs.height) || 0, width: +(rep.attrs.width || set.attrs.width) || 0, ...s });
        }
      }
    }
    return { live, encrypted, duration: isFinite(best && best.d) ? best.d : total, reps };
  }

  // fingerprint of a clip's setup (the "moov" box): the same for the file and for what the player was fed
  function moovHash(u8) {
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
  }

  // Chat apps play H.264 + AAC; other codecs get re-encoded later, so at the same size H.264 is preferred
  const vScore = r => r.height * 10 + (/^avc1|^avc3/.test(r.codecs) ? 5 : 0) + r.bw / 1e9;
  const aScore = r => r.bw + (/^mp4a/.test(r.codecs) ? 1e3 : 0);

  // Download the clip. o: { manifests: [{ text, url }], duration, inits: Set of moovHash (what this player was fed),
  //   fetchBytes(url, range) → Uint8Array|null, maxBytes, onProgress(p), signal }
  async function grab(o) {
    const why = [];
    const cands = [];
    for (const m of o.manifests || []) {
      let p; try { p = parse(m.text, m.url); } catch (e) { why.push(e.message); continue; }
      if (p.live) { why.push('live stream'); continue; }
      if (!p.reps.length) { why.push(p.encrypted ? 'stream is encrypted' : 'no usable tracks'); continue; }
      if (isFinite(o.duration) && isFinite(p.duration) && Math.abs(p.duration - o.duration) > 1.5) continue;
      cands.push(Object.assign(p, { t: m.t || 0 }));
    }
    if (!cands.length) return { reason: why.length ? why[why.length - 1] : 'no manifest for this video' };
    const getInit = async r => {
      if (r._init !== undefined) return r._init;
      const rg = r.init && (r.init.range || (r.whole ? { off: 0, len: 262144 } : null));
      const b = r.init ? await o.fetchBytes(r.init.url, rg) : null;
      return (r._init = b ? moovHash(b) : '');
    };
    // which manifest is this player's? its setup bytes match what the player was fed
    // A feed (Instagram) carries the manifests of MANY clips, often of about the same length, and preloads the
    // next ones — so the length alone (or "the newest") copied another reel. Only a manifest whose setup bytes
    // match what this player was fed is used. Sound first: one check per clip (a clip has one sound track but several
    // picture qualities), so many more clips can be looked at.
    let pick = null, matchedSets = null;
    if (!(o.inits && o.inits.size)) return { reason: 'cannot tell which manifest is this player\'s (nothing captured from it yet)' };
    let tries = 0;
    const order = c => c.reps.slice().sort((a, b) => (a.type === 'audio' ? 0 : 1) - (b.type === 'audio' ? 0 : 1));
    outer: for (const c of cands.slice().sort((a, b) => b.t - a.t)) {
      for (const r of order(c)) {
        if (++tries > 48) break outer;
        const h = await getInit(r).catch(() => '');
        if (h && o.inits.has(h)) { pick = c; matchedSets = new Set(c.reps.filter(x => x.set === r.set || x.type !== r.type).map(x => x.set)); break outer; }
      }
    }
    if (!pick) return { reason: 'no manifest matches this player' };
    const pool = matchedSets ? pick.reps.filter(r => matchedSets.has(r.set)) : pick.reps;
    const D = isFinite(pick.duration) ? pick.duration : o.duration;
    const max = o.maxBytes || 200 * 1048576;
    const fits = r => !(r.bw && isFinite(D)) || r.bw * D / 8 < max * 0.8;
    const vids = pool.filter(r => r.type === 'video').sort((a, b) => vScore(b) - vScore(a));
    const auds = pool.filter(r => r.type === 'audio').sort((a, b) => aScore(b) - aScore(a));
    const v = vids.find(fits) || vids[vids.length - 1], a = auds.find(fits) || auds[auds.length - 1];
    const tracks = [v, a].filter(Boolean);
    if (!tracks.length) return { reason: 'no usable tracks' };
    // all pieces, 6 at a time
    const jobs = [];
    tracks.forEach((r, ti) => {
      if (!r.whole && r.init) jobs.push({ ti, i: -1, url: r.init.url, range: r.init.range });
      r.segs.forEach((s, i) => jobs.push({ ti, i, url: s.url, range: s.range }));
    });
    const out = tracks.map(r => ({ r, init: null, segs: new Array(r.segs.length) }));
    let next = 0, done = 0, bytes = 0, fail = '';
    await Promise.all(Array.from({ length: Math.min(6, jobs.length) }, async () => {
      while (next < jobs.length && !fail) {
        const j = jobs[next++];
        if (o.signal && o.signal.aborted) { fail = 'Cancelled'; return; }
        let b = null;
        for (let k = 0; k < 2 && !b; k++) b = await o.fetchBytes(j.url, j.range).catch(e => { if (o.signal && o.signal.aborted) fail = 'Cancelled'; return null; });
        if (!b) { fail = fail || 'a segment could not be downloaded'; return; }
        bytes += b.length;
        if (bytes > max) { fail = 'too large (over ' + Math.round(max / 1048576) + ' MB)'; return; }
        if (j.i < 0) out[j.ti].init = b; else out[j.ti].segs[j.i] = b;
        done++; if (o.onProgress) try { o.onProgress(done / jobs.length); } catch (_) {}
      }
    }));
    if (fail) return { reason: fail, cancelled: fail === 'Cancelled' };
    return { blobs: out.map(x => new Blob([x.init, ...x.segs].filter(Boolean), { type: (x.r.mime || 'video/mp4').split(';')[0] })),
      info: v ? (v.height ? v.height + 'p' : '') + (v.codecs ? ' ' + v.codecs.split('.')[0] : '') : 'audio' };
  }

  root.__vcpDash = { parse, grab, moovHash, xml, isoDur };
})(typeof window !== 'undefined' ? window : globalThis);
