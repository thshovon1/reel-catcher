// Reel Catcher — starter. Runs in every frame and stays tiny: it only notes where you point, right-click and type,
// and loads the full page script (content.js) only for media, dock or extension actions. Frames you never touch
// (ads, embeds, background tabs) never load it.
(() => {
  if (window.__vcp || globalThis.__rcBoot) return;
  const TOP = window === window.top;
  const B = globalThis.__rcBoot = { ctxTarget: null, ctxX: -1, ctxY: -1, lastEditable: null, mx: -1, my: -1, lastMove: 0,
    resLog: [], mpdLog: [], resUrls: [], pending: [], loaded: false, loading: false, fails: 0 };
  const MEDIA = /[?&](bytestart|range)=|videoplayback|\.(mp4|m4s|m4v|m4a|webm|ts|aac|m3u8|mpd)(\?|#|$)/i;
  let po = null;
  try {                                            // media addresses the page asked for (needed later for stream copies)
    po = new PerformanceObserver(list => {
      for (const e of list.getEntries()) {
        const u = e.name;
        if (!MEDIA.test(u)) continue;
        if (/\.m3u8(\?|#|$)/i.test(u)) { B.resLog.push(u); if (B.resLog.length > 200) B.resLog.shift(); }
        else if (/\.mpd(\?|#|$)/i.test(u)) { B.mpdLog.push(u); if (B.mpdLog.length > 30) B.mpdLog.shift(); continue; }
        B.resUrls.push(u); if (B.resUrls.length > 1500) B.resUrls.shift();
      }
    });
    po.observe({ type: 'resource', buffered: true });
  } catch (_) {}

  const giveUp = () => {
    B.loading = false; B.fails++;
    for (const p of B.pending.splice(0)) { try { if (p.reply) p.reply({ ok: false, reason: 'this page can\'t be used by Reel Catcher' }); } catch (_) {} }
  };
  const load = () => {
    if (B.loaded || B.loading || B.fails >= 3) return;
    B.loading = true;
    try { chrome.runtime.sendMessage({ type: 'loadFull' }).then(r => { if (!r || !r.ok) giveUp(); else B.loading = false; }, giveUp); }
    catch (_) { giveUp(); }
  };
  const isEditable = el => !!el && el.nodeType === 1 && (el.isContentEditable || el.tagName === 'TEXTAREA' ||
    (el.tagName === 'INPUT' && /^(text|search|url|email|)$/i.test(el.type || '')));
  const deep = () => { let a = document.activeElement; while (a?.shadowRoot?.activeElement) a = a.shadowRoot.activeElement; return a; };
  const first = e => (e.composedPath ? e.composedPath()[0] : e.target);
  // A plain article, form or background frame only needs this starter.
  // Keep coordinates current for shortcuts. Probe overlays once per target
  // and occasionally recheck it for dynamically inserted video.
  let target, nextProbe = 0, frame = 0, touched = false, dock = false, missing = {}, keys = {};
  const probe = () => {
    frame = 0;
    if (B.loaded || B.loading || document.hidden) return;
    for (const el of document.elementsFromPoint(B.mx, B.my)) {
      if (el.tagName === 'VIDEO' ||
          (el.tagName === 'IMG' && /\.gif([?#]|$)|^data:image\/gif/i.test(el.currentSrc || el.src)) ||
          el.shadowRoot ||
          el.closest('a[href*="redgifs" i],a[href*="gifdeliverynetwork" i],a[href*="//t.co/"],shreddit-post,[data-url].thing,iframe[src*="redgifs" i]')) {
        load(); return;
      }
    }
  };
  const point = e => {
    touched = true;
    B.mx = e.clientX; B.my = e.clientY; B.lastMove = Date.now();
    if (dock) return load();
    if (B.loading || B.fails >= 3 || (target === e.target && B.lastMove < nextProbe)) return;
    target = e.target; nextProbe = B.lastMove + 300;
    if (!frame) frame = requestAnimationFrame(probe);
  };
  const change = (ch, area) => {
    if (area !== 'local') return;
    if (ch.kbMissing) missing = ch.kbMissing.newValue || {};
    if (ch.formKeys) keys = ch.formKeys.newValue || {};
    if (TOP && ch.dockEnabled) {
      dock = ch.dockEnabled.newValue === true;
      if (dock && touched) load();
    }
  };
  B.commandFor = e => e.code === 'KeyV' ? (e.shiftKey ? 'drop-video' : 'paste-video') :
    e.code === 'KeyC' && !e.shiftKey ? 'copy-hovered' : e.code === 'Delete' && e.shiftKey ? 'wipe-all' : null;
  // keys chosen in Settings (none by default): { 'capture-gif': 'Alt+M', … }
  B.combo = e => (e.ctrlKey || e.metaKey ? 'Ctrl+' : '') + (e.altKey ? 'Alt+' : '') + (e.shiftKey ? 'Shift+' : '') + String(e.code || '').replace(/^(Key|Digit)/, '');
  B.actionFor = e => {
    if (!(e.altKey || e.ctrlKey || e.metaKey)) return null;
    const c = B.combo(e); for (const a in keys) if (keys[a] === c) return a;
    return null;
  };
  const L = [
    [document, 'mousemove', point],
    [document, 'pointerdown', point],
    [document, 'contextmenu', e => { B.ctxTarget = first(e); B.ctxX = e.clientX; B.ctxY = e.clientY; }],
    [document, 'focusin', e => { const el = first(e); if (isEditable(el)) B.lastEditable = el; }],
    [window, 'keydown', e => {
      if (!e.isTrusted || e.repeat || B.fails >= 3) return;
      const action = B.actionFor(e);
      if (!action && (!e.altKey || e.ctrlKey || e.metaKey)) return;
      let msg;
      if (action) msg = { type: '__key', action };
      else if (e.code === 'KeyG' && !e.shiftKey) msg = { type: '__picker' };
      else if (e.code === 'KeyC' && e.shiftKey) msg = { type: 'copyHover', send: true };
      else {
        const command = B.commandFor(e);
        if (!command || !missing[command]) return;
        msg = { type:'__bootShortcut', command };
      }
      e.preventDefault(); e.stopImmediatePropagation();
      B.pending.push({ msg }); load();
    }]
  ];
  try {
    chrome.storage.onChanged.addListener(change);
    chrome.storage.local.get(['dockEnabled','kbMissing','formKeys']).then(p => {
      keys = p.formKeys || {};
      missing = p.kbMissing || {};
      dock = TOP && p.dockEnabled === true;
      if (dock && touched) load();
    }).catch(()=>{});
  } catch (_) {}
  for (const [t, ev, fn] of L) t.addEventListener(ev, fn, { capture: true, passive: ev !== 'keydown' });
  try { if (TOP && sessionStorage.getItem('rc-retry')) load(); } catch (_) {}   // "Reload & retry" continues here

  const onMsg = (msg, _s, reply) => {
    if (B.loaded || !msg || !msg.type) return;
    const t = msg.type;
    if (t === 'openCapture' && !TOP) return;
    if (B.fails >= 3) { if(msg.fromPopup) reply({ok:false,reason:'Reload this page to try again.'}); return; }
    if (t === 'jobs' || t === 'cancelAll' || t === 'jobProgress' || t === 'jobDone') return;   // nothing runs here yet
    const aimed = msg.fromMenu || msg.fromPopup || t === 'copyAt' || t === 'copyFrameAt' || t === 'grabLink' || t === 'toast';
    // Key presses go to every frame. An untouched embed stays asleep, but the frame you are typing in takes the paste at once.
    if (!TOP && t === 'paste' && msg.token && document.hasFocus() && !/^(?:IFRAME|FRAME|OBJECT|EMBED)$/.test(document.activeElement?.tagName || '') && (msg.mode === 'drop' || B.lastEditable?.isConnected || isEditable(deep()))) {
      chrome.runtime.sendMessage({ type: 'claimPaste', token: msg.token }).then(r => { if (r?.first) { B.pending.push({ msg: { ...msg, mine: true } }); load(); } }, () => {});
      return;
    }
    if (!TOP && !aimed) return;
    B.pending.push({ msg, reply });
    load();
    if (msg.fromPopup || t === 'toast') return true;
  };
  try { chrome.runtime.onMessage.addListener(onMsg); } catch (_) {}

  B.stop = () => {                                 // the full script has taken over
    B.loaded = true;
    if (frame) cancelAnimationFrame(frame);
    target = null;
    try { chrome.storage.onChanged.removeListener(change); } catch (_) {}
    for (const [t, ev, fn] of L) t.removeEventListener(ev, fn, { capture: true });
    try { if (po) po.disconnect(); } catch (_) {}
    try { chrome.runtime.onMessage.removeListener(onMsg); } catch (_) {}
  };
})();
