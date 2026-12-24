// Random clips (scenes, noise, see-through parts, few colours) through the GIF encoder. What it wrote is decoded here and compared with
// what the encoder believes is on screen, picture by picture. usage: engine_random.cjs [app] [clips]
const app = require('path').resolve(process.argv[2] || 'extension'); require(app + '/gif-engine.js');
const { Encoder, tune } = globalThis.GifEngine;
function rng(s) { return () => (s = Math.imul(s ^ s >>> 15, 2246822519) + 0x6D2B79F5 | 0, ((s ^ s >>> 14) >>> 0) / 4294967296); }
function decode(d) {
  const w = d[6] | d[7] << 8, h = d[8] | d[9] << 8, tab = (p, b) => { const o = []; for (let i = 0; i < 1 << b; i++) o.push(d[p + i * 3] | d[p + i * 3 + 1] << 8 | d[p + i * 3 + 2] << 16 | 255 << 24); return o; };
  let p = 13, gct = null, out = [], cv = new Int32Array(w * h), g = null, noEnd = 0, total = 0; if (d[10] & 128) { gct = tab(p, (d[10] & 7) + 1); p += 3 << (d[10] & 7) + 1; }
  const subs = q => { const o = []; while (d[q]) { for (let i = 1; i <= d[q]; i++) o.push(d[q + i]); q += d[q] + 1; } return [o, q + 1]; };
  for (;;) {
    const b = d[p]; if (b === 0x3B) return { out, noEnd, total, end: p + 1 === d.length };
    if (b === 0x21) { const [o, q] = subs(p + 2); if (d[p + 1] === 0xF9) g = o; p = q; continue; }
    if (b !== 0x2C) throw new Error('bad block at ' + p);
    const x = d[p + 1] | d[p + 2] << 8, y = d[p + 3] | d[p + 4] << 8, fw = d[p + 5] | d[p + 6] << 8, fh = d[p + 7] | d[p + 8] << 8, f = d[p + 9]; p += 10; let ct = gct; if (f & 128) { ct = tab(p, (f & 7) + 1); p += 3 << (f & 7) + 1; }
    const min = d[p]; const [data, q] = subs(p + 1); p = q; const clear = 1 << min, end = clear + 1; let W = min + 1, acc = 0, bits = 0, t = [], prev = null, k = 0, done = false; const reset = () => { t = []; for (let i = 0; i < clear; i++) t.push([i]); t.push([], []); W = min + 1; prev = null; }; reset(); const idx = [];
    for (const B of data) { acc |= B << bits; bits += 8; while (bits >= W && !done) { const c = acc & (1 << W) - 1; acc >>>= W; bits -= W; if (c === clear) { reset(); continue; } if (c === end) { done = true; break; } let s; if (!prev) s = t[c]; else { if (c > t.length) throw new Error('bad code'); s = c < t.length ? t[c] : prev.concat(prev[0]); if (t.length < 4096) t.push(prev.concat(s[0])); } if (!s) throw new Error('no such code'); for (const v of s) idx.push(v); prev = s; if (t.length === 1 << W && W < 12) W++; } if (done) break; }
    if (!done) noEnd++; if (idx.length !== fw * fh) throw new Error('pixels ' + idx.length + ' of ' + fw * fh);
    const disp = g[0] >> 2 & 7, tr = g[0] & 1 ? g[3] : -1; for (let j = 0; j < fh; j++) for (let i = 0; i < fw; i++) { const v = idx[j * fw + i]; if (v !== tr) cv[(y + j) * w + x + i] = ct[v]; }
    total += g[1] | g[2] << 8; out.push({ px: cv.slice(), delay: g[1] | g[2] << 8 }); if (disp === 2) for (let j = 0; j < fh; j++) cv.fill(0, (y + j) * w + x, (y + j) * w + x + fw);
  }
}
const N = +process.argv[3] || 400; let bad = 0, frames = 0, worst = 0, noEnd = 0, badSeeds = [], dur = 0;
for (let seed = 1; seed <= N; seed++) {
  const r = rng(seed * 7919), w = 8 + (r() * 60 | 0), h = 8 + (r() * 40 | 0), grade = r() * 4 | 0, alpha = r() < .35, fps = [10, 15, 25, 50][r() * 4 | 0], colors = [8, 32, 128, 255][r() * 4 | 0], n = 6 + (r() * 40 | 0);
  const t = tune({ colors, grade }, [null, { kind: 'graphics', motion: 'low' }, { kind: 'natural', motion: 'low' }, { kind: 'natural', motion: 'normal' }][r() * 4 | 0], r() < .2), e = new Encoder(w, h, fps, t, 0), rgb = () => (r() * 256 | 0) | (r() * 256 | 0) << 8 | (r() * 256 | 0) << 16 | 255 << 24; let st = new Int32Array(w * h).fill(rgb()); if (alpha && r() < .5) st.fill(0);
  const list = [], scenes = [];
  for (let i = 0; i < n; i++) {
    st = st.slice(); if (r() < .12) { if (scenes.length && r() < .5) st = scenes[r() * scenes.length | 0].slice(); else { const a = rgb(), sp = 10 + r() * 90; for (let k = 0; k < st.length; k++) { const q = c => Math.max(0, Math.min(255, (a >> c & 255) + (r() - .5) * sp | 0)); st[k] = q(0) | q(8) << 8 | q(16) << 16 | 255 << 24; } scenes.push(st); } }
    for (let m = r() * 4 | 0; m--;) { const x = r() * w | 0, y = r() * h | 0, W = 1 + (r() * w | 0), H = 1 + (r() * h | 0), c = alpha && r() < .4 ? 0 : rgb(); for (let j = y; j < Math.min(h, y + H); j++) st.fill(c, j * w + x, j * w + Math.min(w, x + W)); }
    if (r() < .5) for (let k = 0; k < st.length; k++) if (st[k] < 0 && r() < .3) { const c = st[k], j = c => Math.max(0, Math.min(255, c + ((r() - .5) * 14 | 0))); st[k] = j(c & 255) | j(c >> 8 & 255) << 8 | j(c >> 16 & 255) << 16 | 255 << 24; }
    list.push(st);
  }
  e.start(list.slice(0, 5)); const want = []; let at = 0;
  list.forEach((px, i) => { if (i && i % 7 === 0) e.recheck(list.slice(i, i + 5)); const b = e.stats.frames; e.add(px, list.slice(i + 1, i + 4)); if (e.stats.frames > b) want.push([e.stats.frames - 1, e.s.scr.slice(), i]); });
  const o = e.finish(), d = new Uint8Array(o.length); let q = 0; for (const c of [...o.done, o.b.subarray(0, o.n)]) { d.set(c, q); q += c.length; }
  let D; try { D = decode(d); } catch (x) { bad++; badSeeds.push(seed + ':' + x.message); continue; }
  noEnd += D.noEnd; if (D.total !== Math.round(n * 100 / fps)) dur++;
  let hit = 0; for (const [k, scr, i] of want) { frames++; const g = D.out[k].px; for (let z = 0; z < g.length; z++) if (g[z] !== scr[z]) { hit++; const a = g[z], b = scr[z]; worst = Math.max(worst, a && b ? Math.max(Math.abs((a & 255) - (b & 255)), Math.abs((a >> 8 & 255) - (b >> 8 & 255)), Math.abs((a >> 16 & 255) - (b >> 16 & 255))) : 999); } }
  if (hit) { bad++; if (badSeeds.length < 12) badSeeds.push(seed + ' (' + (alpha ? 'alpha' : 'opaque') + ', grade ' + grade + ', ' + colors + ' colours, ' + e.stats.palettes + ' palettes): ' + hit + ' pixels'); }
}
console.log({ clips: N, frames, clipsWhereFileDiffersFromEncoderState: bad, worstDifference: worst, framesWithoutEndCode: noEnd, wrongDuration: dur, badSeeds });
process.exit(bad || noEnd ? 1 : 0);
