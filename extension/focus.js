// One live player, at most five nearby stills. Navigation is local to Focus.
// Library selection and scroll position are untouched until an explicit paste.
function createFocus(api) {
  const { $, I, current, setCurrent, clips } = api;
  const dialog = $('viewer'), stage = $('vMedia'), strip = $('vStrip');
  let generation = 0;
  const arrow = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 5l-7 7 7 7"/></svg>';
  $('vPrev').innerHTML = $('vNext').innerHTML = arrow;
  $('vX').innerHTML = I.close;
  $('vFav').innerHTML = I.star;
  function clearPlayer() {
    const player = stage.firstChild;
    if (player?.pause) {
      player.pause();
      player.removeAttribute('src');
      player.load();
    }
    stage.replaceChildren();
  }
  function close() {
    ++generation;
    clearPlayer();
    strip.replaceChildren();
    setCurrent(null);
    if (dialog.open) dialog.close();
    api.trimPreviews();
  }
  function paintForms(c) {
    if (!api.files) return;
    const files = api.files(c), on = api.active(c).id;
    $('vForms').replaceChildren(...(files.length < 2 ? [] : files.map(v => {
      const b = document.createElement('button'), i = document.createElement('i'), form = api.formOf(v);
      b.className = 'fc f-' + form; b.dataset.file = v.id; b.setAttribute('aria-pressed', String(v.id === on));
      i.textContent = api.small(v.size) + (v.edit ? ' · edited' : ''); b.append(api.FORM[form], i); return b;
    })));
  }
  let shownFile = '';
  function refresh() {
    const list = clips(), i = list.findIndex(c=>c.id === current()?.id);
    if (i < 0) return close();
    const c = list[i], privateMode = api.privacy();
    setCurrent(c);
    $('vIndex').textContent = (i+1)+' / '+list.length;
    $('vPrev').disabled = !i;
    $('vNext').disabled = i===list.length-1;
    $('vName').textContent = privateMode ? 'Clip '+(i+1) : c.name || 'Clip';
    $('vMeta').textContent = api.describe(c);
    $('vFav').classList.toggle('on',!!c.fav);
    $('vFav').title = c.fav ? 'Remove from Saved' : 'Add to Saved';
    $('vFav').setAttribute('aria-label',$('vFav').title);
    $('vFav').setAttribute('aria-pressed',String(!!c.fav));
    if (api.files) paintForms(c); else $('vStudio').hidden = /^image\//.test(c.mime || '');
    $('vPaste').textContent = 'Paste '+(privateMode ? 'clip' : c.name || 'clip');
    api.paintDestination($('vDestination'),c);
    const from = Math.max(0, Math.min(i-2, list.length-5));
    api.need?.(list.slice(from,from+5));
    strip.hidden = list.length < 2;
    const items = list.slice(from,from+5).map((item,j)=>{
      const button = document.createElement('button');
      button.dataset.id = item.id;
      button.title = privateMode ? 'Clip '+(from+j+1) : item.name || 'Clip';
      button.setAttribute('aria-label',button.title);
      button.setAttribute('aria-current',String(item.id===c.id));
      const image = !privateMode && api.thumb(item);
      if (image) button.style.backgroundImage = 'url("'+image+'")';
      else button.textContent = from+j+1;
      return button;
    });
    strip.replaceChildren(...items);
  }
  async function open(c) {
    if (!c) return;
    const request = ++generation;
    api.stopHover();
    clearPlayer();
    setCurrent(c);
    $('vStatus').textContent = 'Loading preview…';
    $('vPaste').disabled = true;
    refresh();
    if (!current()) return;
    if (!dialog.open) dialog.showModal();
    const url = await api.fileUrl(c.id);
    if (request !== generation) return;
    if (!url) { $('vStatus').textContent = 'Clip unavailable. Refresh your library.'; return; }
    const player = api.mediaEl(c,url,true);
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) player.autoplay = false;
    player.onerror = () => {
      if (request === generation) $('vStatus').textContent = 'This browser cannot preview the file.';
    };
    $('vStatus').textContent = '';
    $('vPaste').disabled = false;
    stage.appendChild(player);
    shownFile = api.active ? api.active(current() || c).id : c.id;
  }
  function move(delta) {
    const list = clips(), index = list.findIndex(c=>c.id===current()?.id);
    if (index>=0) open(list[index+delta]);
  }
  if (api.files) {
    $('vForms').onclick = async e => {
      const id = e.target.closest('button')?.dataset.file, c = current(); if (!id || !c || id === shownFile) return;
      await api.use(c, id); c.pick = id; open(c);
    };
    // the picture you see, at the size of the video, as a PNG. Its name says the time.
    $('vFrame').onclick = async () => {
      const m = stage.firstChild, w = m && (m.videoWidth || m.naturalWidth), h = m && (m.videoHeight || m.naturalHeight), at = m && m.currentTime;
      if (!w) { $('vStatus').textContent = 'Wait for the picture to load, then save the frame.'; return; }
      m.pause?.();
      const pic = document.createElement('canvas'); pic.width = w; pic.height = h; pic.getContext('2d').drawImage(m, 0, 0, w, h);
      const blob = await new Promise(r => pic.toBlob(r, 'image/png'));
      if (!blob) { $('vStatus').textContent = 'The frame could not be saved.'; return; }
      api.save(blob, api.name(current()).replace(/\.png$/, '') + (at >= 0 ? ' ' + at.toFixed(2).replace('.', '-') + 's' : '') + '.png');
      $('vStatus').textContent = 'Frame saved · ' + w + '×' + h + (at >= 0 ? ' · ' + at.toFixed(2) + ' s' : '');
    };
  }
  $('vX').onclick = close;
  $('vPrev').onclick = ()=>move(-1);
  $('vNext').onclick = ()=>move(1);
  $('vFav').onclick = ()=>api.toggleFav(current());
  $('vStudio').onclick = ()=>api.makeGif(current().id);
  $('vPaste').onclick = async ()=>{
    const request = generation;
    $('vPaste').disabled = true;
    try { await api.paste(current().id); }
    finally { if (generation===request) $('vPaste').disabled = false; }
  };
  strip.onclick = e=>{
    const id = e.target.closest('button')?.dataset.id;
    if (id && id!==current()?.id) open(clips().find(c=>c.id===id));
  };
  dialog.addEventListener('cancel', e=>{ e.preventDefault(); close(); });
  dialog.addEventListener('keydown',e=>{
    if (e.target.tagName==='VIDEO' || e.altKey || e.ctrlKey || e.metaKey) return;
    if (e.key==='ArrowLeft' || e.key==='ArrowRight') {
      e.preventDefault();
      move(e.key==='ArrowLeft' ? -1 : 1);
    } else if (e.key==='Home' || e.key==='End') {
      e.preventDefault();
      const list = clips(); open(list[e.key==='Home' ? 0 : list.length-1]);
    }
  });
  return {open,close,refresh};
}
