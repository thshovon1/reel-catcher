// Reel Catcher — background service worker
// clip library · auto-delete · undo · shortcuts · downloads (chunked, cancellable) · conversions (offscreen) · RedGifs
importScripts('idb.js');
const DEF = self.VCP_DEFAULTS;
const MB = 1048576, CHUNK = 8 * MB, MAX_FILE = 200 * MB;
const TRASH_MS = 35000, EXPIRED_KEEP = 10, SOON_MS = 10 * 60000, TG_GIF_MAX = 9.6 * MB;
const settings = () => chrome.storage.local.get(DEF);
// "After pasting": 'keep' · 'now' · minutes ('10', '60'); before 2.7 this was the "delete after one paste" switch
const afterPasteOf = S => ['keep', 'now', '10', '60'].includes(S.afterPaste) ? S.afterPaste : (S.oneShot ? 'now' : 'keep');
const rid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);

// RedGifs' API answers its own website: requests made by the extension itself carry the site's Origin/Referer
async function rgHeaders() {
  try {
    await chrome.declarativeNetRequest.updateSessionRules({ removeRuleIds: [1, 2], addRules: [
      { id: 1, priority: 2, condition: { requestDomains: ['api.redgifs.com'], tabIds: [-1] },
        action: { type: 'modifyHeaders', requestHeaders: [
          { header: 'origin', operation: 'set', value: 'https://www.redgifs.com' },
          { header: 'referer', operation: 'set', value: 'https://www.redgifs.com/' }] } },
      { id: 2, priority: 1, condition: { requestDomains: ['redgifs.com'], tabIds: [-1] },
        action: { type: 'modifyHeaders', requestHeaders: [{ header: 'referer', operation: 'set', value: 'https://www.redgifs.com/' }] } }] });
  } catch (e) { console.warn('[Reel Catcher] header rule:', e); }
}
rgHeaders();

// ================= clip library =================
// A clip is live, a favourite (fav: no expiry, no slot), in the trash (deletedAt: undo for ~30 s) or
// expired (expiredAt: file gone, name + source link kept so it can be fetched again).
let lock = Promise.resolve();
function serial(fn) { const p = lock.then(fn); lock = p.catch(() => {}); return p; }   // one library change at a time

async function state() {
  const all = await ClipDB.allMeta(), now = Date.now(), { noMeta } = await settings();
  const live = [], favs = [], trash = [], expired = [], hardDel = [], dropData = [];
  for (const c of all) {
    if (!c || !c.id) continue;
    if (c.deletedAt) { if (now - c.deletedAt > TRASH_MS) hardDel.push(c.id); else trash.push(c); continue; }
    if (c.expiredAt) { expired.push(c); continue; }
    if (!c.fav && c.expires && now > c.expires) {           // time's up: keep only a note of it
      if (noMeta) hardDel.push(c.id);
      else { c.expiredAt = now; dropData.push(c); expired.push(c); }
      continue;
    }
    (c.fav ? favs : live).push(c);
  }
  expired.sort((a, b) => b.expiredAt - a.expiredAt);
  for (const c of expired.splice(EXPIRED_KEEP)) hardDel.push(c.id);
  if (dropData.length) await ClipDB.expire(dropData);
  if (hardDel.length) await ClipDB.del(hardDel);
  if (dropData.length || hardDel.length) await dropFits(hardDel.concat(dropData.map(c => c.id)));
  const byNew = (a, b) => b.created - a.created;
  return { live: live.sort(byNew), favs: favs.sort(byNew), trash, expired };
}
const listClips = async () => (await state()).live;
// fitted copies made at paste time are cached as 'fit:<profile>:<clip id>' ('tg', or 'b' plus a byte limit)
const fitIdOf = k => /^fit:/.test(k) ? k.slice(k.lastIndexOf(':') + 1) : '';
async function dropFits(ids) {
  const s = new Set(ids), ks = (await ClipDB.workKeys()).filter(k => s.has(fitIdOf(k)));
  if (ks.length) await ClipDB.workDel(ks);
}
// private windows (Incognito): clips copied there carry incog: true — shown only in private windows, and deleted when
// the last private window closes. 'priv' = the asking page / popup is in a private window.
const canSee = (c, priv) => !!c && (priv || !c.incog);
const isPriv = (sender, msg) => sender && sender.tab ? !!sender.tab.incognito : !!(msg && msg.incog);
async function selectedId(st, priv) {
  const { selId } = await chrome.storage.local.get({ selId: null });
  const all = st.live.concat(st.favs).filter(c => canSee(c, priv));
  const live = st.live.filter(c => canSee(c, priv));
  return all.some(c => c.id === selId) ? selId : (live[0] && live[0].id) || null;
}
// the site a clip came from (popup filter chips, search): known sites by name, others by their address
const SITES = [[/(^|\.)hotplot\.ai$/, 'HotPlot'], [/(^|\.)instagram\.com$/, 'Instagram'], [/(^|\.)(facebook\.com|fb\.watch|messenger\.com)$/, 'Facebook'],
  [/(^|\.)(x\.com|twitter\.com)$/, 'X'], [/(^|\.)(reddit\.com|redd\.it)$/, 'Reddit'], [/(^|\.)redgifs\.com$/, 'RedGifs'],
  [/(^|\.)(youtube\.com|youtu\.be)$/, 'YouTube'], [/(^|\.)tiktok\.com$/, 'TikTok'], [/(^|\.)(telegram\.org|t\.me)$/, 'Telegram'],
  [/(^|\.)tumblr\.com$/, 'Tumblr'], [/(^|\.)imgur\.com$/, 'Imgur'], [/(^|\.)giphy\.com$/, 'Giphy'], [/(^|\.)tenor\.com$/, 'Tenor'],
  [/(^|\.)(discord\.com|discordapp\.(com|net))$/, 'Discord'], [/(^|\.)vimeo\.com$/, 'Vimeo'], [/(^|\.)twitch\.tv$/, 'Twitch']];
function siteOf(c) {
  if (c.rg) return 'RedGifs';
  let h = '';
  try { h = new URL(c.src).hostname.toLowerCase().replace(/^www\./, ''); } catch (_) { return ''; }
  for (const [re, n] of SITES) if (re.test(h)) return n;
  return h;
}
// ---- sending: which chat a paste went to (hashed address — no chat addresses are stored), the last chat ----
const CHATS = [[/(^|\.)telegram\.org$/, 'Telegram'], [/(^|\.)discord(app)?\.com$/, 'Discord'], [/^web\.whatsapp\.com$/, 'WhatsApp'],
  [/(^|\.)messenger\.com$/, 'Messenger'], [/(^|\.)facebook\.com$/, 'Facebook'], [/(^|\.)instagram\.com$/, 'Instagram'],
  [/(^|\.)(x|twitter)\.com$/, 'X'], [/(^|\.)reddit\.com$/, 'Reddit'], [/(^|\.)slack\.com$/, 'Slack'], [/^teams\.(microsoft|live)\.com$/, 'Teams'],
  [/^(chat|mail)\.google\.com$/, 'Google Chat'], [/(^|\.)vk\.com$/, 'VK'], [/(^|\.)bsky\.app$/, 'Bluesky']];
const chatName = host => { for (const [re, n] of CHATS) if (re.test(host)) return n; return String(host || '').replace(/^www\./, ''); };
const fnv = str => { let h = 0x811c9dc5; for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 0x01000193); } return (h >>> 0).toString(36); };
// a chat is told apart by its address (path, and the #part Telegram uses); a site whose address never changes
// between chats (WhatsApp Web, a bare "/") has no key, so it never warns
function chatKey(url) {
  let u; try { u = new URL(url); } catch (_) { return ''; }
  const path = u.pathname.replace(/\/+$/, ''), hash = u.hash.length > 1 ? u.hash : '';
  if (!path && !hash) return '';
  return fnv(u.hostname.replace(/^www\./, '') + path + hash);
}
// the page's own address (msg.here): the browser's note of it can lag behind a chat app switching chats by its #part
const sameSite = (a, b) => { try { return new URL(a).origin === new URL(b).origin; } catch (_) { return false; } };
const senderUrl = (sender, msg) => {
  const known = (sender && (sender.url || (sender.tab && sender.tab.url))) || '';
  return msg && typeof msg.here === 'string' && /^https?:/.test(msg.here) && sameSite(msg.here, known) ? msg.here : known;
};
const card = (c, sel, here) => ({ id: c.id, kind: c.kind || 'video', name: c.name, mime: c.mime, size: c.size, fmt: c.info || '',
  thumb: c.thumb || '', created: c.created, expires: c.expires, selected: c.id === sel, fav: !!c.fav, tags: c.tags || '', collection: c.collection || '',
  src: c.src || '', rg: c.rg || '', expiredAt: c.expiredAt || 0, converting: !!c.converting, incog: !!c.incog,
  dur: c.dur || 0, w: c.w || 0, h: c.h || 0, site: siteOf(c), strip: !!c.strip,
  sentN: c.sentN || 0, sentTo: (c.sentLast && c.sentLast.n) || '', sentHere: here ? ((c.sent || []).find(x => x.k === here) || {}).at || 0 : 0 });

// keep each list within its slot count; the oldest non-kept clips leave first (into "recently expired")
async function enforce(kind, room) {
  const { slots, noMeta } = await settings();
  const list = (await listClips()).filter(c => (c.kind || 'video') === kind);
  const evictable = list.filter(c => c.expires).sort((a, b) => a.created - b.created);
  let count = list.length;
  while (count > slots - room && evictable.length) {
    const c = evictable.shift(); count--;
    if (noMeta) await ClipDB.del([c.id]);
    else { c.expiredAt = Date.now(); await ClipDB.expire([c]); }
    await dropFits([c.id]);
  }
  return count <= slots - room;
}
async function retime(ttlMin) {
  for (const c of await listClips()) if (c.expires) { c.expires = ttlMin > 0 ? c.created + ttlMin * 60000 : null; await ClipDB.putMeta(c); }
}
async function wipe(includingKept) {             // "delete when the browser closes" (kept + favourites stay)
  const st = await state();
  const ids = st.live.filter(c => includingKept || c.expires).map(c => c.id).concat(st.trash.map(c => c.id), st.expired.map(c => c.id));
  await ClipDB.del(ids);
}
async function wipeEverything() {                // "Wipe now" / boss key: nothing left at all
  for (const id of jobCtl.keys()) abortJob(id);
  for (const id of jobs.keys()) { cancelJob(id); forgetJob(id); }
  bigs.clear(); ups.clear(); bridges.clear(); ticks.clear();
  await ClipDB.wipeAll();
  await chrome.storage.local.set({ selId: null, clipKeys: [], clipKeysPriv: [], basket: [], pasteHosts: {}, dbg: [], diag: {} });
  await chrome.storage.session.remove(['lastChat', 'lastChatPriv']);
  for (const id of notes.keys()) forgetNote(id);
  bumpRev();
  refresh();
}

// the last private window closed (or the browser restarted after a crash): private clips and their traces go
let privT = 0;
async function anyPrivateWindow() {
  return (await chrome.windows.getAll({})).some(w => w.incognito);
}
async function purgePrivate() {
  return serial(async () => {
    if (await anyPrivateWindow()) return 0;
    const ids = (await ClipDB.allMeta()).filter(c => c && c.incog).map(c => c.id);
    if (ids.length) { await ClipDB.del(ids); await dropFits(ids); }
    await chrome.storage.session.remove('lastChatPriv');
    for (const [id, note] of notes) if (note.priv) forgetNote(id);
    const { dbg, selId, basket } = await chrome.storage.local.get({ dbg: [], selId: null, basket: [] });
    const keep = dbg.filter(e => !(e && e.incog));
    const set = {};
    if (keep.length !== dbg.length) set.dbg = keep;
    if (ids.includes(selId)) set.selId = null;
    if (ids.length) set.basket = basket.filter(id => !ids.includes(id));
    if (Object.keys(set).length) await chrome.storage.local.set(set);
    refresh();
    return ids.length;
  });
}
chrome.windows.onRemoved.addListener(() => { clearTimeout(privT); privT = setTimeout(() => purgePrivate().catch(() => {}), 400); });

// toolbar badge (clip count; orange when one expires within 10 minutes; blue "42%" while copies run) + the list of copied sources
let refT = 0, badgeN = 0, badgeSoon = false;
const ticks = new Map();                          // running copies (from the pages): job -> { p, at, label }
async function paintBadge() {
  const now = Date.now();
  for (const [k, v] of ticks) if (now - v.at > 90000) ticks.delete(k);   // a page that went away without saying so
  if (ticks.size) {
    const ps = [...ticks.values()], p = Math.round(ps.reduce((a, v) => a + Math.max(0, Math.min(1, v.p || 0)), 0) / ps.length * 100);
    await chrome.action.setBadgeText({ text: p > 0 ? p + '%' : '…' });
    await chrome.action.setBadgeBackgroundColor({ color: '#2563eb' });
    await chrome.action.setTitle({ title: 'Reel Catcher — copying' + (ps.length > 1 ? ' ' + ps.length + ' clips' : '') + ' (' + p + '%)' });
    return;
  }
  const n = badgeN, soon = badgeSoon;
  await chrome.action.setBadgeText({ text: n ? String(n) : '' });
  await chrome.action.setBadgeBackgroundColor({ color: soon ? '#ad5300' : '#6146d9' });
  await chrome.action.setTitle({ title: 'Reel Catcher' + (n ? ' — ' + n + ' clip' + (n > 1 ? 's' : '') + (soon ? ' (one expires soon)' : '') : '') });
}
function refresh() {
  clearTimeout(refT);
  refT = setTimeout(async () => {
    try {
      const st = await state(), now = Date.now();
      const pub = st.live.filter(c => !c.incog), n = pub.length;          // private clips don't show in the badge
      badgeN = n; badgeSoon = pub.some(c => c.expires && c.expires - now < SOON_MS);
      if (chrome.action.setBadgeTextColor) await chrome.action.setBadgeTextColor({ color: '#ffffff' });
      await paintBadge();
      const all = st.live.concat(st.favs);
      await chrome.storage.local.set({ clipKeys: all.filter(c => !c.incog).map(c => c.key).filter(Boolean),
        clipKeysPriv: all.filter(c => c.incog).map(c => c.key).filter(Boolean) });
    } catch (_) {}
  }, 60);
}

// ================= lifecycle =================
function setupMenus() {
  chrome.contextMenus.removeAll(() => {
    chrome.contextMenus.create({ id: 'copyMedia', title: 'Reel Catcher: copy this video / GIF', contexts: ['video', 'image', 'audio'] });
    chrome.contextMenus.create({ id: 'copyGif', title: 'Reel Catcher: copy this video as a GIF', contexts: ['video'] });
    chrome.contextMenus.create({ id: 'makeGif', title: 'Reel Catcher: make a GIF from part of this video…', contexts: ['video'] });
    chrome.contextMenus.create({ id: 'copyFrame', title: 'Reel Catcher: copy this frame as a picture', contexts: ['video'] });
    chrome.contextMenus.create({ id: 'grabLink', title: 'Reel Catcher: copy GIF from this RedGifs link', contexts: ['link'],
      targetUrlPatterns: ['*://*.redgifs.com/*', '*://redgifs.com/*', '*://*.gifdeliverynetwork.com/*'] });
    chrome.contextMenus.create({ id: 'paste', title: 'Reel Catcher: paste selected clip here', contexts: ['editable', 'page', 'frame'] });
    chrome.contextMenus.create({ id: 'pasteLink', title: 'Reel Catcher: paste the selected clip\'s link', contexts: ['editable'] });
    chrome.contextMenus.create({ id: 'drop', title: 'Reel Catcher: paste selected clip (drop mode)', contexts: ['editable', 'page', 'frame'] });
    if (chrome.sidePanel) chrome.contextMenus.create({ id: 'openPanel', title: 'Open the clip panel (stays open beside the page)', contexts: ['action'] });
  });
}
function setup() {
  chrome.alarms.create('purge', { periodInMinutes: 1 });
  chrome.alarms.create('update', { periodInMinutes: 720, delayInMinutes: 2 });
  checkKeys();
  try { if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {}); } catch (_) {}
}

// ---- the page helper that keeps a copy of what players load (hook.js) is registered here, not in the manifest,
// so it can be switched off per site (Settings → "Don't capture on") ----
const HOOK_ID = 'rc-hook';
const hostsOf = text => [...new Set(String(text || '').split(/[\s,]+/).map(h => h.trim().toLowerCase()
  .replace(/^[a-z]+:\/\//, '').replace(/[/:?#].*$/, '').replace(/^\*\./, '').replace(/^www\./, ''))
  .filter(h => /^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(h)))];
let hookLock = Promise.resolve();
// capture inside page workers is opt-in (2.12.4): it wraps every worker a site starts, and some sites (Facebook's chat:
// processing / uploading pictures) break or slow down when a worker is not started exactly the way they expect
const HOOK_FILES = S => ['merge.js', 'hook.js'].concat(S.workerCap === true ? ['hookw.js'] : []);
function ensureHook() {
  const p = hookLock.then(async () => {
    const S = await settings(), ex = [];
    for (const h of hostsOf(S.hookOff)) ex.push('*://' + h + '/*', '*://*.' + h + '/*');
    const files = HOOK_FILES(S);
    const cur = (await chrome.scripting.getRegisteredContentScripts({ ids: [HOOK_ID] }).catch(() => []))[0];
    if (cur && JSON.stringify((cur.excludeMatches || []).slice().sort()) === JSON.stringify(ex.slice().sort()) &&
        JSON.stringify(cur.js || []) === JSON.stringify(files)) return;
    if (cur) await chrome.scripting.unregisterContentScripts({ ids: [HOOK_ID] }).catch(() => {});
    const want = { id: HOOK_ID, js: files, matches: ['<all_urls>'], runAt: 'document_start', world: 'MAIN',
      allFrames: true, matchOriginAsFallback: true, persistAcrossSessions: true };
    if (ex.length) want.excludeMatches = ex;
    try { await chrome.scripting.registerContentScripts([want]); }
    catch (e) {                                   // older browsers: no about:blank frames
      if (/duplicate/i.test(e.message)) return;
      delete want.matchOriginAsFallback;
      await chrome.scripting.registerContentScripts([want]);
    }
  });
  hookLock = p.catch(e => console.warn('[Reel Catcher] page helper:', e));
  return hookLock;
}
// tabs that were already open when Reel Catcher was installed, updated or reloaded get the helpers now, so they work
// without a refresh (players created before this moment are still unseen — "Reload & retry" covers those)
async function adoptOpenTabs() {
  try {
    const S = await settings(), off = hostsOf(S.hookOff), files = HOOK_FILES(S);
    const tabs = await chrome.tabs.query({ url: ['http://*/*', 'https://*/*'] });
    await Promise.all(tabs.map(async t => {
      if (t.discarded) return;
      let h = ''; try { h = new URL(t.url).hostname.replace(/^www\./, ''); } catch (_) { return; }
      const target = { tabId: t.id, allFrames: true };
      await chrome.scripting.executeScript({ target, files: ['key.js'], injectImmediately: true }).catch(() => {});   // first: it takes the helper's port
      if (!off.some(x => h === x || h.endsWith('.' + x)))
        await chrome.scripting.executeScript({ target, files, world: 'MAIN', injectImmediately: true }).catch(() => {});
      await chrome.scripting.executeScript({ target, files: ['boot.js'] }).catch(() => {});
    }));
  } catch (_) {}
}
ensureHook();

// ---- "a newer version is out" (only when an address was set in Settings; one small request, twice a day) ----
const verCmp = (a, b) => {
  const x = String(a).replace(/^v/i, '').split('.').map(n => parseInt(n, 10) || 0), y = String(b).replace(/^v/i, '').split('.').map(n => parseInt(n, 10) || 0);
  for (let i = 0; i < Math.max(x.length, y.length); i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0) ? 1 : -1;
  return 0;
};
async function checkUpdate(force) {
  const { updateUrl } = await settings();
  if (!/^https:\/\/\S+$/i.test(updateUrl || '')) { await chrome.storage.local.remove(['updateInfo', 'updateAt']); return { ok: false, reason: 'no address set' }; }
  const { updateAt } = await chrome.storage.local.get({ updateAt: 0 });
  if (!force && Date.now() - updateAt < 11 * 3600e3) return { ok: true, skipped: true };
  const ctl = new AbortController(), to = setTimeout(() => ctl.abort(), 15000);
  try {
    const r = await fetch(updateUrl, { credentials: 'omit', cache: 'no-store', signal: ctl.signal });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    const j = await r.json();                      // { version, url, notes } — or a GitHub "latest release" answer
    const version = String(j.version || j.tag_name || '').replace(/^v/i, '').slice(0, 20);
    if (!/^\d+(\.\d+)*$/.test(version)) throw new Error('no version number in the answer');
    const link = String(j.url || j.html_url || ''), mine = chrome.runtime.getManifest().version;
    const info = verCmp(version, mine) > 0
      ? { version, url: /^https:\/\//i.test(link) ? link.slice(0, 500) : '', notes: String(j.notes || j.body || '').slice(0, 300) } : null;
    await chrome.storage.local.set({ updateAt: Date.now(), updateInfo: info });
    return { ok: true, version, newer: !!info };
  } catch (e) { return { ok: false, reason: ctl.signal.aborted ? 'timed out' : String(e && e.message || e) }; }
  finally { clearTimeout(to); }
}
async function checkKeys() {
  try {
    const cmds = await chrome.commands.getAll(), miss = {};
    for (const c of cmds) if (c.name && c.name !== '_execute_action' && c.name !== 'open-panel') miss[c.name] = !c.shortcut;   // open-panel has no key until you give it one
    await chrome.storage.local.set({ kbMissing: miss });
  } catch (_) {}
}
checkKeys();
async function cleanWork() {                     // leftovers of conversions that never finished
  const st = await state(), keep = new Set(st.live.concat(st.favs).map(c => c.id));
  await ClipDB.workDel((await ClipDB.workKeys()).filter(k => !keep.has(fitIdOf(k))));
}
chrome.runtime.onInstalled.addListener(d => {
  settings().then(s => {
    if (!s.smartPrep || s.noMeta) return chrome.storage.local.remove('pasteHosts');
  }).catch(() => {});
  if (d && d.reason === 'update' && d.previousVersion !== chrome.runtime.getManifest().version)
    chrome.storage.local.set({ newsFor: chrome.runtime.getManifest().version }).catch(() => {});   // popup: "What's new" line
  setup(); setupMenus(); cleanWork().catch(() => {}); purgePrivate().catch(() => {}); refresh(); ensureHook().then(adoptOpenTabs);
});
async function onBrowserStart() {
  setup();
  try {
    const { wipeOnClose } = await settings();
    if (wipeOnClose) await serial(() => wipe(false));
    await purgePrivate();
    await cleanWork();
  } catch (_) {}
  refresh();
}
chrome.runtime.onStartup.addListener(onBrowserStart);
chrome.alarms.onAlarm.addListener(a => {
  if (a.name === 'update') { checkUpdate(false).catch(() => {}); return; }
  if (a.name !== 'purge') return;
  refresh(); sweep();
  if (!jobs.size && Date.now() - lastWork > 5 * 60000) chrome.offscreen.closeDocument().catch(() => {});
});

const tell = (tabId, msg, frameId) =>
  chrome.tabs.sendMessage(tabId, msg, frameId === undefined ? undefined : { frameId }).catch(() => {});
// the clip panel: the popup's page, kept open beside the page (drag clips from it into chats, folders, apps)
function openPanel(tab) {
  if (!chrome.sidePanel || !tab) return;
  chrome.sidePanel.open({ windowId: tab.windowId }).catch(e => console.warn('[Reel Catcher] panel:', e && e.message));
}
// Settings → "The toolbar button opens": the popup, or the panel
async function applyActionOpens() {
  try {
    const { actionOpens } = await settings(), panel = actionOpens === 'panel' && !!chrome.sidePanel;
    if (chrome.sidePanel) await chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: panel });
    await chrome.action.setPopup({ popup: panel ? '' : 'popup.html' });
  } catch (_) {}
}
applyActionOpens();
chrome.contextMenus.onClicked.addListener((info, tab) => {
  if (info.menuItemId === 'openPanel') return openPanel(tab);
  if (!tab || tab.id < 0) return;
  const frameId = info.frameId || 0;
  if (info.menuItemId === 'grabLink') tell(tab.id, { type: 'grabLink', url: info.linkUrl }, frameId);
  else if (info.menuItemId === 'copyMedia') tell(tab.id, { type: 'copyAt', srcUrl: info.srcUrl || '' }, frameId);
  else if (info.menuItemId === 'copyGif') tell(tab.id, { type: 'copyAt', srcUrl: info.srcUrl || '', mode: 'gif' }, frameId);
  else if (info.menuItemId === 'makeGif') tell(tab.id, { type: 'copyAt', srcUrl: info.srcUrl || '', mode: 'edit' }, frameId);
  else if (info.menuItemId === 'copyFrame') tell(tab.id, { type: 'copyFrameAt' }, frameId);
  else if (info.menuItemId === 'pasteLink') tell(tab.id, { type: 'paste', mode: 'link', fromMenu: true }, frameId);
  else tell(tab.id, { type: 'paste', mode: info.menuItemId, fromMenu: true }, frameId);
});
chrome.commands.onCommand.addListener(async (cmd, cmdTab) => {
  if (cmd === 'open-panel' && cmdTab) return openPanel(cmdTab);   // at once: opening the panel needs the key press itself
  if (cmd === 'wipe-all') { await serial(wipeEverything); return; }
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab) return;
  if (cmd === 'open-panel') return openPanel(tab);
  if (cmd === 'copy-hovered') tell(tab.id, { type: 'copyHover' });
  else tell(tab.id, { type: 'paste', mode: cmd === 'drop-video' ? 'drop' : 'paste', token: rid() });
});

// ================= binary transport (messages are JSON: bytes travel as base64 in 8 MB pieces) =================
function b64(u8) {
  let bin = '';
  for (let i = 0; i < u8.length; i += 0x8000) bin += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000));
  return btoa(bin);
}
function unb64(s) {
  const bin = atob(s), u = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
  return u;
}
const bigs = new Map(), ups = new Map();
function sweep() {
  const old = Date.now() - 10 * 60000;
  for (const [k, v] of bigs) if (v.t < old) bigs.delete(k);
  for (const [k, v] of ups) if (v.t < old) ups.delete(k);
  for (const [k, v] of bridges) if (v.t < old) bridges.delete(k);
}
const bridges = new Map();     // one-time passes for the in-page transfer frame (bridge.html): nonce -> { tabId, t }
function offer(src) { const id = crypto.randomUUID(); bigs.set(id, { src, t: Date.now() }); return { big: id, size: src.size !== undefined ? src.size : src.length }; }
async function piece(id, off, len) {
  if (!Number.isSafeInteger(off) || off < 0 || !Number.isSafeInteger(len) || len < 1 || len > CHUNK) throw new Error('invalid transfer range');
  const b = bigs.get(id); if (!b) throw new Error('transfer expired');
  b.t = Date.now();
  const end = Math.min(off + len, b.src.size !== undefined ? b.src.size : b.src.length);
  const u8 = b.src instanceof Blob ? new Uint8Array(await b.src.slice(off, end).arrayBuffer()) : b.src.subarray(off, end);
  return b64(u8);
}

// ================= cancellable downloads =================
const jobCtl = new Map(), dead = new Set();
function ctlFor(job) {
  const c = new AbortController();
  if (job) { if (dead.has(job)) c.abort(); if (!jobCtl.has(job)) jobCtl.set(job, new Set()); jobCtl.get(job).add(c); }
  return c;
}
function release(job, c) { const s = job && jobCtl.get(job); if (s) { s.delete(c); if (!s.size) jobCtl.delete(job); } }
function abortJob(job) {
  dead.add(job); if (dead.size > 500) dead.delete(dead.values().next().value);
  const s = jobCtl.get(job); if (s) s.forEach(c => c.abort());
  jobCtl.delete(job);
}
async function download(url, { range, limit = MAX_FILE, timeout = 180000, job, onProgress } = {}) {
  const ctl = ctlFor(job), to = setTimeout(() => ctl.abort('timeout'), timeout);
  try {
    const h = {};
    if (range) h.Range = 'bytes=' + range.off + '-' + (range.off + range.len - 1);
    const r = await fetch(url, { credentials: 'omit', signal: ctl.signal, headers: h });
    if (!r.ok && r.status !== 206) return { ok: false, status: r.status, reason: 'HTTP ' + r.status };
    const len = +r.headers.get('content-length') || 0;
    if (len > limit) { ctl.abort(); return { ok: false, reason: 'file too large (' + Math.round(len / MB) + ' MB, limit ' + Math.round(limit / MB) + ' MB)' }; }
    // the file is collected as a Blob (the browser may keep it on disk), never as one big array in memory
    let blob;
    if (r.body) {
      const rd = r.body.getReader(), done8 = []; let parts = [], held = 0, got = 0, last = 0;
      for (;;) {
        const { done, value } = await rd.read();
        if (done) break;
        parts.push(value); got += value.length; held += value.length;
        if (got > limit) { ctl.abort(); return { ok: false, reason: 'file too large (limit ' + Math.round(limit / MB) + ' MB)' }; }
        if (held >= CHUNK) { done8.push(new Blob(parts)); parts = []; held = 0; }
        if (onProgress && len && Date.now() - last > 250) { last = Date.now(); try { onProgress(Math.min(1, got / len)); } catch (_) {} }
      }
      if (parts.length) done8.push(new Blob(parts));
      blob = done8.length === 1 ? done8[0] : new Blob(done8);
    } else blob = await r.blob();
    if (blob.size > limit) return { ok: false, reason: 'file too large (limit ' + Math.round(limit / MB) + ' MB)' };
    return { ok: true, blob, size: blob.size, head: new Uint8Array(await blob.slice(0, 16).arrayBuffer()) };
  } catch (e) {
    if (job && dead.has(job)) return { ok: false, reason: 'Cancelled' };
    return { ok: false, reason: ctl.signal.aborted ? 'timed out' : String(e && e.message || e) };
  } finally { clearTimeout(to); release(job, ctl); }
}

const looksLikeVideo = u => u && u.length > 12 && (
  /^(ftyp|styp|moov|mdat|free|wide)$/.test(String.fromCharCode(u[4], u[5], u[6], u[7])) ||
  (u[0] === 0x1A && u[1] === 0x45 && u[2] === 0xDF && u[3] === 0xA3));

// ================= conversions (offscreen document → worker; never on the website's page) =================
const jobs = new Map();        // job -> { tabId, frameId, meta, kind: 'process' | 'fit' | 'upgrade', resolve? }
const claims = new Map();      // paste key-press token -> time
let lastWork = Date.now(), offP = null;          // a conversion may still be running from before a restart
async function ensureOffscreen() {
  if (chrome.offscreen.hasDocument && await chrome.offscreen.hasDocument()) return;
  if (!offP) offP = chrome.offscreen.createDocument({ url: 'offscreen.html', reasons: ['WORKERS', 'BLOBS'],
    justification: 'Convert copied clips (video → GIF/MP4) without slowing down web pages' })
    .catch(e => { if (!/single offscreen|already/i.test(e.message)) throw e; })
    .finally(() => { offP = null; });
  await offP;
}
async function toWorker(payload) {
  lastWork = Date.now();
  await ensureOffscreen();
  for (let i = 0; i < 20; i++) {                 // the page may need a moment to start listening
    try { const r = await chrome.runtime.sendMessage({ target: 'offscreen', payload }); if (r && r.ok) return; } catch (_) {}
    await new Promise(r => setTimeout(r, 100));
  }
  throw new Error('the converter did not start');
}
async function saveJob(job, j) {
  jobs.set(job, j);
  try { await chrome.storage.session.set({ ['job:' + job]: { tabId: j.tabId, frameId: j.frameId, meta: j.meta, kind: j.kind, ext: !!j.ext } }); } catch (_) {}
}
async function loadJob(job) {
  if (jobs.has(job)) return jobs.get(job);
  try { const k = 'job:' + job, o = await chrome.storage.session.get(k); return o[k] || null; } catch (_) { return null; }
}
function forgetJob(job) { jobs.delete(job); chrome.storage.session.remove('job:' + job).catch(() => {}); }
function cancelJob(job) {
  abortJob(job);
  toWorker({ op: 'cancel', job }).catch(() => {});
  const j = jobs.get(job);
  if (j && j.resolve) j.resolve({ ok: false, cancelled: true, reason: 'Cancelled' });
}

async function storeResult(j, r) {
  const blob = await ClipDB.workGet(r.outKey);
  await ClipDB.workDel([r.outKey]);
  if (!blob) return { ok: false, reason: 'converted file went missing' };
  if (blob.size > MAX_FILE) return { ok: false, reason: 'file too large (limit ' + MAX_FILE / MB + ' MB)' };
  return serial(async () => {
    if (dead.has(r.job)) return { ok: false, cancelled: true, reason: 'Cancelled' };
    if (j.meta?.incog && !(await anyPrivateWindow())) return { ok: false, reason: 'private window closed' };
    const S = await settings(), kind = r.kind === 'gif' ? 'gif' : 'video', m = j.meta || {};
    if (!(await enforce(kind, 1))) return { ok: false, reason: 'All ' + (kind === 'gif' ? 'GIF' : 'video') + ' slots hold kept clips — delete one or raise the slot count' };
    const id = 'c' + rid();
    await ClipDB.put({ id, kind, mime: blob.type || r.mime, size: blob.size, info: (r.info || '') + (m.infoSuffix || ''), created: Date.now(),
      converting: r.upgrade ? Date.now() : 0,
      name: S.noMeta ? 'Clip' : String(m.name || 'Clip').slice(0, 80),
      thumb: S.noMeta ? '' : (m.thumb || r.thumb || ''), src: S.noMeta || !/^https?:\/\//i.test(m.src || '') ? '' : String(m.src).slice(0, 2000),   // a web link only (a page can't plant javascript:)
      key: (kind === 'video' && m.keyVideo !== undefined ? m.keyVideo : m.key) || '', rg: S.noMeta ? '' : (m.rg || ''),
      incog: !!m.incog || undefined,
      expires: S.ttlMin > 0 ? Date.now() + S.ttlMin * 60000 : null }, blob);
    await chrome.storage.local.set({ selId: id });
    if (r.upgrade) setTimeout(() => upgrade(id).catch(() => {}), 0);
    else { setTimeout(() => prepareFits(id), 0); probeMissing([{ id }]); }
    return { ok: true, id };
  });
}

// ---- length and picture size of stored clips (badges in the popup and the Alt+G picker), measured off the page ----
const probed = new Set(), PROBE_V = 2;            // 2: also the moving preview strip for the Alt+G picker
let probeQ = Promise.resolve(), revT = 0;
const bumpRev = () => { clearTimeout(revT); revT = setTimeout(() => chrome.storage.local.set({ libRev: Date.now() }).catch(() => {}), 150); };
function probeMissing(list) {
  for (const c of list) {
    if (c.probed >= PROBE_V || c.converting || c.expiredAt || probed.has(c.id)) continue;
    probed.add(c.id);
    probeQ = probeQ.then(() => probeClip(c.id)).catch(() => {}).finally(() => probed.delete(c.id));
  }
}
async function probeClip(id) {
  lastWork = Date.now();
  await ensureOffscreen();
  let r = null;
  for (let i = 0; i < 20 && !r; i++) {
    try { r = await chrome.runtime.sendMessage({ target: 'offscreen', probe: id }); } catch (_) {}
    if (!r) await new Promise(res => setTimeout(res, 100));
  }
  const { noMeta } = await settings();            // "don't keep thumbnails": no preview strip either
  await serial(async () => {
    const c = await ClipDB.getMeta(id);
    if (!c || c.deletedAt || c.expiredAt) return;
    c.probed = PROBE_V;
    if (noMeta) { delete c.strip; delete c.stripN; }
    if (r && r.ok) {
      c.dur = Math.round((+r.dur || 0) * 10) / 10; c.w = r.w | 0; c.h = r.h | 0;
      if (!noMeta && /^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(r.strip || '') && r.strip.length < 400000 && r.n > 1) { c.strip = r.strip; c.stripN = r.n | 0; }
    }
    await ClipDB.putMeta(c);
  });
  bumpRev();
}

// ---- after a copy is saved: re-encode VP9/AV1/Opus… to H.264/AAC in the background (chat apps play those) ----
const upgrades = new Map();                       // clip id -> Promise (settles when done or given up)
function upgrade(id) {
  if (upgrades.has(id)) return upgrades.get(id);
  const job = 'up-' + id;
  const p = (async () => {
    const done = new Promise(resolve => saveJob(job, { tabId: null, kind: 'upgrade', meta: { id }, resolve }));
    await toWorker({ op: 'upgrade', job, id, outKey: 'out:' + job });
    await applyUpgrade(id, await done);
  })().catch(async () => {
    try { const c = await ClipDB.getMeta(id); if (c && c.converting) { c.converting = 0; await ClipDB.putMeta(c); } } catch (_) {}
  }).finally(() => { upgrades.delete(id); forgetJob(job); });
  upgrades.set(id, p);
  return p;
}
async function applyUpgrade(id, r) {
  await serial(async () => {
    const c = await ClipDB.getMeta(id);
    const blob = r.ok && r.outKey ? await ClipDB.workGet(r.outKey) : null;
    if (r.outKey) await ClipDB.workDel([r.outKey]);
    if (!c || c.deletedAt || c.expiredAt) return;               // deleted meanwhile: nothing to update
    c.converting = 0;
    if (blob && blob.size <= MAX_FILE) {
      c.size = blob.size; c.mime = blob.type || 'video/mp4';
      c.info = String(r.info || c.info) + ((c.info || '').match(/ · (HD|SD)\b.*$/) || [''])[0];
      c.probed = 0; probed.delete(id);              // new file: measure it again
      await ClipDB.put(c, blob);
      await dropFits([id]);
    } else await ClipDB.putMeta(c);
  });
  refresh();
  setTimeout(() => prepareFits(id), 0);
  probeMissing([{ id }]);
}
// clips left half-converted (the browser stopped the background meanwhile): carry on with them
async function resumeUpgrades() {
  try {
    const st = await state();
    for (const c of st.live.concat(st.favs)) {
      if (!c.converting || upgrades.has(c.id)) continue;
      const k = 'job:up-' + c.id, o = await chrome.storage.session.get(k);
      if (!o[k]) upgrade(c.id);                     // otherwise it is still running and will report back
    }
  } catch (_) {}
}
// a paste waits for the H.264 version (with progress shown in the page); if the browser restarted the
// background meanwhile, the conversion is simply started again
async function whenConverted(c, tabId, frameId) {
  if (!c.converting) return;
  const p = upgrades.get(c.id) || upgrade(c.id);   // not running here (the background restarted): start it again
  const j = jobs.get('up-' + c.id);
  if (j && tabId !== undefined) { j.tabId = tabId; j.frameId = frameId; }
  await p;
}

async function onWorker(m) {
  lastWork = Date.now();
  const j = await loadJob(m.job);
  if (m.type === 'progress') {
    if (j && j.ext) chrome.runtime.sendMessage({ type: 'gifJob', job: m.job, text: m.text, p: m.p }).catch(() => {});
    else if (j && j.listeners) {
      for (const [token, dest] of j.listeners) tell(dest.tabId, { type: 'jobProgress', job: m.job, text: m.text, p: m.p, token }, dest.frameId);
    } else if (j && j.tabId !== undefined && j.tabId !== null) tell(j.tabId, { type: 'jobProgress', job: m.job, text: m.text, p: m.p }, j.frameId);
    return;
  }
  if (!j) return;
  if (j.kind === 'fit' || j.kind === 'upgrade') {
    forgetJob(m.job);
    if (j.resolve) j.resolve(m);
    else if (j.kind === 'upgrade' && j.meta && j.meta.id) applyUpgrade(j.meta.id, m).catch(() => {});   // after a restart
    return;
  }
  let res;
  if (m.ok) res = await storeResult(j, m).catch(e => ({ ok: false, reason: String(e && e.message || e) }));
  else res = { ok: false, cancelled: m.cancelled, reason: m.reason };
  forgetJob(m.job);
  refresh();
  const out = Object.assign({ type: 'jobDone', job: m.job, info: (m.info || '') + ((j.meta && j.meta.infoSuffix) || ''), kind: m.kind, mime: m.mime, size: m.size, note: m.note,
    times: m.times, mismatch: !!m.mismatch, upgrade: !!m.upgrade }, res);
  if (j.ext) chrome.runtime.sendMessage(Object.assign(out, { type: 'gifJobDone' })).catch(() => {});
  else if (j.tabId !== undefined && j.tabId !== null) tell(j.tabId, out, j.frameId);
}

// One offscreen conversion per output profile. Concurrent pastes share its result.
// Each tab can withdraw its own request without cancelling a different tab's paste.
const fitting = new Map();
const uploadBytes = mb => Math.floor(mb * 1_000_000);
function fitCopy(c, mb, tabId, frameId, token) {
  const maxBytes = mb ? uploadBytes(mb) : TG_GIF_MAX;
  const key = 'fit:' + (mb ? 'b' + maxBytes : 'tg') + ':' + c.id;
  let task = fitting.get(key);
  if (!task) {
    task = { job: 'fit-' + rid(), listeners: new Map() };
    fitting.set(key, task);
    task.promise = convertCopy(c.id, task, key, maxBytes, mb).finally(() => fitting.delete(key));
  }
  if (tabId != null && token) task.listeners.set(token, {tabId, frameId});
  return task.promise;
}
async function convertCopy(id, task, key, maxBytes, mb) {
  const cached = await ClipDB.workGet(key);
  if (cached && cached.size && cached.size <= maxBytes) return { blob: cached, key };
  const { job, listeners } = task;
  const done = new Promise(resolve => saveJob(job, { kind: 'fit', listeners, resolve }));
  try {
    await toWorker({ op: mb ? 'fitSize' : 'fit', job, id, outKey: key, maxBytes, mb });
    const r = await done;
    if (!r.ok) throw new Error(r.reason || 'Could not compress this clip');
    const blob = await ClipDB.workGet(key);
    const source = await ClipDB.getMeta(id);
    if (!blob || !blob.size || blob.size > maxBytes || !source || source.expiredAt || source.deletedAt) {
      await ClipDB.workDel([key]);
      throw new Error('The clip expired or the output did not meet the size limit');
    }
    return { blob, key };
  } finally {
    if (jobs.has(job)) forgetJob(job);
  }
}

// paste-time fitting to a site's upload limit (Settings → "Size limits"): 'discord.com 10' = at most 10 MB there
function siteLimit(sender, S) {
  const host = pasteHost(sender);
  if (!host) return 0;
  let best = 0, bestLen = -1;
  for (const line of String(S.fitRules || '').split(/[\n;]+/)) {
    const m = line.trim().match(/^(\S+)\s+(\d+(?:[.,]\d+)?)/);
    if (!m) continue;
    const h = hostsOf(m[1])[0], mb = parseFloat(m[2].replace(',', '.'));
    if (!h || !(mb >= 1) || !(host === h || host.endsWith('.' + h))) continue;
    if (h.length > bestLen) { bestLen = h.length; best = Math.min(mb, MAX_FILE / MB); }
  }
  if (S.smartPaste !== false && /(^|\.)(facebook|messenger)\.com$/.test(host)) {
    const target = Number(S.smartMB);
    const cap = target >= 1 && target <= 24.99 ? target : 24.99;
    return best ? Math.min(cap, best) : cap;
  }
  return best;
}

// ---- right after a copy is saved: prepare the versions the sites you paste into will need (Telegram GIF, size limit) ----
const pasteHost = sender => { try { return new URL(sender.url || (sender.tab && sender.tab.url) || '').hostname.toLowerCase(); } catch (_) { return ''; } };
async function notePasteHost(sender) {
  const h = pasteHost(sender); if (!h) return;
  const { pasteHosts = {} } = await chrome.storage.local.get('pasteHosts');
  pasteHosts[h] = Date.now();
  const keep = Object.entries(pasteHosts).sort((a, b) => b[1] - a[1]).slice(0, 12);
  await chrome.storage.local.set({ pasteHosts: Object.fromEntries(keep) });
}
async function prepareFits(id) {
  try {
    const S = await settings();
    if (!S.smartPrep || S.noMeta) return;
    const { pasteHosts = {} } = await chrome.storage.local.get('pasteHosts');
    const c = await ClipDB.getMeta(id);
    if (!c || c.incog || c.converting || c.deletedAt || /^image\//.test(c.mime || '') && c.kind !== 'gif') return;
    const recent = Object.entries(pasteHosts).filter(([, t]) => Date.now() - t < 7 * 86400000).map(([h]) => h);
    const tg = recent.some(h => /(^|\.)telegram\.org$/.test(h));
    if (tg && S.tgFit !== false && c.kind === 'gif' && (!/gif/.test(c.mime) || c.size > TG_GIF_MAX)) await fitCopy(c, 0).catch(() => {});
    const limits = [...new Set(recent.map(h => siteLimit({ url: 'https://' + h + '/' }, S)).filter(Boolean))];
    for (const mb of limits) {
      const now = await ClipDB.getMeta(id);
      if (!now || now.deletedAt) return;
      if (now.size > uploadBytes(mb)) await fitCopy(now, mb).catch(() => {});
    }
  } catch (_) {}
}

// ---- running totals per site, for the diagnostics page (no addresses or names: site, method, time, outcome) ----
function addDiag(diag, e) {
  if (!e || e.error === 'Cancelled' || /^Cancelled/.test(e.error || '')) return;
  const host = e.host || '?', d = diag[host] || (diag[host] = { n: 0, ok: 0, ms: 0, wins: {}, fails: {}, last: 0, lastErr: '' });
  const ok = !!e.result;
  if (e.fallback && !ok) return;                   // counted once, with the recording that followed
  d.n++; d.last = Date.now();
  if (ok) { d.ok++; d.ms += e.ms || 0; const w = e.win || (e.target === 'img' ? 'picture' : 'other'); d.wins[w] = (d.wins[w] || 0) + 1; }
  else d.lastErr = String(e.error || '').slice(0, 160);
  // only real errors: a step that simply didn't apply (no file address, no manifest, not fully loaded…) isn't a failure
  const SKIP = /nothing found|no DASH manifest|no DASH support|no stream playlist|no playlist support|not fully loaded yet|no data for this video yet|nothing loaded yet/;
  for (const st of e.steps || []) if (!st.ok && st.why && !SKIP.test(st.why)) { const k = st.name; d.fails[k] = (d.fails[k] || 0) + 1; }
  const keep = Object.entries(diag).sort((a, b) => b[1].last - a[1].last).slice(0, 150);
  for (const k of Object.keys(diag)) if (!keep.some(x => x[0] === k)) delete diag[k];
}

// ================= RedGifs =================
const RG_API = 'https://api.redgifs.com/v2';
const rgIdOf = s => {
  if (!s) return null;
  const m = String(s).match(/(?:^|[/.])redgifs\.com\/(?:watch|ifr|i)\/([A-Za-z0-9]+)/i)
    || String(s).match(/\/\/[a-z0-9.-]*redgifs\.com\/([A-Za-z0-9]+?)(?:-(?:mobile|silent|poster|large|small|sd|hd))?\.(?:mp4|jpe?g|webm|gif|webp|png)/i)
    || String(s).match(/gifdeliverynetwork\.com\/([A-Za-z]+)/i);
  return m ? m[1].toLowerCase() : null;
};
let tokMem = null;
async function rgToken(fresh, job) {
  if (!fresh) {
    if (tokMem && tokMem.exp > Date.now()) return tokMem.v;
    try { const { rgTok } = await chrome.storage.session.get({ rgTok: null }); if (rgTok && rgTok.exp > Date.now()) return (tokMem = rgTok).v; } catch (_) {}
  }
  const ctl = ctlFor(job);
  try {
    const r = await fetch(RG_API + '/auth/temporary', { credentials: 'omit', signal: ctl.signal });
    if (!r.ok) throw new Error('RedGifs login refused (HTTP ' + r.status + ')');
    const j = await r.json();
    if (!j || !j.token) throw new Error('RedGifs login refused');
    tokMem = { v: j.token, exp: Date.now() + 20 * 3600e3 };
    try { await chrome.storage.session.set({ rgTok: tokMem }); } catch (_) {}
    return j.token;
  } finally { release(job, ctl); }
}
async function rgInfo(id, job) {
  for (let attempt = 0; attempt < 2; attempt++) {
    const tok = await rgToken(attempt > 0, job);
    const ctl = ctlFor(job);
    let r;
    try { r = await fetch(RG_API + '/gifs/' + encodeURIComponent(id) + '?views=yes', { credentials: 'omit', signal: ctl.signal, headers: { Authorization: 'Bearer ' + tok, 'x-customheader': 'https://www.redgifs.com/watch/' + id } }); }
    finally { release(job, ctl); }
    if (r.status === 401 || r.status === 403) { tokMem = null; continue; }
    if (r.status === 404 || r.status === 410) { const e = new Error('this RedGifs post was removed or does not exist'); e.gone = true; throw e; }
    if (r.status === 429) throw new Error('RedGifs is rate-limiting — wait a minute');
    if (!r.ok) throw new Error('RedGifs API error ' + r.status);
    const j = await r.json();
    if (!j || !j.gif) throw new Error('RedGifs sent no file info');
    return j.gif;
  }
  throw new Error('RedGifs API refused the request (HTTP 401/403)');
}
async function resolveShort(url) {
  const ctl = new AbortController(), to = setTimeout(() => ctl.abort(), 15000);
  try {
    const r = await fetch(url, { credentials: 'omit', redirect: 'follow', signal: ctl.signal });
    if (!/^https?:\/\/t\.co\//i.test(r.url)) { ctl.abort(); return r.url; }
    const html = await r.text();
    const m = html.match(/location\.replace\("([^"]+)"\)/) || html.match(/URL=([^"'>\s]+)/i) || html.match(/<title>\s*(https?:[^<\s]+)/i);
    return m ? m[1].replace(/\\\//g, '/').replace(/&amp;/g, '&') : '';
  } catch (_) { return ''; } finally { clearTimeout(to); }
}
async function rgResolve({ id, url }) {
  if (id) return id;
  const real = url ? await resolveShort(url) : '';
  const id2 = rgIdOf(real);
  if (!id2) throw new Error(real ? 'that link does not lead to a RedGifs post' : 'could not open that link');
  return id2;
}
async function rgFile(gif, job) {
  const u = gif.urls || {}, { rgLinkQ } = await settings();
  const tries = (rgLinkQ === 'hd' ? [[u.hd, 'HD'], [u.sd, 'SD']] : [[u.sd, 'SD'], [u.hd, 'HD']]).concat([[u.vthumbnail, 'small']]).filter(x => x[0]);
  if (!tries.length) throw new Error('RedGifs has no video file for this post');
  let got = null, quality = '', why = '';
  for (const [src, q] of tries) {
    const d = await download(src, { job });
    if (d.reason === 'Cancelled') throw new Error('Cancelled');
    if (d.ok && d.size > 1000) { got = d.blob; quality = q; break; }
    why = (why ? why + '; ' : '') + q + ': ' + (d.reason || 'empty file');
  }
  if (!got) throw new Error('could not download the RedGifs file (' + why + ')');
  let poster = '';
  const p = u.poster || u.thumbnail;
  if (p) { const d = await download(p, { limit: 3 * MB, timeout: 15000, job }); if (d.ok) poster = b64(new Uint8Array(await d.blob.arrayBuffer())); }
  const tags = Array.isArray(gif.tags) ? gif.tags.slice(0, 3).join(', ') : '';
  const title = (gif.description && String(gif.description).trim()) || [gif.userName, tags].filter(Boolean).join(' – ') || ('RedGifs ' + gif.id);
  return { got, poster, quality, hdWhy: why, title: title.slice(0, 70), duration: +gif.duration || NaN, id: gif.id };
}
// keep: the file stays inside the extension (ready for the converter) instead of travelling to the page and back
async function rgDownload(gif, job, keep) {
  const f = await rgFile(gif, job);
  const base = { ok: true, poster: f.poster, quality: f.quality, hdWhy: f.hdWhy, title: f.title, duration: f.duration };
  if (keep && job) {
    if (dead.has(job)) return { ok: false, cancelled: true, reason: 'Cancelled' };
    await ClipDB.workPut('in:' + job, new Blob([f.got], { type: 'video/mp4' }));
    return Object.assign(base, { stored: true, size: f.got.size });
  }
  return Object.assign(base, offer(f.got));
}

// "Re-fetch" a recently expired clip: RedGifs posts come back by themselves; other sites open in a tab
async function refetch(id) {
  const c = await ClipDB.getMeta(id);
  if (!c) return { ok: false, reason: 'not found' };
  if (c.rg) {
    const S = await settings(), job = 'rf-' + rid();
    const f = await rgFile(await rgInfo(c.rg, job), job);
    await ClipDB.workPut('in:' + job, new Blob([f.got], { type: 'video/mp4' }));
    await saveJob(job, { tabId: null, kind: 'process', meta: { name: c.name, thumb: c.thumb, src: c.src, key: c.key, rg: c.rg, incog: !!c.incog } });
    await toWorker({ op: 'process', job, inKey: 'in:' + job, outKey: 'out:' + job,
      opts: { gifish: true, srcDuration: f.duration, gifFmt: S.gifFmt, gifQ: S.gifQ, tgMode: S.tgMode, hasThumb: !!c.thumb } });
    await ClipDB.del([id]);
    return { ok: true, started: true };
  }
  if (/^https?:\/\//i.test(c.src || '')) { await chrome.tabs.create({ url: c.src }); return { ok: true, opened: true }; }
  return { ok: false, reason: 'no link was saved for this clip' };
}

// ================= sending to the chat you pasted into last =================
// Keep only a session-scoped digest. Navigation to a different conversation
// on the same host must invalidate the remembered target before sharing.
async function routeDigest(url) {
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(url));
  return b64(new Uint8Array(bytes));
}
async function noteChat(sender, priv, msg) {
  if (!sender.tab || !/^https?:/.test(sender.tab.url || '')) return;
  let host = ''; try { host = new URL(sender.tab.url).hostname; } catch (_) { return; }
  const url = sender.frameId ? sender.tab.url : senderUrl(sender, msg);
  const target = { tabId: sender.tab.id, frameId: sender.frameId || 0, documentId: sender.documentId,
    host, route: await routeDigest(url), at: Date.now() };
  await chrome.storage.session.set({ [priv ? 'lastChatPriv' : 'lastChat']: target }).catch(() => {});
}
async function chatFor(priv, notTabId) {
  const k = priv ? 'lastChatPriv' : 'lastChat';
  const o = (await chrome.storage.session.get(k).catch(() => ({})))[k];
  if (!o || o.tabId === notTabId) return null;
  let t = null; try { t = await chrome.tabs.get(o.tabId); } catch (_) { return null; }
  let host = ''; try { host = new URL(t.url).hostname; } catch (_) {}
  if (!t || !!t.incognito !== !!priv || host !== o.host || o.route !== await routeDigest(t.url)) return null;   // closed, or the tab went somewhere else
  return Object.assign({}, o, { windowId: t.windowId, name: chatName(o.host) });
}
async function sendToChatNow(ids, priv, notTabId) {
  const chat = await chatFor(priv, notTabId);
  if (!chat) return { ok: false, reason: 'no chat yet — paste once into a chat (Alt+V) and Reel Catcher remembers it' };
  const st = await state(), have = new Set(st.live.concat(st.favs).filter(c => canSee(c, priv)).map(c => c.id));
  ids = (ids || []).filter(id => have.has(id));
  if (!ids.length) return { ok: false, reason: 'that clip is gone (it may have expired)' };
  await chrome.storage.local.set({ selId: ids[ids.length - 1] });
  await chrome.windows.update(chat.windowId, { focused: true }).catch(() => {});
  await chrome.tabs.update(chat.tabId, { active: true }).catch(() => {});
  for (let i = 0; i < 15; i++) {                  // a tab that was asleep needs a moment
    const current = await chatFor(priv, notTabId);
    if (!current || current.tabId !== chat.tabId || current.route !== chat.route || current.documentId !== chat.documentId)
      return { ok: false, reason: 'The destination changed. Open the chat and paste again.' };
    const target = chat.documentId ? { documentId: chat.documentId } : { frameId: chat.frameId };
    const r = await chrome.tabs.sendMessage(chat.tabId, { type: 'paste', mode: 'paste', ids, fromPopup: true }, target).catch(() => null);
    if (r) return Object.assign({ sentTo: chat.name }, r);
    await new Promise(res => setTimeout(res, 400));
  }
  return { ok: false, reason: chat.name + ' did not answer — refresh that tab and try again' };
}
// the "To send" basket: clips put aside to paste together later (one message; Telegram makes an album)
async function basketOf(priv) {
  const { basket = [] } = await chrome.storage.local.get('basket');
  const st = await state(), have = new Map(st.live.concat(st.favs).map(c => [c.id, c]));
  const live = basket.filter(id => have.has(id));
  if (live.length !== basket.length) await chrome.storage.local.set({ basket: live });
  return live.filter(id => canSee(have.get(id), priv));
}
// a copy finished (or failed) in a tab you weren't looking at
const notes = new Map();                          // notification id -> { ids, tabId, windowId, priv, ok }
async function notifyDone(msg, sender) {
  const S = await settings();
  if (S.notifyDone === false || !sender.tab) return;
  const priv = isPriv(sender), nid = 'rc-' + rid();
  const c = msg.id ? await ClipDB.getMeta(msg.id) : null;
  const chat = msg.ok ? await chatFor(priv, sender.tab.id) : null;
  const plain = S.privacy || S.noMeta || priv || !c;      // no clip names on screen in these cases
  const opt = { type: 'basic', iconUrl: chrome.runtime.getURL('icons/icon128.png'), priority: 0,
    title: msg.ok ? 'Copied ✓' : 'Copy failed',
    message: msg.ok ? (plain ? 'Your clip is ready to paste.' : String(c.name || 'Clip').slice(0, 120)) : String(msg.reason || 'unknown error').slice(0, 160),
    contextMessage: msg.ok ? (chat ? 'Send it to ' + chat.name + ' — or press Alt+V in a chat' : 'Press Alt+V in a chat to paste it') : 'Click to go back to that tab',
    buttons: msg.ok && chat ? [{ title: '→ Send to ' + chat.name }] : [] };
  notes.set(nid, { ids: msg.id ? [msg.id] : [], tabId: sender.tab.id, windowId: sender.tab.windowId, priv, ok: !!msg.ok });
  await chrome.storage.session.set({ ['note:' + nid]: notes.get(nid) }).catch(() => {});
  chrome.notifications.create(nid, opt, () => void chrome.runtime.lastError);
  setTimeout(() => chrome.notifications.clear(nid, () => void chrome.runtime.lastError), 25000);
}
async function noteOf(nid) {
  if (notes.has(nid)) return notes.get(nid);
  const o = await chrome.storage.session.get('note:' + nid).catch(() => ({}));
  return o['note:' + nid] || null;
}
function forgetNote(nid) { notes.delete(nid); chrome.storage.session.remove('note:' + nid).catch(() => {}); chrome.notifications.clear(nid, () => void chrome.runtime.lastError); }
if (chrome.notifications) {
  chrome.notifications.onButtonClicked.addListener(async nid => {
    const n = await noteOf(nid); forgetNote(nid);
    if (n && n.ok) sendToChatNow(n.ids, n.priv, n.tabId).catch(() => {});
  });
  chrome.notifications.onClicked.addListener(async nid => {
    const n = await noteOf(nid); forgetNote(nid);
    if (!n) return;
    await chrome.windows.update(n.windowId, { focused: true }).catch(() => {});
    await chrome.tabs.update(n.tabId, { active: true }).catch(() => {});
  });
  chrome.notifications.onClosed.addListener(nid => { notes.delete(nid); chrome.storage.session.remove('note:' + nid).catch(() => {}); });
}

// ================= messages =================
function onMessage(msg, sender, send) {
  if (!msg || sender.id !== chrome.runtime.id || msg.target === 'offscreen') return;                       // for the offscreen page, not us
  (async () => {
    switch (msg.type) {
      case 'proc':
        if (sender.url !== chrome.runtime.getURL('offscreen.html')) return send({ ok: false });
        await onWorker(msg.data); return send({ ok: true });
      case 'putChunk': {
        let u = ups.get(msg.up); if (!u) { u = { parts: [], size: 0, t: 0 }; ups.set(msg.up, u); }
        const part = unb64(msg.data); u.parts.push({ off: msg.off || 0, part }); u.size += part.length; u.t = Date.now();
        if (u.size > MAX_FILE) { ups.delete(msg.up); return send({ ok: false, reason: 'file too large (limit ' + MAX_FILE / MB + ' MB)' }); }
        return send({ ok: true });
      }
      case 'process': {                          // a captured file → converted off the page → stored
        const inKey = 'in:' + msg.job;
        if (msg.stored) {                        // already in the work store (transfer frame, or a kept RedGifs download)
          const b = await ClipDB.workGet(inKey).catch(() => null);
          if (!b || !b.size) return send({ ok: false, retry: true, reason: 'the copied file did not arrive — try again' });
          if (b.size > MAX_FILE) { await ClipDB.workDel([inKey]); return send({ ok: false, reason: 'file too large (limit ' + MAX_FILE / MB + ' MB)' }); }
        } else {
          const u = ups.get(msg.up); ups.delete(msg.up);
          if (!u) return send({ ok: false, reason: 'upload lost — try again' });
          await ClipDB.workPut(inKey, new Blob(u.parts.sort((a, b) => a.off - b.off).map(x => x.part), { type: msg.mime || 'video/mp4' }));
        }
        await saveJob(msg.job, { tabId: sender.tab ? sender.tab.id : null, frameId: sender.frameId || 0, kind: 'process', meta: Object.assign({}, msg.meta, { incog: isPriv(sender) }) });
        await toWorker({ op: 'process', job: msg.job, inKey, outKey: 'out:' + msg.job, opts: msg.opts || {} });
        return send({ ok: true });
      }
      case 'makeGif': {                          // GIF from a stored clip (editor: a chosen part · page: "Copy as GIF" of a clip we have)
        const c = await ClipDB.getMeta(msg.id);
        if (c ? !canSee(c, isPriv(sender)) : !msg.inKey) return send({ ok: false, reason: 'that clip is gone (it may have expired)' });
        if (msg.reuse && c && c.key) {           // "paste as GIF": a GIF made from this clip before is used as it is
          const st = await state(), priv = isPriv(sender), g = st.live.concat(st.favs).find(x => x.key === c.key + '#gif' && canSee(x, priv));
          if (g) return send({ ok: true, existing: g.id, size: g.size });
        }
        const S = await settings(), o = msg.opts || { quality: S.tgMode ? 'tg' : S.gifQ };
        const fromPage = !!sender.tab && !String(sender.url || '').startsWith(chrome.runtime.getURL(''));   // the editor is a tab too
        const part = o.start !== undefined && !msg.whole;
        const fxOn = !!(o.fx && Object.keys(o.fx).length);   // clip studio effects: not "the GIF of this clip"
        const base = (c && c.name) || msg.name || 'Clip';
        await saveJob(msg.job, { tabId: fromPage ? sender.tab.id : null, frameId: sender.frameId || 0, kind: 'process', ext: !fromPage,
          meta: { name: base.replace(/ · GIF.*$/, '') + ' · GIF' + (part ? ' (' + (+o.start).toFixed(1) + '–' + (+o.end).toFixed(1) + ' s)' : ''),
            src: (c && c.src) || '', key: !part && !fxOn && c && c.key ? c.key + '#gif' : '', rg: '', incog: !!(c && c.incog) || isPriv(sender) } });
        await toWorker({ op: 'gif', job: msg.job, id: msg.id, inKey: msg.inKey || null, outKey: 'out:' + msg.job, opts: o });
        return send({ ok: true });
      }
      case 'cutVideo': {                         // editor: the chosen part as a video (MP4, with its sound)
        const c = await ClipDB.getMeta(msg.id);
        if (c ? !canSee(c, isPriv(sender)) : !msg.inKey) return send({ ok: false, reason: 'that clip is gone (it may have expired)' });
        const a = +msg.start, b = +msg.end;
        if (!(a >= 0) || !(b > a)) return send({ ok: false, reason: 'pick a part of the clip first' });
        const base = ((c && c.name) || msg.name || 'Clip').replace(/ · part \(.*$/, '');
        await saveJob(msg.job, { tabId: null, frameId: 0, kind: 'process', ext: true,
          meta: { name: base + ' · part (' + a.toFixed(1) + '–' + b.toFixed(1) + ' s)', src: (c && c.src) || '', key: '', rg: '', incog: !!(c && c.incog) || isPriv(sender) } });
        await toWorker({ op: 'cut', job: msg.job, id: msg.id, inKey: msg.inKey || null, outKey: 'out:' + msg.job, start: a, end: b, fx: msg.fx || null });
        return send({ ok: true });
      }
      case 'bridgeOpen': {                       // a page script asks for a one-time pass for its transfer frame
        if (!sender.tab) return send({ ok: false });
        const nonce = crypto.randomUUID();
        bridges.set(nonce, { tabId: sender.tab.id, t: Date.now() });
        return send({ ok: true, nonce });
      }
      case 'bridgeCheck': {                      // …and the frame (our own page, in that same tab) shows it once
        const b = bridges.get(msg.nonce); bridges.delete(msg.nonce);
        const ours = String(sender.url || '').split(/[?#]/)[0] === chrome.runtime.getURL('bridge.html');
        return send({ ok: !!(b && ours && sender.tab && sender.tab.id === b.tabId && Date.now() - b.t < 30000) });
      }
      case 'loadFull':                           // the small starter script asks for the full page script
        if (!sender.tab) return send({ ok: false, reason: 'no tab' });
        await chrome.scripting.executeScript({ target: { tabId: sender.tab.id, frameIds: [sender.frameId || 0] }, files: ['m3u8.js', 'mpd.js', 'content.js'] });
        return send({ ok: true });
      case 'poke': refresh(); return send({ ok: true });
      case 'checkUpdate': return send(await checkUpdate(true));
      case 'openEditor': {                       // the GIF maker, in a tab next to the one you're on
        let opener = sender.tab || null;
        if (!opener) [opener] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
        const q = new URLSearchParams({ id: msg.id });
        if (isFinite(msg.at)) q.set('at', String(Math.round(msg.at * 100) / 100));
        if (opener && opener.id >= 0 && /^https?:/.test(opener.url || '')) q.set('tab', String(opener.id));
        const t = await chrome.tabs.create(Object.assign({ url: chrome.runtime.getURL('editor.html?' + q) },
          opener && opener.id >= 0 ? { index: opener.index + 1, openerTabId: opener.id, windowId: opener.windowId } : {}));
        return send({ ok: true, tabId: t.id });
      }
      case 'grab': {                             // the extension downloads the file itself: the bytes never pass through the page
        const job = msg.job, tabId = sender.tab ? sender.tab.id : null, frameId = sender.frameId || 0;
        const prog = p => tabId !== null && tell(tabId, { type: 'jobProgress', job, text: '⬇ Downloading', p: p * 0.45, abs: true }, frameId);
        let got = null, why = '';
        for (const url of (msg.urls || []).slice(0, 3)) {
          if (!/^https?:/i.test(url)) continue;
          const d = await download(url, { job, onProgress: prog });
          if (d.reason === 'Cancelled' || dead.has(job)) return send({ ok: false, cancelled: true, reason: 'Cancelled' });
          if (d.ok && looksLikeVideo(d.head)) { got = d; break; }
          why = d.ok ? 'not a video file' : d.reason;
        }
        if (!got) return send({ ok: false, reason: why || 'nothing to download' });
        const inKey = 'in:' + job;
        await ClipDB.workPut(inKey, new Blob([got.blob], { type: got.head[0] === 0x1A ? 'video/webm' : 'video/mp4' }));
        await saveJob(job, { tabId, frameId, kind: 'process', meta: Object.assign({}, msg.meta, { incog: isPriv(sender) }) });
        await toWorker({ op: 'process', job, inKey, outKey: 'out:' + job, opts: msg.opts || {} });
        return send({ ok: true, size: got.size });
      }
      case 'warm':                               // a copy button just appeared: start the converter now, not on click
        if (Date.now() - lastWork > 20000) ensureOffscreen().then(() => toWorker({ op: 'ping', job: 'ping' })).catch(() => {});
        return send({ ok: true });
      case 'claimPaste': {                       // one paste per key press, from whichever frame gets there first
        const now = Date.now();
        for (const [k, t] of claims) if (now - t > 60000) claims.delete(k);
        const first = !claims.has(msg.token);
        if (first) claims.set(msg.token, now);
        return send({ first });
      }
      case 'keys': await checkKeys(); return send(await chrome.storage.local.get({ kbMissing: {} }));
      case 'findKey': return send(await serial(async () => {   // already copied? reuse it
        const st = await state(), priv = isPriv(sender), c = st.live.concat(st.favs).find(x => x.key && x.key === msg.key && canSee(x, priv));
        if (!c) return { found: false };
        const { ttlMin } = await settings();
        if (c.expires) { c.expires = ttlMin > 0 ? Date.now() + ttlMin * 60000 : null; await ClipDB.putMeta(c); }
        await chrome.storage.local.set({ selId: c.id });
        refresh();
        return { found: true, id: c.id, name: c.name, kind: c.kind, mime: c.mime, size: c.size };
      }));
      case 'cancelFit': {
        for (const task of fitting.values()) {
          const dest = task.listeners.get(msg.token);
          if (!dest || dest.tabId !== sender.tab?.id || dest.frameId !== (sender.frameId || 0)) continue;
          task.listeners.delete(msg.token);
          if (!task.listeners.size && jobs.has(task.job)) cancelJob(task.job);
        }
        return send({ ok: true });
      }
      case 'get': {                              // the clip to paste (optionally made Telegram-ready)
        const st = await state(), priv = isPriv(sender, msg);
        const id = msg.id || (await selectedId(st, priv));
        const c = st.live.concat(st.favs).find(x => x.id === id && canSee(x, priv));
        if (!c) return send({ clip: null });
        if (msg.metaOnly) return send({ clip: card(c) });
        if (c.converting) { await whenConverted(c, sender.tab && sender.tab.id, sender.frameId || 0); Object.assign(c, (await ClipDB.getMeta(id)) || {}); }
        let blob = await ClipDB.getData(id), fitted = '', ref = { store: 'data', key: id };
        if (!blob) return send({ clip: null });
        const tabId = sender.tab && sender.tab.id, frameId = sender.frameId || 0;
        const S2 = await settings();
        const exporting = msg.fit === 'export' && sender.url === chrome.runtime.getURL('downloads.html');
        const lim = exporting ? Math.min(24.99,Math.max(1,Number(msg.limit) || 24.99)) : msg.fit ? siteLimit(sender, S2) : 0;
        const fit = async mb => {
          const f = await fitCopy(c, mb, tabId, frameId, msg.token);
          blob = f.blob;
          fitted = mb ? 'size' : 'tg';
          ref = { store: 'work', key: f.key };
        };
        try {
          if (msg.fit === 'tg' && c.kind === 'gif' && (!/gif/.test(c.mime) || blob.size > TG_GIF_MAX)) await fit(0);
          if (lim && blob.size > uploadBytes(lim)) await fit(lim);
        } catch (e) {
          // Never silently substitute the oversized original after an error.
          return send({ clip: null, fitError: e.message });
        }
        if (exporting) return send({ref, limit:lim});
        const here = S2.warnResend !== false && !priv ? chatKey(senderUrl(sender, msg)) : '';
        const sentHere = here ? ((c.sent || []).find(x => x.k === here) || {}).at || 0 : 0;
        return send(Object.assign({ clip: card(c), fitted, limit: lim, mime: blob.type || c.mime, ref, sentHere }, offer(blob)));
      }
      case 'pasted': {                           // after a paste: "After pasting" rule, where it was sent, the last chat, the basket
        const priv = isPriv(sender), S = await settings(), how = afterPasteOf(S), ids = msg.ids || [msg.id];
        if (!priv && !S.noMeta && S.smartPrep) notePasteHost(sender).catch(() => {});
        noteChat(sender, priv, msg).catch(() => {});
        const k = !priv && !S.noMeta ? chatKey(senderUrl(sender, msg)) : '', name = chatName(pasteHost(sender));
        let removed = false, leavesIn = 0;
        await serial(async () => {
          for (const id of ids) {
            const c = await ClipDB.getMeta(id);
            if (!canSee(c, priv)) continue;
            if (!priv && !S.noMeta) {              // "Sent 2× · last to Telegram", and "already sent here"
              c.sentN = (c.sentN || 0) + 1; c.sentLast = { n: name, at: Date.now() };
              if (k) c.sent = [{ k, at: Date.now() }].concat((c.sent || []).filter(x => x.k !== k)).slice(0, 30);
            }
            if (how !== 'keep' && !c.fav && c.expires) {   // favourites and kept clips stay
              if (how === 'now') { c.deletedAt = Date.now(); removed = true; }
              else { c.expires = Math.min(c.expires, Date.now() + +how * 60000); leavesIn = Math.max(leavesIn, Math.max(1, Math.round((c.expires - Date.now()) / 60000))); }
            }
            await ClipDB.putMeta(c);
          }
          if (msg.basket) {
            const { basket = [] } = await chrome.storage.local.get('basket');
            await chrome.storage.local.set({ basket: basket.filter(id => !ids.includes(id)) });
          }
        });
        refresh(); bumpRev();
        return send({ ok: true, removed, leavesIn });
      }
      case 'lastChat': {
        const c = await chatFor(isPriv(sender, msg), sender.tab ? sender.tab.id : -1);
        return send(c ? { ok: true, name: c.name } : { ok: false });
      }
      case 'sendToChat': return send(await sendToChatNow(msg.ids || [msg.id], isPriv(sender, msg), sender.tab ? sender.tab.id : -1));
      case 'basket': return send(await serial(async () => {
        const priv = isPriv(sender, msg), { basket = [] } = await chrome.storage.local.get('basket');
        const ids = (msg.ids || []).filter(x => typeof x === 'string');
        let next = basket.slice();
        if (msg.op === 'add') next = next.filter(id => !ids.includes(id)).concat(ids);
        else if (msg.op === 'remove') next = next.filter(id => !ids.includes(id));
        else if (msg.op === 'toggle') for (const id of ids) next = next.includes(id) ? next.filter(x => x !== id) : next.concat(id);
        else if (msg.op === 'clear') next = [];
        await chrome.storage.local.set({ basket: next.slice(-20) });
        return { ok: true, basket: await basketOf(priv) };
      }));
      case 'jobTick':
        if (msg.end) ticks.delete(msg.job); else ticks.set(msg.job, { p: +msg.p || 0, at: Date.now() });
        paintBadge().catch(() => {});
        return send({ ok: true });
      case 'copyDone': notifyDone(msg, sender).catch(() => {}); return send({ ok: true });
      case 'pull': return send({ ok: true, data: await piece(msg.big, msg.off, msg.len || CHUNK) });
      case 'drop': bigs.delete(msg.big); return send({ ok: true });
      case 'list': {
        const st = await state(), priv = isPriv(sender, msg), sel = await selectedId(st, priv), { slots } = await settings();
        const see = c => canSee(c, priv), live = st.live.filter(see), favs = st.favs.filter(see);
        const bytes = live.concat(favs, st.trash.filter(see)).reduce((a, c) => a + (c.size || 0), 0);
        probeMissing(live.concat(favs));
        const S2 = await settings(), here = sender.tab && !priv && S2.warnResend !== false ? chatKey(senderUrl(sender, msg)) : '';
        return send({ clips: live.map(c => card(c, sel, here)), favs: favs.map(c => card(c, sel, here)), basket: await basketOf(priv),
          expired: st.expired.filter(see).map(c => card(c)), trash: st.trash.filter(see).map(c => c.id), max: slots,
          stats: { count: live.length + favs.length, bytes, priv: live.concat(favs).filter(c => c.incog).length }, private: priv, running: jobs.size });
      }
      case 'select': await chrome.storage.local.set({ selId: msg.id }); return send({ ok: true });
      case 'strips': {                           // Alt+G picker: the moving previews (kept out of 'list' to keep it small)
        const st = await state(), priv = isPriv(sender, msg), want = new Set(msg.ids || []), out = {};
        for (const c of st.live.concat(st.favs)) if (want.has(c.id) && c.strip && canSee(c, priv)) out[c.id] = { strip: c.strip, n: c.stripN };
        return send({ ok: true, strips: out });
      }
      case 'collection': case 'rename': case 'tags': case 'keep': case 'extend': case 'fav': case 'setKind': case 'discard': case 'undo':
        return send(await serial(async () => {
          const ids = msg.ids || [msg.id];
          const S = await settings(), ttl = S.ttlMin > 0 ? S.ttlMin * 60000 : null;
          for (const id of ids) {
            const c = await ClipDB.getMeta(id);
            if (!c || (sender.tab && !canSee(c, isPriv(sender)))) continue;
            if (msg.type === 'rename') c.name = String(msg.name || '').trim().slice(0, 80) || c.name;
            if (msg.type === 'collection') c.collection = String(msg.name || '').trim().slice(0,48);
            if (msg.type === 'tags') c.tags = String(msg.tags || '').slice(0, 120);
            if (msg.type === 'keep') c.expires = msg.on ? null : (ttl ? Date.now() + ttl : null);
            if (msg.type === 'extend' && c.expires) c.expires = Math.max(c.expires, Date.now()) + 60 * 60000;
            if (msg.type === 'fav') { c.fav = !!msg.on; c.expires = msg.on ? null : (ttl ? Date.now() + ttl : null); }
            if (msg.type === 'setKind') c.kind = msg.kind === 'gif' ? 'gif' : 'video';
            if (msg.type === 'discard') c.deletedAt = Date.now();
            if (msg.type === 'undo') delete c.deletedAt;
            await ClipDB.putMeta(c);
          }
          if (msg.type === 'setKind' || msg.type === 'undo' || (msg.type === 'fav' && !msg.on)) { await enforce('video', 0); await enforce('gif', 0); }
          refresh(); bumpRev();
          return { ok: true };
        }));
      case 'clear': return send(await serial(async () => {     // empties the Videos + GIFs lists (undo-able)
        const st = await state(), priv = isPriv(sender, msg), mine = st.live.filter(c => canSee(c, priv)), ids = mine.map(c => c.id);
        for (const c of mine) { c.deletedAt = Date.now(); await ClipDB.putMeta(c); }
        refresh();
        return { ok: true, ids };
      }));
      case 'wipeNow': await serial(wipeEverything); return send({ ok: true });
      case 'refetch': return send(await refetch(msg.id));
      case 'settingsChanged': return send(await serial(async () => {
        if ('ttlMin' in msg) await retime(msg.ttlMin);
        if ('slots' in msg) { await enforce('video', 0); await enforce('gif', 0); }
        if ('hookOff' in msg || 'workerCap' in msg) await ensureHook();
        if ('updateUrl' in msg) checkUpdate(true).catch(() => {});
        if ('actionOpens' in msg) await applyActionOpens();
        refresh();
        return { ok: true };
      }));
      case 'pasteActive': {                      // popup: paste a clip (or its link) into the page you're on
        if (msg.id) await chrome.storage.local.set({ selId: msg.id });
        const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
        if (!tab || !/^https?:/.test(tab.url || '')) return send({ ok: false, reason: 'open a chat page first' });
        const r = await chrome.tabs.sendMessage(tab.id, { type: 'paste', mode: msg.mode || 'paste', fromPopup: true, id: msg.id, ids: msg.ids, basket: !!msg.basket }, { frameId: 0 }).catch(() => null);
        return send(r || { ok: false, reason: 'this page can\'t be pasted into (refresh it if you just updated Reel Catcher)' });
      }
      case 'log': {                              // debug report: the last 20 copy attempts (+ running totals for diag.html)
        if (isPriv(sender)) return send({ ok: true });
        await serial(async () => {
          const { dbg, diag } = await chrome.storage.local.get({ dbg: [], diag: {} });
          const e = msg.entry || {};
          dbg.unshift(e); dbg.length = Math.min(dbg.length, 20);
          if (!e.incog) addDiag(diag, e);
          await chrome.storage.local.set({ dbg, diag });
        });
        return send({ ok: true });
      }
      case 'openDiag': chrome.tabs.create({ url: chrome.runtime.getURL('diag.html') }); return send({ ok: true });
      case 'captureTab': {                       // a frame from what's on screen (for videos a page won't let us read)
        if (!sender.tab) return send({ ok: false });
        // captureVisibleTab captures the currently active tab, even if focus moved.
        const active = async () => (await chrome.tabs.query({ active: true, windowId: sender.tab.windowId }))[0]?.id === sender.tab.id;
        if (!await active()) return send({ ok: false });
        const url = await chrome.tabs.captureVisibleTab(sender.tab.windowId, { format: 'png' });
        if (!await active()) return send({ ok: false });
        return send({ ok: true, url });
      }
      case 'fetchUrl': {
        if (!/^https?:/i.test(String(msg.url))) return send({ ok: false, reason: 'bad address' });
        const d = await download(msg.url, { range: msg.range, job: msg.job });
        if (!d.ok) return send({ ok: false, reason: d.reason });
        return send(d.size <= 4 * MB ? { ok: true, data: b64(new Uint8Array(await d.blob.arrayBuffer())), size: d.size } : Object.assign({ ok: true }, offer(d.blob)));
      }
      case 'abort': cancelJob(msg.job); ClipDB.workDel(['in:' + msg.job]).catch(() => {}); return send({ ok: true });
      case 'redgifs': {
        const id = await rgResolve(msg);
        let gif;
        try { gif = await rgInfo(id, msg.job); }
        catch (e) { if (msg.id && msg.url && e.gone) gif = await rgInfo(await rgResolve({ url: msg.url }), msg.job); else throw e; }
        return send(Object.assign(await rgDownload(gif, msg.job, msg.keep), { id: gif.id }));
      }
      case 'rgResolve': return send({ ok: true, id: await rgResolve(msg) });
      case 'rgDownload': return send(await rgDownload(msg.gif, msg.job, msg.keep));
      case 'loadLib':
        if (!sender.tab) return send({ ok: false, reason: 'no tab' });
        await chrome.scripting.executeScript({ target: { tabId: sender.tab.id, frameIds: [sender.frameId || 0] }, files: ['lib.js'] });
        return send({ ok: true });
      case 'toastTop': {
        if (!sender.tab) return send({ ok: false });
        try { const r = await chrome.tabs.sendMessage(sender.tab.id, { type: 'toast', text: msg.text, ms: msg.ms }, { frameId: 0 }); return send({ ok: !!(r && r.ok) }); }
        catch (_) { return send({ ok: false }); }
      }
      default: return send({ ok: false, reason: 'unknown request' });
    }
  })().catch(e => send({ ok: false, reason: String(e && e.message || e) }));
  return true;
}
chrome.runtime.onMessage.addListener(onMessage);
refresh();
setTimeout(resumeUpgrades, 3000);
