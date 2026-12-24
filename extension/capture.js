// Page export panel. URLs stay in this frame and are never written to settings.
// Only attached, user-selected players are read. Adaptive players offer Auto.
(() => {
  'use strict';
  if (globalThis.RCCapture) return;
  const AUTO = {url:'', label:'Auto · player'};
  const settingsKey = 'rcQuality:' + location.hostname;
  let api, panel, active, entries = [], preference = 'auto';
  function sources(video) {
    const byUrl = new Map([...video.querySelectorAll('source')].map(s => [s.src,s]));
    const files = api.playingUrls(video).map((url,index) => {
      const source = byUrl.get(url);
      const label = source?.getAttribute('label') || source?.getAttribute('data-quality') || '';
      const number = source?.getAttribute('height') || source?.getAttribute('size') || label.match(/\b(\d{3,4})p?\b/i)?.[1];
      const height = video.currentSrc === url && video.videoHeight || Number(number) || 0;
      const format = source?.type?.split(';')[0].split('/')[1] || new URL(url).pathname.match(/\.(mp4|webm|mov)$/i)?.[1];
      const title = [height ? height+'p' : label.slice(0,20), format?.toUpperCase(), video.currentSrc === url ? 'Current' : ''].filter(Boolean);
      return {url, height, label:(index+1)+' · '+(title.join(' · ') || 'Source')};
    });
    return [AUTO, ...files];
  }
  function preferred(options) {
    if (preference === 'auto') return AUTO;
    return options.reduce((best,item) => item.height && (!best.height ||
      (preference === 'highest' ? item.height > best.height : item.height < best.height)) ? item : best, AUTO);
  }
  function eligible(el) {
    return el?.isConnected && !el.mediaKeys && !el.srcObject && el.duration !== Infinity;
  }
  function discover(first, quick) {
    const seen = new Set(), list = [];
    const videos = quick ? [first] : new Set([first,...document.querySelectorAll('video')]);
    for (const el of videos) {
      if (!eligible(el) || (el !== first && !el.getClientRects().length)) continue;
      const options = sources(el);
      const src = el.currentSrc || el.src || options[1]?.url;
      if (!src || seen.has(src)) continue;
      seen.add(src);
      const name = api.privateMode() ? 'Video '+(list.length+1) : el.title || api.guessTitle(el);
      list.push({el,src,options,name:name.slice(0,90),choice:preferred(options),selected:el===first || quick});
      if (list.length === 50) break;
    }
    return list;
  }
  const node = (tag, text = '') => {
    const el = document.createElement(tag);
    el.textContent = text;
    return el;
  };
  const button = (text,fn) => {
    const el = node('button',text);
    el.onclick = e => { if (e.isTrusted) fn(); };
    return el;
  };
  const style = `
    .rc-export{position:fixed;right:16px;top:16px;width:min(440px,94vw);max-height:85vh;display:flex;flex-direction:column;
      background:#15151ffa;color:#f7f5ff;border:1px solid #ffffff23;border-radius:22px;box-shadow:0 24px 80px #0007;
      overflow:hidden;pointer-events:auto;backdrop-filter:blur(18px);color-scheme:dark}
    .rc-export :is(header,footer,article,section){display:flex;align-items:center;gap:10px;padding:12px 16px}
    .rc-export header{font-size:17px;justify-content:space-between;padding-bottom:6px}
    .rc-export section{justify-content:space-between;background:#ffffff05;border-top:1px solid #ffffff10}
    .rc-export main{overflow:auto;overscroll-behavior:contain;min-height:65px}
    .rc-export article{border-bottom:1px solid #ffffff0f}
    .rc-export article:has(input:checked){background:#bba2ff0d}
    .rc-export input{accent-color:#bba2ff;width:16px;height:16px;flex:none}
    .rc-export img{width:48px;height:62px;border-radius:10px;object-fit:cover}
    .rc-export div{flex:1;min-width:0}
    .rc-export strong,.rc-export small{display:block;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
    .rc-export small,.rc-export p{color:#b9b8ca;font-weight:450;line-height:1.45}
    .rc-export p{margin:0 16px 13px}
    .rc-export button,.rc-export select{background:#252533;color:#ececf7;border:1px solid #ffffff1a;border-radius:10px;padding:7px 10px;cursor:pointer}
    .rc-export button:enabled:hover{background:#393449}
    .rc-export select{max-width:42%;min-width:0}
    .rc-export button:disabled{opacity:.45;cursor:default}
    .rc-export footer button:last-child:enabled{background:#beaaff;color:#1e1635}
    .rc-export footer small{margin-right:auto;white-space:normal}
    .rc-export progress{accent-color:#baa7ff;display:block;width:100%;height:6px}
  `;
  function update() {
    const n = entries.filter(e => e.selected).length;
    panel.action.disabled = !n || !!active;
    panel.action.textContent = n > 1 ? 'Save ZIP · '+n : 'Save video';
    panel.stop.disabled = !active;
    panel.quality.disabled = panel.refresh.disabled = !!active;
    panel.all.disabled = !!active || !entries.length;
    panel.all.textContent = entries.length && entries.length === n ? 'Clear' : 'Select all';
    for (const item of entries) {
      item.check.checked = item.selected;
      item.check.disabled = item.select.disabled = !!active;
    }
  }
  function render() {
    const rows = entries.map(item => {
      const row = node('article'), info = node('div'), status = node('small');
      const check = node('input'), select = node('select'), bar = node('progress');
      Object.assign(item,{check,select,status,bar});
      check.type = 'checkbox'; check.setAttribute('aria-label',item.name);
      check.onchange = () => { item.selected = check.checked; update(); };
      row.append(check);
      const thumb = !api.privateMode() && api.thumbOf(item.el);
      if (thumb) {
        const image = node('img'); image.alt = ''; image.src = thumb; row.append(image);
      }
      status.textContent = Number.isFinite(item.el.duration) ? Math.ceil(item.el.duration)+' s' : 'Player';
      bar.max = 1; bar.value = 0;
      info.append(node('strong',item.name),status,bar);
      select.setAttribute('aria-label','Quality for '+item.name);
      for (const option of item.options) select.append(node('option',option.label));
      select.selectedIndex = item.options.indexOf(item.choice);
      select.onchange = () => { item.choice = item.options[select.selectedIndex]; item.selected = true; update(); };
      row.append(info,select);
      return row;
    });
    panel.list.replaceChildren(...rows);
    panel.message.textContent = entries.length ? entries.length+(entries.length === 1 ? ' player' : ' players') : 'No eligible players. Play a video and rescan.';
    update();
  }
  function mount() {
    const box = node('aside'), header = node('header','Page videos'), footer = node('footer'), controls = node('section');
    box.className = 'rc-export'; box.setAttribute('role','dialog'); box.setAttribute('aria-label','Page videos');
    const close = () => {
      if (active) return;
      box.remove(); panel = null; entries = [];
    };
    header.append(button('Close',close));
    box.onkeydown = e => { e.stopPropagation(); if (e.key === 'Escape') close(); };
    const quality = node('select');
    quality.setAttribute('aria-label','Preferred source');
    for (const [value,text] of [['auto','Auto'],['highest','Highest resolution'],['lowest','Lowest resolution']]) {
      const option = node('option',text); option.value = value; quality.append(option);
    }
    quality.value = preference;
    quality.onchange = async () => {
      preference = quality.value;
      for (const item of entries) {
        item.choice = preferred(item.options);
        item.select.selectedIndex = item.options.indexOf(item.choice);
      }
      if (api.remember()) {
        try {
          if (preference === 'auto') await chrome.storage.local.remove(settingsKey);
          else await chrome.storage.local.set({[settingsKey]:preference});
        } catch { api.toast('Quality preference applies to this tab only.'); }
      }
    };
    const list = node('main'), message = node('small');
    message.setAttribute('role','status');
    const all = button('Select all',() => {
      const select = entries.some(e => !e.selected);
      entries.forEach(e => { e.selected = select; }); update();
    });
    const refresh = button('Rescan',() => { entries = discover(); render(); });
    const action = button('Save',() => run(entries.filter(e=>e.selected)));
    const stop = button('Cancel',cancel);
    panel = {box,quality,list,message,all,refresh,action,stop};
    controls.append(all,refresh,quality);
    footer.append(message,stop,action);
    const tip = (api.remember() ? 'Preference saved for this site. ' : '')+'Up to 50 players. Quality choices come from listed sources. Keep this tab open.';
    box.append(node('style',style),header,node('p',tip),controls,list,footer);
    api.ui().append(box);
  }
  const cancel = () => active?.abort();
  async function run(batch, quick = false) {
    if (active || !batch.length) return;
    const ctl = active = new AbortController(), {signal} = ctl;
    const files = [], names = new Set(), failed = [], page = location.href;
    if (panel) update();
    const say = text => { if (panel) panel.message.textContent = text; else api.toast(text); };
    try {
      const {downloadPattern} = await chrome.storage.local.get('downloadPattern');
      for (const item of batch) {
        signal.throwIfAborted();
        const {el,choice} = item;
        if (!quick) say('Preparing '+(files.length+failed.length+1)+' of '+batch.length);
        const report = (text,p) => {
          if (!item.status) return;
          item.status.title = item.status.textContent = text;
          item.bar.value = p || 0;
        };
        const verify = () => {
          const urls = api.playingUrls(el);
          if (!eligible(el) || page !== location.href || (el.currentSrc || el.src || urls[0]) !== item.src ||
              (choice.url && !urls.includes(choice.url))) throw new Error('Player changed. Rescan.');
        };
        try {
          verify();
          report('Starting…',0);
          const blob = await api.exportVideo(el,choice.url,signal,report);
          signal.throwIfAborted(); verify();
          const meta = { name:item.name, h:choice.url ? choice.height : el.videoHeight, site:location.hostname };
          files.push({blob,name:clipFilename(meta,blob,downloadPattern,names)});
          report('Ready · '+(blob.size/1e6).toFixed(1)+' MB',1);
        } catch (err) {
          if (signal.aborted) throw err;
          if (err.cancelled || err.name === 'AbortError') throw new Error('Cancelled');
          failed.push(item);
          report(err.message,0);
        }
      }
      if (files.length === 1) saveBlob(files[0].blob,files[0].name);
      else if (files.length > 1) {
        const zip = await ZipStore.write(files,p => {
          signal.throwIfAborted(); say('Packing '+Math.round(p*100)+'%');
        });
        signal.throwIfAborted(); saveBlob(zip,'Reel Catcher.zip');
      }
      if (failed.length) {
        if (quick) return api.toast('Could not save. Choose another source.',6000,[{label:'Sources',fn:()=>open(batch[0].el)}]);
        entries.forEach(e => { e.selected = failed.includes(e); });
        say(files.length+' ready · '+failed.length+' failed');
      } else say('Download requested · '+files.length);
    } catch (err) {
      say(signal.aborted ? 'Cancelled' : err.message);
    } finally {
      active = null;
      if (panel) {
        update();
        if (failed.length) panel.action.textContent = 'Retry failed';
      }
    }
  }
  async function open(first,quick = false) {
    if (active) return api.toast('A download is already running.');
    preference = 'auto';
    if (api.remember()) {
      const saved = await chrome.storage.local.get(settingsKey).catch(()=>({}));
      if (['highest','lowest'].includes(saved[settingsKey])) preference = saved[settingsKey];
    }
    if (active) return;
    const found = discover(first, quick);
    if (quick) {
      if (!found.length) return api.toast('No available source. Try a loaded, unprotected video.');
      return run(found,true);
    }
    if (!panel) mount();
    entries = found;
    panel.quality.value = preference;
    render();
    panel.all.focus();
  }
  globalThis.RCCapture = Object.freeze({init:deps=>{api=deps;}, open, quick:el=>open(el,true), cancel});
})();
