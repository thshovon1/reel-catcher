// Reel Catcher — clip engine (converter worker): one path for every GIF and MP4 made from a stored clip.
// Order of edits: trim → rotate / mirror → crop (of the turned picture) → text → speed / reverse / boomerang.
(root => {
  const { cleanFx, fxLabel, retimes, gifRecipe, size } = RCFormats, M = RCCore;
  const even = v => Math.max(2, Math.round(v / 2) * 2);
  const fail = (text, code) => Object.assign(new Error(text), { code });
  const canvas = (w, h) => new OffscreenCanvas(w, h);
  const AUDIO_MAX = 600, FRAME_HOLD = 32 * 1024 * 1024;

  // same picture area as a 16:9 picture this wide; never enlarged
  const fitArea = (w, h, side) => { const k = side ? Math.min(1, Math.sqrt(side * side * 9 / 16 / (w * h))) : 1; return [even(w * k), even(h * k)]; };

  // ---- the plan: how the finished clip maps back to the original ----
  function plan(src, m) {
    const fx = cleanFx(m.fx) || {}, a = Math.max(0, Math.min(+m.start || 0, src.dur - .04)), b = Math.max(a + .04, Math.min(m.end === undefined ? src.dur : +m.end, src.dur));
    const turned = fx.rotate === 90 || fx.rotate === 270, tw = turned ? src.sh : src.sw, th = turned ? src.sw : src.sh, c = fx.crop || { x: 0, y: 0, w: 1, h: 1 };
    const speed = fx.speed || 1, one = (b - a) / speed, dur = fx.boomerang ? one * 2 : one;
    // where in the original the picture at output time t comes from
    const at = t => { let u = fx.boomerang && t > one ? 2 * one - t : t; if (fx.reverse) u = one - u; return a + Math.max(0, Math.min(b - a - .001, u * speed)); };
    return { fx, a, b, dur, one, speed, at, tw, th, crop: c, w: Math.max(2, tw * c.w), h: Math.max(2, th * c.h), whole: a <= .001 && b >= src.dur - .001 };
  }
  // draws one original frame (already scaled to fw×fh, unturned) as the finished picture of ow×oh
  function painter(p, ow, oh) {
    const cv = canvas(ow, oh), ctx = cv.getContext('2d'); ctx.imageSmoothingQuality = 'high';
    const { fx, crop: c } = p, W = ow / c.w, H = oh / c.h, turned = fx.rotate === 90 || fx.rotate === 270;
    return (frame, t) => {
      ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, ow, oh);
      ctx.translate(W / 2 - c.x * W, H / 2 - c.y * H);
      ctx.scale(fx.flipH ? -1 : 1, fx.flipV ? -1 : 1);
      if (fx.rotate) ctx.rotate(fx.rotate * Math.PI / 180);
      const dw = turned ? H : W, dh = turned ? W : H;
      ctx.drawImage(frame, -dw / 2, -dh / 2, dw, dh);
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      if (fx.texts) for (const s of fx.texts) if (!(t < s.from) && !(t > s.to)) text(ctx, ow, oh, s);
      return cv;
    };
  }
  function text(ctx, w, h, s) {
    let px = Math.max(9, Math.round(h * s.size)), lines = [];
    const face = s.look === 'outline' ? '900 $px Impact, "Arial Black", "Helvetica Neue", Arial, sans-serif' : '700 $px system-ui, "Segoe UI", Roboto, Arial, sans-serif';
    for (let tries = 0; tries < 10; tries++) {
      ctx.font = face.replace('$', px); lines = []; let line = '';
      for (const word of s.text.split(' ')) { const next = line ? line + ' ' + word : word; if (ctx.measureText(next).width <= w * .94 || !line) line = next; else { lines.push(line); line = word; } }
      lines.push(line);
      if (lines.length <= 3 && lines.every(l => ctx.measureText(l).width <= w * .96)) break;
      px = Math.max(8, Math.round(px * .87));
    }
    const lh = px * 1.15, full = lines.length * lh, top = Math.max(px * .1, Math.min(h - full - px * .1, s.y * h - full / 2));
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.lineJoin = 'round';
    lines.forEach((l, i) => {
      const tw = ctx.measureText(l).width, x = Math.max(tw / 2 + 2, Math.min(w - tw / 2 - 2, s.x * w)), y = top + (i + .5) * lh;
      if (s.look === 'box') { ctx.fillStyle = '#000000b8'; ctx.fillRect(x - tw / 2 - px * .3, y - lh / 2, tw + px * .6, lh); }
      if (s.look === 'outline') { ctx.lineWidth = Math.max(2, px * .16); ctx.strokeStyle = '#000'; ctx.strokeText(l, x, y); }
      ctx.fillStyle = s.color; ctx.fillText(l, x, y);
    });
  }
  // frames in the asked order. Decoders only run forward: backwards stretches are read in small groups and turned round.
  async function* frames(src, p, times, ow, oh, signal) {
    const paint = painter(p, ow, oh), turned = p.fx.rotate === 90 || p.fx.rotate === 270;
    const fw = Math.max(2, Math.round((turned ? oh / p.crop.h : ow / p.crop.w))), fh = Math.max(2, Math.round((turned ? ow / p.crop.w : oh / p.crop.h)));
    const w = Math.min(src.sw, fw), h = Math.min(src.sh, fh), at = times.map(p.at), group = Math.max(2, Math.min(24, Math.floor(FRAME_HOLD / (w * h * 4)) || 2));
    let held = null;
    const hold = () => held ??= canvas(w, h);
    for (let i = 0; i < at.length;) {
      let j = i + 1;
      if (j < at.length && at[j] < at[i]) {
        while (j < at.length && at[j] < at[j - 1]) j++;
        for (let k = i; k < j; k += group) {
          const part = at.slice(k, Math.min(j, k + group)).reverse(), got = [];
          for await (const f of src.frames(part, w, h)) { signal.throwIfAborted(); const c = canvas(w, h); const from = f || got[got.length - 1]; if (from) c.getContext('2d').drawImage(from, 0, 0, w, h); got.push(from ? c : null); }
          for (let n = got.length - 1; n >= 0; n--) yield got[n] ? paint(got[n], times[k + got.length - 1 - n]) : null;
        }
      } else {
        while (j < at.length && at[j] >= at[j - 1]) j++;
        let n = i, seen = false;
        for await (const f of src.frames(at.slice(i, j), w, h)) {
          signal.throwIfAborted();
          if (f) { const c = hold().getContext('2d'); c.clearRect(0, 0, w, h); c.drawImage(f, 0, 0, w, h); seen = true; }
          yield seen ? paint(held, times[n]) : null; n++;
        }
      }
      i = j;
    }
  }

  // ---- sound ----
  async function readAudio(blob, a, b, signal) {
    const input = new M.Input({ source: new M.BlobSource(blob), formats: M.formats });
    try {
      const track = await input.getPrimaryAudioTrack();
      if (!track) return null;
      if (!await track.canDecode()) throw fail('This browser cannot read the sound of this clip (' + M.codec(track.codec) + '). Choose Mute to export without it.', 'audio');
      const rate = track.sampleRate, n = Math.min(2, track.numberOfChannels), len = Math.round((b - a) * rate), ch = Array.from({ length: n }, () => new Float32Array(len));
      for await (const s of new M.AudioSink(track).samples(a, b)) {
        signal.throwIfAborted();
        const off = Math.round((s.timestamp - a) * rate);
        for (let c = 0; c < n; c++) {
          const part = new Float32Array(s.numberOfFrames); s.copyTo(part, { planeIndex: c, format: 'f32-planar' });
          const skip = Math.max(0, -off), room = Math.min(part.length - skip, len - Math.max(0, off));
          if (room > 0) ch[c].set(part.subarray(skip, skip + room), Math.max(0, off));
        }
        s.close();
      }
      return { rate, ch };
    } finally { input.dispose?.(); }
  }
  // changes the length, keeps the pitch: overlapping windows, each moved to where it lines up best (WSOLA)
  function stretch(ch, rate, speed) {
    if (Math.abs(speed - 1) < .001) return ch;
    const win = Math.round(rate * .046) & ~1, hop = win / 2, seek = Math.round(rate * .012), len = ch[0].length, outLen = Math.round(len / speed);
    const out = ch.map(() => new Float32Array(outLen + win)), hann = Float32Array.from({ length: win }, (_, i) => .5 - .5 * Math.cos(2 * Math.PI * i / win)), mono = ch[0];
    let prev = 0;
    for (let o = 0; o < outLen; o += hop) {
      let at = Math.round(o * speed);
      if (o) {
        const want = prev + hop; let best = -Infinity, pick = at;
        for (let d = -seek; d <= seek; d += 4) {
          const from = at + d; if (from < 0 || from + win >= len || want + win >= len) continue;
          let sum = 0, e = 1e-6;
          for (let i = 0; i < win; i += 8) { const v = mono[from + i]; sum += v * mono[want + i]; e += v * v; }
          const score = sum / Math.sqrt(e); if (score > best) { best = score; pick = from; }
        }
        at = pick;
      }
      for (let c = 0; c < ch.length; c++) for (let i = 0; i < win && at + i < len; i++) if (at + i >= 0) out[c][o + i] += ch[c][at + i] * (o === 0 && i < hop ? 1 : hann[i]);
      prev = at;
    }
    return out.map(c => c.subarray(0, outLen));
  }
  function shapeAudio(pcm, p) {
    let ch = stretch(pcm.ch, pcm.rate, p.speed);
    if (p.fx.reverse) ch = ch.map(c => c.slice().reverse());
    if (p.fx.boomerang) ch = ch.map(c => { const o = new Float32Array(c.length * 2); o.set(c); o.set(c.slice().reverse(), c.length); return o; });
    const g = p.fx.volume ?? 1;
    if (g !== 1) ch = ch.map(c => { const o = new Float32Array(c.length); for (let i = 0; i < c.length; i++) { const v = c[i] * g, a = Math.abs(v); o[i] = a <= .9 ? v : Math.sign(v) * (.9 + .1 * Math.tanh((a - .9) / .1)); } return o; });
    return { rate: pcm.rate, ch };
  }
  async function audioCodec(n, rate) {
    for (const codec of ['aac', 'opus']) if (await M.canAudio(codec, { numberOfChannels: n, sampleRate: rate, bitrate: 128000 })) return codec;
    throw fail('This browser cannot write sound for this clip. Choose Mute to export without it.', 'audio');
  }
  async function addAudio(source, pcm, signal) {
    const { rate, ch } = pcm, len = ch[0].length, step = rate;
    for (let o = 0; o < len; o += step) {
      signal.throwIfAborted();
      const n = Math.min(step, len - o), data = new Float32Array(n * ch.length); ch.forEach((c, i) => data.set(c.subarray(o, o + n), i * n));
      const s = new M.AudioSample({ data, format: 'f32-planar', numberOfChannels: ch.length, sampleRate: rate, timestamp: o / rate });
      await source.add(s); s.close();
    }
  }

  // ---- GIF ----
  async function toGif(blob, m, progress, signal) {
    const { src, fromGif } = await M.open(blob);
    try {
      const p = plan(src, m), recipe = m.recipe && m.recipe.side ? m.recipe : gifRecipe('balanced'), max = m.maxBytes || recipe.maxBytes, fx = cleanFx(m.fx);
      if (fromGif && p.whole && !fx && !m.force && blob.size <= max) return { blob, info: 'GIF · original', w: src.sw, h: src.sh, dur: src.dur, facts: { original: true } };
      if (p.dur > recipe.maxSec + .5) throw fail('too long for a GIF (' + Math.round(p.dur) + ' s, limit ' + recipe.maxSec + ' s)', 'long');
      // steps down in size, then smoothness, until it fits
      const steps = [[1, 1], [.86, 1], [.86, .8], [.72, .8], [.72, .67], [.6, .67], [.5, .67], [.5, .54], [.4, .54], [.32, .5], [.25, .45]].map(([a, b]) => [recipe.side * a, Math.max(5, Math.round(recipe.fps * b))]);
      const srcFps = Math.min(50, Math.max(1, src.fps || 60) * (p.speed > 1 ? p.speed : 1));
      let at = 0, tries = 0;
      for (;;) {
        const [side, wantFps] = steps[at], fps = Math.max(1, Math.min(wantFps, srcFps)), [w, h] = fitArea(p.w, p.h, side), count = Math.max(1, Math.round(p.dur * fps));
        const times = Array.from({ length: count }, (_, i) => i / fps), look = Math.min(count, 14), picks = Array.from({ length: look }, (_, i) => Math.min(p.dur - .001, p.dur * (i + .5) / look)).sort((x, y) => p.at(x) - p.at(y));
        const label = 'Making GIF' + (tries ? ' · smaller, to fit ' + size(max) : '');
        progress(label, .01);
        const r = await GifEngine.encode({ frames: frames(src, p, times, w, h, signal), samples: frames(src, p, picks, w, h, signal), width: w, height: h, fps, count, recipe, maxBytes: max, loop: recipe.loop || 0, signal, onProgress: v => progress(label, v) });
        if (r.blob) {
          const facts = { width: w, height: h, fps, colors: recipe.colors, dither: recipe.dither, frames: r.stats.frames, merged: r.stats.merged, palettes: r.stats.palettes, preset: recipe.id, steps: at };
          return { blob: r.blob, w, h, dur: p.dur, facts, info: 'GIF · ' + w + '×' + h + ' · ' + fps + ' fps' + (fx ? ' · ' + fxLabel(fx) : ''), note: at ? 'made smaller to fit ' + size(max) : '' };
        }
        // jump straight to a step that should fit
        const over = r.projected / max, cost = ([a, b]) => a * a * b, here = cost(steps[at]);
        let next = at + 1; while (next < steps.length - 1 && cost(steps[next]) > here / over * 1.05) next++;
        if (next >= steps.length || ++tries > 6) throw fail('This GIF would be larger than ' + size(max) + ' even at its smallest size. Pick a shorter part or a larger limit.', 'size');
        at = next;
      }
    } finally { src.close?.(); }
  }

  // ---- MP4 ----
  // Pictures that keep their timing go through the codec library: sound is copied, never re-made.
  async function inPlace(blob, p, m, progress, signal, audio) {
    const [w, h] = fitArea(p.w, p.h, m.side), paint = painter(p, w, h);
    const video = { codec: 'avc', forceTranscode: true };
    if (m.bitrate) video.bitrate = m.bitrate;
    let base = null;
    video.process = s => { base ??= canvas(s.displayWidth, s.displayHeight); s.draw(base.getContext('2d'), 0, 0, base.width, base.height); return paint(base, Math.max(0, s.timestamp)); };
    video.processedWidth = w; video.processedHeight = h;
    const opts = { video, audio };
    if (!p.whole) opts.trim = { start: p.a, end: p.b };
    const out = await M.encode(blob, opts, v => progress('Making MP4', v), signal);
    return { blob: out, w, h };
  }
  async function rebuilt(src, blob, p, m, progress, signal) {
    const [w, h] = fitArea(p.w, p.h, m.side), fps = Math.min(60, Math.max(8, m.fps || 30)), count = Math.max(1, Math.round(p.dur * fps));
    let pcm = null;
    if (src.audio && !p.fx.mute) {
      if (p.dur > AUDIO_MAX) throw fail('Sound edits work on clips up to 10 minutes. Choose Mute or a shorter part.', 'audio');
      progress('Preparing sound', .01);
      pcm = await readAudio(blob, p.a, p.b, signal);
      if (pcm) pcm = shapeAudio(pcm, p);
    }
    const codec = pcm && await audioCodec(pcm.ch.length, pcm.rate);
    const attempt = async hw => {
      const out = new M.Output({ format: new M.Mp4({ fastStart: 'in-memory' }), target: new M.Buffer() }), cv = canvas(w, h), ctx = cv.getContext('2d');
      const video = new M.CanvasSource(cv, Object.assign({ codec: 'avc', bitrate: m.bitrate || Math.max(6e5, Math.min(12e6, w * h * fps * .11)) }, hw ? { hardwareAcceleration: 'prefer-hardware' } : {}));
      out.addVideoTrack(video, { frameRate: fps });
      const sound = pcm && new M.AudioSource({ codec, bitrate: 128000 });
      if (sound) out.addAudioTrack(sound);
      try {
        await out.start();
        const feed = sound ? addAudio(sound, pcm, signal).then(() => sound.close()) : null; feed?.catch(() => {});
        let i = 0;
        for await (const f of frames(src, p, Array.from({ length: count }, (_, k) => k / fps), w, h, signal)) {
          if (f) { ctx.clearRect(0, 0, w, h); ctx.drawImage(f, 0, 0); }
          await video.add(i / fps, 1 / fps); progress('Making MP4', ++i / count);
        }
        video.close(); await feed; await out.finalize();
        return new Blob([out.target.buffer], { type: 'video/mp4' });
      } catch (e) { await out.cancel?.().catch?.(() => {}); throw e; }
    };
    return { blob: await withFallback(attempt, signal), w, h, codec };
  }
  // the graphics chip first when there is one; any failure there is retried in software
  let hardware = null;
  async function withFallback(run, signal) {
    hardware ??= typeof VideoEncoder === 'undefined' ? false : await VideoEncoder.isConfigSupported({ codec: 'avc1.4d0028', width: 1280, height: 720, bitrate: 2e6, framerate: 30, hardwareAcceleration: 'prefer-hardware' }).then(r => !!r.supported, () => false);
    if (hardware) try { return await run(true); } catch (e) { if (signal.aborted || e.code) throw e; hardware = false; }
    return run(false);
  }
  // a GIF as a video: every picture keeps its own length
  async function gifToMp4(blob, m, progress, signal) {
    if (typeof ImageDecoder === 'undefined') throw fail('This browser cannot read GIF pictures.', 'codec');
    const dec = new ImageDecoder({ data: await blob.arrayBuffer(), type: 'image/gif' });
    try {
      await dec.tracks.ready; const n = dec.tracks.selectedTrack.frameCount; await dec.completed;
      const first = (await dec.decode({ frameIndex: 0 })).image, [w, h] = [even(first.displayWidth), even(first.displayHeight)]; first.close();
      const attempt = async hw => {
        const cv = canvas(w, h), ctx = cv.getContext('2d', { alpha: false }), out = new M.Output({ format: new M.Mp4({ fastStart: 'in-memory' }), target: new M.Buffer() });
        const v = new M.CanvasSource(cv, Object.assign({ codec: 'avc', bitrate: Math.max(6e5, Math.min(8e6, w * h * 4)) }, hw ? { hardwareAcceleration: 'prefer-hardware' } : {}));
        out.addVideoTrack(v); let t = 0;
        try {
          await out.start();
          for (let i = 0; i < n; i++) {
            signal.throwIfAborted();
            const { image } = await dec.decode({ frameIndex: i }), d = (image.duration >= 2e4 ? image.duration : 1e5) / 1e6;   // browsers play very short delays as 0.1 s
            ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, w, h); ctx.drawImage(image, 0, 0, w, h); image.close();
            await v.add(t, d); t += d; progress('Making MP4', (i + 1) / n);
          }
          v.close(); await out.finalize();
          return { blob: new Blob([out.target.buffer], { type: 'video/mp4' }), t };
        } catch (e) { await out.cancel?.().catch?.(() => {}); throw e; }
      };
      const r = await withFallback(attempt, signal);
      return { blob: r.blob, w, h, dur: r.t, info: 'H.264 (no audio) · ' + w + '×' + h + ' · from GIF', facts: { width: w, height: h, frames: n, codec: 'avc', audio: '' } };
    } finally { dec.close(); }
  }
  async function toCompat(blob, m, progress, signal) {
    if (await M.isGif(blob)) return gifToMp4(blob, m, progress, signal);
    const info = await M.analyze(blob), v = info.v && info.v.codec, a = info.a && info.a.codec, { src } = await M.open(blob), dims = { w: src.sw, h: src.sh, dur: src.dur }; src.close?.();
    if (v === 'avc' && (!a || a === 'aac') && /mp4/.test(info.container || blob.type)) return Object.assign({ blob, info: 'already H.264' + (a ? ' + AAC' : ' (no sound)') }, dims, { facts: {} });
    if (a && a !== 'aac' && !info.aac) throw fail('This browser cannot write AAC sound, so this clip cannot be made fully compatible here. Export the original instead.', 'audio');
    const out = await M.encode(blob, { video: v === 'avc' ? {} : { codec: 'avc', forceTranscode: true }, audio: !a ? { discard: true } : a === 'aac' ? {} : { codec: 'aac' } }, p => progress('Making a compatible copy', p), signal), now = await M.analyze(out);
    if (!now.v || now.v.codec !== 'avc' || (a ? !now.a || now.a.codec !== 'aac' : now.a)) throw fail('The compatible copy did not pass its check.', 'codec');
    return Object.assign({ blob: out, info: 'H.264' + (a ? ' + AAC' : ' (no sound)') }, dims, { facts: {} });
  }
  async function toMp4(blob, m, progress, signal) {
    if (m.compat) return toCompat(blob, m, progress, signal);
    const fx = cleanFx(m.fx), trimmed = m.start !== undefined || m.end !== undefined;
    if (await M.isGif(blob) && !fx && !trimmed) return gifToMp4(blob, m, progress, signal);
    if (!await M.canVideo('avc')) throw fail('This browser cannot make H.264 video.', 'codec');
    if (!fx && !trimmed && !m.side) {
      const r = await M.repair(blob, v => progress('Making MP4', v), signal), { src } = await M.open(r.blob);
      src.close?.();
      return { blob: r.blob, w: src.sw, h: src.sh, dur: src.dur, info: r.info, facts: { width: src.sw, height: src.sh, codec: r.vOut, audio: r.aOut || '' } };
    }
    const { src, type } = await M.open(blob);
    try {
      const p = plan(src, m), image = /^image\//.test(type);
      let r, codec = '';
      if (image || retimes(fx) || fx && fx.volume) { r = await rebuilt(src, blob, p, m, progress, signal); codec = r.codec || ''; }
      else {
        const info = await M.analyze(blob), had = info.a && info.a.codec;
        const audio = fx && fx.mute || !had ? { discard: true } : had !== 'aac' && info.aac ? { codec: 'aac' } : {};
        r = await inPlace(blob, p, m, progress, signal, audio); codec = audio.discard ? '' : audio.codec || had;
      }
      if (src.audio && !(fx && fx.mute) && !codec) throw fail('The sound could not be kept. Choose Mute to export without it.', 'audio');
      const sound = codec ? ' + ' + M.codec(codec) : src.audio ? ' (muted)' : ' (no audio)';
      return { blob: r.blob, w: r.w, h: r.h, dur: p.dur, info: 'H.264' + sound + ' · ' + r.w + '×' + r.h + (fx ? ' · ' + fxLabel(fx) : ''), facts: { width: r.w, height: r.h, codec: 'avc', audio: codec || '' } };
    } finally { src.close?.(); }
  }

  // size guess for the studio and paste: a short piece is really encoded, the rest is scaled from it
  async function measure(blob, m, signal) {
    const quiet = () => signal.throwIfAborted(), { src } = await M.open(blob); let p;
    try { p = plan(src, m); } finally { src.close?.(); }
    const piece = Math.min(p.b - p.a, 1.6 * p.speed), mid = p.a + (p.b - p.a - piece) / 2, m2 = Object.assign({}, m, { start: mid, end: mid + piece, force: true, maxBytes: 5e8 });
    if (m.to === 'gif') { if (m.recipe) m2.recipe = Object.assign({}, m.recipe, { maxBytes: 5e8, maxSec: 1e4 }); }
    const r = await (m.to === 'gif' ? toGif : toMp4)(blob, m2, quiet, signal), limit = m.to === 'gif' ? m.maxBytes || (m.recipe || gifRecipe('balanced')).maxBytes : 0;
    const bytes = Math.round(r.blob.size * p.dur / r.dur);
    return { bytes: limit ? Math.min(bytes, limit) : bytes, over: !!limit && bytes > limit, w: r.w, h: r.h, fps: r.facts.fps, dur: p.dur, exact: piece >= p.b - p.a - .001 };
  }
  const convert = (blob, m, progress, signal) => m.to === 'gif' ? toGif(blob, m, progress, signal) : toMp4(blob, m, progress, signal);
  root.ClipEngine = { convert, measure, plan, stretch, painter };
})(self);
