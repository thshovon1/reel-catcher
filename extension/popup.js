const $ = id => document.getElementById(id);
// the same page is the popup and the side panel (popup.html?panel=1): the panel stays open and follows the active tab
const PANEL = new URLSearchParams(location.search).has('panel');
const closeUi = () => { if (!PANEL) window.close(); };
document.documentElement.classList.toggle('panel', PANEL);
const send = m => chrome.runtime.sendMessage(m);
const DEF = self.VCP_DEFAULTS;
const I = {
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
const mb = n => Number((n / 1e6).toFixed(n < 1e8 ? 2 : 0)) + ' MB';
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
let editing = false, tab = 'all', S = Object.assign({}, DEF), data = null, shown = [], kb = -1;
let siteF = '', selMode = false, lastPick = -1;     // site filter chip · select mode (several clips at once)
let chat = null;                                    // the chat you pasted into last ({ name }) — "→ Telegram"

let basket = new Set();                             // ids in "To send"                         // cards whose "⋯" buttons are showing
const picked = new Set();

// is this popup in a private (Incognito) window? clips copied there are shown only there
const privP = chrome.windows.getCurrent().then(w => !!(w && w.incognito), () => false);
const icons = {
  toPanel:'M3 4h18v16H3z M15 4v16',
  settingsBtn:'M3 7h4m4 0h10M3 17h10m4 0h4M7 5h4v4H7zm6 10h4v4h-4z',
  selBtn:'M3 4h13M3 4v16h17V9M8 11l4 4 9-10',
  grid:'M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z',
  list:'M4 5h1m4 0h11M4 12h1m4 0h11M4 19h1m4 0h11',
  box:'M3 4h18v4H3zM5 8v12h14V8m-9 4h4',
  close:'M6 6l12 12M18 6L6 18',
  paste:'M8 5H5v16h14V5h-3M8 3h8v4H8zm1 9h6m-6 4h4'
};
for (const [key, path] of Object.entries(icons)) I[key] = `<svg viewBox="0 0 24 24"><path d="${path}"/></svg>`;
for (const [id, icon] of Object.entries({
  toPanel:I.toPanel, toolsBtn:I.dots, settingsBtn:I.settingsBtn, selBtn:I.selBtn,
  bKeep:I.pin, bFav:I.star, bBasket:I.tray, bZip:I.save+' ZIP', bPack:I.box, bDel:I.del, bX:I.close
})) $(id).innerHTML = icon;

$('downloads').insertAdjacentHTML('afterbegin', I.save);
const layoutKey = PANEL ? 'panelTiles' : 'popupTiles';
function setLayout(tiles) {
  document.body.classList.toggle('tiles', tiles);
  $('viewBtn').title = tiles ? 'Switch to Library' : 'Switch to Gallery';
  $('viewBtn').setAttribute('aria-label', $('viewBtn').title);
  $('viewBtn').innerHTML = tiles ? I.list : I.grid;
}
setLayout(localStorage.getItem(layoutKey) === '1');
$('viewBtn').onclick = () => {
  const tiles = !document.body.classList.contains('tiles');
  setLayout(tiles);
  localStorage.setItem(layoutKey, tiles ? '1' : '0');
};
$('downloads').onclick = () => { chrome.tabs.create({ url:chrome.runtime.getURL('downloads.html') }); closeUi(); };
$('pasteSelected').onclick = () => pasteHere($('pasteSelected').dataset.id, 'paste');
$('tools').addEventListener('click', e => { if (e.target.closest('button')) $('tools').hidePopover(); });

function cardNode(c) {
  const card = document.createElement('article');
  card.className = 'card';
  card.dataset.id = c.id;
  const thumb = okThumb(c.thumb);
  const format = /gif/.test(c.mime) ? 'GIF' : c.kind === 'gif' ? 'MP4 loop' : 'Video';
  const info = [c.site, resLabel(c), format].filter(Boolean).join(' · ');
  card.innerHTML = `
    <div class="thumb" draggable="true" role="button" tabindex="0" aria-label="Open in Focus" title="Open in Focus or drag to export">
      <span class="chk"></span>${thumb ? '' : I.film}
      ${fmtLen(c.dur) ? `<span class="len">${fmtLen(c.dur)}</span>` : ''}
      ${c.incog ? '<span class="pv">Private</span>' : ''}
    </div>
    <div class="body">
      <div class="top">
        <input class="name" value="${esc(c.name)}" maxlength="80" spellcheck="false" title="Click to rename">
        <span class="pill" title="Selected" hidden>✓</span>
      </div>
      <div class="meta" title="${esc(c.fmt || info)}">
        <b>${mb(c.size)}</b> · ${esc(resLabel(c) || format)}
        ${c.converting ? ' · <span class="conv">Converting…</span>' : ''}
        ${c.sentN ? ` · <span title="Last pasted into ${esc(c.sentTo)}">Pasted ${esc(c.sentN)}×</span>` : ''}
      </div>
      ${c.fav ? `<input class="tags" maxlength="120" value="${esc(c.tags)}" placeholder="Add tags…" spellcheck="false">` : ''}
      <div class="actions"><span class="timer"></span>
        <button class="ib paste" title="Paste this clip" aria-label="Paste this clip">${I.paste}</button>
        ${/^image\//.test(c.mime || '') ? '' : `<button class="ib mkgif" title="Edit clip (G)">${I.cut}</button>`}
        <button class="ib fav ${c.fav ? 'on' : ''}" title="${c.fav ? 'Remove from favourites' : 'Add to favourites'} (F)">${I.star}</button>

        <button class="ib dots" title="More actions" aria-haspopup="true">${I.dots}</button>
      </div>
    </div>`;
  if (thumb) card.querySelector('.thumb').style.backgroundImage = `url("${c.thumb}")`;
  card.pill = card.querySelector('.pill');
  card.timer = card.querySelector('.timer');
  return card;
}

// One transient menu, built only for the active clip. The native popover handles light dismissal.
function openMenu(card,c) {
  const menu = document.createElement('div');
  menu.className = 'menu'; menu.popover = 'auto';
  function add(action,icon,text) {
    const button = document.createElement('button');
    button.className = 'ib ' + action;
    button.innerHTML = icon;
    button.append(text);
    menu.append(button);
  }
  add('save',I.save,'Download original');
  if (chat) add('send',I.send,'Send to ' + chat.name);
  add('bk',I.tray,basket.has(c.id) ? 'Remove from queue' : 'Queue for pasting');
  if (!c.fav) {
    add(c.expires ? 'pin' : 'pin on',I.pin,c.expires ? 'Keep indefinitely' : 'Resume auto-delete');
    if (c.expires && minsLeft(c) < 60) add('ext',I.clock,'Keep one more hour');
    add('mv',I.swap,'Move to ' + (c.kind === 'gif' ? 'Videos' : 'GIFs'));
  }
  if (/^https?:\/\//i.test(c.src)) {
    add('open',I.open,'Open original post');
    add('plink',I.link,'Paste post link');
  }
  add('del',I.del,'Delete clip');
  card.append(menu);
  menu.addEventListener('toggle', () => { if (!menu.matches(':popover-open')) menu.remove(); });
  menu.showPopover();
  const box = card.querySelector('.dots').getBoundingClientRect();
  menu.style.margin = '0';
  menu.style.inset = `${Math.max(8, Math.min(box.bottom,innerHeight-menu.offsetHeight-8))}px auto auto ${Math.max(8,box.right-menu.offsetWidth)}px`;
  menu.firstChild.focus({preventScroll:true});
}

// Keep a small set of recently filtered cards so backspacing in search can
// restore their controls and thumbnails without parsing the templates again.
// Lists of up to 1,000 cards attach in one go. Longer ones attach the first
// screenful (and the keyboard target) at once and the rest in slices, so a large
// library opens and clears a search without freezing the popup.
const cards = new Map(), SYNC_ALL = 1000, FIRST = 120, SLICE = 500;
let rendered = [], attached = 0, growTimer = 0;
function drawCards(q) {
  clearTimeout(growTimer);
  const list = $('list');
  const reorder = rendered !== shown;
  if (reorder) {
    const visible = new Set(shown.map(c => c.id));
    let budget = 48;
    for (const [id,card] of cards) {
      if (visible.has(id)) continue;
      card.remove();
      if (!current.has(id) || --budget < 0) cards.delete(id);
    }
    rendered = shown;
    attached = 0;
  }
  if (!shown.length) {
    stopHover();
    const type = {all:'clips',gif:'GIFs',video:'videos',fav:'favourites'}[tab];
    const tip = q ? 'Try a different keyword or choose Recent for all clips.' : tab === 'fav'
      ? 'Star a clip to keep it here without an expiry date.'
      : 'Hover over a video and press <kbd>Alt + C</kbd> to copy it. Paste into a chat with <kbd>Alt + V</kbd>.';
    list.innerHTML = `<div class="empty">${q ? I.list : tab === 'fav' ? I.star : I.box}
      <b>${q ? 'No matching clips' : 'No '+type+' yet'}</b><p>${tip}</p></div>`;
    return;
  }
  list.querySelector('.empty')?.remove();
  // Growing a lot: detach the few cards left and append everything in order.
  if (reorder && list.children.length && shown.length > list.children.length + 80) for (const el of [...list.children]) el.remove();
  attachCards(0, shown.length <= SYNC_ALL ? shown.length : Math.min(shown.length, Math.max(attached, FIRST, kb + 1)));
  if (hov && !hov.isConnected) stopHover();
}
// Update cards [from, to) of the shown list; the ones not yet attached are placed in order.
function attachCards(from, to) {
  const list = $('list');
  const tail = list.children.length === attached ? document.createDocumentFragment() : null;
  for (let i = from; i < to; i++) {
    const c = shown[i];
    let card = cards.get(c.id);
    if (!card || (card.clip !== c && Object.keys(c).some(k => k !== 'selected' && card.clip[k] !== c[k]))) {
      const fresh = cardNode(c);
      card?.replaceWith(fresh);
      cards.set(c.id,card = fresh);
    }
    card.clip = c;
    if (card.index !== i) {
      card.index = i;
      card.dataset.i = i;
    }
    const flags = (c.selected && !selMode ? 1 : 0) | (i === kb ? 2 : 0) | (picked.has(c.id) ? 4 : 0);
    if (card.flags !== flags) {
      card.flags = flags;
      card.classList.toggle('sel', !!(flags & 1));
      card.classList.toggle('kb', i === kb);
      card.classList.toggle('picked', !!(flags & 4));
      card.pill.hidden = !(flags & 1);
    }
    if (i >= attached) {
      const remaining = left(c);
      if (card.timer.dataset.label !== remaining) {
        card.timer.innerHTML = remaining;
        card.timer.dataset.label = remaining;
      }
      if (tail) tail.appendChild(card);
      else if (list.children[i] !== card) list.insertBefore(card,list.children[i] || null);
    }
  }
  if (tail) list.appendChild(tail);
  attached = Math.max(attached, to);
  if (attached < shown.length) growTimer = setTimeout(() => attachCards(attached, Math.min(shown.length, attached + SLICE)), 0);
}

const current = new Map();
const siteName = c => c.site || 'Other';
let groups, filterState, loading, refresh;
function indexLibrary(result) {
  data = result;
  data.expired ||= [];
  const all = data.clips.concat(data.favs).sort((a,b) => b.created-a.created);
  current.clear();
  for (const c of all) {
    current.set(c.id,c);
    c.searchText = [c.name,c.collection,c.tags,c.fmt,c.site].join(' ').toLowerCase();
  }
  groups = {all,video:[],gif:[],fav:data.favs};
  for (const c of data.clips) groups[c.kind === 'gif' ? 'gif' : 'video'].push(c);
  filterState = null;
  basket = new Set(data.basket || []);
  for (const id of picked) if (!current.has(id)) picked.delete(id);
  for (const id of blobs.keys()) if (current.get(id)?.size !== blobs.get(id).size) release(id);
  if (viewing && !current.has(viewing.id)) closeViewer();
  render();
}

// Storage events and the originating action often invalidate the same snapshot.
// Allow only one large message in flight, with one trailing refresh if necessary.
function load() {
  if (loading) { refresh = true; return loading; }
  loading = (async () => {
    try {
      const incog = await privP;
      do {
        refresh = false;
        const result = await send({type:'list',incog});
        if (!refresh && result?.stats) indexLibrary(result);
      } while (refresh);
    } finally { loading = null; }
  })();
  return loading;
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
// A selection change needs no thumbnail transfer. Unknown IDs (including a
// private-window selection) must be resolved by the background's visibility rules.
function applySelection(id) {
  const next = current.get(id);
  if (!next || loading) return load();
  const previous = groups.all.find(c => c.selected);
  if (previous) previous.selected = false;
  next.selected = true;
  render();
}
async function selectClip(id) {
  const result = await send({type:'select',id});
  if (!result?.ok) return load();
  // Storage events also notify other open panels. Don't overwrite a newer choice.
  if (!current.get(id)?.selected && (kb < 0 || shown[kb]?.id === id)) return applySelection(id);
  render();
}
// The footer and Enter must always resolve to the same visible result.
function pasteTarget() {
  return shown[kb] || shown.find(c => c.selected) || shown[0];
}
function render() {
  if (!data) return;
  document.body.classList.toggle('priv', !!S.privacy);
  if (editing) {
    if (S.privacy && !$('pasteSelected').hidden) $('pasteName').textContent = 'Paste clip';
    return;
  }
  const max = data.max || S.slots;
  const labels = { all:'Recent', video:'Videos', gif:'GIFs', fav:'Saved' };
  for (const button of document.querySelectorAll('.tab')) {
    const k = button.dataset.k;
    if (button.count !== groups[k].length) {
      button.count = groups[k].length;
      button.innerHTML = labels[k]+' <i>'+button.count+'</i>';
    }
    button.classList.toggle('on',k === tab);
    button.setAttribute('aria-pressed',String(k === tab));
  }
  const q = $('q').value.trim().toLowerCase();
  const base = groups[tab];
  const changed = !filterState || filterState.tab !== tab || filterState.site !== siteF;
  if (changed) {
    // site chips: only when this list holds clips from more than one site
    const bySite = new Map();
    for (const c of base) bySite.set(siteName(c), (bySite.get(siteName(c)) || 0) + 1);
    if (siteF && !bySite.has(siteF)) siteF = '';
    $('chips').hidden = bySite.size < 2;
    if (bySite.size >= 2) {
      const sorted = [...bySite].sort((a, b) => (a[0] === 'Other') - (b[0] === 'Other') || b[1] - a[1] || a[0].localeCompare(b[0]));
      $('chips').innerHTML = `<button class="chip ${siteF ? '' : 'on'}" data-s="">All<i>${base.length}</i></button>` +
        sorted.map(([n, k]) => `<button class="chip ${siteF === n ? 'on' : ''}" data-s="${esc(n)}">${esc(n)}<i>${k}</i></button>`).join('');
    }
  }
  if (changed || q !== filterState.q) {
    shown = !siteF && !q ? base : base.filter(c => (!siteF || siteName(c) === siteF) && c.searchText.includes(q));
    filterState = {tab,site:siteF,q};
  }
  $('count').textContent = tab === 'gif' || tab === 'video' ? base.length+' / '+max : '';
  $('meter').textContent = data.stats.count + ' clip' + (data.stats.count === 1 ? '' : 's') + ' · ' + mb(data.stats.bytes) + diskText;
  document.body.classList.toggle('selmode', selMode);
  $('selBtn').classList.toggle('on', selMode);
  $('bulk').hidden = !selMode;
  if (selMode) {
    const selection = pickedNow(), n = selection.length;
    $('bulkN').textContent = n + ' selected';
    const allFav = n && selection.every(c => c.fav);
    $('bFav').classList.toggle('on', !!allFav); $('bFav').title = allFav ? 'Remove from favourites' : 'Favourite (never expire)';
    ['bFav', 'bKeep', 'bBasket', 'bZip', 'bPack', 'bDel'].forEach(k => { $(k).disabled = !n; });
  }
  if (kb >= shown.length || (kb >= 0 && !selMode && !shown[kb].selected)) kb = -1;
  const target = pasteTarget();
  $('pasteSelected').hidden = !target || selMode;
  $('pasteSelected').dataset.id = target?.id || '';
  $('pasteName').textContent = !target ? '' : S.privacy ? 'Paste clip' : 'Paste ' + (target.name || 'clip');
  paintDestination($('destination'),selMode ? null : target);
  drawCards(q);
  if (viewing) focusView.refresh();
  // the "To send" basket
  const bk = (data.basket || []);
  $('basketBar').hidden = !bk.length || selMode;
  $('basketN').textContent = 'To send: ' + bk.length;
  $('bkSend').hidden = !chat;
  if (chat) {                                       // a long chat name is cut short ("…"), the full one is in the tooltip
    const s = document.createElement('span'); s.textContent = '→ ' + chat.name;
    $('bkSend').replaceChildren(s); $('bkSend').title = 'Send them all to ' + chat.name;
  }
  const ex = data.expired || [];
  if ($('expList').records === ex) return;
  $('expList').records = ex;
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
  const r = await send({ type: 'pasteActive', id, mode }).catch(e => ({ ok: false,
    reason: /message channel closed|message port closed/i.test(e.message) ? 'Reel Catcher restarted in the background. Try again' : e.message }));
  if (r && r.ok) closeUi();
  else if (viewing) $('vStatus').textContent = r?.reason || 'This page does not accept paste.';
  else snack('Could not paste: ' + ((r && r.reason) || 'this page does not accept it'));
}
async function makeGif(id) {
  const r = await send({ type: 'openEditor', id });
  if (r && r.ok) closeUi(); else snack('Could not open the GIF maker: ' + ((r && r.reason) || 'unknown error'));
}
async function del(id) { await send({ type: 'discard', id }); snack('Clip deleted', [id]); load(); }
async function toggleFav(c) { await send({ type: 'fav', id: c.id, on: !c.fav }); if (!c.fav) snack('★ Added to favourites — it won\'t expire'); load(); }

// ---------------- select several clips ----------------
function setSel(on) { selMode = on; if (!on) { picked.clear(); lastPick = -1; trimPreviews(); } stopHover(); render(); }
function togglePick(i, range) {
  const c = shown[i]; if (!c) return;
  if (range && lastPick >= 0 && lastPick < shown.length) { const [a, b] = [Math.min(lastPick, i), Math.max(lastPick, i)]; for (let k = a; k <= b; k++) picked.add(shown[k].id); }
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
  snack('' + list.length + ' kept — they won\'t auto-delete'); load();
};
$('bPack').onclick = () => {
  const ids = pickedNow().map(c => c.id); if (!ids.length) return;
  chrome.tabs.create({ url: chrome.runtime.getURL('pack.html?ids=' + encodeURIComponent(ids.join(','))) }); closeUi();
};
$('bZip').onclick = async () => {
  const list = pickedNow(); if (!list.length) return;
  $('bZip').disabled = true; snack('Packing ' + list.length + ' clip' + (list.length > 1 ? 's' : '') + '…');
  try {
    const files = await clipFiles(list,S.downloadPattern);
    const zip = await ZipStore.write(files);
    saveBlob(zip,'reel-catcher-clips-' + new Date().toISOString().slice(0,10) + '.zip');
    snack('⬇ Saved ' + files.length + ' clip' + (files.length > 1 ? 's' : '') + ' as one .zip (' + mb(zip.size) + ')');
    setSel(false);
  } catch (e) { snack('Could not save: ' + e.message); }
  $('bZip').disabled = false;
};
$('bBasket').onclick = async () => {
  const ids = pickedNow().map(c => c.id); if (!ids.length) return;
  const r = await send({ type: 'basket', op: 'add', ids, incog: await privP }); setSel(false);
  snack('' + ids.length + ' in “To send” (' + ((r && r.basket) || []).length + ' in all) — paste them together in a chat'); load();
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
privP.then(p => send({ type: 'lastChat', incog: p })).then(r => { chat = r && r.ok ? r : null; render(); }).catch(() => {});
$('chips').addEventListener('click', e => { const b = e.target.closest('.chip'); if (b) { siteF = b.dataset.s; kb = -1; render(); } });

// ---------------- drag clips out: into a chat in a tab, a folder, the desktop or an app ----------------
// The file has to be ready the moment the drag starts, so it is read when the mouse comes over the clip.
const blobs = new Map(), urls = new Map(), reading = new Map();
function release(id) {
  URL.revokeObjectURL(urls.get(id));
  urls.delete(id);
  blobs.delete(id);
}
// Keep selected files available for synchronous multi-drag. Bound other hover
// previews so a long-lived panel cannot retain an entire library of videos.
function trimPreviews(keep) {
  if (blobs.size <= 4) return;
  const protectedIds = new Set([...picked,...(dragging || []),viewing?.id,keep]);
  for (const id of blobs.keys()) {
    if (!protectedIds.has(id)) release(id);
    if (blobs.size <= 4) break;
  }
}
function warm(id) {
  if (blobs.has(id)) return blobs.get(id);
  if (!reading.has(id)) {
    const request = ClipDB.getData(id).then(b => {
      if (!b || current.get(id)?.size !== b.size || document.hidden) return;
      blobs.set(id,b);
      urls.set(id,URL.createObjectURL(b));
      trimPreviews(id);
    }).catch(()=>{}).finally(()=>reading.delete(id));
    reading.set(id,request);
  }
  return reading.get(id);
}
$('list').addEventListener('pointerover', e => {
  const thumb = e.target.closest('.thumb');
  if (thumb && !thumb.contains(e.relatedTarget)) warm(thumb.closest('.card').dataset.id);
});
$('list').addEventListener('dragstart', e => {
  const th = e.target.closest('.thumb'); if (!th) return;
  stopHover();
  const id = th.closest('.card').dataset.id;
  const list = selMode && picked.has(id) ? pickedNow() : shown.filter(c => c.id === id);
  const ready = list.filter(c => blobs.has(c.id));
  if (!ready.length || ready.length !== list.length) { e.preventDefault(); list.forEach(c => warm(c.id)); return snack('One moment — loading the clip. Drag it again.'); }
  const dt = e.dataTransfer;
  dt.effectAllowed = 'copy';
  const usedNames = new Set();
  for (const c of ready) { const b = blobs.get(c.id); try { dt.items.add(new File([b], clipFilename(c, b, S.downloadPattern, usedNames), { type: b.type || c.mime })); } catch (_) {} }
  // to a folder / the desktop / some apps: the browser saves the file there (one file: the first)
  const c0 = ready[0], b0 = blobs.get(c0.id);
  try { dt.setData('DownloadURL', (b0.type || c0.mime) + ':' + clipFilename(c0, b0, S.downloadPattern) + ':' + urls.get(c0.id)); } catch (_) {}
  dragging = ready.map(c => c.id);
});
let dragging = null;
$('list').addEventListener('dragend', e => {
  if (dragging && e.dataTransfer && e.dataTransfer.dropEffect !== 'none') snack('✓ Dropped ' + (dragging.length > 1 ? dragging.length + ' clips' : 'the clip'));
  dragging = null; trimPreviews();
});

// ---------------- previews: muted on hover, with sound when the picture is clicked ----------------
async function fileUrl(id) {
  await warm(id);
  return urls.get(id);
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
  if (!th || th === hov || selMode || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  stopHover(); hov = th;
  const id = th.closest('.card').dataset.id, c = current.get(id);
  hovT = setTimeout(async () => {
    const u = c && await fileUrl(id);
    if (!u || hov !== th) return;
    const m = mediaEl(c, u, false); m.className = 'pvm'; th.appendChild(m);
  }, 220);
});
$('list').addEventListener('mouseout', e => { if (hov && !hov.contains(e.relatedTarget)) stopHover(); });
let viewing = null;
const focusView = createFocus({
  $, I, stopHover, fileUrl, mediaEl, trimPreviews, makeGif, toggleFav, paintDestination,
  clips:()=>shown, privacy:()=>S.privacy, current:()=>viewing, setCurrent:c=>{viewing=c},
  describe:c=>[resLabel(c),fmtLen(c.dur),mb(c.size)].filter(Boolean).join(' · '),
  thumb:c=>okThumb(c.thumb) ? c.thumb : '',
  paste:id=>pasteHere(id,'paste')
});
const openViewer = focusView.open, closeViewer = focusView.close;

$('list').addEventListener('contextmenu', e => {
  const card = e.target.closest('.card');
  if (card && !selMode && !e.target.closest('input,.menu')) {
    e.preventDefault(); openMenu(card,card.clip);
  }
});
$('list').addEventListener('click', async e => {
  const card = e.target.closest('.card'); if (!card) return;
  const id = card.dataset.id, c = current.get(id), i = +card.dataset.i;
  if (!c || e.target.closest('.name,.tags')) return;
  if (selMode) { e.preventDefault(); return togglePick(i, e.shiftKey); }
  if ((e.ctrlKey || e.metaKey) && !e.target.closest('.ib')) { selMode = true; return togglePick(i, false); }
  if (e.target.closest('.thumb')) return openViewer(c);
  const b = e.target.closest('.ib');
  if (!b) { kb = -1; return selectClip(id); }
  if (b.classList.contains('paste')) return pasteHere(id, 'paste');
  if (b.classList.contains('dots')) return openMenu(card,c);
  b.closest('.menu')?.hidePopover();
  if (b.classList.contains('send')) return sendTo([id]);
  if (b.classList.contains('bk')) { const r = await send({ type: 'basket', op: 'toggle', ids: [id], incog: await privP }); if (r && r.ok) snack(r.basket.includes(id) ? 'In “To send” (' + r.basket.length + ')' : 'Taken out of “To send”'); return load(); }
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
      saveBlob(blob,clipFilename(c,blob,S.downloadPattern));
      if (!m.fav && m.expires) await send({ type: 'keep', id, on: true });
    }
  }
  load();
});
$('list').addEventListener('focusin', e => { if (e.target.matches('.name,.tags')) editing = true; });
$('list').addEventListener('keydown', e => {
  if (e.target.matches('.thumb') && (e.key === 'Enter' || e.key === ' ')) {
    e.preventDefault(); e.stopPropagation(); e.target.click(); return;
  }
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
  e.target.value = e.target.defaultValue;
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
document.querySelector('.tabs').addEventListener('click', e => { const b = e.target.closest('.tab'); if (b && b.dataset.k) { tab = b.dataset.k; kb = lastPick = -1; siteF = ''; render(); document.querySelector('main').scrollTop = 0; } });
$('q').addEventListener('input', () => { tab = 'all'; siteF = ''; kb = 0; lastPick = -1; render(); document.querySelector('main').scrollTop = 0; });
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
  if (document.querySelector(':popover-open') || (e.target.closest('button,summary') && ['Enter',' '].includes(e.key))) return;
  if (viewing) return;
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
  const c = pasteTarget();
  if (e.key === ' ' && c && !inSearch) { e.preventDefault(); openViewer(c); return; }
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
    e.preventDefault();
    kb = Math.max(0, Math.min(shown.length - 1, shown.indexOf(c) + (e.key === 'ArrowDown' ? 1 : -1)));
    await selectClip(shown[kb].id);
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
  S = await chrome.storage.local.get({...DEF,downloadPattern:DEFAULT_PATTERN});
  $('appearance').value = S.theme || 'system';
  $('ttl').value = String(S.ttlMin);
  $('privacy').checked = !!S.privacy;
  $('afterPaste').value = ['keep', 'now', '10', '60'].includes(S.afterPaste) ? S.afterPaste : (S.oneShot ? 'now' : 'keep');
  summary(); siteSwitch(); showUpdate();
}
// ---- this site: capture on/off ----
const cleanHost = h => String(h || '').trim().toLowerCase().replace(/^[a-z]+:\/\//, '').replace(/[/:?#].*$/, '').replace(/^\*\./, '').replace(/^www\./, '');
$('capture').onclick = async () => {
  const button = $('capture');
  button.disabled = true;
  try {
    const [tab] = await chrome.tabs.query({active:true,currentWindow:true});
    if (!/^https?:/.test(tab?.url || '')) return snack('Open a web page with a video first.');
    const host = cleanHost(new URL(tab.url).hostname);
    if (offList().some(h => host === h || host.endsWith('.'+h))) return snack('Capture is off for this site. Enable it in quick settings.');
    const result = await chrome.tabs.sendMessage(tab.id, {type:'openCapture',fromPopup:true}, {frameId:0});
    if (result?.ok) closeUi();
    else snack(result?.reason || 'Reload this page to try again.');
  } catch {
    snack('Capture is unavailable here. Try refreshing the video page.');
  } finally { button.disabled = false; }
};
const offList = () => [...new Set(String(S.hookOff || '').split(/[\s,]+/).map(cleanHost).filter(h => /^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(h)))];
let siteHost = '', siteRequest = 0, destination = null;
function paintDestination(button,c) {
  button.hidden = !destination || !c;
  if (button.hidden) return;
  const {label,limit,bytes} = destination;
  button.querySelector('span').textContent = S.privacy ? 'Smart Paste' : label;
  button.querySelector('b').textContent = c.size > bytes
    ? mb(c.size)+' → ≤ '+limit+' MB' : 'Within '+limit+' MB limit';
}
function paintLimits() {
  paintDestination($('destination'),selMode ? null : pasteTarget());
  paintDestination($('vDestination'),viewing);
}
$('destination').onclick = $('vDestination').onclick = () => {
  chrome.tabs.create({url:chrome.runtime.getURL('options.html#paste')}); closeUi();
};
async function siteSwitch() {
  const request = ++siteRequest;
  destination = null;
  paintLimits();
  let origin;
  try {
    const [t] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (request !== siteRequest) return;
    siteHost = t && /^https?:/.test(t.url || '') ? cleanHost(new URL(t.url).hostname) : '';
    if (siteHost) origin = new URL(t.url).origin;
  } catch (_) { if (request !== siteRequest) return; siteHost = ''; }
  $('hookSiteLab').hidden = $('hookSiteSw').hidden = !siteHost;
  if (!siteHost) return;
  send({type:'pasteInfo', origin}).then(r=>{
    if (request !== siteRequest || !r?.ok || !r.bytes) return;
    const label = /(^|\.)messenger\.com$/.test(siteHost) ? 'Messenger' :
      /(^|\.)facebook\.com$/.test(siteHost) ? 'Facebook' : siteHost;
    destination = {...r,label};
    paintLimits();
  }).catch(()=>{});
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
  $('updBtn').hidden = !/^https:\/\//i.test(updateInfo.url);
  $('updBtn').onclick = () => chrome.tabs.create({ url: updateInfo.url });
}
// ---- "What's new" after an update (the background notes the version when the extension updates) ----
const openNews = () => { chrome.tabs.create({ url: chrome.runtime.getURL('news.html') }); closeUi(); };
async function showNews() {
  const { newsFor } = await chrome.storage.local.get({ newsFor: '' });
  const v = chrome.runtime.getManifest().version;
  $('news').hidden = newsFor !== v;
  if (newsFor === v) $('newsText').textContent = 'Reel Catcher was updated to ' + v + '.';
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
$('appearance').onchange = () => save('theme', $('appearance').value);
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
chrome.storage.onChanged.addListener((ch, area) => {
  if (area !== 'local') return;
  if (ch.clipKeys || ch.clipKeysPriv || ch.libRev || ch.basket) load();
  else if (ch.selId) applySelection(ch.selId.newValue);
  if (ch.theme || ch.smartMB || ch.smartPaste || ch.fitRules || ch.downloadPattern || ch.privacy || ch.hookOff || ch.afterPaste || ch.ttlMin) loadSettings().then(render);
});
privP.then(p => { $('privNote').hidden = !p; });

loadSettings().then(load);
running();
document.addEventListener('visibilitychange', () => {
  if (!document.hidden) { load(); running(); }
  else {
    stopHover();
    if (viewing) closeViewer();
    for (const id of blobs.keys()) if (id !== viewing?.id && !dragging?.includes(id) && !picked.has(id)) release(id);
  }
});
setInterval(() => { if (!document.hidden) load(); }, 60000);
setInterval(() => { if (!document.hidden) running(); }, 1500);
