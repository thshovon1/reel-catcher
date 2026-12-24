// Reel Catcher — media check (converter worker): what is really inside a video file, and what it takes to make it an MP4 that
// players, editors and upload forms commonly accept: H.264 (8 bit, 4:2:0) with AAC, in one piece, index first.
// Nothing here can promise that a website takes a file.
(root => {
  const M = root.RCCore, NAMES = { avc: 'H.264', hevc: 'HEVC', vp9: 'VP9', vp8: 'VP8', av1: 'AV1', aac: 'AAC', opus: 'Opus', mp3: 'MP3', vorbis: 'Vorbis', flac: 'FLAC', ac3: 'AC-3', eac3: 'E-AC-3' };
  const PROFILES = { 66: 'Baseline', 77: 'Main', 88: 'Extended', 100: 'High', 110: 'High 10', 122: 'High 4:2:2', 244: 'High 4:4:4', 44: 'CAVLC 4:4:4' };
  const BOXES = /^(?:ftyp|styp|moov|moof|mdat|free|skip|wide|mfra|sidx|ssix|uuid|emsg|prft|pdin|meta|udta|pnot|PICT)$/;
  const view = async (blob, a, b) => new DataView(await blob.slice(a, b).arrayBuffer()), tag = (d, o) => String.fromCharCode(d.getUint8(o), d.getUint8(o + 1), d.getUint8(o + 2), d.getUint8(o + 3));
  async function top(blob) {                       // the outermost boxes: type, place, size
    const out = []; let at = 0;
    while (at + 8 <= blob.size && out.length < 20000) {
      const h = await view(blob, at, Math.min(blob.size, at + 16)), type = tag(h, 4); let n = h.getUint32(0);
      if (n === 1 && h.byteLength >= 16) n = Number(h.getBigUint64(8)); else if (n === 0) n = blob.size - at;
      // something else behind a whole file (a tag, padding) is no reason to doubt the file
      if (n < 8 || !BOXES.test(type)) { const whole = out.some(b => b.type === 'moov') && out.some(b => b.type === 'mdat'); out.push({ type: whole ? 'tail' : '?', at, size: blob.size - at }); at = blob.size; break; }
      out.push({ type, at, size: n }); at += n;
    }
    return { list: out, end: at };
  }
  function* inside(d, a, b) { while (a + 8 <= b) { let n = d.getUint32(a), h = 8; if (n === 1) { n = Number(d.getBigUint64(a + 8)); h = 16; } else if (n === 0) n = b - a; if (n < h || a + n > b) return; yield { type: tag(d, a + 4), a: a + h, b: a + n }; a += n; } }
  const find = (d, a, b, ...path) => { let box = { a, b }; for (const t of path) { let hit = null; for (const x of inside(d, box.a, box.b)) if (x.type === t) { hit = x; break; } if (!hit) return null; box = hit; } return box; };
  function track(d, t, size) {
    const o = {}, hd = find(d, t.a, t.b, 'mdia', 'hdlr'), tk = find(d, t.a, t.b, 'tkhd'), md = find(d, t.a, t.b, 'mdia', 'mdhd'), st = find(d, t.a, t.b, 'mdia', 'minf', 'stbl');
    o.kind = hd ? { vide: 'video', soun: 'audio' }[tag(d, hd.a + 8)] || 'other' : 'other'; if (!st || !md || !tk) return o;
    const v1 = d.getUint8(md.a) === 1, scale = d.getUint32(md.a + (v1 ? 20 : 12)); o.dur = (v1 ? Number(d.getBigUint64(md.a + 24)) : d.getUint32(md.a + 16)) / (scale || 1);
    const m = tk.a + (d.getUint8(tk.a) === 1 ? 52 : 40), A = d.getInt32(m) / 65536, B = d.getInt32(m + 4) / 65536; o.rotation = (Math.round(Math.atan2(B, A) * 2 / Math.PI) * 90 + 360) % 360;
    const el = find(d, t.a, t.b, 'edts', 'elst'); if (el) { const n = d.getUint32(el.a + 4), long = d.getUint8(el.a) === 1; o.edits = n; if (n && !long && d.getInt32(el.a + 12) === -1) o.emptyStart = d.getUint32(el.a + 8); }
    const sd = find(d, st.a, st.b, 'stsd'); if (sd) {
      const e = [...inside(d, sd.a + 8, sd.b)][0]; if (e) {
        o.entry = e.type; const at = e.a + (o.kind === 'video' ? 78 : 28);
        for (const c of inside(d, at, e.b)) {
          if (c.type === 'avcC') { o.profile = d.getUint8(c.a + 1); o.level = d.getUint8(c.a + 3) / 10; }
          if (c.type === 'colr' && tag(d, c.a) === 'nclx') o.transfer = d.getUint16(c.a + 6);
          if (c.type === 'esds') { let p = c.a + 4; const next = () => { const t = d.getUint8(p++); let n = 0, x; do { x = d.getUint8(p++); n = n << 7 | x & 127; } while (x & 128); return [t, n]; }; try { if (next()[0] === 3) { const f = d.getUint8(p + 2); p += 3 + (f & 128 ? 2 : 0) + (f & 32 ? 2 : 0); if (next()[0] === 4) { o.oti = d.getUint8(p); p += 13; if (next()[0] === 5) o.aot = d.getUint8(p) >> 3; } } } catch { /* an odd header is not a reason to stop */ } }
        }
        if (o.kind === 'audio') { o.channels = d.getUint16(e.a + 16); o.rate = d.getUint32(e.a + 24) >>> 16; }
      }
    }
    const ts = find(d, st.a, st.b, 'stts'); if (ts) {
      const n = d.getUint32(ts.a + 4), runs = []; let all = 0, units = 0; for (let i = 0; i < n && ts.a + 16 + i * 8 <= ts.b; i++) { const c = d.getUint32(ts.a + 8 + i * 8), u = d.getUint32(ts.a + 12 + i * 8); all += c; units += c * u; runs.push([c, u]); }
      o.samples = all; if (all && units) { o.fps = all / (units / scale); const mean = units / all, odd = runs.reduce((a, [c, u], i) => a + (Math.abs(u - mean) > mean * .1 && !(i === n - 1 && c === 1) ? c : 0), 0); o.vfr = odd > Math.max(1, all * .02); }
      const ss = find(d, st.a, st.b, 'stss'); if (ss && o.fps) { const k = d.getUint32(ss.a + 4); let gap = 0, last = 1; for (let i = 0; i < k && ss.a + 12 + i * 4 <= ss.b; i++) { const s = d.getUint32(ss.a + 8 + i * 4); gap = Math.max(gap, s - last); last = s; } o.keyGap = Math.max(gap, all + 1 - last) / o.fps; }
    }
    for (const [name, w] of [['stco', 4], ['co64', 8]]) { const c = find(d, st.a, st.b, name); if (c) { const n = d.getUint32(c.a + 4); let max = 0; for (let i = 0; i < n && c.a + 8 + (i + 1) * w <= c.b; i++) max = Math.max(max, w === 4 ? d.getUint32(c.a + 8 + i * 4) : Number(d.getBigUint64(c.a + 8 + i * 8))); if (n && max >= size) o.beyond = true; } }
    return o;
  }
  // does an MP4 or MOV lack its end? (for the note on what is made from it)
  async function isCut(blob) {
    const head = blob.size > 12 ? tag(await view(blob, 0, 12), 4) : ''; if (!['ftyp', 'moov', 'styp'].includes(head)) return false;
    const { list, end } = await top(blob), moov = list.find(b => b.type === 'moov'); if (!moov || end > blob.size || list.some(b => b.type === '?')) return true;
    if (moov.size > 1e8) return false; const d = await view(blob, moov.at, moov.at + moov.size); return [...inside(d, 8, d.byteLength)].some(b => b.type === 'trak' && track(d, b, blob.size).beyond);
  }
  // what is in the file: { container, fast, pieces, cut, video, audio, need, issues, notes, label }. need: '' | 'remux' | 'audio' | 'video'
  async function look(blob) {
    const r = { size: blob.size, container: 'other', fast: false, pieces: false, cut: false, issues: [], notes: [] }, head = blob.size > 12 ? await view(blob, 0, 12) : null, iso = head && (tag(head, 4) === 'ftyp' || tag(head, 4) === 'moov' || tag(head, 4) === 'styp');
    let vt = null, at = null;
    if (iso) {
      const { list, end } = await top(blob), moov = list.find(b => b.type === 'moov'), mdat = list.findIndex(b => b.type === 'mdat'), brand = tag(head, 8);
      r.container = brand === 'qt  ' ? 'mov' : 'mp4'; r.pieces = list.some(b => b.type === 'moof'); r.fast = !!moov && list.indexOf(moov) < (mdat < 0 ? 1e9 : mdat); r.cut = !moov || end > blob.size || list.some(b => b.type === '?');
      if (moov && moov.size < 1e8 && moov.at + moov.size <= blob.size) {
        const d = await view(blob, moov.at, moov.at + moov.size), mv = find(d, 8, d.byteLength, 'mvhd'), tracks = [...inside(d, 8, d.byteLength)].filter(b => b.type === 'trak').map(t => track(d, t, blob.size));
        vt = tracks.find(t => t.kind === 'video'); at = tracks.find(t => t.kind === 'audio'); r.tracks = tracks.length; if (tracks.some(t => t.beyond)) r.cut = true;
        if (mv) { const v1 = d.getUint8(mv.a) === 1, s = d.getUint32(mv.a + (v1 ? 20 : 12)); r.header = (v1 ? Number(d.getBigUint64(mv.a + 24)) : d.getUint32(mv.a + 16)) / (s || 1); }
      }
    }
    if (r.cut) { r.issues.push({ code: 'cut', text: 'The file is incomplete: its end is missing' }); r.need = 'none'; r.label = 'Incomplete file'; return r; }
    const input = new M.Input({ source: new M.BlobSource(blob), formats: M.formats }), v = await input.getPrimaryVideoTrack(), a = await input.getPrimaryAudioTrack(); if (!v) throw new Error('no video track');
    if (!iso) r.container = (await input.getFormat?.().catch?.(() => null))?.name?.toLowerCase() || (/webm/.test(blob.type) ? 'webm' : 'other');
    const start = await v.getFirstTimestamp(), dur = await v.computeDuration() - start;
    r.video = { codec: v.codec || 'unknown', profile: vt?.profile, level: vt?.level, w: v.displayWidth, h: v.displayHeight, coded: [v.codedWidth, v.codedHeight], rotation: vt?.rotation ?? v.rotation ?? 0, fps: vt?.fps || (await v.computePacketStats(200)).averagePacketRate, vfr: !!vt?.vfr, keyGap: vt?.keyGap, start, dur };
    if (a) { const s = await a.getFirstTimestamp(); r.audio = { codec: a.codec || (vt && at?.entry) || 'unknown', aot: at?.aot, channels: a.numberOfChannels, rate: a.sampleRate, start: s, dur: await a.computeDuration() - s }; }
    const V = r.video, A = r.audio, add = (code, need, text) => r.issues.push({ code, need, text });
    if (r.container !== 'mp4') add('container', 'remux', 'It is a ' + r.container.toUpperCase() + ' file, not MP4');
    else if (r.pieces) add('pieces', 'remux', 'The MP4 is stored in streaming pieces, which some upload forms refuse');
    else if (!r.fast) add('index', 'remux', 'The index is at the end of the file, so playback and uploads start late');
    if (r.container === 'mp4' && !r.pieces && r.header !== undefined && Math.abs(r.header - Math.max(V.dur + V.start, A ? A.dur + A.start : 0)) > 1) add('length', 'remux', 'The length written in the file is wrong');
    if (V.codec !== 'avc') add('codec', 'video', (NAMES[V.codec] || V.codec) + ' video: older players and some sites need H.264');
    else if ([110, 122, 244, 44].includes(V.profile)) add('profile', 'video', 'H.264 ' + PROFILES[V.profile] + ' colours: most players need 8-bit 4:2:0');
    if (V.w % 2 || V.h % 2) add('odd', 'video', 'The picture size ' + V.w + '×' + V.h + ' is not even');
    if (A && A.codec !== 'aac') add('sound', 'audio', (NAMES[A.codec] || A.codec) + ' sound: many upload forms and Apple players need AAC');
    if (V.vfr) r.notes.push('Pictures are unevenly timed (variable frame rate)');
    if (V.rotation) r.notes.push('Turned ' + V.rotation + '° by a note in the file, not in the pictures');
    if (V.keyGap > 10) r.notes.push('Few key pictures: jumping is only exact to about ' + Math.round(V.keyGap) + ' s');
    if (A && Math.abs(A.start - V.start) > .1) r.notes.push('Sound starts ' + Math.abs(A.start - V.start).toFixed(2) + ' s ' + (A.start > V.start ? 'after' : 'before') + ' the picture');
    if (A && A.aot && A.aot !== 2) r.notes.push('The sound is ' + (A.aot === 5 || A.aot === 29 ? 'HE-AAC' : 'a rare kind of AAC') + ', not AAC-LC');
    r.need = ['video', 'audio', 'remux'].find(n => r.issues.some(i => i.need === n)) || '';
    r.label = r.container.toUpperCase() + ' · ' + (NAMES[V.codec] || V.codec) + (V.profile && PROFILES[V.profile] ? ' ' + PROFILES[V.profile] : '') + (A ? ' + ' + (NAMES[A.codec] || A.codec) : ', no sound') + ' · ' + V.w + '×' + V.h + ' · ' + +V.fps.toFixed(1) + ' fps';
    return r;
  }
  // The least change that makes a file compatible. how: 'least' | 'full' (everything written anew, the last resort)
  async function make(blob, how, progress, signal) {
    const fail = (text, code) => Object.assign(new Error(text), { code }), before = await look(blob), full = how === 'full';
    if (before.cut) throw fail('This file is incomplete, so a compatible copy would miss its end. Capture the clip again.', 'cut');
    const { video: V, audio: A } = before, needs = n => before.issues.some(i => i.need === n), why = before.issues.map(i => i.text), pick = { w: V.w, h: V.h, dur: V.dur, before: before.label, why };
    if (!before.need && !full) return { blob, did: 'nothing', info: 'already compatible, unchanged', ...pick, after: before.label };
    const again = full || needs('video'), aac = A && await M.canAudio('aac', { numberOfChannels: Math.min(2, A.channels || 2), sampleRate: A.rate, bitrate: 128000 }), sound = A && (needs('audio') || full && (aac || A.codec !== 'aac'));   // AAC that cannot be written anew here is copied: it is what is wanted anyway
    if (again && !await M.canVideo('avc')) throw fail('This browser cannot write H.264 video, so a compatible copy cannot be made here. The original is unchanged.', 'codec');
    if (sound && !aac) throw fail('This browser cannot write AAC sound, and ' + (NAMES[A.codec] || A.codec) + ' sound is what stops this clip from being compatible. Export the original with its sound, or a muted MP4.', 'audio');
    const fps = Math.min(60, Math.max(1, Math.round(V.fps || 30))), video = !again ? {} : Object.assign({ codec: 'avc', forceTranscode: true, width: M.even(V.w), height: M.even(V.h), fit: 'fill' }, full ? { frameRate: fps, keyFrameInterval: 2, allowRotationMetadata: false, bitrate: Math.round(Math.max(1e6, Math.min(12e6, V.w * V.h * fps * .11))) } : {});
    if (again && (V.rotation || V.w % 2 || V.h % 2 || [110, 122, 244, 44].includes(V.profile))) {   // the picture itself changes: write it in the ordinary colour range
      delete video.width; delete video.height; delete video.fit; Object.assign(video, FrameReader.scaled(M.even(V.w), M.even(V.h)));
    }
    const out = await M.encode(blob, { video, audio: !A ? { discard: true } : sound ? Object.assign({ codec: 'aac', forceTranscode: true, bitrate: 128000 }, A.channels > 2 ? { numberOfChannels: 2 } : {}) : {} }, p => progress(again ? 'Converting the video' : sound ? 'Converting the sound' : 'Repacking', p), signal), after = await look(out);
    if (after.cut || after.need || !!after.audio !== !!A || Math.abs(after.video.dur - V.dur) > Math.max(.25, 2 / fps) || A && Math.abs(after.audio.start - after.video.start - (A.start - V.start)) > .12) throw fail('The compatible copy did not pass its check, so it was thrown away. The original is unchanged.', 'check');
    return { blob: out, did: full ? 'full' : again ? 'video' : sound ? 'audio' : 'remux', info: full ? !A || sound ? 'fully rebuilt as H.264' + (A ? ' + AAC' : '') : 'video rebuilt as H.264, AAC sound copied (this browser cannot write AAC)' : again ? 'video converted to H.264' + (A ? sound ? ', sound to AAC' : ', sound untouched' : '') : sound ? 'sound converted to AAC, video untouched' : 'repacked, video and sound untouched', ...pick, after: after.label };
  }
  root.Mp4Check = { look, make, isCut };
})(self);
