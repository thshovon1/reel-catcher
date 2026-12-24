// Offscreen worker adapter. The bundled codec library supplies demuxing,
// accelerated encoding with software fallback and MP4 fast-start muxing.
self.fitVideo = async function fitVideo(input, job, progress, signal, media) {
  const NO_VIDEO = 'No video track found. The file may be damaged or incomplete';
  const { maxBytes, quality, repair } = job;
  const limit = Math.round(maxBytes / 10000) / 100;
  const report = label => {
    const start = performance.now();
    return fraction => {
      const elapsed = (performance.now() - start) / 1000;
      const remaining = elapsed * (1 - fraction) / fraction;
      const eta = elapsed > 1 && fraction > .05 && remaining > 1 ? ' · ~' + Math.ceil(remaining) + 's left' : '';
      progress(label + eta, fraction);
    };
  };
  const inspect = async blob => {
    const src = media.open(blob);
    try {
      const video = await src.getPrimaryVideoTrack(), audio = await src.getPrimaryAudioTrack();
      if (!video) throw new Error(NO_VIDEO);
      const header = new Uint8Array(await blob.slice(4, 8).arrayBuffer());
      const mp4 = blob.type === 'video/mp4' && String.fromCharCode(...header) === 'ftyp';
      return {
        compatible: mp4 && video.codec === 'avc' && (!audio || audio.codec === 'aac'),
        avc: mp4 && video.codec === 'avc', codec: audio?.codec,
        audio: !!audio, w: video.displayWidth, h: video.displayHeight
      };
    } finally { src.dispose?.(); }
  };
  const complete = async (blob, before, w, h, info) => {
    signal.throwIfAborted();
    if (repair) {
      const after = await inspect(blob);
      // A browser without an AAC encoder (Chrome on Linux, for one) cannot convert the
      // audio: keep the original audio track beside the repaired H.264 video instead.
      const kept = !after.compatible && after.avc && after.codec === before.codec && !(await canEncodeAac());
      if (!(after.compatible || kept) || before.audio && !after.audio) {
        throw new Error('Cannot produce H.264 MP4 with the original audio on this browser');
      }
      if (kept) info = 'H.264 + ' + media.codec(after.codec) + ' (this browser cannot encode AAC)';
      w = after.w;
      h = after.h;
    }
    return { blob, info, note: before.w + '×' + before.h + ' → ' + w + '×' + h + ' · ' + info };
  };

  const analyze = async () => {
    const tracks = await media.analyze(input).catch(e => { throw /no video track/i.test(e.message) ? new Error(NO_VIDEO) : e; });
    try {
      const { w, h, dur, aac, aBps, a } = tracks;
      return { w, h, dur, aac, aBps, audio: !!a, codec: a?.codec };
    } finally { tracks.v?.input?.dispose?.(); }
  };
  let aacOk;
  const canEncodeAac = async () => aacOk ??= !!(await analyze()).aac;

  if (repair && input.size <= maxBytes) {
    const before = await inspect(input);
    if (before.compatible) return { unchanged: true };
    signal.throwIfAborted();
    const fixed = await media.repair(input, report('Preparing compatible MP4'), signal);
    if (fixed.blob.size <= maxBytes) {
      return complete(fixed.blob, before, before.w, before.h, 'H.264' + (before.audio ? ' + AAC' : ''));
    }
  }

  // Encoding opens its own reader. Release the analysis reader and packet
  // buffers before the first encode, retaining only primitive metadata.
  signal.throwIfAborted();
  const source = await analyze();
  if (!(source.dur > 0)) throw new Error('Could not read how long this clip is');
  aacOk = !!source.aac;
  // Leave headroom for MP4 overhead. For compact exports, reserve an
  // additional 30% for smaller transfers when clip duration permits it.
  const budget = maxBytes * 8 * .93 / source.dur;
  const compact = quality === 'compact' && budget > 320000;
  const rate = compact ? budget * .7 : budget;
  const reencodeAudio = source.audio && source.aac && (source.codec !== 'aac' || source.aBps > rate * .25);
  const audioRate = !source.audio ? 0 : reencodeAudio ? (rate < 400000 ? 48000 : 96000) : source.aBps;
  const audio = reencodeAudio ? { codec: 'aac', forceTranscode: true, bitrate: audioRate } : {};
  let bitrate = rate - audioRate;
  if (bitrate < 90000) throw new Error('Clip too long to fit in ' + limit + ' MB');
  // Encoders have a bitrate floor per picture size: below it they overshoot the
  // request, however low it is. When a pass misses badly, or misses twice at one
  // size, shrink the picture one step and trim the bitrate by at most 25%, which
  // also covers encoders that overshoot every request. Otherwise trim the bitrate.
  const ladder = quality === 'detail' ? bitrate * 1.5 : bitrate;
  const rungs = [1080, 720, 480, 360, 240];
  let side = ladder >= 2500000 ? 1080 : ladder >= 1200000 ? 720 : ladder >= 500000 ? 480 : ladder >= 220000 ? 360 : 240;
  if (compact) side = Math.min(720, side);
  let missed = false;
  const encodeAt = async (width, height, label) => {
    const video = { codec: 'avc', forceTranscode: true, bitrate: Math.round(bitrate), width, height, fit: 'fill' };
    // The encoder makes the smaller picture itself. The library's own way goes through a canvas, which stores full-range colours that
    // some players show with the wrong contrast; it is only used where the encoder did not scale.
    const own = self.FrameReader && (width !== source.w || height !== source.h);
    let blob = null;
    if (own) {
      const { width: _w, height: _h, fit: _f, ...rest } = video;
      for (const way of ['resized', 'scaled']) {
        blob = await media.encode(input, { video: { ...rest, ...self.FrameReader[way](width, height) }, audio }, report(label), signal).catch(e => { if (signal.aborted) throw e; return null; });
        if (blob) { const got = await inspect(blob); if (got.w === width && got.h === height) break; blob = null; }
      }
    }
    return blob ?? media.encode(input, { video, audio }, report(label), signal);
  };
  for (let pass = 1; pass <= 3; pass++) {
    signal.throwIfAborted();
    const scale = Math.min(1, side / Math.min(source.w, source.h)), started = Date.now();
    const width = media.even(source.w * scale), height = media.even(source.h * scale);
    let blob = await encodeAt(width, height, 'Fitting to ' + limit + ' MB' + (pass > 1 ? ' · retry ' + (pass - 1) : ''));
    if (blob.size <= maxBytes) {
      // a smaller picture can leave a good part of the room unused: once more with a higher bitrate, kept only if it fits. Not for long waits.
      if (missed && !compact && blob.size < maxBytes * .8 && Date.now() - started < 12000) {
        bitrate = Math.min(ladder, bitrate * maxBytes * .92 / blob.size);
        const fuller = await encodeAt(width, height, 'Fitting to ' + limit + ' MB · using the free room').catch(e => { if (signal.aborted) throw e; return null; });
        if (fuller && fuller.size <= maxBytes && fuller.size > blob.size) blob = fuller;
      }
      const info = 'H.264' + (source.audio ? ' + ' + media.codec(reencodeAudio ? 'aac' : source.codec) : '');
      return complete(blob, source, width, height, info);
    }
    const achieved = blob.size * 8 / source.dur - audioRate;
    const smaller = rungs.find(r => r < Math.min(width, height));
    if (smaller && (missed || achieved > bitrate * 1.15)) {
      side = smaller;
      bitrate *= Math.min(.97, Math.max(.75, .97 * bitrate / achieved));
    } else bitrate *= maxBytes / blob.size * .9;
    missed = true;
    if (bitrate < 60000) break;
  }
  throw new Error('Could not get the clip under ' + limit + ' MB');
};
