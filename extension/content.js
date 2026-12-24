(() => {
  if (window.__vcp) return;
  window.__vcp = true;

  const TOP = window === window.top;
  const B = globalThis.__rcBoot || null;         // what the starter script (boot.js) noted before this one was loaded
  const HOST = location.hostname;
  const SITE = /(^|\.)instagram\.com$/.test(HOST) ? 'ig'
    : /(^|\.)(facebook\.com|messenger\.com|fb\.watch)$/.test(HOST) ? 'fb'
    : /(^|\.)(youtube\.com|youtu\.be)$/.test(HOST) ? 'yt'
    : /(^|\.)(reddit\.com|redd\.it)$/.test(HOST) ? 'reddit'
    : /(^|\.)hotplot\.ai$/.test(HOST) ? 'hotplot'
    : /(^|\.)redgifs\.com$/.test(HOST) ? 'redgifs'
    : /(^|\.)(twitter\.com|x\.com)$/.test(HOST) ? 'x'
    : /(^|\.)telegram\.org$/.test(HOST) ? 'tg' : 'other';
  const MAX_JOBS = 3, CH = 8 * 1048576, PCH = 4 * 1048576, MAX_FILE = 200 * 1048576;
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const cancelErr = () => { const e = new Error('Cancelled'); e.cancelled = true; return e; };
  const isCancel = e => e && (e.cancelled || e.message === 'Cancelled' || e.name === 'AbortError');

  // ---- talking to the extension; after an extension update this page keeps the old script, so say so ----
  const DEAD = 'Reel Catcher was updated — refresh this tab to keep using it';
  const RESTARTED = 'Reel Catcher restarted in the background. Try again';
  let dead = false;
  function goDead() { if (dead) return; dead = true; try { hideBtn(true); showToast(DEAD, 9000); } catch (_) {} }
  const alive = () => { try { return !dead && !!(chrome.runtime && chrome.runtime.id); } catch (_) { return false; } };
  async function send(m) {
    if (!alive()) { goDead(); throw new Error(DEAD); }
    try { return await chrome.runtime.sendMessage(m); }
    catch (e) {
      if (/context invalidated|Extension context|message port closed before/i.test(e && e.message) && !alive()) { goDead(); throw new Error(DEAD); }
      if (/message channel closed|message port closed/i.test(e && e.message)) throw new Error(RESTARTED);
      throw e;
    }
  }

  // ---- talking to the page helper (hook.js): over the private port key.js took, else (older setups) the page's window
  const hp = () => globalThis.__rcPort || null;
  const hookSend = (m, transfer) => { const p = hp(); if (p) p.postMessage(m, transfer || []); else window.postMessage(m, '*', transfer || []); };
  const hookOn = f => {
    const p = hp(), tgt = p || window;
    const h = ev => { if (p || ev.source === window) { const d = ev.data; if (d) f(d); } };
    tgt.addEventListener('message', h);
    return () => tgt.removeEventListener('message', h);
  };

  // ---- settings (kept in sync with the popup) ----
  let S = { ttlMin: 120, slots: 5, gifFmt: 'gif', gifQ: 'std', btnPos: 'tl', btnCustom: null, btnHide: false, btnShow: '', tgMode: false,
    tgFit: true, oneShot: false, privacy: false, noMeta: false, onFail: 'short', recMax: 180, preferSpeed: false,
    ctrlStyle: 'dual', defForm: 'auto', siteForms: '', gifPreset: '', gifTargetMB: undefined, gifLoop: undefined, gifCustom: undefined, keepSource: true, keepSourceMB: 100, pasteForm: 'original', pasteForms: '', pasteConfirm: false,
    btnOpacity: 100, btnAvoid: true, btnSites: {} };
  const F = globalThis.RCFormats;
  // private window: clips copied in private windows count as "already copied" here too (never in normal windows)
  let PRIV = false;
  try { PRIV = !!(chrome.extension && chrome.extension.inIncognitoContext); } catch (_) {}
  let known = new Set(), keysPub = [], keysPriv = [], formsPub = {}, formsPriv = {};   // fingerprints of clips already in the library
  const haveForm = (k, form) => !!k && ((formsPub[k] || '') + (PRIV ? formsPriv[k] || '' : '')).includes(form === 'gif' ? 'g' : 'v');
  const setKnown = () => { known = new Set(PRIV ? keysPub.concat(keysPriv) : keysPub); };
  // how the copy button shows: 'hover' (always) · 'alt' (only while Alt is held) · 'never'
  const btnMode = () => S.btnShow || (S.btnHide ? 'never' : 'hover');
  let loaded = false, moved = false, settled = Promise.resolve();   // nothing is shown or done before your settings are here (a few milliseconds)
  try {
    settled = chrome.storage.local.get(Object.assign({ clipKeys: [], clipKeysPriv: [], clipForms: {}, clipFormsPriv: {} }, S)).then(v => {
      formsPub = v.clipForms || {}; formsPriv = v.clipFormsPriv || {}; delete v.clipForms; delete v.clipFormsPriv;
      keysPub = v.clipKeys || []; keysPriv = v.clipKeysPriv || []; setKnown(); delete v.clipKeys; delete v.clipKeysPriv; S = Object.assign(S, v);
    }).catch(() => {});
    settled = settled.then(() => { loaded = true; if (moved) hitTest(); });
    chrome.storage.onChanged.addListener((ch, area) => {
      if (area !== 'local') return;
      for (const k in ch) if (k in S) S[k] = ch[k].newValue;
      if (ch.clipForms) formsPub = ch.clipForms.newValue || {};
      if (ch.clipFormsPriv) formsPriv = ch.clipFormsPriv.newValue || {};
      if (ch.clipForms || ch.clipFormsPriv || ch.defForm || ch.siteForms) setLabel();
      if (ch.ctrlStyle && btn) { showTools(curT); lastPos = ''; setLabel(); }
      if (ch.btnOpacity && btn) paintOpacity();
      if (ch.clipKeys || ch.clipKeysPriv) {
        if (ch.clipKeys) keysPub = ch.clipKeys.newValue || [];
        if (ch.clipKeysPriv) keysPriv = ch.clipKeysPriv.newValue || [];
        setKnown(); setLabel();
      }
      if ((ch.btnHide || ch.btnShow) && btnMode() !== 'hover') hideBtn(true);
    });
  } catch (_) { loaded = true; }

  let ctxTarget = B ? B.ctxTarget : null, ctxX = B ? B.ctxX : -1, ctxY = B ? B.ctxY : -1;
  document.addEventListener('contextmenu', e => {
    ctxTarget = e.composedPath ? e.composedPath()[0] : e.target; ctxX = e.clientX; ctxY = e.clientY;
  }, true);

  // ---- the message box you used last (for pasting when nothing has focus) ----
  const isEditable = el => !!el && el.nodeType === 1 && (el.isContentEditable || el.tagName === 'TEXTAREA' ||
    (el.tagName === 'INPUT' && /^(text|search|url|email|)$/i.test(el.type || '')));
  const visible = el => { if (!el || !el.isConnected) return false; const r = el.getBoundingClientRect(); return r.width > 20 && r.height > 10; };
  let lastEditable = B ? B.lastEditable : null;
  document.addEventListener('focusin', e => {
    const el = e.composedPath ? e.composedPath()[0] : e.target;
    if (isEditable(el) && !(host && host.contains(el))) lastEditable = el;
  }, true);

  // ================= our on-page UI (created on first use, inside its own shadow root) =================
  let uiGuard = null;
  let host = null, shadow, btn, alt, dotsBtn, menuEl, fbtn, gbtn, tools, jobsBox, toastEl, toastMsg, toastActs;
  const CSS = `
    :host{all:initial}
    *{box-sizing:border-box;font:600 12px/1.35 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif}
    button{cursor:pointer;transition:background-color .14s,border-color .14s,box-shadow .14s}
    button:focus-visible{outline:2px solid #b6aeff;outline-offset:2px}
    .btn,.fbtn,.gbtn{position:fixed;display:none;pointer-events:auto;height:32px;padding:0 11px;color:#fff;
      background:#1b1924e8;border:1px solid #ffffff38;border-radius:14px;white-space:nowrap;user-select:none;touch-action:none;
      box-shadow:inset 0 1px #ffffff10,0 5px 16px #0004;backdrop-filter:blur(14px) saturate(135%)}
    .btn::before{content:"";display:inline-block;width:7px;height:7px;border-radius:50%;margin:0 7px 1px 0;
      background:var(--dot,#bba2ff);box-shadow:0 0 0 3px #ffffff0c}
    .btn.done{background:#0c352cfa;border-color:#51cfa78c;--dot:#50dcaf!important}
    .btn.drag{cursor:grabbing;opacity:.85;outline:2px dashed #b6aeff}
    .btn,.gbtn,.fbtn{opacity:var(--o,1)}.btn:hover,.gbtn:hover,.fbtn:hover,.btn:focus-visible,.gbtn:focus-visible,.btn.run,.gbtn.run{opacity:1}
    .f-mp4{--dot:#53b7ff!important;border-color:#53b7ff80}.f-gif{--dot:#ff76af!important;border-color:#ff76af80}
    .gbtn.f-mp4::before,.gbtn.f-gif::before{content:"";display:inline-block;width:7px;height:7px;border-radius:50%;margin:0 7px 1px 0;background:var(--dot)}
    .btn.run::before,.gbtn.run::before{width:13px;height:13px;vertical-align:-2px;box-shadow:none;background:conic-gradient(var(--dot,#8b7cff) var(--p,0%),#ffffff30 0);
      -webkit-mask:radial-gradient(circle 4px,transparent 96%,#000);mask:radial-gradient(circle 4px,transparent 96%,#000)}
    .gbtn.done{background:#0c352cfa}
    .menu{position:fixed;display:none;pointer-events:auto;flex-direction:column;min-width:210px;padding:6px;background:#171a22f7;border:1px solid #ffffff26;border-radius:14px;box-shadow:0 12px 36px #0008}
    .menu.on{display:flex}.menu button{display:flex;justify-content:space-between;gap:16px;border:0;border-radius:9px;padding:9px 11px;background:transparent;color:#f4f5fa;text-align:left;font-weight:500;font-size:13px}
    .menu button:hover,.menu button:focus{background:#8b7cff33;outline:none}.menu button:focus-visible{outline:2px solid #8b7cff;outline-offset:-2px}
    .menu i{font:500 11px system-ui;color:#adb4c5}.menu hr{width:100%;border:0;border-top:1px solid #ffffff1c;margin:4px 0}
    .fbtn{width:34px;padding:0}.fbtn svg{display:block;margin:auto}
    .btn:hover,.fbtn:hover,.gbtn:hover{background:#282444;border-color:#b6aeff}
    @keyframes rise{from{opacity:0;translate:0 4px}}
    @media(prefers-reduced-motion:no-preference){.pick,.job,.toast,.btn,.fbtn,.gbtn{animation:rise .16s ease-out}}
    @media(prefers-reduced-motion:reduce){*{transition:none!important}}
    .toast{position:fixed;left:0;right:0;margin-inline:auto;bottom:28px;width:fit-content;max-width:min(680px,92vw);padding:10px 12px 10px 16px;color:#fff;
      background:#171a22f7;border:1px solid #ffffff1f;border-radius:14px;font-weight:500;font-size:13px;line-height:1.4;display:none;pointer-events:none;
      box-shadow:0 4px 18px rgba(0,0,0,.35);align-items:center;gap:10px}
    .toast.act{pointer-events:auto}
    .toast .acts{display:flex;gap:6px;flex:0 1 auto;flex-wrap:wrap;justify-content:flex-end}@media(max-width:560px){.toast{flex-wrap:wrap}}
    .toast button{border:0;border-radius:7px;padding:5px 10px;color:#fff;background:rgba(255,255,255,.16);cursor:pointer;font-weight:700}
    .toast button:hover{background:rgba(255,255,255,.28)}
    .toast button.pri{background:#6341bf}
    .jobs{position:fixed;right:14px;bottom:74px;display:flex;flex-direction:column-reverse;gap:6px;pointer-events:none;max-width:min(360px,80vw)}
    .job{pointer-events:auto;display:flex;align-items:center;gap:8px;padding:11px 10px 11px 14px;color:#fff;background:#211f2af5;
      width:min(320px,80vw);border-radius:12px;box-shadow:0 3px 14px rgba(0,0,0,.35);border:1px solid rgba(255,255,255,.12)}
    .job .t{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-weight:500}
    .job .t div{overflow:hidden;text-overflow:ellipsis}.job .t b{font-weight:700}
    .job .bar{height:3px;border-radius:2px;background:rgba(255,255,255,.15);margin-top:4px;overflow:hidden}
    .job .bar i{display:block;height:100%;width:0;background:linear-gradient(90deg,#bba2ff,#9283fa);transition:width .2s}
    .x{flex:none;border:0;border-radius:7px;padding:4px 9px;color:#fff;background:#702438;cursor:pointer;font-weight:700}
    .x:hover{background:#9c2946}
    .all{pointer-events:auto;align-self:flex-end;border:0;border-radius:7px;padding:4px 9px;color:#fff;background:rgba(217,48,37,.9);cursor:pointer}
    .pick{position:fixed;display:none;pointer-events:auto;width:min(440px,94vw);max-height:min(420px,70vh);flex-direction:column;
      background:#19181fee;backdrop-filter:blur(18px);color:#faf9ff;border:1px solid #ffffff26;border-radius:20px;box-shadow:0 12px 40px rgba(0,0,0,.5);overflow:hidden}
    .pick .top{display:flex;gap:6px;align-items:center;padding:12px 10px;flex-wrap:wrap}
    .pick input{flex:1 1 120px;min-width:0;background:#292830;color:#f1f2f4;border:1px solid #343a49;border-radius:9px;padding:7px 10px;font-weight:500;outline:none}
    .pick input:focus{border-color:#bba2ff}
    .pick .tabs{display:flex;gap:4px}
    .pick .tab{border:0;border-radius:8px;padding:6px 9px;background:#292830;color:#b3bcd1;cursor:pointer}
    .pick .tab.on{color:#fff;background:#6341bf}
    .pick .grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(96px,1fr));gap:8px;padding:2px 10px 10px;overflow-y:auto}
    .pick .tile{position:relative;border:2px solid transparent;border-radius:10px;background:#292830 center/cover no-repeat;height:110px;cursor:pointer;overflow:hidden;transition:border-color .14s}
    .pick .tile:hover{border-color:#757c96}.pick .tile.sel{border-color:#bba2ff;box-shadow:0 0 0 2px #bba2ff29}
    .pick .tile .n{position:absolute;left:0;right:0;bottom:0;padding:14px 6px 5px;font-weight:600;font-size:11px;color:#fff;
      background:linear-gradient(transparent,rgba(0,0,0,.85));white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
    .pick .tile .k{position:absolute;top:5px;left:5px;padding:1px 5px;border-radius:5px;background:rgba(0,0,0,.65);font-size:10px}
    .pick .tile canvas{position:absolute;inset:0;width:100%;height:100%;display:block;z-index:0}
    .pick .tile canvas.anim{z-index:1}
    .pick .tile .n,.pick .tile .k,.pick .tile .d{z-index:2}
    .pick .tile.mk{border-color:#60c4ff}
    .pick .tile .m{position:absolute;left:50%;top:38%;transform:translate(-50%,-50%);width:26px;height:26px;border-radius:50%;background:#60c4ff;color:#11131f;
      display:flex;align-items:center;justify-content:center;font-weight:800;font-size:14px;z-index:2;box-shadow:0 2px 8px rgba(0,0,0,.4)}
    .pick .tile .sh{position:absolute;right:5px;top:24px;padding:1px 5px;border-radius:5px;background:rgba(22,101,52,.9);font-size:10px;z-index:2}
    .pick .tab.bk{display:none} .pick .tab.bk.has{display:block}
    .pick .tile .d{position:absolute;bottom:23px;right:5px;padding:1px 5px;border-radius:5px;background:rgba(0,0,0,.65);font-size:10px}
    .pick.priv .tile:not(:hover){filter:blur(9px) saturate(.6)}
    .pick .empty{grid-column:1/-1;padding:24px 14px;text-align:center;color:#b3bcd1;font-weight:500}
    .cover{position:fixed;display:none;pointer-events:auto;overflow:hidden;background:#000;border-radius:4px}
    .cover canvas{position:absolute;inset:0;width:100%;height:100%;object-fit:contain;filter:brightness(.55) blur(1px)}
    .cover .in{position:absolute;left:50%;top:50%;transform:translate(-50%,-50%);display:flex;flex-direction:column;align-items:center;gap:8px;
      color:#fff;text-align:center;min-width:160px;padding:12px 16px;border-radius:12px;background:rgba(20,20,20,.72)}
    .cover .ring{width:46px;height:46px;border-radius:50%;background:conic-gradient(#60c4ff var(--p,0%),rgba(255,255,255,.18) 0);
      -webkit-mask:radial-gradient(circle 17px,transparent 98%,#000);mask:radial-gradient(circle 17px,transparent 98%,#000)}
    .cover .lab{font-weight:600;font-size:12px}
    .cover button{border:0;border-radius:7px;padding:4px 10px;color:#fff;background:rgba(255,255,255,.18);cursor:pointer;font-weight:700}
    .pick .hint{padding:6px 10px 9px;color:#b3bcd1;font-weight:500;font-size:11px;border-top:1px solid #26282e}
  `;
  function ui() {
    if (!host) {
      host = document.createElement('reel-catcher-ui');
      host.style.cssText = 'all:initial;position:fixed;left:0;top:0;width:0;height:0;z-index:2147483647;pointer-events:none';
      shadow = host.attachShadow({ mode: 'closed' });
      const st = document.createElement('style'); st.textContent = CSS; shadow.appendChild(st);
      const mk = (tag, cls, txt) => { const e = document.createElement(tag); e.className = cls; if (txt) e.textContent = txt; shadow.appendChild(e); return e; };
      btn = mk('button', 'btn', 'Copy video');
      fbtn = mk('button', 'fbtn');
      const icon = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      icon.setAttribute('width', '16'); icon.setAttribute('height', '16'); icon.setAttribute('viewBox', '0 0 24 24');
      const camera = document.createElementNS(icon.namespaceURI, 'path');
      camera.setAttribute('d', 'M3 6h4l2-3h6l2 3h4q1 0 1 2v11q0 1-1 1H3q-1 0-1-1V8q0-2 1-2ZM16 13a4 4 0 1 1-8 0 4 4 0 1 1 8 0');
      camera.setAttribute('fill', 'none'); camera.setAttribute('stroke', 'currentColor'); camera.setAttribute('stroke-width', '1.8');
      icon.append(camera); fbtn.append(icon); fbtn.setAttribute('aria-label', 'Copy frame');
      fbtn.title = 'Copy this frame as a picture (paste anywhere with Ctrl+V)';
      gbtn = mk('button', 'gbtn', 'GIF'); gbtn.title = 'Make a GIF from part of this video (opens the GIF maker)';
      const quick = mk('button', 'gbtn', '↓ Save');
      quick.title = 'Download video at your preferred quality';
      quick.onclick = e => { if (e.isTrusted && curT) globalThis.RCCapture.quick(curT.el); };
      const more = mk('button', 'gbtn', '•••');
      more.title = 'Choose source quality or download several videos';
      more.onclick = e => { if (e.isTrusted && curT) globalThis.RCCapture.open(curT.el); };
      alt = mk('button', 'gbtn f-gif', 'GIF');
      dotsBtn = mk('button', 'gbtn', '•••'); dotsBtn.setAttribute('aria-label', 'More capture options'); dotsBtn.title = 'More: both formats, frame, studio, save, quality';
      dotsBtn.setAttribute('aria-haspopup', 'menu'); dotsBtn.setAttribute('aria-expanded', 'false');
      menuEl = mk('div', 'menu'); menuEl.setAttribute('role', 'menu'); keepFocus(menuEl);
      if (+S.btnOpacity !== 100) paintOpacity();
      tools = [alt, dotsBtn, quick, fbtn, gbtn, more];
      tools.forEach(keepFocus);
      jobsBox = mk('div', 'jobs');
      toastEl = mk('div', 'toast'); toastEl.setAttribute('role', 'status');
      toastMsg = document.createElement('div'); toastActs = document.createElement('div'); toastActs.className = 'acts';
      toastEl.append(toastMsg, toastActs);
      wireButton();
    }
    if (!host.isConnected) { document.documentElement.appendChild(host); if (document.fullscreenElement) followFullscreen(); }
    if (!uiGuard) {                              // an orphaned older copy of this script (extension reloaded) may
      const removeOld = node => { if (node !== host && node.localName === 'reel-catcher-ui') node.remove(); };
      for (const child of document.documentElement.children || []) removeOld(child);
      try {
        uiGuard = new MutationObserver(records => {
          for (const record of records) for (const node of record.addedNodes) removeOld(node);
        });
        uiGuard.observe(document.documentElement, {childList:true});
      } catch (_) { uiGuard = true; }
    }
    return shadow;
  }
  // keep the page's focus (e.g. a chat box) where it is when our controls are pressed
  const keepFocus = el => ['mousedown', 'pointerdown'].forEach(ev => el.addEventListener(ev, e => { if (ev === 'mousedown') e.preventDefault(); e.stopPropagation(); }));

  let toastT = 0;
  function showToast(text, ms = 3500, actions) {
    ui();
    toastMsg.textContent = text;
    toastActs.textContent = '';
    (actions || []).forEach((a, i) => {
      const b = document.createElement('button'); b.textContent = a.label; if (i === 0) b.className = 'pri';
      keepFocus(b);
      b.addEventListener('click', e => { e.stopPropagation(); toastEl.style.display = 'none'; a.fn(); });
      toastActs.appendChild(b);
    });
    toastEl.classList.toggle('act', !!(actions && actions.length));
    toastEl.style.display = 'flex';
    clearTimeout(toastT); toastT = setTimeout(() => { toastEl.style.display = 'none'; }, ms);
  }
  async function toast(text, ms = 3500, actions) {   // from an embedded frame the main page shows it (no buttons there)
    if (!TOP && !(actions && actions.length) && !dead) { try { const r = await send({ type: 'toastTop', text, ms }); if (r && r.ok) return; } catch (_) {} }
    showToast(text, ms, actions);
  }

  // ================= jobs: every copy runs as its own job with progress + cancel =================
  const jobs = new Map(), jobOf = new WeakMap(), waiters = new Map();
  let seq = 0;
  class Job {
    constructor(label, el) {
      ui();
      this.id = 'j' + Date.now().toString(36) + (++seq) + Math.random().toString(36).slice(2, 5);
      this.ctl = new AbortController(); this.signal = this.ctl.signal;
      this.label = label; this.el = el; this.cancelled = false; this.hooks = new Set(); this.pct = 0; this.t0 = Date.now();
      this.log = { at: new Date().toISOString(), site: SITE, host: HOST, steps: [] };
      const p = document.createElement('div'); p.className = 'job';
      const t = document.createElement('div'); t.className = 't';
      this.lab = document.createElement('div'); this.lab.title = label;
      const bar = document.createElement('div'); bar.className = 'bar'; bar.setAttribute('role', 'progressbar'); bar.setAttribute('aria-label', label); bar.setAttribute('aria-valuemin', 0); bar.setAttribute('aria-valuemax', 100); this.bar = document.createElement('i'); bar.appendChild(this.bar);
      t.append(this.lab, bar);
      const x = document.createElement('button'); x.className = 'x'; x.title = 'Cancel this task'; x.textContent = 'Cancel';
      keepFocus(x);
      x.addEventListener('click', e => { e.stopPropagation(); this.cancel(); });
      p.append(t, x);
      this.pill = p;
      jobs.set(this.id, this); if (el) jobOf.set(el, this);
      jobsBox.appendChild(p); renderAllBtn();
      this.set('Starting…');
    }
    set(text, pct) {
      this.text = text;
      if (pct !== undefined) this.pct = pct;
      this.progress?.(text, this.pct);
      if (TOP) globalThis.RCDock?.progress(this.id, this.pct);
      if (Date.now() - (this.tickAt || 0) > 700) { this.tickAt = Date.now(); send({ type: 'jobTick', job: this.id, p: this.pct, label: this.label }).catch(() => {}); }
      this.lab.textContent = '';
      const b = document.createElement('b'); b.textContent = text;
      this.lab.append(b, document.createTextNode(' — ' + this.label));
      const done = Math.round(Math.max(0, Math.min(1, this.pct)) * 100); this.bar.style.width = done + '%'; this.bar.parentNode?.setAttribute('aria-valuenow', done);
      if (cur && cur === this.el && !dragging && btn && curT && this.raw === rawKey(curT)) setLabel();
    }
    step(name, ok, why, t0) { this.log.steps.push({ name, ok, ms: Date.now() - t0, why: why ? String(why).slice(0, 200) : undefined }); }
    onCancel(f) { this.hooks.add(f); return () => this.hooks.delete(f); }
    check() { if (this.cancelled) throw cancelErr(); }
    cancel() {
      if (this.cancelled) return;
      this.cancelled = true; this.ctl.abort();
      this.hooks.forEach(f => { try { f(); } catch (_) {} });
      send(this === pendingPaste ? { type: 'cancelFit', token: this.id } : { type: 'abort', job: this.id }).catch(() => {});
      this.set('Cancelling…');
    }
    end() {
      if (this.ended) return;
      this.ended = true;
      if (TOP) globalThis.RCDock?.progress(this.id, null);
      send({ type: 'jobTick', job: this.id, end: true }).catch(() => {});
      jobs.delete(this.id); if (this.el && jobOf.get(this.el) === this) jobOf.delete(this.el);
      this.pill.remove(); renderAllBtn();
    }
  }
  let allBtn = null;
  function renderAllBtn() {
    if (jobs.size >= 2 && !allBtn) {
      allBtn = document.createElement('button'); allBtn.className = 'all'; allBtn.textContent = '✕ Cancel all';
      keepFocus(allBtn);
      allBtn.addEventListener('click', () => jobs.forEach(j => j.cancel()));
    } else if (jobs.size < 2 && allBtn) { allBtn.remove(); allBtn = null; }
    if (allBtn) jobsBox.appendChild(allBtn);
  }

  // ================= overlay buttons: follow their target; position configurable / draggable =================
  let cur = null, curT = null, mx = B ? B.mx : -1, my = B ? B.my : -1, raf = 0, lastMove = B ? B.lastMove : 0, dragging = false;
  let lastPos = '', idleTimer = 0, stillFrames = 0, needsHit = false, toolWidths = null;
  const visRect = r => ({ left: Math.max(r.left, 0), top: Math.max(r.top, 0), right: Math.min(r.right, innerWidth), bottom: Math.min(r.bottom, innerHeight) });
  const inView = r => r.width > 60 && r.height > 60 && r.bottom > 40 && r.top < innerHeight - 40 && r.right > 0 && r.left < innerWidth;
  const onScreen = r => r.width > 6 && r.height > 6 && r.bottom > 0 && r.top < innerHeight && r.right > 0 && r.left < innerWidth;
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  function place(r) {
    // Read all geometry before writing styles. Only the copy label changes size
    // while hovering. Other widths are invalidated when the layout changes.
    if (!toolWidths) toolWidths = tools.map(el => el.offsetWidth);
    const fw = toolWidths.reduce((sum, width) => width ? sum + width + 4 : sum, 0);
    const mainWidth = btn.offsetWidth || 112;
    const bw = mainWidth + fw, bh = btn.offsetHeight || 27, m = 8;
    let x, y;
    if (inView(r)) {
      const v = visRect(r), own = S.btnSites && S.btnSites[HOST];
      if (own) { x = r.left + own.fx * r.width; y = r.top + own.fy * r.height; }
      else switch (S.btnPos) {
        case 'tr': x = v.right - bw - m; y = v.top + m; break;
        case 'bl': x = v.left + m; y = v.bottom - bh - m; break;
        case 'br': x = v.right - bw - m; y = v.bottom - bh - m; break;
        case 'tc': x = (v.left + v.right - bw) / 2; y = v.top + m; break;
        case 'c': x = (v.left + v.right - bw) / 2; y = (v.top + v.bottom - bh) / 2; break;
        case 'custom':
          if (S.btnCustom) { x = r.left + S.btnCustom.fx * r.width; y = r.top + S.btnCustom.fy * r.height; break; }
        // falls through
        default: x = v.left + m; y = v.top + m;
      }
      y += avoidY;
      x = clamp(x, Math.max(4, v.left), Math.min(innerWidth - bw - 4, Math.max(v.left, v.right - bw)));
      y = clamp(y, Math.max(4, v.top), Math.min(innerHeight - bh - 4, Math.max(v.top, v.bottom - bh)));
    } else if (curT && curT.type === 'rg' && onScreen(r)) {      // small text link: the button sits next to it
      x = clamp(r.right + 6, 4, innerWidth - bw - 4);
      y = clamp(r.top + r.height / 2 - bh / 2, 4, innerHeight - bh - 4);
    } else return false;
    x = clamp(x, 4, Math.max(4, innerWidth - bw - 4)); y = clamp(y, 4, Math.max(4, innerHeight - bh - 4));   // always inside the window, also beside a player at its edge
    const pos = Math.round(x) + ',' + Math.round(y) + ',' + bw;
    if (pos === lastPos) { stillFrames++; return true; }
    stillFrames = 0;
    lastPos = pos;
    btn.style.left = x + 'px'; btn.style.top = y + 'px';
    let left = x + mainWidth + 4;
    for (let i = 0; i < tools.length; i++) {
      if (!toolWidths[i]) continue;
      tools[i].style.left = left + 'px'; tools[i].style.top = y + 'px';
      left += toolWidths[i] + 4;
    }
    return true;
  }
  const within = r => mx >= r.left - 6 && mx <= r.right + 6 && my >= r.top - 6 && my <= r.bottom + 6;
  // how wide the player is: measured once for everything that asks within a moment, because measuring makes the page lay itself out
  let wide = { el: null, at: 0, full: 0, seen: 0 };
  function span() {
    const now = Date.now();
    if (wide.el !== cur || now - wide.at > 250) { const r = cur.getBoundingClientRect(), v = visRect(r); wide = { el: cur, at: now, full: r.width, seen: v.right - v.left }; }
    return wide;
  }
  // Dual: MP4 and GIF side by side · Compact: one button and the menu · Adaptive: Dual where there is room · Classic: the 4.0 row
  function styleNow() {
    const s = S.ctrlStyle;
    if (s === 'classic' || s === 'compact') return s;
    if (cur && span().seen < 170) return 'compact';   // three buttons would lie over the next clip
    if (s === 'adaptive' && cur) return span().full >= 300 ? 'dual' : 'compact';
    return 'dual';
  }
  // Side by side with room for one button only: that button still names the format, unless you chose a format for this site
  const named = style => style === 'dual' || (style === 'compact' && S.ctrlStyle !== 'compact' && !(F && F.captureForm('', S, HOST)));
  const paintOpacity = () => { const o = String(clamp(+S.btnOpacity || 100, 30, 100) / 100); [btn, alt, dotsBtn, fbtn, gbtn].forEach(e => e && e.style.setProperty('--o', o)); };
  function showTools(t) {
    const narrow = innerWidth < 360, style = t ? styleNow() : '';
    const want = new Set(!t ? [] : style === 'dual' ? [alt, dotsBtn] : style === 'compact' ? [dotsBtn]
      : t.type === 'video' ? tools.filter(el => el !== alt && el !== dotsBtn && !(narrow && (el === fbtn || el === gbtn))) : []);
    for (const el of tools) {
      const display = want.has(el) ? 'block' : 'none';
      if (el.style.display !== display) {
        el.style.display = display;
        toolWidths = null;
        lastPos = '';
      }
    }
  }
  // the row moves aside for the player's own controls instead of covering them
  let avoidY = 0;
  function avoid() {
    avoidY = 0;
    if (S.btnAvoid === false || !cur) return;
    const r = cur.getBoundingClientRect(); if (!inView(r)) return;
    const dir = parseFloat(btn.style.top) > r.top + r.height / 2 ? -1 : 1, h = (btn.offsetHeight || 32) + 6;
    if (cur.controls && dir < 0) avoidY = -Math.min(54, r.height / 4);
    for (let i = 0; i < 4; i++) {
      lastPos = ''; place(r);
      const x = parseFloat(btn.style.left), y = parseFloat(btn.style.top), w = btn.offsetWidth + (toolWidths || []).reduce((s, n) => s + (n ? n + 4 : 0), 0), hits = new Set();
      for (const fx of [0.04, 0.35, 0.65, 0.96]) for (const fy of [0.15, 0.85]) for (const e of document.elementsFromPoint(x + w * fx, y + (h - 6) * fy)) {
        if (e === cur) break;
        const c = e !== host && e.closest?.('button,[role="button"],[role="slider"],input,select');
        if (c) { const b = c.getBoundingClientRect(); if (b.width * b.height < r.width * r.height / 4) hits.add(c); }
      }
      if (!hits.size) return;
      avoidY += dir * h;
    }
    avoidY = 0; lastPos = '';                      // nowhere better: the chosen spot
  }
  // While a player is full screen only things inside it can be clicked, so our controls move into it and back out afterwards.
  // A bare <video> cannot hold anything: messages still show there and the keys work, buttons are left out.
  const BARE = /^(video|img|iframe|canvas|object|embed)$/;
  function fullEl() {
    let e = document.fullscreenElement, r; while (e && (r = e.shadowRoot) && r.fullscreenElement) e = r.fullscreenElement;
    return e || null;
  }
  const fullBare = () => { const e = fullEl(); return !!e && BARE.test(e.localName); };
  function followFullscreen() {
    if (!host || typeof host.showPopover !== 'function') return;
    try { if (host.hasAttribute('popover')) { host.hidePopover(); host.removeAttribute('popover'); } } catch (_) {}
    const e = fullEl(), home = e && !BARE.test(e.localName) ? e : document.documentElement;
    if (host.parentNode !== home) { try { home.appendChild(host); } catch (_) {} }
    if (!e) return;
    try { host.setAttribute('popover', 'manual'); host.showPopover(); } catch (_) {}
  }
  document.addEventListener('fullscreenchange', () => { hideBtn(true); followFullscreen(); });

  // ---- the ••• menu ----
  let menuOpen = false;
  const isRunning = () => !!(curT && runningJob(curT));
  function openMenu(byKey) {
    if (!curT) return;
    const t = curT, vid = t.type === 'video', items = [['Capture both', 'MP4 + GIF', () => start(t, false, { form: 'both' })]];
    if (t.type !== 'img') items.push(['Edit in Clip Studio', '', () => start(t, false, { mode: 'edit' })]);
    if (vid) items.push(['Copy this frame', 'picture', () => copyFrame(t.el)], null, ['Save to computer', '', () => globalThis.RCCapture.quick(t.el)],
      ['Choose quality or several', '', () => globalThis.RCCapture.open(t.el)], ['Record it', 'real time', () => start(t, true, { again: true })]);
    if (S.btnSites && S.btnSites[HOST]) items.push(null, ['Reset button position', 'this site', () => { const all = Object.assign({}, S.btnSites); delete all[HOST]; saveSites(all); toast('Buttons are back in their usual place', 2500); }]);
    menuEl.textContent = '';
    for (const it of items) {
      if (!it) { menuEl.appendChild(document.createElement('hr')); continue; }
      const b = document.createElement('button'), hint = document.createElement('i'); b.setAttribute('role', 'menuitem'); b.tabIndex = -1;
      b.append(it[0], hint); hint.textContent = it[1];
      b.addEventListener('click', e => { if (!e.isTrusted) return; e.stopPropagation(); closeMenu(); it[2](); });
      menuEl.appendChild(b);
    }
    menuOpen = true; menuEl.classList.add('on'); dotsBtn.setAttribute('aria-expanded', 'true');
    const a = dotsBtn.style.display === 'none' ? btn.getBoundingClientRect() : dotsBtn.getBoundingClientRect(), w = menuEl.offsetWidth, h = menuEl.offsetHeight;
    menuEl.style.left = clamp(a.left, 6, Math.max(6, innerWidth - w - 6)) + 'px';
    menuEl.style.top = (a.bottom + 6 + h > innerHeight && a.top - h - 6 > 0 ? a.top - h - 6 : clamp(a.bottom + 6, 6, Math.max(6, innerHeight - h - 6))) + 'px';
    if (byKey) { menuBack = deepActive(); menuEl.querySelector('button').focus(); }
    startLoop();
  }
  let menuBack = null;
  function closeMenu() {
    if (!menuOpen) return;
    menuOpen = false; menuEl.classList.remove('on'); dotsBtn.setAttribute('aria-expanded', 'false');
    if (menuBack && menuBack.isConnected) menuBack.focus?.(); menuBack = null;
  }
  window.addEventListener('keydown', e => {
    if (!menuOpen || !e.isTrusted) return;
    const list = [...menuEl.querySelectorAll('button')], i = list.indexOf(shadow.activeElement), go = n => list[(n + list.length) % list.length].focus();
    if (e.key === 'Escape') closeMenu();
    else if (e.key === 'ArrowDown' || (e.key === 'Tab' && !e.shiftKey)) go(i + 1);
    else if (e.key === 'ArrowUp' || (e.key === 'Tab' && e.shiftKey)) go(i < 0 ? list.length - 1 : i - 1);
    else if (e.key === 'Home') go(0); else if (e.key === 'End') go(list.length - 1);
    else { if (i >= 0) e.stopImmediatePropagation(); return; }
    e.preventDefault(); e.stopImmediatePropagation();
  }, true);
  document.addEventListener('pointerdown', e => { if (menuOpen && !e.composedPath().includes(host)) closeMenu(); }, true);
  function saveSites(all) {
    S.btnSites = all; lastPos = '';
    try { chrome.storage.local.set({ btnSites: all }).catch(() => {}); } catch (_) {}
  }
  function hideBtn(force) {
    if (dragging && !force) return;
    closeMenu();
    if (raf) cancelAnimationFrame(raf);
    if (idleTimer) clearTimeout(idleTimer);
    raf = idleTimer = stillFrames = 0;
    needsHit = false;
    if (!btn || btn.style.display === 'none') return;
    btn.style.display = 'none';
    showTools(false);
    lastPos = '';
    toolWidths = null;
  }
  function startLoop() {
    if (idleTimer) { clearTimeout(idleTimer); idleTimer = 0; }
    if (!raf && !dragging && !dead) raf = requestAnimationFrame(loop);
  }
  function loop() {
    raf = 0;
    if (dragging || dead) return;
    if (needsHit) { needsHit = false; updateTarget(); }
    if (!btn || btn.style.display === 'none') return;
    if (!cur?.isConnected) return hideBtn();
    const rect = cur.getBoundingClientRect();
    if (!place(rect) || !(menuOpen || within(rect) || within(btn.getBoundingClientRect()) ||
        tools.some((el,i) => toolWidths[i] && within(el.getBoundingClientRect())))) return hideBtn();
    // The mouse may rest here since before the video had played: what it is can only be told now.
    if (curT.type === 'video' && Date.now() - labelAt > 400) { labelAt = Date.now(); if (named(styleNow()) && isLoop(curT.el) !== labelLoop) setLabel(); }
    // CSS transforms can move a player even without pointer events. Follow
    // movement each frame, then check occasionally until the next mouse move.
    if (stillFrames < 5) startLoop();
    else idleTimer = setTimeout(startLoop, 125);
  }

  function wireButton() {
    let down = null;
    btn.addEventListener('mousedown', e => { e.preventDefault(); e.stopPropagation(); });   // don't steal the chat box's focus
    btn.addEventListener('pointerdown', e => {
      if (e.button !== 0) return;
      e.stopPropagation();
      down = { x: e.clientX, y: e.clientY, bx: parseFloat(btn.style.left), by: parseFloat(btn.style.top), id: e.pointerId };
    });
    btn.addEventListener('pointermove', e => {
      if (!down) return;
      const dx = e.clientX - down.x, dy = e.clientY - down.y;
      if (!dragging && Math.hypot(dx, dy) > 5) { dragging = true; btn.classList.add('drag'); showTools(false); try { btn.setPointerCapture(down.id); } catch (_) {} }
      if (dragging) { btn.style.left = (down.bx + dx) + 'px'; btn.style.top = (down.by + dy) + 'px'; lastPos = ''; }
    });
    btn.addEventListener('pointerup', e => {
      e.stopPropagation();
      if (dragging && cur) {
        const r = cur.getBoundingClientRect();
        const fx = clamp((parseFloat(btn.style.left) - r.left) / r.width, 0, 0.98), fy = clamp((parseFloat(btn.style.top) - r.top) / r.height, 0, 0.98);
        saveSites(Object.assign({}, S.btnSites, { [HOST]: { fx, fy } }));
        toast('Button position saved for ' + HOST.replace(/^www\./, ''), 6000, [{ label: 'Use on every site', fn: () => {
          S.btnPos = 'custom'; S.btnCustom = { fx, fy };
          try { chrome.storage.local.set({ btnPos: 'custom', btnCustom: S.btnCustom }).catch(() => {}); } catch (_) {}
          saveSites({}); toast('Buttons go there on every site now', 2500);
        } }, { label: 'Reset', fn: () => { const all = Object.assign({}, S.btnSites); delete all[HOST]; saveSites(all); } }]);
        btn.dataset.justDragged = '1'; setTimeout(() => { delete btn.dataset.justDragged; }, 50);
      }
      dragging = false; down = null; btn.classList.remove('drag'); showTools(curT); startLoop();
    });
    btn.addEventListener('pointercancel', () => {
      down = null; dragging = false; btn.classList.remove('drag'); hideBtn();
    });
    btn.addEventListener('mouseup', e => e.stopPropagation());
    btn.addEventListener('click', e => {
      e.preventDefault(); e.stopPropagation();
      if (btn.dataset.justDragged || !cur || !curT) return;
      if (e.shiftKey && !e.ctrlKey && !e.metaKey) return start(curT, false, { form: 'gif' });       // Shift+click: as a GIF
      const record = (e.ctrlKey || e.metaKey) && curT.type === 'video';                            // Ctrl+click: record
      start(curT, record, named(styleNow()) ? { form: btn.rcForm } : {});
    });
    alt.addEventListener('click', e => { e.preventDefault(); e.stopPropagation(); if (curT) start(curT, false, { form: alt.rcForm }); });
    dotsBtn.addEventListener('click', e => { e.preventDefault(); e.stopPropagation(); if (menuOpen) closeMenu(); else openMenu(!e.detail); });
    fbtn.addEventListener('click', e => { e.preventDefault(); e.stopPropagation(); if (curT && curT.type === 'video') copyFrame(curT.el); });
    gbtn.addEventListener('click', e => { e.preventDefault(); e.stopPropagation(); if (curT && curT.type === 'video') start(curT, false, { mode: 'edit' }); });
  }

  // ================= what can be copied =================
  const RG_PAGE = /(?:^|[/.])redgifs\.com\/(?:watch|ifr|i)\/([A-Za-z0-9]+)/i;
  const RG_MEDIA = /\/\/[a-z0-9.-]*redgifs\.com\/([A-Za-z0-9]+?)(?:-(?:mobile|silent|poster|large|small|sd|hd))?\.(?:mp4|jpe?g|webm|gif|webp|png)/i;
  const rgIdFrom = s => {
    if (!s) return null;
    const m = String(s).match(RG_PAGE) || String(s).match(RG_MEDIA) || String(s).match(/gifdeliverynetwork\.com\/([A-Za-z]+)/i);
    return m ? m[1].toLowerCase() : null;
  };
  const GIFISH = /redgifs\.com|gifdeliverynetwork|tweet_video|giphy\.com|tenor\.com|\.gifv?(\?|#|$)|\.gif\?|\/\/i\.imgur\.com\//i;
  const urlsOf = el => [el.currentSrc, el.src, el.poster, ...(el.querySelectorAll ? [...el.querySelectorAll('source')].map(s => s.src) : [])].filter(Boolean);
  const mediaUrlsOf = el => [el.currentSrc, el.src, ...(el.querySelectorAll ? [...el.querySelectorAll('source')].map(s => s.src) : [])].filter(Boolean);
  function closestDeep(el, sel) {
    let n = el;
    while (n) {
      const hit = n.closest && n.closest(sel);
      if (hit) return hit;
      const root = n.getRootNode && n.getRootNode();
      n = root && root.host ? root.host : null;
    }
    return null;
  }
  const isGifSource = el => {
    if (SITE === 'redgifs') return true;
    if (urlsOf(el).some(u => GIFISH.test(u))) return true;
    const post = closestDeep(el, 'shreddit-post');
    return !!(post && GIFISH.test(post.getAttribute('content-href') || ''));
  };
  // A repeating clip with no sound track is a GIF stored as MP4. Muted or short is not enough: the browser must have played
  // pictures of it without decoding a single byte of sound (it counts them for muted videos too).
  const silentLoop = el => !!el && el.tagName === 'VIDEO' && el.loop && !el.controls && el.duration > 0 && el.duration <= 60 && el.webkitAudioDecodedByteCount === 0 && el.webkitVideoDecodedByteCount > 0 && el.currentTime > .1;
  const loops = new WeakMap();                     // player -> the source found to be such a loop (it may pause or start over)
  const isLoop = el => { const src = el.currentSrc; if (el.webkitAudioDecodedByteCount > 0) { loops.delete(el); return false; } if (silentLoop(el)) loops.set(el, src); return !!src && loops.get(el) === src; };
  const isGifImg = el => el.tagName === 'IMG' && /\.gif(\?|#|$)|^data:image\/gif/i.test(el.currentSrc || el.src || '');
  function videoInShadow(h, x, y, depth) {
    const sr = h.shadowRoot;
    if (!sr || depth > 5) return null;
    let hits = [];
    try { hits = sr.elementsFromPoint ? sr.elementsFromPoint(x, y) : []; } catch (_) {}
    for (const n of hits) {
      if (n.tagName === 'VIDEO' && sr.contains(n)) return n;
      if (n !== h && n.shadowRoot && sr.contains(n)) { const v = videoInShadow(n, x, y, depth + 1); if (v) return v; }
    }
    for (const v of sr.querySelectorAll('video')) { const r = v.getBoundingClientRect(); if (x >= r.left && x <= r.right && y >= r.top && y <= r.bottom) return v; }
    return null;
  }
  // several players under the mouse (feeds stack the preloaded next reels, sometimes see-through): the one you see
  // playing wins over a hidden or waiting one, instead of whichever happened to be first
  const seen = v => { try { const cs = getComputedStyle(v); return cs.visibility !== 'hidden' && cs.display !== 'none' && +cs.opacity > 0.05; } catch (_) { return true; } };
  const vidScore = v => (seen(v) ? 4 : 0) + (!v.paused && !v.ended ? 2 : 0) + (v.readyState >= 2 ? 1 : 0);
  function mediaAt(els, x, y) {
    const vids = els.slice(0, 25).filter(e => e.tagName === 'VIDEO');
    if (vids.length > 1) { const best = vids.reduce((a, b) => (vidScore(b) > vidScore(a) ? b : a)); return { el: best, type: 'video' }; }
    for (const el of els) {
      if (el === host) continue;
      if (el.tagName === 'VIDEO') return { el, type: 'video' };
      if (isGifImg(el)) return { el, type: 'img' };
      if (el.shadowRoot) { const v = videoInShadow(el, x, y, 0); if (v) return { el: v, type: 'video' }; }
    }
    return null;
  }
  const tcoText = new WeakMap();
  const big = r => r.width >= 80 && r.height >= 60;
  function rgAt(els) {
    for (const el of els.slice(0, 15)) {
      if (el === host) continue;
      if (el === document.body || el === document.documentElement) break;
      if (el.tagName === 'IFRAME') { const id = rgIdFrom(el.src); if (id) return { el, type: 'rg', rg: { id } }; continue; }
      const link = el.closest('a[href]');
      if (link) {
        const id = rgIdFrom(link.href);
        if (id) return { el: el.tagName === 'IMG' && big(el.getBoundingClientRect()) ? el : link, type: 'rg', rg: { id } };
        if (/^https?:\/\/t\.co\//i.test(link.href)) {
          const card = link.closest('[data-testid="card.wrapper"]');
          let txt = tcoText.get(link);
          if (txt === undefined) { txt = (card ? card.innerText : '') + ' ' + (link.textContent || ''); tcoText.set(link, txt); }
          if (/redgifs\.com|gifdeliverynetwork/i.test(txt)) {
            const shown = link.textContent || '';
            return { el: card || link, type: 'rg', rg: { id: /…/.test(shown) ? null : rgIdFrom(shown), url: link.href } };
          }
        }
      }
      const post = el.closest('shreddit-post,[data-url].thing');
      if (post) {
        const id = rgIdFrom(post.getAttribute('content-href') || post.getAttribute('data-url'));
        if (!id) continue;
        const media = el.tagName === 'IMG' || el.tagName === 'IFRAME' ? el
          : el.closest('[slot="post-media-container"],shreddit-embed,shreddit-aspect-ratio,.media-preview,.expando');
        if (media && post.contains(media)) return { el: media, type: 'rg', rg: { id } };
        return null;
      }
    }
    return null;
  }
  const targetAt = (x, y) => { const els = document.elementsFromPoint(x, y); return { els, t: mediaAt(els, x, y) || rgAt(els) }; };
  // the video taking up most of the middle of the screen (Reels / Shorts feeds)
  function centeredVideo() {
    const vids = [...document.querySelectorAll('video')];
    let n = 0;
    for (const el of document.querySelectorAll('*')) { if (++n > 4000) break; if (el.shadowRoot) vids.push(...el.shadowRoot.querySelectorAll('video')); }
    let best = null, score = 0;
    const cx = innerWidth / 2, cy = innerHeight / 2;
    for (const v of vids) {
      const r = v.getBoundingClientRect(), vr = visRect(r);
      const w = vr.right - vr.left, h = vr.bottom - vr.top;
      if (w < 100 || h < 80) continue;
      const d = Math.hypot((vr.left + vr.right) / 2 - cx, (vr.top + vr.bottom) / 2 - cy);
      const s = w * h / (1 + d / 200) * (seen(v) ? 1 : 0.05) * (!v.paused && !v.ended ? 1.5 : 1);
      if (s > score) { score = s; best = v; }
    }
    return best && { el: best, type: 'video' };
  }

  // ---- fingerprint (to spot a clip you already copied) and the original post's link ----
  // Addresses change their signatures and expiry times all the time, so those are left out of a clip's identity. Everything else in
  // the query can say which clip it is: /video.php?id=1 and ?id=2 are two clips, and so are ?episode=1 and ?episode=2.
  const WHICH = /^(?:id|v|vid|videoid|video|mediaid|media|assetid|asset|clipid|clip|fileid|file|filename|name|src|url|path|attachmentid)$/i;
  const VOLATILE = /^(?:x(?:amz|goog|oss|cos|ms|bz|obs|tos).*|aws.*|googleaccessid|keypairid|policy|sig.*|sign.*|s|sg|h|hm|hmac|mac|md5|.*token|tok|tk|auth.*|access.*|sess.*|sid|jwt|hdn.*|exp.*|e|ttl|valid.*|until|t|ts|.*time(?:stamp)?|date|now|cb|cache.*|bust|rnd|rand.*|nonce|nc.*|r|range|byte.*|start|end|begin|offset|pos|dl|download|disposition|response.*|ref.*|utm.*|fbclid|gclid|si|feature|autoplay|muted?|loop|controls|ip.*|ua|host|cdn.*|edge.*|region|rate|speed|limit|burst|st|se|sp|sv|sr|spr|sk.*|oh|oe|ccb|efg|vs|vabr|strext|tag|bitrate|br|q|quality|res.*|width|height|w|fmt|format|codec.*|mime.*|type|lang.*|locale|version|ver|cv|client.*|device.*|platform|app.*)$/i;
  const CDN = /(?:^|\.)(?:fbcdn\.net|cdninstagram\.com|twimg\.com|redd\.it|redditmedia\.com|googlevideo\.com|giphy\.com|tenor\.(?:com|co)|tiktokcdn[\w-]*\.com|tiktok\.com|akamaized\.net|cloudfront\.net|pinimg\.com|telegram\.org)$/i;   // here the path names the clip
  const tells = (k, v, cdn) => { k = k.replace(/[_-]/g, ''); return !!v && (WHICH.test(k) || (!cdn && v.length <= 64 && !VOLATILE.test(k) && !/^1[6-9]\d{8}(?:\d{3})?$/.test(v))); };
  const clipAddr = u => { const a = stripQ(u); try { const x = new URL(u, location.href), cdn = CDN.test(x.hostname), q = [...x.searchParams].filter(([k, v]) => tells(k, v, cdn)).map(([k, v]) => k + '=' + v).sort(); return q.length ? a + '?' + q.join('&') : a; } catch (_) { return a; } };
  const stripQ = u => { try { const x = new URL(u, location.href); return x.origin + x.pathname; } catch (_) { return String(u); } };
  function hotplotEpisode(el) {
    if (SITE !== 'hotplot' || !TOP || !el || el.tagName !== 'VIDEO') return '';
    const match = location.pathname.match(/^\/(?:[a-z]{2}(?:-[a-z]{2})?\/)?watch\/([a-z0-9-]+)\/?$/i);
    return match && document.querySelectorAll('video').length === 1 ? match[1] : '';
  }
  function rawKey(t) {
    if (t.type === 'rg') return 'rg:' + (t.rg.id || t.rg.url);
    const el = t.el;
    if (t.type === 'img') return 'img:' + clipAddr(el.currentSrc || el.src);
    const episode = hotplotEpisode(el);
    if (episode) return 'hotplot:' + episode;
    const rg = rgIdOfPlayer(el);
    if (rg) return 'rg:' + rg;
    const http = mediaUrlsOf(el).find(u => /^https?:/.test(u));
    if (http) return 'v:' + clipAddr(http);
    const post = closestDeep(el, 'shreddit-post');
    if (post && (post.getAttribute('permalink') || post.getAttribute('content-href'))) return 'post:' + (post.getAttribute('permalink') || post.getAttribute('content-href'));
    const dur = isFinite(el.duration) ? Math.round(el.duration) : 0;
    const ig = metaPost(el);
    if (ig) return 'ig:' + ig + ':' + dur + (el.poster ? ':' + stripQ(el.poster) : '');   // (cover: carousel posts hold several videos)
    const tw = closestDeep(el, 'article'), st = tw && tw.querySelector('a[href*="/status/"]');
    if (st) return 'tw:' + stripQ(st.href) + ':' + dur;
    // nothing names this clip: the player's own stream address keeps it apart from the other clips of the page
    // (page + length + position alone matched a DIFFERENT reel of a feed that reuses its players → "Already copied")
    const own = /^blob:/.test(el.currentSrc || el.src || '') ? ':' + (el.currentSrc || el.src) : '';
    return 'pg:' + location.origin + location.pathname + location.search + ':' + dur + ':' + [...document.querySelectorAll('video')].indexOf(el) + own;
  }
  // Instagram / Facebook: the link of the post or reel this player belongs to (its own block of the page, not the feed)
  const POST_LINK = /\/(?:p|reels?|tv)\/([A-Za-z0-9_-]{5,})|\/(?:videos|watch\/?\?v=|reel)\/?(\d{6,})/;
  // asked on every hover frame: looked up at most once a second — but never kept across a new stream in the same
  // player (Instagram reuses players while you scroll: a stale post here made a new reel look "already copied")
  const postCache = new WeakMap();
  let freshPost = false;                          // a copy is starting: look the post up now, whatever the cache says
  function metaPost(el) {
    if (SITE !== 'ig' && SITE !== 'fb') return '';
    const c = postCache.get(el), src = el.currentSrc || el.src || '';
    if (c && !freshPost && c.src === src && Date.now() - c.at < 1000) return c.v;
    const v = findPost(el);
    postCache.set(el, { v, at: Date.now(), src });
    return v;
  }
  function findPost(el) {
    // nearest block around the player that holds a post link — stopping before a block with another video, or a
    // big one (a chat's whole message list): searching thousands of links froze the page while hovering (2.12.4)
    let n = el.parentElement;
    for (let i = 0; n && n !== document.body && i < 12; i++, n = n.parentElement) {
      if (n.getElementsByTagName('video').length > 1) break;
      const links = n.getElementsByTagName('a');
      if (links.length > 80) break;
      let any = null;
      for (const a of links) {
        if (!POST_LINK.test(a.href)) continue;
        if (a.getElementsByTagName('time').length) { any = a; break; }       // the post's date link
        if (!any) any = a;
      }
      if (any) { const m = any.href.match(POST_LINK); return m[1] || m[2]; }
    }
    // a reel / post page of its own (the address names it), and this is the clip in the middle of the screen
    const m = location.pathname.match(/^\/(?:p|reels?|tv)\/([A-Za-z0-9_-]{5,})/) || (location.pathname + location.search).match(POST_LINK);
    if (m) { const c = centeredVideo(); if (c && c.el === el) return m[1] || m[2]; }
    return '';
  }
  const hashes = new Map();
  function fnv(s) { let h = 2166136261; for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619); return (h >>> 0).toString(16); }
  const freshKey = t => { freshPost = true; try { return rawKey(t); } finally { freshPost = false; } };
  const keyOfTarget = (t, fresh) => keyOfRaw(fresh ? freshKey(t) : rawKey(t));
  // What was clicked, as it was at the click. Feeds reuse their players: a capture must never follow one to its next video.
  const MOVED = 'the player moved on to another video';
  const addrOf = el => (el && (el.currentSrc || el.src)) || '';
  const pinOf = t => ({ raw: rawKey(t), fresh: freshKey(t), addr: addrOf(t.el), urls: t.type === 'video' ? playingUrls(t.el) : [], duration: t.type === 'video' ? t.el.duration : NaN });
  const movedOn = (t, pin) => !!pin && t.type !== 'rg' && rawKey(t) !== pin.raw && (addrOf(t.el) !== pin.addr || Math.abs(t.el.duration - pin.duration) > .5);
  async function keyOfRaw(raw) {
    if (hashes.has(raw)) return hashes.get(raw);
    const h = 'k2|' + raw;                       // k2: copies made before 2.6.2 may be broken — not reused as "already copied"
    let k;
    try {
      const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(h));
      k = [...new Uint8Array(d).slice(0, 12)].map(b => b.toString(16).padStart(2, '0')).join('');
    } catch (_) { k = 'f' + fnv(h) + fnv(h.split('').reverse().join('')); }
    hashes.set(raw, k); if (hashes.size > 500) hashes.delete(hashes.keys().next().value);
    return k;
  }
  function sourceOf(t, rgId) {
    if (hotplotEpisode(t.el)) return location.origin + location.pathname;
    if (rgId || (t.type === 'rg' && t.rg.id)) return 'https://www.redgifs.com/watch/' + (rgId || t.rg.id);
    if (t.type === 'rg' && t.rg.url) return t.rg.url;
    const post = closestDeep(t.el, 'shreddit-post');
    const pl = post && post.getAttribute('permalink');
    if (pl) { const u = new URL(pl, 'https://www.reddit.com'); if (/^https?:$/.test(u.protocol)) return u.href; }
    const ig = t.type === 'video' && metaPost(t.el);
    if (ig) return SITE === 'ig' ? 'https://www.instagram.com/reel/' + ig + '/' : location.origin + location.pathname;
    const tw = closestDeep(t.el, 'article'), st = tw && tw.querySelector('a[href*="/status/"]');
    if (st) return stripQ(st.href);
    return TOP ? location.href : (document.referrer && SITE !== 'redgifs' ? document.referrer : location.href);
  }

  function applyLabel(text, title, done = false) {
    if (btn.textContent !== text) btn.textContent = text;
    if (btn.title !== title) btn.title = title;
    btn.classList.toggle('done', done);
  }
  const setLabel = () => {
    if (!curT || dragging || !btn) return;
    const j = runningJob(curT), style = styleNow();
    if (named(style)) return dualLabels(j);
    if (btn.rcForm) { btn.rcForm = ''; ['f-mp4', 'f-gif', 'run'].forEach(c => btn.classList.toggle(c, false)); }
    const pref = F ? F.captureForm('', S, HOST) : '';
    if (j) return applyLabel(j.text + ' · ✕', 'Click to cancel this copy');
    const raw = rawKey(curT), k = hashes.get(raw);
    if (k && known.has(k)) return applyLabel('✓ Copied', 'Already in Reel Catcher — click to select it for pasting', true);
    if (!k) keyOfTarget(curT).then(() => { if (curT && rawKey(curT) === raw) setLabel(); }).catch(() => {});
    const isGif = curT.type !== 'video' || isGifSource(curT.el);
    const dt = curT.type === 'video' && dots.get(curT.el), dot = dt && dt.s && DOT[dt.s];
    applyLabel((pref ? { gif: 'Copy GIF', mp4: 'Copy MP4', both: 'Copy MP4 + GIF' }[pref] : isGif ? 'Copy GIF' : 'Copy video') + (dt && dt.s === 'partial' ? ' · ' + dt.pct + '%' : ''),
      (dot ? dot[1] + '\n' : '') + 'Click to copy · Shift+click: copy as a GIF · Ctrl+click: record in real time · drag: move this button');
    const color = dot ? dot[0] : '#bba2ff';
    if (btn.style.getPropertyValue('--dot') !== color) btn.style.setProperty('--dot', color);
    if (curT.type === 'video') refreshDot(curT);
  };

  // MP4 and GIF side by side: each shows whether that exact format is saved, and its own progress
  function dualLabels(j) {
    const pic = curT.type === 'img', gifLike = pic || curT.type !== 'video' || isGifSource(curT.el) || (labelLoop = isLoop(curT.el)), first = pic ? 'gif' : 'mp4';
    const raw = rawKey(curT), k = hashes.get(raw);
    if (!k) keyOfTarget(curT).then(() => { if (curT && rawKey(curT) === raw) setLabel(); }).catch(() => {});
    const dt = curT.type === 'video' && dots.get(curT.el), dot = dt && dt.s && DOT[dt.s], before = btn.textContent + alt.textContent;
    [[btn, first], [alt, first === 'gif' ? 'mp4' : 'gif']].forEach(([el, form]) => {
      const busy = j && (j.form === form || j.form === 'both' || (!j.form && el === btn)), have = haveForm(k, form), name = form === 'gif' ? 'GIF' : gifLike ? 'MP4' : 'Video';
      const queued = j && j.also && j.also.has(form);
      const text = busy ? name + ' ' + Math.round(clamp(j.pct || 0, 0, 1) * 100) + '% ✕' : queued ? name + ' next' : (have ? '✓ ' : '↓ ') + name;
      if (el.textContent !== text) el.textContent = text;
      const title = busy ? 'Click to cancel' : queued ? 'Made as soon as this capture ends' : have ? (form === 'gif' ? 'The GIF is saved. Click to select it for pasting' : 'The MP4 is saved. Click to select it for pasting')
        : pic && form === 'mp4' ? 'Save this GIF and convert it to MP4' : (el === btn && dot ? dot[1] + '\n' : '') + (form === 'gif' ? 'Save as a real GIF file' : gifLike ? 'Save this silent loop as MP4' : 'Save the video as MP4' + (curT.el.webkitAudioDecodedByteCount > 0 ? ', with its sound' : '')) + ' (this time only)';
      if (el.title !== title || el.rcName !== name) { el.rcName = name; el.title = title; el.setAttribute('aria-label', (have ? 'Saved ' : 'Save as ') + name + (busy ? ', click to cancel' : '')); }
      if (el.rcForm !== form) { el.rcForm = form; el.classList.toggle('f-mp4', form === 'mp4'); el.classList.toggle('f-gif', form === 'gif'); }
      el.classList.toggle('run', !!busy); el.classList.toggle('done', have && !busy);
      if (busy) el.style.setProperty('--p', Math.round(clamp(j.pct || 0, 0, 1) * 100) + '%');
    });
    if (before !== btn.textContent + alt.textContent) { toolWidths = null; lastPos = ''; }
    if (curT.type === 'video') refreshDot(curT);
  }

  let warmT = 0, labelAt = 0, labelSource = '', labelLoop = false;
  function hitTest() {
    if (!loaded) { moved = true; return; }
    if (needsHit || dragging || dead || btnMode() === 'never') return;
    needsHit = true;
    startLoop();
  }
  function updateTarget() {
    const els = document.elementsFromPoint(mx, my);
    if (els[0] === host) return;
    const t = mediaAt(els,mx,my) || rgAt(els);
    if (!t) { cur = curT = altOn = null; return hideBtn(); }
    const changed = t.el !== cur || t.type !== curT?.type;
    if (changed) { lastPos = ''; if (altOn && altOn !== t.el) altOn = null; }
    cur = t.el; curT = t;
    const mode = btnMode();
    if (mode === 'never' || (document.fullscreenElement && fullBare()) || (mode === 'alt' && !altHeld && altOn !== t.el)) return hideBtn();
    if (mode === 'alt') altOn = t.el;
    if (!host?.isConnected) ui();
    const now = Date.now(), source = t.el.currentSrc || t.el.src || t.rg?.id || '';
    const showing = btn.style.display !== 'block';
    if (showing || changed || source !== labelSource || now - labelAt >= 200) {
      labelAt = now; labelSource = source;
      setLabel();
    }
    if (now - warmT > 60000) { warmT = now; send({ type: 'warm' }).catch(() => {}); }
    if (showing) { btn.style.display = 'block'; lastPos = ''; }
    if (showing || changed) { showTools(t); avoid(); }
  }
  // "Show the copy button: only while holding Alt" — Alt held over a video brings the buttons up; they stay until the mouse leaves it
  // (letting go of Alt alone can move focus to the browser's menu button on Windows: that blur doesn't hide them)
  let altHeld = false, altOn = null, altUpAt = 0;
  window.addEventListener('keydown', e => { if (e.key === 'Alt' && !altHeld) { altHeld = true; if (btnMode() === 'alt' && mx >= 0) hitTest(); } }, true);
  window.addEventListener('keyup', e => {
    if (e.key !== 'Alt') return;
    altHeld = false; altUpAt = Date.now();
    if (btnMode() === 'alt' && altOn) e.preventDefault();
  }, true);
  window.addEventListener('blur', () => { altHeld = false; });
  document.addEventListener('mousemove', e => { mx = e.clientX; my = e.clientY; lastMove = Date.now(); if (e.altKey !== altHeld) altHeld = e.altKey; hitTest(); }, { passive: true });
  ['scroll', 'wheel', 'touchmove', 'resize'].forEach(t => window.addEventListener(t, () => hideBtn(), { capture: true, passive: true }));
  window.addEventListener('blur', e => { if (e.target === window && !(altOn && Date.now() - altUpAt < 800)) hideBtn(); });     // the window itself, not a text box
  window.addEventListener('keydown', e => { if (/^(Arrow|Page|Home|End| |Space)/.test(e.key) && !picker.open) hideBtn(); }, { capture: true, passive: true });
  document.documentElement.addEventListener('mouseleave', () => hideBtn(), { passive: true });
  document.addEventListener('visibilitychange', () => hideBtn());

  // ================= moving bytes between this page and the extension =================
  const toB64 = b => new Promise((res, rej) => {
    const f = new FileReader();
    f.onload = () => res(String(f.result).split(',')[1] || '');
    f.onerror = () => rej(f.error);
    f.readAsDataURL(b);
  });
  const fromB64 = str => {
    const bin = atob(str), u = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
    return u;
  };
  async function pullBig(bigId, size, job, onp) {
    const out = new Uint8Array(size), offs = [];
    for (let off = 0; off < size; off += PCH) offs.push(off);
    let got = 0;
    const lane = async () => {                    // 3 pieces in flight: encoding there and decoding here overlap
      while (offs.length) {
        const off = offs.shift();
        if (job) job.check();
        const r = await send({ type: 'pull', big: bigId, off, len: PCH });
        if (!r || !r.ok) throw new Error((r && r.reason) || 'transfer failed');
        out.set(fromB64(r.data), off);
        got += PCH;
        if (onp) onp(Math.min(1, got / size));
      }
    };
    try { await Promise.all([lane(), lane(), lane()]); }
    finally { send({ type: 'drop', big: bigId }).catch(() => {}); }
    return out;
  }
  async function upload(blob, job, onp) {
    if (blob.size > MAX_FILE) throw new Error('this file is ' + Math.round(blob.size / 1048576) + ' MB — the limit is ' + MAX_FILE / 1048576 + ' MB');
    const up = 'u' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
    const offs = [0]; for (let off = PCH; off < blob.size; off += PCH) offs.push(off);
    let sent = 0;
    const lane = async () => {                    // 3 pieces in flight, each tagged with its place in the file
      while (offs.length) {
        const off = offs.shift();
        if (job) job.check();
        const r = await send({ type: 'putChunk', up, off, data: await toB64(blob.slice(off, off + PCH)) });
        if (!r || !r.ok) throw new Error((r && r.reason) || 'could not hand the file to the extension');
        sent += PCH;
        if (onp) onp(Math.min(1, sent / Math.max(1, blob.size)));
      }
    };
    await Promise.all([lane(), lane(), lane()]);
    return up;
  }

  // muxing helpers (only loaded when something is copied; the heavy conversion runs inside the extension)
  let libP = null;
  function ensureLib() {
    if (globalThis.__vcpCombine) return Promise.resolve();
    if (!libP) libP = send({ type: 'loadLib' }).then(r => {
      if (!globalThis.__vcpCombine) { libP = null; throw new Error((r && r.reason) || 'could not load the helper — reload this tab'); }
    }, e => { libP = null; throw new Error('could not load the helper (' + (e && e.message || e) + ')'); });
    return libP;
  }

  const resLog = B ? B.resLog.slice() : [], resKeys = new Map();
  const keyOfUrl = u => { try { const x = new URL(u); return x.origin + x.pathname; } catch (_) { return ''; } };
  const MEDIA_URL = /[?&](bytestart|range)=|videoplayback|\.(mp4|m4s|m4v|m4a|webm|ts|aac)(\?|#|$)/i;
  const M3U8 = /\.m3u8(\?|#|$)/i, MPD = /\.mpd(\?|#|$)/i;
  const mpdLog = B && B.mpdLog ? B.mpdLog.slice() : [];
  const noteRes = (u, log) => {                   // only media addresses are of any use: skip everything else cheaply
    if (MPD.test(u)) { if (!mpdLog.includes(u)) { mpdLog.push(u); if (mpdLog.length > 30) mpdLog.shift(); } return; }
    const pl = M3U8.test(u);
    if (!pl && !MEDIA_URL.test(u)) return;
    const k = keyOfUrl(u); if (!k) return;
    resKeys.set(k, 1); if (resKeys.size > 3000) resKeys.delete(resKeys.keys().next().value);
    if (pl && log && !resLog.includes(u)) { resLog.push(u); if (resLog.length > 200) resLog.shift(); }
  };
  if (B) B.resUrls.forEach(u => noteRes(u, false));
  try {
    new PerformanceObserver(list => { for (const e of list.getEntries()) noteRes(e.name, true); }).observe({ type: 'resource', buffered: true });
  } catch (_) {}

  // ---- transfer frame: clip files travel as Blobs through a hidden frame of the extension's own origin ----
  // (falls back to the older piece-by-piece transfer when a page blocks the frame)
  const EXT_ORIGIN = (() => { try { return chrome.runtime.getURL('').replace(/\/$/, ''); } catch (_) { return ''; } })();
  let brP = null, brFrame = null, brOffUntil = 0;
  function bridgeOff(ms = 10 * 60000) { brOffUntil = Date.now() + ms; brP = null; try { if (brFrame) brFrame.remove(); } catch (_) {} brFrame = null; }
  function bridge() {
    if (dead || !EXT_ORIGIN || Date.now() < brOffUntil) return Promise.resolve(null);
    if (brP && brFrame && !brFrame.isConnected) { brP = null; brFrame = null; }      // the page threw our frame away
    if (brP) return brP;
    brP = new Promise(async resolve => {
      let settled = false, to = 0;
      const fail = () => { clearTimeout(to); if (settled) return; settled = true; bridgeOff(); resolve(null); };
      try {
        const r = await send({ type: 'bridgeOpen' });
        if (!r || !r.nonce) return fail();
        ui();
        const fr = brFrame = document.createElement('iframe');
        fr.setAttribute('aria-hidden', 'true'); fr.tabIndex = -1;
        fr.style.cssText = 'position:fixed;left:0;top:0;width:0;height:0;border:0;visibility:hidden';
        to = setTimeout(fail, 3000);
        fr.addEventListener('load', () => {
          try {
            const ch = new MessageChannel(), calls = new Map(); let n = 0;
            const call = (m, ms) => new Promise((res, rej) => {
              const id = ++n; calls.set(id, { res, rej });
              setTimeout(() => { if (calls.delete(id)) rej(new Error('transfer timed out')); }, ms);
              ch.port1.postMessage(Object.assign({ id }, m));
            });
            const api = { get: ref => call({ op: 'get', store: ref.store, key: ref.key }, 10000).then(d => d.blob),
                          put: (key, blob) => call({ op: 'put', key, blob }, 120000) };
            ch.port1.onmessage = ev => {
              const d = ev.data || {};
              if (d.ready === true) { clearTimeout(to); if (!settled) { settled = true; resolve(api); } return; }
              if (d.ready === false) return fail();
              const c = calls.get(d.id); if (!c) return;
              calls.delete(d.id);
              if (d.ok) c.res(d); else c.rej(new Error(d.reason || 'transfer failed'));
            };
            fr.contentWindow.postMessage({ vcp: 'bridge', nonce: r.nonce }, EXT_ORIGIN, [ch.port2]);
          } catch (_) { fail(); }
        }, { once: true });
        fr.src = chrome.runtime.getURL('bridge.html');
        shadow.appendChild(fr);
      } catch (_) { fail(); }
    });
    return brP;
  }
  // the bytes of a clip the extension answered with: straight from the library, else in pieces
  async function takeBlob(r, mime, job) {
    if (r.ref) {
      const br = await bridge();
      if (br) {
        try {
          const b = await br.get(r.ref);
          if (b && b.size === r.size) {
            if (r.big) send({ type: 'drop', big: r.big }).catch(() => {});
            return { blob: b.type === mime ? b : b.slice(0, b.size, mime), how: 'direct' };
          }
        } catch (_) { bridgeOff(); }
      }
    }
    return { blob: new Blob([await pullBig(r.big, r.size, job)], { type: mime }), how: 'pieces' };
  }

  async function bgBytes(url, range, job, media) {
    try {
      const r = await send({ type: 'fetchUrl', url, range, media, job: job && job.id });
      if (!r || !r.ok) return null;
      if (r.partial && job) job.cut = true;
      if (r.data !== undefined) return fromB64(r.data);
      return await pullBig(r.big, r.size, job);
    } catch (e) { if (isCancel(e) || e.message === DEAD) throw e; return null; }
  }
  // Read direct exports incrementally to enforce the memory ceiling even if there
  // is no Content-Length. Progress redraws are throttled independently of reads.
  async function readExport(response, job) {
    const size = Number(response.headers.get('content-length'));
    const stream = response.body.getReader(), parts = [];
    let received = 0, next = 0;
    for (;;) {
      const {done,value} = await stream.read();
      if (done) break;
      received += value.byteLength;
      if (received > MAX_FILE || size > MAX_FILE) {
        await stream.cancel().catch(() => {});
        throw new RangeError('Video exceeds the 200 MiB capture limit.');
      }
      parts.push(value);
      if (Date.now() >= next) {
        next = Date.now() + 180;
        job.set('Reading ' + (received / 1e6).toFixed(1) + ' MB', size > 0 ? Math.min(.96,received / size) : .05);
      }
    }
    const result = new Uint8Array(received);
    let offset = 0;
    for (const part of parts) { result.set(part, offset); offset += part.length; }
    return result;
  }
  async function fetchBytes(url, range, job, exporting = false) {
    if (job) job.check();
    try {
      const r = await fetch(url, { signal: job && job.signal, headers: range ? { Range: 'bytes=' + range.off + '-' + (range.off + range.len - 1) } : {} });
      if (r.ok || r.status === 206) {
        if (exporting && r.body) return await readExport(r,job);
        const u8 = new Uint8Array(await r.arrayBuffer()); if (!range) return u8;
        if (r.status === 200) { const p = u8.subarray(range.off, range.off + range.len); if (p.length) return p; }
        else { const cr = /^bytes (\d+)-(\d+)\/(\d+|\*)$/.exec(r.headers.get('content-range') || ''); if (u8.length === range.len && (!cr || +cr[1] === range.off) || cr && +cr[1] === range.off && u8.length === +cr[3] - range.off) return u8; }
        // not the part that was asked for: let the background fetch it, which checks it too
      }
    } catch (e) { if (job && job.cancelled) throw cancelErr(); if (e instanceof RangeError) throw e; }
    return bgBytes(url, range, job);
  }
  // a public page never gets anything from a device of the home network
  const atHome = h => /^(?:localhost|.*\.(?:local|lan|home|internal)|127\..*|10\..*|192\.168\..*|172\.(?:1[6-9]|2\d|3[01])\..*|169\.254\..*|\[(?:::1|f[cde][0-9a-f]{2}:.*)\]|[^.]+)$/i.test(h || '');
  hookOn(async d => {
    if (d.vcp !== 'bgfetch') return;
    const okUrl = jobs.size > 0 && /^https?:/i.test(d.url) && MEDIA_URL.test(d.url) && resKeys.has(keyOfUrl(d.url)) && (atHome(location.hostname) || !atHome(new URL(d.url).hostname));
    const b = okUrl ? await bgBytes(d.url, null, null, true).catch(() => null) : null;   // media files only, whatever the page asks for
    hookSend({ vcp: 'bgres', id: d.id, ok: !!b, buf: b ? b.buffer : null }, b ? [b.buffer] : []);
  });

  const looksLikeVideo = u => u && u.length > 12 && (
    String.fromCharCode(u[4], u[5], u[6], u[7]).match(/^(ftyp|styp|moov|mdat|free|wide)$/) ||
    (u[0] === 0x1A && u[1] === 0x45 && u[2] === 0xDF && u[3] === 0xA3) || u[0] === 0x47 && u[1] !== 0x49);
  const isGifBytes = b => b && b.length > 6 && b[0] === 0x47 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x38;
  const imageType = b => {                       // animated pictures that chats often refuse → turned into GIFs
    if (isGifBytes(b)) return 'image/gif';
    if (b && b.length > 12 && b[0] === 0x52 && b[1] === 0x49 && b[8] === 0x57 && b[9] === 0x45) return 'image/webp';
    if (b && b.length > 8 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4E && b[3] === 0x47) return 'image/png';
    if (b && b.length > 12 && String.fromCharCode(b[4], b[5], b[6], b[7], b[8], b[9], b[10], b[11]) === 'ftypavif') return 'image/avif';
    return '';
  };
  const lengthOk = async (blob, video) => {
    try { const d = await globalThis.__vcpDuration(blob); return !isFinite(video.duration) || Math.abs(d - video.duration) < 1.5; }
    catch (_) { return false; }
  };

  // ================= capture methods =================
  async function direct(video, job, urls = playingUrls(video)) {
    for (const u of urls.slice(0, 3)) {
      const b = await fetchBytes(u, null, job, !!job.progress);
      if (!looksLikeVideo(b)) continue;
      const blob = new Blob([b], { type: b[0] === 0x1A ? 'video/webm' : 'video/mp4' });
      if (await lengthOk(blob, video)) return blob;
    }
    return null;
  }
  // Reddit: (1) the ready-made files with picture AND sound that the post carries (packaged-media-json →
  // playbackMp4s), else (2) the separate picture / sound files on v.redd.it — named DASH_720.mp4 + DASH_AUDIO_128.mp4
  // on older posts and CMAF_720.mp4 + CMAF_AUDIO_128.mp4 on newer ones. Every result is checked against the length
  // of the video on screen, so another post's file is never taken.
  async function redditGrab(video, job) {
    const vids = [], auds = [], ids = new Set(), packaged = [];
    const clean = str => String(str).replace(/\\u0026/g, '&').replace(/&amp;/g, '&').replace(/\\\//g, '/');
    const scan = str => {
      str = clean(str);
      for (const m of str.matchAll(/https:\/\/v\.redd\.it\/[A-Za-z0-9]+\/[A-Za-z0-9_]+\.mp4[^"'\s\\<>]*/g)) {
        const list = /audio/i.test(m[0]) ? auds : vids;
        if (!list.includes(m[0])) list.push(m[0]);
      }
      for (const m of str.matchAll(/https:\/\/v\.redd\.it\/([A-Za-z0-9]+)\//g)) ids.add(m[1]);
    };
    const scanPackaged = str => {
      try {
        const j = JSON.parse(clean(str));
        for (const p of (j.playbackMp4s && j.playbackMp4s.permutations) || []) {
          const src = p.source || {}, u = src.url;
          if (u && /^https:/.test(u)) packaged.push({ url: u, h: (src.dimensions && src.dimensions.height) || 0 });
        }
      } catch (_) {}
    };
    // only this post: stop at the post itself (higher up is the feed, holding the NEXT post's links)
    let n = video, hops = 0;
    while (n && hops++ < 14) {
      if (n.getAttribute) {
        const pj = n.getAttribute('packaged-media-json'); if (pj) { scanPackaged(pj); scan(pj); }
        for (const a of ['src', 'content-href', 'poster', 'preview']) { const v = n.getAttribute(a); if (v) scan(v); }
      }
      if (n.tagName === 'SHREDDIT-POST' || (n.classList && n.classList.contains('thing'))) break;
      n = n.parentElement || (n.getRootNode && n.getRootNode().host) || null;
    }
    const D = video.duration;
    const fits = async blob => { try { const d = await globalThis.__vcpDuration(blob); return !isFinite(D) || Math.abs(d - D) < 1.5; } catch (_) { return false; } };
    // (1) ready-made file with sound: best quality up to 1080p
    for (const p of packaged.filter(p => p.h <= 1080).sort((a, b) => b.h - a.h).slice(0, 2)) {
      const b = await fetchBytes(p.url, null, job);
      if (!looksLikeVideo(b)) continue;
      const blob = new Blob([b], { type: 'video/mp4' });
      if (await fits(blob)) return blob;
    }
    // (2) separate picture + sound
    const res = u => +(u.match(/(?:DASH|CMAF)_(\d+)/i) || [0, 0])[1];
    if (!vids.length && ids.size) {
      const id = [...ids][0];
      for (const r of [1080, 720, 480, 360, 240]) vids.push('https://v.redd.it/' + id + '/CMAF_' + r + '.mp4', 'https://v.redd.it/' + id + '/DASH_' + r + '.mp4');
    }
    if (!vids.length) return null;
    const rank = u => { const r = res(u); return r && r <= 1080 ? r : r ? 1 : 0; };
    const ordered = vids.slice().sort((a, b) => rank(b) - rank(a));
    let vb = null, vUrl = '';
    for (const u of ordered.slice(0, 6)) { const b = await fetchBytes(u, null, job); if (looksLikeVideo(b)) { vb = b; vUrl = u; break; } }
    if (!vb) return null;
    const base = vUrl.replace(/[?#].*$/, '').replace(/[^/]+$/, '');
    const style = /CMAF_/i.test(vUrl) ? 'CMAF' : 'DASH';
    const guesses = style === 'CMAF' ? ['CMAF_AUDIO_128.mp4', 'CMAF_AUDIO_64.mp4', 'DASH_AUDIO_128.mp4']
      : ['DASH_AUDIO_128.mp4', 'DASH_audio.mp4', 'DASH_AUDIO_64.mp4', 'CMAF_AUDIO_128.mp4'];
    const audioTry = auds.concat(guesses.map(x => base + x).filter(u => !auds.includes(u)));
    let ab = null;
    for (const u of audioTry.slice(0, 5)) { const b = await fetchBytes(u, null, job); if (looksLikeVideo(b)) { ab = b; break; } }
    const blobs = [new Blob([vb])]; if (ab) blobs.push(new Blob([ab]));
    let out;
    try { out = (await globalThis.__vcpCombine(blobs, D, job.signal)).blob; } catch (e) { if (isCancel(e)) throw e; return null; }
    return (await fits(out)) ? out : null;
  }
  function askHook(video, job, msg, want, ms) {
    return new Promise(res => {
      const id = Math.random().toString(36).slice(2);
      let ackT, resT;
      const off = job.onCancel(() => done({ reason: 'Cancelled' }));
      const done = v => { clearTimeout(ackT); clearTimeout(resT); off(); unl(); res(v); };
      const h = d => {
        if (d.id !== id) return;
        if (d.vcp === 'ack') { clearTimeout(ackT); clearTimeout(resT); resT = setTimeout(() => done({ reason: 'timed out' }), 60000); return; }
        if (d.vcp === want) done(d);
      };
      ackT = setTimeout(() => done({ reason: 'page helper not active — refresh this tab' }), want === 'res' ? 1200 : ms || 6000);
      const unl = hookOn(h);
      hookSend(Object.assign({ id, src: video.currentSrc || video.src, msid: video.getAttribute('data-rc-ms') || '',
        wh: video.hasAttribute('data-rc-msh') }, msg));
    });
  }
  const bufferedEnd = (video, s) => {
    const b = video.buffered; let end = -1;
    for (let i = 0; i < b.length; i++) {
      if (b.start(i) <= s + 0.3 && b.end(i) > s) end = b.end(i);
      else if (end >= 0 && b.start(i) <= end + 0.3) end = Math.max(end, b.end(i));
    }
    return end;
  };
  const covered = (video, ranges) => ranges.every(([s, e]) => bufferedEnd(video, s) >= Math.min(e, video.duration || e) - 0.3);
  // Makes the player load the parts of the clip it hasn't loaded yet (so the page helper gets them): each missing
  // part gets its own time budget (scaled to its length); the clock stops while the tab is hidden (the browser
  // holds media back there); a site that keeps pausing the video is noticed instead of fought forever.
  // A cover over the video while it is made to load the rest: the frame you were on, frozen, and the progress — so the
  // jumping around underneath isn't seen. Cancel stops the copy.
  function coverFor(video, job) {
    ui();
    const c = document.createElement('div'); c.className = 'cover';
    const cv = document.createElement('canvas');
    try { cv.width = video.videoWidth || 320; cv.height = video.videoHeight || 180; cv.getContext('2d').drawImage(video, 0, 0, cv.width, cv.height); } catch (_) {}
    const box = document.createElement('div'); box.className = 'in';
    const ring = document.createElement('div'); ring.className = 'ring';
    const lab = document.createElement('div'); lab.className = 'lab'; lab.textContent = 'Loading the rest…';
    const x = document.createElement('button'); x.textContent = '✕ Cancel'; keepFocus(x);
    x.addEventListener('click', e => { e.stopPropagation(); job.cancel(); });
    box.append(ring, lab, x); c.append(cv, box); shadow.appendChild(c);
    const api = {
      update(p, text) {
        const r = video.getBoundingClientRect();
        if (!video.isConnected || r.width < 40 || r.height < 30) { c.style.display = 'none'; return; }
        Object.assign(c.style, { display: 'block', left: r.left + 'px', top: r.top + 'px', width: r.width + 'px', height: r.height + 'px' });
        if (p !== undefined) ring.style.setProperty('--p', Math.round(Math.max(0, Math.min(1, p)) * 100) + '%');
        if (text) lab.textContent = text;
      },
      remove() { c.remove(); }
    };
    api.update(0);
    return api;
  }
  async function fillGaps(video, need, job) {
    const D = video.duration, total = need.reduce((a, [s, e]) => a + Math.max(0.1, e - s), 0);
    const st = { t: video.currentTime, paused: video.paused, muted: video.muted, rate: video.playbackRate };
    let done = 0, fights = 0, scrolled = false;
    const cover = coverFor(video, job);
    video.muted = true;
    // played fast (muted, under the cover): players only load a little ahead of where they are, so at normal speed
    // a 2–3 minute clip took 2–3 minutes and ran out of time. Some players refuse a rate: then it stays as it is.
    const FAST = 4;
    const speed = () => { try { if (video.playbackRate < FAST) video.playbackRate = FAST; } catch (_) {} };
    const kick = () => { speed(); if (video.paused) video.play().catch(() => {}); };
    try {
      for (const [s0, e0] of need) {
        const s = Math.max(0, s0), e = isFinite(D) ? Math.min(D, e0) : e0;
        const budget = Math.max(15000, Math.min(420000, (e - s) * 2000));   // up to 2 s per second even if the speed-up is refused
        let spent = 0, last = -1, still = 0;
        try { video.currentTime = Math.min(s + 0.05, isFinite(D) ? D - 0.05 : s + 0.05); } catch (_) {}
        kick();
        while (spent < budget) {
          job.check();
          await sleep(150);
          if (document.hidden) { job.set('⏸ Paused — come back to this tab', job.pct); continue; }
          spent += 150;
          const be = bufferedEnd(video, s), frac = (done + Math.max(0, Math.min(e, be) - s)) / total;
          job.set('⏳ Loading the rest', frac * 0.45);
          cover.update(frac, 'Loading the rest… ' + Math.round(frac * 100) + '%');
          if (be >= e - 0.25) break;
          speed();
          if (be > last + 0.01) { last = be; still = 0; fights = 0; continue; }
          if (video.paused) {                      // we asked it to play: the site paused it again
            if (++fights === 6 && !scrolled) {     // feeds pause videos that are off screen
              scrolled = true;
              try { video.scrollIntoView({ block: 'center', behavior: 'instant' }); } catch (_) {}
            }
            if (fights > 40) throw new Error('the site keeps pausing this video');
            kick();
          }
          if ((still += 150) >= 700) {
            still = 0;
            try { video.currentTime = Math.max(s, (be > 0 ? be : s) - 0.2); } catch (_) {}
            kick();
          }
        }
        done += Math.max(0.1, e - s);
      }
    } finally {
      cover.remove();
      try { video.currentTime = st.t; } catch (_) {}
      video.muted = st.muted; video.playbackRate = st.rate;
      if (st.paused) video.pause(); else video.play().catch(() => {});
    }
  }
  // quick: one look at what the player has (plus, on Instagram / Facebook, downloading the full files) — no loading
  async function fromSegments(video, job, quick) {
    let why = '', need = null;
    for (let round = quick ? 0 : 1; round < (quick ? 1 : 4); round++) {
      job.check();
      const settle = round === 3 || !!S.preferSpeed;   // "prefer speed": any complete copy will do
      const r = await askHook(video, job, { vcp: 'req', duration: video.duration, settle, rescue: round === 0 && (SITE === 'ig' || SITE === 'fb') }, 'res');
      if (r.reason === 'Cancelled') throw cancelErr();
      if (r.ok && r.kind === 'tracks') {
        try { return (await globalThis.__vcpCombine(r.tracks.map(t => new Blob([t.buf], { type: t.mime })), video.duration, job.signal)).blob; }
        catch (e) { if (isCancel(e)) throw e; why = 'tracks: ' + e.message; break; }
      }
      if (r.ok) return new Blob([r.buf], { type: 'video/mp4' });
      why = r.reason || 'unknown';
      if (!r.need || !r.need.length) break;
      need = r.need;
      if (quick || (settle && round === 3)) break;
      if (covered(video, r.need)) await askHook(video, job, { vcp: 'evict' }, 'evicted', 6000);
      await fillGaps(video, r.need, job);
    }
    return { reason: why, need };
  }
  // DASH: the manifests the page loaded → this player's one (matched by its setup bytes) → all segments downloaded
  async function fromDash(video, job) {
    const D = globalThis.__vcpDash;
    if (!D) return { reason: 'no DASH support' };
    const r = await askHook(video, job, { vcp: 'mpds' }, 'mpdlist', 4000);
    if (r.reason === 'Cancelled') throw cancelErr();
    const manifests = (r.list || []).slice();
    for (const u of mpdLog.slice(-6)) {
      if (manifests.some(m => m.url === u)) continue;
      const b = await fetchBytes(u, null, job).catch(e => { if (isCancel(e)) throw e; return null; });
      if (b) manifests.push({ text: new TextDecoder().decode(b), url: u, t: 0 });
    }
    if (!manifests.length) return { reason: 'no DASH manifest' };
    job.set('⬇ Downloading', 0.03);
    const g = await D.grab({ manifests, duration: video.duration, inits: new Set(r.inits || []), maxBytes: MAX_FILE, signal: job.signal,
      fetchBytes: (u, rg) => fetchBytes(u, rg, job), onProgress: p => job.set('⬇ Downloading', 0.03 + p * 0.42) });
    if (g.cancelled || job.cancelled) throw cancelErr();
    if (!g.blobs) return { reason: g.reason };
    const blob = g.blobs.length > 1 ? (await globalThis.__vcpCombine(g.blobs, video.duration, job.signal)).blob : g.blobs[0];
    if (!(await lengthOk(blob, video))) return { reason: 'the downloaded clip has a different length' };
    return { blob };
  }
  async function fromPlaylist(video, job) {
    if (!globalThis.__vcpHls) return { reason: 'no playlist support' };
    if (!resLog.length) return { reason: 'no stream playlist' };
    // the setup bytes this player was fed tell its own playlist apart from the other clips of a feed
    const r = await askHook(video, job, { vcp: 'mpds' }, 'mpdlist', 4000);
    if (r.reason === 'Cancelled') throw cancelErr();
    job.set('⬇ Downloading', 0.03);
    const g = await globalThis.__vcpHls.grab({
      urls: resLog.slice(), duration: video.duration, inits: new Set(r.inits || []),
      fetchText: async u => { const b = await fetchBytes(u, null, job); if (!b) throw new Error('x'); return new TextDecoder().decode(b); },
      fetchBytes: (u, range) => fetchBytes(u, range, job)
    });
    job.check();
    if (!g.blobs) return { reason: g.reason };
    if (g.ts) return { blob: g.blobs.length > 1 ? (await globalThis.__vcpCombine(g.blobs, video.duration, job.signal)).blob : g.blobs[0] };
    // always put through the muxer: it refuses a file with no picture or one shorter than the video
    const blob = (await globalThis.__vcpCombine(g.blobs, video.duration, job.signal)).blob;
    if (!(await lengthOk(blob, video))) return { reason: 'the downloaded clip has a different length' };
    return { blob };
  }
  async function imageBlob(img, job) {
    const src = img.currentSrc || img.src;
    if (/^data:image\/gif/i.test(src)) return new Blob([fromB64(src.split(',')[1])], { type: 'image/gif' });
    const cands = [];
    const post = closestDeep(img, 'shreddit-post');
    const ch = post && post.getAttribute('content-href');
    if (ch && /\/\/i\.redd\.it\/[^?#]+\.gif/i.test(ch)) cands.push(ch);
    const m = src.match(/^https?:\/\/preview\.redd\.it\/([^?#/]+\.gif)/i);
    if (m) cands.push('https://i.redd.it/' + m[1]);
    cands.push(src);
    for (const u of [...new Set(cands)]) {
      const b = await fetchBytes(u, null, job);
      const it = imageType(b);
      if (it) return new Blob([b], { type: it });
      if (looksLikeVideo(b)) return new Blob([b], { type: 'video/mp4' });
    }
    throw new Error('could not download this picture');
  }
  function record(video, job) {
    return new Promise((resolve, reject) => {
      if (!video.captureStream) return reject(new Error('captureStream not supported'));
      const types = ['video/mp4;codecs=avc1.42E01E,mp4a.40.2', 'video/mp4', 'video/webm;codecs=vp9,opus', 'video/webm'];
      const mime = types.find(t => MediaRecorder.isTypeSupported(t));
      if (!mime) return reject(new Error('recording is not supported in this browser'));
      let rec;
      try { rec = new MediaRecorder(video.captureStream(), { mimeType: mime, videoBitsPerSecond: 5e6 }); }
      catch (e) { return reject(new Error('this video cannot be recorded (' + (e && e.message || e) + ')')); }
      const chunks = [];
      let stopped = false, failed = null, maxT = 0, iv = 0, capT = 0;
      const was = { loop: video.loop, muted: video.muted };
      const finish = err => {
        if (stopped) return;
        stopped = true; failed = err || null;
        clearInterval(iv); clearTimeout(capT); off();
        video.removeEventListener('ended', onEnd); video.removeEventListener('timeupdate', prog); video.removeEventListener('emptied', left);
        video.loop = was.loop; video.muted = was.muted;
        if (rec.state !== 'inactive') rec.stop(); else done();
      };
      const off = job.onCancel(() => finish(cancelErr()));
      const onEnd = () => { if (rec.state !== 'inactive') finish(); };
      const done = () => { if (failed) reject(failed); else resolve(new Blob(chunks, { type: mime.split(';')[0] })); };
      const prog = () => { if (video.duration) job.set('⏺ Recording', video.currentTime / video.duration * 0.45); };
      rec.ondataavailable = e => e.data.size && chunks.push(e.data);
      rec.onstop = done;
      rec.onerror = e => finish(e.error || new Error('Recording failed'));
      const left = () => finish(Object.assign(new Error(MOVED), { moved: true })); video.addEventListener('emptied', left);
      video.addEventListener('ended', onEnd);
      video.addEventListener('timeupdate', prog);
      video.loop = false; video.muted = false;
      // back to the start, and only record once the player is really there (else the first moment is the old frame)
      const begin = () => {
        if (stopped) return;
        try { rec.start(500); } catch (e) { return finish(new Error('this video cannot be recorded')); }
        video.play().catch(e => finish(e instanceof Error ? e : new Error('could not play the video')));
      };
      video.pause();
      if (video.currentTime < 0.05 && video.readyState >= 3) begin();
      else {
        let go = false;
        const ready = () => { if (go) return; go = true; video.removeEventListener('seeked', ready); begin(); };
        video.addEventListener('seeked', ready);
        setTimeout(ready, 4000);
        try { video.currentTime = 0; } catch (_) { ready(); }
      }
      // stops at the end; a pause by the site is answered with play; buffering stalls are waited out (a fixed
      // "length + 5 s" limit cut longer clips short whenever the network hiccuped), up to 30 s without progress
      let lastT = -1, lastAt = Date.now(), kicks = 0;
      iv = setInterval(() => {
        const t = video.currentTime, D = video.duration;
        if (rec.state === 'inactive') return;                            // not started yet (still going back to 0)
        if (t > maxT) maxT = t;
        // the end, or it wrapped around to the start after (nearly) the end; a small jump back mid-clip (quality
        // switch, the site nudging the player) is not the end — that used to stop the recording early
        if (isFinite(D) && D > 0 && (t >= D - 0.08 || (maxT >= D - 1.5 && t < maxT - 0.6))) return finish();
        if (t > lastT + 0.01) { lastT = t; lastAt = Date.now(); kicks = 0; return; }
        if (document.hidden) { lastAt = Date.now(); return; }          // the browser holds hidden tabs back: wait
        if (video.paused && !video.ended && Date.now() - lastAt > 1500 && kicks++ < 20) { lastAt = Date.now(); video.play().catch(() => {}); }
        if (Date.now() - lastAt > 30000) finish(maxT > 1 && isFinite(D) && maxT >= D - 1.5 ? null : new Error('the video stopped playing while it was being recorded'));
      }, 60);
      capT = setTimeout(() => finish(), ((isFinite(video.duration) ? video.duration : 60) * 3 + 60) * 1000);
    });
  }

  // ================= RedGifs =================
  // the block of the page that belongs to this player alone (the largest ancestor holding no other video) —
  // in a feed, looking further up would find the NEXT clip's link and copy the wrong one
  function cardOf(video) {
    let n = video.parentElement, card = null;
    for (let i = 0; n && n !== document.body && i < 12; i++, n = n.parentElement) {
      if (n.getElementsByTagName('video').length > 1) break;
      card = n;
    }
    return card;
  }
  function rgIdOfVideo(video) {
    for (const u of urlsOf(video)) { const id = rgIdFrom(u); if (id) return id; }
    const card = cardOf(video), a = card && card.querySelector('a[href*="/watch/"]');
    if (a) { const id = rgIdFrom(a.href); if (id) return id; }
    if (document.getElementsByTagName('video').length === 1) return rgIdFrom(location.href);
    return null;
  }
  // "FaithfulGreenFrog" as RedGifs writes it (the file name keeps the capitals; the page link doesn't)
  function rgNameOf(video, id) {
    for (const u of urlsOf(video)) { const m = String(u).match(/redgifs\.com\/([A-Za-z0-9]+?)(?:-(?:mobile|silent|poster|large|small|sd|hd))?\.(?:mp4|jpe?g|webm|gif|webp|png)/i); if (m && m[1].toLowerCase() === id) return m[1]; }
    return id;
  }
  const rgQualityOf = video => { const u = video.currentSrc || video.src || ''; return /-(mobile|sd)\.mp4/i.test(u) ? 'SD' : /redgifs\.com\/[A-Za-z0-9]+\.mp4/i.test(u) ? 'HD' : ''; };
  function rgIdOfPlayer(video) {
    if (SITE === 'redgifs') return rgIdOfVideo(video);
    for (const u of urlsOf(video)) { const id = rgIdFrom(u); if (id) return id; }
    const post = closestDeep(video, 'shreddit-post');
    return post ? rgIdFrom(post.getAttribute('content-href')) : null;
  }
  let pageTok = null;
  async function rgPageInfo(id, job) {
    const API = 'https://api.redgifs.com/v2';
    for (let i = 0; i < 2; i++) {
      if (!pageTok || i) {
        const t = await fetch(API + '/auth/temporary', { signal: job.signal });
        if (!t.ok) throw new Error('login HTTP ' + t.status);
        pageTok = (await t.json()).token;
      }
      const r = await fetch(API + '/gifs/' + encodeURIComponent(id) + '?views=yes', { signal: job.signal, headers: { Authorization: 'Bearer ' + pageTok } });
      if (r.status === 401 || r.status === 403) continue;
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return (await r.json()).gif;
    }
    throw new Error('refused');
  }
  async function rgUnpack(r, job) {
    if (!r || !r.ok) throw new Error((r && r.reason) || 'RedGifs did not answer');
    const poster = r.poster ? new Blob([fromB64(r.poster)]) : null;
    if (r.stored) {                                // the file stayed inside the extension, ready for the converter
      job.set('⬇ Downloaded ' + (r.quality || ''), 0.45);
      return { blob: null, stored: true, size: r.size, title: r.title || '', duration: r.duration, id: r.id, poster, quality: r.quality || '', hdWhy: r.hdWhy || '' };
    }
    const bytes = await pullBig(r.big, r.size, job, p => job.set('⬇ Downloading ' + (r.quality || ''), p * 0.45));
    return { blob: new Blob([bytes], { type: 'video/mp4' }), title: r.title || '', duration: r.duration, id: r.id,
      poster: r.poster ? new Blob([fromB64(r.poster)]) : null, quality: r.quality || '', hdWhy: r.hdWhy || '' };
  }
  async function rgFetch(rg, job) {
    const why = [];
    job.set('⚡ Asking RedGifs for the file', 0.02);
    let t0 = Date.now();
    try { const r = await rgUnpack(await send({ type: 'redgifs', id: rg.id || null, url: rg.url || null, job: job.id, keep: true }), job); job.step('redgifs-api', true, '', t0); return r; }
    catch (e) { if (isCancel(e) || job.cancelled) throw cancelErr(); why.push('API: ' + e.message); job.step('redgifs-api', false, e.message, t0); }
    if (SITE === 'redgifs' && rg.id) {
      t0 = Date.now();
      try {
        const gif = await rgPageInfo(rg.id, job);
        const r = await rgUnpack(await send({ type: 'rgDownload', gif, job: job.id, keep: true }), job);
        job.step('redgifs-site-api', true, '', t0); return r;
      } catch (e) { if (job.cancelled) throw cancelErr(); why.push('site API: ' + e.message); job.step('redgifs-site-api', false, e.message, t0); }
    }
    const err = new Error(why.join(' · ')); err.rg = true; throw err;
  }

  // ================= names and thumbnails =================
  const GENERIC = /^(instagram|facebook|reels?|facebook reels|messenger|home|watch|video|videos|youtube|shorts|youtube shorts|reddit|reddit - dive into anything|reddit - the heart of the internet|giphy|tenor|x|twitter|home \/ x|redgifs|redgifs.*free porn.*)$/i;
  function guessTitle(el) {
    let t = '';
    try {
      const post = closestDeep(el, 'shreddit-post');
      const tweet = closestDeep(el, 'article');
      const tt = tweet && tweet.querySelector('[data-testid="tweetText"]');
      const heading = hotplotEpisode(el) && document.querySelector('h1');
      if (heading && heading.textContent.trim()) t = heading.textContent;
      else if (post && post.getAttribute('post-title')) t = post.getAttribute('post-title');
      else if (tt && tt.innerText.trim()) t = tt.innerText;
      else { const og = document.querySelector('meta[property="og:title"]'); t = (og && og.content) || document.title || ''; }
      t = t.replace(/^\(\d+\)\s*/, '').replace(/\s*[|•·]\s*(Facebook|Instagram.*|Meta)\s*$/i, '')
           .replace(/\s+[-–|]\s+(YouTube|Reddit|RedGifs)\s*$/i, '').replace(/\s+:\s+r\/\w+\s*$/i, '')
           .replace(/\s*\/\s*X\s*$/, '').replace(/^.{1,60}? on X:\s*/, '').replace(/^["“]|["”]$/g, '')
           .replace(/https?:\/\/\S+/g, '').replace(/#shorts?\b/gi, '').replace(/\s+/g, ' ').trim();
      if (!t || GENERIC.test(t)) {
        const art = closestDeep(el, 'article,[role="article"],shreddit-post');
        const line = art && (art.innerText || '').split('\n').map(x => x.trim()).filter(x => x.length > 2)[0];
        t = line ? line + ' – clip' : '';
      }
    } catch (_) {}
    return (t || 'Clip ' + new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })).slice(0, 70);
  }
  function thumbOf(el) {
    try {
      const w = el.videoWidth || el.naturalWidth, h = el.videoHeight || el.naturalHeight;
      if (!w || !h) return '';
      const c = document.createElement('canvas');
      c.height = 164; c.width = Math.max(1, Math.round(w * 164 / h));
      c.getContext('2d').drawImage(el, 0, 0, c.width, c.height);
      return c.toDataURL('image/jpeg', 0.7);
    } catch (_) { return ''; }
  }
  async function thumbFromBlob(blob) {
    try {
      const bmp = await createImageBitmap(blob);
      const c = document.createElement('canvas');
      c.height = 164; c.width = Math.max(1, Math.round(bmp.width * 164 / bmp.height));
      c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
      bmp.close && bmp.close();
      return c.toDataURL('image/jpeg', 0.7);
    } catch (_) { return ''; }
  }

  // ================= copy pipeline: capture here, convert inside the extension =================
  const playingUrls = el => {
    const urls = [];
    // (not playlists, and not URLs that ask for just a byte range of the file — those aren't the whole clip)
    const add = u => { if (u && /^https?:/.test(u) && !/\.(?:m3u8|mpd)(\?|#|$)/i.test(u) && !/[?&](bytestart|byteend|range)=/i.test(u) && !urls.includes(u)) urls.push(u); };
    add(el.currentSrc); add(el.src);
    if (el.querySelectorAll) el.querySelectorAll('source').forEach(x => add(x.src));
    return urls;
  };
  // returns the captured file (a Blob), or { done } when the extension already downloaded and converted it
  async function captureMedia(el, force, job, opts, meta) {
    const it = { el, type: 'video' }, pin = job.pin || pinOf(it), still = () => { if (movedOn(it, pin)) throw Object.assign(new Error(MOVED), { moved: true }); };
    if (force) { job.set('⏺ Recording', 0); const t0 = Date.now(); await ensureLib(); still(); const b = await record(el, job); job.step('record', true, '', t0); job.win = 'record'; return b; }
    job.set('⚡ Grabbing', 0.02);
    const why = [];
    const step = async (name, fn, fixed) => {       // fixed: works with the addresses of the click, not with the player
      job.check();
      const t0 = Date.now();
      try {
        if (!fixed) still();
        const r = await fn();
        if (!fixed) still();
        const ok = r instanceof Blob || (r && (r.blob || r.done));
        job.step(name, !!ok, ok ? '' : (r && r.reason) || 'nothing found', t0);
        if (ok) job.win = name;
        if (r) return r;
      } catch (e) {
        if (isCancel(e) || job.cancelled) throw cancelErr();
        if (e?.moved) { job.step(name, false, MOVED, t0); throw e; }
        why.push(name + ': ' + (e && e.message || e)); job.step(name, false, e && e.message || e, t0);
      }
      return null;
    };
    if (SITE === 'reddit') { await ensureLib(); const b = await step('reddit', () => redditGrab(el, job)); if (b) return b; }
    const urls = pin.urls;
    let mismatch = false;
    if (urls.length && opts) {                     // exactly the file the player is playing, fetched by the extension
      const g = await step('grab', async () => {
        try { return { done: await viaGrab(urls, Object.assign({}, opts, { expectDur: isFinite(pin.duration) ? pin.duration : undefined }), meta, job) }; }
        catch (e) { if (e.mismatch) mismatch = true; throw e; }
      }, true);
      if (g && g.done) return g;
    }
    await ensureLib(); job.check();
    if (!mismatch) { const d = await step('file', () => direct(pin, job, urls), true); if (d) return d; }
    const seg = await step('player', () => fromSegments(el, job, true));
    if (seg instanceof Blob) return seg;
    const dash = await step('dash', () => fromDash(el, job));
    if (dash && dash.blob) return dash.blob;
    if (dash && dash.reason && !/no DASH manifest|no DASH support/.test(dash.reason)) why.push('DASH: ' + dash.reason);
    const pl = await step('playlist', () => fromPlaylist(el, job));
    if (pl && pl.blob) return pl.blob;
    if (pl && pl.reason && !/no stream playlist|no playlist support/.test(pl.reason)) why.push(pl.reason);
    if (SITE === 'hotplot' && pl && pl.reason === 'stream is encrypted') {
      throw new Error('Instant copy unavailable (HotPlot serves this episode as an encrypted stream)');
    }
    if (seg && seg.need && seg.need.length) {      // last resort: make the player load what it hasn't yet
      const fill = await step('player-fill', () => fromSegments(el, job));
      if (fill instanceof Blob) return fill;
      if (fill && fill.reason) why.push(fill.reason);
    } else if (seg && seg.reason) why.push(seg.reason);
    throw new Error('Instant copy unavailable (' + (why.join(' · ') || 'no downloadable source found') + ')');
  }

  // the extension downloads the file and converts it; we only wait for the stored clip
  function viaGrab(urls, opts, meta, job) {
    return new Promise(async (resolve, reject) => {
      waiters.set(job.id, { resolve, reject });
      const off = job.onCancel(() => setTimeout(() => { if (waiters.has(job.id)) { waiters.delete(job.id); reject(cancelErr()); } }, 4000));
      try {
        job.set('⬇ Downloading', 0.03);
        const r = await send({ type: 'grab', job: job.id, urls, opts, meta });
        if (!r || !r.ok) { const e = r && r.cancelled ? cancelErr() : new Error((r && r.reason) || 'download failed'); throw e; }
        job.log.input = { type: 'downloaded by the extension', size: r.size };
        job.set('🔧 Converting', 0.5);
      } catch (e) { waiters.delete(job.id); off(); reject(e); }
    });
  }
  // hand the captured file to the extension's converter and wait for the stored clip
  // stored: the file is already inside the extension (a kept RedGifs download)
  function processInExtension(blob, opts, meta, job, stored) {
    return new Promise(async (resolve, reject) => {
      waiters.set(job.id, { resolve, reject });
      const off = job.onCancel(() => setTimeout(() => { if (waiters.has(job.id)) { waiters.delete(job.id); reject(cancelErr()); } }, 4000));
      try {
        job.set('📤 Handing over', 0.46);
        const mime = (blob && blob.type) || 'video/mp4';
        let direct = !!stored, r = null, t0 = Date.now();
        if (!direct && blob) {                     // one hand-over as a Blob through the transfer frame
          if (blob.size > MAX_FILE) throw new Error('this file is ' + Math.round(blob.size / 1048576) + ' MB — the limit is ' + MAX_FILE / 1048576 + ' MB');
          const br = await bridge();
          if (br) { try { await br.put('in:' + job.id, blob.type ? blob : blob.slice(0, blob.size, mime)); direct = true; } catch (_) { bridgeOff(); } }
          job.check();
        }
        if (direct) {
          r = await send({ type: 'process', job: job.id, stored: true, mime, opts, meta });
          if (r && !r.ok && r.retry && blob) { direct = false; bridgeOff(); }
        }
        if (!direct) {                             // older way: in pieces through the background worker
          if (!blob) throw new Error((r && r.reason) || 'the copied file did not arrive — try again');
          const up = await upload(blob, job, p => job.set('📤 Handing over', 0.46 + p * 0.04));
          job.check();
          r = await send({ type: 'process', job: job.id, up, mime, opts, meta });
        }
        job.step('hand-over', !!(r && r.ok), direct ? 'direct' : 'in pieces', t0);
        if (!r || !r.ok) throw new Error((r && r.reason) || 'the converter did not start');
        job.set('🔧 Converting', 0.5);
      } catch (e) { waiters.delete(job.id); off(); reject(e); }
    });
  }

  // mode: '' = as usual · 'gif' = make it a GIF whatever it is · 'edit' = keep it a video, then open the GIF maker
  async function copyTarget(t, force, job, mode = '', form = '') {
    const el = t.el, pin = job.pin;
    const meta = { name: pin.name, thumb: t.type === 'rg' || movedOn(t, pin) ? '' : thumbOf(el), key: await keyOfRaw(pin.fresh).catch(() => '') };
    const at = pin.at;
    job.label = meta.name.slice(0, 40); job.set('⚡ Starting', 0.01);
    job.log.target = t.type + (mode || form ? ' (' + (mode || form) + ')' : '');
    const asIs = mode === 'edit' || !!form;        // keep what the site plays; a chosen format is made from that
    const gifTarget = pin.gif;
    const opts = { gifFmt: S.gifFmt, gifQ: S.gifQ, tgMode: S.tgMode, gifish: !asIs && gifTarget,
      srcDuration: pin.duration };
    if (form) { opts.gifFmt = 'gif'; opts.tgMode = false; meta.join = !job.again; job.base = 0.46; }
    if (asIs && t.type !== 'img') { opts.asVideo = true; if (meta.key && gifTarget) meta.key += '#video'; }
    const rgId = pin.rg;
    let blob = null, done = null, suffix = '', stored = null;
    if (t.type === 'img') {
      blob = await imageBlob(el, job); job.check(); if (movedOn(t, pin)) throw Object.assign(new Error(MOVED), { moved: true });
      opts.isImage = blob.type !== 'video/mp4'; opts.gifish = opts.isImage || !form; if (!opts.isImage && form) opts.asVideo = true;
      meta.native = blob.type === 'image/gif' || undefined;
    } else if (t.type === 'rg') {                   // a RedGifs link or card: no player to copy from, so ask RedGifs
      const r = await rgFetch(t.rg, job);
      opts.gifish = !asIs;
      if (r.title && /^Clip \d|– clip$/.test(meta.name)) meta.name = r.title;
      if (r.poster) meta.thumb = await thumbFromBlob(r.poster);
      meta.rg = r.id || t.rg.id || '';
      blob = r.blob; opts.srcDuration = r.duration;
      if (r.stored) stored = { size: r.size };
      if (r.quality) suffix = ' · ' + r.quality;
    } else {
      if (rgId) {                                   // a RedGifs player: copy exactly what it plays, no extra requests
        meta.rg = rgId;
        opts.gifish = !asIs;
        const q = pin.rgQ; if (q) suffix = ' · ' + q;
        if (SITE === 'redgifs' || /^Clip \d|– clip$/.test(meta.name)) meta.name = 'RedGifs · ' + pin.rgName;
      }
    }
    meta.src = t.type === 'rg' ? sourceOf(t, meta.rg) : pin.src;
    meta.infoSuffix = suffix;
    opts.hasThumb = !!meta.thumb;
    if (t.type === 'video' && !force && !mode && !movedOn(t, pin) && await siteNeedsRecording(el, pin)) {
      force = true; job.log.remembered = 'record';
      toast('This site usually needs recording — recording it (' + fmtDur(el.duration) + ')', 3500);
    }
    if (t.type === 'video') {
      const got = await captureMedia(el, force, job, opts, meta); job.check();
      if (got instanceof Blob) blob = got; else done = got.done;
    }
    if (blob && job.cut) meta.infoSuffix = suffix + ' · incomplete: the site sent only part of it';
    if (blob) job.log.input = { type: blob.type, size: blob.size };
    else if (stored) job.log.input = { type: 'downloaded by the extension', size: stored.size };
    if (!done) done = await processInExtension(blob, opts, meta, job, !!stored);
    job.leave?.();                                 // stored: whoever waits for this clip can use it now
    job.log.result = { kind: done.kind, size: done.size, info: done.info };
    if (done.times) job.log.times = done.times;
    if (mode === 'edit') { openEditor(done.id, at); return done; }
    if (form) return finishForm(done, form, job, t, at);
    const what = /gif/.test(done.mime) ? 'GIF' : done.kind === 'gif' ? 'GIF (as MP4)' : 'Video';
    await afterCopy(done, what + ' copied ✓ (' + done.info + ') — click a chat box and press Alt+V, or Alt+G to pick', done.note || /failed|unavailable/.test(done.info) ? 9000 : 6000, job);
    return done;
  }

  // ---- after a copy: send it to the chat you pasted into last, or put it in the "To send" basket ----
  const unseen = () => document.hidden || !document.hasFocus();
  async function lastChat() { try { const r = await send({ type: 'lastChat' }); return r && r.ok ? r : null; } catch (_) { return null; } }
  async function sendToChat(ids) {
    const r = await send({ type: 'sendToChat', ids }).catch(e => ({ ok: false, reason: e.message }));
    if (!r || !r.ok) toast('Could not send: ' + ((r && r.reason) || 'no chat to send to'), 7000);
    return r;
  }
  async function basketAdd(ids) {
    const r = await send({ type: 'basket', op: 'add', ids }).catch(() => null);
    toast(r && r.ok ? '📤 In "To send" (' + r.basket.length + ') — in a chat, Alt+G → To send → Enter pastes them all' : 'Could not add it', 5000);
  }
  async function afterCopy(done, text, ms, job, more) {
    const hidden = unseen();
    if (job && job.sendAfter) {                    // Alt+Shift+C: copy and send
      const chat = await lastChat();
      if (chat) return sendToChat([done.id]);
      return toast('Copied ✓ — no chat to send to yet: paste once into a chat (Alt+V) and Reel Catcher remembers it', 7000);
    }
    const chat = await lastChat(), acts = [];
    if (chat) acts.push({ label: '→ ' + chat.name, fn: () => sendToChat([done.id]) });
    if (more) acts.unshift(...more);
    acts.push({ label: '＋ To send', fn: () => basketAdd([done.id]) });
    acts.push({ label: 'Undo', fn: () => send({ type: 'variantDrop', id: done.id }).then(r => toast(r && r.ok ? 'Moved to Recently Deleted' : 'Already gone', 2500), () => {}) });
    toast(text, ms, acts);
    if (hidden) send({ type: 'copyDone', ok: true, id: done.id }).catch(() => {});
  }

  // the GIF maker opens in a tab next to this one
  async function openEditor(id, at) {
    const r = await send({ type: 'openEditor', id, at: isFinite(at) ? at : undefined }).catch(e => ({ ok: false, reason: e.message }));
    if (!r || !r.ok) toast('Could not open the GIF maker: ' + ((r && r.reason) || 'unknown error'), 6000);
  }
  // ---- a chosen format, made from a file that is already saved (nothing is captured twice) ----
  const FORM = { gif: 'GIF', mp4: 'MP4' }, MADE = { gif: 'Animated GIF', mp4: 'MP4' };
  const formIs = mime => /^image\/gif/.test(mime || '') ? 'gif' : /^video\//.test(mime || '') ? 'mp4' : '';
  function convertStored(id, form, job, o = {}) {
    job.set(form === 'gif' ? '🎞 Making GIF' : '🎞 Making MP4', job.base || 0.01);
    return new Promise(async (resolve, reject) => {
      waiters.set(job.id, { resolve, reject });
      job.onCancel(() => setTimeout(() => { if (waiters.has(job.id)) { waiters.delete(job.id); reject(cancelErr()); } }, 4000));
      const r = await send(Object.assign({ type: 'variant', job: job.id, id, form, prefs: job.prefs?.gif }, o)).catch(e => ({ ok: false, reason: e.message }));
      if (r && r.ok && r.existing) { waiters.delete(job.id); resolve(Object.assign({ kind: form === 'gif' ? 'gif' : 'video', info: 'made earlier' }, r)); }
      else if (!r || !r.ok) { waiters.delete(job.id); reject(new Error((r && r.reason) || 'the converter did not start')); }
    });
  }
  const selectFile = (id, form) => send({ type: 'variantPick', id }).then(r => toast(r && r.ok ? '✓ ' + FORM[form] + ' selected · press Alt+V to paste' : 'That file is gone', 3000), () => {});
  // after a capture: make what was asked. If that fails, the captured file stays and you can try again.
  async function finishForm(done, form, job, t, at) {
    const has = formIs(done.mime), want = form === 'both' ? (has === 'gif' ? 'mp4' : 'gif') : form;
    if (form !== 'both' && has === want) {
      const other = want === 'gif' ? 'mp4' : 'gif';
      await afterCopy(done, '✓ ' + MADE[want] + ' saved (' + done.info + ') · Alt+V to paste, Alt+G to pick', done.note ? 9000 : 6000, job, [{ label: 'Make ' + FORM[other], fn: () => makeStored(done.id, other, '', at) }]);
      return done;
    }
    const P = job.prefs || S, keep = form === 'both' || (P.keepSource !== false && (done.size || 0) <= (+P.keepSourceMB || 100) * 1e6);
    job.base = 0.5;
    let made;
    try { made = await convertStored(done.id, want, job, { quiet: form === 'both', only: !keep }); }
    catch (e) {
      if (isCancel(e) || job.cancelled) {
        if (form === 'both') { toast('Cancelled. The ' + FORM[has] + ' is saved.', 4000); return done; }
        await send({ type: 'variantDrop', id: done.id }).catch(() => {}); throw e;
      }
      job.log.error = e.message;
      const acts = [{ label: 'Retry ' + FORM[want], fn: () => makeStored(done.id, want, form, at) }];
      if (want === 'gif') acts.push({ label: 'Pick a part', fn: () => openEditor(done.id, at) });
      toast('The ' + FORM[has] + ' is saved, but the ' + FORM[want] + ' was not made (' + e.message + ')', 15000, acts);
      return done;
    }
    job.log.result = { kind: made.kind, size: made.size, info: made.info }; if (made.times) job.log.times = made.times;
    if (form === 'both') await afterCopy(done, '✓ Both formats saved · ' + FORM[has] + ' ' + F.size(done.size) + ' selected · ' + FORM[want] + ' ' + F.size(made.size), 8000, job, [{ label: 'Use ' + FORM[want], fn: () => selectFile(made.id, want) }]);
    else await afterCopy(made, '✓ ' + MADE[want] + ' saved (' + (made.info || F.size(made.size)) + ') · Alt+V to paste, Alt+G to pick', made.note ? 9000 : 6000, job, keep ? [{ label: 'Use ' + FORM[has], fn: () => selectFile(done.id, has) }] : []);
    return form === 'both' ? done : made;
  }
  // from a toast or an "Already saved" file: its own small job
  async function makeStored(id, form, kind, at, running, prefs) {
    if (!running && jobs.size >= MAX_JOBS) return toast(MAX_JOBS + ' copies are already running on this page — wait or cancel one', 4000);
    const job = running || new Job('from the saved file', null); job.form = form; if (prefs) job.prefs = prefs; job.log.target = 'stored clip (' + form + ')';
    if (!running) job.base = 0;
    try {
      const made = await convertStored(id, form, job);
      job.log.result = { kind: made.kind, size: made.size, info: made.info }; if (made.times) job.log.times = made.times;
      await afterCopy(made, '✓ ' + (made.existing ? FORM[form] + ' selected · reused saved file' : MADE[form] + ' made from the saved file (' + (made.info || F.size(made.size)) + ')') + ' · Alt+V to paste', made.note ? 9000 : 6000, job);
      return made;
    } catch (e) {
      if (isCancel(e) || job.cancelled) { if (running) throw e; toast('Cancelled ✓', 2500); return null; }
      job.log.error = e.message;
      const acts = [{ label: 'Retry', fn: () => makeStored(id, form, kind, at) }];
      if (form === 'gif') acts.push({ label: 'Pick a part', fn: () => openEditor(id, at) });
      toast('Could not make the ' + FORM[form] + ': ' + e.message + '. The saved file is unchanged.', 15000, acts);
      return null;
    } finally { if (!running) { job.log.ms = Date.now() - job.t0; send({ type: 'log', entry: job.log }).catch(() => {}); job.end(); } }
  }
  // Alt+G picker, Shift+Enter: paste a clip as a GIF (a video is turned into one first; it joins your GIFs list)
  async function pasteAsGif(c, form = 'gif') {
    if (formIs(c.mime) === form) return paste('paste', false, c.id);
    if (jobs.size >= MAX_JOBS) return toast(MAX_JOBS + ' copies are already running on this page — wait or cancel one', 4000);
    const job = new Job(String(c.name || 'clip').slice(0, 40) + ' → ' + FORM[form], null);
    try {
      job.base = 0;
      const done = await convertStored(c.id, form, job, { quiet: true });
      if (!done || !done.id) return;
      job.end();
      await send({ type: 'select', id: done.id }).catch(() => {});
      await paste('paste', false, done.id);
    } catch (e) {
      job.log.error = e.message;
      if (isCancel(e) || job.cancelled) toast('Cancelled ✓', 2500);
      else toast('Could not make the ' + FORM[form] + ': ' + e.message, 8000);
    } finally {
      job.log.ms = Date.now() - job.t0;
      send({ type: 'log', entry: job.log }).catch(() => {});
      job.end();
    }
  }

  // when instant copy fails: record automatically (Settings → "If instant copy fails")
  const fmtDur = d => isFinite(d) ? (d >= 60 ? Math.floor(d / 60) + ' min ' + Math.round(d % 60) + ' s' : Math.round(d) + ' s') : '?';
  const autoRecord = el => !!el && isFinite(el.duration) && el.duration > 0 &&
    (S.onFail === 'record' || (S.onFail === 'short' && el.duration <= (+S.recMax || 180)));
  // the page helper wasn't there when this player started (tab opened before the extension was (re)loaded)
  const NO_HELPER = /page helper not active|no data for this video yet|nothing loaded yet/;
  const RETRY_KEY = 'rc-retry';
  function reloadRetry(mode) {
    try { sessionStorage.setItem(RETRY_KEY, JSON.stringify({ at: Date.now(), href: location.href, mode: mode || '' })); } catch (_) {}
    location.reload();
  }
  async function resumeRetry() {
    let r = null;
    try { r = JSON.parse(sessionStorage.getItem(RETRY_KEY) || 'null'); sessionStorage.removeItem(RETRY_KEY); } catch (_) {}
    if (!r || Date.now() - r.at > 90000 || r.href !== location.href) return;
    toast('Reloaded — waiting for the video to play, then copying…', 5000);
    const t0 = Date.now();
    while (Date.now() - t0 < 25000) {             // the video in the middle, once it has played a little
      await sleep(400);
      const t = centeredVideo();
      if (t && t.el.readyState >= 3 && t.el.currentTime > 1.5) return start(t, false, { again: true, mode: r.mode });
      if (t && t.el.paused && t.el.readyState >= 2) t.el.play().catch(() => {});
    }
    toast('The video didn\'t start — press play, then copy it', 6000);
  }

  // ---- per site: which copy method worked last time (so a site where only recording works records at once) ----
  const WINS = 'siteWins2';                     // (2.6.2: what older versions learned is not reused)
  async function siteWin() { try { return ((await chrome.storage.local.get({ [WINS]: {} }))[WINS] || {})[HOST] || null; } catch (_) { return null; } }
  async function siteNeedsRecording(el, pin) {
    if (S.onFail === 'ask' || !autoRecord(el)) return false;
    const w = await siteWin();
    return !!(w && w.m === 'record' && w.n >= 2 && w.n % 5 !== 0 && !!w.d === pin.urls.length > 0);
  }
  async function noteWin(m, d) {
    if (!m) return;
    try {
      const all = (await chrome.storage.local.get({ [WINS]: {} }))[WINS] || {};
      const old = all[HOST];
      all[HOST] = { m, d, n: old && old.m === m && !!old.d === d ? old.n + 1 : 1, t: Date.now() };
      const keep = Object.entries(all).sort((a, b) => b[1].t - a[1].t).slice(0, 200);
      await chrome.storage.local.set({ [WINS]: Object.fromEntries(keep) });
    } catch (_) {}
  }

  // ---- the dot on the copy button: 🟢 the player has it all · 🔵 can be downloaded directly · 🟡 part loaded · 🔴 will record
  const dots = new WeakMap();
  const DOT = { full: ['#48daaa', 'Fully loaded — copies instantly'], direct: ['#60c4ff', 'Can be downloaded directly — copies in seconds'],
    partial: ['#fbc669', 'Only part is loaded — the rest has to load first (or let it play to the end)'],
    none: ['#ff8695', 'Nothing captured from this player — it will be recorded (plays once in real time)'] };
  function hookStatus(v) {
    return new Promise(res => {
      const id = Math.random().toString(36).slice(2);
      const done = x => { clearTimeout(to); unl(); res(x); };
      const to = setTimeout(() => done(null), 800);
      const unl = hookOn(d => { if (d.id === id && d.vcp === 'stat') done(d); });
      hookSend({ vcp: 'status', id, src: v.currentSrc || v.src, msid: v.getAttribute('data-rc-ms') || '', wh: v.hasAttribute('data-rc-msh'), duration: v.duration });
    });
  }
  async function refreshDot(t) {
    const el = t && t.el; if (!el || t.type !== 'video') return;
    const d = dots.get(el); if (d && Date.now() - d.at < 1500) return;
    dots.set(el, { s: d && d.s, pct: d && d.pct, at: Date.now() });
    let s, pct = 0;
    if (rgIdOfPlayer(el) || SITE === 'reddit' || playingUrls(el).length) s = 'direct';
    else {
      const r = await hookStatus(el);
      const w = await siteWin();
      if (r && r.has && r.cover >= 0.97 && !r.cut) s = 'full';
      else if (r && r.mpd) s = 'direct';
      else if (resLog.length) s = 'direct';
      else if (r && r.has && r.cover > 0.01 && !(w && w.m === 'record' && w.n >= 2)) { s = 'partial'; pct = Math.round(r.cover * 100); }
      else s = 'none';
    }
    dots.set(el, { s, pct, at: Date.now() });
    if (curT && curT.el === el) setLabel();
  }

  // The same clip asked for in two tabs (or two players) at once is captured once: the second waits for its turn and then finds
  // the file in the library. A port does the queueing, so a closed page gives its turn away by itself.
  function takeTurn(key, job) {
    return new Promise((resolve, reject) => {
      let port = null, waited = false; const off = job.onCancel(() => { job.leave(); reject(cancelErr()); });
      job.leave = () => { off(); try { port?.disconnect(); } catch (_) {} port = null; };
      try { port = chrome.runtime.connect({ name: 'turn:' + key }); port.postMessage({ job: job.id }); } catch (_) { return resolve(false); }
      port.onDisconnect.addListener(() => { void chrome.runtime.lastError; port = null; resolve(waited); });
      port.onMessage.addListener(m => { if (m.wait) { waited = true; job.set('⏳ Another tab is saving this clip', 0.01); } else resolve(waited); });
    });
  }
  async function foundMeanwhile(key, form) {
    const look = f => send(Object.assign({ type: 'findKey', key }, f ? { form: f } : {})).catch(() => null);
    if (form !== 'both') { const r = await look(form); return r && r.found ? { done: r } : r && r.from && form === 'gif' ? { from: r.from, form } : null; }
    const v = await look('mp4'), g = await look('gif'), hasV = v && v.found, hasG = g && g.found;
    return hasV && hasG ? { done: v } : hasV ? { from: v.id, form: 'gif' } : hasG ? { from: g.id, form: 'mp4' } : null;
  }

  const runningJob = t => { const j = t && jobOf.get(t.el); return j && j.raw === rawKey(t) ? j : null; };
  async function start(t, force, opt = {}) {
    if (dead || !alive()) return goDead();
    const running = runningJob(t);
    if (running) {                                 // the other format, asked while this one is on its way: it follows
      const other = opt.form && opt.form !== 'both' && running.form && running.form !== 'both' && running.form !== opt.form;
      if (other && !running.also.has(opt.form)) { running.also.add(opt.form); setLabel(); return; }
      if (other) { running.also.delete(opt.form); setLabel(); return; }
      running.follow = true; running.cancel(); return;   // only this format: another one waiting behind it is still made
    }
    if (jobs.size >= MAX_JOBS) return toast(MAX_JOBS + ' copies are already running on this page — wait or cancel one', 4000);
    let mode = opt.mode || '', fromId = null, form = '';
    if (mode === 'gif' || mode === 'mp4' || mode === 'both') { opt = Object.assign({}, opt, { form: mode }); mode = ''; }
    if (mode !== 'edit' && F) form = F.captureForm(opt.form, S, HOST);
    const pin = opt.pin || Object.assign(pinOf(t), { name: guessTitle(t.el), gif: t.type !== 'video' || isGifSource(t.el), at: t.type === 'video' && isFinite(t.el.currentTime) ? t.el.currentTime : NaN },
      t.type === 'rg' ? null : { rg: t.type === 'video' ? rgIdOfPlayer(t.el) : null }), prefs = { keepSource: S.keepSource, keepSourceMB: S.keepSourceMB, gif: { gifPreset: S.gifPreset, gifQ: S.gifQ, gifTargetMB: S.gifTargetMB, gifLoop: S.gifLoop, gifCustom: S.gifCustom } };
    if (!opt.pin && t.type !== 'rg') { if (pin.rg) { pin.rgQ = rgQualityOf(t.el); pin.rgName = rgNameOf(t.el, pin.rg); } pin.src = sourceOf(t, pin.rg); }
    if (mode && t.type === 'img') {
      if (mode === 'edit') return toast('This is already a GIF — the GIF maker works on videos', 4000);
    }
    if (!opt.again && !force) {                    // already in the library? reuse it instead of copying again
      try {
        const k = await keyOfRaw(pin.fresh);         // the post this player showed at the click
        const find = async key => { const r = key ? await send({ type: 'findKey', key }) : null; return r && r.found ? r : null; };
        const isPic = r => /^image\//.test(r.mime || '');
        if (mode === 'edit') {                     // the GIF maker needs the video version
          let r = await find(k + '#video');
          if (!r) { r = await find(k); if (r && isPic(r)) r = null; }
          if (r) return openEditor(r.id, t.type === 'video' ? t.el.currentTime : NaN);
        } else if (form) {                         // an exact format: only a file that really is one counts
          const look = f => send({ type: 'findKey', key: k, form: f }), r = await look(form === 'both' ? 'mp4' : form), g = form === 'both' ? await look('gif') : null;
          const got = r && r.found ? r : null, got2 = g && g.found ? g : null;
          if (form === 'both' ? got && got2 : got) {
            if (got2) await send({ type: 'variantPick', id: got.id }).catch(() => {});
            if (opt.send) return sendToChat([got.id]);
            const chat = await lastChat(), acts = [];
            if (chat) acts.push({ label: '→ ' + chat.name, fn: () => sendToChat([got.id]) });
            const other = form === 'gif' ? 'mp4' : 'gif';
            acts.push(got2 ? { label: 'Use GIF', fn: () => selectFile(got2.id, 'gif') } : { label: (haveForm(k, other) ? 'Use ' : 'Make ') + FORM[other], fn: () => start(t, false, { form: other }) });
            acts.push({ label: 'Capture again', fn: () => start(t, false, { again: true, form }) });
            return toast(got2 ? '✓ Both formats are saved · MP4 selected' : '✓ ' + FORM[form] + ' selected · reused saved file · Alt+V to paste', 6000, acts);
          }
          if (form === 'both' && (got || got2)) { fromId = (got || got2).id; form = got ? 'gif' : 'mp4'; }
          // a GIF is made from the saved video. An MP4 is made from a saved GIF only when the source itself is a GIF;
          // otherwise the page still has the better original.
          else if (r && r.from && (form === 'gif' || t.type === 'img')) fromId = r.from;
        } else {
          const r = await find(k);
          if (r && opt.send) return sendToChat([r.id]);
          if (r) {
            const chat = await lastChat(), acts = [];
            if (chat) acts.push({ label: '→ ' + chat.name, fn: () => sendToChat([r.id]) });
            acts.push({ label: 'Copy again', fn: () => start(t, false, { again: true }) });
            return toast('✓ Already copied: ' + (r.name || 'clip') + ' — selected, press Alt+V to paste', 6000, acts);
          }
        }
      } catch (e) { if (e.message === DEAD) return; }
    }
    const job = new Job(guessTitle(t.el).slice(0, 40), t.el);
    job.pin = pin; job.prefs = prefs; job.raw = pin.raw; job.sendAfter = !!opt.send; job.form = form; job.also = new Set(); job.again = !!opt.again;
    let made = null;
    setLabel();
    try {
      if (!fromId && !force && !opt.again && await takeTurn(PRIV + (await keyOfRaw(pin.fresh)), job)) {
        job.check(); const got = await foundMeanwhile(await keyOfRaw(pin.fresh), form);
        if (got && got.done) { made = got.done; job.log.target = 'saved by another tab'; await afterCopy(made, '✓ Saved from another tab · Alt+V to paste', 6000, job); return; }
        if (got) { fromId = got.from; form = got.form; }
      }
      if (fromId) job.base = 0; made = await (fromId ? makeStored(fromId, form, '', pin.at, job) : copyTarget(t, force, job, mode, form)); if (t.type === 'video' && !fromId) noteWin(job.win, pin.urls.length > 0);
    }
    catch (err) {
      const m = String(err && err.message || err);
      job.log.error = m;
      if (isCancel(err) || job.cancelled) toast('Cancelled ✓', 2500);
      else if (err?.moved || (m !== DEAD && movedOn(t, pin))) toast('This video could not be saved in time: ' + MOVED + '. Go back to it and try again.', 9000, [{ label: 'Copy debug info', fn: () => copyText(reportOf(job.log)) }]);
      else if (m !== DEAD && t.type === 'video' && !force && !mode && autoRecord(t.el)) {
        job.log.fallback = 'record';
        toast('Instant copy didn\'t work — recording it instead (' + fmtDur(t.el.duration) + ')', 4000);
        setTimeout(() => start(t, true, { again: true, form, send: opt.send }), 50);
      } else if (m !== DEAD) {
        const acts = [{ label: 'Retry', fn: () => start(t, false, { again: true, mode, form }) }];
        if (t.type === 'video' && !force && NO_HELPER.test(m)) acts.unshift({ label: 'Reload & retry', fn: () => reloadRetry(mode || form) });
        if (t.type === 'video' && !force) acts.push({ label: 'Record instead', fn: () => start(t, true, { again: true, form }) });
        acts.push({ label: 'Copy debug info', fn: () => copyText(reportOf(job.log)) });
        toast((/^Instant copy/.test(m) ? m : 'Failed: ' + m), 15000, acts);
        if (unseen()) send({ type: 'copyDone', ok: false, reason: m.slice(0, 160) }).catch(() => {});   // you're looking elsewhere
      }
    } finally {
      job.leave?.();
      job.log.ms = Date.now() - job.t0;
      if (job.win) job.log.win = job.win;
      if (!S.noMeta) job.log.page = location.origin + location.pathname;
      send({ type: 'log', entry: job.log }).catch(() => {});
      job.end();
      if (curT && curT.el === t.el) setLabel();
      if (made && made.id && !job.cancelled) for (const f of job.also) makeStored(made.id, f, '', NaN, null, prefs);
      else if (job.cancelled && job.follow) for (const f of job.also) setTimeout(() => start(t, false, { form: f, pin }), 50);
    }
  }
  const reportOf = l => [
    'Reel Catcher ' + (chrome.runtime.getManifest ? chrome.runtime.getManifest().version : '') + ' · ' + l.at + ' · ' + l.site + ' (' + l.host + ')',
    'target: ' + (l.target || '?') + (l.input ? ' · captured ' + l.input.type + ' ' + (l.input.size / 1048576).toFixed(1) + ' MB' : ''),
    ...(l.steps || []).map(s => '  ' + (s.ok ? '✓' : '✗') + ' ' + s.name + ' ' + s.ms + ' ms' + (s.why ? ' — ' + s.why : '')),
    l.result ? 'result: ' + l.result.kind + ' ' + (l.result.size / 1048576).toFixed(1) + ' MB · ' + l.result.info : 'error: ' + (l.error || '?'),
    'total ' + l.ms + ' ms'].join('\n');
  async function copyText(text) {
    try { await navigator.clipboard.writeText(text); toast('Debug info copied — paste it to whoever is helping you', 3500); }
    catch (_) { toast('Could not copy (click the page first)', 3000); }
  }

  // ---- copy the current frame of a video as a picture (on the real clipboard: Ctrl+V works everywhere) ----
  async function frameBlob(video) {
    try {
      const w = video.videoWidth, h = video.videoHeight;
      if (!w || !h) throw new Error('no picture yet');
      const c = document.createElement('canvas'); c.width = w; c.height = h;
      c.getContext('2d').drawImage(video, 0, 0, w, h);
      return await new Promise((res, rej) => c.toBlob(b => b ? res(b) : rej(new Error('empty')), 'image/png'));
    } catch (e) {
      if (!TOP) throw new Error('open the video\'s own page to copy its frame');
      // the site doesn't let pages read this video's pixels: use a screenshot of the tab, cropped to the video
      const r = video.getBoundingClientRect(), v = visRect(r);
      const was = host ? host.style.display : '';
      if (host) host.style.display = 'none';
      await new Promise(res => requestAnimationFrame(() => requestAnimationFrame(res)));
      let shot;
      try { shot = await send({ type: 'captureTab' }); } finally { if (host) host.style.display = was; }
      if (!shot || !shot.ok) throw new Error('could not take a screenshot of this tab');
      const bmp = await createImageBitmap(await (await fetch(shot.url)).blob());
      const k = bmp.width / innerWidth, w = Math.round((v.right - v.left) * k), h = Math.round((v.bottom - v.top) * k);
      const c = document.createElement('canvas'); c.width = w; c.height = h;
      c.getContext('2d').drawImage(bmp, Math.round(v.left * k), Math.round(v.top * k), w, h, 0, 0, w, h);
      return await new Promise(res => c.toBlob(res, 'image/png'));
    }
  }
  async function copyFrame(video) {
    try {
      const p = frameBlob(video);
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': p })]);
      toast('🖼 Frame copied — paste it anywhere with Ctrl+V', 3500);
    } catch (e) {
      if (/focus|not allowed|activation|denied/i.test(e.message)) toast('Click below to copy the frame', 8000, [{ label: 'Copy frame', fn: () => copyFrame(video) }]);
      else toast('Could not copy the frame: ' + e.message, 6000);
    }
  }

  // ================= pasting =================
  // A shared page region can contain unrelated uploaders. Only assign files
  // directly when the editor owns one unambiguous input through its form.
  function findInput(target, scope, files, sure) {
    if (!scope || !isEditable(target) || target.closest('form') !== scope ||
        (target.form && target.form !== scope)) return null;
    // a form can also own fields that stand elsewhere on the page (form="…")
    const inputs = [...new Set([...scope.querySelectorAll('input[type="file"]'), ...[...(scope.elements || [])].filter(e => e.type === 'file')])];
    if (inputs.length !== 1) return null;
    const input = inputs[0];
    if (input.disabled || input.webkitdirectory || input.matches?.(':disabled,[aria-disabled="true"],[aria-disabled="true"] *,[inert] *') ||
        (input.form || input.closest('form')) !== scope || (files.length > 1 && !input.multiple)) return null;
    const accept = (input.accept || '').toLowerCase().split(',').map(x => x.trim()).filter(Boolean);
    for (const file of files) {
      const mime = file.type.toLowerCase().split(';')[0].trim();
      const family = mime.split('/')[0] + '/*';
      const ext = file.name.slice(file.name.lastIndexOf('.')).toLowerCase();
      if (accept.length && !accept.some(x => x === '*/*' || x === mime || x === family || x === ext)) { findInput.gif = files.length === 1 && family === 'video/*' && accept.some(x => /^(image\/\*|image\/gif|\.gif)$/.test(x)); return null; }
    }
    // "Profile photo", "Your CV", or a label nobody here understands: only after you say so
    const kind = globalThis.RCPlace ? RCPlace.field(input, scope, target) : { answer: 'yes' };
    if (kind.answer !== 'yes' && !sure) { findInput.ask = kind; return null; }
    return input;
  }
  function sendDrop(target, dt) {
    const zone = (target.closest && target.closest('[role="dialog"],[role="main"],form,main')) || target;
    const rect = target.getBoundingClientRect();
    const opts = { dataTransfer: dt, bubbles: true, cancelable: true, composed: true,
                   clientX: rect.left + rect.width / 2, clientY: rect.top + rect.height / 2 };
    let took = false;                              // allowing a drag is not taking the file: the answer to the drop itself counts
    for (const t of ['dragenter', 'dragover', 'drop']) { const ev = new DragEvent(t, opts); zone.dispatchEvent(ev); took = ev.defaultPrevented; }
    return took;
  }
  function sendPaste(target, dt) {
    target.focus && target.focus();
    const ev = new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true, composed: true });
    target.dispatchEvent(ev);
    return ev.defaultPrevented;
  }
  const deepActive = () => { let a = document.activeElement; while (a && a.shadowRoot && a.shadowRoot.activeElement) a = a.shadowRoot.activeElement; return a; };
  const extOf = mime => /gif/.test(mime) ? 'gif' : /mp4/.test(mime) ? 'mp4' : /webm/.test(mime) ? 'webm' : 'bin';
  function tgComposer(target) {
    const c = target && target.closest && target.closest('div[contenteditable]');
    if (c && (/^editable-(message-text|message-text-modal|story-input-text)$/.test(c.id) || c.classList.contains('input-message-input'))) return c;
    for (const sel of ['#editable-message-text-modal', '#editable-message-text', '.input-message-input[contenteditable="true"]', '.input-message-input']) {
      const list = [...document.querySelectorAll(sel)].filter(el => el.isConnected && el.getClientRects().length > 0);
      if (list.length) return list[list.length - 1];
    }
    return null;
  }
  // where to paste: the right-clicked spot, the focused box, the box you used last, or the page's only/lowest box
  function pasteTarget(fromMenu) {
    if (fromMenu && ctxTarget && ctxTarget.isConnected) return ctxTarget;
    const a = deepActive();
    if (isEditable(a)) return a;
    if (lastEditable && visible(lastEditable)) return lastEditable;
    const boxes = [...document.querySelectorAll('[contenteditable="true"],[contenteditable=""],textarea')].filter(visible);
    if (boxes.length > 1 && SITE !== 'tg') return null;         // which one is yours to say
    if (boxes.length) return boxes.sort((x, y) => y.getBoundingClientRect().bottom - x.getBoundingClientRect().bottom)[0];
    return a || document.body;
  }

  async function pasteLink(target, id) {
    const r = await send({ type: 'get', metaOnly: true, id: id || undefined });
    const c = r && r.clip;
    if (r && r.big) send({ type: 'drop', big: r.big }).catch(() => {});
    if (!c) { toast('Nothing copied (or it expired)'); return { ok: false, reason: 'nothing to paste' }; }
    if (!c.src) { toast('No link was saved for this clip'); return { ok: false, reason: 'no link saved' }; }
    const dt = new DataTransfer(); dt.setData('text/plain', c.src);
    if (!sendPaste(target, dt)) {
      target.focus && target.focus();
      if (!document.execCommand('insertText', false, c.src) && 'value' in target) target.value += c.src;
    }
    toast('🔗 Link pasted');
    return { ok: true };
  }

  let pendingPaste = null;
  // Recheck the document and composer just before attaching, even for an already-cached file.
  function pasteDestination(fromMenu) {
    const target = pasteTarget(fromMenu), href = location.href, initialFocus = deepActive();
    if (!target) throw new Error('There are several message boxes here. Click the one you mean, then paste again.');
    const scope = target?.closest('[role="dialog"],form,[role="main"],main');
    // Some chat pages keep the address and the message box when you open another conversation: place.js knows the title above the box.
    const place = globalThis.RCPlace ? RCPlace.conversation(target) : { moved: () => false }, seen = visible(target);
    const check = () => {
      const focus = deepActive();
      if (location.href !== href || place.moved() || (seen && !visible(target)) || !target?.isConnected || pasteTarget(fromMenu) !== target ||
          (fromMenu && focus !== initialFocus && focus !== target && isEditable(focus)) ||
          (scope && !scope.contains(target)) || (SITE === 'fb' && !visible(target))) {
        throw new Error('The destination changed, so nothing was attached. Your clip is kept: select the intended chat and paste again.');
      }
    };
    return { target, check, scope };
  }
  // every paste is noted in the Debug report too (where it went, what the page did with it)
  // ids: several clips at once (one message with all of them — Telegram makes an album) · o.force: paste even if
  // this clip was sent to this chat before · o.basket: the "To send" basket is being pasted (emptied after)
  async function paste(mode, fromMenu, id, ids, o = {}) {
    const L = { at: new Date().toISOString(), site: SITE, host: HOST, target: 'paste (' + mode + (ids && ids.length > 1 ? ' ×' + ids.length : '') + ')', steps: [], t0: Date.now() };
    if (pendingPaste) return { ok: false, reason: 'A paste is already in progress' };
    const run = pendingPaste = new Job(SITE === 'fb' ? 'Facebook / Messenger' : 'Paste');
    // Skip the progress UI on fast, local pastes.
    run.pill.style.display = 'none';
    const delay = setTimeout(() => { run.pill.style.display = ''; if (run.text === 'Starting…') run.set('Preparing clip'); }, 400);
    const items = [];
    let res;
    try {
      res = await pasteNow(mode, fromMenu, id, L, ids, o, run, items);
      return res;
    } catch (e) {
      const reason = run.cancelled || isCancel(e) ? 'Paste cancelled' : 'Paste stopped. ' + e.message;
      toast(reason, 6000);
      res = { ok: false, reason };
      return res;
    } finally {
      clearTimeout(delay);
      run.end(); pendingPaste = null;
      for (const { r } of items) if (r.big) send({ type: 'drop', big: r.big }).catch(() => {});
      L.ms = Date.now() - L.t0; delete L.t0;
      if (res && res.ok) L.result = { kind: 'pasted', size: L.size || 0, info: res.how || 'ok' }; else L.error = (res && res.reason) || 'failed';
      if (!S.noMeta) L.page = location.origin + location.pathname;
      send({ type: 'log', entry: L }).catch(() => {});
    }
  }
  const fileBase = (c, ext) => (c.name || '').replace(/[^\x20-\x7E]/g, '').replace(/[\\/:*?"<>|]+/g, '').trim().slice(0, 50) || (ext === 'gif' ? 'image' : 'video');
  const ago = t => { const m = Math.round((Date.now() - t) / 60000); return m < 1 ? 'just now' : m < 60 ? m + ' min ago' : m < 1440 ? Math.round(m / 60) + ' h ago' : Math.round(m / 1440) + ' d ago'; };
  async function pasteNow(mode, fromMenu, id, L, ids, o, run, items) {
    const { target, check, scope } = pasteDestination(fromMenu);
    const st = (name, ok, why, t0) => L.steps.push({ name, ok, ms: t0 ? Date.now() - t0 : 0, why });
    if (mode === 'link') return pasteLink(target, id || (ids && ids[0]));
    const wantFit = SITE === 'tg' && S.tgFit !== false;
    const list = ids && ids.length ? ids.slice(0, 10) : [id || undefined];
    // 0. what will happen, before anything is converted (several clips, or Settings → "Ask before optimizing")
    if (!o.planned && (S.pasteConfirm === true || list.length > 1)) {
      const p = await send({ type: 'pastePlan', ids: list, form: o.form, maxMB: o.maxMB, fit: wantFit ? 'tg' : 'site', here: location.href, estimate: S.pasteConfirm === true }).catch(() => null);
      run.check(); check();
      if (p && p.ok) {
        const lost = p.items.filter(x => x.missing).length;
        if (lost) throw new Error(lost + ' of these ' + p.items.length + ' clips ' + (lost > 1 ? 'are' : 'is') + ' missing or expired. The selection is kept, nothing was pasted.');
        const work = p.items.filter(x => x.convert);
        if (S.pasteConfirm === true && work.length) {
          const again = extra => { try { check(); } catch (err) { return toast(err.message, 6000); } return paste(mode, fromMenu, null, p.items.map(x => x.id), Object.assign({}, o, { planned: true }, extra)); };
          const w = work[0], over = p.items.some(x => x.over), acts = [{ label: 'Optimize & paste', fn: () => again({}) }];
          if (!over) acts.push({ label: 'Original', fn: () => again({ form: 'original' }) });
          acts.push({ label: 'Cancel', fn: () => {} });
          st('ask-first', false, work.length + ' of ' + p.items.length);
          toast((work.length > 1 ? work.length + ' clips need optimizing' : F.size(w.bytes) + ' ' + w.from + (w.limit ? ' · limit ' + w.limit + ' MB' : '') + ' → ' + w.to + (w.estimate ? ' about ' + F.size(w.estimate) : w.limit ? ' up to ' + w.limit + ' MB' : '') + ' · ' + w.audio) + (over ? '. The original is too large for this site.' : ''), 30000, acts);
          return { ok: false, reason: 'asked first' };
        }
      }
    }
    // 1. the clips (each made Telegram-ready / shrunk to the site's limit if needed)
    for (const one of list) {
      run.check(); check();
      const t0 = Date.now();
      const r = await send({ type: 'get', id: one, fit: wantFit ? 'tg' : 'site', form: o.form, maxMB: o.maxMB, here: location.href, token: run.id });
      if (r?.fitError) throw new Error(r.fitError);
      st('get', !!(r && r.clip), r && r.clip ? (r.fitted === 'size' ? 'shrunk to fit ' + r.limit + ' MB' : r.fitted ? 'made Telegram-ready' : '') : 'nothing to paste', t0);
      if (!r || !r.clip) {
        if (list.length > 1) throw new Error('A selected clip is missing or expired. Check the selection and try again.');
        continue;
      }
      items.push({ r, c: r.clip, mime: r.mime || r.clip.mime });
    }
    run.check(); check();
    if (!items.length) { toast('Nothing copied (or it expired)'); return { ok: false, reason: 'nothing to paste' }; }
    // 2. sent to this chat before? (Settings → Sending) — ask first
    const before = items.filter(x => x.r.sentHere);
    if (before.length && !o.force) {
      const again = () => {
        try { check(); } catch (err) { return toast(err.message, 6000); }
        // Retry only the clip IDs the user just confirmed.
        return paste(mode, fromMenu, null, items.map(x => x.c.id), { ...o, force: true });
      };
      st('already-sent', false, before.length + ' of ' + items.length);
      toast(items.length === 1 ? '⚠ You already sent this here (' + ago(before[0].r.sentHere) + ')'
        : '⚠ ' + before.length + ' of these ' + items.length + ' clips were already sent here', 9000, [{ label: 'Paste anyway', fn: again }, { label: 'Cancel', fn: () => {} }]);
      return { ok: false, reason: 'already sent here — asked first' };
    }
    // 3. the files
    const dt = new DataTransfer();
    let note = '', total = 0;
    for (const x of items) {
      const t0 = Date.now();
      run.check();
      const got = await takeBlob(x.r, x.mime, run), blob = got.blob;
      x.r.big = null;
      if (!blob.size || (x.r.limit && blob.size > Math.floor(x.r.limit * 1_000_000))) {
        throw new Error('Could not verify the final file size. The original is unchanged.');
      }
      const head = new Uint8Array(await blob.slice(0, 12).arrayBuffer()), real = head[0] === 0x47 && head[1] === 0x49 && head[2] === 0x46 ? 'gif' : head[4] === 0x66 && head[5] === 0x74 && head[6] === 0x79 && head[7] === 0x70 ? 'mp4' : '';
      if ((x.mime === 'image/gif') !== (real === 'gif') || (x.r.form === 'gif' && real !== 'gif') || (/^(mp4|loop|muted)$/.test(x.r.form || '') && real !== 'mp4')) throw new Error('The file is not the format it says it is. Nothing was pasted.');
      st('transfer', true, (blob.size / 1048576).toFixed(1) + ' MB ' + x.mime + ' · ' + got.how, t0); total += blob.size;
      const ext = extOf(x.mime);
      dt.items.add(new File([blob], fileBase(x.c, ext) + '.' + ext, { type: x.mime }));
      if (items.length === 1) {
        if (x.r.fitted === 'size') note = ' · ' + (x.r.comparison || (blob.size / 1e6).toFixed(2) + ' MB');
        else if (x.r.fitted) note = ' · optimized for Telegram';
        if (formIs(x.c.mime) === 'gif' && real === 'mp4') note += ' · sent as MP4 (the GIF is unchanged)';
      }
    }
    run.check(); check();
    L.size = total;
    const c = items[0].c;
    const label = items.length > 1 ? items.length + ' clips' : (!S.privacy && !PRIV && c.name) || (extOf(items[0].mime) === 'gif' ? 'GIF' : 'video');
    const after = async (msg, how, sure = true) => {           // "after pasting" rules, sent-here notes, the basket; only when the page took it
      let extra = '';
      if (sure) try {
        const p = await send({ type: 'pasted', ids: items.map(x => x.c.id), basket: !!o.basket, here: location.href, proven: how === 'file input' });
        if (p && p.removed) extra = ' · removed from the list (undo in the popup)';
        else if (p && p.leavesIn) extra = ' · ' + (items.length > 1 ? 'they leave' : 'it leaves') + ' the list in ' + (p.leavesIn >= 60 ? p.leavesIn / 60 + ' h' : p.leavesIn + ' min');
        if (o.basket) extra += ' · "To send" emptied';
      } catch (_) {}
      toast(msg + note + extra, note || extra ? 7000 : 3500);
      return { ok: true, how };
    };
    if (mode === 'drop') {
      if (sendDrop(target, dt)) return after('Drop sent: ' + label + ' — check that it is there', 'drop');
      toast('This page did not take the drop. Your clip is kept.', 6000); return { ok: false, reason: 'the page did not take the drop' };
    }
    if (SITE === 'tg') {
      const box = tgComposer(target);
      const desc = el => el ? el.tagName.toLowerCase() + (el.id ? '#' + el.id : '') + (el.className && typeof el.className === 'string' ? '.' + el.className.trim().split(/\s+/).slice(0, 2).join('.') : '') : 'none';
      if (!box) {
        st('tg-composer', false, 'no message box found');
        toast('Open a chat and click its message box first', 7000);
        return { ok: false, reason: 'no Telegram message box' };
      }
      // Telegram takes a pasted file only when its message box really has focus; both versions answer at once
      let took = sendPaste(box, dt);
      st('tg-paste', took, desc(box) + (deepActive() === box ? '' : ' (focus elsewhere: ' + desc(deepActive()) + ')'));
      if (!took) {                                  // focus it properly (caret inside) and try once more
        box.focus();
        try { const sel = getSelection(); sel.selectAllChildren(box); sel.collapseToEnd(); } catch (_) {}
        await new Promise(res => requestAnimationFrame(() => setTimeout(res, 40)));
        run.check(); check();
        took = sendPaste(box, dt);
        st('tg-paste-retry', took, deepActive() === box ? 'focused' : 'focus elsewhere: ' + desc(deepActive()));
      }
      if (took) return after('Pasted: ' + label + ' — review it and press Send', 'telegram paste');
      toast('Telegram did not take the paste — open a chat you can send media to, click its message box and try again. If it keeps happening, use “Debug report” in the Reel Catcher popup', 9000);
      return { ok: false, reason: 'Telegram did not take it' };
    }
    if (SITE === 'ig') { const took = sendPaste(target, dt); return after('Pasted: ' + label + (took ? '' : ' — check that it is there'), 'instagram paste', took); }
    findInput.gif = false; findInput.ask = null;
    const inp = findInput(target, scope, dt.files, o.into);
    if (inp) {
      const mine = [...(inp.files || [])];
      if (mine.length && !o.over) {                 // a file is already chosen there: never replace it unasked
        const what = mine.length > 1 ? mine.length + ' files are' : '“' + mine[0].name.slice(0, 40) + '” is';
        const go = () => { try { check(); } catch (err) { return toast(err.message, 6000); } return paste(mode, fromMenu, null, items.map(x => x.c.id), { ...o, over: true, force: true }); };
        toast(what + ' already chosen in this form.', 12000, [{ label: (inp.multiple ? 'Add to ' : 'Replace ') + (mine.length > 1 ? 'them' : 'it'), fn: go }, { label: 'Cancel', fn: () => {} }]);
        return { ok: false, reason: 'a file is already chosen there — asked first' };
      }
      if (mine.length && inp.multiple) { const both = new DataTransfer(); for (const f of [...mine, ...dt.files]) both.items.add(f); inp.files = both.files; }
      else inp.files = dt.files;
      inp.dispatchEvent(new Event('input', { bubbles: true }));
      inp.dispatchEvent(new Event('change', { bubbles: true }));
      return after('Attached: ' + label + ' — review it and press send', 'file input');
    }
    if (sendPaste(target, dt)) return after('Pasted: ' + label, 'paste');
    if (SITE === 'fb') throw new Error('Click the message box and try again, or use Alt+Shift+V for drop mode.');
    if (findInput.gif && items.length === 1) { toast('This form takes pictures, not videos.', 10000, [{ label: 'Paste as GIF', fn: () => { try { check(); } catch (err) { return toast(err.message, 6000); } return paste(mode, fromMenu, c.id, null, { ...o, form: 'gif' }); } }]); return { ok: false, reason: 'the form takes pictures, not videos' }; }
    if (findInput.ask) {
      const what = findInput.ask.name, go = () => { try { check(); } catch (err) { return toast(err.message, 6000); } return paste(mode, fromMenu, null, items.map(x => x.c.id), { ...o, into: true, force: true }); };
      toast('Is this form\'s file field meant for your clip?' + (what ? ' It is called “' + what + '”.' : ''), 12000, [{ label: 'Attach it there', fn: go }, { label: 'Cancel', fn: () => {} }]);
      return { ok: false, reason: 'not sure that file field is for attachments — asked first' };
    }
    toast('Paste was not accepted. Try Alt+Shift+V to drop the file.', 5000, c.src && items.length === 1 ? [{ label: 'Paste link instead', fn: () => pasteLink(target, c.id) }] : []);
    return { ok: false, reason: 'the page did not take the file' };
  }

  // ================= Alt+G: pick a clip right here (like a GIF keyboard) =================
  const picker = { open: false };
  function openPicker() {
    ui();
    if (!picker.el) {
      const el = document.createElement('div'); el.className = 'pick';
      const top = document.createElement('div'); top.className = 'top';
      const inp = document.createElement('input'); inp.placeholder = 'Search clips…'; inp.setAttribute('aria-label', 'Search clips'); inp.spellcheck = false;
      const tabs = document.createElement('div'); tabs.className = 'tabs';
      const mkTab = (k, txt) => { const b = document.createElement('button'); b.className = 'tab'; b.dataset.k = k; b.textContent = txt; tabs.appendChild(b); return b; };
      mkTab('recent', 'Recent'); mkTab('fav', 'Saved'); mkTab('basket', 'Queue').classList.add('bk');
      top.append(inp, tabs);
      const grid = document.createElement('div'); grid.className = 'grid';
      const hint = document.createElement('div'); hint.className = 'hint'; hint.textContent = '↑↓←→ · Enter paste · Shift+Enter as GIF · Ctrl+Enter as MP4 · Alt+Enter link · Ctrl+Space / Ctrl+click: several · Tab · Esc';
      el.append(top, grid, hint);
      shadow.appendChild(el);
      Object.assign(picker, { el, inp, grid, tabs, tab: 'recent', sel: 0, items: [] });
      tabs.addEventListener('mousedown', e => e.preventDefault());
      tabs.addEventListener('click', e => { const b = e.target.closest('.tab'); if (b) { picker.tab = b.dataset.k; picker.sel = 0; renderPicker(); } });
      grid.addEventListener('mousedown', e => e.preventDefault());
      grid.addEventListener('click', e => {
        const t = e.target.closest('.tile'); if (!t) return;
        if (e.ctrlKey || e.metaKey) return markAt(+t.dataset.i);
        pickAt(+t.dataset.i, e.shiftKey ? 'gif' : e.altKey ? 'link' : 'paste');
      });
      grid.addEventListener('mouseover', e => { const t = e.target.closest('.tile'); if (t && picker.hover !== +t.dataset.i) { picker.hover = +t.dataset.i; animTile(picker.hover); } });
      grid.addEventListener('mouseleave', () => { picker.hover = undefined; animTile(picker.sel); });
      inp.addEventListener('input', e => { e.stopPropagation(); picker.sel = 0; renderPicker(); });
      el.addEventListener('focusout', () => setTimeout(() => { if (picker.open && !shadow.activeElement) closePicker(false); }, 0));
    }
    picker.target = pasteTarget(false);
    picker.open = true; picker.marked = new Set();
    picker.inp.value = '';
    picker.el.classList.toggle('priv', !!S.privacy);
    picker.el.style.display = 'flex';
    const r = picker.target && picker.target !== document.body ? picker.target.getBoundingClientRect() : null;
    const vw = document.documentElement.clientWidth || innerWidth;       // without the scrollbar
    const w = Math.min(440, vw * 0.94), h = Math.min(420, innerHeight * 0.7);
    const left = r ? clamp(r.left, 8, vw - w - 8) : (vw - w) / 2;
    const top = r ? (r.top - h - 10 > 8 ? r.top - h - 10 : clamp(r.bottom + 10, 8, innerHeight - h - 8)) : innerHeight - h - 24;
    picker.el.style.left = left + 'px'; picker.el.style.top = top + 'px';
    picker.inp.focus();
    const session = picker.marked;
    send({ type: 'list', here: location.href }).then(l => {
      if (!picker.open || picker.marked !== session) return;
      const all = ((l && l.clips) || []).concat((l && l.favs) || []), byId = new Map(all.map(c => [c.id, c]));
      picker.data = { recent: (l && l.clips) || [], fav: (l && l.favs) || [], basket: ((l && l.basket) || []).map(id => byId.get(id)).filter(Boolean) };
      if (picker.tab === 'basket' && !picker.data.basket.length) picker.tab = 'recent';
      if (!picker.data.recent.length && picker.data.fav.length) picker.tab = 'fav';
      renderPicker();
      loadStrips(picker.data.recent.concat(picker.data.fav));
    }).catch(() => {});
  }
  // ---- moving previews: a strip of frames per clip (made by the extension), played on the chosen / pointed-at tile.
  // Drawn from an ImageBitmap on a canvas, so a site's picture rules (CSP) can't block it.
  const strips = new Map();                        // clip id -> { bmp, n }
  let anim = null;
  async function loadStrips(list) {
    const session = picker.marked;
    const ids = list.filter(c => c.strip && !strips.has(c.id)).map(c => c.id);
    if (!ids.length) return;
    let r = null;
    try { r = await send({ type: 'strips', ids }); } catch (_) {}
    for (const [id, x] of Object.entries((r && r.strips) || {})) {
      try {
        if (!picker.open || picker.marked !== session) return;
        const bin = atob(x.strip.split(',')[1]), u8 = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
        const bmp = await createImageBitmap(new Blob([u8], { type: 'image/jpeg' }));
        if (!picker.open || picker.marked !== session) { bmp.close(); return; }
        strips.set(id, { bmp, n: x.n || 8 });
      } catch (_) {}
    }
    if (picker.open) { stills(); animTile(picker.hover !== undefined ? picker.hover : picker.sel); }
  }
  // tiles with no cover picture show the first frame of their preview
  function stills() {
    [...picker.grid.children].forEach((tile, i) => {
      const c = picker.items[i], s = c && strips.get(c.id);
      if (!s || !tile.classList.contains('tile') || tile.style.backgroundImage || tile.querySelector('canvas.still')) return;
      const cv = document.createElement('canvas'); cv.className = 'still';
      const dpr = Math.min(2, devicePixelRatio || 1);
      cv.width = Math.max(1, Math.round(tile.clientWidth * dpr)); cv.height = Math.max(1, Math.round(tile.clientHeight * dpr));
      const fw = s.bmp.width / s.n, fh = s.bmp.height, k = Math.max(cv.width / fw, cv.height / fh), sw = cv.width / k, sh = cv.height / k;
      cv.getContext('2d').drawImage(s.bmp, (fw - sw) / 2, (fh - sh) / 2, sw, sh, 0, 0, cv.width, cv.height);
      tile.prepend(cv);
    });
  }
  function stopAnim() { if (anim) { clearInterval(anim.t); if (anim.cv) anim.cv.remove(); anim = null; } }
  function animTile(i) {
    const c = picker.items[i], tile = picker.grid && picker.grid.children[i];
    if (anim && anim.tile === tile && tile && tile.isConnected) return;
    stopAnim();
    const s = c && strips.get(c.id);
    if (!s || !tile || !tile.classList.contains('tile') || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const cv = document.createElement('canvas'); cv.className = 'anim';
    const dpr = Math.min(2, devicePixelRatio || 1);
    cv.width = Math.max(1, Math.round(tile.clientWidth * dpr)); cv.height = Math.max(1, Math.round(tile.clientHeight * dpr));
    tile.prepend(cv);
    const ctx = cv.getContext('2d'), fw = s.bmp.width / s.n, fh = s.bmp.height;
    const k = Math.max(cv.width / fw, cv.height / fh), sw = cv.width / k, sh = cv.height / k;
    let f = 0;
    const draw = () => { ctx.drawImage(s.bmp, f * fw + (fw - sw) / 2, (fh - sh) / 2, sw, sh, 0, 0, cv.width, cv.height); f = (f + 1) % s.n; };
    draw();
    anim = { tile, cv, t: setInterval(draw, 260) };
  }
  function closePicker(restore = true) {
    if (!picker.open) return;
    stopAnim();
    picker.open = false; picker.el.style.display = 'none';
    for (const { bmp } of strips.values()) bmp.close();
    strips.clear();
    picker.grid.replaceChildren(); picker.data = null; picker.items = []; picker.inp.value = '';
    if (restore && picker.target && picker.target.focus && picker.target !== document.body) picker.target.focus();
  }
  function renderPicker() {
    const q = picker.inp.value.trim().toLowerCase();
    picker.tabs.querySelectorAll('.tab').forEach(b => b.classList.toggle('on', b.dataset.k === picker.tab));
    const nb = picker.data ? picker.data.basket.length : 0, bk = picker.tabs.querySelector('.bk');
    bk.classList.toggle('has', nb > 0); bk.textContent = 'Queue ' + nb; bk.title = 'To send: Enter pastes all ' + nb + ' together';
    const all = (picker.data && picker.data[picker.tab]) || [];
    picker.items = all.filter(c => !q || (c.name + ' ' + (c.tags || '') + ' ' + (c.site || '')).toLowerCase().includes(q));
    picker.sel = clamp(picker.sel, 0, Math.max(0, picker.items.length - 1));
    stopAnim(); picker.hover = undefined;
    picker.grid.textContent = '';
    if (!picker.items.length) {
      const e = document.createElement('div'); e.className = 'empty';
      e.textContent = !picker.data ? 'Loading…' : q ? 'Nothing matches “' + q + '”' : picker.tab === 'fav' ? 'No favourites yet — star clips in the popup'
        : picker.tab === 'basket' ? 'Nothing to send — after a copy press “＋ To send”' : 'Nothing copied yet';
      picker.grid.appendChild(e); return;
    }
    picker.items.forEach((c, i) => {
      const t = document.createElement('div'); t.className = 'tile' + (i === picker.sel ? ' sel' : ''); t.dataset.i = i;
      if (/^data:image\/[a-z]+;base64,/.test(c.thumb)) t.style.backgroundImage = 'url("' + c.thumb + '")';
      t.title = c.name;
      const k = document.createElement('span'); k.className = 'k'; const act = (c.variants || []).find(v => v.id === c.pick) || c, forms = [...new Set((c.variants || [c]).map(v => formIs(v.mime)))].filter(Boolean);
      k.textContent = forms.length > 1 ? (formIs(act.mime) === 'gif' ? 'GIF + MP4' : 'MP4 + GIF') : /gif/.test(act.mime) ? 'GIF' : c.kind === 'gif' ? 'LOOP' : 'VIDEO';
      const n = document.createElement('div'); n.className = 'n'; n.textContent = c.name;
      t.append(k, n);
      if (picker.marked.has(c.id)) { t.classList.add('mk'); const m = document.createElement('span'); m.className = 'm'; m.textContent = '✓'; t.appendChild(m); }
      if (c.sentHere) { const h = document.createElement('span'); h.className = 'sh'; h.textContent = '✓ sent here'; h.title = 'You already sent this to this chat'; t.appendChild(h); }
      if (c.dur > 0) { const d = document.createElement('span'); d.className = 'd'; const s2 = Math.max(1, Math.round(c.dur)); d.textContent = Math.floor(s2 / 60) + ':' + String(s2 % 60).padStart(2, '0'); t.appendChild(d); }
      picker.grid.appendChild(t);
    });
    const s = picker.grid.children[picker.sel]; if (s && s.scrollIntoView) s.scrollIntoView({ block: 'nearest' });
    stills(); animTile(picker.sel);
  }
  // how: 'paste' (Enter) · 'gif' (Shift+Enter: as a GIF) · 'link' (Alt+Enter: the original post's link)
  function markAt(i) {
    const c = picker.items[i]; if (!c) return;
    if (picker.marked.has(c.id)) picker.marked.delete(c.id); else picker.marked.add(c.id);
    picker.sel = i; renderPicker();
  }
  function pickAt(i, how = 'paste') {
    const c = picker.items[i];
    if (!c) return;
    const target = picker.target, items = picker.items, file = x => x.pick || x.id, best = f => (c.variants || []).find(v => formIs(v.mime) === f && !v.edit) || (c.variants || []).find(v => v.id === file(c)) || c;
    const basket = picker.tab === 'basket' && how === 'paste', marked = how === 'paste' && !basket ? [...picker.marked] : [];
    closePicker(true);
    send({ type: 'select', id: file(c) }).catch(() => {});
    const go = how === 'gif' || how === 'mp4' ? pasteAsGif({ id: best(how).id, mime: best(how).mime, name: c.name }, how)
      : basket ? paste('paste', false, null, items.map(file), { basket: true })      // "To send": all of them, together
      : marked.length ? paste('paste', false, null, (marked.includes(c.id) ? marked : marked.concat(c.id)).map(id => file(items.find(x => x.id === id) || { id })))
      : paste(how === 'link' ? 'link' : 'paste', false, file(c));
    Promise.resolve(go).catch(e => toast('Paste failed: ' + e.message, 6000));
    if (target && target.focus) target.focus();
  }
  // keys chosen in Settings → Keyboard come first (choosing one that was taken moves it here, after you agreed to that)
  window.addEventListener('keydown', e => {
    if (!e.isTrusted || e.repeat || dead || picker.open) return;
    const act = B?.actionFor?.(e); if (!act) return;
    e.preventDefault(); e.stopImmediatePropagation(); runAction(act);
  }, true);
  function runAction(act) {
    if (act === 'menu') return keyMenu();
    if (/^capture-/.test(act)) copyHover({ form: act.slice(8) });
    else if (/^paste-/.test(act)) paste('paste', false, null, null, { form: act.slice(6) }).catch(e => toast('Paste failed: ' + e.message, 6000));
    else if (act === 'picker') openPicker();
  }
  function keyMenu() {
    if (menuOpen) return closeMenu();
    const t = (Date.now() - lastMove < 5000 ? targetAt(mx, my).t : null) || (TOP ? centeredVideo() : null);
    if (!t) { if (TOP) toast('No video found. Point at one first.'); return; }
    ui(); cur = t.el; curT = t; btn.style.display = 'block'; lastPos = ''; setLabel(); showTools(t); place(cur.getBoundingClientRect()); openMenu(true);
  }
  // while the picker is open the page doesn't see your keys (chat apps would grab them for their own box)
  window.addEventListener('keydown', e => {
    if (!e.isTrusted) return;
    if (!picker.open) {
      if (e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey && e.code === 'KeyG' && !dead) { e.preventDefault(); e.stopImmediatePropagation(); openPicker(); }
      return;
    }
    e.stopImmediatePropagation();
    const cols = Math.max(1, Math.round(picker.grid.clientWidth / 104));
    const mv = d => { e.preventDefault(); picker.sel = clamp(picker.sel + d, 0, picker.items.length - 1); renderPicker(); };
    if (e.key === 'Escape') { e.preventDefault(); closePicker(true); }
    else if (e.key === 'Enter') { e.preventDefault(); pickAt(picker.sel, e.shiftKey ? 'gif' : e.ctrlKey || e.metaKey ? 'mp4' : e.altKey ? 'link' : 'paste'); }
    else if (e.key === 'Tab') {
      e.preventDefault();
      const order = ['recent', 'fav'].concat(picker.data && picker.data.basket.length ? ['basket'] : []);
      picker.tab = order[(order.indexOf(picker.tab) + (e.shiftKey ? order.length - 1 : 1)) % order.length]; picker.sel = 0; renderPicker();
    }
    else if (e.key === ' ' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); markAt(picker.sel); }
    else if (e.key === 'ArrowRight') mv(1);
    else if (e.key === 'ArrowLeft') mv(-1);
    else if (e.key === 'ArrowDown') mv(cols);
    else if (e.key === 'ArrowUp') mv(-cols);
  }, true);
  ['keyup', 'keypress', 'beforeinput', 'compositionstart', 'compositionend'].forEach(t =>
    window.addEventListener(t, e => { if (picker.open && host && e.composedPath().includes(host)) e.stopImmediatePropagation(); }, true));
  document.addEventListener('mousedown', e => { if (picker.open && !e.composedPath().includes(host)) closePicker(false); }, true);

  // ================= messages from the extension =================
  const claimPaste = token => send({ type: 'claimPaste', token }).then(r => !!(r && r.first), () => false);
  function copyHover(opt = {}) {
    if (dead) return;
    if (!loaded) return void settled.then(() => copyHover(opt));
    let t = Date.now() - lastMove < 5000 ? targetAt(mx, my).t : null;
    if (!t && TOP) t = centeredVideo();
    if (t) start(t, false, opt); else if (TOP) toast('No video found — point at one' + (opt.form ? ' and try again' : ', then press ' + (opt.send ? 'Alt+Shift+C' : 'Alt+C')));
  }
  // Alt+Shift+C: copy the video you point at and send it to the chat you pasted into last (handled here: the browser
  // gives an extension only four suggested shortcuts)
  window.addEventListener('keydown', e => {
    if (!e.isTrusted) return;
    if (e.altKey && e.shiftKey && !e.ctrlKey && !e.metaKey && e.code === 'KeyC' && !e.repeat && !dead && !picker.open) {
      e.preventDefault(); e.stopImmediatePropagation(); copyHover({ send: true });
    }
  }, true);
  // shortcuts the browser did not assign (Opera GX and some Edge setups skip them): the page handles the keys itself
  let kbMissing = {};
  try {
    chrome.storage.local.get({ kbMissing: {} }).then(v => { kbMissing = v.kbMissing || {}; }).catch(() => {});
    chrome.storage.onChanged.addListener((ch, area) => { if (area === 'local' && ch.kbMissing) kbMissing = ch.kbMissing.newValue || {}; });
  } catch (_) {}
  function runShortcut(command) {
    if (!loaded) return void settled.then(() => runShortcut(command));
    if (command === 'wipe-all') send({type:'wipeNow'}).then(() => toast('Everything wiped'), () => {});
    else if (command === 'copy-hovered') copyHover();
    else if (command === 'paste-video' || command === 'drop-video') {
      paste(command === 'drop-video' ? 'drop' : 'paste', false).catch(e => toast('Paste failed: ' + e.message, 6000));
    }
  }
  window.addEventListener('keydown', e => {
    if (!e.isTrusted || !e.altKey || e.ctrlKey || e.metaKey || dead || e.repeat) return;
    const command = B?.commandFor?.(e);
    if (!command || !kbMissing[command]) return;
    e.preventDefault(); e.stopImmediatePropagation();
    runShortcut(command);
  }, true);
  const inFrame = () => /^(IFRAME|FRAME|OBJECT|EMBED)$/.test(document.activeElement?.tagName || '');
  const ownsFocus = () => document.hasFocus() && !inFrame();
  const onMsg = (msg, _s, reply) => {
    if (!loaded) { settled.then(() => { if (onMsg(msg, _s, reply) !== true) reply(); }); return true; }
    if (msg.type === '__bootShortcut') return runShortcut(msg.command);
    if (msg.type === '__key') return runAction(msg.action);
    if (msg.type === 'openCapture') {
      globalThis.RCCapture.open(); reply({ok:true}); return;
    }
    if (msg.type === 'paste') {
      if (msg.fromPopup) {
        paste(msg.mode, false, msg.id, msg.ids, { basket: !!msg.basket, force: !!msg.force, form: msg.form }).then(reply, e => reply({ ok: false, reason: e.message }));
        return true;
      }
      const go = () => paste(msg.mode, msg.fromMenu, null, null, { form: msg.form }).catch(e => toast('Paste failed: ' + e.message, 6000));
      if (msg.fromMenu) go();
      else if (msg.token) {                       // a key press: the frame you're typing in pastes; if focus slipped
        if (msg.mine) go();                         // away (Alt released onto the browser menu), the main page does it
        else if (ownsFocus()) claimPaste(msg.token).then(f => f && go());
        else if (TOP) setTimeout(() => claimPaste(msg.token).then(f => {
          if (!f) return;
          // an embedded part of the page has the focus and did not answer: never fall back to some other box of this page
          if (inFrame() && !(lastEditable && visible(lastEditable))) return toast('Click the message box, then press Alt+V again.', 6000);
          go();
        }), 350);
      } else if (ownsFocus()) go();
    } else if (msg.type === 'jobProgress') {
      const j = jobs.get(msg.job);
      if (j) { const b = j.base === undefined ? 0.5 : j.base; j.set(msg.text, msg.abs ? msg.p : b + (msg.p || 0) * (0.98 - b)); }
      else if (pendingPaste && !pendingPaste.cancelled && (msg.token === pendingPaste.id || /^up-/.test(msg.job))) {
        const progress = clamp(msg.p || 0, 0, 1);
        const action = msg.text || (/^up-/.test(msg.job) ? 'Converting to H.264' : 'Optimizing');
        pendingPaste.set(action + ' · ' + Math.round(progress * 100) + '%', progress);
      }
    } else if (msg.type === 'jobDone') {
      const w = waiters.get(msg.job);
      if (!w) return;
      waiters.delete(msg.job);
      if (msg.ok) w.resolve(msg);
      else w.reject(msg.cancelled ? cancelErr() : Object.assign(new Error(msg.reason || 'conversion failed'), { mismatch: !!msg.mismatch, code: msg.code }));
    } else if (msg.type === 'toast') {
      if (TOP) { showToast(msg.text, msg.ms); reply({ ok: true }); }
    } else if (msg.type === 'copyHover') {          // Alt+C: what's under the mouse, else the video in the middle
      copyHover({ send: !!msg.send, form: msg.form });
    } else if (msg.type === 'copyAt') {
      let { t } = targetAt(ctxX, ctxY);
      if (!t && ctxTarget) {
        if (ctxTarget.tagName === 'VIDEO') t = { el: ctxTarget, type: 'video' };
        else if (ctxTarget.tagName === 'IMG') t = { el: ctxTarget, type: 'img' };
      }
      if (t) start(t, false, { mode: msg.mode || '', form: msg.form }); else toast(msg.mode ? 'No video found there' : 'No video or GIF found there');
    } else if (msg.type === 'copyFrameAt') {
      const { t } = targetAt(ctxX, ctxY);
      const v = t && t.type === 'video' ? t.el : (ctxTarget && ctxTarget.tagName === 'VIDEO' ? ctxTarget : null);
      if (v) copyFrame(v); else toast('No video found there');
    } else if (msg.type === 'grabLink') {
      const id = rgIdFrom(msg.url);
      if (!id && !/^https?:\/\/t\.co\//i.test(msg.url)) return toast('That link is not a RedGifs post');
      const el = (ctxTarget && ctxTarget.isConnected && ctxTarget) || document.body;
      start({ el, type: 'rg', rg: { id, url: msg.url } }, false);
    } else if (msg.type === 'jobs') {
      if (jobs.size) reply({ n: jobs.size, list: [...jobs.values()].map(j => j.text + ' — ' + j.label) });
    } else if (msg.type === 'cancelAll') {
      globalThis.RCCapture?.cancel(); jobs.forEach(j => j.cancel()); reply({ ok: true });
    } else if (msg.type === '__picker') {
      if (!picker.open) openPicker();
    }
  };
  // Direct exports use the same validated player pipeline, without creating a
  // temporary library clip, evicting existing clips, or falling back to recording.
  async function exportVideo(el, url, signal, progress) {
    if (jobs.size >= MAX_JOBS || jobOf.has(el)) throw new Error('Player busy. Retry when the current job finishes.');
    signal.throwIfAborted();
    const job = new Job(PRIV || S.privacy ? 'Video' : guessTitle(el).slice(0, 40), el);
    job.progress = progress;
    job.raw = rawKey({el, type:'video'});
    const cancel = () => job.cancel();
    signal.addEventListener('abort', cancel, {once:true});
    try {
      await ensureLib();
      job.check();
      const blob = url ? await direct(el, job, [url]) : await captureMedia(el, false, job);
      job.check();
      if (!blob?.size) throw new Error('Source unavailable. Try another quality or Auto.');
      if (blob.size > MAX_FILE) throw new Error('Video exceeds the 200 MiB capture limit.');
      return blob;
    } finally {
      signal.removeEventListener('abort', cancel);
      job.end();
      if (curT?.el === el) setLabel();
    }
  }
  globalThis.RCCapture?.init({ ui, playingUrls, guessTitle, thumbOf, exportVideo, toast,
    privateMode: () => PRIV || S.privacy, remember: () => !PRIV && !S.noMeta });
  if (TOP) globalThis.RCDock?.init({send, takeBlob, paste, ui});
  chrome.runtime.onMessage.addListener(onMsg);
  // take over from the starter script: what it was asked meanwhile is done now, and the button shows at once
  if (B) {
    try { if (B.stop) B.stop(); } catch (_) {}
    // The resource lists and last targets are already owned by this script.
    B.resLog.length = B.resUrls.length = 0;
    if (B.mpdLog) B.mpdLog.length = 0;
    B.ctxTarget = B.lastEditable = B.stop = null;
    for (const p of B.pending.splice(0)) { try { onMsg(p.msg, null, p.reply || (() => {})); } catch (_) {} }
    if (mx >= 0 && Date.now() - lastMove < 1500) hitTest();
  }
  if (TOP) resumeRetry();
})();
