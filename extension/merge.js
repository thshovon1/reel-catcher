// Merges captured MSE (fragmented MP4) video+audio SourceBuffer data into one playable MP4.
(function (root) {
  const u32 = (b, o) => ((b[o] << 24) | (b[o + 1] << 16) | (b[o + 2] << 8) | b[o + 3]) >>> 0;
  const w32 = (b, o, v) => { b[o] = v >>> 24; b[o + 1] = (v >>> 16) & 255; b[o + 2] = (v >>> 8) & 255; b[o + 3] = v & 255; };
  const typ = (b, o) => String.fromCharCode(b[o], b[o + 1], b[o + 2], b[o + 3]);

  function boxes(b, start, end) {
    start = start || 0; end = end === undefined ? b.length : end;
    const out = []; let o = start;
    while (o + 8 <= end) {
      let size = u32(b, o), hdr = 8; const t = typ(b, o + 4);
      if (size === 1) { size = u32(b, o + 8) * 4294967296 + u32(b, o + 12); hdr = 16; }
      else if (size === 0) size = end - o;
      if (size < hdr || o + size > end) break;
      out.push({ type: t, start: o, size, hdr });
      o += size;
    }
    return out;
  }
  function box(t, parts) {
    const len = parts.reduce((a, p) => a + p.length, 8);
    const o = new Uint8Array(len); w32(o, 0, len);
    for (let i = 0; i < 4; i++) o[4 + i] = t.charCodeAt(i);
    let off = 8; for (const p of parts) { o.set(p, off); off += p.length; }
    return o;
  }
  function concat(chunks) {
    let n = 0; for (const c of chunks) n += c.length;
    const o = new Uint8Array(n); let off = 0;
    for (const c of chunks) { o.set(c, off); off += c.length; }
    return o;
  }
  const same = (a, b) => { if (a.length !== b.length) return false; for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false; return true; };

  function parseBuffer(chunks) {
    const data = concat(chunks); let init = null; const frags = []; let moof = null;
    for (const bx of boxes(data)) {
      if (bx.type === 'moov') {
        const bytes = data.slice(bx.start, bx.start + bx.size);
        if (init && !same(init, bytes)) throw new Error('init segment changed');
        init = bytes;
      } else if (bx.type === 'moof') moof = bx;
      else if (bx.type === 'mdat' && moof) { frags.push(data.slice(moof.start, bx.start + bx.size)); frags[frags.length - 1].moofSize = moof.size; moof = null; }
    }
    return { init, frags };
  }

  function parseInit(m) {
    const kids = boxes(m, 8, m.length);
    const mvhd = kids.find(k => k.type === 'mvhd'), mvex = kids.find(k => k.type === 'mvex');
    if (!mvhd) throw new Error('no mvhd');
    const tracks = kids.filter(k => k.type === 'trak').map(tk => {
      const bytes = m.slice(tk.start, tk.start + tk.size);
      const tkk = boxes(bytes, 8, bytes.length);
      const tkhd = tkk.find(k => k.type === 'tkhd'), mdia = tkk.find(k => k.type === 'mdia');
      if (!tkhd || !mdia) throw new Error('bad trak');
      const idOff = tkhd.start + 12 + (bytes[tkhd.start + 8] === 1 ? 16 : 8);
      const mk = boxes(bytes, mdia.start + 8, mdia.start + mdia.size);
      const mdhd = mk.find(k => k.type === 'mdhd');
      const ts = u32(bytes, mdhd.start + 12 + (bytes[mdhd.start + 8] === 1 ? 16 : 8));
      return { bytes, id: u32(bytes, idOff), idOff, ts };
    });
    const trex = {};
    if (mvex) for (const t of boxes(m, mvex.start + 8, mvex.start + mvex.size))
      if (t.type === 'trex') trex[u32(m, t.start + 12)] = m.slice(t.start, t.start + t.size);
    return { mvhd: m.slice(mvhd.start, mvhd.start + mvhd.size), tracks, trex };
  }

  // how long a fragment of one track plays, in its timescale: the samples' own durations (trun), else the default
  // duration (tfhd, else the init segment's trex). 0 = not stated (then the caller guesses from the start times)
  function fragDur(f, tk, tfhd, trexDur) {
    const tf = u32(f, tfhd.start + 8) & 0xFFFFFF;
    let p = tfhd.start + 16, dflt = 0;
    if (tf & 0x01) p += 8;
    if (tf & 0x02) p += 4;
    if (tf & 0x08) dflt = u32(f, p);
    if (!dflt) dflt = trexDur || 0;
    let total = 0;
    for (const tr of tk.filter(k => k.type === 'trun')) {
      const fl = u32(f, tr.start + 8) & 0xFFFFFF, n = u32(f, tr.start + 12);
      let q = tr.start + 16;
      if (fl & 0x01) q += 4;
      if (fl & 0x04) q += 4;
      if (fl & 0x100) {
        const per = 4 * ((fl & 0x100 ? 1 : 0) + (fl & 0x200 ? 1 : 0) + (fl & 0x400 ? 1 : 0) + (fl & 0x800 ? 1 : 0));
        if (q + per * n > tr.start + tr.size) return 0;
        for (let i = 0; i < n; i++) total += u32(f, q + i * per);
      } else { if (!dflt) return 0; total += n * dflt; }
    }
    return total;
  }
  const trexDurs = info => { const o = {}; for (const [id, b] of Object.entries(info.trex || {})) if (b.length >= 24) o[id] = u32(b, 20); return o; };

  // one entry per track in the fragment (players that feed video and sound through one buffer put both in one fragment)
  function fragInfos(f, trexDur) {
    const kids = boxes(f, 8, f.moofSize);
    const mfhd = kids.find(k => k.type === 'mfhd'), trafs = kids.filter(k => k.type === 'traf');
    if (!mfhd || !trafs.length) throw new Error('unsupported fragment layout');
    return trafs.map(tr => {
      const tk = boxes(f, tr.start + 8, tr.start + tr.size);
      const tfhd = tk.find(k => k.type === 'tfhd'), tfdt = tk.find(k => k.type === 'tfdt');
      if (!tfhd || !tfdt) throw new Error('missing tfhd/tfdt');
      if (u32(f, tfhd.start + 8) & 1) throw new Error('absolute base offset');
      const ver = f[tfdt.start + 8];
      const time = ver === 1 ? u32(f, tfdt.start + 12) * 4294967296 + u32(f, tfdt.start + 16) : u32(f, tfdt.start + 12);
      const trackId = u32(f, tfhd.start + 12);
      let dur = 0; try { dur = fragDur(f, tk, tfhd, trexDur && trexDur[trackId]); } catch (_) {}
      return { trackId, tfhdOff: tfhd.start + 12, mfhdOff: mfhd.start + 12, time, dur };
    });
  }

  function merge(buffers, duration) {
    const parsed = buffers.map(b => parseBuffer(b.chunks)).filter(p => p.init && p.frags.length);
    if (!parsed.length || parsed.length > 2) throw new Error('unsupported buffer layout');
    const used = new Set(), traks = [], trexes = [], items = [], tsOf = {}, byTrack = {}, spanOf = {};
    let mvhd = null;
    parsed.forEach(p => {
      const info = parseInit(p.init); if (!mvhd) mvhd = info.mvhd;
      const remap = {};
      info.tracks.forEach(t => {
        let id = t.id;
        if (used.has(id)) {
          if (info.tracks.length > 1) throw new Error('track id clash');
          id = Math.max(...used) + 1; w32(t.bytes, t.idOff, id);
        }
        remap[t.id] = id; used.add(id); tsOf[id] = t.ts; traks.push(t.bytes);
        const tr = info.trex[t.id];
        if (tr) { const c = tr.slice(); w32(c, 12, id); trexes.push(c); }
      });
      const seen = new Set(), td = trexDurs(info);
      p.frags.forEach(f => {
        const fis = fragInfos(f, td);
        const parts = fis.map(fi => {
          const id = remap[fi.trackId]; if (id === undefined) throw new Error('unknown track');
          return { fi, id };
        });
        const key = parts.map(x => x.id + ':' + x.fi.time).join('|'); if (seen.has(key)) return; seen.add(key);
        parts.forEach(({ fi, id }) => {
          if (id !== fi.trackId) w32(f, fi.tfhdOff, id);
          (byTrack[id] = byTrack[id] || []).push(fi.time / tsOf[id]);
          (spanOf[id] = spanOf[id] || []).push(fi.dur ? [fi.time / tsOf[id], (fi.time + fi.dur) / tsOf[id]] : null);
        });
        items.push({ id: parts[0].id, t: Math.min(...parts.map(x => x.fi.time / tsOf[x.id])), f, mfhdOff: fis[0].mfhdOff });
      });
    });
    // coverage check per track
    for (const id of used) {
      const ts = (byTrack[id] || []).slice().sort((a, b) => a - b);
      if (!ts.length) throw new Error('empty track');
      if (ts[0] > 1.5) throw new Error('does not start at 0');
      const sp = spanOf[id] || [];
      if (sp.length && sp.every(Boolean)) {                 // real lengths known: the pieces must join up to the end
        sp.sort((a, b) => a[0] - b[0]);
        let pos = sp[0][0];
        for (const [a, b] of sp) { if (a > pos + 0.35) throw new Error('gap in data'); pos = Math.max(pos, b); }
        if (isFinite(duration) && duration > 0 && pos < duration - 0.7) throw new Error('not fully buffered');
      } else if (ts.length > 1) {
        const gaps = ts.slice(1).map((x, i) => x - ts[i]);
        const med = gaps.slice().sort((a, b) => a - b)[gaps.length >> 1];
        if (gaps.some(g => g > med * 1.6 + 0.05)) throw new Error('gap in data');
        if (isFinite(duration) && duration > 0 && ts[ts.length - 1] + med < duration - 0.7) throw new Error('not fully buffered');
      }
    }
    items.sort((a, b) => a.t - b.t || a.id - b.id);
    w32(mvhd, mvhd.length - 4, Math.max(...used) + 1);
    const moov = box('moov', [mvhd, ...traks, box('mvex', trexes)]);
    const brand = s => Uint8Array.from([...s].map(c => c.charCodeAt(0)));
    const ftyp = box('ftyp', [brand('isom'), new Uint8Array([0, 0, 2, 0]), brand('isom'), brand('iso6'), brand('avc1'), brand('mp41')]);
    items.forEach((it, i) => w32(it.f, it.mfhdOff, i + 1));
    return concat([ftyp, moov, ...items.map(i => i.f)]);
  }

  // Fingerprints of the exact video that was played: several 256-byte windows taken from different
  // fragments. Low-variety windows are skipped, so a weak fingerprint can never match the wrong video.
  function sigsOf(chunks) {
    const data = concat(chunks), mdats = []; let seenMoof = false;
    for (const bx of boxes(data)) {
      if (bx.type === 'moof') seenMoof = true;
      else if (bx.type === 'mdat' && seenMoof) { mdats.push(bx); seenMoof = false; }
    }
    const idx = [...new Set([0, mdats.length >> 1, mdats.length - 1])].filter(i => i >= 0 && i < mdats.length);
    const sigs = [];
    for (const i of idx) {
      const st = mdats[i].start + mdats[i].hdr, len = mdats[i].size - mdats[i].hdr;
      if (len < 700) continue;
      for (const frac of [0.5, 0.3, 0.7, 0.2, 0.8]) {
        const w = data.slice(st + Math.floor(len * frac) - 128, st + Math.floor(len * frac) + 128);
        if (new Set(w).size >= 64) { sigs.push(w); break; }
      }
    }
    return sigs.length >= Math.min(2, mdats.length) ? sigs : [];
  }
  function find(hay, needle) {
    const n = needle.length;
    let i = hay.indexOf(needle[0]);
    while (i !== -1 && i + n <= hay.length) {
      let k = 1; while (k < n && hay[i + k] === needle[k]) k++;
      if (k === n) return i;
      i = hay.indexOf(needle[0], i + 1);
    }
    return -1;
  }
  // Partial capture + complete candidate files -> picks the files that contain what was played, then merges them.
  function rescue(buffers, files, duration) {
    const picked = [];
    for (const b of buffers) {
      const sigs = sigsOf(b.chunks);
      if (!sigs.length) throw new Error('could not verify the video');
      const f = files.find(x => sigs.every(sg => find(x, sg) !== -1));
      if (!f) throw new Error('full video file not found');
      picked.push({ chunks: [f] });
    }
    return merge(picked, duration);
  }

  // Start times (seconds) of the fragments held for each track — used to see which parts are still missing
  function starts(chunks) {
    const p = parseBuffer(chunks);
    if (!p.init) return null;
    const info = parseInit(p.init), ts = {}, per = {};
    info.tracks.forEach(t => { ts[t.id] = t.ts; per[t.id] = new Set(); });
    for (const f of p.frags) {
      try { for (const fi of fragInfos(f)) if (per[fi.trackId]) per[fi.trackId].add(fi.time / ts[fi.trackId]); } catch (_) {}
    }
    return Object.values(per).map(s => [...s].sort((a, b) => a - b));
  }
  // The same with each fragment's real length: per track a sorted list of [start, end] seconds, or null for a track
  // whose fragments don't all say how long they are (then the start times are all there is to go on)
  function spans(chunks) {
    const p = parseBuffer(chunks);
    if (!p.init) return null;
    const info = parseInit(p.init), td = trexDurs(info), ts = {}, per = {};
    info.tracks.forEach(t => { ts[t.id] = t.ts; per[t.id] = new Map(); });
    for (const f of p.frags) {
      try { for (const fi of fragInfos(f, td)) if (per[fi.trackId]) per[fi.trackId].set(fi.time, fi.dur ? [fi.time / ts[fi.trackId], (fi.time + fi.dur) / ts[fi.trackId]] : null); } catch (_) {}
    }
    return Object.values(per).map(m => { const l = [...m.values()]; return l.length && l.every(Boolean) ? l.sort((a, b) => a[0] - b[0]) : null; });
  }

  // The same, one candidate file at a time (so downloading can stop as soon as the right files have turned up):
  // offer(file) → true once every buffer has its file; result() merges them.
  function rescuer(buffers, duration) {
    const want = buffers.map(b => sigsOf(b.chunks));
    if (want.some(s => !s.length)) throw new Error('could not verify the video');
    const got = buffers.map(() => null);
    return {
      offer(f) {
        for (let i = 0; i < want.length; i++) if (!got[i] && want[i].every(sg => find(f, sg) !== -1)) got[i] = f;
        return got.every(Boolean);
      },
      result() { return merge(got.map(f => ({ chunks: [f] })), duration); }
    };
  }

  root.__vcpMerge = merge;
  root.__vcpRescuer = rescuer;
  root.__vcpStarts = starts;
  root.__vcpSpans = spans;
  root.__vcpRescue = rescue;
  if (typeof module !== 'undefined') { module.exports = merge; module.exports.rescue = rescue; module.exports.rescuer = rescuer; }
})(typeof window !== 'undefined' ? window : globalThis);
