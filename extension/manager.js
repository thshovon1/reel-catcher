'use strict';
// Reel Catcher — library manager: collections, duplicates, Recently Deleted, storage, history and backup.
const $ = id => document.getElementById(id), F = RCFormats, el = (tag, text, cls) => { const e = document.createElement(tag); if (text !== undefined) e.textContent = text; if (cls) e.className = cls; return e; };
let priv = false, hide = false, sayT = 0;
const privP = chrome.windows.getCurrent().then(w => { priv = !!w.incognito; });
const send = async m => { await privP; return chrome.runtime.sendMessage(Object.assign({ incog: priv }, m)).catch(e => ({ ok: false, reason: e.message })); };
const say = t => { $('status').textContent = t; clearTimeout(sayT); sayT = setTimeout(() => { $('status').textContent = ''; }, 5000); };
const button = (text, run, cls = 'plain') => { const b = el('button', text, cls); b.onclick = async () => { b.disabled = true; try { await run(); } finally { b.disabled = false; } }; return b; };
const okThumb = t => /^data:image\/[a-z]+;base64,[A-Za-z0-9+/=]+$/.test(t || '');
const thumb = c => { const d = el('div', undefined, 'th'); if (!hide && okThumb(c.thumb)) d.style.backgroundImage = 'url("' + c.thumb + '")'; return d; };
const title = c => hide ? 'Hidden for privacy' : c.name || 'Clip';
const away = ms => { const m = Math.max(1, Math.round(ms / 60000)); return m < 90 ? m + ' min' : m < 2880 ? Math.round(m / 60) + ' h' : Math.round(m / 1440) + ' days'; };
const many = (n, a) => n + ' ' + a + (n === 1 ? '' : 's');

const VIEWS = {
  async collections(op) {
    const r = await send(Object.assign({ type: 'collections' }, op)); if (!r.ok) return say(r.reason || 'Could not change it.');
    $('collList').replaceChildren(...(r.list.length ? r.list.map(c => {
      const li = el('li'), info = el('div'); info.append(el('b', hide ? 'Collection' : c.name), el('small', many(c.count, 'clip')));
      li.append(info, button('Rename', async () => { const to = prompt('New name', c.name); if (to && to.trim() && to !== c.name) await VIEWS.collections({ op: 'rename', name: c.name, to }); }), button('Remove', async () => { if (confirm('Remove “' + c.name + '”? Its clips stay in your library.')) await VIEWS.collections({ op: 'remove', name: c.name }); })); return li;
    }) : [el('li', 'No collections yet.', 'empty')]));
  },
  async duplicates() { $('dupUndo').hidden = !undo; if (!groups.length) $('dups').replaceChildren(); },
  async deleted() {
    const r = await send({ type: 'trashList' }), list = r.clips || [];
    $('delInfo').textContent = priv ? 'Private clips can only be undone for a moment.' : r.keep ? 'Deleted clips stay here for ' + away(r.keep * 60000) + ', then leave for good.' : 'Deleted clips can be undone for a moment. Choose a longer time in Settings.';
    $('restAll').disabled = $('purgeAll').disabled = !list.length;
    $('restAll').onclick = async () => { await send({ type: 'undo', ids: list.map(c => c.id) }); say(many(list.length, 'clip') + ' restored'); VIEWS.deleted(); };
    $('delList').replaceChildren(...(list.length ? list.map(c => {
      const li = el('li'), info = el('div'); info.append(el('b', title(c)), el('small', (c.variants || [c]).map(v => (F.FORM_NAMES[F.formOf(v)] || 'File') + ' ' + F.size(v.size)).join(' + ') + ' · leaves in ' + away(c.leaves - Date.now())));
      li.append(thumb(c), info, button('Restore', async () => { await send({ type: 'undo', ids: [c.id] }); say('Restored'); VIEWS.deleted(); }), button('Delete now', async () => { if (confirm('Delete this clip for good? This cannot be undone.')) { await send({ type: 'purge', ids: [c.id] }); VIEWS.deleted(); } }, 'plain warn')); return li;
    }) : [el('li', 'Nothing here.', 'empty')]));
  },
  async storage() {
    const r = await send({ type: 'storage' }); if (!r.ok) return say(r.reason || 'Could not read the storage.');
    const rows = [['Saved clips', r.saved, '#8b7cff'], ['Recent clips', r.recent, '#53b7ff'], ['Other formats and edits', r.variants, '#ff76af'], ['Recently Deleted', r.trash, '#e5a54b'], ['Smaller copies for pasting', r.cache, '#42d6a4'], ['Temporary files', r.temp, '#8792a6']], all = rows.reduce((n, x) => n + x[1].bytes, 0);
    $('stBar').replaceChildren(...rows.filter(x => x[1].bytes).map(x => { const i = el('i'); i.style.cssText = 'flex:' + x[1].bytes / all + ' 0 0;background:' + x[2]; i.title = x[0]; return i; })); $('stBar').setAttribute('aria-label', 'Total ' + F.size(all));
    $('stTable').replaceChildren(...rows.map(([n, v, c]) => { const tr = el('tr'), a = el('td'), i = el('i'); i.style.background = c; a.append(i, n); tr.append(a, el('td', String(v.n), 'n'), el('td', F.size(v.bytes), 'n')); return tr; }), (() => { const tr = el('tr'); tr.append(el('td', 'Total'), el('td', '', 'n'), el('td', F.size(all), 'n')); return tr; })());
    $('stQuota').textContent = r.quota && r.quota.max ? 'The browser reports ' + F.size(r.quota.used) + ' in use, with its own overhead, of up to ' + F.size(r.quota.max) + ' allowed.' : '';
    await preview();
  },
  async history() {
    const r = await send({ type: 'history' }), head = el('tr'); for (const [t, c] of [['When'], ['Clip'], ['Change'], ['Before', 'n'], ['After', 'n'], ['Time', 'n'], ['Result']]) head.append(el('th', t, c));
    $('histClear').disabled = !(r.list || []).length;
    $('hist').replaceChildren(head, ...(r.list || []).slice().sort((a, b) => b.at - a.at).map(h => { const tr = el('tr'); tr.append(el('td', new Date(h.at).toLocaleString([], { dateStyle: 'short', timeStyle: 'short' })), el('td', hide ? '' : h.name || ''), el('td', [(F.FORM_NAMES[h.from] || '?') + ' → ' + (F.FORM_NAMES[h.to] || '?'), h.preset && F.PRESETS[h.preset]?.name, h.edit].filter(Boolean).join(' · ')), el('td', h.inSize ? F.size(h.inSize) : '', 'n'), el('td', h.outSize ? F.size(h.outSize) : '', 'n'), el('td', h.ms ? (h.ms / 1000).toFixed(1) + ' s' : '', 'n'), el('td', h.state === 'done' ? 'Done' : h.state === 'cancelled' ? 'Cancelled' : 'Failed: ' + (h.why || ''), h.state === 'done' ? '' : 'bad')); return tr; }));
    if (!(r.list || []).length) $('hist').replaceChildren((() => { const tr = el('tr'); tr.append(el('td', 'No conversions yet.')); return tr; })());
  },
  async backup() {
    const r = await send({ type: 'upgrade' }), l = r.log; $('upg').hidden = !l || !(l.grouped || l.undone); if (!l) return;
    $('upgInfo').textContent = l.state === 'undone' ? 'The grouping was undone. ' + many(l.undone, 'clip') + ' are separate again.' : many(l.grouped, 'copy').replace('copys', 'copies') + ' of the same post, saved in another format, now sit under one clip. No file was changed.'; $('upgUndo').hidden = !l.grouped;
  }
};
$('newColl').onsubmit = async e => { e.preventDefault(); const name = $('collName').value; $('collName').value = ''; await VIEWS.collections({ op: 'create', name }); };
$('purgeAll').onclick = async () => { if (!confirm('Delete everything in Recently Deleted for good? This cannot be undone.')) return; const r = await send({ type: 'purge', all: true }); say(many(r.n || 0, 'file') + ' deleted for good'); VIEWS.deleted(); };
$('histClear').onclick = async () => { await send({ type: 'history', op: 'clear' }); VIEWS.history(); };
$('toPack').onclick = () => { location.href = 'pack.html'; }; $('toSet').onclick = () => { location.href = 'options.html#system'; };
$('upgUndo').onclick = async () => { const r = await send({ type: 'upgrade', op: 'undo' }); say(r.ok ? many(r.n, 'clip') + ' ungrouped' : r.reason); VIEWS.backup(); };
// ---- cleanup: always shows what would go before anything goes ----
const parts = () => [...document.querySelectorAll('.checks input:checked')].map(i => i.value);
async function preview() { const r = await send({ type: 'cleanup', parts: parts() }); $('cleanGo').disabled = !r.n; $('cleanInfo').textContent = (r.n ? many(r.n, 'file') + ' · ' + F.size(r.bytes) + ' would be freed.' : 'Nothing to clean up.') + (r.skipped ? ' Temporary files are left alone while a conversion or download runs.' : ''); }
document.querySelector('.checks').onchange = preview;
$('cleanGo').onclick = async () => { if (parts().includes('trash') && !confirm('This also deletes Recently Deleted for good. Continue?')) return; const r = await send({ type: 'cleanup', parts: parts(), go: true }); say(r.ok ? F.size(r.bytes) + ' freed' : r.reason); VIEWS.storage(); };
// ---- duplicates ----
let groups = [], undo = null, ctl = null;
$('scanStop').onclick = () => ctl?.abort();
$('scan').onclick = async () => {
  ctl = new AbortController(); $('scan').disabled = true; $('scanStop').hidden = false; groups = [];
  try {
    const r = await send({ type: 'list' }), clips = r.clips.concat(r.favs), files = clips.flatMap(c => (c.variants || [c]).map(v => ({ id: v.id, size: v.size, mime: v.mime, thumb: '', clip: c }))), report = n => { $('status').textContent = 'Comparing ' + n + ' of ' + files.length; };
    const s = await ClipTools.scan(files, ctl.signal, report, f => ClipDB.getData(f.id), async () => null), by = new Map();
    for (const f of files) if (s.exact.has(f.id)) { const g = s.exact.get(f.id); by.has(g) ? by.get(g).push(f) : by.set(g, [f]); }
    // two equal files inside one clip are that clip's own business
    groups = [...by.values()].filter(g => new Set(g.map(f => f.clip.id)).size > 1).map(g => g.sort((a, b) => !!b.clip.fav - !!a.clip.fav || a.clip.created - b.clip.created));
    say(groups.length ? many(groups.length, 'group') + ' found' : 'No exact duplicates' + (s.unavailable ? '. ' + many(s.unavailable, 'file') + ' could not be read' : ''));
  } catch (e) { say(e.name === 'AbortError' ? 'Stopped' : e.message); }
  $('scan').disabled = false; $('scanStop').hidden = true; paintDups();
};
function paintDups() {
  $('dupAll').hidden = groups.length < 2; $('dupUndo').hidden = !undo;
  $('dups').replaceChildren(...groups.map((g, i) => {
    const box = el('div'); g.forEach((f, k) => { const l = el('label'), r = el('input'), d = el('div'); r.type = 'radio'; r.name = 'g' + i; r.checked = f.id === (g.keep || g[0].id); r.onchange = () => { g.keep = f.id; }; d.append(el('b', title(f.clip)), el('small', [F.size(f.size), hide ? '' : f.clip.site, hide ? '' : f.clip.collection, f.clip.fav && 'Saved', new Date(f.clip.created).toLocaleDateString()].filter(Boolean).join(' · '))); l.append(r, thumb(f.clip), d); box.append(l); });
    const bar = el('div', undefined, 'bar'); bar.append(button('Keep the chosen one', () => merge([g]), ''), el('small', 'Frees ' + F.size(g[0].size * (g.length - 1)))); box.append(bar); return box;
  }));
}
async function merge(list) {
  const done = [];
  for (const g of list) { const keep = g.keep || g[0].id, r = await send({ type: 'consolidate', keep, drop: g.map(f => f.id).filter(id => id !== keep) }); if (r.ok && r.removed.length) done.push(r); if (r.ok) groups = groups.filter(x => x !== g); }
  undo = done.length ? done : undo; const n = done.reduce((s, r) => s + r.removed.length, 0); say(n ? many(n, 'extra copy').replace('copys', 'copies') + ' moved to Recently Deleted' : 'Nothing was removed: the files are no longer identical.'); paintDups();
}
$('dupAll').onclick = () => merge(groups.slice());
$('dupUndo').onclick = async () => { let n = 0; for (const r of undo.reverse()) n += (await send({ type: 'unconsolidate', ids: r.removed, before: r.before })).n || 0; undo = null; say(many(n, 'clip') + ' restored'); paintDups(); };

async function show() {
  const at = VIEWS[location.hash.slice(1)] ? location.hash.slice(1) : 'collections';
  hide = !!(await chrome.storage.local.get({ privacy: false })).privacy; await privP;
  for (const a of document.querySelectorAll('nav a')) a.hash === '#' + at ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current');
  for (const s of document.querySelectorAll('main>section')) s.hidden = s.id !== 's-' + at;
  await VIEWS[at]();
}
addEventListener('hashchange', show); show();
