const $ = id => document.getElementById(id);
// the same page is the popup and the side panel (popup.html?panel=1): the panel stays open and follows the active tab
const PANEL = new URLSearchParams(location.search).has('panel');
const closeUi = () => { if (!PANEL) window.close(); };
document.documentElement.classList.toggle('panel', PANEL);
const send = m => chrome.runtime.sendMessage(m);
const DEF = self.VCP_DEFAULTS;
const I = {
  play: '<svg viewBox="0 0 24 24"><path d="M7 4l12 8-12 8z"/></svg>',
  star: '<svg viewBox="0 0 24 24"><path d="M12 3l2.8 5.8 6.2.9-4.5 4.4 1 6.3L12 17.5 6.5 20.4l1-6.3L3 9.7l6.2-.9z"/></svg>',
  pin: '<svg viewBox="0 0 24 24"><path d="M12 17v5M9 3h6l-1 6 4 4H6l4-4z"/></svg>',
  clock: '<svg viewBox="0 0 24 24"><circle cx="12" cy="13" r="8"/><path d="M12 9v4l2 2M9 2h6"/></svg>',
  save: '<svg viewBox="0 0 24 24"><path d="M12 3v12m0 0l-4-4m4 4l4-4M4 20h16"/></svg>',
  open: '<svg viewBox="0 0 24 24"><path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/></svg>',
  link: '<svg viewBox="0 0 24 24"><path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"/></svg>',
  swap: '<svg viewBox="0 0 24 24"><path d="M7 4l-4 4 4 4M3 8h14M17 20l4-4-4-4M21 16H7"/></svg>',
  cut: '<svg viewBox="0 0 24 24"><circle cx="6" cy="6" r="3"/><circle cx="6" cy="18" r="3"/><path d="M8.1 8.1L20 20M8.1 15.9L20 4"/></svg>',
  del: '<svg viewBox="0 0 24 24"><path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/></svg>',
  send: '<svg viewBox="0 0 24 24"><path d="M4 12l16-8-6 16-2-6z"/></svg>',
  tray: '<svg viewBox="0 0 24 24"><path d="M12 14V3m0 0L8 7m4-4l4 4M4 13v6a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-6"/></svg>',
  dots: '<svg viewBox="0 0 24 24"><circle cx="5" cy="12" r="1.3"/><circle cx="12" cy="12" r="1.3"/><circle cx="19" cy="12" r="1.3"/></svg>',
  film: '<svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor"><path d="M8 5v14l11-7z"/></svg>'
};
const mb = n => (n / 1048576).toFixed(n < 10485760 ? 1 : 0) + ' MB';
const dur = min => min >= 1440 ? (min / 1440) + (min === 1440 ? ' day' : ' days') : min >= 60 ? (min / 60) + (min === 60 ? ' hour' : ' hours') : min + ' min';
const minsLeft = c => c.expires ? Math.max(0, Math.round((c.expires - Date.now()) / 60000)) : null;
const left = c => {
  if (c.fav) return '★ favourite';
  const m = minsLeft(c);
  if (m === null) return 'kept';
  const t = (m >= 120 ? Math.round(m / 60) + ' h' : m + ' min') + ' left';
  return m < 10 ? '<span class="soon">' + t + '</span>' : t;
};
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
// "0:23" and "720p" for the badges (length is measured once per clip, in the background)
const fmtLen = d => { if (!(d > 0)) return ''; const t = Math.max(1, Math.round(d)); return Math.floor(t / 60) + ':' + String(t % 60).padStart(2, '0'); };
const resLabel = c => { const q = Math.min(c.w || 0, c.h || 0); return !q ? '' : q >= 2100 ? '4K' : q + 'p'; };
const okThumb = t => /^data:image\/[a-z]+;base64,[A-Za-z0-9+/=]+$/.test(t || '');
let editing = false, tab = null, S = Object.assign({}, DEF), data = null, shown = [], kb = -1;
let siteF = '', selMode = false, lastPick = -1;     // site filter chip · select mode (several clips at once)
let chat = null;                                    // the chat you pasted into last ({ name }) — "→ Telegram"
const moreOpen = new Set();
let basket = new Set();                             // ids in "To send"                         // cards whose "⋯" buttons are showing
const picked = new Set();

// is this popup in a private (Incognito) window? clips copied there are shown only there
const privP = chrome.windows.getCurrent().then(w => !!(w && w.incognito), () => false);
let lastSig = '';
async function load() {
  const d = await send({ type: 'list', incog: await privP });
  const sig = JSON.stringify(d) + '|' + Math.floor(Date.now() / 60000);
  data = d;
  if (sig === lastSig) return;                    // nothing changed: leave the list (and its pictures) alone
  if (!editing) lastSig = sig;
  render();
}
// how much room the disk still has for clips
let diskText = '';
(async () => {
  try {
    const e = await navigator.storage.estimate();
    const free = (e.quota || 0) - (e.usage || 0);
    if (e.quota && isFinite(free)) diskText = ' · ' + (free >= 1073741824 ? (free / 1073741824).toFixed(free >= 10737418240 ? 0 : 1) + ' GB' : Math.max(0, Math.round(free / 1048576)) + ' MB') + ' free';
    if (data) $('meter').textContent += diskText;
  } catch (_) {}
})();
function render() {
  if (editing || !data) return;
  const all = data.clips || [], favs = data.favs || [], max = data.max || S.slots;
  basket = new Set(data.basket || []);
  if (!tab) { const sel = all.concat(favs).find(c => c.selected); tab = sel ? (sel.fav ? 'fav' : sel.kind) : 'video'; }
  const nV = all.filter(c => c.kind !== 'gif').length, nG = all.filter(c => c.kind === 'gif').length;
  $('tabVideo').textContent = 'Videos · ' + nV; $('tabGif').textContent = 'GIFs · ' + nG; $('tabFav').textContent = '★ Favs · ' + favs.length;
  ['Video', 'Gif', 'Fav'].forEach(k => $('tab' + k).classList.toggle('on', tab === k.toLowerCase()));
  const q = $('q').value.trim().toLowerCase();
  const base = tab === 'fav' ? favs : all.filter(c => (c.kind === 'gif' ? 'gif' : 'video') === tab);
  // site chips: only when this list holds clips from more than one site
  const siteName = c => c.site || 'Other', bySite = new Map();
  for (const c of base) bySite.set(siteName(c), (bySite.get(siteName(c)) || 0) + 1);
  if (siteF && !bySite.has(siteF)) siteF = '';
  $('chips').hidden = bySite.size < 2;
  if (bySite.size >= 2) {
    const sorted = [...bySite].sort((a, b) => (a[0] === 'Other') - (b[0] === 'Other') || b[1] - a[1] || a[0].localeCompare(b[0]));
    $('chips').innerHTML = `<button class="chip ${siteF ? '' : 'on'}" data-s="">All<i>${base.length}</i></button>` +
      sorted.map(([n, k]) => `<button class="chip ${siteF === n ? 'on' : ''}" data-s="${esc(n)}">${esc(n)}<i>${k}</i></button>`).join('');
  }
  shown = base.filter(c => (!siteF || siteName(c) === siteF) &&
    (!q || (c.name + ' ' + (c.tags || '') + ' ' + (c.fmt || '') + ' ' + (c.site || '')).toLowerCase().includes(q)));
  for (const id of [...picked]) if (!all.concat(favs).some(c => c.id === id)) picked.delete(id);
  $('count').textContent = tab === 'fav' ? favs.length + ' ★' : base.length + ' / ' + max;
  $('meter').textContent = data.stats.count + ' clip' + (data.stats.count === 1 ? '' : 's') + ' · ' + mb(data.stats.bytes) + diskText;
  document.body.classList.toggle('priv', !!S.privacy);
  document.body.classList.toggle('selmode', selMode);
  $('selBtn').classList.toggle('on', selMode);
  $('bulk').hidden = !selMode;
  if (selMode) {
    const n = shown.filter(c => picked.has(c.id)).length;
    $('bulkN').textContent = n + ' selected';
    const allFav = n && shown.filter(c => picked.has(c.id)).every(c => c.fav);
    $('bFav').textContent = allFav ? '☆' : '★'; $('bFav').title = allFav ? 'Remove from favourites' : 'Favourite (never expire)';
    ['bFav', 'bKeep', 'bBasket', 'bZip', 'bPack', 'bDel'].forEach(k => { $(k).disabled = !n; });
  }
  if (kb >= shown.length) kb = shown.length - 1;
  if (!shown.length) {
    $('list').innerHTML = '<div class="empty"><b>' + (q ? 'Nothing matches “' + esc(q) + '”' : tab === 'fav' ? 'No favourites yet' : 'No ' + (tab === 'gif' ? 'GIFs' : 'videos') + ' yet') + '</b>' +
      (q ? 'Try another word.' : tab === 'fav' ? 'Press ☆ on a clip to keep it here for good — favourites never expire and don\'t use slots.'
        : 'Hover over any ' + (tab === 'gif' ? 'GIF, RedGifs post or silent loop' : 'reel or video') + ' and click “Copy”. Up to ' + max + ' are kept here.') + '</div>';
  } else {
    $('list').innerHTML = shown.map((c, i) => {
      const soon = minsLeft(c) !== null && minsLeft(c) < 60;
      return `
      <div class="card ${c.selected ? 'sel' : ''} ${i === kb ? 'kb' : ''} ${picked.has(c.id) ? 'picked' : ''} ${moreOpen.has(c.id) ? 'showmore' : ''}" data-id="${esc(c.id)}" data-i="${i}">
        <div class="thumb" draggable="true" title="${selMode ? 'Drag: all selected clips' : 'Click to watch · drag it into a chat, a folder or an app'}" style="${okThumb(c.thumb) ? `background-image:url('${c.thumb}')` : ''}"><span class="chk"></span>${okThumb(c.thumb) ? '' : I.film}${fmtLen(c.dur) ? `<span class="len">${fmtLen(c.dur)}</span>` : ''}${c.incog ? '<span class="pv" title="Copied in a private window — deleted when the last private window closes">🕶</span>' : ''}</div>
        <div class="body">
          <div class="top">
            <input class="name" value="${esc(c.name)}" maxlength="80" spellcheck="false" title="Click to rename">
            ${c.selected ? '<span class="pill">Will paste</span>' : ''}
          </div>
          <div class="meta" title="${esc(c.fmt)}"><b>${mb(c.size)}</b>${resLabel(c) ? ' · ' + resLabel(c) : ''} · ${esc(/gif/.test(c.mime) ? 'GIF' : c.kind === 'gif' ? 'MP4 loop' : 'video')}${c.converting ? ' · <span class="conv" title="Being converted to H.264 so every chat app plays it — pasting waits for it">converting…</span>' : ''} · ${left(c)}${c.sentN ? ` · <span class="sent" title="Pasted ${c.sentN}× — last into ${esc(c.sentTo)}">sent ${c.sentN}×</span>` : ''}</div>
          ${tab === 'fav' ? `<input class="tags" value="${esc(c.tags)}" placeholder="tags (for search)…" spellcheck="false">` : ''}
          <div class="actions">
            <button class="ib go paste" title="Paste into the page you're on (Enter)">${I.play}<span class="lbl">Paste</span></button>
            ${chat ? `<button class="ib send" title="Send to ${esc(chat.name)} — the chat you pasted into last">${I.send}</button>` : ''}
            ${/^image\//.test(c.mime || '') ? '' : `<button class="ib mkgif" title="Make a GIF from this — all of it or a part (G)">${I.cut}<span class="lbl">GIF</span></button>`}
            <button class="ib fav ${c.fav ? 'on' : ''}" title="${c.fav ? 'Remove from favourites' : 'Favourite: never expires, no slot used (F)'}">${I.star}</button>
            ${c.fav ? '' : `<button class="ib pin ${c.expires ? '' : 'on'}" title="${c.expires ? "Keep (don't auto-delete)" : 'Kept — click to let it auto-delete again'}">${I.pin}</button>`}
            ${soon ? `<button class="ib ext" title="Keep it 1 hour longer">${I.clock}+1h</button>` : ''}
            <button class="ib bk ${basket.has(c.id) ? 'on' : ''}" title="${basket.has(c.id) ? 'Take it out of “To send”' : 'Put it in “To send” — paste several together later'}">${I.tray}</button>
            <button class="ib save" title="Save to your computer">${I.save}</button>
            ${c.src ? `<button class="ib open more" title="Open the original post">${I.open}</button><button class="ib plink more" title="Paste the original post's link instead of the file">${I.link}</button>` : ''}
            ${c.fav ? '' : `<button class="ib mv more" title="Move to ${c.kind === 'gif' ? 'Videos' : 'GIFs'}">${I.swap}</button>`}
            ${c.src || !c.fav ? `<button class="ib dots" title="More: ${c.src ? 'open the original post, paste its link, ' : ''}move to the other list">${I.dots}</button>` : ''}
            <button class="ib del" title="Delete (Del) — you can undo">${I.del}</button>
          </div>
        </div>
      </div>`;
    }).join('');
  }
  // the "To send" basket
  const bk = (data.basket || []);
  $('basketBar').hidden = !bk.length || selMode;
  $('basketN').textContent = '📤 To send: ' + bk.length;
  $('bkSend').hidden = !chat;
  if (chat) {                                       // a long chat name is cut short ("…"), the full one is in the tooltip
    const s = document.createElement('span'); s.textContent = '→ ' + chat.name;
    $('bkSend').replaceChildren(s); $('bkSend').title = 'Send them all to ' + chat.name;
  }
  const ex = data.expired || [];
  $('expired').hidden = !ex.length;
  $('expSum').textContent = 'Recently expired · ' + ex.length;
  $('expList').innerHTML = ex.map(c => `<div class="xrow" data-id="${esc(c.id)}"><span title="${esc(c.name)}">${esc(c.name)}</span>
    ${c.rg ? '<button class="refetch" title="Download it again">↻ Re-fetch</button>' : c.src ? '<button class="refetch" title="Open the original post">↗ Open</button>' : ''}</div>`).join('');
}

// ---------------- actions ----------------
let snackT = 0, undoIds = null;
function snack(text, ids) {
  undoIds = ids || null;
  $('snackText').textContent = text;
  $('snackBtn').style.display = ids ? '' : 'none';
  $('snack').style.display = 'flex';
  clearTimeout(snackT); snackT = setTimeout(() => { $('snack').style.display = 'none'; undoIds = null; }, ids ? 30000 : 4000);
}
$('snackBtn').onclick = async () => { if (undoIds) { await send({ type: 'undo', ids: undoIds }); undoIds = null; $('snack').style.display = 'none'; load(); } };

async function pasteHere(id, mode) {
  const r = await send({ type: 'pasteActive', id, mode });
  if (r && r.ok) closeUi();
  else snack('Could not paste: ' + ((r && r.reason) || 'this page does not accept it'));
}
async function makeGif(id) {
  const r = await send({ type: 'openEditor', id });
  if (r && r.ok) closeUi(); else snack('Could not open the GIF maker: ' + ((r && r.reason) || 'unknown error'));
}
async function del(id) { await send({ type: 'discard', id }); snack('Clip deleted', [id]); load(); }
async function toggleFav(c) { await send({ type: 'fav', id: c.id, on: !c.fav }); if (!c.fav) snack('★ Added to favourites — it won\'t expire'); load(); }

// ---------------- select several clips ----------------
function setSel(on) { selMode = on; if (!on) { picked.clear(); lastPick = -1; } stopHover(); render(); }
function togglePick(i, range) {
  const c = shown[i]; if (!c) return;
  if (range && lastPick >= 0) { const [a, b] = [Math.min(lastPick, i), Math.max(lastPick, i)]; for (let k = a; k <= b; k++) picked.add(shown[k].id); }
  else if (picked.has(c.id)) picked.delete(c.id); else picked.add(c.id);
  lastPick = i; kb = i; render();
}
const pickedNow = () => shown.filter(c => picked.has(c.id));
$('selBtn').onclick = () => setSel(!selMode);
$('bX').onclick = () => setSel(false);
$('bAll').onclick = () => { const all = shown.every(c => picked.has(c.id)); shown.forEach(c => all ? picked.delete(c.id) : picked.add(c.id)); render(); };
$('bDel').onclick = async () => {
  const ids = pickedNow().map(c => c.id); if (!ids.length) return;
  await send({ type: 'discard', ids }); setSel(false);
  snack(ids.length + ' clip' + (ids.length > 1 ? 's' : '') + ' deleted', ids); load();
};
$('bFav').onclick = async () => {
  const list = pickedNow(); if (!list.length) return;
  const on = !list.every(c => c.fav);
  await send({ type: 'fav', ids: list.map(c => c.id), on }); setSel(false);
  snack(on ? '★ ' + list.length + ' added to favourites — they won\'t expire' : 'Removed from favourites'); load();
};
$('bKeep').onclick = async () => {
  const list = pickedNow().filter(c => !c.fav); if (!list.length) return snack('Favourites are kept already');
  await send({ type: 'keep', ids: list.map(c => c.id), on: true }); setSel(false);
  snack('📌 ' + list.length + ' kept — they won\'t auto-delete'); load();
};
$('bPack').onclick = () => {
  const ids = pickedNow().map(c => c.id); if (!ids.length) return;
  chrome.tabs.create({ url: chrome.runtime.getURL('pack.html?ids=' + encodeURIComponent(ids.join(','))) }); closeUi();
};
$('bZip').onclick = async () => {
  const list = pickedNow(); if (!list.length) return;
  $('bZip').disabled = true; snack('Packing ' + list.length + ' clip' + (list.length > 1 ? 's' : '') + '…');
  try {
    const files = [], used = new Set();
    for (const c of list) {
      const blob = await ClipDB.getData(c.id); if (!blob) continue;
      const ext = /gif/.test(blob.type || c.mime) ? 'gif' : /webm/.test(blob.type || c.mime) ? 'webm' : 'mp4';
      const base = (c.name || '').replace(/[\\/:*?"<>|\u0000-\u001f]+/g, '').trim().slice(0, 60) || 'clip';
      let n = base, k = 2;
      while (used.has((n + '.' + ext).toLowerCase())) n = base + ' (' + k++ + ')';
      used.add((n + '.' + ext).toLowerCase());
      files.push({ name: n + '.' + ext, blob });
    }
    if (!files.length) throw new Error('their files are gone');
    const zip = await ZipStore.write(files);
    const a = document.createElement('a');
    a.href = URL.createObjectURL(zip); a.download = 'reel-catcher-clips-' + new Date().toISOString().slice(0, 10) + '.zip'; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 120000);
    snack('⬇ Saved ' + files.length + ' clip' + (files.length > 1 ? 's' : '') + ' as one .zip (' + mb(zip.size) + ')');
    setSel(false);
  } catch (e) { snack('Could not save: ' + e.message); }
  $('bZip').disabled = false;
};
$('bBasket').onclick = async () => {
  const ids = pickedNow().map(c => c.id); if (!ids.length) return;
  const r = await send({ type: 'basket', op: 'add', ids, incog: await privP }); setSel(false);
  snack('📤 ' + ids.length + ' in “To send” (' + ((r && r.basket) || []).length + ' in all) — paste them together in a chat'); load();
};
// ---- send / the basket ----
async function sendTo(ids) {
  const r = await send({ type: 'sendToChat', ids, incog: await privP });
  if (r && r.ok) closeUi(); else snack('Could not send: ' + ((r && r.reason) || 'no answer'));
}
$('bkPaste').onclick = async () => {
  const r = await send({ type: 'pasteActive', ids: (data && data.basket) || [], basket: true });
  if (r && r.ok) closeUi(); else snack('Could not paste: ' + ((r && r.reason) || 'this page does not accept it'));
};
$('bkSend').onclick = () => sendTo((data && data.basket) || []);
$('bkClear').onclick = async () => { await send({ type: 'basket', op: 'clear', incog: await privP }); load(); };
privP.then(p => send({ type: 'lastChat', incog: p })).then(r => { chat = r && r.ok ? r : null; lastSig = ''; load(); }).catch(() => {});
$('chips').addEventListener('click', e => { const b = e.target.closest('.chip'); if (b) { siteF = b.dataset.s; kb = -1; render(); } });

// ---------------- drag clips out: into a chat in a tab, a folder, the desktop or an app ----------------
// The file has to be ready the moment the drag starts, so it is read when the mouse comes over the clip.
const blobs = new Map();                        // clip id -> Blob (for this popup / panel's life)
async function warm(id) {
  if (blobs.has(id)) return blobs.get(id);
  const b = await ClipDB.getData(id).catch(() => null);
  if (b) { blobs.set(id, b); if (!urls.has(id)) urls.set(id, URL.createObjectURL(b)); }
  return b;
}
const fileName = (c, b) => ((c.name || '').replace(/[\\/:*?"<>|\u0000-\u001f]+/g, '').trim().slice(0, 60) || 'clip') +
  '.' + (/gif/.test(b.type || c.mime) ? 'gif' : /webm/.test(b.type || c.mime) ? 'webm' : 'mp4');
$('list').addEventListener('pointerover', e => { const card = e.target.closest('.card'); if (card) warm(card.dataset.id); });
$('list').addEventListener('dragstart', e => {
  const th = e.target.closest('.thumb'); if (!th) return;
  stopHover();
  const id = th.closest('.card').dataset.id;
  const list = selMode && picked.has(id) ? pickedNow() : shown.filter(c => c.id === id);
  const ready = list.filter(c => blobs.has(c.id));
  if (!ready.length) { e.preventDefault(); list.forEach(c => warm(c.id)); return snack('One moment — loading the clip. Drag it again.'); }
  const dt = e.dataTransfer;
  dt.effectAllowed = 'copy';
  for (const c of ready) { const b = blobs.get(c.id); try { dt.items.add(new File([b], fileName(c, b), { type: b.type || c.mime })); } catch (_) {} }
  // to a folder / the desktop / some apps: the browser saves the file there (one file: the first)
  const c0 = ready[0], b0 = blobs.get(c0.id);
  try { dt.setData('DownloadURL', (b0.type || c0.mime) + ':' + fileName(c0, b0) + ':' + urls.get(c0.id)); } catch (_) {}
  dragging = ready.map(c => c.id);
});
let dragging = null;
$('list').addEventListener('dragend', e => {
  if (dragging && e.dataTransfer && e.dataTransfer.dropEffect !== 'none') snack('✓ Dropped ' + (dragging.length > 1 ? dragging.length + ' clips' : 'the clip'));
  dragging = null;
});

// ---------------- previews: muted on hover, with sound when the picture is clicked ----------------
const urls = new Map();                         // clip id -> object URL of its file (for this popup's life)
async function fileUrl(id) {
  if (urls.has(id)) return urls.get(id);
  const blob = await ClipDB.getData(id); if (!blob) return '';
  const u = URL.createObjectURL(blob); urls.set(id, u); return u;
}
addEventListener('unload', () => urls.forEach(u => URL.revokeObjectURL(u)));
const mediaEl = (c, u, full) => {
  const isImg = /^image\//.test(c.mime || '');
  const m = document.createElement(isImg ? 'img' : 'video');
  m.src = u;
  if (!isImg) { m.muted = !full; m.loop = true; m.autoplay = true; m.playsInline = true; if (full) m.controls = true; }
  return m;
};
let hov = null, hovT = 0;
function stopHover() { clearTimeout(hovT); if (hov) { const m = hov.querySelector('.pvm'); if (m) { if (m.pause) m.pause(); m.remove(); } hov = null; } }
$('list').addEventListener('mouseover', e => {
  const th = e.target.closest('.thumb');
  if (!th || th === hov || selMode) return;
  stopHover(); hov = th;
  const id = th.closest('.card').dataset.id, c = shown.find(x => x.id === id);
  hovT = setTimeout(async () => {
    const u = c && await fileUrl(id);
    if (!u || hov !== th) return;
    const m = mediaEl(c, u, false); m.className = 'pvm'; th.appendChild(m);
  }, 220);
});
$('list').addEventListener('mouseout', e => { if (hov && !hov.contains(e.relatedTarget)) stopHover(); });
let viewing = null;
async function openViewer(c) {
  stopHover();
  const u = await fileUrl(c.id); if (!u) return snack('That clip\'s file is gone');
  viewing = c;
  $('vName').textContent = c.name || 'Clip';
  $('vMedia').textContent = ''; $('vMedia').appendChild(mediaEl(c, u, true));
  $('viewer').hidden = false;
}
function closeViewer() { const m = $('vMedia').firstChild; if (m && m.pause) m.pause(); $('vMedia').textContent = ''; $('viewer').hidden = true; viewing = null; }
$('vX').onclick = closeViewer;
$('viewer').addEventListener('click', e => { if (e.target === $('viewer')) closeViewer(); });
$('vPaste').onclick = () => { if (viewing) pasteHere(viewing.id, 'paste'); };

$('list').addEventListener('click', async e => {
  const card = e.target.closest('.card'); if (!card) return;
  const id = card.dataset.id, c = shown.find(x => x.id === id), i = +card.dataset.i;
  if (!c || e.target.closest('.name,.tags')) return;
  if (selMode) { e.preventDefault(); return togglePick(i, e.shiftKey); }
  if ((e.ctrlKey || e.metaKey) && !e.target.closest('.ib')) { selMode = true; return togglePick(i, false); }
  if (e.target.closest('.thumb')) return openViewer(c);
  const b = e.target.closest('.ib');
  if (!b) { kb = i; await send({ type: 'select', id }); return load(); }
  if (b.classList.contains('paste')) return pasteHere(id, 'paste');
  if (b.classList.contains('send')) return sendTo([id]);
  if (b.classList.contains('dots')) { if (moreOpen.has(id)) moreOpen.delete(id); else moreOpen.add(id); return render(); }
  if (b.classList.contains('bk')) { const r = await send({ type: 'basket', op: 'toggle', ids: [id], incog: await privP }); if (r && r.ok) snack(r.basket.includes(id) ? '📤 In “To send” (' + r.basket.length + ')' : 'Taken out of “To send”'); return load(); }
  if (b.classList.contains('plink')) return pasteHere(id, 'link');
  if (b.classList.contains('mkgif')) return makeGif(id);
  if (b.classList.contains('fav')) return toggleFav(c);
  if (b.classList.contains('pin')) await send({ type: 'keep', id, on: !b.classList.contains('on') });
  else if (b.classList.contains('ext')) { await send({ type: 'extend', id }); snack('Kept 1 hour longer'); }
  else if (b.classList.contains('mv')) await send({ type: 'setKind', id, kind: c.kind === 'gif' ? 'video' : 'gif' });
  else if (b.classList.contains('open')) return chrome.tabs.create({ url: c.src });
  else if (b.classList.contains('del')) return del(id);
  else if (b.classList.contains('save')) {
    const [m, blob] = await Promise.all([ClipDB.getMeta(id), ClipDB.getData(id)]);
    if (m && blob) {
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      const ext = /gif/.test(m.mime) ? '.gif' : /mp4/.test(m.mime) ? '.mp4' : '.webm';
      a.download = ((m.name || '').replace(/[\\/:*?"<>|]+/g, '').trim() || (ext === '.gif' ? 'gif' : 'video')) + ext;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 60000);
      if (!m.fav && m.expires) await send({ type: 'keep', id, on: true });
    }
  }
  load();
});
$('list').addEventListener('focusin', e => { if (e.target.matches('.name,.tags')) editing = true; });
$('list').addEventListener('keydown', e => {
  if (!e.target.matches('.name,.tags')) return;
  e.stopPropagation();
  if (e.key === 'Enter') e.target.blur();
  if (e.key === 'Escape') { e.target.value = e.target.defaultValue; e.target.blur(); }
});
$('list').addEventListener('focusout', async e => {
  if (!e.target.matches('.name,.tags')) return;
  editing = false;
  const v = e.target.value.trim(), id = e.target.closest('.card').dataset.id;
  if (v !== e.target.defaultValue.trim()) {
    if (e.target.classList.contains('name') && v) await send({ type: 'rename', id, name: v });
    if (e.target.classList.contains('tags')) await send({ type: 'tags', id, tags: v });
  }
  load();
});
$('expList').addEventListener('click', async e => {
  const b = e.target.closest('.refetch'); if (!b) return;
  const id = b.closest('.xrow').dataset.id;
  b.disabled = true; b.textContent = '…';
  const r = await send({ type: 'refetch', id });
  if (r && r.started) snack('Fetching it again — it will appear in a moment');
  else if (r && !r.ok) snack('Could not re-fetch: ' + r.reason);
  setTimeout(load, 600);
});
document.querySelector('.tabs').addEventListener('click', e => { const b = e.target.closest('.tab'); if (b && b.dataset.k) { tab = b.dataset.k; kb = -1; siteF = ''; render(); } });
$('q').addEventListener('input', () => { kb = shown.length ? 0 : -1; render(); });
$('clear').onclick = async () => {
  const r = await send({ type: 'clear', incog: await privP });
  if (r && r.ids && r.ids.length) snack('Lists cleared (' + r.ids.length + ')', r.ids);
  load();
};
$('wipe').onclick = async () => {
  if (!confirm('Wipe everything now? All clips — favourites too — are deleted for good.')) return;
  await send({ type: 'wipeNow' }); snack('Everything wiped'); load();
};
$('debug').onclick = async () => {
  const { dbg } = await chrome.storage.local.get({ dbg: [] });
  const v = chrome.runtime.getManifest().version;
  const keys = (await send({ type: 'keys' }).catch(() => null)) || {};
  const miss = Object.entries(keys.kbMissing || {}).filter(([, m]) => m).map(([k]) => k);
  const text = ['Reel Catcher ' + v + ' — last ' + dbg.length + ' copies and pastes', navigator.userAgent,
    'shortcuts not set by the browser: ' + (miss.join(', ') || 'none'), ''].concat(dbg.map(l => [
    l.at + ' · ' + l.site + ' (' + l.host + ')' + (l.page ? ' ' + l.page : '') + ' · ' + (l.target || '?') + ' · ' + (l.ms || 0) + ' ms',
    ...(l.steps || []).map(s => '  ' + (s.ok ? '✓' : '✗') + ' ' + s.name + ' ' + s.ms + ' ms' + (s.why ? ' — ' + s.why : '')),
    l.input ? '  captured ' + l.input.type + ' ' + (l.input.size / 1048576).toFixed(1) + ' MB' : '',
    l.times ? '  converter: ' + Object.entries(l.times).map(([k, t]) => k + ' ' + t + ' ms').join(', ') : '',
    l.result ? '  ✓ ' + l.result.kind + ' ' + (l.result.size / 1048576).toFixed(1) + ' MB · ' + l.result.info : '  ✗ ' + (l.error || 'unknown error'),
    ''].filter(x => x !== '').join('\n'))).join('\n\n');
  try { await navigator.clipboard.writeText(text); snack(dbg.length ? 'Debug report copied (' + dbg.length + ' entries)' : 'Nothing recorded yet'); }
  catch (_) { snack('Could not copy the report'); }
};

// ---------------- keyboard ----------------
document.addEventListener('keydown', async e => {
  if (viewing) { if (e.key === 'Escape') { e.preventDefault(); closeViewer(); } return; }
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); $('q').focus(); $('q').select(); return; }
  if (selMode && !document.activeElement.matches('input,textarea,select')) {
    if (e.key === 'Escape') { e.preventDefault(); return setSel(false); }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'a') { e.preventDefault(); shown.forEach(c => picked.add(c.id)); return render(); }
    if (e.key === ' ' && shown.length) { e.preventDefault(); return togglePick(Math.max(0, kb), e.shiftKey); }
    if (e.key === 'Delete' && pickedNow().length) { e.preventDefault(); return $('bDel').click(); }
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault(); kb = Math.max(0, Math.min(shown.length - 1, kb + (e.key === 'ArrowDown' ? 1 : -1))); render();
      const el = document.querySelector('.card.kb'); if (el) el.scrollIntoView({ block: 'nearest' }); return;
    }
    return;
  }
  const inSearch = document.activeElement === $('q');
  if (document.activeElement && document.activeElement.matches('.name,.tags,select')) return;
  if (inSearch && !/^(ArrowUp|ArrowDown|Enter|Escape)$/.test(e.key)) return;
  if (e.key === 'Escape' && inSearch && $('q').value) { e.preventDefault(); $('q').value = ''; render(); return; }
  if (!shown.length) return;
  const c = shown[Math.max(0, kb)];
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
    e.preventDefault();
    kb = Math.max(0, Math.min(shown.length - 1, kb + (e.key === 'ArrowDown' ? 1 : -1)));
    await send({ type: 'select', id: shown[kb].id }); await load();
    const el = document.querySelector('.card.kb'); if (el) el.scrollIntoView({ block: 'nearest' });
  } else if (e.key === 'Enter' && c) { e.preventDefault(); pasteHere(c.id, 'paste'); }
  else if (e.key === 'Delete' && c && !inSearch) { e.preventDefault(); del(c.id); }
  else if (e.key.toLowerCase() === 'f' && c && !inSearch && !e.ctrlKey && !e.altKey) { e.preventDefault(); toggleFav(c); }
  else if (e.key.toLowerCase() === 'g' && c && !inSearch && !e.ctrlKey && !e.altKey && !/^image\//.test(c.mime || '')) { e.preventDefault(); makeGif(c.id); }
});

// ---------------- quick settings (everything else: options.html) ----------------
function summary() {
  const n = [];
  if (S.noMeta) n.push('New clips are saved without names, thumbnails or links.');
  if (S.wipeOnClose) n.push('Clips (except kept ones and favourites) are deleted when you close the browser.');
  $('note').textContent = n.join(' ');
}
async function loadSettings() {
  S = await chrome.storage.local.get(DEF);
  $('ttl').value = String(S.ttlMin);
  $('privacy').checked = !!S.privacy;
  $('afterPaste').value = ['keep', 'now', '10', '60'].includes(S.afterPaste) ? S.afterPaste : (S.oneShot ? 'now' : 'keep');
  summary(); siteSwitch(); showUpdate();
}
// ---- this site: capture on/off ----
const cleanHost = h => String(h || '').trim().toLowerCase().replace(/^[a-z]+:\/\//, '').replace(/[/:?#].*$/, '').replace(/^\*\./, '').replace(/^www\./, '');
const offList = () => [...new Set(String(S.hookOff || '').split(/[\s,]+/).map(cleanHost).filter(h => /^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(h)))];
let siteHost = '';
async function siteSwitch() {
  try {
    const [t] = await chrome.tabs.query({ active: true, currentWindow: true });
    siteHost = t && /^https?:/.test(t.url || '') ? cleanHost(new URL(t.url).hostname) : '';
  } catch (_) { siteHost = ''; }
  $('hookSiteLab').hidden = $('hookSiteSw').hidden = !siteHost;
  if (!siteHost) return;
  $('hookSiteLab').textContent = 'Capture videos on ' + siteHost;
  $('hookSite').checked = !offList().some(h => siteHost === h || siteHost.endsWith('.' + h));
}
$('hookSite').onchange = async () => {
  if (!siteHost) return;
  const list = offList().filter(h => !(siteHost === h || siteHost.endsWith('.' + h)));
  if (!$('hookSite').checked) list.push(siteHost);
  await save('hookOff', list.join('\n'));
  await send({ type: 'settingsChanged', hookOff: S.hookOff });
  siteSwitch();
  snack(($('hookSite').checked ? 'Capture is on for ' : 'Capture is off for ') + siteHost + ' — reload the tab');
};
// ---- updates ----
const newer = (a, b) => { const x = String(a).split('.').map(Number), y = String(b).split('.').map(Number); for (let i = 0; i < Math.max(x.length, y.length); i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0); return false; };
async function showUpdate() {
  const { updateInfo } = await chrome.storage.local.get({ updateInfo: null });
  const on = !!(updateInfo && updateInfo.version && newer(updateInfo.version, chrome.runtime.getManifest().version));
  $('upd').hidden = !on;
  if (!on) return;
  $('updText').textContent = 'Reel Catcher ' + updateInfo.version + ' is out (you have ' + chrome.runtime.getManifest().version + ')' + (updateInfo.notes ? ' — ' + updateInfo.notes : '');
  $('updBtn').hidden = !updateInfo.url;
  $('updBtn').onclick = () => chrome.tabs.create({ url: updateInfo.url });
}
// ---- "What's new" after an update (the background notes the version when the extension updates) ----
const openNews = () => { chrome.tabs.create({ url: chrome.runtime.getURL('news.html') }); closeUi(); };
async function showNews() {
  const { newsFor } = await chrome.storage.local.get({ newsFor: '' });
  const v = chrome.runtime.getManifest().version;
  $('news').hidden = newsFor !== v;
  if (newsFor === v) $('newsText').textContent = '🎉 Reel Catcher was updated to ' + v + '.';
}
$('newsBtn').onclick = async () => { await chrome.storage.local.set({ newsFor: '' }); openNews(); };
$('newsX').onclick = async () => { await chrome.storage.local.set({ newsFor: '' }); $('news').hidden = true; };
$('newsLink').onclick = openNews;
showNews();
// ---- the side panel ----
$('toPanel').hidden = PANEL || !chrome.sidePanel;
$('toPanel').onclick = async () => {
  try { const w = await chrome.windows.getCurrent(); await chrome.sidePanel.open({ windowId: w.id }); window.close(); }
  catch (e) { snack('Could not open the panel: ' + e.message); }
};
if (PANEL) {                                      // follow the tab you're on: "capture on this site", running copies
  chrome.windows.getCurrent().then(w => {
    const mine = t => t && t.windowId === w.id;
    chrome.tabs.onActivated.addListener(i => { if (i.windowId === w.id) { activeTab = null; siteSwitch(); running(); } });
    chrome.tabs.onUpdated.addListener((id, ch, t) => { if (ch.url && t.active && mine(t)) { activeTab = null; siteSwitch(); } });
  }).catch(() => {});
}
$('allSettings').onclick = () => { chrome.runtime.openOptionsPage(); closeUi(); };
$('diagBtn').onclick = () => { chrome.tabs.create({ url: chrome.runtime.getURL('diag.html') }); closeUi(); };
$('packs').onclick = () => { chrome.tabs.create({ url: chrome.runtime.getURL('pack.html') }); closeUi(); };
const save = async (k, v) => { S[k] = v; await chrome.storage.local.set({ [k]: v }); summary(); };
$('ttl').onchange = async () => { await save('ttlMin', +$('ttl').value); await send({ type: 'settingsChanged', ttlMin: S.ttlMin }); load(); };
$('afterPaste').onchange = async () => { await save('afterPaste', $('afterPaste').value); await save('oneShot', $('afterPaste').value === 'now'); };
$('privacy').onchange = async () => { await save('privacy', $('privacy').checked); render(); };
// keyboard shortcuts the browser didn't assign (it happens in Opera GX and some Edge setups)
(async () => {
  const r = await send({ type: 'keys' }).catch(() => null);
  const miss = r && r.kbMissing ? Object.entries(r.kbMissing).filter(([, m]) => m).map(([k]) => k) : [];
  if (!miss.length) return;
  const names = { 'paste-video': 'Alt+V', 'drop-video': 'Alt+Shift+V', 'copy-hovered': 'Alt+C', 'wipe-all': 'Alt+Shift+Delete' };
  $('kbText').textContent = 'This browser didn\'t set ' + miss.map(k => names[k] || k).join(', ') + ' for Reel Catcher. They still work while a web page has focus; to make them work everywhere, set them in Keyboard shortcuts.';
  $('kbwarn').hidden = false;
})();
$('kbBtn').onclick = () => chrome.tabs.create({ url: 'chrome://extensions/shortcuts' }).catch(() => snack('Open your browser\'s Extensions page → Keyboard shortcuts'));
try { if (localStorage.getItem('rcSettingsOpen') === '1') $('settings').open = true; } catch (_) {}
$('settings').addEventListener('toggle', () => { try { localStorage.setItem('rcSettingsOpen', $('settings').open ? '1' : '0'); } catch (_) {} });

// ---------------- copies running in the current tab ----------------
let activeTab = null;
async function running() {
  try {
    if (!activeTab) [activeTab] = await chrome.tabs.query({ active: true, currentWindow: true });
    const r = activeTab && await chrome.tabs.sendMessage(activeTab.id, { type: 'jobs' }).catch(() => null);
    $('running').hidden = !(r && r.n);
    if (r && r.n) { $('runText').textContent = r.n + (r.n > 1 ? ' copies' : ' copy') + ' running: ' + r.list.join(' · '); $('runText').title = r.list.join('\n'); }
  } catch (_) { $('running').hidden = true; }
}
$('cancelAll').onclick = async () => {
  if (activeTab) await chrome.tabs.sendMessage(activeTab.id, { type: 'cancelAll' }).catch(() => {});
  setTimeout(running, 400);
};
chrome.storage.onChanged.addListener((ch, area) => { if (area === 'local' && (ch.clipKeys || ch.clipKeysPriv || ch.selId || ch.libRev || ch.basket)) load(); });
privP.then(p => { $('privNote').hidden = !p; });

loadSettings().then(load);
running();
setInterval(load, 15000);
setInterval(running, 1000);
