// Reel Catcher — GIF editor: pick a part of a saved clip, choose size / smoothness / size limit, see how big it
// will be, make it. The GIF is added to the library as a new clip; the video stays.
(() => {
  const $ = id => document.getElementById(id);
  const P = new URLSearchParams(location.search);
  const ID = P.get('id') || '', AT = parseFloat(P.get('at')), TAB = +P.get('tab') || null;
  const MAXLEN = 60, SOFT = 15, STEP = 1 / 30, MB = 1048576, TG = 9.6 * MB;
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
  let set = { side: 480, fps: 15, limit: '15' };
  // clip studio (this clip only): crop aspect (w/h, 0 = original) and position, speed, boomerang, mute, caption
  const fx = { aspect: 0, cx: 0.5, cy: 0.5, speed: 1, boomerang: false, mute: false, cap: '', capPos: 'bottom', capSize: 'm' };
  const CAPK = { s: 0.075, m: 0.1, l: 0.13 };       // same as the worker's caption size
  function cropRect() {                              // the crop as parts of the picture (null = whole picture)
    if (!fx.aspect || !v.videoWidth) return null;
    const va = v.videoWidth / v.videoHeight;
    if (Math.abs(va - fx.aspect) < 0.01) return null;
    const w = va > fx.aspect ? fx.aspect / va : 1, h = va > fx.aspect ? 1 : va / fx.aspect;
    return { w, h, x: clamp(fx.cx - w / 2, 0, 1 - w), y: clamp(fx.cy - h / 2, 0, 1 - h) };
  }
  const fxNow = () => {
    const c = cropRect(), o = {};
    if (c) o.crop = c;
    if (fx.speed !== 1) o.speed = fx.speed;
    if (fx.boomerang) o.boomerang = true;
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
    const st = await chrome.storage.local.get({ gifEd: null, tgMode: false, privacy: false });
    if (st.gifEd) set = Object.assign(set, st.gifEd);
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
    $('clipName').textContent = label;
    document.title = 'Reel Studio — ' + label;
    if (/^image\//.test(blob.type || meta.mime || '')) return fail('This clip is already a GIF. The GIF maker works on videos — copy the video version to make a GIF from part of it.');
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
      worker = new Worker('proc.js');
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
  function step(d) { if (!ready) return; rev = false; v.pause(); v.currentTime = clamp(v.currentTime + d, 0, dur); }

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
  $('setIn').onclick = () => { setIn(v.currentTime); };
  $('setOut').onclick = () => { setOut(v.currentTime); };
  $('whole').onclick = () => { inT = 0; outT = dur; v.currentTime = 0; afterRange(); };
  const num = (el, f) => el.addEventListener('change', () => { const x = parseFloat(String(el.value).replace(',', '.')); if (isFinite(x)) { f(x); v.currentTime = inT; } else render(); });
  num($('inS'), setIn); num($('outS'), setOut);

  const tl = $('tl');
  const xOf = t => (dur ? t / dur : 0) * 100 + '%';
  function drawPh() { if (dur) $('ph').style.left = xOf(v.currentTime); $('time').textContent = fmtT(v.currentTime) + ' / ' + fmtT(dur); }
  function render() {
    $('hIn').style.left = xOf(inT); $('hOut').style.left = xOf(outT);
    $('dimL').style.width = xOf(inT); $('dimR').style.width = (dur ? (1 - outT / dur) * 100 : 0) + '%';
    $('selBox').style.left = xOf(inT); $('selBox').style.width = (dur ? (outT - inT) / dur * 100 : 0) + '%';
    if (document.activeElement !== $('inS')) $('inS').value = inT.toFixed(1);
    if (document.activeElement !== $('outS')) $('outS').value = outT.toFixed(1);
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
    $('cut').disabled = !ready || !!busy || len < 0.2;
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
  const presets = {
    compact: { side: 320, fps: 10, limit: 'tg' },
    balanced: { side: 480, fps: 15, limit: '15' },
    detail: { side: 800, fps: 20, limit: '30' }
  };
  function saveSettings() {
    paintSegs();
    chrome.storage.local.set({ gifEd: set }).catch(() => {});
  }
  $('preset').onchange = e => {
    set = { ...presets[e.target.value] };
    saveSettings(); estimate(); checkpoint();
  };
  function paintSegs() {
    $('preset').value = Object.keys(presets).find(key =>
      Object.values(SEGS).every(field => presets[key][field] === set[field])) || '';
    for (const [seg, key] of Object.entries(SEGS)) paintSegment(seg, val => String(set[key]) === val);
    paintDims();
  }
  function paintDims() {
    const d = $('dims');
    if (!v.videoWidth) { d.textContent = ''; return; }
    if (!+set.side) { d.textContent = 'largest that fits the size limit'; return; }
    const c = cropRect(), sw = Math.round(v.videoWidth * (c ? c.w : 1)), sh = Math.round(v.videoHeight * (c ? c.h : 1));
    const [w, h] = evenSize(sw, sh, +set.side);
    d.textContent = '→ ' + w + '×' + h + (w >= sw ? ' (full size)' : '');
  }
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
    paintSegment('fxSeg', key => !!fx[key]);
    $('cropHint').textContent = cropRect() ? 'drag the frame on the video to choose what stays' : '';
    $('fxHint').textContent = fx.speed !== 1 || fx.boomerang ? (fx.mute ? '' : '“Save part as video” has no sound with these') : fx.mute ? 'video part without sound' : '';
    v.playbackRate = fx.speed;
    const sm = $('cut').querySelector('small');       // does the video part keep its sound with these effects?
    if (sm) sm.textContent = fx.mute || fx.speed !== 1 || fx.boomerang ? 'MP4 · no sound' : 'MP4 · sound';
    overlay(); render();
  }
  // the crop frame and the caption, drawn over the playing video
  function overlay() {
    const box = $('cropBox'), c = cropRect(), cap = fx.cap.trim();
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
  addEventListener('resize', overlay);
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
  const opts = () => ({ start: +inT.toFixed(3), end: +outT.toFixed(3), side: +set.side || 0, fps: +set.fps || 15, limit: set.limit, fx: fxNow() });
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
    if (outLen() > MAXLEN + 0.05) { e.textContent = ''; return; }
    estT = setTimeout(async () => {
      const p = work({ op: 'estimate', blob, opts: opts() });
      estJob = 'w' + wseq;
      const r = await p;
      if (my !== estSeq) return;
      estJob = null;
      showEst(r);
    }, 450);
  }
  function showEst(m) {
    const e = $('est'); e.textContent = '';
    const add = (cls, text, title) => { const s = document.createElement('span'); s.className = cls; s.textContent = text; if (title) s.title = title; e.appendChild(s); return s; };
    if (!m || !m.ok) { if (!(m && m.cancelled)) add('sub', 'Could not work out the size' + (m && m.reason ? ' (' + m.reason + ')' : '') + ' — you can still make it.'); return; }
    const r = m.r, lim = set.limit;
    add('big', (r.exact ? '' : '≈ ') + mb(r.bytes), r.exact ? '' : 'Estimated from a few sample pieces — the real size is usually within 20 %');
    add('sub', r.w + '×' + r.h + ' · ' + r.fps + ' fps · ' + outLen().toFixed(1) + ' s');
    if (r.reducedFrom) add('tag warn', 'At ' + r.reducedFrom.w + '×' + r.reducedFrom.h + ' it would be ≈ ' + mb(r.reducedFrom.bytes) + ' — made smaller to fit');
    if (r.over) add('tag bad', 'Still over the limit — pick a shorter part, a smaller size or fewer fps');
    else if (lim === 'tg') add('tag ok', 'Fits Telegram ✓');
    else if (r.bytes <= TG) add('tag ok', 'Small enough for Telegram ✓');
  }

  // ---------------- make it ----------------
  async function make(mode) {
    const video = mode === 'video';                // the chosen part as an MP4 instead of a GIF
    if (!ready || busy || $(video ? 'cut' : 'make').disabled) return;
    rev = false; v.pause(); icon(false);
    $('err').style.display = 'none'; $('done').style.display = 'none';
    const job = (video ? 'cut-' : 'gif-') + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
    busy = { job, video };
    $('make').disabled = true; $('cut').disabled = true; $('goHint').style.display = 'none';
    $('prog').style.display = 'flex'; prog('Starting…', 0);
    let inKey = null;
    try {
      const live = await ClipDB.getMeta(ID);
      if (!live || live.deletedAt || live.expiredAt || !(await ClipDB.getData(ID))) {   // gone since we opened it: hand over our copy
        inKey = 'in:' + job; await ClipDB.workPut(inKey, blob);
      }
    } catch (_) {}
    const r = video
      ? await send({ type: 'cutVideo', job, id: ID, inKey, start: +inT.toFixed(3), end: +outT.toFixed(3), name: meta.name, fx: fxNow() })
      : await send({ type: 'makeGif', job, id: ID, inKey, opts: opts(), name: meta.name, whole: inT <= 0.05 && outT >= dur - 0.05 });
    if (!r || !r.ok) finish({ ok: false, reason: (r && r.reason) || 'the converter did not start' });
  }
  function prog(text, p) { $('progText').textContent = text; $('progBar').style.width = Math.round(clamp(p, 0, 1) * 100) + '%'; }
  async function finish(m) {
    const video = !!(busy && busy.video) || m.kind === 'video';
    busy = null;
    $('prog').style.display = 'none'; $('goHint').style.display = '';
    render();
    if (!m.ok) {
      if (m.cancelled) return;
      $('err').textContent = 'Could not make the ' + (video ? 'video part' : 'GIF') + ': ' + (m.reason || 'unknown error');
      $('err').style.display = 'block';
      return;
    }
    const out = await ClipDB.getData(m.id).catch(() => null);
    const img = $('outImg');
    if (img.dataset.u) { URL.revokeObjectURL(img.dataset.u); img.dataset.u = ''; }
    if (video) {                                   // a picture can't show a video: use the new clip's thumbnail
      const mm = await ClipDB.getMeta(m.id).catch(() => null);
      img.src = mm && /^data:image\//.test(mm.thumb || '') ? mm.thumb : 'icons/icon128.png';
    } else if (out) { img.dataset.u = URL.createObjectURL(out); img.src = img.dataset.u; }
    $('doneTitle').textContent = video ? '✓ Video part ready' : '✓ GIF ready';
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
    if (e.target.matches('select')) return;
    if ((e.ctrlKey || e.metaKey) && !e.altKey && /^[zy]$/i.test(e.key)) {
      e.preventDefault(); restore(e.shiftKey || e.key.toLowerCase() === 'y' ? 1 : -1); return;
    }
    if (!ready || e.ctrlKey || e.metaKey || e.altKey) return;
    const k = e.key;
    if (k === ' ' && !(e.target.matches && e.target.matches('button'))) { e.preventDefault(); toggle(); }
    else if (k === 'i' || k === 'I') setIn(v.currentTime);
    else if (k === 'o' || k === 'O') setOut(v.currentTime);
    else if (k === 'ArrowLeft') { e.preventDefault(); step(e.shiftKey ? -1 : -STEP); }
    else if (k === 'ArrowRight') { e.preventDefault(); step(e.shiftKey ? 1 : STEP); }
    else if (k === 'Enter' && !(e.target.matches && e.target.matches('button'))) { e.preventDefault(); make(e.shiftKey ? 'video' : 'gif'); }
    else if (k === 'Escape' && busy) send({ type: 'abort', job: busy.job });
  });

  init();
})();
