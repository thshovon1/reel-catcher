// Reel Catcher — Clip Studio: pick a part of a saved clip, edit it, see the result and its size, export a GIF or an MP4.
// Exports are kept with the clip they came from; the original file is never changed.
(() => {
  const $ = id => document.getElementById(id);
  const P = new URLSearchParams(location.search);
  let ID = P.get('id') || ''; const AT = parseFloat(P.get('at')), TAB = +P.get('tab') || null;
  const MAXLEN = 60, SOFT = 15, MB = 1048576, TG = 9.6 * MB;
  let STEP = 1 / 30;                               // one frame of this clip, once it is known
  const v = $('v');
  const send = m => new Promise(res => { try { chrome.runtime.sendMessage(m, r => { void chrome.runtime.lastError; res(r); }); } catch (_) { res(null); } });
  const fmtT = t => { t = Math.max(0, t || 0); const m = Math.floor(t / 60), s = t - m * 60; return m + ':' + (s < 10 ? '0' : '') + s.toFixed(1); };
  const mb = b => b < MB ? Math.max(1, Math.round(b / 1024)) + ' KB' : (b >= 10 * MB ? (b / MB).toFixed(0) : (b / MB).toFixed(1)) + ' MB';
  const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
  const evenSize = (sw, sh, side) => {             // same rule as the GIF maker
    const s = Math.min(1, Math.sqrt((side * side * 9 / 16) / (sw * sh)));
    return [Math.max(2, Math.round(sw * s / 2) * 2), Math.max(2, Math.round(sh * s / 2) * 2)];
  };

  let meta = null, blob = null, url = '', dur = 0, inT = 0, outT = 0, ready = false, busy = null;
  let set = { side: 480, fps: 15, limit: '15' }, mp4Side = 0, info = null, source = null, view = 'edit';
  // clip studio (this clip only): crop aspect (w/h, 0 = original) and position, speed, boomerang, mute, caption
  const fx = { aspect: 0, cx: 0.5, cy: 0.5, speed: 1, boomerang: false, reverse: false, mute: false, volume: 100, rotate: 0, flipH: false, flipV: false, cap: '', capPos: 'bottom', capSize: 'm', texts: [] };
  const turned = () => fx.rotate === 90 || fx.rotate === 270, picW = () => turned() ? v.videoHeight : v.videoWidth, picH = () => turned() ? v.videoWidth : v.videoHeight;
  const CAPK = { s: 0.075, m: 0.1, l: 0.13 };       // same as the worker's caption size
  function cropRect() {                              // the crop as parts of the picture (null = whole picture)
    if (!fx.aspect || !v.videoWidth) return null;
    const va = picW() / picH();
    if (Math.abs(va - fx.aspect) < 0.01) return null;
    const w = va > fx.aspect ? fx.aspect / va : 1, h = va > fx.aspect ? 1 : va / fx.aspect;
    return { w, h, x: clamp(fx.cx - w / 2, 0, 1 - w), y: clamp(fx.cy - h / 2, 0, 1 - h) };
  }
  const fxNow = () => {
    const c = cropRect(), o = {};
    if (c) o.crop = c;
    if (fx.speed !== 1) o.speed = fx.speed;
    if (fx.boomerang) o.boomerang = true;
    if (fx.reverse) o.reverse = true;
    if (fx.rotate) o.rotate = fx.rotate;
    if (fx.flipH) o.flipH = true;
    if (fx.flipV) o.flipV = true;
    if (!fx.mute && fx.volume !== 100) o.volume = fx.volume / 100;
    const texts = fx.texts.filter(t => t.text.trim()); if (texts.length) o.texts = texts.map(t => Object.assign({}, t));
    if (fx.mute) o.mute = true;
    if (fx.cap.trim()) o.caption = { text: fx.cap.trim(), pos: fx.capPos, size: fx.capSize };
    return Object.keys(o).length ? o : null;
  };
  const outLen = () => (outT - inT) / fx.speed * (fx.boomerang ? 2 : 1);   // how long the result plays

  // ---------------- loading ----------------
  function fail(text) {
    $('stageMsg').textContent = text; $('stageMsg').style.display = 'flex';
    $('make').disabled = true; $('cut').disabled = true;
  }
  async function init() {
    if (TAB) { $('back').hidden = false; $('backDone').hidden = false; }
    const st = await chrome.storage.local.get({ gifEd: null, tgMode: false, privacy: false, studioPresets: [], gifLoop: 0 });
    presetsMine = Array.isArray(st.studioPresets) ? st.studioPresets : []; paintMine(); if (set.loop === undefined) set.loop = +st.gifLoop || 0;
    if (st.gifEd) set = Object.assign(set, modern(st.gifEd));
    else if (st.tgMode) set.limit = 'tg';
    paintSegs();
    try {
      meta = await ClipDB.getMeta(ID);
      if (meta?.incog && !(await chrome.windows.getCurrent()).incognito) {
        $('clipName').textContent = '';
        return fail('Open this clip in its private window.');
      }
      if (meta && !meta.deletedAt && !meta.expiredAt) blob = await ClipDB.getData(ID);
    } catch (e) { return fail('Could not open the clip: ' + e.message); }
    if (!blob || !meta) { $('clipName').textContent = ''; return fail('This clip is gone — it may have expired or been deleted. Copy the video again, then try once more.'); }
    const label = meta.incog || st.privacy ? 'Clip' : meta.name || 'Clip';
    $('clipName').textContent = $('clipName').title = label;
    document.title = 'Clip Studio — ' + label;
    source = blob;
    if (/^image\//.test(blob.type || meta.mime || '')) {   // a GIF plays here as a temporary MP4; exports still use the GIF itself
      $('stageMsg').textContent = 'Preparing the GIF for editing…';
      const r = await work({ op: 'convert', to: 'mp4', blob }); if (!r.ok) return fail('Could not open this GIF: ' + r.reason);
      blob = r.blob;
    }
    url = URL.createObjectURL(blob);
    v.src = url;
    try {
      await new Promise((res, rej) => { v.onloadedmetadata = res; v.onerror = () => rej(new Error('this browser cannot play this clip')); });
    } catch (e) { return fail('Could not play the clip: ' + e.message); }
    dur = v.duration;
    if (!isFinite(dur) || dur <= 0) {             // some recorded clips don't say how long they are
      const r = await work({ op: 'probe', blob });
      dur = r && r.ok ? r.r.dur : 0;
      if (!dur) return fail('Could not read how long this clip is.');
    }
    $('stageMsg').style.display = 'none';
    setTimeout(() => work({ op: 'info', blob }).then(r => { if (!r?.ok) return; info = r.r; if (source !== blob) info.audio = ''; if (info.fps > 1 && info.fps < 241) STEP = 1 / info.fps; $('frameInfo').textContent = (info.fps ? +info.fps.toFixed(2) + ' fps · ' : '') + '← → one frame · Shift+← → 1 second'; paintSound(); }), 0);
    if (isFinite(AT) && AT >= 0) {
      inT = clamp(AT, 0, Math.max(0, dur - 0.5));
      outT = Math.min(dur, inT + 5);
      if (outT - inT < 1 && dur >= 1) inT = Math.max(0, outT - Math.min(5, dur));
    } else if (dur <= SOFT) { inT = 0; outT = dur; }
    else { inT = 0; outT = 5; }
    v.currentTime = inT;
    ready = true;
    $('framePng').disabled = false;
    globalThis.ReelMontage?.init({
      blob, url, dur, width: v.videoWidth, height: v.videoHeight,
      selection: () => ({ start: inT, end: outT }),
      pause: () => { rev = false; v.pause(); icon(false); }
    });
    strip(); paintStudio(); estimate(); checkpoint();
  }

  // ---------------- the processing worker (size estimates run right here, in this tab) ----------------
  let worker = null, wseq = 0;
  const pend = new Map();
  function work(msg) {
    if (!worker) {
      worker = new Worker('worker.js');
      worker.onmessage = ev => { const m = ev.data || {}, p = pend.get(m.job); if (p && m.type !== 'progress') { pend.delete(m.job); p(m); } };
      worker.onerror = () => { pend.forEach(p => p({ ok: false, reason: 'the GIF maker stopped' })); pend.clear(); worker = null; };
    }
    const job = 'w' + (++wseq);
    return new Promise(res => { pend.set(job, res); worker.postMessage(Object.assign({ job }, msg)); });
  }
  const cancelWork = job => { if (worker && job) worker.postMessage({ op: 'cancel', job }); };

  // ---------------- player ----------------
  const icon = playing => { $('ppIcon').innerHTML = playing ? '<path d="M6 4h4v16H6zM14 4h4v16h-4z"/>' : '<path d="M7 4l14 8-14 8z"/>'; };
  function toggle() {
    if (!ready) return;
    if (rev) { rev = false; icon(false); return; }
    if (view === 'after') return playAfter(!afterRun);
    if (v.paused) { if (v.currentTime < inT - 0.02 || v.currentTime >= outT - 0.03) v.currentTime = inT; v.play().catch(() => {}); }
    else v.pause();
  }
  v.addEventListener('play', () => { icon(true); tick(); });
  v.addEventListener('pause', () => { if (!rev) icon(false); });
  v.addEventListener('click', toggle);
  let rev = false, revT = 0;                       // boomerang preview: the backward half, stepped by hand
  v.addEventListener('ended', () => {              // a part that runs to the clip's very end: turn around / loop from here
    if (!ready || busy) return;
    if (fx.boomerang) { rev = true; revT = performance.now(); icon(true); requestAnimationFrame(tick); }
    else { v.currentTime = inT; v.play().catch(() => {}); }
  });
  $('pp').addEventListener('click', toggle);
  function tick() {                               // loop inside the chosen part while playing (forward, then back for a boomerang)
    if (rev) {
      const now = performance.now(), t = v.currentTime - (now - revT) / 1000 * fx.speed; revT = now;
      if (t <= inT) { rev = false; v.currentTime = inT; v.play().catch(() => {}); return; }
      v.currentTime = t; drawPh(); requestAnimationFrame(tick); return;
    }
    if (v.paused) return;
    if (v.currentTime >= outT - 0.01 && fx.boomerang) { rev = true; revT = performance.now(); v.pause(); requestAnimationFrame(tick); return; }
    if (v.currentTime >= outT - 0.01 || v.currentTime < inT - 0.1) v.currentTime = inT;
    drawPh();
    requestAnimationFrame(tick);
  }
  v.addEventListener('timeupdate', drawPh);
  v.addEventListener('seeked', drawPh);
  // The time of the picture on screen, from the video itself: right for any frame rate, also a changing one.
  let shownAt = -1;
  if (v.requestVideoFrameCallback) { const seen = (_, m) => { shownAt = m.mediaTime; v.requestVideoFrameCallback(seen); }; v.requestVideoFrameCallback(seen); }
  const frameTime = () => shownAt >= 0 && Math.abs(v.currentTime - shownAt) < Math.max(.2, STEP * 2) && shownAt <= v.currentTime + .001 ? shownAt : v.currentTime;
  function step(d) {
    if (!ready) return; rev = false; v.pause(); if (view === 'after') setView('edit');
    const from = Math.abs(d) < .5 ? frameTime() : v.currentTime; v.currentTime = clamp(from + d + (Math.abs(d) < .5 ? STEP * .25 : 0), 0, dur);
  }

  // Keep edit history in this page only. A drag or caption edit is one undo step.
  $('framePng').onclick = async () => {
    const button = $('framePng');
    button.disabled = true;
    try {
      v.pause();
      if (v.readyState < 2 || v.seeking) throw new Error('Wait for the video to finish seeking.');
      const frame = document.createElement('canvas');
      frame.width = v.videoWidth;
      frame.height = v.videoHeight;
      frame.getContext('2d').drawImage(v, 0, 0);
      const image = await new Promise(resolve => frame.toBlob(resolve, 'image/png'));
      if (!image) throw new Error('This frame could not be saved.');
      saveBlob(image, clipFilename({name:'Frame '+v.currentTime.toFixed(3)+'s'}, image));
    } catch (error) { alert(error.message); }
    finally { button.disabled = false; }
  };
  const snapshots = [];
  let cursor = -1;
  function updateHistory() {
    $('undo').disabled = cursor < 1;
    $('redo').disabled = cursor + 1 >= snapshots.length;
  }
  function checkpoint() {
    if (!ready) return;
    const state = JSON.stringify({ inT, outT, fx, set });
    if (snapshots[cursor] === state) return;
    snapshots.splice(cursor + 1, Infinity, state);
    if (snapshots.length > 80) snapshots.shift();
    cursor = snapshots.length - 1;
    updateHistory();
  }
  function restore(delta) {
    if (drag || cdrag || !snapshots[cursor + delta]) return;
    rev = false;
    v.pause(); icon(false);
    const state = JSON.parse(snapshots[cursor += delta]);
    inT = state.inT; outT = state.outT;
    Object.assign(fx, state.fx);
    $('capText').value = fx.cap;
    clearTimeout(capT);
    if (set.side !== state.set.side || set.fps !== state.set.fps || set.limit !== state.set.limit) {
      set = state.set;
      saveSettings();
    }
    v.currentTime = inT;
    paintStudio(); estimate(); updateHistory();
  }
  $('undo').onclick = () => restore(-1);
  $('redo').onclick = () => restore(1);

  // ---------------- range ----------------
  function setIn(t) { inT = clamp(t, 0, Math.max(0, outT - 0.1)); afterRange(); }
  function setOut(t) { outT = clamp(t, inT + 0.1, dur); afterRange(); }
  function afterRange() { render(); estimate(); checkpoint(); }
  $('setIn').onclick = () => { setIn(frameTime()); };
  $('setOut').onclick = () => { setOut(frameTime() + (v.requestVideoFrameCallback ? STEP : 0)); };   // the picture you see is the last one
  $('whole').onclick = () => { inT = 0; outT = dur; v.currentTime = 0; afterRange(); };
  const num = (el, f) => el.addEventListener('change', () => { const x = parseFloat(String(el.value).replace(',', '.')); if (isFinite(x)) { f(x); v.currentTime = inT; } else render(); });
  num($('inS'), setIn); num($('outS'), setOut);

  const short = t => { const s = t.toFixed(3); return /0$/.test(s) && Math.abs(t * 10 - Math.round(t * 10)) < .001 ? t.toFixed(1) : s; };
  const tl = $('tl');
  const xOf = t => (dur ? t / dur : 0) * 100 + '%';
  function drawPh() { if (dur) $('ph').style.left = xOf(v.currentTime); $('time').textContent = fmtT(v.currentTime) + ' / ' + fmtT(dur); }
  function render() {
    $('hIn').style.left = xOf(inT); $('hOut').style.left = xOf(outT);
    $('dimL').style.width = xOf(inT); $('dimR').style.width = (dur ? (1 - outT / dur) * 100 : 0) + '%';
    $('selBox').style.left = xOf(inT); $('selBox').style.width = (dur ? (outT - inT) / dur * 100 : 0) + '%';
    if (document.activeElement !== $('inS')) $('inS').value = short(inT);
    if (document.activeElement !== $('outS')) $('outS').value = short(outT);
    const len = outT - inT, ol = outLen();
    $('len').textContent = len.toFixed(1) + ' s';
    if (Math.abs(ol - len) > 0.05) { const t = document.createElement('span'); t.className = 'fxtag'; t.textContent = ' → plays ' + ol.toFixed(1) + ' s'; $('len').appendChild(t); }
    for (const [id, t] of [['hIn', inT], ['hOut', outT]]) {
      $(id).setAttribute('aria-valuenow', t.toFixed(3));
      $(id).setAttribute('aria-valuemax', dur);
      $(id).setAttribute('aria-valuetext', fmtT(t));
    }
    const lw = $('lenWarn');
    if (ol > MAXLEN + 0.05) lw.textContent = 'Too long — a GIF can play at most ' + MAXLEN + ' s. Make the part shorter' + (fx.boomerang || fx.speed < 1 ? ' (the effects make it longer)' : '') + '.';
    else if (ol > SOFT) lw.textContent = 'Long GIFs get big and blotchy — under ' + SOFT + ' s works best.';
    else lw.textContent = '';
    $('make').disabled = !ready || !!busy || ol > MAXLEN + 0.05;
    $('cut').disabled = !ready || !!busy || len < 0.09;
    drawPh(); paintDims();
  }
  // dragging the handles / clicking the track
  let drag = null;
  const tAt = e => { const r = tl.getBoundingClientRect(); return clamp((e.clientX - r.left) / r.width, 0, 1) * dur; };
  tl.addEventListener('pointerdown', e => {
    if (!ready || e.button !== 0) return;
    const h = e.target === $('hIn') ? 'in' : e.target === $('hOut') ? 'out' : 'seek';
    drag = { h, playing: !v.paused || rev }; rev = false;
    v.pause();
    tl.setPointerCapture(e.pointerId);
    move(e);
    e.preventDefault();
  });
  function move(e) {
    if (!drag) return;
    const t = tAt(e);
    if (drag.h === 'in') { inT = clamp(t, 0, outT - 0.1); v.currentTime = inT; }
    else if (drag.h === 'out') { outT = clamp(t, inT + 0.1, dur); v.currentTime = outT; }
    else v.currentTime = t;
    render();
  }
  tl.addEventListener('pointermove', move);
  tl.addEventListener('lostpointercapture', () => {
    if (!drag) return;
    const d = drag; drag = null;
    if (d.h !== 'seek') { v.currentTime = d.h === 'out' ? Math.max(inT, outT - 1.5) : inT; estimate(); checkpoint(); }
    if (d.playing || d.h !== 'seek') v.play().catch(() => {});
  });
  ['hIn', 'hOut'].forEach(k => $(k).addEventListener('keydown', e => {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    e.preventDefault(); e.stopPropagation();
    const d = (e.key === 'ArrowLeft' ? -1 : 1) * (e.shiftKey ? 1 : STEP);
    v.pause();
    if (k === 'hIn') { setIn(inT + d); v.currentTime = inT; } else { setOut(outT + d); v.currentTime = outT; }
  }));

  // thumbnails along the timeline (taken from a second, hidden player)
  let stripRun = 0;
  async function strip() {
    const run = ++stripRun, c = $('strip'), dpr = Math.min(devicePixelRatio || 1, 2, 8192 / tl.clientWidth);
    const W = Math.round(tl.clientWidth * dpr), H = Math.round(tl.clientHeight * dpr);
    if (!W || !H || !v.videoWidth) return;
    c.width = W; c.height = H;
    const ctx = c.getContext('2d');
    const tw = Math.max(20, Math.round(H * v.videoWidth / v.videoHeight)), n = Math.ceil(W / tw);
    const sv = document.createElement('video'); sv.muted = true; sv.preload = 'auto'; sv.src = url;
    await new Promise(r => { sv.onloadeddata = r; sv.onerror = r; setTimeout(r, 4000); });
    for (let i = 0; i < n && run === stripRun; i++) {
      sv.currentTime = Math.min(Math.max(0, dur - 0.05), (i + 0.5) * tw / W * dur);
      await new Promise(r => { sv.onseeked = r; setTimeout(r, 1500); });
      try { ctx.drawImage(sv, i * tw, 0, tw, H); } catch (_) {}
    }
    sv.removeAttribute('src'); sv.load();
  }
  let rsT = 0;
  function scheduleStrip() {
    stripRun++;
    clearTimeout(rsT);
    rsT = setTimeout(strip, 220);
  }
  addEventListener('resize', scheduleStrip);
  $('zoom').oninput = () => {
    const z = +$('zoom').value, scroller = $('scroll');
    $('zoomValue').value = z + '×';
    tl.style.width = (100 * z) + '%';
    scroller.scrollLeft = tl.clientWidth * (dur ? v.currentTime / dur : 0) - scroller.clientWidth / 2;
    scheduleStrip();
  };

  // ---------------- settings ----------------
  function selectSegment(id, action) {
    $(id).addEventListener('click', event => {
      const button = event.target.closest('button');
      if (button) action(button.dataset.v);
    });
  }
  function paintSegment(id, selected) {
    for (const b of $(id).querySelectorAll('button')) {
      const active = selected(b.dataset.v);
      b.classList.toggle('on', active);
      b.setAttribute('aria-pressed', active);
    }
  }
  const SEGS = { sizeSeg: 'side', fpsSeg: 'fps', limSeg: 'limit' };
  const limitBytes = () => set.limit === 'tg' ? TG : set.limit === 'none' ? 100e6 : clamp(+set.limit || 15, .5, 100) * 1e6;
  const presets = {
    lightning: { side: 360, fps: 10, limit: '8', colors: 128, grade: 0 },
    high: { side: 640, fps: 20, limit: '30', grade: 2 },
    ultra: { side: 960, fps: 25, limit: '60', grade: 3 },
    compact: { side: 320, fps: 10, limit: 'tg' },
    balanced: { side: 480, fps: 15, limit: '15' },
    detail: { side: 800, fps: 20, limit: '30', grade: 2 }
  };
  // 5.0.0 stored the dithering that belonged to a preset. The same choice now means "as fits the clip".
  const modern = s => {
    if (!s || s.grade !== undefined || s.dither === undefined) return s;
    const old = { 0: [360, 10, 0], .8: [640, 20, 2], 1: [960, 25, 3], .4: [0, 0, 1] }[s.dither]; if (!old || old[0] && (old[0] !== s.side || old[1] !== s.fps)) return s;
    const { dither, ...rest } = s; return Object.assign(rest, { grade: old[2] });
  };
  function saveSettings() {
    paintSegs();
    chrome.storage.local.set({ gifEd: set }).catch(() => {});
  }
  $('preset').onchange = e => {
    set = { ...presets[e.target.value], loop: set.loop || 0 };
    saveSettings(); estimate(); checkpoint();
  };
  function paintSegs() {
    $('preset').value = Object.keys(presets).find(key =>
      Object.values(SEGS).every(field => presets[key][field] === set[field]) && (set.colors ?? 255) === (presets[key].colors ?? 255) && set.dither === undefined && (set.grade ?? 1) === (presets[key].grade ?? 1)) || '';
    $('ftGrade').value = set.grade ?? 1; $('ftDither').value = set.dither === undefined ? '' : Math.round(set.dither * 100);
    for (const [id, val] of [['ftSide', set.side || 1280], ['ftFps', set.fps], ['ftColors', set.colors ?? 255], ['ftLimit', limitBytes() / 1e6], ['ftLoop', set.loop || 0]]) $(id).value = +(+val).toFixed(2);
    for (const [seg, key] of Object.entries(SEGS)) paintSegment(seg, val => String(set[key]) === val);
    paintDims();
  }
  function paintDims() {
    const d = $('dims');
    if (!v.videoWidth) { d.textContent = ''; return; }
    if (!+set.side) { d.textContent = 'largest that fits the size limit'; return; }
    const c = cropRect(), sw = Math.round(picW() * (c ? c.w : 1)), sh = Math.round(picH() * (c ? c.h : 1));
    const [w, h] = evenSize(sw, sh, +set.side);
    d.textContent = '→ ' + w + '×' + h + (w >= sw ? ' (full size)' : '');
  }
  for (const [id, k, a, b] of [['ftSide', 'side', 80, 1280], ['ftFps', 'fps', 1, 50], ['ftColors', 'colors', 8, 255], ['ftDither', 'dither', 0, 100], ['ftLimit', 'limit', .5, 100], ['ftLoop', 'loop', 0, 1000]]) $(id).onchange = () => {
    const x = parseFloat($(id).value); if (k === 'dither' && !isFinite(x)) delete set.dither; else if (isFinite(x)) { const y = clamp(k === 'limit' ? x : Math.round(x), a, b); set[k] = k === 'limit' ? String(y) : k === 'dither' ? y / 100 : y; }
    saveSettings(); estimate(); checkpoint();
  };
  $('ftGrade').onchange = () => { set.grade = +$('ftGrade').value; saveSettings(); estimate(); checkpoint(); };
  for (const [seg, k] of Object.entries(SEGS)) selectSegment(seg, value => {
    set[k] = k === 'limit' ? value : +value;
    saveSettings(); estimate(); checkpoint();
  });

  // ---------------- clip studio ----------------
  function paintStudio() {
    paintSegment('cropSeg', val => +val === fx.aspect);
    paintSegment('speedSeg', val => +val === fx.speed);
    paintSegment('capPos', val => val === fx.capPos);
    paintSegment('capSize', val => val === fx.capSize);
    paintSegment('fxSeg', key => !!fx[key]); paintSegment('muteSeg', key => key === 'mute' && fx.mute); paintSegment('turnSeg', key => !!fx[key]); paintSegment('viewSeg', key => key === view);
    $('speedIn').value = fx.speed; $('volume').value = fx.volume; $('volume').disabled = fx.mute; $('volOut').textContent = fx.mute ? 'off' : fx.volume + '%';
    $('cropHint').textContent = cropRect() ? 'drag the frame on the video to choose what stays' : '';
    v.playbackRate = fx.speed;
    paintSound(); placeVideo(); paintTexts();
    overlay(); render();
  }
  // What happens to the sound is always said, and can be heard before exporting.
  function paintSound() {
    const has = !info || !!info.audio, how = [fx.speed !== 1 && 'faster or slower at the same pitch', fx.reverse && 'backwards', fx.boomerang && 'forwards, then backwards'].filter(Boolean);
    $('fxHint').textContent = info && !info.audio ? 'This clip has no sound.' : fx.mute ? 'The MP4 will have no sound.' : how.length ? 'The sound plays ' + how.join(', ') + '. Choose Mute to leave it out.' : 'The original sound is kept.';
    const sm = $('cut').querySelector('small'); if (sm) sm.textContent = !has || fx.mute ? 'MP4 · no sound' : 'MP4 · sound';
    $('hear').disabled = !has || fx.mute || !ready;
  }
  // the player shows the turned and mirrored picture; the crop frame is drawn on top of that
  function placeVideo() {
    const plain = !fx.rotate && !fx.flipH && !fx.flipV || view === 'before', st = $('stage');
    v.style.transform = ''; v.style.width = v.style.height = v.style.maxWidth = v.style.maxHeight = '';
    if (plain || !v.videoWidth || !st.clientWidth) return;
    const k = Math.min(st.clientWidth / picW(), st.clientHeight / picH(), Math.max(1, st.clientHeight / picH()));
    Object.assign(v.style, { width: v.videoWidth * k + 'px', height: v.videoHeight * k + 'px', maxWidth: 'none', maxHeight: 'none', flex: 'none', transform: 'scale(' + (fx.flipH ? -1 : 1) + ',' + (fx.flipV ? -1 : 1) + ') rotate(' + fx.rotate + 'deg)' });
  }
  // ---- text layers: up to 8, placed by dragging, each with its own time ----
  let onText = -1, tdrag = null;
  function paintTexts() {
    const list = $('textList'); $('addText').disabled = fx.texts.length >= 8;
    if (list.contains?.(document.activeElement) && list.children.length === fx.texts.length) return;
    list.replaceChildren?.(...fx.texts.map((t, i) => {
      const row = document.createElement('div'), more = document.createElement('div'), put = (label, type, key, o = {}) => {
        const l = document.createElement('label'), n = document.createElement('input'); n.type = type; Object.assign(n, o); n.value = key === 'size' ? Math.round(t.size * 100) : t[key] ?? ''; l.append(label, n);
        n.oninput = () => { if (key === 'color') t.color = n.value; else if (n.value === '') delete t[key]; else t[key] = key === 'size' ? clamp(+n.value, 3, 40) / 100 : Math.max(0, +n.value); overlay(); later(); }; n.onchange = checkpoint; more.append(l);
      };
      const text = document.createElement('input'), look = document.createElement('select'), del = document.createElement('button');
      text.maxLength = 140; text.value = t.text; text.placeholder = 'Text'; text.ariaLabel = 'Text layer ' + (i + 1); text.oninput = () => { t.text = text.value; overlay(); later(); }; text.onchange = checkpoint; text.onfocus = () => { onText = i; overlay(); };
      for (const [k, n] of [['outline', 'Outline'], ['box', 'Box'], ['plain', 'Plain']]) look.append(new Option(n, k)); look.value = t.look; look.ariaLabel = 'Style'; look.onchange = () => { t.look = look.value; overlay(); estimate(); checkpoint(); };
      del.className = 'btn'; del.textContent = '✕'; del.ariaLabel = 'Remove text layer ' + (i + 1); del.onclick = () => { fx.texts.splice(i, 1); onText = -1; del.blur(); paintStudio(); estimate(); checkpoint(); };
      more.className = 'more'; put('Colour ', 'color', 'color'); put('Size ', 'range', 'size', { min: 3, max: 40 }); put('From ', 'number', 'from', { min: 0, step: .1, placeholder: 'start' }); put('to ', 'number', 'to', { min: 0, step: .1, placeholder: 'end' });
      row.append(text, look, del, more); return row;
    }));
  }
  let laterT = 0; const later = () => { clearTimeout(laterT); laterT = setTimeout(estimate, 350); };
  $('addText').onclick = () => { fx.texts.push({ text: 'Text', x: .5, y: fx.texts.length % 2 ? .8 : .2, size: .1, color: '#ffffff', look: 'outline' }); onText = fx.texts.length - 1; if (view !== 'edit') view = 'edit'; paintStudio(); estimate(); checkpoint(); const n = $('textList').children?.[onText]?.querySelector('input'); n?.focus(); n?.select(); };
  // time in the finished clip that the player's current picture belongs to (first pass)
  const outTime = () => { const u = clamp(v.currentTime - inT, 0, outT - inT) / fx.speed; return fx.reverse ? (outT - inT) / fx.speed - u : u; };
  function layers(box) {
    const host = $('layers'), show = ready && view === 'edit' && fx.texts.length; if (!show) { host.replaceChildren?.(); return; }
    while (host.children.length > fx.texts.length) host.lastChild.remove();
    fx.texts.forEach((t, i) => {
      let d = host.children[i]; if (!d) { d = document.createElement('div'); host.append(d); }
      const at = outTime(), on = !(at < (t.from || 0)) && !(t.to && at > t.to), size = Math.max(8, box.h * t.size); d.className = 'layer ' + t.look + (i === onText ? ' on' : '') + (on ? '' : ' off'); d.dataset.i = i; d.textContent = t.text || '…';
      Object.assign(d.style, { left: box.x + t.x * box.w + 'px', top: box.y + t.y * box.h + 'px', color: t.color, fontSize: size + 'px', maxWidth: box.w * .96 + 'px' }); d.style.setProperty('--sk', Math.max(2, size * .16) + 'px');
    });
    host.dataset.w = box.w; host.dataset.h = box.h;
  }
  $('layers').addEventListener('pointerdown', e => { const d = e.target.closest('.layer'); if (!d) return; onText = +d.dataset.i; const t = fx.texts[onText]; tdrag = { x: e.clientX, y: e.clientY, tx: t.x, ty: t.y, t }; $('layers').setPointerCapture(e.pointerId); e.preventDefault(); overlay(); });
  $('layers').addEventListener('pointermove', e => { if (!tdrag) return; const w = +$('layers').dataset.w, h = +$('layers').dataset.h; tdrag.t.x = clamp(tdrag.tx + (e.clientX - tdrag.x) / w, 0, 1); tdrag.t.y = clamp(tdrag.ty + (e.clientY - tdrag.y) / h, 0, 1); overlay(); });
  $('layers').addEventListener('lostpointercapture', () => { if (tdrag) { tdrag = null; estimate(); checkpoint(); } });
  // ---- Before / Edit / After. "After" is drawn by the exporter's own painter, so it is what the file will show. ----
  let engine = null, afterRun = 0, afterAt = 0;
  const loadEngine = () => engine ||= new Promise((ok, no) => { globalThis.RCCore ??= {}; const s = document.createElement('script'); s.src = 'clip-engine.js'; s.onload = () => ok(globalThis.ClipEngine); s.onerror = () => { engine = null; no(new Error('Preview could not start')); }; document.head.append(s); });
  async function setView(next) {
    if (!ready || next === view) return; const was = view; view = next; playAfter(false); rev = false; v.pause(); icon(false);
    $('after').hidden = view !== 'after'; v.style.visibility = view === 'after' ? 'hidden' : ''; paintStudio();
    if (view === 'after') try { await loadEngine(); afterAt = 0; await playAfter(true); } catch (e) { view = was; $('after').hidden = true; v.style.visibility = ''; paintStudio(); $('goHint').textContent = e.message; }
  }
  const seekTo = t => new Promise(r => { if (Math.abs(v.currentTime - t) < .001) return r(); const id = setTimeout(done, 400); function done() { clearTimeout(id); v.removeEventListener('seeked', done); r(); } v.addEventListener('seeked', done); v.currentTime = t; });
  async function playAfter(on) {
    const run = ++afterRun; if (!on) { afterRun = 0; v.pause(); icon(false); return; }
    icon(true); let p, paint, key = '', last = performance.now();
    while (afterRun === run && view === 'after') {
      const f = fxNow(), k = JSON.stringify([f, inT, outT]);
      if (k !== key) { key = k; p = ClipEngine.plan({ sw: v.videoWidth, sh: v.videoHeight, dur }, { start: inT, end: outT, fx: f }); const s = Math.min(1, 960 / Math.max(p.w, p.h)), w = Math.max(2, Math.round(p.w * s)), h = Math.max(2, Math.round(p.h * s)); $('after').width = w; $('after').height = h; paint = ClipEngine.painter(p, w, h); afterAt = Math.min(afterAt, p.dur - .001); }
      const now = performance.now(); afterAt += Math.min(.25, (now - last) / 1000); last = now; if (afterAt >= p.dur) afterAt = 0;
      const want = p.at(afterAt), ahead = !p.fx.reverse && !(p.fx.boomerang && afterAt > p.one);
      if (ahead) { v.playbackRate = p.speed; if (Math.abs(v.currentTime - want) > .25 || v.currentTime < inT - .05) { v.pause(); await seekTo(want); } if (v.paused) await v.play().catch(() => {}); }
      else { if (!v.paused) v.pause(); await seekTo(want); }
      if (afterRun !== run) return;
      if (v.readyState >= 2) { const g = $('after').getContext('2d'); g.drawImage(paint(v, afterAt), 0, 0); }
      $('ph').style.left = xOf(v.currentTime); $('time').textContent = fmtT(afterAt) + ' / ' + fmtT(p.dur); await new Promise(requestAnimationFrame);
    }
  }
  $('after').onclick = toggle;
  selectSegment('viewSeg', setView);
  // ---- hear the sound as it will be exported (the first 10 seconds) ----
  let hearing = 0;
  $('hear').onclick = async e => {
    e.stopPropagation(); const a = $('heard'), my = ++hearing; if (!a.paused) { a.pause(); $('hear').textContent = 'Hear it'; return; }
    $('hear').textContent = 'Preparing…'; $('hear').disabled = true; const f = Object.assign({}, fxNow()); delete f.texts; delete f.caption; delete f.crop;
    const r = await work({ op: 'convert', to: 'mp4', blob: source, start: inT, end: Math.min(outT, inT + 10 * fx.speed), fx: f, side: 160 }); if (my !== hearing) return;
    $('hear').disabled = false; $('hear').textContent = 'Hear it'; if (!r.ok) { $('fxHint').textContent = r.reason; return; }
    if (a.src) URL.revokeObjectURL(a.src); a.src = URL.createObjectURL(r.blob); a.onended = () => { $('hear').textContent = 'Hear it'; }; a.play().then(() => { $('hear').textContent = 'Stop'; }, () => {});
  };
  // the crop frame and the caption, drawn over the playing video
  function overlay() {
    const box = $('cropBox'), c = cropRect(), cap = fx.cap.trim();
    if (ready) { const s = $('stage').getBoundingClientRect(), q = v.getBoundingClientRect(), z = c || { x: 0, y: 0, w: 1, h: 1 }; layers({ x: q.left - s.left + z.x * q.width, y: q.top - s.top + z.y * q.height, w: z.w * q.width, h: z.h * q.height }); }
    if (view !== 'edit') { box.hidden = true; return; }
    if (!ready || (!c && !cap)) { box.hidden = true; return; }
    const sr = $('stage').getBoundingClientRect(), vr = v.getBoundingClientRect();
    const r = c || { x: 0, y: 0, w: 1, h: 1 };
    box.hidden = false; box.classList.toggle('nocrop', !c);
    Object.assign(box.style, { left: (vr.left - sr.left + r.x * vr.width) + 'px', top: (vr.top - sr.top + r.y * vr.height) + 'px',
      width: r.w * vr.width + 'px', height: r.h * vr.height + 'px' });
    const bh = r.h * vr.height, bw = r.w * vr.width, size = Math.max(8, Math.min(bh * CAPK[fx.capSize], bw * 0.13));
    const p = $('capPrev');
    p.textContent = cap; p.hidden = !cap;
    p.style.fontSize = size + 'px'; p.style.setProperty('--sk', Math.max(2, size * 0.17) * 2 + 'px');
    p.style.top = fx.capPos === 'top' ? '4%' : ''; p.style.bottom = fx.capPos === 'top' ? '' : '5%';
  }
  addEventListener('resize', () => { placeVideo(); overlay(); });
  v.addEventListener('timeupdate', () => { if (fx.texts.length) overlay(); });
  v.addEventListener('loadedmetadata', overlay);
  // drag the crop frame to choose what stays; a click without moving plays / pauses
  let cdrag = null;
  $('cropBox').addEventListener('pointerdown', e => {
    if (e.button !== 0) return;
    cdrag = { x: e.clientX, y: e.clientY, cx: fx.cx, cy: fx.cy, moved: false };
    $('cropBox').setPointerCapture(e.pointerId); e.preventDefault();
  });
  $('cropBox').addEventListener('pointermove', e => {
    if (!cdrag || !cropRect()) return;
    const vr = v.getBoundingClientRect(), dx = (e.clientX - cdrag.x) / vr.width, dy = (e.clientY - cdrag.y) / vr.height;
    if (Math.abs(e.clientX - cdrag.x) + Math.abs(e.clientY - cdrag.y) > 3) cdrag.moved = true;
    const c = cropRect();
    fx.cx = clamp(cdrag.cx + dx, c.w / 2, 1 - c.w / 2); fx.cy = clamp(cdrag.cy + dy, c.h / 2, 1 - c.h / 2);
    overlay();
  });
  $('cropBox').addEventListener('lostpointercapture', () => {
    const d = cdrag; cdrag = null;
    if (d?.moved) { estimate(); checkpoint(); }
    else if (d) toggle();
  });
  const effects = {
    cropSeg(value) { fx.aspect = +value; fx.cx = fx.cy = 0.5; },
    speedSeg(value) { fx.speed = +value; },
    muteSeg(key) { if (key === 'mute') fx.mute = !fx.mute; },
    turnSeg(key) { if (key === 'left' || key === 'right') { fx.rotate = (fx.rotate + (key === 'left' ? 270 : 90)) % 360; fx.cx = fx.cy = .5; } else fx[key] = !fx[key]; },
    fxSeg(key) {
      fx[key] = !fx[key];
      if (key === 'boomerang' && !fx.boomerang) rev = false;
    },
    capPos(value) { fx.capPos = value; },
    capSize(value) { fx.capSize = value; }
  };
  for (const [id, change] of Object.entries(effects)) selectSegment(id, value => {
    change(value); paintStudio(); estimate(); checkpoint();
  });
  $('speedIn').onchange = () => { const x = parseFloat($('speedIn').value); if (isFinite(x)) fx.speed = clamp(Math.round(x * 100) / 100, .25, 4); paintStudio(); estimate(); checkpoint(); };
  $('volume').oninput = () => { fx.volume = +$('volume').value; $('volOut').textContent = fx.volume + '%'; };
  $('volume').onchange = () => { if (fx.volume === 0) { fx.mute = true; fx.volume = 100; } paintStudio(); estimate(); checkpoint(); };
  $('mp4Side').onchange = () => { mp4Side = +$('mp4Side').value; estimate(); };
  // ---- my presets ----
  let presetsMine = [];
  function paintMine() { $('mine').replaceChildren?.(...(presetsMine.length ? presetsMine.map((p, i) => new Option(String(p.name).slice(0, 40), i)) : [new Option('No saved presets', '')])); $('mineUse').disabled = $('mineDel').disabled = !presetsMine.length; }
  const storeMine = () => { chrome.storage.local.set({ studioPresets: presetsMine }).catch(() => {}); paintMine(); };
  $('mineSave').onclick = () => {
    const name = $('mineName').value.trim(); if (!name) { $('mineName').focus(); return; }
    const p = { name, set: { ...set }, mp4Side, fx: { aspect: fx.aspect, speed: fx.speed, boomerang: fx.boomerang, reverse: fx.reverse, mute: fx.mute, volume: fx.volume, rotate: fx.rotate, flipH: fx.flipH, flipV: fx.flipV } }, i = presetsMine.findIndex(x => x.name === name);
    if (i >= 0) presetsMine[i] = p; else { presetsMine.push(p); if (presetsMine.length > 30) presetsMine.shift(); }
    $('mineName').value = ''; storeMine(); $('mine').value = String(presetsMine.indexOf(p));
  };
  $('mineDel').onclick = () => { presetsMine.splice(+$('mine').value, 1); storeMine(); };
  $('mineUse').onclick = () => {
    const p = presetsMine[+$('mine').value]; if (!p) return; const c = RCFormats.cleanFx(p.fx) || {}, s = modern(p.set) || {}, r = RCFormats.gifRecipe('custom', s);
    Object.assign(fx, { aspect: clamp(+(p.fx || {}).aspect || 0, 0, 4), cx: .5, cy: .5, speed: c.speed || 1, boomerang: !!c.boomerang, reverse: !!c.reverse, mute: !!c.mute, volume: c.volume ? Math.round(c.volume * 100) : 100, rotate: c.rotate || 0, flipH: !!c.flipH, flipV: !!c.flipV });
    set = { side: +s.side === 0 ? 0 : r.side, fps: r.fps, limit: ['tg', 'none'].includes(s.limit) ? s.limit : String(clamp(+s.limit || 15, .5, 100)), colors: r.colors, grade: r.grade, loop: r.loop }; if (r.dither !== undefined) set.dither = r.dither; mp4Side = [0, 1920, 1280, 854].includes(+p.mp4Side) ? +p.mp4Side : 0; $('mp4Side').value = mp4Side;
    saveSettings(); paintStudio(); estimate(); checkpoint();
  };
  let capT = 0;
  $('capText').addEventListener('change', checkpoint);
  $('capText').addEventListener('input', () => {
    fx.cap = $('capText').value;
    overlay(); clearTimeout(capT);
    if (ready) $('undo').disabled = false;
    capT = setTimeout(estimate, 350);
  });

  // ---------------- size estimate ----------------
  let estT = 0, estJob = null, estSeq = 0;
  const own = () => ({ side: +set.side || 1280, fps: +set.fps || 15, colors: set.colors ?? 255, grade: set.grade ?? 1, dither: set.dither, loop: set.loop || 0, maxBytes: Math.round(limitBytes()) });
  const span = () => inT <= .001 && outT >= dur - .001 ? {} : { start: Math.ceil(inT * 1000 - .001) / 1000, end: Math.floor(outT * 1000 + .001) / 1000 };   // rounded inwards: never one frame more than shown
  const recipe = () => RCFormats.gifRecipe('custom', own());
  function estimate() {
    if (!ready) return;
    clearTimeout(estT);
    const my = ++estSeq;
    if (estJob) { cancelWork(estJob); estJob = null; }
    const e = $('est');
    e.textContent = '';
    const sp = document.createElement('span'); sp.className = 'spin';
    const t = document.createElement('span'); t.className = 'sub'; t.textContent = ' Working out how big it will be…';
    e.append(sp, t);
    $('estMp4').textContent = '';
    estT = setTimeout(async () => {
      let gifBytes = 0;
      const ask = async m => { const p = work(Object.assign({ op: 'measure', blob: source, fx: fxNow() }, span(), m)); estJob = 'w' + wseq; const r = await p; if (my === estSeq) estJob = null; return r; };
      if (outLen() <= MAXLEN + .05) { const r = await ask({ to: 'gif', recipe: recipe() }); if (my !== estSeq) return; showEst(r); if (r.ok) gifBytes = r.r.bytes; } else e.textContent = '';
      const r = await ask({ to: 'mp4', side: mp4Side || undefined }); if (my !== estSeq) return;
      const o = $('estMp4'), big = document.createElement('span'), sub = document.createElement('span'); big.className = 'big'; sub.className = 'sub'; o.textContent = '';
      if (r.ok) { big.textContent = (r.r.exact ? '' : '≈ ') + mb(r.r.bytes); sub.textContent = r.r.w + '×' + r.r.h + ' · ' + outLen().toFixed(1) + ' s'; o.append(big, sub); const x = gifBytes / r.r.bytes; if (x >= 1.5) { const t = document.createElement('span'); t.className = 'tag ok'; t.textContent = (x >= 10 ? Math.round(x) : +x.toFixed(1)) + '× smaller than the GIF'; o.append(t); } } else if (!r.cancelled) { sub.textContent = r.reason; o.append(sub); }
    }, 450);
  }
  function showEst(m) {
    const e = $('est'); e.textContent = '';
    const add = (cls, text, title) => { const s = document.createElement('span'); s.className = cls; s.textContent = text; if (title) s.title = title; e.appendChild(s); return s; };
    if (!m || !m.ok) { if (!(m && m.cancelled)) add('sub', 'Could not work out the size' + (m && m.reason ? ' (' + m.reason + ')' : '') + ' — you can still make it.'); return; }
    const r = m.r, lim = set.limit;
    add('big', (r.exact ? '' : '≈ ') + mb(r.bytes), r.exact ? '' : 'Estimated from a few sample pieces — the real size is usually within 20 %' + (r.full && r.over ? '. Without the limit: about ' + mb(r.full) : ''));
    add('sub', r.w + '×' + r.h + ' · ' + r.fps + ' fps · ' + outLen().toFixed(1) + ' s');
    if (r.over) add('tag warn', 'Over ' + mb(limitBytes()) + ' at this size — it will be made smaller or less smooth to fit');
    else if (lim === 'tg') add('tag ok', 'Fits Telegram ✓');
    else if (r.bytes <= TG) add('tag ok', 'Small enough for Telegram ✓');
    const like = RCFormats.looksLike(r), tip = RCFormats.gifAdvice(r, set.grade ?? 1); if (like && tip) add('note', like + ': ' + tip.charAt(0).toLowerCase() + tip.slice(1));
  }

  // ---------------- make it ----------------
  async function make(mode) {
    const video = mode === 'video';                // the chosen part as an MP4 instead of a GIF
    if (!ready || busy || $(video ? 'cut' : 'make').disabled) return;
    rev = false; playAfter(false); v.pause(); icon(false);
    $('soundAsk').style.display = 'none'; $('err').style.display = 'none'; $('done').style.display = 'none';
    const job = (video ? 'cut-' : 'gif-') + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
    busy = { job, video };
    $('make').disabled = true; $('cut').disabled = true; $('goHint').style.display = 'none';
    $('prog').style.display = 'flex'; prog('Starting…', 0);
    let only = false;
    const live = await ClipDB.getMeta(ID).catch(() => null);
    if (!live || live.deletedAt || live.expiredAt || !await ClipDB.getData(ID).catch(() => null)) {   // it left the library while open here: use our copy, keep only the export
      const c = Object.assign({}, meta, { id: 'c' + crypto.randomUUID().replaceAll('-', ''), key: '', expires: Date.now() + 7200000, created: Date.now(), size: source.size, mime: source.type || meta.mime }); for (const k of ['deletedAt', 'expiredAt', 'parent', 'quick', 'fav', 'last', 'vk', 'edit']) delete c[k];
      await ClipDB.put(c, source); ID = c.id; only = true;
    }
    const r = await send(Object.assign({ type: 'variant', job, id: ID, form: video ? 'mp4' : 'gif', fx: Object.assign({}, fxNow(), video && noSound ? { mute: true } : {}), only, incog: !!meta.incog }, span(), video ? { side: mp4Side || undefined } : { preset: 'custom', own: own() }));
    if (r?.ok && r.existing) return finish({ ok: true, id: r.existing, size: r.size, info: r.info, kind: video ? 'video' : 'gif', note: 'made before with the same settings' });
    if (!r || !r.ok) finish({ ok: false, reason: (r && r.reason) || 'the converter did not start' });
  }
  let noSound = false;                               // only ever set by the button that says so, for one export
  $('soundOff').onclick = async () => { noSound = true; try { await make('video'); } finally { noSound = false; } };
  $('soundNo').onclick = () => { $('soundAsk').style.display = 'none'; };
  function prog(text, p) { $('progText').textContent = text; $('progBar').style.width = Math.round(clamp(p, 0, 1) * 100) + '%'; }
  async function finish(m) {
    const video = !!(busy && busy.video) || m.kind === 'video';
    busy = null;
    $('prog').style.display = 'none'; $('goHint').style.display = '';
    render();
    if (!m.ok) {
      if (m.cancelled) return;
      if (video && m.code === 'audio') { $('soundWhy').textContent = m.reason; $('soundAsk').style.display = 'block'; $('soundOff').focus(); return; }
      $('err').textContent = 'Could not make the ' + (video ? 'MP4' : 'GIF') + ': ' + (m.reason || 'unknown error');
      $('err').style.display = 'block';
      return;
    }
    const out = await ClipDB.getData(m.id).catch(() => null);
    const img = $('outImg');
    if (img.dataset.u) { URL.revokeObjectURL(img.dataset.u); img.dataset.u = ''; }
    const clip = $('outVid'); img.hidden = video; clip.hidden = !video; clip.pause?.();
    if (out) { img.dataset.u = URL.createObjectURL(out); if (video) clip.src = img.dataset.u; else img.src = img.dataset.u; }
    $('doneTitle').textContent = video ? '✓ MP4 ready' : '✓ GIF ready';
    $('done').dataset.ext = video ? 'mp4' : 'gif';
    $('doneInfo').textContent = mb(m.size || (out && out.size) || 0) + ' · ' + (m.info || '') + (m.note ? ' · ' + m.note : '');
    $('done').dataset.id = m.id;
    $('done').style.display = 'flex';
    $('done').scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }
  $('make').addEventListener('click', () => make('gif'));
  $('cut').addEventListener('click', () => make('video'));
  $('cancel').addEventListener('click', () => { if (busy) { send({ type: 'abort', job: busy.job }); prog('Cancelling…', 0); } });
  chrome.runtime.onMessage.addListener(m => {
    if (!busy || !m || m.job !== busy.job) return;
    if (m.type === 'gifJob') prog(m.text || 'Making GIF', m.p || 0);
    else if (m.type === 'gifJobDone') finish(m);
  });
  $('again').onclick = () => { $('done').style.display = 'none'; v.currentTime = inT; $('hIn').focus(); };
  $('saveGif').onclick = async () => {
    const id = $('done').dataset.id, b = id && await ClipDB.getData(id);
    if (!b) return;
    const a = document.createElement('a'); a.href = URL.createObjectURL(b);
    const ext = $('done').dataset.ext || 'gif';
    a.download = ((meta.name || ext).replace(/[\\/:*?"<>|]+/g, '').trim() || ext) + '.' + ext; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 60000);
    send({ type: 'keep', id, on: true });
  };
  const goBack = () => {
    if (TAB) chrome.tabs.update(TAB, { active: true }).catch(() => {});
    chrome.tabs.getCurrent(t => { if (t) chrome.tabs.remove(t.id); });
  };
  $('back').onclick = goBack; $('backDone').onclick = goBack;

  // ---------------- keyboard ----------------
  addEventListener('keydown', e => {
    if ($('montage').open) return;
    if (e.target.matches && e.target.matches('input')) { if (e.key === 'Enter') e.target.blur(); return; }
    if (e.target.matches('select,textarea,summary')) return;
    if ((e.ctrlKey || e.metaKey) && !e.altKey && /^[zy]$/i.test(e.key)) {
      e.preventDefault(); restore(e.shiftKey || e.key.toLowerCase() === 'y' ? 1 : -1); return;
    }
    if (!ready || e.ctrlKey || e.metaKey || e.altKey) return;
    const k = e.key;
    if (k === ' ' && !(e.target.matches && e.target.matches('button'))) { e.preventDefault(); toggle(); }
    else if (k === 'i' || k === 'I') $('setIn').onclick();
    else if (k === 'o' || k === 'O') $('setOut').onclick();
    else if (k === 'ArrowLeft') { e.preventDefault(); step(e.shiftKey ? -1 : -STEP); }
    else if (k === 'ArrowRight') { e.preventDefault(); step(e.shiftKey ? 1 : STEP); }
    else if (k === 'Enter' && !(e.target.matches && e.target.matches('button'))) { e.preventDefault(); make(e.shiftKey ? 'video' : 'gif'); }
    else if (k === 'Escape' && busy) send({ type: 'abort', job: busy.job });
  });

  init();
})();
