// Content-script isolated world. Only trusted interactions in the closed extension UI
// can open the library, request a drag file or attach a clip.
(() => {
  if (self.RCDock || self !== top) return;
  const clamp = (n,max) => Math.min(Math.max(0,max),Math.max(0,n));
  const css = `
    .rcDock{position:fixed;pointer-events:auto;user-select:none;color:#f4f4fa;direction:ltr;text-align:left}
    .rcDock [hidden]{display:none!important}
    .rcDock button{border:1px solid #ffffff19;background:#272632;color:inherit;border-radius:9px;padding:7px 9px}
    .rcDock button:hover{background:#37354a}
    .rcDock button:disabled{opacity:.55;cursor:default}
    .rcDock .grip{display:grid;place-items:center;position:relative;width:38px;height:42px;padding:0;
      cursor:grab;touch-action:none;background:#1b1926f5;border-radius:13px;color:#c5baff;
      box-shadow:inset 0 1px #ffffff14,0 4px 16px #0004;overflow:hidden}
    .rcDock .grip:active{cursor:grabbing}
    .rcDock .grip::before{content:"";width:14px;height:11px;border:2px solid;border-radius:4px;box-shadow:0 -4px 0 -2px #1b1926,0 -6px 0 -2px currentColor}
    .rcDock .grip::after{content:"";position:absolute;border:4px solid transparent;border-left:6px solid currentColor;left:17px}
    .rcDock .meter{position:absolute;left:0;bottom:0;height:4px;background:#72e5c6;transition:width .15s}
    .rcDock section{position:absolute;width:min(270px,calc(100vw - 60px));max-height:calc(100vh - 16px);
      overflow:auto;background:#16151ffb;border:1px solid #ffffff24;border-radius:16px;padding:12px;
      box-shadow:0 14px 48px #0005;scrollbar-width:thin}
    .rcDock .row{display:flex;align-items:center;gap:6px}
    .rcDock .row strong{flex:1;font-size:14px}
    .rcDock .row button{font-size:11px}
    .rcDock .clips{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:5px;margin:10px 0}
    .rcDock .clips button{padding:0;height:42px;overflow:hidden}
    .rcDock .clips button[aria-pressed=true]{border:2px solid #b4a4ff}
    .rcDock canvas{width:100%;height:100%;display:block;object-fit:cover;pointer-events:none}
    .rcDock .preview{aspect-ratio:16/9;border-radius:9px;overflow:hidden;background:#0a0a11}
    .rcDock .preview canvas{object-fit:contain}
    .rcDock .info{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:#cac5db;margin:8px 0;font-weight:500}
    .rcDock .actions button{flex:1;min-height:34px}
    .rcDock .actions .paste{background:#ad9dff;color:#151125}
    .rcDock [draggable=true]{cursor:grab;color:#8bf1d4}
    @media(prefers-reduced-motion:no-preference){.rcDock section{animation:rise .15s ease-out}}
  `;

  function mount({send,takeBlob,paste,ui}, prefs) {
    const root = ui();
    if (root.mode !== 'closed') return;
    const ctl = new AbortController();
    const on = (node,event,fn) => node.addEventListener(event,e => {
      if (e.isTrusted) return fn(e);
    },{signal:ctl.signal});
    function add(parent, tag, cls, text) {
      const node = document.createElement(tag);
      node.className = cls;
      if (text) node.textContent = text;
      parent.append(node);
      return node;
    }
    const dock = add(root,'div','rcDock');
    add(dock,'style','',css);
    const grip = add(dock,'button','grip');
    grip.title = 'Recent clips · drag to move';
    grip.setAttribute('aria-label',grip.title);
    const meter = add(grip,'span','meter');
    const panel = add(dock,'section','');
    const head = add(panel,'div','row');
    add(head,'strong','','Recent clips');
    const capture = add(head,'button','','Capture');
    capture.hidden = !self.RCCapture?.open;
    const close = add(head,'button','','Hide');
    const clips = add(panel,'div','clips');
    const preview = add(panel,'div','preview');
    const info = add(panel,'div','info');
    info.setAttribute('role','status');
    const actions = add(panel,'div','row actions');
    const attach = add(actions,'button','paste','Paste');
    const drag = add(actions,'button','','Prepare drag');
    let left = prefs.dockLeft === true;
    let offset = Number.isFinite(prefs.dockY) ? clamp(prefs.dockY,1) : .64;
    let pointer, moved, hideTimer, expiry, version = 0, selected, file, frameTimer, bitmap;
    let pending = false;
    panel.hidden = true;

    function position(x = left ? 6 : innerWidth-44,y = offset*(innerHeight-42)) {
      dock.style.left = clamp(x,innerWidth-38)+'px';
      dock.style.top = clamp(y,innerHeight-42)+'px';
      if (panel.hidden) return;
      panel.style.left = left ? '42px' : 'auto';
      panel.style.right = left ? 'auto' : '42px';
      const h = panel.offsetHeight;
      panel.style.top = (8+clamp(y-h/2+21-8,innerHeight-h-16)-y)+'px';
    }
    function reset() {
      version++;
      clearInterval(frameTimer);
      bitmap?.close(); bitmap = null;
      file = selected = null;
      preview.replaceChildren();
      preview.hidden = actions.hidden = true;
      drag.draggable = false; drag.disabled = pending;
      drag.textContent = 'Prepare drag';
    }
    function hide() {
      clearTimeout(hideTimer); clearTimeout(expiry);
      panel.hidden = true;
      grip.setAttribute('aria-expanded','false');
      clips.replaceChildren(); info.textContent = '';
      reset();
    }
    // Paint local stills and preview strips without exposing file URLs to the page.
    async function paint(target,src,n=1) {
      if (!/^data:image\/(jpeg|png|webp);base64,/.test(src) || src.length > 4_000_000) return;
      const bytes = Uint8Array.from(atob(src.split(',')[1]),c=>c.charCodeAt(0));
      const img = await createImageBitmap(new Blob([bytes]));
      if (!dock.contains(target)) { img.close(); return; }
      const canvas = document.createElement('canvas');
      canvas.width = Math.floor(img.width/n); canvas.height = img.height;
      const ctx = canvas.getContext('2d');
      let index = 0;
      const draw = () => {
        ctx.drawImage(img,-index*canvas.width,0);
        index = (index+1)%n;
      };
      draw();
      target.replaceChildren(canvas);
      if (n === 1) img.close();
      else { bitmap = img; frameTimer = setInterval(draw,210); }
      position();
    }
    async function choose(c,button,index) {
      reset();
      selected = c;
      const id = version;
      actions.hidden = false;
      for (const tile of clips.children) tile.setAttribute('aria-pressed',String(tile === button));
      info.textContent = (prefs.privacy ? 'Clip '+index : c.name || 'Clip')+' · '+(c.size/1e6).toFixed(1)+' MB';
      const slot = add(preview,'div','');
      slot.style.height = '100%';
      preview.hidden = !(c.thumb || c.strip);
      position();
      try {
        if (c.thumb) await paint(slot,c.thumb);
        if (id !== version || !c.strip || matchMedia('(prefers-reduced-motion:reduce)').matches) return;
        const r = await send({type:'strips',ids:[c.id]});
        const strip = r?.strips?.[c.id];
        if (version === id && strip) await paint(slot,strip.strip,clamp(strip.n || 8,24) || 1);
      } catch { /* A preview is optional. */ }
    }
    async function show() {
      hide();
      const id = version;
      panel.hidden = false;
      grip.setAttribute('aria-expanded','true');
      info.textContent = 'Loading…';
      position();
      try {
        const r = await send({type:'list'});
        if (id !== version) return;
        const recent = r.clips.concat(r.favs).sort((a,b)=>b.created-a.created).slice(0,8);
        info.textContent = recent.length ? 'Select a clip to preview and paste.' : 'No clips yet. Copy one with Alt + C.';
        const nearest = Math.min(...recent.map(c=>c.expires || Infinity));
        if (Number.isFinite(nearest)) expiry = setTimeout(hide,clamp(nearest-Date.now(),2147483647));
        recent.forEach((c,i)=>{
          const tile = add(clips,'button','',String(i+1));
          tile.title = prefs.privacy ? 'Preview clip '+(i+1) : c.name || 'Clip';
          tile.setAttribute('aria-label',tile.title);
          if (!prefs.privacy && c.thumb) paint(tile,c.thumb).catch(()=>{});
          tile.onclick = e => { if (e.isTrusted) choose(c,tile,i+1); };
        });
        position();
      } catch { if (id === version) info.textContent = 'Refresh the page to reconnect.'; }
    }
    on(grip,'pointerdown',e=>{
      if (e.button !== 0) return;
      hide();
      moved = false;
      pointer = {x:e.clientX,y:e.clientY,id:e.pointerId};
      grip.setPointerCapture(e.pointerId);
    });
    on(grip,'pointermove',e=>{
      if (pointer?.id !== e.pointerId) return;
      if (Math.hypot(e.clientX-pointer.x,e.clientY-pointer.y)>4) moved=true;
      if (moved) position(e.clientX-19,e.clientY-21);
    });
    on(grip,'lostpointercapture',e=>{
      if (pointer?.id !== e.pointerId) return;
      pointer = null;
      if (!moved) return;
      left = dock.offsetLeft+19 < innerWidth/2;
      offset = clamp(dock.offsetTop/Math.max(innerHeight-42,1),1);
      position();
      chrome.storage.local.set({dockLeft:left,dockY:offset}).catch(()=>{});
    });
    on(grip,'click',e=>{
      if (!moved || e.detail === 0) show();
      moved = false;
    });
    on(dock,'pointerenter',()=>clearTimeout(hideTimer));
    on(dock,'pointerleave',()=>{
      if (!panel.hidden) hideTimer = setTimeout(hide,1500);
    });
    on(dock,'mousedown',e=>{ if (e.target !== drag || !file) e.preventDefault(); });
    on(dock,'keydown',e=>{ if (e.key === 'Escape') hide(); });
    on(window,'resize',()=>position());
    on(window,'blur',hide);
    on(document,'visibilitychange',()=>{ if (document.hidden) hide(); });
    on(document,'fullscreenchange',()=>{ hide(); dock.hidden = !!document.fullscreenElement; });
    on(close,'click',hide);
    on(capture,'click',()=>{ hide(); self.RCCapture?.open(); });
    on(attach,'click',async()=>{
      if (!selected || panel.hidden) return;
      const id = selected.id;
      hide();
      await paste('paste',false,id).catch(()=>{});
    });
    // Native dragstart is synchronous. Only stage one explicitly requested file, and
    // clear it whenever the panel closes, the selection changes or the library updates.
    on(drag,'click',async()=>{
      if (!selected || panel.hidden || pending || file) return;
      pending = drag.disabled = true;
      const id = version, c = selected;
      drag.textContent = 'Preparing…';
      try {
        const r = await send({type:'get',id:c.id,fit:'site',here:location.href});
        if (!r?.clip) throw Error();
        if (id !== version) {
          if (r.big) await send({type:'drop',big:r.big});
          return;
        }
        const {blob} = await takeBlob(r,r.mime || r.clip.mime);
        if (id !== version) return;
        if (!blob.size || (r.limit && blob.size > Math.floor(r.limit*1e6))) throw Error();
        const ext = {'video/mp4':'mp4','video/webm':'webm','image/gif':'gif','image/png':'png','image/jpeg':'jpg'}[blob.type.split(';')[0]];
        if (!ext) throw Error();
        file = new File([blob],'clip.'+ext,{type:blob.type});
        drag.draggable = true;
        drag.textContent = 'Drag to chat';
        info.textContent = 'Drag the button below to attach the file.';
      } catch {
        if (id === version) { info.textContent = 'Could not prepare drag. Try Paste.'; drag.textContent = 'Retry'; }
      } finally { pending = drag.disabled = false; }
    });
    on(drag,'dragstart',e=>{
      if (!file || panel.hidden || !e.dataTransfer) return e.preventDefault();
      e.dataTransfer.clearData();
      e.dataTransfer.effectAllowed='copy';
      e.dataTransfer.items.add(file);
    });
    on(drag,'dragend',hide);
    const jobs = new Map();
    position();
    dock.hidden = !!document.fullscreenElement;
    return {
      hide,
      destroy(){ hide(); ctl.abort(); dock.remove(); },
      progress(id,p) {
        if (p === null) jobs.delete(id);
        else jobs.set(id, clamp(Number(p)||0,1));
        const pct = jobs.size ? Math.round(100*[...jobs.values()].reduce((a,b)=>a+b,0)/jobs.size) : 0;
        grip.title = jobs.size ? jobs.size+' active · '+pct+'%' : 'Recent clips · drag to move';
        meter.style.width = jobs.size ? Math.max(8,pct)+'%' : '0';
      }
    };
  }

  let dock, started = false;
  self.RCDock = {
    progress(id,p){ dock?.progress(id,p); },
    async init(api) {
      if (started || !/^https?:$/.test(location.protocol)) return;
      started=true;
      const prefs = {dockEnabled:false,privacy:false,dockLeft:false,dockY:.64};
      const update = () => {
        if (prefs.dockEnabled === true) dock ??= mount(api,prefs);
        else { dock?.destroy(); dock = null; }
      };
      const changed = new Set();
      chrome.storage.onChanged.addListener((ch,area)=>{
        if (area !== 'local') return;
        if (ch.dockEnabled || ch.privacy || ch.smartMB || ch.smartPaste || ch.clipKeys || ch.libRev || ch.clipKeysPriv) dock?.hide();
        if (ch.dockEnabled || ch.privacy) {
          for (const key of ['dockEnabled','privacy']) if (ch[key]) {
            changed.add(key);
            prefs[key] = ch[key].newValue === true;
          }
          update();
        }
      });
      try {
        const values = await chrome.storage.local.get(prefs);
        for (const key of Object.keys(values)) if (!changed.has(key)) prefs[key] = values[key];
        update();
      } catch { /* Extension reloaded. */ }
    }
  };
})();
