// Reel Catcher — GIF encoder. Runs in the converter worker.
// Palette: variance-split histogram refined against real colours. Dithering is ordered (same pattern at the same
// place every frame), so still areas stay still: no shimmer, and unchanged pixels can be skipped.
(root => {
  const BAYER = (() => { let m = [[0]]; while (m.length < 8) { const n = m.length, o = Array.from({ length: n * 2 }, () => []);
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) { const v = m[y][x] * 4; o[y][x] = v; o[y][x + n] = v + 2; o[y + n][x] = v + 3; o[y + n][x + n] = v + 1; } m = o; }
    return Float32Array.from(m.flat(), v => (v + .5) / 64 - .5); })();

  // ---- palette ----
  // 5 bits per channel, but each bin keeps its true colour sum, so entries land on real colours
  class Histogram {
    constructor() { this.n = new Float64Array(32768); this.r = new Float64Array(32768); this.g = new Float64Array(32768); this.b = new Float64Array(32768); }
    add(px, step) {
      for (let i = 0; i < px.length; i += 4 * step) {
        const r = px[i], g = px[i + 1], b = px[i + 2], k = (r >> 3) << 10 | (g >> 3) << 5 | b >> 3;
        this.n[k]++; this.r[k] += r; this.g[k] += g; this.b[k] += b;
      }
    }
    palette(max) {
      const bins = [];
      for (let k = 0; k < 32768; k++) if (this.n[k]) { const n = this.n[k]; bins.push([this.r[k] / n, this.g[k] / n, this.b[k] / n, Math.pow(n, .75)]); }   // damped: small vivid areas (lips, lights) keep a colour
      if (!bins.length) return [[0, 0, 0]];
      const W = [.30, .45, .25];                   // the eye resolves green best, blue least
      const box = list => {
        const s = [0, 0, 0], q = [0, 0, 0]; let w = 0;
        for (const c of list) { w += c[3]; for (let a = 0; a < 3; a++) { s[a] += c[a] * c[3]; q[a] += c[a] * c[a] * c[3]; } }
        let axis = 0, err = -1;
        for (let a = 0; a < 3; a++) { const e = (q[a] - s[a] * s[a] / w) * W[a]; if (e > err) { err = e; axis = a; } }
        return { list, w, mean: s.map(v => v / w), axis, err };
      };
      const boxes = [box(bins)];
      while (boxes.length < max) {
        let at = -1, top = .01;
        boxes.forEach((b, i) => { if (b.list.length > 1 && b.err > top) { top = b.err; at = i; } });
        if (at < 0) break;
        const { list, axis, mean } = boxes[at], lo = [], hi = [];
        for (const c of list) (c[axis] <= mean[axis] ? lo : hi).push(c);
        if (!lo.length || !hi.length) { boxes[at].err = 0; continue; }
        boxes.splice(at, 1, box(lo), box(hi));
      }
      let pal = boxes.map(b => b.mean);
      for (let round = 0; round < 3 && pal.length > 1; round++) {   // move every entry to the middle of the colours that use it
        const s = pal.map(() => [0, 0, 0, 0]);
        for (const c of bins) {
          let best = 0, bd = 1e12;
          for (let i = 0; i < pal.length; i++) { const p = pal[i], x = c[0] - p[0], y = c[1] - p[1], z = c[2] - p[2], d = x * x * .3 + y * y * .45 + z * z * .25; if (d < bd) { bd = d; best = i; } }
          const t = s[best]; t[0] += c[0] * c[3]; t[1] += c[1] * c[3]; t[2] += c[2] * c[3]; t[3] += c[3];
        }
        pal = pal.map((p, i) => s[i][3] ? [s[i][0] / s[i][3], s[i][1] / s[i][3], s[i][2] / s[i][3]] : p);
      }
      const seen = new Set();
      return pal.map(p => p.map(v => Math.max(0, Math.min(255, Math.round(v))))).filter(p => { const k = p.join(); return !seen.has(k) && seen.add(k); });
    }
  }
  // nearest palette entry for a colour, remembered at 6 bits per channel
  class Mapper {
    constructor(pal, dither) {
      this.pal = pal; this.cache = new Int16Array(262144).fill(-1);
      this.pr = Int16Array.from(pal, p => p[0]); this.pg = Int16Array.from(pal, p => p[1]); this.pb = Int16Array.from(pal, p => p[2]);
      // the dither pattern spans about one typical palette step
      const gaps = [];
      for (let i = 0; i < pal.length; i++) { let bd = 1e9; for (let j = 0; j < pal.length; j++) if (i !== j) { const d = (pal[i][0] - pal[j][0]) ** 2 + (pal[i][1] - pal[j][1]) ** 2 + (pal[i][2] - pal[j][2]) ** 2; if (d < bd) bd = d; } gaps.push(Math.sqrt(bd)); }
      this.rgb = Int32Array.from(pal, p => p[0] << 16 | p[1] << 8 | p[2]); this.index = new Map(Array.from(this.rgb, (v, i) => [v, i]));
      this.amp = pal.length > 1 ? Math.min(20, gaps.sort((a, b) => a - b)[gaps.length >> 1]) * dither : 0;
    }
    find(rgb) { const i = this.index.get(rgb); return i === undefined ? -1 : i; }
    at(r, g, b) {
      const k = (r >> 2) << 12 | (g >> 2) << 6 | b >> 2, hit = this.cache[k];
      if (hit >= 0) return hit;
      const { pr, pg, pb } = this; let best = 0, bd = 1e9;
      for (let i = 0; i < pr.length; i++) { const x = pr[i] - r, y = pg[i] - g, z = pb[i] - b, d = x * x * 30 + y * y * 45 + z * z * 25; if (d < bd) { bd = d; best = i; } }
      return this.cache[k] = best;
    }
  }

  // no edge or texture next to this pixel
  function smooth(px, a, x, y, w, h) {
    const near = b => Math.abs(px[a] - px[b]) + Math.abs(px[a + 1] - px[b + 1]) + Math.abs(px[a + 2] - px[b + 2]) < 20;
    return near(x ? a - 4 : a + 4) && near(x < w - 1 ? a + 4 : a - 4) && near(y ? a - w * 4 : a + w * 4) && near(y < h - 1 ? a + w * 4 : a - w * 4);
  }

  // ---- file ----
  class Bytes {
    constructor() { this.done = []; this.size = 0; this.buf = new Uint8Array(65536); this.n = 0; }
    get length() { return this.size + this.n; }
    push(v) { if (this.n === this.buf.length) { this.done.push(this.buf); this.size += this.n; this.buf = new Uint8Array(262144); this.n = 0; } this.buf[this.n++] = v; }
    u16(v) { this.push(v & 255); this.push(v >> 8 & 255); }
    text(s) { for (const c of s) this.push(c.charCodeAt(0)); }
    blob(type) { return new Blob([...this.done, this.buf.subarray(0, this.n)], { type }); }
  }
  const trie = new Uint16Array(4096 * 256);        // LZW dictionary: next code for (code, colour)
  // alt: for a pixel that already shows the right colour, the other value that gives the same picture (or -1). Used when it continues a known run.
  function lzw(out, px, bits, alt) {
    const min = Math.max(2, bits), clear = 1 << min, end = clear + 1;
    out.push(min);
    let width = min + 1, next = end + 1, acc = 0, have = 0;
    const block = new Uint8Array(255); let bn = 0;
    const flush = () => { if (bn) { out.push(bn); for (let i = 0; i < bn; i++) out.push(block[i]); bn = 0; } };
    const emit = code => { acc |= code << have; have += width; while (have >= 8) { block[bn++] = acc & 255; if (bn === 255) flush(); acc >>>= 8; have -= 8; } };
    trie.fill(0); emit(clear);
    let cur = px[0];
    for (let i = 1; i < px.length; i++) {
      const v = px[i], slot = cur << 8 | v, hit = trie[slot];
      if (hit) { cur = hit; continue; }
      if (alt && alt[i] >= 0) { const other = trie[cur << 8 | alt[i]]; if (other) { cur = other; continue; } }
      emit(cur);
      if (next < 4096) { trie[slot] = next; if (next === 1 << width && width < 12) width++; next++; }
      else { emit(clear); trie.fill(0); width = min + 1; next = end + 1; }
      cur = v;
    }
    emit(cur); emit(end);
    if (have > 0) { block[bn++] = acc & 255; }
    flush(); out.push(0);
  }

  // frames: async iterable of canvases (null = repeat the last one). Returns { blob } or { projected } when it cannot fit.
  async function encode({ frames, samples, width: w, height: h, fps, count, recipe, maxBytes = Infinity, onProgress, signal, loop = 0 }) {
    const cv = new OffscreenCanvas(w, h), ctx = cv.getContext('2d', { willReadFrequently: true }), area = w * h;
    const read = f => { ctx.clearRect(0, 0, w, h); ctx.drawImage(f, 0, 0, w, h); return ctx.getImageData(0, 0, w, h).data; };
    const hist = new Histogram(), step = Math.max(1, Math.round(area / 40000));
    for await (const s of samples) { signal?.throwIfAborted(); if (s) hist.add(read(s), step); }
    const base = new Mapper(hist.palette(recipe.colors), recipe.dither);
    const depth = n => Math.max(2, Math.ceil(Math.log2(n)));
    const out = new Bytes(), gBits = depth(base.pal.length + 1), table = (pal, bits) => { for (let i = 0; i < 1 << bits; i++) { const p = pal[i] || [0, 0, 0]; out.push(p[0]); out.push(p[1]); out.push(p[2]); } };
    out.text('GIF89a'); out.u16(w); out.u16(h); out.push(0xF0 | gBits - 1); out.push(0); out.push(0); table(base.pal, gBits);
    out.push(0x21); out.push(0xFF); out.push(11); out.text('NETSCAPE2.0'); out.push(3); out.push(1); out.u16(loop); out.push(0);

    const changed = new Uint8Array(area), idx = new Uint8Array(area), screen = new Int32Array(area).fill(-1);   // screen: the colour on screen now
    const stats = { frames: 0, merged: 0, palettes: 1 }, keep = recipe.keep;
    let map = base, last = null, drawn = false, lastCut = -1e9, n = 0, written = 0, shownAt = 0;
    const put = f => {
      const delay = Math.max(2, f.until - shownAt); shownAt += delay;     // hundredths, measured from the start: rounding never adds up
      out.push(0x21); out.push(0xF9); out.push(4); out.push(4 | (f.clear >= 0 ? 1 : 0)); out.u16(Math.min(65535, delay)); out.push(Math.max(0, f.clear)); out.push(0);
      out.push(0x2C); out.u16(f.x); out.u16(f.y); out.u16(f.w); out.u16(f.h);
      if (f.map === base) out.push(0); else { out.push(0x80 | f.bits - 1); table(f.map.pal, f.bits); }
      lzw(out, f.px, f.bits, f.alt); written++;
    };
    for await (const f of frames) {
      signal?.throwIfAborted();
      const until = Math.round((n + 1) * 100 / fps);
      if (f || !drawn) {
        const px = f ? read(f) : null;
        if (!px) { n++; continue; }
        let x0 = w, y0 = h, x1 = -1, y1 = -1, strong = 0;
        if (!drawn) { x0 = y0 = 0; x1 = w - 1; y1 = h - 1; changed.fill(1); }
        else for (let y = 0, i = 0; y < h; y++) for (let x = 0; x < w; x++, i++) {
          const a = i * 4, c = screen[i], d = Math.abs(px[a] - (c >> 16)) + Math.abs(px[a + 1] - (c >> 8 & 255)) + Math.abs(px[a + 2] - (c & 255));
          if (d <= keep) { changed[i] = 0; continue; }
          changed[i] = 1; if (d > 110) strong++;
          if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
        }
        if (x1 < 0) { last.until = until; stats.merged++; }
        else {
          if (drawn && strong > area * .4 && n - lastCut > fps * .8) {      // a new scene: give it its own colours
            const hs = new Histogram(); hs.add(px, step); map = new Mapper(hs.palette(recipe.colors), recipe.dither); lastCut = n; stats.palettes++;
            x0 = y0 = 0; x1 = w - 1; y1 = h - 1; changed.fill(1);
          }
          const { amp, rgb } = map, clear = map.pal.length, bits = depth(clear + 1);
          let a0 = w, b0 = h, a1 = -1, b1 = -1;
          for (let y = y0; y <= y1; y++) for (let x = x0, i = y * w + x0; x <= x1; x++, i++) {
            if (!changed[i]) continue;
            const a = i * 4, r = px[a], g = px[a + 1], bl = px[a + 2];
            let v;
            // dither only where the picture is smooth (sky, skin, shadows). On detail it is invisible and costs bytes.
            if (amp && smooth(px, a, x, y, w, h)) {
              const t = BAYER[(y & 7) << 3 | x & 7] * amp, R = r + t + .5, G = g + t + .5, B = bl + t + .5;
              v = map.at(R < 0 ? 0 : R > 255 ? 255 : R | 0, G < 0 ? 0 : G > 255 ? 255 : G | 0, B < 0 ? 0 : B > 255 ? 255 : B | 0);
            } else v = map.at(r, g, bl);
            if (screen[i] === rgb[v]) { changed[i] = 0; continue; }          // the screen already shows this colour
            idx[i] = v; screen[i] = rgb[v];
            if (x < a0) a0 = x; if (x > a1) a1 = x; if (y < b0) b0 = y; if (y > b1) b1 = y;
          }
          if (a1 < 0) { last.until = until; stats.merged++; }
          else {
            if (last) put(last);
            const fw = a1 - a0 + 1, fh = b1 - b0 + 1, o = new Uint8Array(fw * fh), alt = new Int16Array(fw * fh);
            let j = 0, holes = false;
            for (let y = b0; y <= b1; y++) for (let x = a0, i = y * w + a0; x <= a1; x++, i++, j++) {
              if (changed[i]) { o[j] = idx[i]; alt[j] = -1; } else { o[j] = clear; alt[j] = map.find(screen[i]); holes = true; }
            }
            last = { x: a0, y: b0, w: fw, h: fh, px: o, alt: holes ? alt : null, map, bits, clear: holes ? clear : -1, until };
            drawn = true;
          }
        }
      } else last.until = until;
      n++;
      onProgress?.(n / count);
      if (n >= Math.max(8, count * .15) && n < count && out.length * count / n > maxBytes * 1.08) return { projected: out.length * count / n };
      if (n % 4 === 0) await new Promise(r => setTimeout(r, 0));   // let a cancel message in
    }
    if (!last) throw new Error('could not read any picture from this clip');
    put(last); out.push(0x3B);
    stats.frames = written;
    if (out.length > maxBytes) return { projected: out.length };
    return { blob: out.blob('image/gif'), stats };
  }
  root.GifEngine = { encode, Histogram, Mapper };
})(self);
