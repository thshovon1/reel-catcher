// Reel Catcher — GIF encoder. Runs in the converter worker.
// One pass over the clip: pictures wait in a short queue, so the decoder keeps working while older ones are written.
// Dithering is ordered (same pattern at the same place every time): still areas stay still, and unchanged pixels are skipped.
// Pixels are 32-bit numbers, 0xAABBGGRR. An opaque one is therefore negative.
(root => {
  const now = () => performance.now();
  const BAYER = (() => { let m = [[0]]; while (m.length < 8) { const n = m.length, o = Array.from({ length: n * 2 }, () => []);
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) { const v = m[y][x] * 4; o[y][x] = v; o[y][x + n] = v + 2; o[y + n][x] = v + 3; o[y + n][x + n] = v + 1; } m = o; }
    return Float32Array.from(m.flat(), v => (v + .5) / 64 - .5); })();
  const WR = .30, WG = .45, WB = .25;              // the eye resolves green best, blue least

  // ---- palette ----
  // Colours are counted at 6 bits per channel, but every bin keeps its true sum, so entries land on real colours.
  const BINS = 262144, bn = new Uint32Array(BINS), br = new Uint32Array(BINS), bg = new Uint32Array(BINS), bb = new Uint32Array(BINS);
  // list: pictures (Int32Array). floor: a group is not split further when its colours are closer together than this, so
  // smooth pictures do not spend bytes on steps that hardly show. max stays the limit.
  function makePalette(list, step, max, floor) {
    const seen = [];
    for (const px of list) for (let i = 0; i < px.length; i += step) {
      const c = px[i]; if (c >= 0) continue;
      const r = c & 255, g = c >> 8 & 255, b = c >> 16 & 255, k = (r >> 2) << 12 | (g >> 2) << 6 | b >> 2;
      if (!bn[k]) seen.push(k);
      bn[k]++; br[k] += r; bg[k] += g; bb[k] += b;
    }
    const n = seen.length;
    if (!n) return new Palette([[0, 0, 0]]);
    const R = new Float32Array(n), G = new Float32Array(n), B = new Float32Array(n), W = new Float32Array(n);
    for (let i = 0; i < n; i++) { const k = seen[i], c = bn[k]; R[i] = br[k] / c; G[i] = bg[k] / c; B[i] = bb[k] / c; W[i] = Math.pow(c, .75); bn[k] = br[k] = bg[k] = bb[k] = 0; }   // damped: small vivid areas (lips, lights) keep a colour
    // split the group with the largest error until there are enough
    const order = Int32Array.from({ length: n }, (_, i) => i), axes = [R, G, B], boxes = [];
    const box = (a, z) => {
      let w = 0, r = 0, g = 0, b = 0, rr = 0, gg = 0, bb = 0;
      for (let q = a; q < z; q++) { const i = order[q], k = W[i], x = R[i], y = G[i], v = B[i]; w += k; r += x * k; g += y * k; b += v * k; rr += x * x * k; gg += y * y * k; bb += v * v * k; }
      const er = (rr - r * r / w) * WR, eg = (gg - g * g / w) * WG, eb = (bb - b * b / w) * WB, axis = eg >= er && eg >= eb ? 1 : er >= eb ? 0 : 2, err = Math.max(er, eg, eb);
      return { a, z, w, mean: [r / w, g / w, b / w], axis, err: z - a > 1 && err / w > floor * Math.min(1, .45 + (r * WR + g * WG + b * WB) / w / 230) ? err : 0 };   // steps show sooner in the dark
    };
    boxes.push(box(0, n));
    while (boxes.length < max) {
      let at = -1, top = .01;
      for (let i = 0; i < boxes.length; i++) if (boxes[i].err > top) { top = boxes[i].err; at = i; }
      if (at < 0) break;
      const { a, z, axis, mean } = boxes[at], ch = axes[axis], cut = mean[axis]; let lo = a, hi = z - 1;
      while (lo <= hi) { const i = order[lo]; if (ch[i] <= cut) lo++; else { order[lo] = order[hi]; order[hi--] = i; } }
      if (lo === a || lo === z) { boxes[at].err = 0; continue; }
      boxes[at] = box(a, lo); boxes.push(box(lo, z));
    }
    // then move every entry to the middle of the colours that use it. Only near entries can win, so only those are tried.
    const m = boxes.length, own = new Uint8Array(n), pr = new Float32Array(m), pg = new Float32Array(m), pb = new Float32Array(m), K = Math.min(12, m), close = new Uint8Array(m * K), D = new Float32Array(m);
    boxes.forEach((x, j) => { [pr[j], pg[j], pb[j]] = x.mean; for (let q = x.a; q < x.z; q++) own[order[q]] = j; });
    for (let round = 0; round < 4 && m > 1; round++) {
      for (let j = 0; j < m; j++) {
        for (let i = 0; i < m; i++) { const x = pr[i] - pr[j], y = pg[i] - pg[j], z = pb[i] - pb[j]; D[i] = x * x * WR + y * y * WG + z * z * WB; }
        for (let k = 0; k < K; k++) { let best = 0, bd = Infinity; for (let i = 0; i < m; i++) if (D[i] < bd) { bd = D[i]; best = i; } close[j * K + k] = best; D[best] = Infinity; }
      }
      const s = new Float64Array(m * 4);
      for (let i = 0; i < n; i++) {
        const x = R[i], y = G[i], z = B[i], from = own[i] * K; let best = own[i], bd = Infinity;
        for (let k = from; k < from + K; k++) { const j = close[k], u = x - pr[j], v = y - pg[j], t = z - pb[j], d = u * u * WR + v * v * WG + t * t * WB; if (d < bd) { bd = d; best = j; } }
        own[i] = best; const w = W[i], t = best * 4; s[t] += x * w; s[t + 1] += y * w; s[t + 2] += z * w; s[t + 3] += w;
      }
      for (let j = 0; j < m; j++) { const w = s[j * 4 + 3]; if (w) { pr[j] = s[j * 4] / w; pg[j] = s[j * 4 + 1] / w; pb[j] = s[j * 4 + 2] / w; } }
    }
    const have = new Set(), pal = [];
    for (let j = 0; j < m; j++) { const p = [pr[j], pg[j], pb[j]].map(v => Math.max(0, Math.min(255, Math.round(v)))), k = p.join(); if (!have.has(k)) { have.add(k); pal.push(p); } }
    return new Palette(pal);
  }
  const NEAR = 6;
  class Palette {
    constructor(list) {
      const n = this.n = list.length; this.list = list; this.id = 0; this.fit = 0;
      this.r = Int32Array.from(list, p => p[0]); this.g = Int32Array.from(list, p => p[1]); this.b = Int32Array.from(list, p => p[2]);
      this.rgb = Int32Array.from(list, p => p[0] | p[1] << 8 | p[2] << 16 | 255 << 24);
      this.cache = new Int16Array(BINS).fill(-1);  // nearest entry for a colour, looked up once per 6-bit colour
      this.bits = Math.max(2, Math.ceil(Math.log2(n + 1)));   // one more entry: "leave what is there"
    }
    // near: other entries at most `reach` away, closest first. amp: the dither pattern spans about one typical step.
    prepare(reach, dither) {
      const { n, r, g, b } = this, gaps = []; this.near = new Uint8Array(n * NEAR); this.nears = new Uint8Array(n);
      for (let i = 0; i < n; i++) {
        const l = []; let gap = Infinity;
        for (let j = 0; j < n; j++) if (j !== i) { const x = r[i] - r[j], y = g[i] - g[j], z = b[i] - b[j], d = Math.abs(x) + Math.abs(y) + Math.abs(z), e = x * x + y * y + z * z; if (e < gap) gap = e; if (d <= reach) l.push(d << 8 | j); }
        l.sort((x, y) => x - y); this.nears[i] = Math.min(NEAR, l.length); for (let k = 0; k < this.nears[i]; k++) this.near[i * NEAR + k] = l[k] & 255;
        gaps.push(Math.sqrt(gap));
      }
      this.amp = n > 1 ? Math.min(20, gaps.sort((x, y) => x - y)[n >> 1]) * dither : 0; return this;
    }
    at(r, g, b) { const k = (r >> 2) << 12 | (g >> 2) << 6 | b >> 2, hit = this.cache[k]; return hit >= 0 ? hit : this.look(r, g, b, k); }
    look(r, g, b, k) {
      const R = this.r, G = this.g, B = this.b; let best = 0, bd = 1e9;
      for (let i = 0; i < R.length; i++) { const x = R[i] - r, y = G[i] - g, z = B[i] - b, d = x * x * 30 + y * y * 45 + z * z * 25; if (d < bd) { bd = d; best = i; } }
      return this.cache[k] = best;
    }
    // how badly these pictures fit this palette (mean squared distance)
    miss(list, step) {
      let e = 0, n = 0;
      for (const px of list) for (let i = step >> 1; i < px.length; i += step) { const c = px[i]; if (c >= 0) continue; const r = c & 255, g = c >> 8 & 255, b = c >> 16 & 255, v = this.at(r, g, b), x = this.r[v] - r, y = this.g[v] - g, z = this.b[v] - b; e += x * x * WR + y * y * WG + z * z * WB; n++; }
      return n ? e / n : 0;
    }
  }

  // ---- file ----
  class Bytes {
    constructor(first) { this.done = []; this.size = 0; this.b = new Uint8Array(first); this.n = 0; }
    get length() { return this.size + this.n; }
    room(k) { if (this.n + k > this.b.length) { this.done.push(this.b.subarray(0, this.n)); this.size += this.n; this.b = new Uint8Array(Math.max(k, 1 << 21)); this.n = 0; } }
    put(...v) { this.room(v.length); for (const x of v) this.b[this.n++] = x; }
    u16(v) { this.put(v & 255, v >> 8 & 255); }
    text(s) { for (const c of s) this.put(c.charCodeAt(0)); }
    blob(type) { return new Blob([...this.done, this.b.subarray(0, this.n)], { type }); }
  }
  const KEEP = 1, FLAT = 2;                        // marks per pixel: 0 = new colour on detail, 1 = stays as it is, 2 = new colour on a smooth area
  const trie = new Uint16Array(4096 * 256), used = new Int32Array(4096);   // LZW dictionary: next code for (code, colour), and which places were filled
  // Writes one rectangle. A pixel that stays may be written as "clear" or as the colour it shows anyway, whichever continues
  // a known run. A new one may take a slightly different colour for that, by at most `loss` (`lossFlat` on smooth areas).
  function lzw(out, s, src, x0, y0, x1, y1, w, pal, loss, lossFlat) {
    const { idx, mark, scr, own } = s, id = pal.id, clr = pal.n, { near, nears, r: R, g: G, b: B, rgb } = pal;
    const min = pal.bits, CLEAR = 1 << min, END = CLEAR + 1; out.room(((x1 - x0 + 1) * (y1 - y0 + 1) * 1.52 | 0) + 2048);
    const buf = out.b; let n = out.n; buf[n++] = min;
    let len = n++, left = 255, acc = CLEAR, have = min + 1, width = min + 1, next = END + 1, fill = 0, cur = -1, swaps = 0;
    for (let y = y0; y <= y1; y++) for (let i = y * w + x0, e = y * w + x1; i <= e; i++) {
      const m = mark[i], stay = m === KEEP; let v = stay ? clr : idx[i];
      if (cur >= 0) {
        const base = cur << 8, slot = base | v, hit = trie[slot];
        if (hit) { cur = hit; if (!stay) { scr[i] = rgb[v]; own[i] = id; } continue; }
        if (stay) { if (own[i] === id) { const o = trie[base | idx[i]]; if (o) { cur = o; continue; } } }
        else {
          const slack = m === FLAT ? lossFlat : loss;
          if (slack) {
            const c = src[i], r = c & 255, g = c >> 8 & 255, b = c >> 16 & 255, lim = Math.abs(R[v] - r) + Math.abs(G[v] - g) + Math.abs(B[v] - b) + slack; let took = 0;
            for (let q = v * NEAR, z = q + nears[v]; q < z; q++) { const u = near[q], o = trie[base | u]; if (o && Math.abs(R[u] - r) + Math.abs(G[u] - g) + Math.abs(B[u] - b) <= lim) { took = o; v = u; break; } }
            if (took) { cur = took; idx[i] = v; scr[i] = rgb[v]; own[i] = id; swaps++; continue; }
          }
        }
        acc |= cur << have; have += width;
        while (have >= 8) { if (!left) { buf[len] = 255; len = n++; left = 255; } buf[n++] = acc & 255; left--; acc >>>= 8; have -= 8; }
        if (next < 4096) { trie[slot] = next; used[fill++] = slot; if (next === 1 << width && width < 12) width++; next++; }
        else {
          acc |= CLEAR << have; have += width;
          while (have >= 8) { if (!left) { buf[len] = 255; len = n++; left = 255; } buf[n++] = acc & 255; left--; acc >>>= 8; have -= 8; }
          for (let q = 0; q < fill; q++) trie[used[q]] = 0;
          fill = 0; width = min + 1; next = END + 1;
        }
      }
      cur = v; if (!stay) { scr[i] = rgb[v]; own[i] = id; }
    }
    for (const code of [cur, END]) { if (code === END && next === 1 << width && width < 12) width++; acc |= code << have; have += width; while (have > 0) { if (code !== END && have < 8) break; if (!left) { buf[len] = 255; len = n++; left = 255; } buf[n++] = acc & 255; left--; acc >>>= 8; have -= 8; } }
    for (let q = 0; q < fill; q++) trie[used[q]] = 0;
    buf[len] = 255 - left; buf[n++] = 0; out.n = n; return swaps;
  }

  // ---- pictures → file ----
  class Encoder {
    // t: { colors, dither, keep, same, gain, floor, loss, lossFlat }
    constructor(w, h, fps, t, loop) {
      this.w = w; this.h = h; this.fps = fps; this.t = t; const area = this.area = w * h; this.ends = null; this.step = Math.max(1, Math.round(area / 40000));
      this.s = { idx: new Uint8Array(area), mark: new Uint8Array(area), scr: new Int32Array(area), own: new Uint8Array(area), ref: new Int32Array(area) };   // scr: on screen now, own: with which palette, ref: the source colour it was drawn for
      this.out = new Bytes(Math.max(65536, area * 1.6 | 0) + 4096); this.loop = loop; this.base = this.pal = null; this.ids = 0; this.prev = null; this.drawn = false; this.alpha = false; this.covers = false;
      this.shown = 0; this.until = 0; this.late = null; this.n = 0; this.checked = -1e9; this.stats = { frames: 0, merged: 0, palettes: 0, swaps: 0 }; this.ms = { palette: 0, map: 0, lzw: 0 };
    }
    make(list) {
      const p = makePalette(list, this.step, this.t.colors, this.t.floor).prepare(this.t.loss * 2.5, this.t.dither);
      p.id = this.ids = this.ids % 255 + 1; p.fit = p.miss(list, this.step * 2); this.stats.palettes++; return p;
    }
    table(p, bits) { for (let i = 0; i < 1 << bits; i++) { const c = p.list[i] || [0, 0, 0]; this.out.put(c[0], c[1], c[2]); } }
    start(list, ready) {
      const t = now(), p = this.base = this.pal = ready || this.make(list), o = this.out;
      o.text('GIF89a'); o.u16(this.w); o.u16(this.h); o.put(0xF0 | p.bits - 1, 0, 0); this.table(p, p.bits); o.put(0x21, 0xFF, 11); o.text('NETSCAPE2.0'); o.put(3, 1); o.u16(this.loop); o.put(0);
      this.ms.palette += now() - t;
    }
    // the colours in use no longer suit what comes next: go back to the first palette, or make a new one
    recheck(list) {
      const t = now(), bad = (p, e) => e > p.fit * 1.3 + 1, step = this.step * 2, e = this.pal.miss(list, step); this.checked = this.n;
      if (bad(this.pal, e)) { const b = this.base.miss(list, step); this.pal = this.pal !== this.base && !bad(this.base, b) ? this.base : this.make(list); }
      this.ms.palette += now() - t;
    }
    // decides what every pixel does. Returns the changed rectangle, or null when a new scene needs new colours first.
    map(px, may) {
      const { w, h, area, pal, prev, s: { idx, mark, scr, ref }, t: { keep, same, gain } } = this, { amp, r: PR, g: PG, b: PB, rgb, cache } = pal, all = !this.drawn, flatTest = amp > 0 || this.t.loss !== this.t.lossFlat;
      let x0 = w, y0 = h, x1 = -1, y1 = -1, strong = 0, gone = false, clear = false;
      for (let y = 0, i = 0; y < h; y++) {
        let lo = -1, hi = -1; const up = y ? -w : w, down = y < h - 1 ? w : -w;
        for (let x = 0; x < w; x++, i++) {
          const p = px[i];
          if (!all && prev !== null && p === prev[i]) { mark[i] = KEEP; continue; }
          const c = scr[i];
          if (p >= 0) { mark[i] = KEEP; clear = true; if (c) gone = true; continue; }          // see-through
          const r = p & 255, g = p >> 8 & 255, b = p >> 16 & 255; let d = 1e4;
          if (c) {
            d = Math.abs(r - (c & 255)) + Math.abs(g - (c >> 8 & 255)) + Math.abs(b - (c >> 16 & 255));
            if (d <= keep) { mark[i] = KEEP; continue; }
            if (d <= 40) { const q = ref[i]; if (Math.abs(r - (q & 255)) + Math.abs(g - (q >> 8 & 255)) + Math.abs(b - (q >> 16 & 255)) <= same) { mark[i] = KEEP; continue; } }   // only noise since it was drawn
            else if (d > 110) strong++;
          }
          let flat = false, R = r, G = g, B = b;
          // dither only where the picture is smooth (sky, skin, shadows). On detail it is invisible and costs bytes.
          if (flatTest) {
            let q = px[x ? i - 1 : i + 1]; flat = Math.abs(r - (q & 255)) + Math.abs(g - (q >> 8 & 255)) + Math.abs(b - (q >> 16 & 255)) < 20;
            if (flat) { q = px[x < w - 1 ? i + 1 : i - 1]; flat = Math.abs(r - (q & 255)) + Math.abs(g - (q >> 8 & 255)) + Math.abs(b - (q >> 16 & 255)) < 20; }
            if (flat) { q = px[i + up]; flat = Math.abs(r - (q & 255)) + Math.abs(g - (q >> 8 & 255)) + Math.abs(b - (q >> 16 & 255)) < 20; }
            if (flat) { q = px[i + down]; flat = Math.abs(r - (q & 255)) + Math.abs(g - (q >> 8 & 255)) + Math.abs(b - (q >> 16 & 255)) < 20; }
            if (flat && amp) { const o = BAYER[(y & 7) << 3 | x & 7] * amp + .5; R = r + o; G = g + o; B = b + o; R = R < 0 ? 0 : R > 255 ? 255 : R | 0; G = G < 0 ? 0 : G > 255 ? 255 : G | 0; B = B < 0 ? 0 : B > 255 ? 255 : B | 0; }
          }
          const k = (R >> 2) << 12 | (G >> 2) << 6 | B >> 2; let v = cache[k]; if (v < 0) v = pal.look(R, G, B, k);
          if (c && (rgb[v] === c || d - (Math.abs(r - PR[v]) + Math.abs(g - PG[v]) + Math.abs(b - PB[v])) <= gain)) { mark[i] = KEEP; continue; }   // hardly better than what is there
          idx[i] = v; ref[i] = p; mark[i] = flat ? FLAT : 0; if (lo < 0) lo = x; hi = x;
        }
        if (lo >= 0) { if (lo < x0) x0 = lo; if (hi > x1) x1 = hi; if (y < y0) y0 = y; y1 = y; }
      }
      if (may && strong > area * .4) { const { own } = this.s; for (let i = 0; i < area; i++) if (mark[i] !== KEEP) { ref[i] = scr[i]; own[i] = 0; } return null; }   // nothing of this was drawn: forget it
      return { x0, y0, x1, y1, gone, clear };
    }
    // px: one picture. ahead: the ones that follow, as far as they are known.
    add(px, ahead) {
      const until = this.due(), w = this.w; let t = now();
      let c = this.map(px, this.drawn && this.n - this.checked > this.fps * .3);
      if (!c) { this.ms.map += now() - t; this.recheck([px, ...ahead.slice(0, 3)]); t = now(); c = this.map(px, false); }
      if (c.clear) {
        // Parts can vanish: then the last picture is taken away first and everything is drawn again. So from here on every
        // rectangle covers all that is on screen. If the last one did not, one empty picture takes everything away.
        this.alpha = true;
        if (c.gone) { if (!this.covers) this.wipe(); this.dispose(2); this.s.scr.fill(0); this.s.own.fill(0); this.prev = null; c = this.map(px, false); c.gone = true; }
      }
      if (this.alpha) {
        if (c.gone || c.x1 >= 0 || !this.drawn) { let a = w, b = this.h, d = -1, e = -1; const { mark, scr } = this.s; for (let y = 0, i = 0; y < this.h; y++) for (let x = 0; x < w; x++, i++) if (scr[i] || mark[i] !== KEEP) { if (x < a) a = x; if (x > d) d = x; if (y < b) b = y; e = y; } c = d < 0 ? { x0: 0, y0: 0, x1: 0, y1: 0 } : { x0: a, y0: b, x1: d, y1: e }; }
      }
      this.prev = px; this.ms.map += now() - t;
      if (c.x1 < 0) this.stats.merged++;
      else {
        t = now(); this.time(); this.write(px, c, this.pal, this.drawn || this.alpha); this.drawn = true; this.ms.lzw += now() - t;
        this.covers = this.alpha || c.x1 - c.x0 + 1 === w && c.y1 - c.y0 + 1 === this.h;
      }
      this.until = until; this.n++;
    }
    write(px, c, p, holes) {
      const o = this.out; o.room(32 + (3 << p.bits));
      o.put(0x21, 0xF9, 4, 4 | (holes ? 1 : 0)); this.late = [o.b, o.n]; o.put(0, 0, holes ? p.n : 0, 0, 0x2C); o.u16(c.x0); o.u16(c.y0); o.u16(c.x1 - c.x0 + 1); o.u16(c.y1 - c.y0 + 1);
      if (p === this.base) o.put(0); else { o.put(0x80 | p.bits - 1); this.table(p, p.bits); }
      this.stats.swaps += lzw(o, this.s, px, c.x0, c.y0, c.x1, c.y1, this.w, p, this.t.loss, this.t.lossFlat); this.stats.frames++;
    }
    // an empty picture over everything, shown for the last two hundredths of the previous one
    wipe() {
      const until = this.until; this.until = Math.max(this.shown + 2, until - 2); this.time(); this.until = until; this.s.mark.fill(KEEP); this.s.own.fill(0);
      this.write(null, { x0: 0, y0: 0, x1: this.w - 1, y1: this.h - 1 }, this.base, true); this.covers = true;
    }
    due() { return this.ends ? this.ends[this.n] : Math.round((this.n + 1) * 100 / this.fps); }
    repeat() { this.until = this.due(); this.n++; }
    // the length of a picture is known when the next one comes. Hundredths, measured from the start: rounding never adds up.
    time() { if (this.late) { const [b, at] = this.late, d = Math.max(2, this.until - this.shown); this.shown += d; const v = Math.min(65535, d); b[at] = v & 255; b[at + 1] = v >> 8; } }
    dispose(v) { if (this.late) { const [b, at] = this.late; b[at - 1] = b[at - 1] & 3 | v << 2; } }
    finish() { if (!this.late) throw new Error('could not read any picture from this clip'); this.time(); this.out.put(0x3B); return this.out; }
  }

  const tick = (() => { const c = new MessageChannel(), wait = []; c.port1.onmessage = () => wait.shift()?.(); return () => new Promise(r => { wait.push(r); c.port2.postMessage(0); }); })();
  // ---- what kind of clip is this? ----
  // Plain counting on a few pictures: how much is flat, how fine the detail is, how much moves, how many colours do the work.
  // No learning, no guess from length or name. pairs: [picture, the next one].
  function look(pairs, w, h) {
    let n = 0, flat = 0, soft = 0, edge = 0, slope = 0, wide = 0, fine = 0, fn = 0, still = 0, moved = 0, tn = 0; const bins = new Map(), l1 = (p, q) => Math.abs((p & 255) - (q & 255)) + Math.abs((p >> 8 & 255) - (q >> 8 & 255)) + Math.abs((p >> 16 & 255) - (q >> 16 & 255)), gap = Math.max(1, Math.round(Math.sqrt(w * h / 14400))), D = Math.max(4, w >> 4);
    // a slow colour gradient looks flat from one pixel to the next: half way to a pixel further on, its colour is half way too
    const slow = (f, i, by) => { const a = f[i], m = f[i + by], b = f[i + 2 * by], t = l1(a, b); return t > 3 && t < 200 && [0, 8, 16].every(s => Math.abs((a >> s & 255) + (b >> s & 255) - 2 * (m >> s & 255)) <= 2 + t / 6); };
    for (const [f, g] of pairs) for (let y = 1; y < h - 1; y += gap) for (let x = 1; x < w - 1; x += gap) {
      const i = y * w + x, p = f[i]; if (p >= 0) continue;
      const a = l1(p, f[i + 1]), d = l1(p, f[i + w]); n++;
      if (a <= 3 && d <= 3) { flat++; if (x + 2 * D < w && y + 2 * D < h) { wide++; if (slow(f, i, D) || slow(f, i, D * w)) slope++; } } else if (a <= 16 && d <= 16) soft++;
      if (a > 60 || d > 60) edge++;
      if (a < 40 && d < 40) { fine += Math.abs(((f[i - 1] >> 8 & 255) + (f[i + 1] >> 8 & 255)) / 2 - (p >> 8 & 255)); fn++; }
      const k = p >> 3 & 31 | (p >> 11 & 31) << 5 | (p >> 19 & 31) << 10; bins.set(k, (bins.get(k) || 0) + 1);
      if (g) { const t = l1(p, g[i]); tn++; if (t <= 6) still++; else if (t > 40) moved++; }
    }
    if (!n) return { kind: 'graphics', motion: 'low' };
    let sum = 0, main = 0; for (const v of [...bins.values()].sort((a, b) => b - a)) { sum += v; main++; if (sum > n * .9) break; }
    const F = flat / n, S = soft / n, E = edge / n, N = fn ? fine / fn : 0, G = wide ? slope / wide : 0, kind = F >= .7 && G < .15 && main <= 24 && (E > .004 || main <= 4) ? 'graphics' : F + S >= .93 && E < .01 ? 'smooth' : N > 3.2 && F < .25 ? 'noisy' : 'natural';
    return { kind, motion: !tn || still / tn >= .9 ? 'low' : moved / tn > .12 || still / tn < .35 ? 'high' : 'normal', flat: +F.toFixed(2), slope: +G.toFixed(2), fine: +N.toFixed(2), still: tn ? +(still / tn).toFixed(2) : 1, colours: main };
  }
  // How exact a GIF is. keep, same: change ignored against the screen / against the source it was drawn for. gain: smallest
  // improvement worth writing. floor: smallest colour step. loss: how far a colour may move to continue a known run.
  // The measurements behind these numbers are in GIF-ENGINE-REPORT.md.
  const GRADES = [
    { keep: 22, same: 16, gain: 10, floor: 8, loss: 24, lossFlat: 10, dither: 0 },
    { keep: 16, same: 12, gain: 8, floor: 5, loss: 18, lossFlat: 8, dither: .4 },
    { keep: 10, same: 8, gain: 3, floor: 2, loss: 8, lossFlat: 2, dither: .6 },
    { keep: 5, same: 4, gain: 0, floor: .5, loss: 0, lossFlat: 0, dither: .8 }
  ];
  // recipe: { colors, grade, dither? } (an own dither value is never changed). seen: result of look(), or null.
  function tune(recipe, seen, gif) {
    const t = Object.assign({}, GRADES[recipe.grade ?? 1], { colors: recipe.colors }), own = recipe.dither !== undefined, by = (k, v) => { t[k] *= v; };
    if (own) t.dither = recipe.dither;
    if (gif) { t.floor = Math.min(t.floor, .5); t.loss *= .3; t.lossFlat = 0; if (!own) t.dither = 0; }     // already reduced once: keep exactly those colours
    else if (seen) {
      if (seen.kind === 'graphics') { if (!own) t.dither = 0; if (recipe.id !== 'custom') by('floor', 1.6); by('keep', .62); by('same', .66); by('gain', .75); t.lossFlat = Math.min(t.lossFlat, 2); }
      else if (seen.kind === 'smooth') by('lossFlat', .5);
      else if (seen.slope >= .15) { by('lossFlat', .5); if (recipe.grade > 1) t.floor = Math.min(t.floor, .5); }   // a gradient with writing on it: steps would show
      else if (seen.motion === 'low') { by('keep', .75); by('same', .8); by('gain', .5); by('loss', .6); }   // little is written anyway: better spent on quality
      else if (seen.kind === 'noisy' && !own) t.dither = 0;                     // noise hides steps by itself
    }
    if (recipe.exact) Object.assign(t, recipe.exact);
    return t;
  }
  const HOLD = 32e6, AHEAD = 30;                   // pictures waiting: at most this many bytes, this many pictures

  // frames: async iterable of canvases (null = repeat the last one). peek: a few more pictures from later in the clip (optional).
  // expect: the share of all bytes that should be written after n pictures. ends: when each picture ends, in hundredths, if they are not evenly spaced. gif: the source is a GIF already.
  // Returns { blob, stats } or { projected } when it cannot fit.
  async function encode({ frames, peek, width: w, height: h, fps, count, ends, gif, expect = n => n / count, recipe, maxBytes = Infinity, onProgress, signal, loop = 0 }) {
    const cv = new OffscreenCanvas(w, h), ctx = cv.getContext('2d', { willReadFrequently: true }), ahead = Math.max(4, Math.min(AHEAD, Math.floor(HOLD / (w * h * 4)))); let e = null, view = null;
    const read = f => { if (f.cpu && f.width === w && f.height === h) return new Int32Array(f.cpu.getImageData(0, 0, w, h).data.buffer); ctx.clearRect(0, 0, w, h); ctx.drawImage(f, 0, 0, w, h); return new Int32Array(ctx.getImageData(0, 0, w, h).data.buffer); };
    const line = []; let ended = false, stop = false, error = null, more = null, room = null, wait = 0;
    const seen = []; for await (const f of peek || []) { signal?.throwIfAborted(); if (f) seen.push(read(f)); }
    const reader = (async () => {
      try { for await (const f of frames) { if (stop) break; line.push(f ? read(f) : null); more?.(); if (line.length >= ahead) await new Promise(r => { room = r; }); if (stop) break; } }
      catch (x) { error = x; } finally { ended = true; more?.(); }
    })();
    const need = async n => { const a = now(); while (line.length < n && !ended) { await new Promise(r => { more = r; }); more = null; } wait += now() - a; if (error) throw error; signal?.throwIfAborted(); };
    try {
      for (let n = 0; ; n++) {
        await need(!e || n - e.checked >= ahead ? ahead : 4);   // always the same pictures, however fast the decoder is: the same clip gives the same file
        if (!line.length) break;
        const pics = () => line.slice(0, ahead).filter(Boolean);
        if (!e) { const l = pics(); if (l.length) { const k = Math.min(14, l.length), m = l.length - 1; view = look(m ? [.08, .27, .5, .73, .92].map(v => Math.floor(v * m)).filter((v, i, a) => v !== a[i - 1]).map(i => [l[i], l[i + 1]]) : [[l[0]]], w, h); e = new Encoder(w, h, fps, tune(recipe, view, gif), loop); e.ends = ends || null; e.n = n; e.start([...Array.from({ length: k }, (_, i) => l[Math.floor((i + .5) * l.length / k)]), ...seen]); seen.length = 0; e.checked = 0; } }
        else if (n - e.checked >= ahead) { const l = pics(), k = Math.min(5, l.length); if (k) e.recheck(Array.from({ length: k }, (_, i) => l[Math.floor((i + .5) * l.length / k)])); }
        const px = line.shift(); if (line.length < ahead && room) { room(); room = null; }
        if (px) e.add(px, line.slice(0, 3).filter(Boolean)); else e?.repeat();
        onProgress?.(Math.min(1, (n + 1) / count));
        if (e && n + 1 >= Math.max(8, count * .15) && n + 1 < count) { const all = e.out.length / Math.max(.02, expect(n + 1)); if (all > maxBytes * 1.08) return { projected: all }; }
        // Give the decoder time to deliver, and let a cancel message in. One turn is not enough: a picture takes several.
        for (let k = 0; k < 8 && (!k || !ended && line.length < ahead); k++) await tick();
      }
      if (!e) throw new Error('could not read any picture from this clip');
      const out = e.finish();
      if (out.length > maxBytes) return { projected: out.length };
      return { blob: out.blob('image/gif'), stats: Object.assign(e.stats, { colours: e.base.n, dither: +e.t.dither.toFixed(2), view, wait: Math.round(wait), ms: Object.fromEntries(Object.entries(e.ms).map(([k, v]) => [k, Math.round(v)])) }) };
    } finally { stop = true; room?.(); await reader; }
  }
  // Short pieces (`size` pictures each) really encoded, at full size and at a smaller one. first: a whole picture, next: one that follows.
  async function sample({ frames, size, width: w, height: h, small, fps, recipe, gif, signal }) {
    const mk = (a, b) => { const c = new OffscreenCanvas(a, b), x = c.getContext('2d', { willReadFrequently: true }); x.imageSmoothingQuality = 'high'; return x; }, big = mk(w, h), low = mk(...small), sets = [[], []];
    const grab = (x, f, a, b) => { x.clearRect(0, 0, a, b); x.drawImage(f, 0, 0, a, b); return new Int32Array(x.getImageData(0, 0, a, b).data.buffer); };
    for await (const f of frames) { signal?.throwIfAborted(); if (f) { sets[0].push(grab(big, f, w, h)); sets[1].push(grab(low, big.canvas, ...small)); } }
    if (!sets[0].length) throw new Error('could not read any picture from this clip');
    const groups = l => { const o = []; for (let i = 0; i + 1 < l.length || i < l.length && !o.length; i += size) o.push(l.slice(i, i + size)); return o; }, view = look(groups(sets[0]).map(g => g.slice(0, 2)), w, h);
    const run = async (list, a, b, only) => {
      let first = 0, pal = null; const skip = Math.min(size >> 2, 4), gs = groups(list), next = []; gs.forEach((_, i) => next.push(0));
      for (const [q, g] of gs.entries()) {
        if (only && !only.includes(q)) continue; let n = 0;
        const e = new Encoder(a, b, fps, tune(recipe, view, gif), 0); if (!pal) { pal = e.make(gs.map(x => x[0])); } e.checked = 1e9; e.start(null, pal);
        const z = e.out.length; e.add(g[0], []); const one = e.out.length; first += one - z; g.slice(1).forEach((x, i) => { const a = e.out.length; e.add(x, []); if (i >= skip) { next[q] += e.out.length - a; n++; } }); if (n) next[q] /= n; signal?.throwIfAborted(); await tick();
      }
      return { first: first / (only || gs).length, next };
    };
    // Every piece at the small size; one or two of them at full size tell how bytes grow with the picture.
    const low1 = await run(sets[1], ...small), n = low1.next.length, some = n > 2 ? [0, n >> 1] : null, full = await run(sets[0], w, h, some), grow = (full.next.reduce((a, b) => a + b, 0) + full.first / 8) / ((some || low1.next.map((_, i) => i)).reduce((a, i) => a + low1.next[i], 0) + low1.first / 8 || 1);
    return { view, first: full.first, next: low1.next.map(v => v * grow), grow };
  }
  root.GifEngine = { sample, encode, Encoder, makePalette, look, tune, GRADES };
})(typeof self !== 'undefined' ? self : globalThis);
