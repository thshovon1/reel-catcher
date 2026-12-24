// Reel Catcher — a minimal ZIP container (files are stored as they are, not compressed: videos and GIFs don't
// shrink anyway). Used for clip packs, so a pack also opens in any unzip tool.
(function (root) {
  const T = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
  const crcPart = (crc, u8) => { for (let i = 0; i < u8.length; i++) crc = T[(crc ^ u8[i]) & 255] ^ (crc >>> 8); return crc; };
  async function crc32(blob, onBytes) {
    let crc = 0xFFFFFFFF;
    const STEP = 1048576; // bound transient checksum reads to 1 MiB
    for (let off = 0; off < blob.size; off += STEP) {
      const u8 = new Uint8Array(await blob.slice(off, off + STEP).arrayBuffer());
      crc = crcPart(crc, u8);
      if (onBytes) onBytes(u8.length);
    }
    return (crc ^ 0xFFFFFFFF) >>> 0;
  }
  const enc = new TextEncoder(), dec = new TextDecoder();
  const MAX_TOTAL = 3.9 * 1024 * 1048576;          // plain ZIP (no ZIP64) stops at 4 GB

  // Without a loader, accept the original [{name,blob}] API. A loader prepares
  // one clip at a time. Weight progress by input size even if output is resized.
  async function write(files, onProgress, load) {
    const weight = f => load ? f.size : f.blob.size;
    const total = files.reduce((sum,f) => sum + weight(f), 0);
    const tooLarge = () => new Error('too much for one pack (limit about 3.9 GB) — export fewer clips');
    if ((!load && total > MAX_TOTAL) || files.length > 60000) throw tooLarge();
    const parts = [], central = [];
    let off = 0, seen = 0, payload = 0, cdSize = 0;
    for (const source of files) {
      const f = load ? await load(source) : source;
      const name = enc.encode(f.name), size = f.blob.size;
      payload += size;
      cdSize += 46 + name.length;
      if (payload > MAX_TOTAL || name.length > 65535 ||
          off + 30 + name.length + size + cdSize + 22 > 0xffffffff) throw tooLarge();
      let current = 0;
      const crc = await crc32(f.blob, onProgress && (n => {
        current += n;
        onProgress(total ? (seen + weight(source) * (current / size)) / total : 1, payload - size + current);
      }));
      seen += weight(source);
      const h = new DataView(new ArrayBuffer(30));
      h.setUint32(0, 0x04034b50, true); h.setUint16(4, 20, true); h.setUint16(6, 0x0800, true); h.setUint16(8, 0, true);
      h.setUint16(10, 0, true); h.setUint16(12, 0x21, true);
      h.setUint32(14, crc, true); h.setUint32(18, size, true); h.setUint32(22, size, true); h.setUint16(26, name.length, true); h.setUint16(28, 0, true);
      parts.push(h.buffer, name, f.blob);
      const c = new DataView(new ArrayBuffer(46));
      c.setUint32(0, 0x02014b50, true); c.setUint16(4, 20, true); c.setUint16(6, 20, true); c.setUint16(8, 0x0800, true); c.setUint16(10, 0, true);
      c.setUint16(12, 0, true); c.setUint16(14, 0x21, true);
      c.setUint32(16, crc, true); c.setUint32(20, size, true); c.setUint32(24, size, true); c.setUint16(28, name.length, true);
      c.setUint32(42, off, true);
      central.push(c.buffer, name);
      off += 30 + name.length + size;
    }
    const e = new DataView(new ArrayBuffer(22));
    e.setUint32(0, 0x06054b50, true); e.setUint16(8, files.length, true); e.setUint16(10, files.length, true);
    e.setUint32(12, cdSize, true); e.setUint32(16, off, true);
    return new Blob(parts.concat(central, [e.buffer]), { type: 'application/zip' });
  }

  // a .zip Blob -> [{ name, blob }] (the blobs are slices of the file; only stored entries are supported)
  async function read(file) {
    if (file.size < 22) throw new Error('this is not a Reel Catcher pack');
    const tailLen = Math.min(file.size, 65557), tail = new Uint8Array(await file.slice(file.size - tailLen).arrayBuffer());
    let p = -1;
    for (let i = tail.length - 22; i >= 0; i--) if (tail[i] === 0x50 && tail[i + 1] === 0x4b && tail[i + 2] === 5 && tail[i + 3] === 6) { p = i; break; }
    if (p < 0) throw new Error('this is not a Reel Catcher pack (no ZIP index found)');
    const ev = new DataView(tail.buffer, p, 22), count = ev.getUint16(10, true), cdSize = ev.getUint32(12, true), cdOff = ev.getUint32(16, true);
    if (cdOff + cdSize > file.size) throw new Error('the pack file is cut short');
    const cd = new Uint8Array(await file.slice(cdOff, cdOff + cdSize).arrayBuffer()), dv = new DataView(cd.buffer);
    const out = [];
    let o = 0;
    for (let i = 0; i < count && o + 46 <= cd.length; i++) {
      if (dv.getUint32(o, true) !== 0x02014b50) throw new Error('the pack file is damaged');
      const method = dv.getUint16(o + 10, true), size = dv.getUint32(o + 24, true), usize = dv.getUint32(o + 20, true);
      const nl = dv.getUint16(o + 28, true), xl = dv.getUint16(o + 30, true), cl = dv.getUint16(o + 32, true), lo = dv.getUint32(o + 42, true);
      const name = dec.decode(cd.subarray(o + 46, o + 46 + nl));
      o += 46 + nl + xl + cl;
      if (method !== 0 || size !== usize) throw new Error('this ZIP was re-packed with compression — use the pack file as Reel Catcher made it');
      const lh = new DataView(await file.slice(lo, lo + 30).arrayBuffer());
      if (lh.byteLength < 30 || lh.getUint32(0, true) !== 0x04034b50) throw new Error('the pack file is damaged');
      const start = lo + 30 + lh.getUint16(26, true) + lh.getUint16(28, true);
      if (start + size > file.size) throw new Error('the pack file is cut short');
      out.push({ name, blob: file.slice(start, start + size), crc: dv.getUint32(o - 46 - nl - xl - cl + 16, true) });
    }
    return out;
  }
  root.ZipStore = { write, read, crc32 };
})(typeof self !== 'undefined' ? self : globalThis);
