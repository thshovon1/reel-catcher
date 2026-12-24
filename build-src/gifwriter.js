// Reel Catcher GIF writer with optional "lossy" LZW compression.
// The bit packing follows gifenc's lzwEncode (itself from GIFCOMPR.C); what is new is the dictionary search:
// when the exact next pixel isn't in the dictionary, a stored pattern whose next colour is within `thr` of the
// pixel's TRUE colour may be used instead (the idea behind gifsicle --lossy). Longer matches = much smaller files.

function bytes(cap = 1 << 20) {
  let buf = new Uint8Array(cap), n = 0;
  const grow = need => { if (n + need <= buf.length) return; let c = buf.length * 2; while (c < n + need) c *= 2; const b = new Uint8Array(c); b.set(buf.subarray(0, n)); buf = b; };
  return {
    byte(v) { grow(1); buf[n++] = v; },
    u16(v) { grow(2); buf[n++] = v & 255; buf[n++] = (v >> 8) & 255; },
    put(arr, len = arr.length) { grow(len); buf.set(arr.subarray ? arr.subarray(0, len) : arr.slice(0, len), n); n += len; },
    get length() { return n; },
    view() { return buf.subarray(0, n); },
    out() { return buf.slice(0, n); }
  };
}

const MASKS = [0, 1, 3, 7, 15, 31, 63, 127, 255, 511, 1023, 2047, 4095, 8191, 16383, 32767, 65535];
const first = new Int16Array(4096), sib = new Int16Array(4096), suf = new Uint8Array(4096);
const htab = new Int32Array(5003), codetab = new Int32Array(5003);

// LZW-encode `px` (palette indices, 255 = transparent) into `out`. `rgb` = true colours (3 bytes per pixel)
// for lossy matching; `pal` = the palette in use. Returns nothing; may change px to the colours actually used.
export function lzw(out, px, rgb, pal, thr) {
  const BITS = 12, ClearCode = 256, EOFCode = 257, g_init_bits = 9;
  const accum = new Uint8Array(256);
  let cur_accum = 0, cur_bits = 0, a_count = 0, clear_flg = false;
  let n_bits = g_init_bits, maxcode = (1 << n_bits) - 1, free_ent = ClearCode + 2;
  first.fill(-1);
  const output = code => {
    cur_accum &= MASKS[cur_bits];
    if (cur_bits > 0) cur_accum |= code << cur_bits; else cur_accum = code;
    cur_bits += n_bits;
    while (cur_bits >= 8) {
      accum[a_count++] = cur_accum & 0xff;
      if (a_count >= 254) { out.byte(a_count); out.put(accum, a_count); a_count = 0; }
      cur_accum >>= 8; cur_bits -= 8;
    }
    if (free_ent > maxcode || clear_flg) {
      if (clear_flg) { n_bits = g_init_bits; maxcode = (1 << n_bits) - 1; clear_flg = false; }
      else { ++n_bits; maxcode = n_bits === BITS ? (1 << n_bits) : (1 << n_bits) - 1; }
    }
    if (code === EOFCode) {
      while (cur_bits > 0) {
        accum[a_count++] = cur_accum & 0xff;
        if (a_count >= 254) { out.byte(a_count); out.put(accum, a_count); a_count = 0; }
        cur_accum >>= 8; cur_bits -= 8;
      }
      if (a_count > 0) { out.byte(a_count); out.put(accum, a_count); a_count = 0; }
    }
  };
  out.byte(8);                                   // minimum code size
  output(ClearCode);
  let ent = px[0];
  const n = px.length, lossy = thr > 0 && rgb;
  if (!lossy) {                                  // exact matching: open-addressing hash (GIFCOMPR), much faster
    const HSIZE = 5003;
    htab.fill(-1);
    let hshift = 0; for (let f = HSIZE; f < 65536; f *= 2) ++hshift; hshift = 8 - hshift;
    outer: for (let i = 1; i < n; i++) {
      const c = px[i], fcode = (c << BITS) + ent;
      let h = (c << hshift) ^ ent;
      if (htab[h] === fcode) { ent = codetab[h]; continue; }
      const disp = h === 0 ? 1 : HSIZE - h;
      while (htab[h] >= 0) {
        h -= disp; if (h < 0) h += HSIZE;
        if (htab[h] === fcode) { ent = codetab[h]; continue outer; }
      }
      output(ent);
      ent = c;
      if (free_ent < 1 << BITS) { codetab[h] = free_ent++; htab[h] = fcode; }
      else { htab.fill(-1); free_ent = ClearCode + 2; clear_flg = true; output(ClearCode); }
    }
    output(ent);
    output(EOFCode);
    out.byte(0);
    return;
  }
  for (let i = 1; i < n; i++) {
    const c = px[i];
    let found = -1;
    for (let ch = first[ent]; ch !== -1; ch = sib[ch]) if (suf[ch] === c) { found = ch; break; }
    if (found < 0 && lossy && c !== 255) {       // close enough to a pattern we already have?
      let best = thr; const q = i * 3;
      for (let ch = first[ent]; ch !== -1; ch = sib[ch]) {
        const s = suf[ch]; if (s === 255) continue;
        const col = pal[s];
        const d = Math.abs(rgb[q] - col[0]) + Math.abs(rgb[q + 1] - col[1]) + Math.abs(rgb[q + 2] - col[2]);
        if (d < best) { best = d; found = ch; }
      }
      if (found >= 0) px[i] = suf[found];
    }
    if (found >= 0) { ent = found; continue; }
    output(ent);
    if (free_ent < 1 << BITS) { suf[free_ent] = c; first[free_ent] = -1; sib[free_ent] = first[ent]; first[ent] = free_ent; free_ent++; }
    else { first.fill(-1); free_ent = ClearCode + 2; clear_flg = true; output(ClearCode); }
    ent = c;
  }
  output(ent);
  output(EOFCode);
  out.byte(0);                                   // block terminator
}

// A whole animated GIF: global palette (256 colours), loops forever, frames may cover a sub-rectangle and
// carry their own palette. Every frame uses "do not dispose" so transparent pixels keep the previous frame.
export function gifWriter(w, h, globalPal) {
  const out = bytes();
  for (const ch of 'GIF89a') out.byte(ch.charCodeAt(0));
  out.u16(w); out.u16(h); out.byte(0xF7); out.byte(0); out.byte(0);
  const table = p => { for (let i = 0; i < 256; i++) { const c = p[i] || [0, 0, 0]; out.byte(c[0]); out.byte(c[1]); out.byte(c[2]); } };
  table(globalPal);
  out.byte(0x21); out.byte(0xFF); out.byte(11); for (const ch of 'NETSCAPE2.0') out.byte(ch.charCodeAt(0));
  out.byte(3); out.byte(1); out.u16(0); out.byte(0);
  return {
    // data = LZW bytes made by lzw() into a separate buffer
    frame({ data, x, y, fw, fh, pal, delayMs, transparent }) {
      out.byte(0x21); out.byte(0xF9); out.byte(4);
      out.byte((1 << 2) | (transparent ? 1 : 0));
      out.u16(Math.max(0, Math.round(delayMs / 10))); out.byte(255); out.byte(0);
      out.byte(0x2C); out.u16(x); out.u16(y); out.u16(fw); out.u16(fh);
      out.byte(pal ? 0x87 : 0);
      if (pal) table(pal);
      out.put(data);
    },
    get length() { return out.length; },
    finish() { out.byte(0x3B); return out.out(); }
  };
}
export const newBuf = bytes;
