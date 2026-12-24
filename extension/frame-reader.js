// Reel Catcher — frame reader (converter worker): the pictures of a video at the wanted size, on a canvas in ordinary memory.
// Drawing a decoded frame straight onto a canvas makes Chromium keep a converted copy of every frame in an image cache of up
// to 512 MB. Its pixels are copied out into one reused buffer instead, and the browser scales them from there.
(root => {
  const M = root.RCCore, now = () => performance.now(), slow = new Set(), known = new Set();   // slow: sizes where drawing directly was clearly faster
  const cpu = (w, h) => { const c = new OffscreenCanvas(w, h), x = c.getContext('2d', { willReadFrequently: true }); x.imageSmoothingQuality = 'high'; c.cpu = x; return x; };
  // puts decoded frames onto a canvas of w×h
  function putter(w, h) {
    const out = [cpu(w, h), cpu(w, h)], spent = { copy: [], draw: [] }; let full = null, k = 0;
    return async s => {
      const x = out[k ^= 1]; let f = null;
      try {
        f = s.toVideoFrame(); const r = f.visibleRect, hdr = /pq|hlg|2020/.test((f.colorSpace && f.colorSpace.transfer) || ''), key = r.width + 'x' + r.height;
        // Pictures decoded in ordinary memory (I420 and its relatives) are always copied: drawing would save 2–3 ms each for 720p, but fill the cache.
        // Pictures a graphics card holds can be far slower to copy, so for them the first few try both ways.
        if (/^I4/.test(f.format || '')) known.add(key);
        const n = spent.copy.length + spent.draw.length, copy = !hdr && !slow.has(key) && !(!known.has(key) && n >= 2 && n < 6 && n % 2), t = now();
        if (copy) {
          try {
            if (!full || full.canvas.width !== r.width || full.canvas.height !== r.height) { full = cpu(r.width, r.height); full.data = new ImageData(r.width, r.height); }
            await f.copyTo(full.data.data, { rect: { x: r.x, y: r.y, width: r.width, height: r.height }, format: 'RGBA', colorSpace: 'srgb' });
            full.putImageData(full.data, 0, 0); place(x, full.canvas, w, h, s.rotation || 0, !!s.flip);
          } catch { slow.add(key); s.draw(x, 0, 0, w, h); }
        } else s.draw(x, 0, 0, w, h);
        if (n < 6 && !known.has(key)) {
          x.getImageData(0, 0, 1, 1); spent[copy ? 'copy' : 'draw'].push(now() - t);
          if (n === 5 || n === 1 && Math.min(...spent.copy) < 4) known.add(key);
          if (n === 5 && spent.draw.length && Math.min(...spent.copy) > 4 && Math.min(...spent.copy) > 1.6 * Math.min(...spent.draw)) slow.add(key);
        }
      } finally { f?.close(); }
      return x.canvas;
    };
  }
  // Yields a canvas (reused: read it before asking for the next one), or null when there is no picture yet.
  async function* frames(track, first, times, w, h) {
    const put = putter(w, h);
    for await (const s of new M.SampleSink(track).samplesAtTimestamps(times.map(t => t + first))) { if (!s) { yield null; continue; } let c; try { c = await put(s); } finally { s.close(); } yield c; }
  }
  // A finished picture for the video encoder: 8-bit 4:2:0 in the ordinary "TV" range, BT.709. A canvas handed over directly becomes
  // full-range video, which players that overlook the note in the file show with the wrong contrast.
  function sample(ctx, w, h, timestamp, duration) {
    const px = new Uint32Array(ctx.getImageData(0, 0, w, h).data.buffer), W = w >> 1, H = h >> 1, o = new Uint8Array(w * h + 2 * W * H), U = w * h, V = U + W * H;
    for (let y = 0; y < h; y += 2) for (let x = 0, a = y * w, b = a + w, c = (y >> 1) * W; x < w; x += 2, a += 2, b += 2, c++) {
      let R = 0, G = 0, B = 0, p = px[a], r = p & 255, g = p >> 8 & 255, l = p >> 16 & 255; o[a] = 11966 * r + 40254 * g + 4064 * l + 1081344 >> 16; R = r; G = g; B = l;
      p = px[a + 1]; r = p & 255; g = p >> 8 & 255; l = p >> 16 & 255; o[a + 1] = 11966 * r + 40254 * g + 4064 * l + 1081344 >> 16; R += r; G += g; B += l;
      p = px[b]; r = p & 255; g = p >> 8 & 255; l = p >> 16 & 255; o[b] = 11966 * r + 40254 * g + 4064 * l + 1081344 >> 16; R += r; G += g; B += l;
      p = px[b + 1]; r = p & 255; g = p >> 8 & 255; l = p >> 16 & 255; o[b + 1] = 11966 * r + 40254 * g + 4064 * l + 1081344 >> 16; R += r; G += g; B += l;
      o[U + c] = -1649 * R - 5547 * G + 7196 * B + 8421376 >> 16; o[V + c] = 7196 * R - 6536 * G - 660 * B + 8421376 >> 16;
    }
    return new M.Sample(o, { format: 'I420', codedWidth: w, codedHeight: h, timestamp, duration, colorSpace: { primaries: 'bt709', transfer: 'bt709', matrix: 'bt709', fullRange: false }, _doNotCopy: true });
  }
  function place(x, pic, w, h, rotation, flip) {
    if (!rotation && !flip) { x.drawImage(pic, 0, 0, w, h); return; }
    const turned = rotation % 180 !== 0, dw = turned ? h : w, dh = turned ? w : h;
    x.save(); x.translate(w / 2, h / 2); if (flip) x.scale(-1, 1); x.rotate(rotation * Math.PI / 180); x.drawImage(pic, -dw / 2, -dh / 2, dw, dh); x.restore();
  }
  // options for the codec library: every picture at w×h, upright, in the ordinary colour range
  const scaled = (w, h) => { const put = putter(w, h); return { processedWidth: w, processedHeight: h, process: async s => sample((await put(s)).getContext('2d'), w, h, s.timestamp, s.duration) }; };
  // options for the codec library: the encoder itself scales every picture to w×h (WebCodecs asks that of every encoder). The pictures
  // never leave the codec's own format, so this is the quickest way and keeps colour range, timing and turning notes as they were.
  const resized = (w, h) => ({ onEncoderConfig: c => {
    const side = c.width === c.height ? false : (c.width > c.height) !== (w > h) && w !== h; if (c.displayWidth) { delete c.displayWidth; delete c.displayHeight; }
    c.width = side ? h : w; c.height = side ? w : h;
  } });
  // one picture (a decoded frame, or the picture a player shows now) onto part of any canvas, without a trace in the image cache
  let spare = null, busy = false;
  async function still(pic, ctx, x, y, w, h) {
    let f = null, mine = !busy; busy = true;       // two pictures at the same time: each gets its own buffer
    try {
      f = pic instanceof VideoFrame ? pic : new VideoFrame(pic, { timestamp: 0 }); const r = f.visibleRect, square = Math.abs(f.displayWidth / f.displayHeight - r.width / r.height) < .02;
      if (!square || f.rotation || f.flip || /pq|hlg|2020/.test((f.colorSpace && f.colorSpace.transfer) || '')) throw 0;
      let b = mine ? spare : null;
      if (!b || b.canvas.width !== r.width || b.canvas.height !== r.height) { b = cpu(r.width, r.height); b.data = new ImageData(r.width, r.height); if (mine) spare = b; }
      await f.copyTo(b.data.data, { rect: { x: r.x, y: r.y, width: r.width, height: r.height }, format: 'RGBA', colorSpace: 'srgb' });
      b.putImageData(b.data, 0, 0); ctx.drawImage(b.canvas, x, y, w, h);
    } catch { ctx.drawImage(pic, x, y, w, h); } finally { if (mine) busy = false; if (f !== pic) f?.close(); }
  }
  root.FrameReader = { still, frames, putter, sample, scaled, resized, attach: src => { if (src.track && typeof VideoFrame !== 'undefined') src.frames = (times, w, h) => frames(src.track, src.first, times, w, h); return src; } };
})(typeof self !== 'undefined' ? self : globalThis);
