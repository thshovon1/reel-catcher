// Reel Catcher — regression tests for the parts that are plain logic (no browser needed).
// Run from build-src:  node --test tests/
const test = require('node:test'), assert = require('node:assert'), fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
const ROOT = path.join(__dirname, '..', '..', 'extension');   // the loadable extension
const load = (file, ctx) => { vm.runInContext(fs.readFileSync(path.join(ROOT, file), 'utf8'), ctx, { filename: file }); return ctx; };

// ---------- m3u8.js ----------
test('HLS: media playlist with byte ranges and an init map', () => {
  const ctx = load('m3u8.js', vm.createContext({ URL, Blob, Promise, Map, Set }));
  const p = ctx.__vcpHls.parse(['#EXTM3U', '#EXT-X-MAP:URI="init.mp4",BYTERANGE="700@0"', '#EXTINF:4.0,', '#EXT-X-BYTERANGE:1000@700', 'v.mp4',
    '#EXTINF:2.5,', '#EXT-X-BYTERANGE:500', 'v.mp4', '#EXT-X-ENDLIST'].join('\n'), 'https://cdn.test/a/b/list.m3u8');
  assert.equal(p.master, false); assert.equal(p.endlist, true); assert.equal(p.encrypted, false);
  assert.equal(p.segments.length, 2); assert.equal(p.total, 6.5);
  assert.equal(p.map.url, 'https://cdn.test/a/b/init.mp4'); assert.deepEqual({ ...p.map.range }, { len: 700, off: 0 });
  assert.deepEqual({ ...p.segments[0].range }, { len: 1000, off: 700 });
  assert.deepEqual({ ...p.segments[1].range }, { len: 500, off: 1700 });      // continues where the last one ended
});
test('HLS: master playlist, separate audio, encryption flag', () => {
  const ctx = load('m3u8.js', vm.createContext({ URL, Blob, Promise, Map, Set }));
  const m = ctx.__vcpHls.parse(['#EXTM3U', '#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="a",DEFAULT=YES,URI="audio/en.m3u8"',
    '#EXT-X-STREAM-INF:BANDWIDTH=800000,AUDIO="a"', 'low.m3u8', '#EXT-X-STREAM-INF:BANDWIDTH=2400000,AUDIO="a"', '/hi/hi.m3u8'].join('\n'), 'https://x.test/v/master.m3u8');
  assert.equal(m.master, true); assert.equal(m.variants.length, 2);
  assert.equal(m.variants[1].url, 'https://x.test/hi/hi.m3u8'); assert.equal(m.variants[1].bw, 2400000);
  assert.equal(m.audios[0].url, 'https://x.test/v/audio/en.m3u8');
  const e = ctx.__vcpHls.parse('#EXTM3U\n#EXT-X-KEY:METHOD=AES-128,URI="k"\n#EXTINF:1,\na.ts\n#EXT-X-ENDLIST', 'https://x.test/p.m3u8');
  assert.equal(e.encrypted, true);
});
test('HLS: grab picks the playlist that matches the video length and refuses encrypted ones', async () => {
  const ctx = load('m3u8.js', vm.createContext({ URL, Blob, Promise, Map, Set, Array }));
  const lists = {
    'https://x.test/ad.m3u8': '#EXTM3U\n#EXTINF:5,\nad0.ts\n#EXT-X-ENDLIST',
    'https://x.test/clip.m3u8': '#EXTM3U\n#EXTINF:6,\nc0.ts\n#EXTINF:6,\nc1.ts\n#EXT-X-ENDLIST'
  };
  const asked = [];
  const g = await ctx.__vcpHls.grab({ urls: Object.keys(lists), duration: 12, fetchText: async u => lists[u],
    fetchBytes: async u => { asked.push(u); return new Uint8Array([1, 2, 3]); } });
  assert.equal(g.blobs.length, 1); assert.equal(g.blobs[0].size, 6);
  assert.deepEqual(asked.sort(), ['https://x.test/c0.ts', 'https://x.test/c1.ts']);
  const enc = await ctx.__vcpHls.grab({ urls: ['https://x.test/e.m3u8'], duration: 1,
    fetchText: async () => '#EXTM3U\n#EXT-X-KEY:METHOD=AES-128,URI="k"\n#EXTINF:1,\na.ts\n#EXT-X-ENDLIST', fetchBytes: async () => new Uint8Array(1) });
  assert.equal(enc.reason, 'stream is encrypted');
});

test('HLS (X / Reddit style): master + quality + separate audio playlist → best quality with its sound, never the audio alone', async () => {
  const ctx = load('m3u8.js', vm.createContext({ URL, Blob, Promise, Map, Set, Array, Math, String, Uint8Array }));
  const seg = (p, n) => Array.from({ length: n }, (_, i) => '#EXTINF:6,\n' + p + i + '.m4s').join('\n');
  const lists = {
    'https://v.test/c/pl/master.m3u8': '#EXTM3U\n#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="a",DEFAULT=YES,URI="/c/pl/aud/128.m3u8"\n' +
      '#EXT-X-STREAM-INF:BANDWIDTH=300000,AUDIO="a"\n/c/pl/vid/320.m3u8\n#EXT-X-STREAM-INF:BANDWIDTH=2000000,AUDIO="a"\n/c/pl/vid/1280.m3u8',
    'https://v.test/c/pl/vid/320.m3u8': '#EXTM3U\n#EXT-X-MAP:URI="/c/v320/init.mp4"\n' + seg('/c/v320/', 15) + '\n#EXT-X-ENDLIST',
    'https://v.test/c/pl/vid/1280.m3u8': '#EXTM3U\n#EXT-X-MAP:URI="/c/v1280/init.mp4"\n' + seg('/c/v1280/', 15) + '\n#EXT-X-ENDLIST',
    'https://v.test/c/pl/aud/128.m3u8': '#EXTM3U\n#EXT-X-MAP:URI="/c/a/init.mp4"\n' + seg('/c/a/', 15) + '\n#EXT-X-ENDLIST'
  };
  const asked = [];
  // the order a player asks for them: master, the low quality it starts with, then the audio (newest)
  const order = ['master', 'vid/320', 'aud/128'].map(x => 'https://v.test/c/pl/' + x + '.m3u8');
  const g = await ctx.__vcpHls.grab({ urls: order, duration: 90, fetchText: async u => lists[u],
    fetchBytes: async u => { asked.push(u); return new Uint8Array([1]); } });
  assert.equal(g.blobs.length, 2, 'picture + sound'); assert.equal(g.separateAudio, true);
  assert.ok(asked.some(u => /v1280\/init/.test(u)) && asked.some(u => /\/a\/init/.test(u)), 'best quality and its audio');
  assert.ok(!asked.some(u => /v320\/\d/.test(u)), 'not the low quality');
});
test('HLS: two clips of the same length in a feed — the one this player was fed is taken (setup bytes), or none', async () => {
  const ctx = load('m3u8.js', vm.createContext({ URL, Blob, Promise, Map, Set, Array, Math, String, Uint8Array }));
  const mk = name => ({ ['https://v.test/' + name + '/m.m3u8']: '#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=1000\n/' + name + '/v.m3u8',
    ['https://v.test/' + name + '/v.m3u8']: '#EXTM3U\n#EXT-X-MAP:URI="/' + name + '/init.mp4"\n#EXTINF:30,\n/' + name + '/s0.m4s\n#EXTINF:30,\n/' + name + '/s1.m4s\n#EXT-X-ENDLIST' });
  const lists = Object.assign(mk('mine'), mk('next'));
  const init = tag => new Uint8Array([...box('ftyp', [1, 2, 3, 4]), ...box('moov', [tag, 9, 9, 9])]);
  const bytes = u => /init/.test(u) ? init(/mine/.test(u) ? 1 : 2) : new Uint8Array([/mine/.test(u) ? 7 : 8]);
  const urls = ['https://v.test/mine/m.m3u8', 'https://v.test/mine/v.m3u8', 'https://v.test/next/m.m3u8', 'https://v.test/next/v.m3u8'];
  const inits = new Set([ctx.__vcpHls.moovHash(init(1))]);
  const g = await ctx.__vcpHls.grab({ urls, duration: 60, inits, fetchText: async u => lists[u], fetchBytes: async u => bytes(u) });
  const all = new Uint8Array(await g.blobs[0].arrayBuffer());
  assert.equal(all[all.length - 1], 7, 'the clip this player plays, not the newer one preloaded after it');
  const none = await ctx.__vcpHls.grab({ urls, duration: 60, fetchText: async u => lists[u], fetchBytes: async u => bytes(u) });
  assert.match(none.reason, /cannot tell which one/);
});

// ---------- mpd.js: DASH manifests ----------
const dashCtx = () => load('mpd.js', vm.createContext({ URL, Blob, Promise, Map, Set, Math, Array, Object, String, Uint8Array, isFinite, parseInt }));
test('DASH: segment template with a timeline, numbers and inherited settings', () => {
  const D = dashCtx().__vcpDash;
  const p = D.parse(`<?xml version="1.0"?><!-- c --><MPD xmlns="urn:mpeg:dash:schema:mpd:2011" type="static" mediaPresentationDuration="PT10.0S">
    <BaseURL>https://cdn.test/v/</BaseURL><Period>
    <AdaptationSet contentType="video" mimeType="video/mp4"><SegmentTemplate timescale="1000" initialization="$RepresentationID$/init.mp4" media="$RepresentationID$/s$Number%03d$.m4s?a=1&amp;b=2" startNumber="1">
      <SegmentTimeline><S t="0" d="4000" r="1"/><S d="2000"/></SegmentTimeline></SegmentTemplate>
      <Representation id="v720" bandwidth="2000000" width="1280" height="720" codecs="avc1.64001f"/>
      <Representation id="v360" bandwidth="500000" width="640" height="360" codecs="avc1.4d401e"/></AdaptationSet>
    <AdaptationSet contentType="audio" mimeType="audio/mp4"><Representation id="a" bandwidth="128000" codecs="mp4a.40.2">
      <SegmentTemplate timescale="48000" initialization="a/i.mp4" media="a/$Time$.m4s" duration="240000"/></Representation></AdaptationSet>
  </Period></MPD>`, 'https://site.test/x/manifest.mpd');
  assert.equal(p.duration, 10); assert.equal(p.reps.length, 3);
  const v = p.reps[0];
  assert.equal(v.init.url, 'https://cdn.test/v/v720/init.mp4');
  assert.deepEqual(v.segs.map(s => s.url), ['https://cdn.test/v/v720/s001.m4s?a=1&b=2', 'https://cdn.test/v/v720/s002.m4s?a=1&b=2', 'https://cdn.test/v/v720/s003.m4s?a=1&b=2']);
  assert.deepEqual(v.segs.map(s => s.t), [0, 4, 8]);
  const a = p.reps[2];
  assert.equal(a.segs.length, 2); assert.equal(a.segs[1].url, 'https://cdn.test/v/a/240000.m4s');
});
test('DASH: one file per track (Instagram style), segment lists, ads periods, encryption and live', () => {
  const D = dashCtx().__vcpDash;
  const ig = D.parse(`<MPD mediaPresentationDuration="PT0H0M7.5S"><Period><AdaptationSet><Representation id="1" mimeType="video/mp4" width="720" height="1280" bandwidth="900000">
    <BaseURL>https://scontent.test/v/t1.mp4?efg=x&amp;oh=y</BaseURL><SegmentBase indexRange="900-1000"><Initialization range="0-899"/></SegmentBase></Representation></AdaptationSet>
    <AdaptationSet><Representation id="2" mimeType="audio/mp4" bandwidth="64000" audioSamplingRate="44100"><BaseURL>a.mp4</BaseURL></Representation></AdaptationSet></Period></MPD>`, 'https://scontent.test/v/m.mpd');
  assert.equal(ig.duration, 7.5);
  assert.equal(ig.reps[0].whole, true); assert.equal(ig.reps[0].segs[0].url, 'https://scontent.test/v/t1.mp4?efg=x&oh=y');
  assert.deepEqual({ ...ig.reps[0].init.range }, { off: 0, len: 900 }); assert.equal(ig.reps[1].type, 'audio');
  const list = D.parse(`<MPD mediaPresentationDuration="PT4S"><Period><AdaptationSet mimeType="video/mp4"><Representation id="r" bandwidth="1"><BaseURL>https://c.test/f.mp4</BaseURL>
    <SegmentList><Initialization range="0-99"/><SegmentURL mediaRange="100-199"/><SegmentURL mediaRange="200-299"/></SegmentList></Representation></AdaptationSet></Period></MPD>`, 'https://c.test/');
  assert.deepEqual(list.reps[0].segs.map(s => s.range.off), [100, 200]);
  const ads = D.parse(`<MPD mediaPresentationDuration="PT65S"><Period id="ad" duration="PT5S"><AdaptationSet mimeType="video/mp4"><Representation id="ad" bandwidth="1"><BaseURL>ad.mp4</BaseURL></Representation></AdaptationSet></Period>
    <Period id="main" start="PT5S"><AdaptationSet mimeType="video/mp4"><Representation id="main" bandwidth="1"><BaseURL>main.mp4</BaseURL></Representation></AdaptationSet></Period></MPD>`, 'https://c.test/');
  assert.equal(ads.duration, 60); assert.equal(ads.reps[0].id, 'main');
  const enc = D.parse(`<MPD mediaPresentationDuration="PT4S"><Period><AdaptationSet mimeType="video/mp4"><ContentProtection schemeIdUri="urn:x"/><Representation id="r" bandwidth="1"/></AdaptationSet></Period></MPD>`, 'https://c.test/');
  assert.equal(enc.encrypted, true); assert.equal(enc.reps.length, 0);
  assert.equal(D.parse(`<MPD type="dynamic"><Period/></MPD>`, 'https://c.test/').live, true);
});
test('DASH: grab finds the manifest of this player by its setup bytes, takes the best quality, keeps piece order', async () => {
  const D = dashCtx().__vcpDash;
  const moov = tag => new Uint8Array(box('moov', [...tag].map(c => c.charCodeAt(0))));
  const mk = (name, dur) => ({ url: 'https://c.test/' + name + '.mpd', t: 1, text: `<MPD mediaPresentationDuration="PT${dur}S"><Period>
    <AdaptationSet mimeType="video/mp4"><SegmentTemplate timescale="1" duration="2" initialization="${name}-$RepresentationID$-init" media="${name}-$RepresentationID$-$Number$"/>
      <Representation id="lo" bandwidth="100" height="360" codecs="vp09"/><Representation id="hi" bandwidth="900" height="720" codecs="avc1"/></AdaptationSet>
    <AdaptationSet mimeType="audio/mp4"><SegmentTemplate timescale="1" duration="2" initialization="${name}-a-init" media="${name}-a-$Number$"/><Representation id="a" bandwidth="64"/></AdaptationSet></Period></MPD>` });
  const asked = [];
  const fetchBytes = async (u, rg) => { asked.push(u); await new Promise(r => setTimeout(r, Math.random() * 5));
    const n = u.split('/').pop(); return /init$/.test(n) ? moov(n.replace(/-(lo|hi)-init$/, '-v-init')) : new Uint8Array([...n].map(c => c.charCodeAt(0))); };
  const inits = new Set([D.moovHash(moov('feedB-v-init'))]);      // the player was fed clip B (in low quality)
  const g = await D.grab({ manifests: [mk('feedA', 6), mk('feedB', 6), mk('other', 30)], duration: 6, inits, fetchBytes });
  assert.equal(g.blobs.length, 2);
  const text = new TextDecoder().decode(new Uint8Array(await g.blobs[0].arrayBuffer()));
  assert.ok(text.endsWith('feedB-hi-1feedB-hi-2feedB-hi-3'), text);     // best (and H.264) quality, in order
  assert.ok(!asked.some(u => /other/.test(u)), 'a clip of another length is never touched');
  const none = await D.grab({ manifests: [mk('feedA', 6), mk('feedC', 6)], duration: 6, inits, fetchBytes });
  assert.match(none.reason, /no manifest matches/);
});
test('DASH (Instagram feed): another reel of the same length is never copied — not even when it is the only manifest', async () => {
  const D = dashCtx().__vcpDash;
  const moov = tag => new Uint8Array(box('moov', [...tag].map(c => c.charCodeAt(0))));
  const mk = (name, dur) => ({ url: 'https://c.test/' + name + '.mpd', t: 1, text: `<MPD mediaPresentationDuration="PT${dur}S"><Period>
    <AdaptationSet mimeType="video/mp4"><SegmentTemplate timescale="1" duration="2" initialization="${name}-v-init" media="${name}-v-$Number$"/><Representation id="v" bandwidth="900" height="720" codecs="avc1"/></AdaptationSet>
    <AdaptationSet mimeType="audio/mp4"><SegmentTemplate timescale="1" duration="2" initialization="${name}-a-init" media="${name}-a-$Number$"/><Representation id="a" bandwidth="64"/></AdaptationSet></Period></MPD>` });
  const fetchBytes = async u => { const n = u.split('/').pop(); return /init$/.test(n) ? moov(n) : new Uint8Array([1]); };
  // the reel on screen was fed "mine"; the page only holds the manifest of the preloaded next reel
  const only = await D.grab({ manifests: [mk('next', 30)], duration: 30, inits: new Set([D.moovHash(moov('mine-v-init'))]), fetchBytes });
  assert.ok(!only.blobs, 'refused'); assert.match(only.reason, /no manifest matches/);
  // nothing captured from the player: no guessing by length / newest
  const blind = await D.grab({ manifests: [mk('a', 30), mk('b', 30)], duration: 30, inits: new Set(), fetchBytes });
  assert.ok(!blind.blobs); assert.match(blind.reason, /cannot tell/);
  // many reels on the page, the right one found through its sound track (one check per reel)
  const many = Array.from({ length: 20 }, (_, i) => mk('r' + i, 30));
  const asked = [];
  const g = await D.grab({ manifests: many, duration: 30, inits: new Set([D.moovHash(moov('r3-a-init'))]),
    fetchBytes: async (u, rg) => { asked.push(u); return fetchBytes(u, rg); } });
  assert.ok(g.blobs, g.reason); assert.ok(asked.some(u => /r3-v-1$/.test(u)) && !asked.some(u => /r(?!3)\d+-v-1$/.test(u)), 'reel 3, and only it, downloaded');
});

// ---------- merge.js: two fragmented-MP4 tracks -> one file ----------
const u32 = n => [n >>> 24, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];
const box = (t, ...parts) => { const body = parts.flatMap(p => [...p]); return [...u32(body.length + 8), ...[...t].map(c => c.charCodeAt(0)), ...body]; };
const full = (t, ...parts) => box(t, [0, 0, 0, 0], ...parts);
function track(id, timescale, fragTimes, fill) {
  const mvhd = full('mvhd', u32(0), u32(0), u32(1000), u32(0), new Array(76).fill(0), u32(id + 1));
  const tkhd = full('tkhd', u32(0), u32(0), u32(id), new Array(68).fill(0));
  const mdhd = full('mdhd', u32(0), u32(0), u32(timescale), u32(0), [0, 0, 0, 0]);
  const init = box('moov', mvhd, box('trak', tkhd, box('mdia', mdhd)), box('mvex', full('trex', u32(id), u32(1), u32(0), u32(0), u32(0))));
  const frags = fragTimes.map((t, i) => [
    ...box('moof', full('mfhd', u32(i + 1)), box('traf', full('tfhd', u32(id)), full('tfdt', u32(Math.round(t * timescale))))),
    ...box('mdat', new Array(900).fill(0).map((_, k) => (k * 7 + fill + i * 13) & 255))]);
  return [new Uint8Array(init), ...frags.map(f => new Uint8Array(f))];
}
const topBoxes = b => { const out = []; for (let o = 0; o + 8 <= b.length;) { const s = ((b[o] << 24) | (b[o + 1] << 16) | (b[o + 2] << 8) | b[o + 3]) >>> 0; out.push(String.fromCharCode(b[o + 4], b[o + 5], b[o + 6], b[o + 7])); o += s; } return out; };
test('merge: video + audio buffers become one MP4, fragments in time order, clashing track ids renumbered', () => {
  const ctx = load('merge.js', vm.createContext({ Uint8Array, Set, Math, Error, String, isFinite }));
  const v = track(1, 1000, [0, 2, 4], 1), a = track(1, 48000, [0, 2, 4], 99);
  const out = ctx.__vcpMerge([{ chunks: v }, { chunks: a }], 6);
  const names = topBoxes(out);
  assert.deepEqual(names.slice(0, 2), ['ftyp', 'moov']);
  assert.equal(names.filter(n => n === 'moof').length, 6); assert.equal(names.filter(n => n === 'mdat').length, 6);
});
test('merge: a gap in the data, or a clip that stops early, is refused', () => {
  const ctx = load('merge.js', vm.createContext({ Uint8Array, Set, Math, Error, String, isFinite }));
  assert.throws(() => ctx.__vcpMerge([{ chunks: track(1, 1000, [0, 2, 4, 12, 14], 1) }], 16), /gap in data/);
  assert.throws(() => ctx.__vcpMerge([{ chunks: track(1, 1000, [0, 2, 4], 1) }], 30), /not fully buffered/);
});

// one buffer carrying video and sound: every fragment holds a traf for each track
function muxed(fragTimes) {
  const mvhd = full('mvhd', u32(0), u32(0), u32(1000), u32(0), new Array(76).fill(0), u32(3));
  const trak = (id, ts) => box('trak', full('tkhd', u32(0), u32(0), u32(id), new Array(68).fill(0)), box('mdia', full('mdhd', u32(0), u32(0), u32(ts), u32(0), [0, 0, 0, 0])));
  const init = box('moov', mvhd, trak(1, 1000), trak(2, 48000), box('mvex', full('trex', u32(1), u32(1), u32(0), u32(0), u32(0)), full('trex', u32(2), u32(1), u32(0), u32(0), u32(0))));
  const frags = fragTimes.map((t, i) => [
    ...box('moof', full('mfhd', u32(i + 1)), box('traf', full('tfhd', u32(1)), full('tfdt', u32(Math.round(t * 1000)))),
      box('traf', full('tfhd', u32(2)), full('tfdt', u32(Math.round(t * 48000))))),
    ...box('mdat', new Array(900).fill(0).map((_, k) => (k * 5 + i * 11) & 255))]);
  return [new Uint8Array(init), ...frags.map(f => new Uint8Array(f))];
}
test('merge: video and sound in the same fragments (one buffer) are understood', () => {
  const ctx = load('merge.js', vm.createContext({ Uint8Array, Set, Math, Error, String, isFinite, Object }));
  const st = ctx.__vcpStarts(muxed([0, 2, 4, 6]));
  assert.equal(st.length, 2); assert.deepEqual([...st[0]], [0, 2, 4, 6]); assert.deepEqual([...st[1]], [0, 2, 4, 6]);
  const out = ctx.__vcpMerge([{ chunks: [...muxed([0, 2]), ...muxed([2, 4, 6]).slice(1)] }], 8);   // repeated piece dropped
  assert.equal(topBoxes(out).filter(n => n === 'moof').length, 4);
  assert.throws(() => ctx.__vcpMerge([{ chunks: muxed([0, 2, 8, 10]) }], 12), /gap in data/);
});

// ---------- hook.js: memory cap and live streams ----------
// a MessageChannel whose ports don't keep the test process running
class QuietChannel {
  constructor() {
    const c = new MessageChannel();
    for (const p of [c.port1, c.port2]) {
      Object.defineProperty(p, 'onmessage', { configurable: true, set(f) { p.addEventListener('message', f); p.start(); p.unref(); } });
      p.unref();
    }
    return c;
  }
}
function hookWorld() {
  const listeners = [], posted = [], ports = [];
  class SourceBuffer { appendBuffer() {} remove() {} addEventListener() {} }
  class MediaSource { constructor() { this.duration = NaN; this.readyState = 'open'; } addSourceBuffer() { return new SourceBuffer(); } }
  let n = 0;
  const win = {
    MediaSource, SourceBuffer, URL: { createObjectURL: () => 'blob:test/' + (++n) }, performance: { now: () => Date.now() },
    setInterval: () => 0, setTimeout, clearTimeout, WeakRef, WeakMap, Map, Set, Uint8Array, ArrayBuffer, Promise, Math, Object, String, Error, isFinite, Array, Blob,
    PerformanceObserver: class { observe() {} },
    addEventListener: (t, f) => { if (t === 'message') listeners.push(f); },
    removeEventListener: () => {},
    postMessage: (m, o, t) => { posted.push(m); if (m && m.vcp === 'rc-port' && t) ports.push(t[0]); },
    MessageChannel: QuietChannel, MessagePort, MessageEvent,
    fetch: async () => ({ ok: false, status: 404 })
  };
  win.Object = Object;
  const ctx = vm.createContext(win);
  const inner = vm.runInContext('window = globalThis; window', ctx);          // what the page script sees as "window"
  load('merge.js', ctx); load('hook.js', ctx);
  const ask = async msg => { const before = posted.length; for (const f of listeners) await f({ source: inner, data: msg }); return posted.slice(before); };
  return { win, ask, ports };
}
const initSeg = () => new Uint8Array([...box('ftyp', [105, 115, 111, 109]), ...box('moov', [1, 2, 3, 4])]);
test('hook: one very long video stays under the memory cap and is reported as too long', async () => {
  const { win, ask } = hookWorld();
  const ms = new win.MediaSource(); ms.duration = 7200;
  const url = win.URL.createObjectURL(ms), sb = ms.addSourceBuffer('video/mp4');
  sb.appendBuffer(initSeg().buffer);
  const piece = new Uint8Array(8 * 1048576); piece.set(box('moof', [0]), 0);
  let rss0 = process.memoryUsage().arrayBuffers;
  for (let i = 0; i < 40; i++) sb.appendBuffer(piece.buffer);                 // 320 MB fed to the player
  if (global.gc) global.gc();
  const held = process.memoryUsage().arrayBuffers - rss0;
  assert.ok(held < 190 * 1048576, 'kept ' + Math.round(held / 1048576) + ' MB');
  const res = (await ask({ vcp: 'req', id: 'a', src: url, duration: 7200 })).find(m => m.vcp === 'res');
  assert.equal(res.ok, false); assert.match(res.reason, /too long to copy from the player/); assert.equal(res.need, undefined);
});
test('hook: a live stream keeps nothing', async () => {
  const { win, ask } = hookWorld();
  const ms = new win.MediaSource(); ms.duration = Infinity;
  const url = win.URL.createObjectURL(ms), sb = ms.addSourceBuffer('video/mp4');
  if (global.gc) global.gc();
  const m0 = process.memoryUsage().arrayBuffers;
  sb.appendBuffer(initSeg().buffer);
  const piece = new Uint8Array(4 * 1048576);
  for (let i = 0; i < 20; i++) sb.appendBuffer(piece.buffer);
  if (global.gc) global.gc();
  const kept = process.memoryUsage().arrayBuffers - m0;
  assert.ok(kept < 16 * 1048576, 'kept ' + Math.round(kept / 1048576) + ' MB');
  const res = (await ask({ vcp: 'req', id: 'b', src: url, duration: Infinity })).find(m => m.vcp === 'res');
  assert.match(res.reason, /live stream/);
});
test('hook: a player that has not been told its length yet is still copied', async () => {
  const { win, ask } = hookWorld();
  const ms = new win.MediaSource(); ms.duration = Infinity;                 // as browsers report it before the end is known
  const url = win.URL.createObjectURL(ms), sb = ms.addSourceBuffer('video/mp4');
  const [init, ...frags] = track(1, 1000, [0, 2, 4], 5);
  sb.appendBuffer(init.buffer); for (const f of frags) sb.appendBuffer(f.buffer);
  const res = (await ask({ vcp: 'req', id: 'c', src: url, duration: 6 })).find(m => m.vcp === 'res');
  assert.equal(res.ok, true); assert.equal(res.kind, 'mp4');
});
test('hook: older players are still forgotten first when there are several', () => {
  const { win } = hookWorld();
  const m0 = process.memoryUsage().arrayBuffers;
  for (let p = 0; p < 6; p++) {
    const ms = new win.MediaSource(); ms.duration = 60; win.URL.createObjectURL(ms);
    const sb = ms.addSourceBuffer('video/mp4'); sb.appendBuffer(initSeg().buffer);
    for (let i = 0; i < 10; i++) sb.appendBuffer(new Uint8Array(5 * 1048576).buffer);   // 50 MB each, 300 MB in all
  }
  if (global.gc) global.gc();
  assert.ok(process.memoryUsage().arrayBuffers - m0 < 230 * 1048576);
});

test('hook: the capture core also runs on its own (as inside a worker)', () => {
  const { win } = hookWorld();
  class SourceBuffer { appendBuffer() {} }
  class MediaSource { constructor() { this.duration = 6; this.readyState = 'open'; } addSourceBuffer() { return new SourceBuffer(); } }
  const wctx = vm.createContext({ MediaSource, SourceBuffer, performance: { now: () => 1 }, setInterval: () => 0, WeakRef, WeakMap, Uint8Array, ArrayBuffer, Math, String });
  const core = vm.runInContext('(' + win.__vcpExt.coreSrc + ')(globalThis)', wctx);
  const ms = new MediaSource(), sb = ms.addSourceBuffer('video/mp4');
  const [init, ...frags] = track(1, 1000, [0, 2, 4], 3);
  sb.appendBuffer(init.buffer); frags.forEach(f => sb.appendBuffer(f.buffer));
  assert.equal(core.entries.length, 1); assert.equal(core.entries[0].bufs[0].gens[0].media.length, 3);
});
test('hook: a player fed from a worker is found by its length and copied', async () => {
  const { win, ask } = hookWorld();
  const [init, ...frags] = track(1, 1000, [0, 2, 4], 7);
  const entry = { id: 'w1', bufs: [{ mime: 'video/mp4', sb: null, gens: [{ key: 'k', init, media: frags, bytes: 2700, webm: false, t: 1 }] }] };
  let askedD = null;
  win.__vcpExt.addProvider({ find: async D => { askedD = D; return entry; } });
  const res = (await ask({ vcp: 'req', id: 'w', src: '', msid: '', wh: true, duration: 6 })).find(m => m.vcp === 'res');
  assert.equal(askedD, 6); assert.equal(res.ok, true); assert.equal(res.kind, 'mp4');
});

test('hook: only the most recently fed players are kept (feeds preload many)', () => {
  const { win } = hookWorld();
  let clock = 0; win.performance.now = () => ++clock;
  const sbs = [];
  for (let p = 0; p < 9; p++) {
    const ms = new win.MediaSource(); ms.duration = 10; win.URL.createObjectURL(ms);
    const sb = ms.addSourceBuffer('video/mp4'); sb.appendBuffer(initSeg().buffer); sbs.push(sb);
  }
  sbs.forEach(sb => sb.appendBuffer(new Uint8Array(1000).buffer));
  sbs[0].appendBuffer(new Uint8Array(1000).buffer);                         // the first one is watched again
  const held = win.__vcpExt.stats().filter(x => x.bytes > 0);
  assert.equal(held.length, 6);
  assert.ok(held.some(x => x.t === Math.max(...held.map(y => y.t))), 'newest kept');
  const st = win.__vcpExt.stats();
  assert.ok(st[0].bytes > 0, 'the player watched again is kept');
  assert.equal(st[1].bytes, 0); assert.equal(st[2].bytes, 0); assert.equal(st[3].bytes, 0);
});
test('hook: the player being fed keeps its pieces when later-made players push past the cap (reels feed)', () => {
  const { win } = hookWorld();
  let clock = 0; win.performance.now = () => ++clock;
  const vids = [];                                                          // the page's <video> elements
  win.document = { querySelectorAll: () => vids };
  const mk = playing => { const ms = new win.MediaSource(); ms.duration = 120; const src = win.URL.createObjectURL(ms);
    vids.push({ paused: !playing, ended: false, currentSrc: src, src, getAttribute: () => null });
    const sb = ms.addSourceBuffer('video/mp4'); sb.appendBuffer(initSeg().buffer); return sb; };
  const watched = mk(true);                                                     // the reel you opened: made first
  for (let i = 0; i < 4; i++) watched.appendBuffer(new Uint8Array(10 * 1048576).buffer);
  const pre = [mk(false), mk(false), mk(false)];                                           // the feed preloads the next ones
  for (let r = 0; r < 4; r++) {
    pre.forEach(sb => sb.appendBuffer(new Uint8Array(12 * 1048576).buffer));
    watched.appendBuffer(new Uint8Array(10 * 1048576).buffer);              // ...while the first keeps playing
  }
  const st = win.__vcpExt.stats();
  assert.equal(st.length, 4, 'no player is dropped from the list');
  assert.ok(st[0].bytes >= 80 * 1048576, 'the playing reel kept all ' + Math.round(st[0].bytes / 1048576) + ' MB');
  assert.ok(st.reduce((a, x) => a + x.bytes, 0) <= 160 * 1048576, 'still under the cap');
});
test('rescue, one file at a time: unrelated files are passed over, the right one completes the copy', () => {
  const ctx = load('merge.js', vm.createContext({ Uint8Array, Math, Set, Error, Object, String, Array, isFinite }));
  const [init, ...frags] = track(1, 1000, [0, 2, 4], 11);
  let seed = 7; const rnd = () => (seed = (seed * 1103515245 + 12345) >>> 0) >>> 24;
  const other = track(1, 1000, [0, 2, 4], 99).map((c, i) => i ? c.map((b, k) => k > 60 ? rnd() : b) : c);   // another clip's pictures
  const cat = a => { const o = new Uint8Array(a.reduce((n, x) => n + x.length, 0)); let k = 0; for (const x of a) { o.set(x, k); k += x.length; } return o; };
  const rs = ctx.__vcpRescuer([{ chunks: [init, frags[0], frags[1]] }], 6);  // only the first 4 s were played
  assert.equal(rs.offer(cat(other)), false);
  assert.equal(rs.offer(cat([init, ...frags])), true);
  assert.deepEqual(topBoxes(rs.result()), ['ftyp', 'moov', 'moof', 'mdat', 'moof', 'mdat', 'moof', 'mdat']);
});
test('hook: WebM clusters cut across pieces are put back together exactly, and returned as a file', async () => {
  const { win, ask } = hookWorld();
  const vintSz = n => [0x40 | (n >> 8), n & 255];                            // 2-byte EBML size
  const el = (id, body) => [...id, ...vintSz(body.length), ...body];
  const head = el([0x1A, 0x45, 0xDF, 0xA3], [0x42, 0x86, 0x81, 0x01]);
  const info = el([0x15, 0x49, 0xA9, 0x66], el([0x2A, 0xD7, 0xB1], [0x0F, 0x42, 0x40]));       // timecode scale 1e6 (ms)
  const seg = [0x18, 0x53, 0x80, 0x67, 0x01, 0xFF, 0xFF, 0xFF, 0xFF, 0xFF, 0xFF, 0xFF];     // unknown size
  const cluster = (ms, fill) => el([0x1F, 0x43, 0xB6, 0x75], [0xE7, 0x82, ms >> 8, ms & 255, ...el([0xA3], new Array(300).fill(fill))]);
  const init = [...head, ...seg, ...info], c0 = cluster(0, 1), c1 = cluster(2000, 2), c2 = cluster(4000, 3);
  const ms = new win.MediaSource(); ms.duration = 6;
  const url = win.URL.createObjectURL(ms), sb = ms.addSourceBuffer('video/webm');
  const all = [...init, ...c0, ...c1, ...c2], cut = init.length + c0.length + 100;
  sb.appendBuffer(new Uint8Array(all.slice(0, cut)).buffer); sb.appendBuffer(new Uint8Array(all.slice(cut)).buffer);
  const res = (await ask({ vcp: 'req', id: 'wm', src: url, duration: 6 })).find(m => m.vcp === 'res');
  assert.equal(res.ok, true, res.reason); assert.equal(res.kind, 'tracks');
  const got = new Uint8Array(await res.tracks[0].buf.arrayBuffer());
  assert.deepEqual([...got], all);
});

// coverage maths: what the copy decides from what the player was fed
function feed(win, gens, D) {
  const ms = new win.MediaSource(); ms.duration = D;
  const url = win.URL.createObjectURL(ms), sb = ms.addSourceBuffer('video/mp4');
  for (const [fill, times] of gens) { const [init, ...frags] = track(1, 1000, times, fill); sb.appendBuffer(init.buffer); frags.forEach(f => sb.appendBuffer(f.buffer)); }
  return url;
}
test('coverage: missing parts are reported as time ranges', async () => {
  const { win, ask } = hookWorld();
  const url = feed(win, [[1, [0, 2, 4, 10, 12]]], 14);
  const res = (await ask({ vcp: 'req', id: 'g', src: url, duration: 14 })).find(m => m.vcp === 'res');
  assert.equal(res.ok, false); assert.equal(res.need.length, 1);
  const [a, b] = res.need[0]; assert.ok(a >= 5.9 && a <= 6.1 && b >= 9.9 && b <= 10.1, JSON.stringify(res.need));
});
test('coverage: a complete low quality and a partial high quality — best quality wanted, unless "prefer speed"', async () => {
  const { win, ask } = hookWorld();
  // low quality: whole clip, small pieces · high quality (other setup bytes): only the start, big pieces
  const ms = new win.MediaSource(); ms.duration = 8;
  const url = win.URL.createObjectURL(ms), sb = ms.addSourceBuffer('video/mp4');
  const lo = track(1, 1000, [0, 2, 4, 6], 1), hi = track(1, 90000, [0, 2], 2);
  const big = f => { const b = new Uint8Array(f.length + 20000); b.set(f); const v = new DataView(b.buffer); v.setUint32(f.length - 908, 908 + 20000); return b; };
  sb.appendBuffer(lo[0].buffer); lo.slice(1).forEach(f => sb.appendBuffer(f.buffer));
  sb.appendBuffer(hi[0].buffer); hi.slice(1).forEach(f => sb.appendBuffer(big(f).buffer));
  const want = (await ask({ vcp: 'req', id: 'q1', src: url, duration: 8 })).find(m => m.vcp === 'res');
  assert.equal(want.ok, false, 'the high quality is incomplete: its missing part is asked for');
  assert.ok(want.need.some(([a, b]) => a >= 3.9 && b >= 7.9), JSON.stringify(want.need));
  const fast = (await ask({ vcp: 'req', id: 'q2', src: url, duration: 8, settle: true })).find(m => m.vcp === 'res');
  assert.equal(fast.ok, true, 'prefer speed: the complete low quality is taken'); assert.equal(fast.kind, 'mp4');
});
// fragments that say how long they play: [start, length] in seconds → trun with one sample of that duration
function trackLen(id, timescale, frags, fill) {
  const mvhd = full('mvhd', u32(0), u32(0), u32(1000), u32(0), new Array(76).fill(0), u32(id + 1));
  const tkhd = full('tkhd', u32(0), u32(0), u32(id), new Array(68).fill(0));
  const mdhd = full('mdhd', u32(0), u32(0), u32(timescale), u32(0), [0, 0, 0, 0]);
  const init = box('moov', mvhd, box('trak', tkhd, box('mdia', mdhd)), box('mvex', full('trex', u32(id), u32(1), u32(0), u32(0), u32(0))));
  const out = frags.map(([t, len], i) => [
    ...box('moof', full('mfhd', u32(i + 1)), box('traf', full('tfhd', u32(id)), full('tfdt', u32(Math.round(t * timescale))),
      box('trun', [0, 0, 0x01, 0x00], u32(1), u32(Math.round(len * timescale))))),
    ...box('mdat', new Array(900).fill(0).map((_, k) => (k * 5 + fill + i * 11) & 255))]);
  return [new Uint8Array(init), ...out.map(f => new Uint8Array(f))];
}
test('fragment lengths: one long sound fragment covers the whole clip (2.12) — not "2 s and the rest missing"', async () => {
  const ctx = load('merge.js', vm.createContext({ Uint8Array, Set, Map, Math, Error, String, isFinite, Object }));
  const v = trackLen(1, 1000, [[0, 2], [2, 2], [4, 2]], 1), a = trackLen(1, 44100, [[0, 6]], 50);
  assert.deepEqual(JSON.parse(JSON.stringify(ctx.__vcpSpans(a))), [[[0, 6]]]);
  const out = ctx.__vcpMerge([{ chunks: v }, { chunks: a }], 6);
  assert.equal(topBoxes(out).filter(n => n === 'moof').length, 4);
  // the capture helper agrees: complete
  const { win, ask } = hookWorld();
  const ms = new win.MediaSource(); ms.duration = 6;
  const url = win.URL.createObjectURL(ms), vb = ms.addSourceBuffer('video/mp4'), ab = ms.addSourceBuffer('audio/mp4');
  v.forEach(f => vb.appendBuffer(f.buffer)); a.forEach(f => ab.appendBuffer(f.buffer));
  const res = (await ask({ vcp: 'req', id: 'len1', src: url, duration: 6 })).find(m => m.vcp === 'res');
  assert.equal(res.ok, true, JSON.stringify(res && res.need));
});
test('fragment lengths: a real gap, or an early end, is still found when the pieces say how long they are', () => {
  const ctx = load('merge.js', vm.createContext({ Uint8Array, Set, Map, Math, Error, String, isFinite, Object }));
  assert.throws(() => ctx.__vcpMerge([{ chunks: trackLen(1, 1000, [[0, 2], [4, 2]], 1) }], 6), /gap in data/);
  assert.throws(() => ctx.__vcpMerge([{ chunks: trackLen(1, 1000, [[0, 6]], 1) }], 20), /not fully buffered/);
  // uneven pieces that do join up are fine (the old guess from start times called the 1 s piece a gap)
  assert.doesNotThrow(() => ctx.__vcpMerge([{ chunks: trackLen(1, 1000, [[0, 1], [1, 5], [6, 1]], 1) }], 7));
});
// 2.12.3 — Instagram: a reel loaded early, then 6+ next reels preloaded while it plays
function feedPlayers(win, n) {
  const out = [];
  for (let p = 0; p < n; p++) {
    const ms = new win.MediaSource(); ms.duration = 10;
    const url = win.URL.createObjectURL(ms), sb = ms.addSourceBuffer('video/mp4'), frags = trackLen(1, 1000, [[0, 5], [5, 5]], p + 1);
    sb.appendBuffer(frags[0].buffer); sb.appendBuffer(frags[1].buffer);      // setup bytes + the first half
    out.push({ url, sb, frags });
  }
  return out;
}
test('hook: a player dropped for the player limit keeps its setup bytes — what it is fed later still completes the copy', async () => {
  const { win, ask } = hookWorld();
  let clock = 0; win.performance.now = () => ++clock;
  const ps = feedPlayers(win, 9);
  assert.equal(win.__vcpExt.stats()[0].bytes, 0, 'the player fed longest ago was dropped (not playing)');
  const m = (await ask({ vcp: 'mpds', id: 'k1', src: ps[0].url })).find(x => x.vcp === 'mpdlist');
  assert.equal(m.inits.length, 1, 'its setup fingerprint is still known (the DASH download can find its manifest)');
  ps[0].sb.appendBuffer(ps[0].frags[1].buffer); ps[0].sb.appendBuffer(ps[0].frags[2].buffer);   // it plays on: fed again
  const res = (await ask({ vcp: 'req', id: 'k2', src: ps[0].url, duration: 10 })).find(x => x.vcp === 'res');
  assert.equal(res.ok, true, 'complete again: ' + JSON.stringify(res && (res.need || res.reason)));
});
test('hook: the player playing on screen is never dropped for the player limit', () => {
  const { win } = hookWorld();
  let clock = 0; win.performance.now = () => ++clock;
  const first = feedPlayers(win, 1)[0];
  win.document = { querySelectorAll: () => [{ paused: false, ended: false, currentSrc: first.url, src: first.url, getAttribute: () => null }] };
  feedPlayers(win, 8);                                                     // the feed preloads 8 more reels
  const st = win.__vcpExt.stats();
  assert.ok(st[0].bytes > 0, 'the playing reel keeps what it was fed');
  assert.equal(st.filter(x => x.bytes > 0).length, 6, 'still 6 players kept in all');
});
test('private channel: once Reel Catcher says hello on the port, the page can neither ask nor see answers', async () => {
  const { win, ask, ports } = hookWorld();
  const url = feed(win, [[3, [0, 2, 4]]], 6);
  assert.equal(ports.length, 1, 'the helper offered a port');
  const p = ports[0], got = [];
  p.addEventListener('message', ev => got.push(ev.data)); p.start(); p.ref();
  p.postMessage({ vcp: 'hello' });
  await new Promise(r => setTimeout(r, 20));
  const viaWindow = await ask({ vcp: 'req', id: 'w', src: url, duration: 6 });
  assert.equal(viaWindow.length, 0, 'nothing answered on the window');
  p.postMessage({ vcp: 'req', id: 'p', src: url, duration: 6 });
  for (let i = 0; i < 50 && !got.some(m => m.vcp === 'res'); i++) await new Promise(r => setTimeout(r, 10));
  const res = got.find(m => m.vcp === 'res');
  assert.ok(res && res.ok, 'answered on the port'); p.close();
});

// ---------- zipstore.js: clip packs ----------
test('pack file: round trip, and it is a real ZIP', async () => {
  const ctx = load('zipstore.js', vm.createContext({ Blob, Uint8Array, Uint32Array, DataView, ArrayBuffer, TextEncoder, TextDecoder, Math, Error, Promise }));
  const a = new Blob([new Uint8Array(300000).map((_, i) => i * 31)]), b = new Blob(['{"hello":"wörld"}']);
  const zip = await ctx.ZipStore.write([{ name: 'pack.json', blob: b }, { name: 'clips/001-ünï.mp4', blob: a }]);
  const back = await ctx.ZipStore.read(zip);
  assert.deepEqual(back.map(e => e.name), ['pack.json', 'clips/001-ünï.mp4']);
  assert.equal(await back[0].blob.text(), '{"hello":"wörld"}');
  assert.deepEqual(new Uint8Array(await back[1].blob.arrayBuffer()), new Uint8Array(await a.arrayBuffer()));
  assert.equal(await ctx.ZipStore.crc32(new Blob(['123456789'])), 0xCBF43926);          // the standard check value
  const tmp = path.join(require('node:os').tmpdir(), 'rc-pack-test.zip');
  fs.writeFileSync(tmp, Buffer.from(await zip.arrayBuffer()));
  const { execFileSync } = require('node:child_process');
  let listing = '';
  try { listing = execFileSync('unzip', ['-t', tmp]).toString(); } catch (e) { if (e.code !== 'ENOENT') throw e; }
  if (listing) assert.match(listing, /No errors detected/);
  await assert.rejects(ctx.ZipStore.read(new Blob(['not a zip at all, just some text here'])), /not a Reel Catcher pack/);
});
