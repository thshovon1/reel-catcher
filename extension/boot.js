// Reel Catcher — starter. Runs in every frame and stays tiny: it only notes where you point, right-click and type,
// and loads the full page script (content.js) the first time a frame is actually used. Frames you never touch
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
  const first = e => (e.composedPath ? e.composedPath()[0] : e.target);
  const L = [
    [document, 'mousemove', e => { B.mx = e.clientX; B.my = e.clientY; B.lastMove = Date.now(); load(); }],
    [document, 'pointerdown', load],
    [document, 'touchstart', load],
    [document, 'contextmenu', e => { B.ctxTarget = first(e); B.ctxX = e.clientX; B.ctxY = e.clientY; load(); }],
    [document, 'focusin', e => { const el = first(e); if (isEditable(el)) B.lastEditable = el; load(); }],
    [window, 'keydown', e => {
      if (!e.isTrusted) return;
      if (e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey && e.code === 'KeyG') {   // Alt+G as the very first key
        e.preventDefault(); e.stopImmediatePropagation(); B.pending.push({ msg: { type: '__picker' } });
      } else if (e.altKey && e.shiftKey && !e.ctrlKey && !e.metaKey && e.code === 'KeyC' && !e.repeat) {   // Alt+Shift+C: copy and send
        e.preventDefault(); e.stopImmediatePropagation(); B.pending.push({ msg: { type: 'copyHover', send: true } });
      }
      load();
    }]
  ];
  for (const [t, ev, fn] of L) t.addEventListener(ev, fn, { capture: true, passive: ev !== 'keydown' });
  try { if (TOP && sessionStorage.getItem('rc-retry')) load(); } catch (_) {}   // "Reload & retry" continues here

  const onMsg = (msg, _s, reply) => {
    if (B.loaded || !msg || !msg.type) return;
    const t = msg.type;
    if (t === 'openCapture' && !TOP) return;
    if (B.fails >= 3) { if(msg.fromPopup) reply({ok:false,reason:'Reload this page to try again.'}); return; }
    if (t === 'jobs' || t === 'cancelAll' || t === 'jobProgress' || t === 'jobDone') return;   // nothing runs here yet
    const aimed = msg.fromMenu || msg.fromPopup || t === 'copyAt' || t === 'copyFrameAt' || t === 'grabLink' || t === 'toast';
    if (!TOP && !aimed) return;                    // key presses go to every frame: an untouched embed stays asleep
    B.pending.push({ msg, reply });
    load();
    if (msg.fromPopup || t === 'toast') return true;
  };
  try { chrome.runtime.onMessage.addListener(onMsg); } catch (_) {}

  B.stop = () => {                                 // the full script has taken over
    B.loaded = true;
    for (const [t, ev, fn] of L) t.removeEventListener(ev, fn, { capture: true });
    try { if (po) po.disconnect(); } catch (_) {}
    try { chrome.runtime.onMessage.removeListener(onMsg); } catch (_) {}
  };
})();
