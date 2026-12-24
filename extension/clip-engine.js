// Reel Catcher — clip engine (converter worker): one path for every GIF and MP4 made from a stored clip.
// Order of edits: trim → rotate / mirror → crop (of the turned picture) → text → speed / reverse / boomerang.
(root => {
  const { cleanFx, fxLabel, retimes, gifRecipe, size } = RCFormats, M = RCCore;
  const even = v => Math.max(2, Math.round(v / 2) * 2);
  const fail = (text, code) => Object.assign(new Error(text), { code });
  const canvas = (w, h) => new OffscreenCanvas(w, h);
  const AUDIO_MAX = 600, FRAME_HOLD = 32 * 1024 * 1024;

  // Time 0 of a clip is where the first of picture and sound starts, as in every player. Pictures, sound and cuts all count from there.
  // zero: that moment in the file. lead: how much later the first picture comes; until then it is shown standing.
  const open = async blob => {
    const r = await M.open(blob), { src } = r; FrameReader.attach(src); src.zero = src.first || 0; src.lead = 0; if (!src.track) return r;
    const sound = src.audio && await src.track.input.getPrimaryAudioTrack(), at = sound ? await sound.getFirstTimestamp() : src.first;
    if (at < src.first - .05) {
      const lead = src.lead = src.first - Math.max(at, Math.min(0, src.first)), { frames, keys } = src; src.zero = src.first - lead; src.dur += lead;
      src.frames = (times, w, h) => frames(times.map(t => Math.max(0, t - lead)), w, h); if (keys) src.keys = async (a, b, n) => (await keys(Math.max(0, a - lead), b - lead, n)).map(t => t + lead);
    }
    return r;
  };
  // pictures per second, for clips that are written anew. Unevenly timed ones: as fast as their quicker parts.
  async function rateOf(src) {
    if (src.starts) return Math.min(60, Math.max(30, src.fps));
    const l = []; try { for await (const p of M.packets(src.track)) { l.push(p.timestamp); if (l.length >= 600) break; } } catch {}
    l.sort((a, b) => a - b); const gaps = l.slice(1).map((t, i) => t - l[i]).filter(d => d > .002).sort((a, b) => a - b); if (!gaps.length) return 30;
    const mean = gaps.reduce((a, b) => a + b, 0) / gaps.length, quick = gaps[Math.floor(gaps.length * .1)], v = 1 / (quick < mean * .75 ? quick : mean);
    return Math.max(1, Math.min(60, Math.abs(v - Math.round(v)) < .02 ? Math.round(v) : v));
  }

  // same picture area as a 16:9 picture this wide; never enlarged
  // video needs even sizes. A GIF that keeps its size keeps it exactly: one pixel more would blur everything.
  const fitArea = (w, h, side, gif) => { const k = side ? Math.min(1, Math.sqrt(side * side * 9 / 16 / (w * h))) : 1; return gif && k > .9999 ? [Math.max(1, Math.round(w)), Math.max(1, Math.round(h))] : [even(w * k), even(h * k)]; };

  // ---- the plan: how the finished clip maps back to the original ----
  function plan(src, m) {
    const fx = cleanFx(m.fx) || {}, a = Math.max(0, Math.min(+m.start || (m.to === 'gif' && m.start === undefined ? src.lead || 0 : 0), src.dur - .04)), b = Math.max(a + .04, Math.min(m.end === undefined ? src.dur : +m.end, src.dur));
    const turned = fx.rotate === 90 || fx.rotate === 270, tw = turned ? src.sh : src.sw, th = turned ? src.sw : src.sh, c = fx.crop || { x: 0, y: 0, w: 1, h: 1 };
    const speed = fx.speed || 1, one = (b - a) / speed, dur = fx.boomerang ? one * 2 : one;
    // where in the original the picture at output time t comes from
    const at = t => { let u = fx.boomerang && t > one ? 2 * one - t : t; if (fx.reverse) u = one - u; return a + Math.max(0, Math.min(b - a - .001, u * speed)); };
    return { fx, a, b, dur, one, speed, at, tw, th, crop: c, w: Math.max(2, tw * c.w), h: Math.max(2, th * c.h), whole: a <= .001 && b >= src.dur - .001 };
  }
  // draws one original frame (already scaled to fw×fh, unturned) as the finished picture of ow×oh
  function painter(p, ow, oh) {
    const cv = canvas(ow, oh), ctx = cv.getContext('2d', { willReadFrequently: true }); ctx.imageSmoothingQuality = 'high'; cv.cpu = ctx;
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
    const plain = !p.fx.crop && !p.fx.rotate && !p.fx.flipH && !p.fx.flipV && !p.fx.texts && w === ow && h === oh; let held = null;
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
        // Without edits the decoder's own picture is the finished one: no copies. Otherwise it is kept, because a text can
        // appear or end while the picture stays the same.
        if (!p.fx.texts) { for await (const f of src.frames(at.slice(i, j), w, h)) { signal.throwIfAborted(); yield !f || plain ? f : paint(f, times[n]); n++; } }
        else for await (const f of src.frames(at.slice(i, j), w, h)) {
          signal.throwIfAborted();
          if (f) { const c = hold().getContext('2d'); c.clearRect(0, 0, w, h); c.drawImage(f, 0, 0, w, h); seen = true; }
          yield seen ? paint(held, times[n]) : null; n++;
        }
      }
      i = j;
    }
  }

  // A few whole pictures (keyframes) from further on, so the first colour table suits the entire clip. Each costs one decode.
  async function* peeks(src, p, at, ow, oh, signal) {
    const paint = painter(p, ow, oh), turned = p.fx.rotate === 90 || p.fx.rotate === 270, w = Math.min(src.sw, Math.round(turned ? oh / p.crop.h : ow / p.crop.w)), h = Math.min(src.sh, Math.round(turned ? ow / p.crop.w : oh / p.crop.h));
    for await (const f of src.frames(at, w, h)) { signal.throwIfAborted(); yield f && paint(f, 0); }
  }

  // ---- sound ----
  // Two channels from more, as players do it: the middle (speech) and the back go to both sides. Order: left, right, middle, bass, back …
  const C = Math.SQRT1_2, MIX = { 3: [[1, 0, C], [0, 1, C]], 4: [[1, 0, C, 0], [0, 1, 0, C]], 5: [[1, 0, C, C, 0], [0, 1, C, 0, C]], 6: [[1, 0, C, 0, C, 0], [0, 1, C, 0, 0, C]], 7: [[1, 0, C, 0, .5, C, 0], [0, 1, C, 0, .5, 0, C]], 8: [[1, 0, C, 0, C, 0, C, 0], [0, 1, C, 0, 0, C, 0, C]] };
  const soft = v => { const a = Math.abs(v); return a <= .9 ? v : Math.sign(v) * (.9 + .1 * Math.tanh((a - .9) / .1)); };   // never harsh when it gets too loud
  // a piece of sound as one or two channels, louder or quieter
  function channels(s, gain = 1) {
    const n = s.numberOfChannels, all = Array.from({ length: n }, (_, c) => { const o = new Float32Array(s.numberOfFrames); s.copyTo(o, { planeIndex: c, format: 'f32-planar' }); return o; }), mix = MIX[n];
    if (!mix) return gain === 1 ? all.slice(0, 2) : all.slice(0, 2).map(c => c.map(v => soft(v * gain)));
    return mix.map(row => { const o = new Float32Array(s.numberOfFrames); row.forEach((k, c) => { if (k) for (let i = 0, f = all[c]; i < o.length; i++) o[i] += f[i] * k; }); return o.map(v => soft(v * gain)); });
  }
  const packed = (ch, rate, timestamp) => { const data = new Float32Array(ch[0].length * ch.length); ch.forEach((c, i) => data.set(c, i * c.length)); return new M.AudioSample({ data, format: 'f32-planar', numberOfChannels: ch.length, sampleRate: rate, timestamp }); };
  async function readAudio(blob, a, b, signal) {
    const input = new M.Input({ source: new M.BlobSource(blob), formats: M.formats });
    try {
      const track = await input.getPrimaryAudioTrack();
      if (!track) return null;
      if (!await track.canDecode()) throw fail('This browser cannot read the sound of this clip (' + M.codec(track.codec) + '). Choose Mute to export without it.', 'audio');
      const rate = track.sampleRate, n = Math.min(2, track.numberOfChannels), len = Math.round((b - a) * rate), ch = Array.from({ length: n }, () => new Float32Array(len));
      for await (const s of new M.AudioSink(track).samples(a, b)) {
        signal.throwIfAborted();
        const off = Math.round((s.timestamp - a) * rate), parts = channels(s);
        for (let c = 0; c < n; c++) {
          const part = parts[c]; if (!part) continue;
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
    if (g !== 1) ch = ch.map(c => c.map(v => soft(v * g)));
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
      const s = packed(ch.map(c => c.subarray(o, Math.min(len, o + step))), rate, o / rate);
      await source.add(s); s.close();
    }
  }

  // ---- GIF ----
  // Smaller step by step: size first, then smoothness. at: 0 (as asked) … 10, anything between is allowed.
  const LADDER = [[1, 1], [.86, 1], [.86, .8], [.72, .8], [.72, .67], [.6, .67], [.5, .67], [.5, .54], [.4, .54], [.32, .5], [.25, .45]];
  function step(at, side, fps, srcFps) {
    const i = Math.min(LADDER.length - 2, Math.floor(at)), t = at - i, [a, b] = LADDER[i], [c, d] = LADDER[i + 1];
    return [side * (a + (c - a) * t), Math.max(1, Math.min(srcFps, Math.max(Math.min(5, fps), Math.round(fps * (b + (d - b) * t)))))];
  }
  // Which moments become pictures. A GIF keeps its own pictures and timing as long as the frame rate allows it.
  function moments(src, p, fps) {
    const { starts } = src, fx = p.fx;
    if (starts && !fx.reverse && !fx.boomerang) {
      const own = starts.filter(t => t > p.a + .005 && t < p.b - .005), n = own.length + 1;
      if (n <= p.dur * fps * 1.1 + 1) { const times = [0, ...own.map(t => (t - p.a) / p.speed)], ends = [...times.slice(1), p.dur].map(t => Math.round(t * 100)); return { times, ends, count: n, fps: Math.max(1, +(n / p.dur).toFixed(1)) }; }
    }
    const count = Math.max(1, Math.round(p.dur * fps)); return { times: Array.from({ length: count }, (_, i) => i / fps), count, fps };
  }
  // The size before making it: up to four pieces of about a second, from all over the clip, are really encoded.
  async function forecast(src, p, w, h, fps, recipe, gif, signal) {
    const n = Math.max(1, Math.round(p.dur * fps)), len = Math.min(n, Math.max(6, Math.min(18, Math.round(fps)))), many = Math.max(1, Math.min(4, Math.floor(n / len))), last = n - len;
    const times = Array.from({ length: many }, (_, i) => Math.round(many > 1 ? last * i / (many - 1) : 0)).flatMap(f => Array.from({ length: len }, (_, i) => (f + i) / fps)), k = .6, small = [even(w * k), even(h * k)];
    const r = await GifEngine.sample({ frames: frames(src, p, times, w, h, signal), size: len, width: w, height: h, small, fps, recipe, gif, signal });
    const power = Math.max(1.1, Math.min(2.2, Math.log(r.grow) / Math.log(Math.sqrt(w * h / (small[0] * small[1]))))), mean = r.next.reduce((a, b) => a + b, 0) / r.next.length;
    // bytes per picture at a point of the clip (0 … 1), between the pieces
    const rate = x => { const q = x * (r.next.length - 1), i = Math.min(r.next.length - 1, Math.floor(q)), j = Math.min(r.next.length - 1, i + 1); return r.next[i] + (r.next[j] - r.next[i]) * (q - i); };
    const share = count => { const sum = new Float64Array(count + 1); for (let i = 0; i < count; i++) sum[i + 1] = sum[i] + (i ? rate(i / Math.max(1, count - 1)) : r.first) + 1; return k => sum[Math.min(count, k)] / sum[count]; };
    // bytes at another size and frame rate. Fewer pictures per second change more from one to the next.
    return { view: r.view, share, bytes: (w2, h2, fps2) => { const s = Math.pow(Math.sqrt(w2 * h2 / (w * h)), power), m = Math.max(1, Math.round(p.dur * fps2)); return 800 + s * (r.first + mean * Math.pow(fps / fps2, .35) * (m - 1)); } };
  }
  async function toGif(blob, m, progress, signal) {
    const { src, fromGif } = await open(blob);
    try {
      const p = plan(src, m), recipe = m.recipe && m.recipe.side ? m.recipe : gifRecipe('balanced'), max = m.maxBytes || recipe.maxBytes, fx = cleanFx(m.fx);
      if (fromGif && p.whole && !fx && !m.force && blob.size <= max) return { blob, info: 'GIF · original', w: src.sw, h: src.sh, dur: src.dur, facts: { original: true } };
      if (p.dur > recipe.maxSec + .5) throw fail('too long for a GIF (' + Math.round(p.dur) + ' s, limit ' + recipe.maxSec + ' s)', 'long');
      const srcFps = Math.min(50, Math.max(1, src.fps || 60) * (p.speed > 1 ? p.speed : 1)), side = Math.min(recipe.side, Math.sqrt(p.w * p.h * 16 / 9) + 1e-6), END = LADDER.length - 1;
      const shape = at => { const [s, f] = step(at, side, recipe.fps, srcFps), [w, h] = fitArea(p.w, p.h, s, true); return { w, h, fps: f }; }, full = shape(0);
      let guess = null, scale = 1, at = 0, tries = 0, best = null, bestAt = 0, over = -1;   // over: the largest step that is known not to fit
      // the largest step whose expected size fits
      const pick = room => { let lo = 0, hi = END; const fits = a => { const s = shape(a); return guess.bytes(s.w, s.h, s.fps) * scale <= room; }; if (fits(0)) return 0; if (!fits(END)) return END; for (let i = 0; i < 12; i++) { const mid = (lo + hi) / 2; if (fits(mid)) hi = mid; else lo = mid; } return hi; };
      const look = async () => { guess ??= await forecast(src, p, full.w, full.h, full.fps, recipe, fromGif, signal); };
      // A target is planned first, unless even a hard clip would fit. Other presets only have a ceiling: they plan when they hit it.
      if (recipe.id === 'target' && p.dur * full.fps * full.w * full.h * .7 > max) { progress('Planning the size', .01); await look(); at = pick(max * .95); }
      for (;;) {
        const s = shape(at), { w, h } = s, { times, ends, count, fps } = moments(src, p, s.fps), label = 'Making GIF' + (at ? ' · smaller, to fit ' + size(max) : ''), peek = src.keys && p.dur > 2 ? await src.keys(p.a, p.b, 14) : null;
        progress(label, .01);
        const r = await GifEngine.encode({ frames: frames(src, p, times, w, h, signal), peek: peek && peek.length ? peeks(src, p, peek, w, h, signal) : null, width: w, height: h, fps, count, ends, gif: fromGif, expect: guess ? guess.share(count) : undefined, recipe, maxBytes: max, loop: recipe.loop || 0, signal, onProgress: v => progress(label, v) });
        tries++;
        if (r.blob) {
          const x = r.stats, facts = { width: w, height: h, fps, colors: recipe.colors, used: x.colours, dither: x.dither, frames: x.frames, merged: x.merged, palettes: x.palettes, preset: recipe.id, grade: recipe.grade ?? 1, kind: x.view.kind, motion: x.view.motion, tries, smaller: +at.toFixed(2), stages: Object.assign({ wait: x.wait }, x.ms) };
          const made = { blob: r.blob, w, h, dur: p.dur, facts, info: 'GIF · ' + w + '×' + h + ' · ' + +fps.toFixed(1) + ' fps' + (fx ? ' · ' + fxLabel(fx) : ''), note: at ? 'made smaller to fit ' + size(max) : '' };
          if (!best || at < bestAt) { best = made; bestAt = at; }
          // much smaller than allowed although it was reduced: again, a little larger. Clips that are quiet in one part and wild in another need a few tries.
          if (guess && at && tries < 5 && r.blob.size < max * .8) { scale = r.blob.size / guess.bytes(w, h, s.fps); let up = pick(max * .95); if (up >= at || up <= over) up = over < 0 ? 0 : (at + over) / 2; const t = shape(up); if (at - up > .1 && (t.w > w || t.fps > s.fps)) { at = up; continue; } }
          return best;
        }
        over = Math.max(over, at);
        if (best) { if (tries < 5 && bestAt - over > .3 && best.blob.size < max * .8) { at = (bestAt + over) / 2; continue; } return best; }
        await look(); scale = Math.max(r.projected / guess.bytes(w, h, s.fps), scale * 1.02);
        const next = Math.max(pick(max * .95), at + .25);
        if (at >= END || tries > 7) throw fail('This GIF would be larger than ' + size(max) + ' even at its smallest size. Pick a shorter part or a larger limit.', 'size');
        at = Math.min(END, next);
      }
    } finally { src.close?.(); }
  }

  // ---- MP4 ----
  // Pictures that keep their timing go through the codec library: sound is copied, never re-made.
  async function inPlace(src, blob, p, m, progress, signal, audio) {
    const [w, h] = fitArea(p.w, p.h, m.side), paint = painter(p, w, h);
    const video = { codec: 'avc', forceTranscode: true };
    if (m.bitrate) video.bitrate = m.bitrate;
    const opts = { video, audio }; if (!p.whole) opts.trim = { start: src.zero + p.a, end: src.zero + p.b };
    if (m.copy) return { blob: await M.encode(blob, { video: {}, audio }, v => progress('Changing the sound', v), signal), w: src.sw, h: src.sh };   // only the sound changes: the pictures are copied
    if (!['crop', 'rotate', 'flipH', 'flipV', 'texts'].some(k => p.fx[k])) {   // only smaller or shorter: the encoder scales the pictures itself
      const out = await M.encode(blob, { ...opts, video: { ...video, ...FrameReader.resized(w, h) } }, v => progress('Making MP4', v), signal).catch(e => { if (signal.aborted) throw e; return null; });
      if (out) { const { src } = await M.open(out); src.close?.(); if (src.sw === w && src.sh === h) return { blob: out, w, h }; }
    }
    let put = null;
    video.process = async s => { put ??= FrameReader.putter(s.displayWidth, s.displayHeight); return FrameReader.sample(paint(await put(s), Math.max(0, s.timestamp)).getContext('2d'), w, h, s.timestamp, s.duration); };
    video.processedWidth = w; video.processedHeight = h;
    const out = await M.encode(blob, opts, v => progress('Making MP4', v), signal);
    return { blob: out, w, h };
  }
  async function rebuilt(src, blob, p, m, progress, signal) {
    const [w, h] = fitArea(p.w, p.h, m.side), fps = await rateOf(src), count = Math.max(1, Math.round(p.dur * fps));
    let pcm = null;
    if (src.audio && !p.fx.mute) {
      if (p.dur > AUDIO_MAX) throw fail('Sound edits work on clips up to 10 minutes. Choose Mute or a shorter part.', 'audio');
      progress('Preparing sound', .01);
      pcm = await readAudio(blob, src.zero + p.a, src.zero + p.b, signal);
      if (pcm) pcm = shapeAudio(pcm, p);
    }
    const codec = pcm && await audioCodec(pcm.ch.length, pcm.rate);
    const attempt = async hw => {
      const out = new M.Output({ format: new M.Mp4({ fastStart: 'in-memory' }), target: new M.Buffer() }), cv = canvas(w, h), ctx = cv.getContext('2d', { willReadFrequently: true });
      const video = new M.SampleSource(Object.assign({ codec: 'avc', bitrate: Math.round(m.bitrate || Math.max(6e5, Math.min(12e6, w * h * Math.max(24, fps) * .11))) }, hw ? { hardwareAcceleration: 'prefer-hardware' } : {}));
      out.addVideoTrack(video, { frameRate: fps });
      const sound = pcm && new M.AudioSource({ codec, bitrate: 128000 });
      if (sound) out.addAudioTrack(sound);
      try {
        await out.start();
        const feed = sound ? addAudio(sound, pcm, signal).then(() => sound.close()) : null; feed?.catch(() => {});
        let i = 0;
        for await (const f of frames(src, p, Array.from({ length: count }, (_, k) => (k + .3) / fps), w, h, signal)) {   // a little inside each picture, so that rounding never picks the one before
          if (f) { ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, w, h); ctx.drawImage(f, 0, 0); }   // see-through pictures: on white, as without edits
          const s = FrameReader.sample(ctx, w, h, i / fps, 1 / fps); try { await video.add(s); } finally { s.close(); } progress('Making MP4', ++i / count);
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
        const cv = canvas(w, h), ctx = cv.getContext('2d', { alpha: false, willReadFrequently: true }), out = new M.Output({ format: new M.Mp4({ fastStart: 'in-memory' }), target: new M.Buffer() });
        const v = new M.SampleSource(Object.assign({ codec: 'avc', bitrate: Math.max(6e5, Math.min(8e6, w * h * 4)) }, hw ? { hardwareAcceleration: 'prefer-hardware' } : {}));
        out.addVideoTrack(v); let t = 0;
        try {
          await out.start();
          for (let i = 0; i < n; i++) {
            signal.throwIfAborted();
            const { image } = await dec.decode({ frameIndex: i }), d = (image.duration >= 2e4 ? image.duration : 1e5) / 1e6;   // browsers play very short delays as 0.1 s
            ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, w, h); ctx.drawImage(image, 0, 0, w, h); image.close();
            const s = FrameReader.sample(ctx, w, h, t, d); try { await v.add(s); } finally { s.close(); } t += d; progress('Making MP4', (i + 1) / n);
          }
          v.close(); await out.finalize();
          return { blob: new Blob([out.target.buffer], { type: 'video/mp4' }), t };
        } catch (e) { await out.cancel?.().catch?.(() => {}); throw e; }
      };
      const r = await withFallback(attempt, signal);
      return { blob: r.blob, w, h, dur: r.t, info: 'H.264 (no audio) · ' + w + '×' + h + ' · from GIF', facts: { width: w, height: h, frames: n, codec: 'avc', audio: '' } };
    } finally { dec.close(); }
  }
  // the least change that makes a file commonly playable (mp4-check.js decides and checks the result)
  async function toCompat(blob, m, progress, signal) {
    if (await M.isGif(blob)) return gifToMp4(blob, m, progress, signal);
    const r = await Mp4Check.make(blob, m.compat, progress, signal);
    return { blob: r.blob, w: r.w, h: r.h, dur: r.dur, info: r.info, facts: { did: r.did, before: r.before, after: r.after, why: r.why } };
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
    if (fx && fx.mute && Object.keys(fx).length === 1 && !trimmed && !m.side && (await M.analyze(blob)).v.codec === 'avc') {   // only the sound goes: the pictures are copied, not made again
      const out = await M.encode(blob, { video: {}, audio: { discard: true } }, v => progress('Removing the sound', v), signal), { src } = await M.open(out); src.close?.();
      return { blob: out, w: src.sw, h: src.sh, dur: src.dur, info: 'H.264 (muted) · ' + src.sw + '×' + src.sh, facts: { width: src.sw, height: src.sh, codec: 'avc', audio: '', did: 'remux' } };
    }
    const { src, type } = await open(blob);
    try {
      const p = plan(src, m), image = /^image\//.test(type);
      let r, codec = '';
      if (image || retimes(fx)) { r = await rebuilt(src, blob, p, m, progress, signal); codec = r.codec || ''; }
      else {
        const info = await M.analyze(blob), had = info.a && (info.a.codec || 'unknown');
        const gain = had && !(fx && fx.mute) && fx && fx.volume, n = gain && Math.min(2, info.a.numberOfChannels), as = gain && await audioCodec(n, info.a.sampleRate);
        const audio = fx && fx.mute || !had ? { discard: true } : gain ? { codec: as, forceTranscode: true, bitrate: 128000, processedNumberOfChannels: n, process: s => packed(channels(s, gain), s.sampleRate, s.timestamp) } : had !== 'aac' && info.aac ? { codec: 'aac' } : {};
        r = await inPlace(src, blob, p, Object.assign({}, m, { copy: p.whole && !m.side && fx && fx.volume && !['crop', 'rotate', 'flipH', 'flipV', 'texts'].some(k => fx[k]) && info.v.codec === 'avc' }), progress, signal, audio); codec = audio.discard ? '' : await M.soundIn(r.blob) || '';   // what is really in the new file
      }
      if (src.audio && !(fx && fx.mute) && !codec) throw fail('The sound could not be kept. Choose Mute to export without it.', 'audio');
      const sound = codec ? ' + ' + M.codec(codec) : src.audio ? ' (muted)' : ' (no audio)';
      return { blob: r.blob, w: r.w, h: r.h, dur: p.dur, info: 'H.264' + sound + ' · ' + r.w + '×' + r.h + (fx ? ' · ' + fxLabel(fx) : ''), facts: { width: r.w, height: r.h, codec: 'avc', audio: codec || '' } };
    } finally { src.close?.(); }
  }

  // What to expect, for the studio, the library and paste. Nothing is stored.
  async function measure(blob, m, signal) {
    const quiet = () => signal.throwIfAborted(), { src, fromGif } = await open(blob);
    try {
      const p = plan(src, m);
      if (m.to === 'gif') {
        const recipe = m.recipe || gifRecipe('balanced'), limit = m.maxBytes || recipe.maxBytes, side = Math.min(recipe.side, Math.sqrt(p.w * p.h * 16 / 9) + 1e-6), srcFps = Math.min(50, Math.max(1, src.fps || 60) * (p.speed > 1 ? p.speed : 1)), at = a => { const [s, f] = step(a, side, recipe.fps, srcFps), [w, h] = fitArea(p.w, p.h, s, true); return { w, h, fps: f }; };
        const f = at(0), { count, fps } = moments(src, p, f.fps);
        if (count <= 80 && count * f.w * f.h <= 2e7) { const r = await toGif(blob, Object.assign({}, m, { force: true, maxBytes: 5e8, recipe: Object.assign({}, recipe, { maxBytes: 5e8, maxSec: 1e4 }) }), quiet, signal), over = r.blob.size > limit; if (!over) return { bytes: r.blob.size, over, w: r.w, h: r.h, fps: r.facts.fps, dur: p.dur, exact: true, kind: r.facts.kind, motion: r.facts.motion }; }
        const g = await forecast(src, p, f.w, f.h, f.fps, recipe, fromGif, signal), bytes = Math.round(g.bytes(f.w, f.h, fps)); let s = f, a = 0;
        if (bytes > limit) { while (a < LADDER.length - 1 && g.bytes(s.w, s.h, s.fps) > limit * .95) s = at(a += .25); }
        return { bytes: Math.min(bytes, limit), full: bytes, over: bytes > limit, w: s.w, h: s.h, fps: bytes > limit ? s.fps : fps, dur: p.dur, exact: false, kind: g.view.kind, motion: g.view.motion };
      }
      const piece = Math.min(p.b - p.a, 1.6 * p.speed), mid = p.a + (p.b - p.a - piece) / 2;
      const r = await toMp4(blob, Object.assign({}, m, { start: mid, end: mid + piece }), quiet, signal);
      return { bytes: Math.round(r.blob.size * p.dur / r.dur), over: false, w: r.w, h: r.h, dur: p.dur, exact: piece >= p.b - p.a - .001 };
    } finally { src.close?.(); }
  }
  async function convert(blob, m, progress, signal) {
    const r = await (m.to === 'gif' ? toGif : toMp4)(blob, m, progress, signal);
    if (await Mp4Check.isCut(blob).catch(() => false)) { r.note = ['the clip is incomplete, its end is missing', r.note].filter(Boolean).join(' · '); r.facts = Object.assign({ cut: true }, r.facts); }
    return r;
  }
  root.ClipEngine = { convert, measure, plan, stretch, painter };
})(self);
