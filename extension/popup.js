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
  filter:'M4 6h16M7 12h10M10 18h4',
  tag:'M3 12V4h8l10 10-8 8zM7.5 8.5h.01',
  paste:'M8 5H5v16h14V5h-3M8 3h8v4H8zm1 9h6m-6 4h4'
};
for (const [key, path] of Object.entries(icons)) I[key] = `<svg viewBox="0 0 24 24"><path d="${path}"/></svg>`;
for (const [id, icon] of Object.entries({
  toPanel:I.toPanel, toolsBtn:I.dots, settingsBtn:I.settingsBtn, selBtn:I.selBtn,
  bKeep:I.pin, bFav:I.star, bBasket:I.tray, bZip:I.save+' ZIP', bPack:I.box, bDel:I.del, bX:I.close, filterBtn:I.filter, bTags:I.tag
})) $(id).innerHTML = icon;

$('downloads').insertAdjacentHTML('afterbegin', I.save);
// ---- one card, several files: the chosen one is what gets pasted, dragged, saved and previewed ----
const act = c => (c && c.variants && c.variants.find(v => v.id === c.pick)) || c;
const asFile = c => { const a = act(c); return a === c ? c : Object.assign({}, c, { id: a.id, kind: a.kind, mime: a.mime, size: a.size, fmt: a.fmt, w: a.w || c.w, h: a.h || c.h, dur: a.dur || c.dur, converting: a.converting }); };
const formOf = c => /^image\/gif/.test(c.mime || '') ? 'gif' : /^video\//.test(c.mime || '') ? 'mp4' : 'other';
const FORM = { gif: 'GIF', mp4: 'MP4', other: 'Picture' };
const small = n => n >= 1e8 ? Math.round(n / 1e6) + ' MB' : n >= 1e5 ? (n / 1e6).toFixed(1) + ' MB' : Math.max(1, Math.round(n / 1e3)) + ' KB';
const owner = new Map();                            // file id -> its card
const busy = new Map();                             // card id -> { job, form, p }: conversions started here
const layoutKey = PANEL ? 'panelTiles' : 'popupTiles';
let tilesOn = false;
function setLayout(tiles) {
  tilesOn = tiles;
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
  geo = null; drawWindow();
};
$('downloads').onclick = () => { chrome.tabs.create({ url:chrome.runtime.getURL('downloads.html') }); closeUi(); };
$('pasteSelected').onclick = () => pasteHere($('pasteSelected').dataset.id, 'paste');
$('tools').addEventListener('click', e => { if (e.target.closest('button')) $('tools').hidePopover(); });

function formChips(c) {
  const files = c.variants || [c], plain = ['mp4', 'gif'].map(form => files.find(v => v.id === c.pick && formOf(v) === form) || files.filter(v => formOf(v) === form).sort((a, b) => !!a.edit - !!b.edit)[0]);
  const b = busy.get(c.id), extra = files.length - plain.filter(Boolean).length;
  const chip = (form, v) => {
    if (b && b.form === form) return `<button class="fc f-${form} run" data-act="stop" style="--p:${Math.round(b.p * 100)}%" title="Cancel making the ${FORM[form]}"><b>${FORM[form]}</b> ${Math.round(b.p * 100)}%<u> ✕</u></button>`;
    if (v) return `<button class="fc f-${form}${RCFormats.typeName(v).length > 3 ? ' long' : ''}" data-file="${esc(v.id)}" aria-pressed="${v.id === act(c).id}" title="${RCFormats.typeName(v)} · ${small(v.size)}${v.edit ? ' · ' + esc(v.edit) : ''}. Click to use it for pasting">${RCFormats.typeName(v)}<i>${small(v.size)}</i></button>`;
    return files.every(x => formOf(x) === 'other') ? '' : `<button class="fc add" data-make="${form}" title="Make ${form === 'gif' ? 'an animated GIF' : 'an MP4'} from the saved file">+ ${FORM[form]}</button>`;
  };
  return `<span class="forms" role="group" aria-label="Formats">${chip('mp4', plain[0])}${chip('gif', plain[1])}<button class="fc more" data-act="forms" title="All files and formats" aria-label="All files and formats" aria-haspopup="true">${extra > 0 ? '+' + extra : '▾'}</button></span>`;
}
function cardNode(c) {
  const card = document.createElement('article');
  card.className = 'card';
  card.dataset.id = c.id;
  const a = act(c), thumb = okThumb(c.thumb);
  const info = [c.site, resLabel(c), RCFormats.typeName(a)].filter(Boolean).join(' · ');
  const labels = [c.collection, ...splitTags(c.tags).map(t => '#' + t)].filter(Boolean).join(' ');
  card.innerHTML = `
    <div class="thumb" draggable="true" role="button" tabindex="0" aria-label="Open in Focus" title="Open in Focus or drag to export">
      <span class="chk"></span>${thumb || c.thumbId ? '' : I.film}
      ${fmtLen(c.dur) ? `<span class="len">${fmtLen(c.dur)}</span>` : ''}
      ${c.incog ? '<span class="pv">Private</span>' : ''}
    </div>
    <div class="body">
      <div class="top">
        <input class="name" dir="auto" value="${esc(c.name)}" maxlength="80" spellcheck="false" title="Click to rename" aria-label="Clip name">
        <span class="pill" title="Selected" hidden>✓</span>
      </div>
      <div class="meta" title="${esc([a.fmt || c.fmt || info, labels].filter(Boolean).join(' · '))}">
        <b>${mb(a.size)}</b>${resLabel(asFile(c)) ? ' · ' + esc(resLabel(asFile(c))) : ''} · <span class="timer"></span>
        ${c.converting ? ' · <span class="conv">Converting…</span>' : ''}
        ${c.sentN ? ` · <span title="Last pasted into ${esc(c.sentTo)}">Pasted ${esc(c.sentN)}×</span>` : ''}
        ${labels ? ` · <span class="labels">${esc(labels)}</span>` : ''}
      </div>
      <div class="actions">${formChips(c)}
        <button class="ib paste" title="Paste this clip" aria-label="Paste this clip">${I.paste}</button>
        <button class="ib mkgif" title="Edit in Clip Studio (G)" aria-label="Edit in Clip Studio">${I.cut}</button>
        <button class="ib fav ${c.fav ? 'on' : ''}" title="${c.fav ? 'Remove from favourites' : 'Add to favourites'} (F)" aria-label="${c.fav ? 'Remove from favourites' : 'Add to favourites'}">${I.star}</button>
        <button class="ib dots" title="More actions" aria-label="More actions" aria-haspopup="true">${I.dots}</button>
      </div>
    </div>`;
  if (thumb) card.querySelector('.thumb').style.backgroundImage = `url("${c.thumb}")`;
  card.pill = card.querySelector('.pill');
  card.timer = card.querySelector('.timer');
  return card;
}
const splitTags = s => String(s || '').split(/[,;\n]+/).map(t => t.replace(/^#/, '').trim()).filter(Boolean);
// thumbnails come straight from the library, only for the cards on screen
const wanting = new Set();
async function fillThumbs(list) {
  const need = list.filter(c => c.thumbId && !c.thumb && !wanting.has(c.thumbId));
  if (!need.length || typeof ClipDB === 'undefined') return;
  need.forEach(c => wanting.add(c.thumbId));
  const got = await ClipDB.getMany(need.map(c => c.thumbId)).catch(() => []);
  need.forEach((c, i) => {
    wanting.delete(c.thumbId);
    const now = current.get(c.id) || c, t = got[i] && !got[i].deletedAt && okThumb(got[i].thumb) ? got[i].thumb : '';
    if (!t) return;
    now.thumb = c.thumb = t;
    const card = cards.get(c.id); if (card) { card.querySelector('.thumb').style.backgroundImage = `url("${t}")`; card.clip = now; }
  });
  if (viewing) focusView.refresh();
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
  add('save',I.save,'Download ' + RCFormats.typeName(act(c)));
  if (formOf(act(c)) !== 'gif') add('asgif',I.paste,'Paste as GIF');
  if (/^(?:gif|webm)$/.test(RCFormats.formOf(act(c)))) add('asmp4',I.paste,'Paste as MP4');
  add('forms',I.box,'Files and formats…');
  add('label',I.tag,'Collection and tags…');
  if (chat) add('send',I.send,'Send to ' + chat.name);
  add('bk',I.tray,inBasket(c) ? 'Remove from queue' : 'Queue for pasting');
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
  showMenu(menu, card.querySelector('.dots'));
}
function showMenu(menu, from) {
  menu.showPopover();
  const box = from.getBoundingClientRect();
  menu.style.margin = '0';
  menu.style.inset = `${Math.max(8, Math.min(box.bottom,innerHeight-menu.offsetHeight-8))}px auto auto ${Math.max(8,Math.min(innerWidth-menu.offsetWidth-8,box.right-menu.offsetWidth))}px`;
  (menu.querySelector('button')||menu).focus({preventScroll:true});
}

// Every file of a clip: use, paste, save, edit or remove one of them, or make another.
function openForms(card, c) {
  const menu = document.createElement('div'); menu.className = 'menu wide'; menu.popover = 'auto';
  const files = c.variants || [c], on = act(c).id;
  menu.innerHTML = '<h2>Files of this clip</h2>' + files.map(v => `<div class="file" data-file="${esc(v.id)}">
      <button class="use" aria-pressed="${v.id === on}" title="Use this file for pasting"><b class="f-${formOf(v)}">${RCFormats.typeName(v)}</b><span>${small(v.size)}${v.h ? ' · ' + Math.min(v.w, v.h) + 'p' : ''}${v.edit ? ' · ' + esc(v.edit) : ''}${v.name ? ' · ' + esc(v.name) : ''}</span></button>
      <button data-do="save" title="Download this file" aria-label="Download this file">${I.save}</button>
      <button data-do="edit" title="Edit this file" aria-label="Edit this file">${I.cut}</button>
      ${files.length > 1 ? `<button data-do="drop" class="del" title="Remove only this file (you can undo)" aria-label="Remove only this file">${I.del}</button>` : ''}</div>`).join('') +
    `<hr><div class="make"><label for="mkPreset">New GIF</label><select id="mkPreset">${[['', 'As in Settings'], ['lightning', 'Lightning'], ['balanced', 'Balanced'], ['high', 'High quality'], ['ultra', 'Ultra'], ['target', 'Target size']].map(([v, n]) => `<option value="${v}">${n}</option>`).join('')}</select><button data-do="gif">Make</button></div>
    <button data-do="muted">New MP4 without sound</button>`;
  card.append(menu);
  menu.addEventListener('toggle', () => { if (!menu.matches(':popover-open')) menu.remove(); });
  menu.addEventListener('click', async e => {
    e.stopPropagation();
    const b = e.target.closest('button'); if (!b) return;
    const id = b.closest('.file')?.dataset.file, what = b.dataset.do;
    if (what === 'gif') convert(c, 'gif', { preset: menu.querySelector('#mkPreset').value || undefined });
    if (what === 'muted') convert(c, 'mp4', { fx: { mute: true } });
    menu.hidePopover();
    if (!id) return;
    if (!what) return usePick(c, id);
    if (what === 'save') return download(c, id);
    if (what === 'edit') return makeGif(id);
    const r = await send({ type: 'variantDrop', id, incog: await privP }); snack(r?.ok ? 'File removed. The clip keeps its other files.' : 'Could not remove it', r?.ok ? [id] : null); load();
  });
  showMenu(menu, card.querySelector('.fc.more') || card);
}
async function usePick(c, id) {
  if (c.pick !== id || !c.selected) { await send({ type: 'variantPick', id, incog: await privP }); load(); }
}
async function download(c, id) {
  const [m, blob] = await Promise.all([ClipDB.getMeta(id), ClipDB.getData(id)]);
  if (!m || !blob) return snack('That file is gone. Refresh the list.');
  saveBlob(blob, clipFilename(Object.assign({}, c, { mime: m.mime, h: m.h || c.h }), blob, S.downloadPattern));
  if (!m.fav && m.expires) await send({ type: 'keep', id: c.id, on: true });
  load();
}
// make a missing format from the saved file. The card shows its progress; clicking it cancels.
async function convert(c, form, o = {}) {
  if (busy.has(c.id)) return snack('This clip is being converted already');
  const job = 'p-' + crypto.randomUUID().slice(0, 12), b = { job, form, p: 0 };
  busy.set(c.id, b); repaint(c.id);
  const r = await send(Object.assign({ type: 'variant', job, id: act(c).id, form, incog: await privP }, o)).catch(e => ({ ok: false, reason: e.message }));
  if (r?.ok && !r.existing) return;
  busy.delete(c.id); repaint(c.id);
  if (r?.ok) { snack(FORM[form] + ' selected. It was already saved.'); load(); } else snack('Could not make the ' + FORM[form] + ': ' + (r?.reason || 'unknown error'));
}
function repaint(id) { const c = current.get(id), old = cards.get(id); if (!c || !old || editing || old.querySelector('.menu')) return; const has = old.contains(document.activeElement); old.querySelector('.forms').outerHTML = formChips(c); if (has && !old.contains(document.activeElement)) old.querySelector('.thumb').focus({ preventScroll: true }); }
chrome.runtime.onMessage?.addListener(m => {
  if (m?.type === 'batchState') return privP.then(p => { if (!!m.priv === !!p) paintBatch(m.batch); });
  if (m?.type !== 'gifJob' && m?.type !== 'gifJobDone') return;
  for (const [id, b] of busy) if (b.job === m.job) {
    if (m.type === 'gifJob') { const p = Math.max(0, Math.min(1, m.p || 0)); if (Math.round(p * 50) !== Math.round(b.p * 50)) { b.p = p; repaint(id); } return; }
    busy.delete(id); repaint(id); load();
    snack(m.ok ? FORM[b.form] + ' ready' + (m.size ? ' · ' + small(m.size) : '') + (m.note ? ' · ' + m.note : '') : m.cancelled ? 'Cancelled. The saved file is unchanged.' : 'Could not make the ' + FORM[b.form] + ': ' + (m.reason || 'unknown error'));
  }
});

// Only the cards near the visible part exist. Each has a fixed place, so scrolling, searching and clearing a
// search cost the same with fifty clips or ten thousand. A few recent cards are kept to restore them quickly.
const cards = new Map(), KEEP_CARDS = 48;
let rendered = [], geo = null, winT = 0;
const GAP = 9, ROW_H = 92;
function geometry() {
  if (geo) return geo;
  const w = $('list').clientWidth || 410, cols = tilesOn ? Math.max(1, Math.floor((w + GAP) / (168 + GAP))) : 1, cw = (w - GAP * (cols - 1)) / cols;
  return geo = { cols, cw, h: tilesOn ? Math.round((cw - 14) * 9 / 16) + 116 : w < 285 ? Math.round((w - 16) * 9 / 16) + 122 : ROW_H, w };
}
// Redrawing replaces cards. The keyboard stays where it was: on the same button of the same clip, else on the clip that took its place.
function focusSpot() {
  const el = document.activeElement, card = el?.closest?.('.card'); if (!card || el.matches('input')) return null;
  return { id: card.dataset.id, i: +card.dataset.i || 0, sel: el.closest('.menu') ? '.dots' : el.dataset.file ? `[data-file="${CSS.escape(el.dataset.file)}"]` : el.dataset.make ? `[data-make="${CSS.escape(el.dataset.make)}"]` : ['fav', 'dots', 'paste', 'mkgif', 'thumb'].filter(k => el.classList.contains(k)).map(k => '.' + k)[0] };
}
function refocus(at) {
  if (!at || document.activeElement && document.activeElement !== document.body) return;
  const same = cards.get(at.id), card = same?.isConnected ? same : cards.get(shown[Math.min(at.i, shown.length - 1)]?.id);
  ((same === card && at.sel && card?.querySelector(at.sel)) || card?.querySelector('.dots') || $('tab' + tab[0].toUpperCase() + tab.slice(1)))?.focus({ preventScroll: true });
}
function drawCards(q) {
  const at = focusSpot() || leaving; leaving = null;
  paintCards(q); refocus(at);
}
let leaving = null;                                // where the keyboard was when a clip was deleted
function paintCards(q) {
  const list = $('list');
  rendered = shown;
  for (const id of cards.keys()) if (!current.has(id)) { cards.get(id).remove(); cards.delete(id); }
  if (!shown.length) {
    stopHover();
    for (const card of cards.values()) card.remove();
    trimCards(new Set());
    const type = {all:'clips',gif:'GIFs',video:'videos',fav:'favourites'}[tab], filtered = q || siteF || filtersOn();
    const tip = filtered ? 'Try a different keyword, or clear the filters.' : tab === 'fav'
      ? 'Star a clip to keep it here without an expiry date.'
      : 'Point at a video and choose MP4 or GIF, or press <kbd>Alt + C</kbd>. Paste into a chat with <kbd>Alt + V</kbd>.';
    list.style.height = '';
    list.innerHTML = `<div class="empty">${filtered ? I.list : tab === 'fav' ? I.star : I.box}
      <b>${filtered ? 'No matching clips' : 'No '+type+' yet'}</b><p>${tip}</p></div>`;
    return;
  }
  list.querySelector('.empty')?.remove();
  drawWindow();
  if (hov && !hov.isConnected) stopHover();
}
function windowRange() {
  const g = geometry(), main = $('main'), top = Math.max(0, (main.scrollTop || 0) - 12), high = main.clientHeight || 420, step = g.h + GAP, spare = tilesOn ? 2 : 5;
  const from = Math.max(0, Math.floor(top / step) - spare) * g.cols;
  return [Math.min(from, Math.max(0, shown.length - g.cols)), Math.min(shown.length, (Math.ceil((top + high) / step) + spare) * g.cols)];
}
function drawWindow() {
  if (!shown.length || rendered !== shown) return;
  const list = $('list'), g = geometry(), rows = Math.ceil(shown.length / g.cols), [from, to] = windowRange(), here = new Set();
  const height = rows * (g.h + GAP) - GAP + 'px';
  if (list.style.height !== height) list.style.height = height;
  for (let i = from; i < to; i++) here.add(shown[i].id);
  if (kb >= 0 && shown[kb]) here.add(shown[kb].id);
  const focused = document.activeElement?.closest?.('.card')?.dataset?.id; if (focused && current.has(focused)) here.add(focused);   // never drop what you are typing in
  const order = [], thumbs = [];
  for (let i = from; i < to; i++) order.push(i);
  if (kb >= 0 && shown[kb] && (kb < from || kb >= to)) kb < from ? order.unshift(kb) : order.push(kb);
  if (focused && !order.some(i => shown[i].id === focused)) { const i = shown.findIndex(c => c.id === focused); if (i >= 0) { order.push(i); order.sort((a, b) => a - b); } }
  for (const [id, card] of cards) if (card.parentNode && !here.has(id)) card.remove();
  for (const el of [...list.children]) if (el.dataset?.id && !here.has(el.dataset.id)) el.remove();
  order.forEach((i, at) => {
    const card = drawCard(shown[i], i, g);
    if (!shown[i].thumb && shown[i].thumbId) thumbs.push(shown[i]);
    if (list.children[at] !== card) list.insertBefore(card, list.children[at] || null);
  });
  trimCards(here);
  if (thumbs.length) fillThumbs(thumbs);
}
function trimCards(here) {
  let spare = cards.size - Math.max(KEEP_CARDS, here.size);
  for (const id of cards.keys()) { if (spare <= 0) break; if (!here.has(id)) { cards.delete(id); spare--; } }
}
const SAME = new Set(['selected', 'searchText', 'thumb', 'variants', 'expires', 'fileText']);
function drawCard(c, i, g) {
  let card = cards.get(c.id);
  if (!card || (card.clip !== c && (JSON.stringify(card.clip.variants) !== JSON.stringify(c.variants) || Object.keys(c).some(k => !SAME.has(k) && card.clip[k] !== c[k])))) {
    const fresh = cardNode(c);
    card?.replaceWith(fresh);
    card = fresh;
  }
  cards.delete(c.id); cards.set(c.id, card);        // most recently used last
  card.clip = c;
  const spot = i + ':' + g.cols + ':' + g.cw + ':' + g.h;
  if (card.spot !== spot) {
    card.spot = spot; card.dataset.i = i;
    const row = Math.floor(i / g.cols), col = i % g.cols;
    card.style.transform = `translate(${col * (g.cw + GAP)}px,${row * (g.h + GAP)}px)`; card.style.width = g.cw + 'px'; card.style.height = g.h + 'px';
    card.setAttribute('aria-posinset', i + 1);
  }
  if (card.total !== shown.length) { card.total = shown.length; card.setAttribute('aria-setsize', shown.length); }
  const flags = (c.selected && !selMode ? 1 : 0) | (i === kb ? 2 : 0) | (picked.has(c.id) ? 4 : 0);
  if (card.flags !== flags) {
    card.flags = flags;
    card.classList.toggle('sel', !!(flags & 1));
    card.classList.toggle('kb', i === kb);
    card.classList.toggle('picked', !!(flags & 4));
    card.pill.hidden = !(flags & 1);
  }
  const remaining = left(c);
  if (card.timer.dataset.label !== remaining) {
    card.timer.innerHTML = remaining;
    card.timer.dataset.label = remaining;
  }
  return card;
}
$('main').addEventListener('scroll', () => { if (!winT) winT = requestAnimationFrame(() => { winT = 0; drawWindow(); }); }, { passive: true });
if (typeof ResizeObserver !== 'undefined') new ResizeObserver(() => { const w = $('list').clientWidth; if (!geo || Math.abs(geo.w - w) > .5) geo = null; drawWindow(); }).observe($('main'));
function showIndex(i) {
  const g = geometry(), main = $('main'), y = Math.floor(i / g.cols) * (g.h + GAP) + 12;
  if (y < main.scrollTop) main.scrollTop = Math.max(0, y - 12); else if (y + g.h > main.scrollTop + main.clientHeight) main.scrollTop = y + g.h - main.clientHeight + 12;
  drawWindow();
}

const current = new Map();
const siteName = c => c.site || 'Other';
const fileSize = id => { const c = owner.get(id); return (c?.variants?.find(v => v.id === id) || c)?.size; };
const inBasket = c => (c.variants || [c]).some(v => basket.has(v.id)) || basket.has(c.id);
let groups, filterState, loading, refresh;
function indexLibrary(result) {
  data = result;
  data.expired ||= [];
  const all = data.clips.concat(data.favs).sort((a,b) => b.created-a.created), before = new Map(current);
  current.clear(); owner.clear();
  for (const c of all) {
    const old = before.get(c.id); if (!c.thumb && old?.thumb && old.thumbId === c.thumbId) c.thumb = old.thumb;
    current.set(c.id,c); owner.set(c.id,c);
    for (const v of c.variants || []) owner.set(v.id,c);
    c.searchText = [c.name,...(c.variants || []).map(v => v.name),c.collection,c.tags,c.fmt,c.site].join(' ').toLowerCase();
  }
  groups = {all,video:[],gif:[],fav:data.favs};
  // a clip saved in both formats is listed under both
  for (const c of data.clips) {
    const kinds = new Set((c.variants || [c]).map(v => v.kind === 'gif' ? 'gif' : 'video'));
    for (const k of kinds) groups[k].push(c);
  }
  filterState = null;
  basket = new Set(data.basket || []);
  for (const id of picked) if (!current.has(id)) picked.delete(id);
  for (const id of blobs.keys()) if (fileSize(id) !== blobs.get(id).size) release(id);
  if (viewing && !current.has(viewing.id)) closeViewer();
  render();
}

// Storage events and the originating action often invalidate the same snapshot.
// Allow only one large message in flight, with one trailing refresh if necessary.
let whole = false;                                // the whole library has been shown once. Until then a reading that is under way anyway will do (join)
function load() {
  if (loading) { refresh = true; return loading; }
  loading = (async () => {
    try {
      const incog = await privP;
      do {
        refresh = false;
        // the browser may end the background in the middle of an answer: ask again, which starts it anew
        const ask = () => send({type:'list',incog,lean:true,join:!whole}), result = await ask().catch(() => new Promise(r => setTimeout(r, 150)).then(ask)).catch(() => null);
        if (!refresh && result?.stats) { whole = true; indexLibrary(result); }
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
  const next = owner.get(id);
  if (!next || loading) return load();
  if (next.variants) next.pick = id;
  const previous = groups.all.find(c => c.selected);
  if (previous) previous.selected = false;
  next.selected = true;
  render();
}
async function selectClip(id) {
  const result = await send({type:'select',id});
  if (!result?.ok) return load();
  // Storage events also notify other open panels. Don't overwrite a newer choice.
  if (!owner.get(id)?.selected && (kb < 0 || shown[kb] === owner.get(id))) return applySelection(id);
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
    if (S.privacy && !$('pasteSelected').hidden) $('pasteName').textContent = $('pasteSelected').title = 'Paste clip';
    return;
  }
  const max = data.max || S.slots;
  const labels = { all:'Recent', video:'Videos', gif:'GIFs', fav:'Saved' };
  for (const button of document.querySelectorAll('.tab')) {
    const k = button.dataset.k;
    const count = data.counts ? data.counts[k] : groups[k].length;
    if (button.count !== count) {
      button.count = count;
      button.innerHTML = labels[k]+' <i>'+button.count+'</i>';
    }
    button.classList.toggle('on',k === tab);
    button.setAttribute('aria-pressed',String(k === tab));
  }
  const q = $('q').value.trim().toLowerCase();
  const base = groups[tab];
  const changed = !filterState || filterState.tab !== tab || filterState.site !== siteF || filterState.more !== filterKey();
  if (changed) {
    // site chips: only when this list holds clips from more than one site
    const bySite = new Map();
    for (const c of base) bySite.set(siteName(c), (bySite.get(siteName(c)) || 0) + 1);
    if (siteF && !bySite.has(siteF)) siteF = '';
    $('chips').hidden = bySite.size < 2 && !filtersOn();
    if (bySite.size >= 2 || filtersOn()) {
      const sorted = [...bySite].sort((a, b) => (a[0] === 'Other') - (b[0] === 'Other') || b[1] - a[1] || a[0].localeCompare(b[0]));
      $('chips').innerHTML = activeChips() + `<button class="chip ${siteF ? '' : 'on'}" data-s="">All<i>${base.length}</i></button>` +
        sorted.map(([n, k]) => `<button class="chip ${siteF === n ? 'on' : ''}" data-s="${esc(n)}">${esc(n)}<i>${k}</i></button>`).join('');
    }
  }
  if (changed || q !== filterState.q) {
    shown = !siteF && !q && !filtersOn() ? base : base.filter(c => (!siteF || siteName(c) === siteF) && c.searchText.includes(q) && passes(c));
    filterState = {tab,site:siteF,q,more:filterKey()};
    $('filterBtn').classList.toggle('on', filtersOn());
  }
  $('count').textContent = tab === 'gif' || tab === 'video' ? base.length+' / '+max : '';
  if (!data.stats) $('meter').textContent = 'Loading your clips…'; else $('meter').textContent = data.stats.count + ' clip' + (data.stats.count === 1 ? '' : 's') + ' · ' + mb(data.stats.bytes) + diskText;
  document.body.classList.toggle('selmode', selMode);
  $('selBtn').classList.toggle('on', selMode);
  $('bulk').hidden = !selMode;
  if (selMode) {
    const selection = pickedNow(), n = selection.length;
    $('bulkN').textContent = n + ' selected';
    const allFav = n && selection.every(c => c.fav);
    $('bFav').classList.toggle('on', !!allFav); $('bFav').title = allFav ? 'Remove from favourites' : 'Favourite (never expire)';
    ['bFav', 'bKeep', 'bTags', 'bBasket', 'bGif', 'bMp4', 'bZip', 'bPack', 'bDel'].forEach(k => { $(k).disabled = !n; });
  }
  if (kb >= shown.length || (kb >= 0 && !selMode && !shown[kb].selected)) kb = -1;
  const target = pasteTarget();
  $('pasteSelected').hidden = !target || selMode;
  $('pasteSelected').dataset.id = target ? act(target).id : '';
  $('pasteName').textContent = !target ? '' : (S.privacy ? 'Paste clip' : 'Paste ' + (target.name || 'clip')) + (target.variants?.length > 1 ? ' · ' + RCFormats.typeName(act(target)) : '');
  $('pasteSelected').title = $('pasteName').textContent;
  paintDestination($('destination'),selMode ? null : target && asFile(target));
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

async function pasteHere(id, mode, form) {
  const r = await send({ type: 'pasteActive', id, mode, form }).catch(e => ({ ok: false,
    reason: /message channel closed|message port closed/i.test(e.message) ? 'Reel Catcher restarted in the background. Try again' : e.message }));
  if (r && r.ok) closeUi();
  else if (viewing) $('vStatus').textContent = r?.reason || 'This page does not accept paste.';
  else snack('Could not paste: ' + ((r && r.reason) || 'this page does not accept it'));
}
async function makeGif(id) {
  const r = await send({ type: 'openEditor', id });
  if (r && r.ok) closeUi(); else snack('Could not open the GIF maker: ' + ((r && r.reason) || 'unknown error'));
}
async function del(id) { leaving = focusSpot(); await send({ type: 'discard', id }); snack('Clip deleted', [id]); load(); }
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
    const files = await clipFiles(list.map(asFile),S.downloadPattern);
    const zip = await ZipStore.write(files);
    saveBlob(zip,'reel-catcher-clips-' + new Date().toISOString().slice(0,10) + '.zip');
    snack('⬇ Saved ' + files.length + ' clip' + (files.length > 1 ? 's' : '') + ' as one .zip (' + mb(zip.size) + ')');
    setSel(false);
  } catch (e) { snack('Could not save: ' + e.message); }
  $('bZip').disabled = false;
};
$('bBasket').onclick = async () => {
  const ids = pickedNow().map(c => act(c).id); if (!ids.length) return;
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
  const protectedIds = new Set([...[...picked].map(id => act(current.get(id))?.id),...(dragging || []),viewing && act(viewing).id,keep]);
  for (const id of blobs.keys()) {
    if (!protectedIds.has(id)) release(id);
    if (blobs.size <= 4) break;
  }
}
function warm(id) {
  if (blobs.has(id)) return blobs.get(id);
  if (!reading.has(id)) {
    const request = ClipDB.getData(id).then(b => {
      if (!b || fileSize(id) !== b.size || document.hidden) return;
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
  if (thumb && !thumb.contains(e.relatedTarget)) { const c = current.get(thumb.closest('.card').dataset.id); if (c) warm(act(c).id); }
});
$('list').addEventListener('dragstart', e => {
  const th = e.target.closest('.thumb'); if (!th) return;
  stopHover();
  const id = th.closest('.card').dataset.id;
  const list = (selMode && picked.has(id) ? pickedNow() : shown.filter(c => c.id === id)).map(asFile);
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
function stopHover() { clearTimeout(hovT); if (hov) { const m = hov.querySelector('.pvm'); if (m) { if (m.pause) { m.pause(); m.removeAttribute('src'); m.load(); } m.remove(); } hov = null; } }   // without a source the player lets go of its decoder at once
$('list').addEventListener('mouseover', e => {
  const th = e.target.closest('.thumb');
  if (!th || th === hov || selMode || matchMedia('(prefers-reduced-motion: reduce)').matches || S.hoverPreview === false) return;
  stopHover(); hov = th;
  const id = th.closest('.card').dataset.id, c = current.get(id);
  hovT = setTimeout(async () => {
    const f = c && asFile(c), u = c && await fileUrl(f.id);
    if (!u || hov !== th) return;
    const m = mediaEl(f, u, false); m.className = 'pvm'; th.appendChild(m);
  }, 300);
});
$('list').addEventListener('mouseout', e => { if (hov && !hov.contains(e.relatedTarget)) stopHover(); });
let viewing = null;
const focusView = createFocus({
  $, I, stopHover, fileUrl:id=>fileUrl(act(current.get(id) || {id}).id), mediaEl:(c,u,f)=>mediaEl(asFile(c),u,f), trimPreviews, makeGif:id=>makeGif(act(current.get(id) || {id}).id), toggleFav, paintDestination:(b,c)=>paintDestination(b,c && asFile(c)),
  files:c=>c.variants || [c], active:act, formOf, small, type:RCFormats.typeName, use:usePick, need:list=>fillThumbs(list), snack, name:c=>clipFilename(Object.assign({},c,{mime:'image/png'}),{type:'image/png'},S.downloadPattern), save:saveBlob,
  clips:()=>shown, privacy:()=>S.privacy, current:()=>viewing, setCurrent:c=>{viewing=c},
  describe:x=>{const c=asFile(x);return [RCFormats.typeName(c),resLabel(c),fmtLen(c.dur),mb(c.size)].filter(Boolean).join(' · ')},
  thumb:c=>okThumb(c.thumb) ? c.thumb : '',
  paste:id=>pasteHere(act(current.get(id) || {id}).id,'paste')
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
  if (!c || e.target.closest('.name')) return;
  if (selMode) { e.preventDefault(); return togglePick(i, e.shiftKey); }
  if ((e.ctrlKey || e.metaKey) && !e.target.closest('.ib')) { selMode = true; return togglePick(i, false); }
  if (e.target.closest('.thumb')) return openViewer(c);
  const chip = e.target.closest('.fc');
  if (chip) {
    if (chip.dataset.file) return usePick(c, chip.dataset.file);
    if (chip.dataset.make) return convert(c, chip.dataset.make);
    if (chip.dataset.act === 'stop') { const b = busy.get(id); if (b) send({ type: 'abort', job: b.job }).catch(() => {}); return; }
    return openForms(card, c);
  }
  const b = e.target.closest('.ib'), fileId = act(c).id;
  if (!b) { if (e.target.closest('.menu')) return; kb = -1; return selectClip(fileId); }
  if (b.classList.contains('paste')) return pasteHere(fileId, 'paste');
  if (b.classList.contains('dots')) return openMenu(card,c);
  b.closest('.menu')?.hidePopover();
  if (b.classList.contains('send')) return sendTo([fileId]);
  if (b.classList.contains('asgif') || b.classList.contains('asmp4')) return pasteHere(fileId, 'paste', b.classList.contains('asgif') ? 'gif' : 'mp4');
  if (b.classList.contains('forms')) return openForms(card, c);
  if (b.classList.contains('label')) return openLabels([c]);
  if (b.classList.contains('bk')) { const r = await send({ type: 'basket', op: inBasket(c) ? 'remove' : 'add', ids: inBasket(c) ? [c.id, ...(c.variants || []).map(v => v.id)] : [fileId], incog: await privP }); if (r && r.ok) snack(r.basket.includes(fileId) ? 'In “To send” (' + r.basket.length + ')' : 'Taken out of “To send”'); return load(); }
  if (b.classList.contains('plink')) return pasteHere(id, 'link');
  if (b.classList.contains('mkgif')) return makeGif(fileId);
  if (b.classList.contains('fav')) return toggleFav(c);
  if (b.classList.contains('pin')) await send({ type: 'keep', id, on: !b.classList.contains('on') });
  else if (b.classList.contains('ext')) { await send({ type: 'extend', id }); snack('Kept 1 hour longer'); }
  else if (b.classList.contains('mv')) await send({ type: 'setKind', id, kind: c.kind === 'gif' ? 'video' : 'gif' });
  else if (b.classList.contains('open')) return chrome.tabs.create({ url: c.src });
  else if (b.classList.contains('del')) return del(id);
  else if (b.classList.contains('save')) return download(c, fileId);
  load();
});
$('list').addEventListener('focusin', e => { if (e.target.matches('.name')) editing = true; });
$('list').addEventListener('keydown', e => {
  if (e.target.matches('.thumb') && (e.key === 'Enter' || e.key === ' ')) {
    e.preventDefault(); e.stopPropagation(); e.target.click(); return;
  }
  if (!e.target.matches('.name')) return;
  e.stopPropagation();
  if (e.key === 'Enter') e.target.blur();
  if (e.key === 'Escape') { e.target.value = e.target.defaultValue; e.target.blur(); }
});
$('list').addEventListener('focusout', async e => {
  if (!e.target.matches('.name')) return;
  editing = false;
  const v = e.target.value.trim(), id = e.target.closest('.card').dataset.id;
  if (v !== e.target.defaultValue.trim()) {
    if (e.target.classList.contains('name') && v) await send({ type: 'rename', id, name: v });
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
  if (viewing || document.querySelector('dialog[open]')) return;
  if ((e.ctrlKey || e.metaKey) && (e.shiftKey && e.code === 'KeyP' || e.code === 'KeyJ')) { e.preventDefault(); return openPalette(); }
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); $('q').focus(); $('q').select(); return; }
  if (selMode && !document.activeElement.matches('input,textarea,select')) {
    if (e.key === 'Escape') { e.preventDefault(); return setSel(false); }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'a') { e.preventDefault(); shown.forEach(c => picked.add(c.id)); return render(); }
    if (e.key === ' ' && shown.length) { e.preventDefault(); return togglePick(Math.max(0, kb), e.shiftKey); }
    if (e.key === 'Delete' && pickedNow().length) { e.preventDefault(); return $('bDel').click(); }
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault(); kb = Math.max(0, Math.min(shown.length - 1, kb + (e.key === 'ArrowDown' ? 1 : -1))); render(); showIndex(kb); return;
    }
    return;
  }
  const inSearch = document.activeElement === $('q');
  if (document.activeElement && document.activeElement.matches('.name,select')) return;
  if (inSearch && !/^(ArrowUp|ArrowDown|Enter|Escape)$/.test(e.key)) return;
  if (e.key === 'Escape' && inSearch && $('q').value) { e.preventDefault(); $('q').value = ''; render(); return; }
  if (!shown.length) return;
  const c = pasteTarget();
  if (e.key === ' ' && c && !inSearch) { e.preventDefault(); openViewer(c); return; }
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
    e.preventDefault();
    kb = Math.max(0, Math.min(shown.length - 1, shown.indexOf(c) + (e.key === 'ArrowDown' ? 1 : -1)));
    await selectClip(act(shown[kb]).id); showIndex(kb);
  } else if (e.key === 'Enter' && c) { e.preventDefault(); pasteHere(act(c).id, 'paste', e.shiftKey ? 'gif' : undefined); }
  else if (e.key === 'Delete' && c && !inSearch) { e.preventDefault(); del(c.id); }
  else if (e.key.toLowerCase() === 'f' && c && !inSearch && !e.ctrlKey && !e.altKey) { e.preventDefault(); toggleFav(c); }
  else if (e.key.toLowerCase() === 'g' && c && !inSearch && !e.ctrlKey && !e.altKey) { e.preventDefault(); makeGif(act(c).id); }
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
  { const t = pasteTarget(); paintDestination($('destination'),selMode || !t ? null : asFile(t)); }
  paintDestination($('vDestination'),viewing && asFile(viewing));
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
    if (await paintTransfers() || r && r.n) lively = Date.now() + 6000;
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
  if (ch.theme || ch.smartMB || ch.smartPaste || ch.fitRules || ch.downloadPattern || ch.privacy || ch.hookOff || ch.hoverPreview || ch.afterPaste || ch.ttlMin) loadSettings().then(render);
});
privP.then(p => { $('privNote').hidden = !p; });

// The first screen is kept ready by the background (never private clips), so it can be drawn before the whole list arrives.
async function firstScreen(v) {
  if (data || await privP) return false;
  if (!v || data || !v.cards?.length) return false;
  const now = Date.now(), ok = v.cards.filter(c => c.fav || !c.expires || c.expires > now); if (!ok.length) return false;
  indexLibrary({ clips: ok.filter(c => !c.fav), favs: ok.filter(c => c.fav), counts: v.counts || { all: '…', video: '…', gif: '…', fav: '…' }, max: v.max, stats: v.stats, basket: [] });
  return true;
}
// Asking for the whole list keeps the extension busy for a moment, so the saved first screen is read and painted before that.
Promise.all([loadSettings(), Promise.race([typeof ClipDB === 'undefined' ? null : ClipDB.workGet('view:first').catch(() => null), new Promise(r => setTimeout(r, 400))])])
  .then(async ([, v]) => v || await privP ? v : send({ type: 'first' }).catch(() => null)).then(firstScreen).catch(() => {}).then(drawn => drawn && new Promise(r => { setTimeout(r, 100); requestAnimationFrame(() => setTimeout(r, 0)); })).then(() => load());
running();
document.addEventListener('visibilitychange', () => {
  if (!document.hidden) { load(); running(); }
  else {
    stopHover();
    if (viewing) closeViewer();
    for (const id of blobs.keys()) if (id !== (viewing && act(viewing).id) && !dragging?.includes(id) && !picked.has(owner.get(id)?.id)) release(id);
  }
});
setInterval(() => { if (!document.hidden) load(); }, 60000);
// Follow copies closely only while something runs. An open side panel would otherwise keep the extension awake all day.
let lively = 0;
setInterval(() => { if (!document.hidden && Date.now() < lively) running(); }, 1500);
chrome.runtime.onMessage?.addListener(m => { if (m?.type !== 'jobTick' && m?.type !== 'transferNew') return; const calm = Date.now() >= lively; lively = Date.now() + 6000; if (calm && !document.hidden) running(); });


// ---------------- filters: collection, tags (all of them must match) and format, on top of search and site ----------------
const more = { coll: null, tags: new Set(), form: '' };
const filtersOn = () => more.coll !== null || more.tags.size > 0 || !!more.form;
const filterKey = () => JSON.stringify([more.coll, [...more.tags], more.form]);
function passes(c) {
  if (more.coll !== null && (c.collection || '') !== more.coll) return false;
  if (more.tags.size) { const t = new Set(splitTags(c.tags).map(x => x.toLowerCase())); for (const x of more.tags) if (!t.has(x)) return false; }
  if (more.form) { const have = new Set((c.variants || [c]).map(formOf)); if (more.form === 'both' ? !(have.has('gif') && have.has('mp4')) : more.form === 'nogif' ? have.has('gif') : more.form === 'nomp4' ? have.has('mp4') : !have.has(more.form)) return false; }
  return true;
}
const FORM_FILTERS = { mp4: 'Has MP4', gif: 'Has GIF', both: 'Has both', nogif: 'No GIF yet', nomp4: 'No MP4 yet' };
function activeChips() {
  const x = (kind, v, text) => `<button class="chip on" data-off="${kind}" data-v="${esc(v)}" title="Remove this filter">${esc(text)} ✕</button>`;
  return (more.coll !== null ? x('coll', more.coll, more.coll || 'No collection') : '') + [...more.tags].map(t => x('tag', t, '#' + t)).join('') + (more.form ? x('form', more.form, FORM_FILTERS[more.form]) : '');
}
const applyFilters = () => { kb = -1; $('main').scrollTop = 0; render(); };
$('chips').addEventListener('click', e => {
  const b = e.target.closest('[data-off]'); if (!b) return; e.stopImmediatePropagation();
  if (b.dataset.off === 'coll') more.coll = null; else if (b.dataset.off === 'form') more.form = ''; else more.tags.delete(b.dataset.v); applyFilters();
}, true);
async function paintFilters() {
  if (!groups) return;
  const colls = new Map(), tags = new Map(), saved = await chrome.storage.local.get({ collections: [] });
  for (const n of saved.collections || []) colls.set(n, 0);
  for (const c of groups.all) { if (c.collection) colls.set(c.collection, (colls.get(c.collection) || 0) + 1); for (const t of splitTags(c.tags)) { const k = t.toLowerCase(); tags.set(k, { n: (tags.get(k)?.n || 0) + 1, name: tags.get(k)?.name || t }); } }
  const pill = (on, attr, text, n) => `<button class="chip ${on ? 'on' : ''}" aria-pressed="${on}" ${attr}>${esc(text)}${n === undefined ? '' : `<i>${n}</i>`}</button>`;
  const was = $('filterBody').contains(document.activeElement) && Object.entries(document.activeElement.dataset)[0];
  $('filterBody').innerHTML = `<h3>Format</h3><div class="pills">${Object.entries(FORM_FILTERS).map(([k, n]) => pill(more.form === k, `data-form="${k}"`, n)).join('')}</div>
    <h3>Collection</h3><div class="pills">${[...colls].sort((a, b) => a[0].localeCompare(b[0])).map(([n, k]) => pill(more.coll === n, `data-coll="${esc(n)}"`, n, k)).join('')}${pill(more.coll === '', 'data-coll=""', 'No collection')}</div>
    <h3>Tags <small>clips must have all of them</small></h3><div class="pills">${[...tags].sort((a, b) => b[1].n - a[1].n).slice(0, 60).map(([k, t]) => pill(more.tags.has(k), `data-tag="${esc(k)}"`, '#' + t.name, t.n)).join('') || '<small>No tags yet. Add them from a clip\'s menu.</small>'}</div>
    <div class="pills end"><button data-clear>Clear filters</button><button data-manage>Manage collections</button></div>`;
  if (was) [...$('filterBody').querySelectorAll('button')].find(b => b.dataset[was[0]] === was[1])?.focus({ preventScroll: true });
}
$('filters').addEventListener('toggle', () => { if ($('filters').matches(':popover-open')) paintFilters(); });
$('filterBody').addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b) return; const d = b.dataset;
  if ('manage' in d) return openTools('collections');
  if ('clear' in d) { more.coll = null; more.tags.clear(); more.form = ''; }
  if ('form' in d) more.form = more.form === d.form ? '' : d.form;
  if ('coll' in d) more.coll = more.coll === d.coll ? null : d.coll;
  if ('tag' in d) more.tags.has(d.tag) ? more.tags.delete(d.tag) : more.tags.add(d.tag);
  applyFilters(); paintFilters();
});

// ---------------- collection and tags of one or several clips ----------------
let labelled = [];
async function openLabels(list) {
  labelled = list.map(c => c.id); const one = list.length === 1 ? list[0] : null;
  $('lbTitle').textContent = one ? 'Collection and tags' : 'Label ' + list.length + ' clips';
  const same = new Set(list.map(c => c.collection || '')); $('lbColl').value = same.size === 1 ? [...same][0] : ''; $('lbColl').placeholder = same.size > 1 ? 'Different collections (left as they are)' : 'None';
  $('lbColl').dataset.was = same.size === 1 ? $('lbColl').value : '\0';
  $('lbTags').value = one ? splitTags(one.tags).join(', ') : ''; $('lbHint').textContent = one ? 'Separate tags with commas, up to 12.' : 'These tags are added. Put a minus first to remove one: -old.';
  const { collections = [] } = await chrome.storage.local.get({ collections: [] });
  $('lbList').replaceChildren(...[...new Set([...collections, ...groups.all.map(c => c.collection).filter(Boolean)])].sort().map(n => new Option(n, n)));
  $('labels').showModal(); $('lbTags').focus();
}
$('lbCancel').onclick = () => $('labels').close();
$('lbForm').onsubmit = async e => {
  e.preventDefault(); const ids = labelled, coll = $('lbColl').value.trim(), tags = $('lbTags').value;
  if (coll !== $('lbColl').dataset.was && ($('lbColl').dataset.was !== '\0' || coll)) await send({ type: 'collection', ids, name: coll });
  if (ids.length === 1) await send({ type: 'tags', ids, tags: splitTags(tags).slice(0, 12).join(', ') });
  else { const all = splitTags(tags), off = all.filter(t => t[0] === '-').map(t => t.slice(1)), on = all.filter(t => t[0] !== '-'); if (on.length) await send({ type: 'tags', op: 'add', ids, tags: on.join(',') }); if (off.length) await send({ type: 'tags', op: 'remove', ids, tags: off.join(',') }); }
  $('labels').close(); if (selMode) setSel(false); snack('Labels saved'); load();
};
$('bTags').onclick = () => { const l = pickedNow(); if (l.length) openLabels(l); };

// ---------------- several clips to one format ----------------
async function startBatch(form, list) {
  const r = await send({ type: 'batch', op: 'start', form, ids: list.map(c => c.id), incog: await privP });
  if (!r?.ok) return snack(r?.reason || 'Could not start');
  setSel(false); paintBatch(r.batch);
}
$('bGif').onclick = () => startBatch('gif', pickedNow());
$('bMp4').onclick = () => startBatch('mp4', pickedNow());
function paintBatch(b) {
  $('batchBar').hidden = !b; if (!b) return;
  const n = k => b.items.filter(i => i.state === k).length, done = n('done'), bad = n('failed') + n('cancelled'), p = b.items.reduce((s, i) => s + (i.state === 'waiting' ? 0 : i.state === 'running' ? i.p : 1), 0) / b.items.length;
  $('batchText').textContent = (b.running ? 'Making ' : 'Made ') + FORM[b.form] + 's: ' + done + ' of ' + b.items.length + (n('failed') ? ' · ' + n('failed') + ' failed' : '') + (n('cancelled') ? ' · ' + n('cancelled') + ' cancelled' : '');
  $('batchText').title = b.items.filter(i => i.state === 'failed').map(i => (S.privacy ? 'Clip' : i.name) + ': ' + i.why).join('\n');
  $('batchFill').style.width = Math.round(p * 100) + '%';
  $('batchRetry').hidden = b.running || !bad; $('batchStop').hidden = !b.running; $('batchClear').hidden = b.running;
  if (!b.running) load();
}
const batchDo = async op => paintBatch((await send({ type: 'batch', op, incog: await privP }))?.batch);
$('batchStop').onclick = () => batchDo('cancel'); $('batchRetry').onclick = () => batchDo('retry'); $('batchClear').onclick = () => batchDo('clear');
batchDo('state').catch(() => {});

// ---------------- command palette (Ctrl+Shift+P or Ctrl+J) ----------------
const openTools = async at => { chrome.tabs.create({ url: chrome.runtime.getURL('manager.html#' + at) }); closeUi(); };
const press = id => () => $(id).click();
function commands() {
  const c = pasteTarget(), list = [];
  const add = (name, run, key = '') => list.push({ name, run, key });
  if (c && !selMode) {
    const file = act(c), n = S.privacy ? 'the clip' : '“' + String(c.name || 'clip').slice(0, 32) + '”';
    add('Paste ' + n, () => pasteHere(file.id, 'paste'), 'Enter'); add('Paste as GIF', () => pasteHere(file.id, 'paste', 'gif'), 'Shift Enter'); add('Paste as MP4', () => pasteHere(file.id, 'paste', 'mp4')); add('Paste as MP4 without sound', () => pasteHere(file.id, 'paste', 'muted'));
    if (!(c.variants || [c]).some(v => formOf(v) === 'gif')) add('Make a GIF', () => convert(c, 'gif')); if (!(c.variants || [c]).some(v => formOf(v) === 'mp4')) add('Make an MP4', () => convert(c, 'mp4'));
    add('Open in Focus', () => openViewer(c), 'Space'); add('Edit in Clip Studio', () => makeGif(file.id), 'G'); add('Collection and tags…', () => openLabels([c])); add(c.fav ? 'Remove from Saved' : 'Add to Saved', () => toggleFav(c), 'F'); add('Download this file', () => download(c, file.id)); add('Delete ' + n, () => del(c.id), 'Del');
  }
  if (selMode && pickedNow().length) { add('Make GIFs of the selected clips', press('bGif')); add('Make MP4s of the selected clips', press('bMp4')); add('Label the selected clips…', press('bTags')); add('Save the selected clips as ZIP', press('bZip')); add('Delete the selected clips', press('bDel')); }
  add('Capture on this page', press('capture')); add(selMode ? 'Stop selecting' : 'Select several clips', () => setSel(!selMode)); add(tilesOn ? 'Show as a list' : 'Show as a gallery', press('viewBtn'));
  for (const [k, n] of [['all', 'Recent'], ['video', 'Videos'], ['gif', 'GIFs'], ['fav', 'Saved']]) add('Go to ' + n, () => { tab = k; siteF = ''; applyFilters(); });
  add('Filter clips…', () => $('filters').showPopover()); if (filtersOn()) add('Clear filters', () => { more.coll = null; more.tags.clear(); more.form = ''; applyFilters(); });
  for (const n of [...new Set((groups?.all || []).map(x => x.collection).filter(Boolean))].slice(0, 30)) add('Collection: ' + n, () => { more.coll = n; tab = 'all'; applyFilters(); });
  add('Downloads', press('downloads')); add('Find duplicates', () => openTools('duplicates')); add('Storage and cleanup', () => openTools('storage')); add('Recently Deleted', () => openTools('deleted')); add('Conversion history', () => openTools('history')); add('Collections', () => openTools('collections')); add('Backup and restore', () => openTools('backup'));
  if (!PANEL) add('Open the side panel', press('toPanel')); add('Settings', press('allSettings')); add('Clip packs', press('packs')); add('Diagnostics', press('diagBtn')); add("What's new", press('newsLink')); add('Keyboard shortcuts', () => $('help').showPopover());
  return list;
}
let palette = [], palAt = 0;
function openPalette() { $('palQ').value = ''; paintPalette(); $('palette').showModal(); $('palQ').focus(); }
function paintPalette() {
  const words = $('palQ').value.toLowerCase().split(/\s+/).filter(Boolean);
  palette = commands().filter(c => words.every(w => c.name.toLowerCase().includes(w))); palAt = Math.min(palAt, Math.max(0, palette.length - 1));
  $('palList').innerHTML = palette.map((c, i) => `<li id="pal${i}" role="option" data-i="${i}" aria-selected="${i === palAt}"><span>${esc(c.name)}</span>${c.key ? `<kbd>${esc(c.key)}</kbd>` : ''}</li>`).join('') || '<li class="none">No command matches</li>';
  $('palQ').setAttribute('aria-activedescendant', palette.length ? 'pal' + palAt : ''); $('pal' + palAt)?.scrollIntoView({ block: 'nearest' });
}
const runPalette = i => { const c = palette[i]; if (!c) return; $('palette').close(); c.run(); };
$('palQ').addEventListener('input', () => { palAt = 0; paintPalette(); });
$('palQ').addEventListener('keydown', e => {
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); palAt = (palAt + (e.key === 'ArrowDown' ? 1 : -1) + palette.length) % Math.max(1, palette.length); paintPalette(); }
  else if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); runPalette(palAt); }
});
$('palList').addEventListener('click', e => { const li = e.target.closest('[data-i]'); if (li) runPalette(+li.dataset.i); });
$('palette').addEventListener('click', e => { if (e.target === $('palette')) $('palette').close(); });
$('palBtn').onclick = openPalette;
$('tools').addEventListener('click', e => { const b = e.target.closest('[data-tool]'); if (b) openTools(b.dataset.tool); });

// ---------------- more quick settings ----------------
for (const [id, key, dflt] of [['qForm', 'defForm', 'auto'], ['qGif', 'gifPreset', ''], ['qMode', 'workMode', 'balanced'], ['qStyle', 'ctrlStyle', 'dual']]) {
  $('settings').addEventListener('toggle', () => { if (id === 'qGif') $(id).options[0].textContent = RCFormats.olderName(S).replace(/ · .*\(/, ' ('); $(id).value = S[key] ?? dflt; });
  $(id).onchange = () => save(key, $(id).value);
}

// ---------------- files being downloaded: speed, time left, pause ----------------
const XSTATE = { waiting: 'Waiting', running: 'Downloading', paused: 'Paused', retrying: 'Trying again' };
async function paintTransfers(op, id) {
  const r = await send({ type: 'transfers', op, id, incog: await privP }).catch(() => null), list = r?.list || [];
  $('xfers').hidden = !list.length; if (!list.length) { $('xfers').innerHTML = ''; return 0; }
  const at = document.activeElement?.dataset?.x;
  $('xfers').innerHTML = list.slice(0, 4).map(t => `<div><span>${XSTATE[t.state] || ''} · ${S.privacy ? '' : esc(t.host) + ' · '}${small(t.got)}${t.len ? ' of ' + small(t.len) : ''}${t.state === 'running' && t.speed ? ' · ' + small(t.speed) + '/s' + (t.eta ? ' · ' + t.eta + ' s left' : '') : ''}</span>
    <button data-x="${t.id}-p" data-op="${t.state === 'paused' ? 'resume' : 'pause'}" data-id="${t.id}">${t.state === 'paused' ? 'Resume' : 'Pause'}</button><button data-x="${t.id}-c" data-op="cancel" data-id="${t.id}" aria-label="Cancel this download">✕</button></div>`).join('') + (list.length > 4 ? `<span>+ ${list.length - 4} more</span>` : '');
  if (at) $('xfers').querySelector(`[data-x="${at}"]`)?.focus();
  return list.length;
}
$('xfers').addEventListener('click', e => { const b = e.target.closest('button'); if (b) paintTransfers(b.dataset.op, b.dataset.id); });
