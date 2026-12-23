// ================= clip library =================
// A clip is live, a favourite (fav: no expiry, no slot), in the trash (deletedAt: undo for ~30 s) or
// expired (expiredAt: file gone, name + source link kept so it can be fetched again).
let lock = Promise.resolve();
// The queue holds completion only. A resolved library snapshot can include
// thousands of thumbnails, so never retain the result as the next lock.
function serial(fn) {
  const result = lock.then(fn);
  lock = result.then(() => {}, () => {});
  return result;
}

async function state() {
  const [all, prefs] = await Promise.all([ClipDB.allMeta(), settings()]);
  const now = Date.now(), { noMeta } = prefs;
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
  return { live: live.sort(byNew), favs: favs.sort(byNew), trash, expired, prefs };
}
const listClips = async () => (await state()).live;
// fitted copies made at paste time are cached as 'fit:<profile>:<clip id>' ('tg', or 'b' plus a byte limit)
const fitIdOf = k => /^fit:/.test(k) ? k.slice(k.lastIndexOf(':') + 1) : '';
async function dropFits(ids) {
  const s = new Set(ids), ks = (await ClipDB.workKeys()).filter(k => s.has(fitIdOf(k)));
  if (ks.length) await ClipDB.workDel(ks);
  for (const key of fitRecent.keys()) if (s.has(fitIdOf(key))) fitRecent.delete(key);
}
// private windows (Incognito): clips copied there carry incog: true — shown only in private windows, and deleted when
// the last private window closes. 'priv' = the asking page / popup is in a private window.
const canSee = (c, priv) => !!c && (priv || !c.incog);
const isPriv = (sender, msg) => sender && sender.tab ? !!sender.tab.incognito : !!(msg && msg.incog);
async function selectedId(st, priv) {
  const { selId } = await chrome.storage.local.get({ selId: null });
  const selected = c => c.id === selId && canSee(c, priv);
  if (st.live.some(selected) || st.favs.some(selected)) return selId;
  return st.live.find(c => canSee(c, priv))?.id || null;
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
const card = (c, sel, here) => ({ id: c.id, kind: c.kind || 'video', name: c.name, mime: c.mime, size: c.size, fmt: c.info || '',
  thumb: c.thumb || '', created: c.created, expires: c.expires, selected: c.id === sel, fav: !!c.fav, tags: c.tags || '', collection: c.collection || '',
  src: c.src || '', rg: c.rg || '', expiredAt: c.expiredAt || 0, converting: !!c.converting, incog: !!c.incog,
  dur: c.dur || 0, w: c.w || 0, h: c.h || 0, site: siteOf(c), strip: !!c.strip,
  sentN: c.sentN || 0, sentTo: (c.sentLast && c.sentLast.n) || '', sentHere: here ? ((c.sent || []).find(x => x.k === here) || {}).at || 0 : 0 });

// keep each list within its slot count; the oldest non-kept clips leave first (into "recently expired")
async function enforce(kind, room) {
  const { live, prefs } = await state();
  const list = live.filter(c => (c.kind || 'video') === kind);
  const excess = list.length + room - prefs.slots;
  if (excess <= 0) return true;
  // state() already sorts newest first. Select the oldest unpinned entries in one pass.
  const out = list.reverse().filter(c => c.expires).slice(0, excess);
  if (!out.length) return false;
  const ids = out.map(c => c.id);
  if (prefs.noMeta) await ClipDB.del(ids);
  else {
    const now = Date.now();
    for (const c of out) c.expiredAt = now;
    await ClipDB.expire(out);
  }
  await dropFits(ids);
  return out.length === excess;
}
async function retime(ttlMin) {
  const clips = (await listClips()).filter(c => c.expires);
  for (const c of clips) c.expires = ttlMin > 0 ? c.created + ttlMin * 60000 : null;
  if (clips.length) await ClipDB.putMany(clips);
}
async function wipe(includingKept) {             // "delete when the browser closes" (kept + favourites stay)
  const st = await state();
  const ids = st.live.filter(c => includingKept || c.expires).map(c => c.id).concat(st.trash.map(c => c.id), st.expired.map(c => c.id));
  await ClipDB.del(ids);
}
async function wipeEverything() {                // "Wipe now" / boss key: nothing left at all
  for (const id of jobCtl.keys()) abortJob(id);
  for (const id of jobs.keys()) { cancelJob(id); forgetJob(id); }
  bigs.clear(); ups.clear(); bridges.clear(); ticks.clear(); fitRecent.clear();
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
    const set = { clipKeysPriv: [] };
    if (keep.length !== dbg.length) set.dbg = keep;
    if (ids.includes(selId)) set.selId = null;
    if (ids.length) set.basket = basket.filter(id => !ids.includes(id));
    await chrome.storage.local.set(set);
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
      const st = await serial(state), now = Date.now();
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


// Keep only reproducible output in the cache. Never apply a cache budget to originals.
// Recency is ephemeral: after a restart, prefer the newest source clips.
const fitRecent = new Map();
function touchFit(key) {
  fitRecent.delete(key);
  fitRecent.set(key, Date.now());
  if (fitRecent.size > 256) fitRecent.delete(fitRecent.keys().next().value);
}
function staleWork(keys, clips, startup, active) {
  const created = new Map(clips.map(c => [c.id, c.created || 0]));
  const stale = [], candidates = [];
  for (const key of keys) {
    if (active.has(key)) continue;
    const id = fitIdOf(key);
    if (!id) {
      // In/out blobs may have just arrived via the transfer frame. Only reclaim
      // on a cold start when no worker or transfer can own them.
      if (startup) stale.push(key);
      continue;
    }
    if (!created.has(id) || !ClipDB.fitKey.test(key)) {
      stale.push(key);
      continue;
    }
    const used = fitRecent.get(key);
    if (used && Date.now() - used < 60000) continue;
    candidates.push({ key, id, at: used || created.get(id) });
  }
  candidates.sort((a, b) => b.at - a.at);
  const counts = new Map();
  let count = 0;
  for (const {key, id} of candidates) {
    const n = counts.get(id) || 0;
    if (n >= 4 || count >= 48) stale.push(key);
    else { counts.set(id, n + 1); count++; }
  }
  return stale;
}
async function cleanWork(startup = false) {
  const keys = await ClipDB.workKeys();
  if (!keys.length) return;
  const st = await state();
  const active = new Set(fitting.keys());
  const cold = startup && !jobs.size && !ups.size && !bridges.size && !jobCtl.size;
  const stale = staleWork(keys, st.live.concat(st.favs), cold, active);
  if (stale.length) {
    await ClipDB.workDel(stale);
    for (const key of stale) fitRecent.delete(key);
  }
}
