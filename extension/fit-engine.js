// Offscreen worker adapter. The bundled codec library supplies demuxing,
// accelerated encoding with software fallback and MP4 fast-start muxing.
self.fitVideo = async function fitVideo(input, job, progress, signal, media) {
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
      if (!video) throw new Error('No video track found');
      const header = new Uint8Array(await blob.slice(4, 8).arrayBuffer());
      const mp4 = blob.type === 'video/mp4' && String.fromCharCode(...header) === 'ftyp';
      return {
        compatible: mp4 && video.codec === 'avc' && (!audio || audio.codec === 'aac'),
        audio: !!audio, w: video.displayWidth, h: video.displayHeight
      };
    } finally { src.dispose?.(); }
  };
  const complete = async (blob, before, w, h, info) => {
    signal.throwIfAborted();
    if (repair) {
      const after = await inspect(blob);
      if (!after.compatible || before.audio && !after.audio) {
        throw new Error('Cannot produce H.264 MP4 with the original audio on this browser');
      }
      w = after.w;
      h = after.h;
    }
    return { blob, info, note: before.w + '×' + before.h + ' → ' + w + '×' + h + ' · ' + info };
  };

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
  const analyze = async () => {
    const tracks = await media.analyze(input);
    try {
      const { w, h, dur, aac, aBps, a } = tracks;
      return { w, h, dur, aac, aBps, audio: !!a, codec: a?.codec };
    } finally { tracks.v?.input?.dispose?.(); }
  };
  const source = await analyze();
  if (!(source.dur > 0)) throw new Error('Could not read how long this clip is');
  if (repair && source.audio && source.codec !== 'aac' && !source.aac) {
    throw new Error('AAC encoding unavailable. Disable compatibility repair to preserve the source audio.');
  }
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
  for (let pass = 1; pass <= 3; pass++) {
    signal.throwIfAborted();
    const ladder = quality === 'detail' ? bitrate * 1.5 : bitrate;
    const side = ladder >= 2500000 ? 1080 : ladder >= 1200000 ? 720 : ladder >= 500000 ? 480 : ladder >= 220000 ? 360 : 240;
    const scale = Math.min(1, (compact ? Math.min(720, side) : side) / Math.min(source.w, source.h));
    const width = media.even(source.w * scale), height = media.even(source.h * scale);
    const video = { codec: 'avc', forceTranscode: true, bitrate: Math.round(bitrate), width, height, fit: 'fill' };
    const label = 'Fitting to ' + limit + ' MB' + (pass > 1 ? ' · retry ' + (pass - 1) : '');
    const blob = await media.encode(input, { video, audio }, report(label), signal);
    if (blob.size <= maxBytes) {
      const info = 'H.264' + (source.audio ? ' + ' + media.codec(reencodeAudio ? 'aac' : source.codec) : '');
      return complete(blob, source, width, height, info);
    }
    bitrate *= maxBytes / blob.size * .9;
    if (bitrate < 60000) break;
  }
  throw new Error('Could not get the clip under ' + limit + ' MB');
};
