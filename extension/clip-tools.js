'use strict';
// No uploaded data, persistent fingerprints or automatic deletions.
const ClipTools = (() => {
  const chunk = 1024 * 1024;

  // Only equally sized files need comparison. Compare bounded slices, since
  // reading a whole 500 MB video into a single array can exhaust the tab.
  async function identical(a, b, signal) {
    if (a.size !== b.size) return false;
    for (let i = 0; i < a.size; i += chunk) {
      signal.throwIfAborted();
      const [x, y] = await Promise.all([a, b].map(async blob =>
        new Uint8Array(await blob.slice(i, i + chunk).arrayBuffer())));
      for (let j = 0; j < x.length; j++) if (x[j] !== y[j]) return false;
    }
    return true;
  }

  // A 9 × 8 luminance grid provides 64 horizontal comparisons (dHash).
  function differenceHash(pixels) {
    const light = i => (pixels[i] * 3 + pixels[i + 1] * 6 + pixels[i + 2]) / 10;
    let contrast = 0, hash = 0n;
    for (let row = 0; row < 8; row++) {
      for (let x = 0; x < 8; x++) {
        const pos = (row * 9 + x) * 4;
        const diff = light(pos) - light(pos + 4);
        if (Math.abs(diff) > 8) contrast++;
        hash = (hash << 1n) | BigInt(diff > 0);
      }
    }
    return contrast >= 8 ? hash : null; // ignore blank or nearly blank frames
  }

  function similar(a, b) {
    let bits = a ^ b;
    for (let i = 0; i < 6 && bits; i++) bits &= bits - 1n;
    return bits === 0n;
  }

  async function thumbnailHash(thumb) {
    if (!thumb || thumb.length > 2000000 || !/^data:image\/(jpeg|png|webp);base64,/i.test(thumb)) return null;
    const image = new Image();
    image.src = thumb;
    await image.decode();
    const ctx = new OffscreenCanvas(9, 8).getContext('2d');
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(image, 0, 0, 9, 8);
    return differenceHash(ctx.getImageData(0, 0, 9, 8).data);
  }

  async function scan(clips, signal, progress, read, fingerprint = thumbnailHash) {
    const counts = new Map(), bySize = new Map(), previews = [];
    const exact = new Map(), related = new Map();
    let pairs = 0, groups = 0, done = 0, unavailable = 0, compared = 0;
    for (const c of clips) counts.set(c.size, (counts.get(c.size) || 0) + 1);
    for (const c of clips) {
      signal.throwIfAborted();
      if (counts.get(c.size) > 1) {
        const blob = await read(c);
        if (!blob?.size || blob.size !== c.size) { unavailable++; continue; }
        const candidates = bySize.get(c.size) || [];
        let found = false;
        for (const other of candidates) {
          if (await identical(blob, other.blob, signal)) {
            const label = exact.get(other.id) || ++groups;
            exact.set(other.id, label);
            exact.set(c.id, label);
            found = true;
            break;
          }
        }
        if (!found) candidates.push({id: c.id, blob});
        bySize.set(c.size, candidates);
        if (found) { progress(++done); continue; }
      }
      const hash = await fingerprint(c.thumb).catch(() => null);
      if (hash !== null) {
        compared++;
        const match = previews.find(p => similar(p.hash, hash));
        if (match) {
          const label = related.get(match.id) || ++pairs;
          related.set(match.id, label);
          related.set(c.id, label);
        } else previews.push({id: c.id, hash});
      }
      progress(++done);
      if (done % 32 === 0) await new Promise(resolve => setTimeout(resolve, 0));
    }
    signal.throwIfAborted();
    return {exact, related, groups, pairs, compared, unavailable};
  }

  // Interleaved signed PCM, 16 bits per channel. Yield between blocks so
  // cancellation and keyboard navigation stay responsive on long clips.
  async function wave(audio, signal) {
    const {numberOfChannels: channels, sampleRate, length} = audio;
    const tracks = Array.from({length: channels}, (_, i) => audio.getChannelData(i));
    const bytes = channels * length * 2;
    const header = new DataView(new ArrayBuffer(44));
    const text = (pos, value) => new Uint8Array(header.buffer, pos, value.length).set(new TextEncoder().encode(value));
    text(0, 'RIFF');
    header.setUint32(4, bytes + 36, true);
    text(8, 'WAVEfmt ');
    header.setUint32(16, 16, true);
    header.setUint16(20, 1, true);
    header.setUint16(22, channels, true);
    header.setUint32(24, sampleRate, true);
    header.setUint32(28, sampleRate * channels * 2, true);
    header.setUint16(32, channels * 2, true);
    header.setUint16(34, 16, true);
    text(36, 'data');
    header.setUint32(40, bytes, true);
    const parts = [header];
    const block = 262144;
    for (let start = 0; start < length; start += block) {
      signal.throwIfAborted();
      const end = Math.min(start + block, length);
      const samples = new DataView(new ArrayBuffer((end - start) * channels * 2));
      let offset = 0;
      for (let i = start; i < end; i++) {
        for (let j = 0; j < channels; j++) {
          const sample = Math.max(-1, Math.min(1, tracks[j][i]));
          samples.setInt16(offset, Math.round(sample * (sample < 0 ? 32768 : 32767)), true);
          offset += 2;
        }
      }
      parts.push(new Blob([samples])); // release each PCM buffer before converting the next block
      await new Promise(resolve => setTimeout(resolve, 0));
    }
    signal.throwIfAborted();
    return new Blob(parts, {type: 'audio/wav'});
  }

  async function audio(clip, signal) {
    if (clip.mime?.startsWith('image/')) throw new Error('Choose a video with an audio track.');
    if (clip.size > 150000000 || clip.dur > 600) throw new Error('Trim the video to 10 minutes and 150 MB or less before extracting audio.');
    const blob = await ClipDB.getData(clip.id);
    if (!blob?.size) throw new Error('The clip has expired.');
    const data = await blob.arrayBuffer();
    signal.throwIfAborted();
    const context = new OfflineAudioContext(2, 1, 48000);
    const decoded = await context.decodeAudioData(data).catch(() => null);
    signal.throwIfAborted();
    if (!decoded?.length) throw new Error('No audio track could be decoded. Choose a video with supported audio.');
    if (decoded.duration > 600 || decoded.numberOfChannels > 2) throw new Error('Use a mono or stereo clip up to 10 minutes long.');
    return wave(decoded, signal);
  }

  return {audio, scan, identical, differenceHash, similar, wave};
})();
