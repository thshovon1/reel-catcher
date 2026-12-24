'use strict';
// The part of the Windows check that runs inside the browser. It uses the released program files unchanged, through the same messages
// their own pages use. Everything is synthetic and stays on this computer: the only address it talks to is the script on 127.0.0.1.
const Q = new URLSearchParams(location.search), HOST = 'http://127.0.0.1:' + Q.get('port'), TOKEN = Q.get('token') || '', $ = id => document.getElementById(id);
const R = { started: new Date().toISOString(), env: {}, codecs: [], tests: [], bench: [], files: [], notes: [] }; let group = '';
const post = (path, body) => fetch(HOST + path, { method: 'POST', headers: { 'X-QA': TOKEN }, body }).catch(() => null), sleep = ms => new Promise(r => setTimeout(r, ms));
const now = t => { $('now').textContent = t; post('/log', t); };
const within = (p, ms, what) => Promise.race([p, sleep(ms).then(() => { throw new Error('no answer within ' + Math.round(ms / 1000) + ' s' + (what ? ': ' + what : '')); })]);
function note(state, name, info = '') {
  R.tests.push({ group, state, name, info: String(info || '') }); let ul = $('list').querySelector('ul[data-g="' + group + '"]');
  if (!ul) { const h = document.createElement('h2'); h.textContent = group; ul = document.createElement('ul'); ul.dataset.g = group; $('list').append(h, ul); }
  const li = document.createElement('li'), b = document.createElement('b'); li.className = { pass: 'ok', fail: 'bad', blocked: 'no' }[state]; b.textContent = { pass: 'PASSED', fail: 'FAILED', blocked: 'N/A' }[state]; li.append(b, name);
  if (info) { const s = document.createElement('small'); s.textContent = info; li.append(s); } ul.append(li); post('/log', '  ' + b.textContent.padEnd(7) + name + (state === 'fail' && info ? '  [' + String(info).slice(0, 300) + ']' : ''));
}
const ok = (name, good, info) => note(good ? 'pass' : 'fail', name, good ? '' : typeof info === 'string' ? info : JSON.stringify(info)), blocked = (name, why) => note('blocked', name, why);
async function section(name, ms, fn) { group = name; now(name + '…'); try { await within(fn(), ms, name); } catch (e) { ok(name + ': ran to the end', false, String(e && e.stack || e).slice(0, 500)); } }

const msg = m => chrome.runtime.sendMessage(m), get = async n => (await fetch(HOST + '/media/' + n, { cache: 'no-store' })).blob(), clips = async () => (await ClipDB.allMeta()).filter(c => !c.deletedAt);
const hex = async b => [...new Uint8Array(await crypto.subtle.digest('SHA-256', b))].map(x => x.toString(16).padStart(2, '0')).join('');
const wipe = async () => { await msg({ type: 'wipeNow' }); };
async function put(id, blob, extra = {}) {
  const mime = extra.mime || blob.type || 'video/mp4', gif = /gif/.test(mime);
  await ClipDB.put(Object.assign({ id, kind: gif ? 'gif' : 'video', mime, size: blob.size, info: '', created: Date.now(), name: id, thumb: '', src: '', key: '', expires: Date.now() + 7200000, probed: 9 }, extra), new Blob([blob], { type: mime }));
}
// a conversion asked for exactly as the library page asks for it
function make(id, form, extra = {}, stopAfter = 0) {
  const job = 'qa-' + crypto.randomUUID().slice(0, 12), t0 = performance.now();
  return new Promise((res, rej) => {
    const end = v => { chrome.runtime.onMessage.removeListener(hear); clearTimeout(limit); res(Object.assign({ ms: performance.now() - t0 }, v)); };
    const hear = m => { if (m && m.job === job && m.type === 'gifJobDone') end(m); }, limit = setTimeout(() => { chrome.runtime.onMessage.removeListener(hear); rej(new Error('conversion did not end')); }, 120000);
    chrome.runtime.onMessage.addListener(hear); if (stopAfter) setTimeout(() => msg({ type: 'abort', job }), stopAfter);
    msg(Object.assign({ type: 'variant', job, id, form, quiet: true }, extra)).then(r => { if (!r || !r.ok) end({ ok: false, reason: r && r.reason }); else if (r.existing) end({ ok: true, id: r.existing, existing: true }); }, rej);
  });
}
const file = async id => ClipDB.getData(id), save = async (name, blob, expect) => { R.files.push(Object.assign({ name, bytes: blob.size, sha256: await hex(await blob.arrayBuffer()) }, expect)); await post('/file/' + name, blob); };

// ---- looking into results without using the product's own reader ----
async function gifFacts(blob) {
  const d = new ImageDecoder({ data: await blob.arrayBuffer(), type: 'image/gif' }); await d.completed; await d.tracks.ready; let us = 0, w = 0, h = 0, clear = false; const n = d.tracks.selectedTrack.frameCount;
  for (let i = 0; i < n; i++) { const { image } = await d.decode({ frameIndex: i }); us += image.duration || 0; w = image.displayWidth; h = image.displayHeight; if (i === n - 1) { const c = new OffscreenCanvas(w, h), x = c.getContext('2d', { willReadFrequently: true }); x.drawImage(image, 0, 0); clear = x.getImageData(0, 0, 1, 1).data[3] === 0; } image.close(); }
  d.close(); return { frames: n, seconds: us / 1e6, w, h, clear };
}
async function mp4Facts(blob) {
  const b = new DataView(await blob.arrayBuffer()), out = { order: [], codecs: [], seconds: 0, whole: true }, s4 = p => String.fromCharCode(b.getUint8(p), b.getUint8(p + 1), b.getUint8(p + 2), b.getUint8(p + 3));
  const walk = (p, end, top) => { while (p + 8 <= end) {
    let n = b.getUint32(p), head = 8; const t = s4(p + 4); if (n === 1) { n = Number(b.getBigUint64(p + 8)); head = 16; } if (n === 0) n = end - p; if (n < head || p + n > end) { if (top) out.whole = false; return; }
    if (top) out.order.push(t); if (t === 'mvhd') { const v1 = b.getUint8(p + 8) === 1, q = p + 12 + (v1 ? 16 : 8); out.seconds = (v1 ? Number(b.getBigUint64(q + 4)) : b.getUint32(q + 4)) / b.getUint32(q); }
    if (t === 'stsd') out.codecs.push(s4(p + 20)); if (/^(moov|trak|mdia|minf|stbl)$/.test(t)) walk(p + head, p + n, false); p += n; } };
  walk(0, b.byteLength, true); const v = await player(blob).catch(() => null); if (v) { out.w = v.videoWidth; out.h = v.videoHeight; out.plays = v.duration; free(v); }
  out.fast = out.order.indexOf('moov') >= 0 && out.order.indexOf('moov') < out.order.indexOf('mdat'); return out;
}
const player = blob => new Promise((res, rej) => { const v = document.createElement('video'); v.muted = true; v.preload = 'auto'; v.onloadeddata = () => res(v); v.onerror = () => rej(new Error('the browser cannot play it')); v.src = URL.createObjectURL(blob); }), free = v => { URL.revokeObjectURL(v.src); v.removeAttribute('src'); v.load(); };
async function beat(blob) {                       // a white flash and a beep at every full second: the largest distance between the two
  const v = await player(blob), c = document.createElement('canvas'), x = c.getContext('2d', { willReadFrequently: true }), flash = []; c.width = c.height = 8; let on = false; const len = Math.min(v.duration, 4.5);
  for (let t = 1 / 60; t < len; t += 1 / 30) { await new Promise(r => { v.onseeked = r; v.currentTime = t; }); x.drawImage(v, 0, 0, 8, 8); const lit = x.getImageData(4, 4, 1, 1).data[0] > 128; if (lit && !on) flash.push(t - 1 / 60); on = lit; } free(v);
  const a = await new OfflineAudioContext(1, 1, 48000).decodeAudioData(await blob.arrayBuffer()), d = a.getChannelData(0), beep = []; let quiet = 9999;
  for (let i = 0; i < d.length; i++) { if (Math.abs(d[i]) > .15) { if (quiet > 4800) beep.push(i / 48000); quiet = 0; } else quiet++; }
  return { flashes: flash.length, beeps: beep.length, worst: Math.max(...flash.map(f => Math.min(...beep.map(b => Math.abs(b - f))))) };
}

// ---- what this computer and browser can do ----
async function environment() {
  const u = navigator.userAgentData, e = R.env, h = u ? await u.getHighEntropyValues(['platformVersion', 'architecture', 'bitness', 'fullVersionList', 'model']) : {};
  e.browser = (h.fullVersionList || []).filter(b => !/not.?a.?brand/i.test(b.brand)).map(b => b.brand + ' ' + b.version).join(', ') || navigator.userAgent; e.system = (u ? u.platform : navigator.platform) + ' ' + (h.platformVersion || '') + ' ' + (h.architecture || '') + (h.bitness || '');
  if (u && u.platform === 'Windows') e.windows = parseInt(h.platformVersion) >= 13 ? 'Windows 11' : 'Windows 10'; e.threads = navigator.hardwareConcurrency; e.memoryGB = navigator.deviceMemory; e.scaling = Math.round(devicePixelRatio * 100) + ' %'; e.screen = screen.width + ' × ' + screen.height;
  try { const g = document.createElement('canvas').getContext('webgl'), x = g.getExtension('WEBGL_debug_renderer_info'); e.graphics = g.getParameter(x ? x.UNMASKED_RENDERER_WEBGL : g.RENDERER); } catch (_) { e.graphics = 'unknown'; }
  e.reelCatcher = chrome.runtime.getManifest().version;
}
async function encodeVideo(codec, how) {           // really encodes 60 pictures: a claimed encoder that fails is reported as failing
  const cfg = { codec, width: 1280, height: 720, bitrate: 3e6, framerate: 30, hardwareAcceleration: how }; let s; try { s = await VideoEncoder.isConfigSupported(cfg); } catch (_) { return { can: false }; } if (!s.supported) return { can: false };
  const c = new OffscreenCanvas(1280, 720), x = c.getContext('2d'); let n = 0, bytes = 0, err = ''; const enc = new VideoEncoder({ output: k => { n++; bytes += k.byteLength; }, error: e => { err = e.message; } }), t0 = performance.now(); enc.configure(cfg);
  for (let i = 0; i < 60 && !err; i++) { x.fillStyle = 'hsl(' + i * 6 + ' 70% 50%)'; x.fillRect(0, 0, 1280, 720); x.fillStyle = '#fff'; x.fillRect(i * 18, 200, 160, 160); const f = new VideoFrame(c, { timestamp: i * 33333, duration: 33333 }); enc.encode(f, { keyFrame: i === 0 }); f.close(); while (enc.encodeQueueSize > 8) await sleep(2); }
  try { await within(enc.flush(), 20000); } catch (e) { err = err || e.message; } const ms = performance.now() - t0; try { enc.close(); } catch (_) {} return { can: n === 60 && !err, claimed: true, ms: Math.round(ms), bytes, err };
}
async function encodeAudio(codec) {
  const cfg = { codec, sampleRate: 48000, numberOfChannels: 2, bitrate: 128000 }; try { if (!(await AudioEncoder.isConfigSupported(cfg)).supported) return { can: false }; } catch (_) { return { can: false }; }
  let n = 0, err = ''; const enc = new AudioEncoder({ output: () => n++, error: e => { err = e.message; } }); enc.configure(cfg);
  for (let i = 0; i < 48; i++) { const d = new Float32Array(2048).map((_, k) => .3 * Math.sin((i * 1024 + k % 1024) / 17)), a = new AudioData({ format: 'f32-planar', sampleRate: 48000, numberOfFrames: 1024, numberOfChannels: 2, timestamp: Math.round(i * 1024 / .048), data: d }); enc.encode(a); a.close(); }
  try { await within(enc.flush(), 10000); } catch (e) { err = err || e.message; } try { enc.close(); } catch (_) {} return { can: n > 40 && !err, claimed: true, err };
}
const CAN = {};
async function codecs() {
  const add = (key, name, r, why) => { CAN[key] = r.can; R.codecs.push({ key, name, can: r.can, ms: r.ms, why, err: r.err || '' }); if (r.claimed && !r.can) ok(name + ': the browser offers it, but it failed', false, r.err); };
  add('avcHw', 'H.264 encoder, hardware', await encodeVideo('avc1.4d0028', 'prefer-hardware'), 'faster MP4 files'); add('avcSw', 'H.264 encoder, software', await encodeVideo('avc1.4d0028', 'prefer-software'), 'MP4 files');
  add('hevcHw', 'HEVC encoder, hardware', await encodeVideo('hvc1.1.6.L120.B0', 'prefer-hardware'), 'not used by Reel Catcher'); add('aac', 'AAC encoder', await encodeAudio('mp4a.40.2'), 'converting Opus sound for apps that want AAC'); add('opus', 'Opus encoder', await encodeAudio('opus'), 'sound where AAC is missing');
  const dec = async (key, name, D, cfg, why) => { let can = false; try { can = (await D.isConfigSupported(cfg)).supported; } catch (_) {} add(key, name, { can }, why); };
  await dec('dAvc', 'H.264 decoder', VideoDecoder, { codec: 'avc1.4d0028', codedWidth: 1280, codedHeight: 720 }, 'reading MP4 files'); await dec('dHevc', 'HEVC decoder', VideoDecoder, { codec: 'hvc1.1.6.L93.B0', codedWidth: 640, codedHeight: 360 }, 'converting iPhone (HEVC) videos'); await dec('dVp9', 'VP9 decoder', VideoDecoder, { codec: 'vp09.00.31.08', codedWidth: 1280, codedHeight: 720 }, 'converting WebM'); await dec('dAv1', 'AV1 decoder', VideoDecoder, { codec: 'av01.0.05M.08', codedWidth: 1280, codedHeight: 720 }, 'converting AV1');
  ok('an H.264 encoder works', CAN.avcHw || CAN.avcSw, 'without it no MP4 can be made'); if (!CAN.avcHw) blocked('hardware H.264 encoder', 'This browser and graphics driver do not offer one. MP4 files are made in software, which is slower.'); if (!CAN.aac) blocked('AAC encoder', 'This browser has none. Sound that is already AAC is still copied without loss. Opus sound cannot be converted to AAC here.');
}
async function loading() {
  const list = await (await fetch(chrome.runtime.getURL('qa/files.json'))).json(), bad = []; for (const [n, want] of Object.entries(list.files)) { try { if (await hex(await (await fetch(chrome.runtime.getURL(n))).arrayBuffer()) !== want) bad.push(n); } catch (_) { bad.push(n + ' (missing)'); } }
  ok(Object.keys(list.files).length + ' program files are identical to the release', !bad.length, bad.join(', ')); const m = chrome.runtime.getManifest(); ok('version ' + list.version, m.version === list.version, m.version); const v = await within(msg({ type: 'version' }), 8000); ok('the background script runs and is the same version', v && v.v === list.version, v);
  const st = await chrome.storage.local.get(null); ok('the profile is new and empty', !(await clips()).length && !st.licence, Object.keys(st).join(', '));
}
async function conversions() {
  await wipe(); const [loop, video, gif, sticker] = await Promise.all(['loop.mp4', 'video.mp4', 'anim.gif', 'sticker.gif'].map(get)), before = await hex(await loop.arrayBuffer()); await put('loop', loop, { key: HOST + '/p/1|v' }); await put('gif', gif, { mime: 'image/gif' }); await put('video', video); await put('sticker', sticker, { mime: 'image/gif' });
  for (const p of ['lightning', 'balanced', 'high', 'ultra', 'target']) {
    const r = await make('loop', 'gif', { preset: p, own: p === 'target' ? { mb: .5 } : undefined }), b = r.ok && await file(r.id); if (!b) { ok('GIF, ' + p, false, r); continue; }
    const f = await gifFacts(b); ok('GIF, ' + p + ': ' + f.w + ' × ' + f.h + ', ' + f.frames + ' pictures, right length' + (p === 'target' ? ', within 0.5 MB' : ''), Math.abs(f.seconds - 3) < .06 && f.frames > 10 && (p !== 'target' || b.size <= 5e5), [r, f, b.size]); R.bench.push({ what: 'GIF ' + p + ', 3 s loop', ms: Math.round(r.ms), bytes: b.size }); await save('gif-' + p + '.gif', b, { form: 'gif', seconds: 3 });
  }
  const r2 = await make('loop', 'gif', { preset: 'balanced' }), all = await clips(); ok('asking again gives the saved file, no second copy', r2.existing && all.filter(c => c.parent === 'loop').length === 5, [r2, all.length]); ok('the original loop is untouched', await hex(await (await file('loop')).arrayBuffer()) === before);
  let r = await make('gif', 'mp4'), b = r.ok && await file(r.id), f = b && await mp4Facts(b); ok('GIF to MP4: H.264, starts quickly, right length', f && f.codecs.join() === 'avc1' && f.fast && f.whole && Math.abs(f.plays - 2) < .15, [r, f]); if (b) await save('gif-to-mp4.mp4', b, { form: 'mp4', video: 'h264', audio: '', seconds: 2 });
  r = await make('video', 'gif', { preset: 'balanced' }); b = r.ok && await file(r.id); f = b && await gifFacts(b); ok('video with sound to GIF', f && Math.abs(f.seconds - 4) < .06, [r, f]); ok('the video itself keeps its sound', (await mp4Facts(await file('video'))).codecs.join() === 'avc1,mp4a');
  r = await make('video', 'mp4', { fx: { mute: true } }); b = r.ok && await file(r.id); f = b && await mp4Facts(b); ok('muted MP4: no sound track, pictures kept', f && f.codecs.join() === 'avc1' && Math.abs(f.plays - 4) < .1, [r, f]); if (b) await save('muted.mp4', b, { form: 'mp4', video: 'h264', audio: '', seconds: 4 });
  r = await make('video', 'mp4', { start: 1, end: 3 }); b = r.ok && await file(r.id); f = b && await mp4Facts(b); ok('trimmed MP4: two seconds, sound kept', f && f.codecs.length === 2 && Math.abs(f.plays - 2) < .15, [r, f]);
  r = await make('sticker', 'gif', { fx: { speed: 2 } }); b = r.ok && await file(r.id); f = b && await gifFacts(b); ok('see-through GIF stays see-through when edited', f && f.clear, [r, f]);
  const n = (await clips()).length; r = await make('video', 'gif', { preset: 'ultra', again: true }, 150); await sleep(600); ok('cancelled conversion: stops, saves nothing', !r.ok && (await clips()).length === n, [r, (await clips()).length, n]);
}
async function compat() {
  const f = document.createElement('iframe'); f.src = chrome.runtime.getURL('downloads.html'); $('stage').replaceChildren(f); await new Promise(r => { f.onload = r; }); const ask = m => f.contentWindow.chrome.runtime.sendMessage(m);   // this export belongs to the Downloads page
  const run = async (n, mode) => { await wipe(); await put('c', await get(n)); const l = (await msg({ type: 'look', id: 'c' })).r, t0 = performance.now(), r = await ask({ type: 'get', fit: 'export', id: 'c', limit: 0, compat: mode || 'compat', token: 't' + Math.random() }), blob = r && r.ref && await (r.ref.store === 'work' ? ClipDB.workGet(r.ref.key) : ClipDB.getData(r.ref.key)); return { l, r, blob, ms: Math.round(performance.now() - t0), f: blob && await mp4Facts(blob) }; };
  const fine = (x, s) => x.f && x.f.codecs.join() === 'avc1,mp4a' && x.f.fast && x.f.whole && Math.abs(x.f.plays - s) < .2;
  for (const [n, what, s] of [['video.mp4', 'already compatible: kept as it is', 4], ['c-slow.mp4', 'index at the end: moved to the front', 4], ['c-frag.mp4', 'in pieces: put together', 4], ['c-vp9aac.mp4', 'VP9 pictures: converted, AAC sound copied', 3], ['c-10bit.mp4', '10-bit colours: converted', 3]]) { const x = await run(n); ok(n + ': ' + what, fine(x, s), [x.r, x.f]); if (x.blob) await save('compat-' + n, x.blob, { form: 'mp4', video: 'h264', audio: 'aac', seconds: s }); R.bench.push({ what: 'Compatible MP4 from ' + n, ms: x.ms, bytes: x.blob ? x.blob.size : 0 }); }
  for (const [n, what, s] of [['c-opus.mp4', 'Opus sound: converted to AAC', 4], ['vp9.webm', 'WebM with VP9 and Opus: converted', 3], ['c-sync.mp4', 'complete rebuild with sound', 6]]) {
    const x = await run(n, n === 'c-sync.mp4' ? 'full' : ''); if (CAN.aac || n === 'c-sync.mp4') { ok(n + ': ' + what, fine(x, s), [x.r, x.f]); if (x.blob) await save('compat-' + n.replace('.webm', '.mp4'), x.blob, { form: 'mp4', video: 'h264', audio: 'aac', seconds: s }); } else { ok(n + ': refused with the reason, no file wrongly called compatible', !x.blob && /AAC/.test(x.r && x.r.fitError || ''), x.r); blocked(n + ': ' + what, 'needs an AAC encoder'); } }
  const h = await run('c-hevc.mp4'); if (CAN.dHevc) { ok('c-hevc.mp4: HEVC video converted to H.264', fine(h, 3), [h.r, h.f]); if (h.blob) await save('compat-hevc.mp4', h.blob, { form: 'mp4', video: 'h264', audio: 'aac', seconds: 3 }); } else { ok('c-hevc.mp4: refused with the reason', !h.blob && !!(h.r && h.r.fitError), h.r); blocked('HEVC video converted to H.264', 'This browser cannot read HEVC. Windows may need the HEVC Video Extensions.'); }
  const c = await run('c-cut.mp4'); ok('c-cut.mp4: an incomplete file is never called compatible', !c.blob && c.l.cut, [c.r, c.l]);
  await wipe(); await put('s', await get('c-sync.mp4')); const src = await beat(await get('c-sync.mp4')); for (const [name, op] of [['trimmed', { start: 1.5, end: 5.5 }], ['compatible copy of a file in pieces', null]]) { let b; if (op) { const r = await make('s', 'mp4', op); b = r.ok && await file(r.id); } else b = (await run('c-syncfrag.mp4')).blob; const s = b && await beat(b); ok('sound and picture in step, ' + name + (s ? ' (' + Math.round(s.worst * 1000) + ' ms, source ' + Math.round(src.worst * 1000) + ' ms)' : ''), s && s.beeps > 2 && s.worst < Math.max(.1, src.worst + .06), [s, src]); }
  $('stage').replaceChildren();
}
const pad = async (blob, size) => { const n = size - blob.size, h = new Uint8Array(8); new DataView(h.buffer).setUint32(0, n); h.set([102, 114, 101, 101], 4); return new Blob([blob, h, new Uint8Array(n - 8)], { type: 'video/mp4' }); };   // a "free" box: a valid file of an exact size
async function tab(path) { const t = await chrome.tabs.create({ url: HOST + path, active: true }); for (let i = 0; i < 100; i++) { if ((await chrome.tabs.get(t.id)).status === 'complete') break; await sleep(100); } await sleep(500); return t.id; }
const inPage = (id, func, args = []) => chrome.scripting.executeScript({ target: { tabId: id }, world: 'MAIN', func, args }).then(r => r[0].result);
const back = async id => { await chrome.tabs.remove(id); const me = await chrome.tabs.getCurrent(); await chrome.tabs.update(me.id, { active: true }); await sleep(200); };
async function pasting() {
  await wipe(); await chrome.storage.local.set({ warnResend: false, fitRules: '127.0.0.1 24.99' }); const video = await get('video.mp4');
  for (const size of [24989999, 24990000, 24990001, 25000001]) await put('b' + size, await pad(video, size)); await put('small', video); await put('hd', await get('hd.mp4')); await put('loop', await get('loop.mp4'));
  for (const size of [24989999, 24990000, 24990001, 25000001]) {
    const id = await tab('/pages/chat.html'); await inPage(id, () => document.getElementById('c').focus()); const r = await within(chrome.tabs.sendMessage(id, { type: 'paste', mode: 'paste', fromPopup: true, id: 'b' + size }, { frameId: 0 }), 60000), h = await inPage(id, () => window.hits), f = h[0] && h[0][1];
    const same = size <= 24990000; ok(size.toLocaleString('en') + ' bytes: ' + (same ? 'attached unchanged' : 'made to fit first'), h.length === 1 && h[0][0] === 'attach' && (same ? f.size === size : f.size <= 24990000 && f.size > 1e5), [r, h]); await back(id);
  }
  await chrome.storage.local.set({ fitRules: '127.0.0.1 1' }); let id = await tab('/pages/chat.html'); await inPage(id, () => document.getElementById('c').focus()); let r = await within(chrome.tabs.sendMessage(id, { type: 'paste', mode: 'paste', fromPopup: true, id: 'hd' }, { frameId: 0 }), 60000), h = await inPage(id, () => window.hits); ok('your own limit for a site (1 MB) is kept', h.length === 1 && h[0][1].size <= 1e6 && h[0][1].size > 5e5, [r, h]); await back(id); await chrome.storage.local.set({ fitRules: '' });
  id = await tab('/pages/chat.html?one=1'); await inPage(id, () => document.getElementById('c').focus()); r = await within(chrome.tabs.sendMessage(id, { type: 'paste', mode: 'paste', fromPopup: true, id: 'small' }, { frameId: 0 }), 30000); h = await inPage(id, () => window.hits); ok('a profile photo field elsewhere on the page never gets the clip', !h.some(x => x[0] === 'avatar'), [r, h]); ok('nothing was sent', !h.some(x => x[0] === 'SENT')); await back(id); await chrome.storage.local.remove(['warnResend', 'fitRules']);
}
// Copies from a page are repacked without loss, so the stored pictures and sound are compared, not the packaging around them.
// pictures and sound of an MP4, whatever the order they are stored in: one checksum per track over its samples in playing order (saving repacks a file, and the order of the pieces can then differ)
async function core(blob) {
  const b = await blob.arrayBuffer(), v = new DataView(b), u = new Uint8Array(b), type = p => String.fromCharCode(...u.subarray(p + 4, p + 8));
  const inside = (from, to) => { const o = []; for (let p = from; p + 8 <= to;) { let n = v.getUint32(p), h = 8; if (n === 1) { n = Number(v.getBigUint64(p + 8)); h = 16; } if (n < h) break; o.push({ t: type(p), a: p + h, z: Math.min(to, p + n) }); p += n; } return o; };
  const find = (box, path) => path.reduce((x, t) => x && inside(x.a, x.z).find(k => k.t === t), box), moov = inside(0, b.byteLength).find(k => k.t === 'moov'); if (!moov) return '';
  const out = [];
  for (const trak of inside(moov.a, moov.z).filter(k => k.t === 'trak')) {
    const st = find(trak, ['mdia', 'minf', 'stbl']), size = find(st, ['stsz']), chunk = find(st, ['stsc']), off = find(st, ['stco']) || find(st, ['co64']); if (!size || !chunk || !off) return '';
    const w = off.t === 'co64' ? 8 : 4, chunks = v.getUint32(off.a + 4), rows = v.getUint32(chunk.a + 4), same = v.getUint32(size.a + 4), all = []; let n = 0, row = 0;
    for (let c = 1; c <= chunks; c++) {
      if (row + 1 < rows && v.getUint32(chunk.a + 8 + (row + 1) * 12) === c) row++;
      let p = w === 8 ? Number(v.getBigUint64(off.a + 8 + (c - 1) * 8)) : v.getUint32(off.a + 8 + (c - 1) * 4);
      for (let k = v.getUint32(chunk.a + 8 + row * 12 + 4); k--; n++) { const len = same || v.getUint32(size.a + 12 + n * 4); all.push(u.subarray(p, p + len)); p += len; }
    }
    if (!n) return ''; out.push(n + ':' + await hex(await new Blob(all).arrayBuffer()));
  }
  return out.join(' ');
}
async function downloads() {
  await wipe(); let want = '';
  const grab = async (path, job) => { const r = await within(msg({ type: 'grab', job, urls: [HOST + path], meta: { name: job, kind: 'video', key: 'qa:' + job } }), 60000); if (r.ok) for (let i = 0; i < 100 && !(await clips()).some(c => c.name === job); i++) await sleep(100); const c = (await clips()).find(x => x.name === job), b = c && await file(c.id); return { r, c, core: b && await core(b), f: b && await mp4Facts(b) }; };
  let g = await grab('/media/video.mp4', 'plain'); want = g.core; ok('download: complete, with its sound', want && g.f.whole && g.f.codecs.join() === 'avc1,mp4a' && Math.abs(g.f.plays - 4) < .05, [g.r, g.f]); g = await grab('/cut/video.mp4', 'cut'); ok('download cut off halfway: continued, same pictures and sound', want && g.core === want, [g.r, g.f]); g = await grab('/busy/video.mp4', 'busy'); ok('server says "too many requests": waits and then works', want && g.core === want, [g.r, g.f]); g = await grab('/none/video.mp4', 'none'); ok('missing file: said so, nothing saved', !g.r.ok && !g.c, g.r);
}
async function local() {                           // a clip recorded by this very browser, sound included if it allows it
  const c = document.createElement('canvas'), x = c.getContext('2d'); c.width = 480; c.height = 270; const s = c.captureStream(25), a = new AudioContext(), o = a.createOscillator(), d = a.createMediaStreamDestination(); o.connect(d); o.start(); await Promise.race([a.resume(), sleep(300)]); if (a.state === 'running') s.addTrack(d.stream.getAudioTracks()[0]);
  const rec = new MediaRecorder(s, { mimeType: 'video/webm' }), parts = []; rec.ondataavailable = e => parts.push(e.data); let i = 0; const t = setInterval(() => { x.fillStyle = 'hsl(' + i * 5 + ' 60% 45%)'; x.fillRect(0, 0, 480, 270); x.fillStyle = '#fff'; x.fillRect(i * 8 % 480, 90, 70, 70); i++; }, 40); rec.start(500); await sleep(2600); await new Promise(r => { rec.onstop = r; rec.stop(); }); clearInterval(t); a.close();
  const b = new Blob(parts, { type: 'video/webm' }); await wipe(); await put('rec', b); R.notes.push('Clip recorded here: ' + rec.mimeType + ', ' + b.size + ' bytes, sound: ' + (a.state === 'running' || s.getAudioTracks().length > 0)); const r = await make('rec', 'gif', { preset: 'balanced' }), f = r.ok && await gifFacts(await file(r.id)); ok('a clip recorded by this browser becomes a GIF', f && f.seconds > 1.8 && f.seconds < 3.6, [r, f]);
}
async function speed() {
  await wipe(); await put('hd', await get('hd.mp4')); await put('loop', await get('loop.mp4')); const med = l => l.sort((a, b) => a - b)[l.length >> 1];
  for (const [what, id, form, extra] of [['GIF balanced, 3 s loop, 480 × 270', 'loop', 'gif', { preset: 'balanced' }], ['GIF balanced, 6 s video, 1280 × 720', 'hd', 'gif', { preset: 'balanced' }], ['MP4 re-made at half size, 6 s video, 1280 × 720', 'hd', 'mp4', { side: 640 }]]) {
    const l = []; let size = 0; for (let i = 0; i < 4; i++) { const r = await make(id, form, Object.assign({ again: true }, extra)); if (!r.ok) throw new Error(what + ': ' + r.reason); if (i) l.push(r.ms); const m = await ClipDB.getMeta(r.id); size = m.size; await msg({ type: 'variantDrop', id: r.id }); } R.bench.push({ what, ms: Math.round(med(l)), samples: l.map(Math.round), bytes: size }); ok(what + ': ' + (med(l) / 1000).toFixed(2) + ' s, ' + (size / 1e6).toFixed(2) + ' MB', true);
  }
}
async function library(n) {
  await wipe(); const c = document.createElement('canvas'), g = c.getContext('2d'), th = []; c.width = 292; c.height = 164; for (let i = 0; i < 24; i++) { g.fillStyle = 'hsl(' + i * 15 + ' 60% 45%)'; g.fillRect(0, 0, 292, 164); for (let k = 0; k < 40; k++) { g.fillStyle = 'hsl(' + k * 9 + ' 60% 60%)'; g.fillRect((k * 37 + i * 11) % 292, k * 53 % 164, 18, 9); } th.push(c.toDataURL('image/jpeg', .7)); }
  const w = ['river', 'market', 'skate', 'sunset', 'concert', 'kitten', 'drone', 'train']; for (let o = 0; o < n; o += 1000) await ClipDB.putMany(Array.from({ length: Math.min(1000, n - o) }, (_, j) => { const i = o + j; return { id: 'l' + i, name: 'Clip ' + i + ' ' + w[i % 8], fav: true, kind: 'video', mime: 'video/mp4', created: Date.now() - i * 1000, size: 5e5, w: 720, h: 480, dur: 10, probed: 999, tags: '', thumb: th[i % 24], src: '' }; }));
  const first = [], key = [], clear = [], fps = [];
  for (let k = 0; k < 6; k++) {
    const f = document.createElement('iframe'), t0 = performance.now(); f.src = chrome.runtime.getURL('popup.html?panel=1'); $('stage').replaceChildren(f); while (!(f.contentDocument && f.contentDocument.querySelector('#list .card'))) { await sleep(4); if (performance.now() - t0 > 20000) throw new Error('no card'); } if (k) first.push(performance.now() - t0); await sleep(n > 2000 ? 900 : 500);
    const D = f.contentDocument, W = f.contentWindow, q = D.querySelector('#q'), frame = () => new Promise(r => W.requestAnimationFrame(() => setTimeout(r, 0))), type = async v => { const t = performance.now(); q.value = v; q.dispatchEvent(new W.Event('input', { bubbles: true })); await frame(); return performance.now() - t; };
    if (document.visibilityState === 'visible') { for (const v of ['ri', 'riv', 'rive', 'river']) key.push(await type(v)); clear.push(await type('')); const m = D.querySelector('main'), a = performance.now(); let s = 0; for (; s < 60; s++) { m.scrollTop += 160; await new Promise(r => W.requestAnimationFrame(r)); } fps.push(s / (performance.now() - a) * 1000); }
  }
  $('stage').replaceChildren(); const med = l => l.length ? Math.round(l.sort((a, b) => a - b)[l.length >> 1] * 10) / 10 : null, m = { first: med(first), key: med(key), clear: med(clear), fps: med(fps) }; for (const [k, name, unit] of [['first', 'first card', 'ms'], ['key', 'one letter in search', 'ms'], ['clear', 'search cleared', 'ms'], ['fps', 'scrolling', 'pictures/s']]) R.bench.push({ what: n.toLocaleString('en') + ' clips: ' + name, value: m[k], unit });
  ok(n.toLocaleString('en') + ' clips: first card after ' + m.first + ' ms, search ' + m.key + ' ms, scrolling ' + m.fps + ' pictures/s', m.first < 3000, m); if (m.key === null) R.notes.push('The test window was not in front: search and scrolling were not measured.');
}
async function clicks() {
  group = 'Three clicks from you'; const box = $('ask'), names = ['↓ GIF on the silent loop', '↓ Video on the video', '↓ GIF on the GIF'];
  const go = Q.get('clicks') === '1' && await new Promise(r => { box.innerHTML = '<h2>One optional step: three clicks (1 minute)</h2><p>The real buttons on a real page can only be pressed by a person. A page opens with three pictures and says which button to press.</p>'; const y = document.createElement('button'), n = document.createElement('button'); y.id = 'yes'; n.id = 'no'; y.textContent = 'Open the page'; n.textContent = 'Skip'; y.onclick = () => r(true); n.onclick = () => r(false); box.append(y, n); y.focus(); now('Waiting for you: three clicks or Skip'); });
  box.replaceChildren(); if (!go) { for (const n of names) blocked(n, 'skipped'); return; } await wipe(); const id = await tab('/pages/clicks.html'), end = Date.now() + 240000, src = { loop: await hex(await (await get('loop.mp4')).arrayBuffer()), gif: await hex(await (await get('anim.gif')).arrayBuffer()) };
  const got = {}; while (Date.now() < end && Object.keys(got).length < 3) { await sleep(700); for (const c of await clips()) { if (got[c.id] === undefined && c.size) { const b = await file(c.id), h = b && await hex(await b.arrayBuffer()); if (/mp4/.test(c.mime) && Math.abs((await mp4Facts(b)).plays - 4) < .1) got.video = c; else if (h === src.gif) got.gif = c; else if (/gif/.test(c.mime) && Math.abs((await gifFacts(b)).seconds - 3) < .1) got.loop = c; } } if (!(await chrome.tabs.get(id).catch(() => null))) break; }
  got.loop ? ok(names[0] + ' gave a GIF of the loop', true) : blocked(names[0], 'not pressed, or no GIF arrived'); got.video ? ok(names[1] + ' gave the video, complete with its sound', (await mp4Facts(await file(got.video.id))).codecs.join() === 'avc1,mp4a') : blocked(names[1], 'not pressed, or no video arrived'); got.gif ? ok(names[2] + ' gave the identical GIF', true) : blocked(names[2], 'not pressed, or no GIF arrived'); await back(id).catch(() => {});
}
(async () => {
  const beatTimer = setInterval(() => post('/beat', ''), 5000); post('/beat', ''); window.addEventListener('error', e => ok('no errors in the test page', false, e.message));
  await section('This computer', 20000, environment); await section('Extension', 30000, loading); await section('Encoders and decoders', 90000, codecs); await section('GIF and MP4', 180000, conversions); await section('Compatible MP4', 180000, compat); await section('Smart Paste', 180000, pasting); await section('Downloads', 120000, downloads); await section('Recorded clip', 60000, local); await section('Speed', 300000, speed); await section('Library of 1,000 clips', 90000, () => library(1000)); await section('Library of 5,000 clips', 120000, () => library(5000)); await section('Three clicks from you', 400000, clicks); await wipe();
  now('Writing the report…'); R.finished = new Date().toISOString(); R.visible = document.visibilityState; try { const v = await post('/verify', JSON.stringify(R.files)); R.ffmpeg = v && v.ok ? await v.json() : null; } catch (_) { R.ffmpeg = null; }
  if (R.ffmpeg && R.ffmpeg.found) { group = 'Independent check with FFmpeg'; for (const f of R.files) { const p = (R.ffmpeg.files || []).find(x => x.name === f.name); if (!p) { ok(f.name, false, 'not checked'); continue; } const s = (p.probe && p.probe.streams) || [], vid = s.find(x => x.codec_type === 'video'), au = s.find(x => x.codec_type === 'audio'); ok(f.name, !p.errors && vid && vid.codec_name === (f.form === 'gif' ? 'gif' : f.video) && ((au && au.codec_name) || '') === (f.audio || '') && Math.abs(+p.probe.format.duration - f.seconds) < .25, p); } }
  const html = makeReport(R); await post('/report.json', JSON.stringify(R, null, 1)); await post('/report.html', html); const bad = R.tests.filter(t => t.state === 'fail').length; now(bad ? 'Finished: ' + bad + ' failed. The report opens by itself.' : 'Finished. The report opens by itself.'); clearInterval(beatTimer); await post('/done', String(bad)); await sleep(1500); for (const w of await chrome.windows.getAll()) chrome.windows.remove(w.id).catch(() => {});
})();
