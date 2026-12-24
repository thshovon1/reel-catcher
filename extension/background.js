// Reel Catcher — background service worker
// clip library · auto-delete · undo · shortcuts · downloads (chunked, cancellable) · conversions (offscreen) · RedGifs
const BUILD = '5.0.1';
importScripts('idb.js', 'formats.js', 'library.js', 'transfers.js', 'sharing.js', 'variants.js', 'library-ops.js');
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

// ================= lifecycle =================
function setupMenus() {
  chrome.contextMenus.removeAll(() => {
    chrome.contextMenus.create({ id: 'copyMedia', title: 'Reel Catcher: copy this video / GIF', contexts: ['video', 'image', 'audio'] });
    chrome.contextMenus.create({ id: 'copyMp4', title: 'Reel Catcher: save as MP4', contexts: ['video', 'image'] });
    chrome.contextMenus.create({ id: 'copyGif', title: 'Reel Catcher: save as GIF', contexts: ['video', 'image'] });
    chrome.contextMenus.create({ id: 'copyBoth', title: 'Reel Catcher: capture both (MP4 + GIF)', contexts: ['video', 'image'] });
    chrome.contextMenus.create({ id: 'makeGif', title: 'Reel Catcher: make a GIF from part of this video…', contexts: ['video'] });
    chrome.contextMenus.create({ id: 'copyFrame', title: 'Reel Catcher: copy this frame as a picture', contexts: ['video'] });
    chrome.contextMenus.create({ id: 'grabLink', title: 'Reel Catcher: copy GIF from this RedGifs link', contexts: ['link'],
      targetUrlPatterns: ['*://*.redgifs.com/*', '*://redgifs.com/*', '*://*.gifdeliverynetwork.com/*'] });
    chrome.contextMenus.create({ id: 'paste', title: 'Reel Catcher: paste selected clip here', contexts: ['editable', 'page', 'frame'] });
    chrome.contextMenus.create({ id: 'pasteGif', title: 'Reel Catcher: paste as a GIF', contexts: ['editable'] });
    chrome.contextMenus.create({ id: 'pasteMp4', title: 'Reel Catcher: paste as an MP4', contexts: ['editable'] });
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
    for (const c of cmds) if (/^(paste-video|drop-video|copy-hovered|wipe-all)$/.test(c.name || '')) miss[c.name] = !c.shortcut;   // open-panel has no key until you give it one
    await chrome.storage.local.set({ kbMissing: miss });
  } catch (_) {}
}
checkKeys();
chrome.runtime.onInstalled.addListener(d => {
  settings().then(s => {
    if (!s.smartPrep || s.noMeta) return chrome.storage.local.remove('pasteHosts');
  }).catch(() => {});
  if (d && d.reason === 'update' && d.previousVersion !== chrome.runtime.getManifest().version)
    chrome.storage.local.set({ newsFor: chrome.runtime.getManifest().version }).catch(() => {});   // popup: "What's new" line
  if (d && (d.reason === 'update' || d.reason === 'install')) migrate(d.previousVersion).catch(e => console.warn('[Reel Catcher] Upgrade will continue at the next start', e.name));
  setup(); setupMenus(); startupCleanup(false); ensureHook().then(adoptOpenTabs);
});
async function startupCleanup(browserStarted) {
  let wiped = true;                               // unless we know better, look at the library again afterwards
  try {
    wiped = !!(browserStarted && (await settings()).wipeOnClose);
    if (wiped) await serial(() => wipe(false));
    await purgePrivate();
    await serial(() => cleanWork(true));
  } catch (e) { console.warn('[Reel Catcher] Storage cleanup deferred', e.name); wiped = true; }
  if (wiped) refresh();                           // otherwise the refresh at the end of this file is enough: each one reads the whole library
}
// Not every way of updating fires onInstalled (a replaced folder, an update while the browser was closed): look at the journal too.
chrome.storage.local.get(['rcMigration', 'healed']).then(r => {
  if (r.healed && r.healed.v === chrome.runtime.getManifest().version && parseInt(r.healed.from) < 5) return migrate(r.healed.from);   // 4.0 ran in this profile until a moment ago
  if (!r.rcMigration || r.rcMigration.state === 'running' || (r.rcMigration.state === 'done' && !r.rcMigration.carried)) return migrate(); }).catch(() => {});
chrome.runtime.onStartup.addListener(() => { migrate().catch(() => {}); setup(); startupCleanup(true); });
chrome.alarms.onAlarm.addListener(a => {
  if (a.name === 'update') { checkUpdate(false).catch(() => {}); return; }
  if (a.name !== 'purge') return;
  refresh(); sweep();
  // Wall clock survives service-worker suspension between alarms.
  if (Math.floor(a.scheduledTime / 60000) % 10 === 0) serial(() => cleanWork()).catch(() => {});
  restored.then(() => { if (!jobs.size && Date.now() - lastWork > 5 * 60000) chrome.offscreen.closeDocument().catch(() => {}); });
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
const FORM_MENU = { copyGif: 'gif', copyMp4: 'mp4', copyBoth: 'both' }, PASTE_MENU = { pasteGif: 'gif', pasteMp4: 'mp4' };
chrome.contextMenus.onClicked.addListener((info, tab) => {
  if (info.menuItemId === 'openPanel') return openPanel(tab);
  if (!tab || tab.id < 0) return;
  const frameId = info.frameId || 0;
  if (info.menuItemId === 'grabLink') tell(tab.id, { type: 'grabLink', url: info.linkUrl }, frameId);
  else if (info.menuItemId === 'copyMedia') tell(tab.id, { type: 'copyAt', srcUrl: info.srcUrl || '' }, frameId);
  else if (FORM_MENU[info.menuItemId]) tell(tab.id, { type: 'copyAt', srcUrl: info.srcUrl || '', form: FORM_MENU[info.menuItemId] }, frameId);
  else if (PASTE_MENU[info.menuItemId]) tell(tab.id, { type: 'paste', mode: 'paste', form: PASTE_MENU[info.menuItemId], fromMenu: true }, frameId);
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
  else if (/^capture-/.test(cmd)) tell(tab.id, { type: 'copyHover', form: cmd.slice(8) });
  else if (/^paste-(gif|mp4)$/.test(cmd)) tell(tab.id, { type: 'paste', mode: 'paste', form: cmd.slice(6), token: rid() });
  else tell(tab.id, { type: 'paste', mode: cmd === 'drop-video' ? 'drop' : 'paste', token: rid() });
});

// ================= conversions (offscreen document → worker; never on the website's page) =================
const jobs = new Map();        // job -> { tabId, frameId, meta, kind: 'process' | 'fit' | 'upgrade', resolve? }
const claims = new Map();      // paste key-press token -> time
let lastWork = Date.now(), workSaved = 0, offP = null;
const working = () => { lastWork = Date.now(); if (lastWork - workSaved > 20000) { workSaved = lastWork; chrome.storage.session.set({ lastWork }).catch(() => {}); } };
async function ensureOffscreen() {
  if (chrome.offscreen.hasDocument && await chrome.offscreen.hasDocument()) return;
  if (!offP) offP = chrome.offscreen.createDocument({ url: 'offscreen.html', reasons: ['WORKERS', 'BLOBS'],
    justification: 'Convert copied clips (video → GIF/MP4) without slowing down web pages' })
    .catch(e => { if (!/single offscreen|already/i.test(e.message)) throw e; })
    .finally(() => { offP = null; });
  await offP;
}
async function toWorker(payload) {
  try { await dispatchWorker(payload); }
  catch (error) {
    // Failed dispatch will never receive a worker reply.
    if (payload.op !== 'cancel' && jobs.has(payload.job)) {
      forgetJob(payload.job);
      if (payload.inKey) await ClipDB.workDel([payload.inKey]).catch(() => {});
    }
    throw error;
  }
}
async function dispatchWorker(payload) {
  working();
  if (payload.op !== 'cancel') { payload.workers = await workerCount(); if (payload.op !== 'upgrade') payload.urgent ??= true; }
  await ensureOffscreen();
  for (let i = 0; i < 20; i++) {                 // the page may need a moment to start listening
    try { const r = await chrome.runtime.sendMessage({ target: 'offscreen', payload }); if (r && r.ok) return; } catch (_) {}
    await new Promise(r => setTimeout(r, 100));
  }
  throw new Error('the converter did not start');
}
async function saveJob(job, j) {
  jobs.set(job, j);
  try { await chrome.storage.session.set({ ['job:' + job]: { tabId: j.tabId, frameId: j.frameId, meta: j.meta, kind: j.kind, ext: !!j.ext, full: j.full, first: j.first } }); } catch (_) {}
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
  if (blob.size > MAX_FILE) return { ok: false, reason: 'file too large (limit ' + Math.floor(MAX_FILE / 1e6) + ' MB)' };
  return serial(async () => {
    if (dead.has(r.job)) return { ok: false, cancelled: true, reason: 'Cancelled' };
    if (j.meta?.incog && !(await anyPrivateWindow())) return { ok: false, reason: 'private window closed' };
    const S = await settings(), kind = r.kind === 'gif' ? 'gif' : 'video', m = j.meta || {};
    let root = m.parent ? await ClipDB.getMeta(m.parent) : null;
    if (m.parent && !m.join && (!root || root.deletedAt)) return { ok: false, cancelled: true, reason: 'The clip was deleted' };   // never bring back something you removed
    if (root && (root.deletedAt || root.expiredAt)) root = null;                    // it expired meanwhile: this file stands on its own
    if (root && root.parent) root = await ClipDB.getMeta(root.parent) || root;
    if (!root && m.join && m.key) {                 // another file of a source that is already here
      const live = (await ClipDB.allMeta()).filter(c => !c.deletedAt && !c.expiredAt && !!c.incog === !!m.incog), hit = live.find(c => c.key && baseKey(c.key) === baseKey(m.key));
      if (hit) root = familyOf(live, hit.id)[0];
    }
    if (!root && !(await enforce(kind, 1))) return { ok: false, reason: 'All ' + (kind === 'gif' ? 'GIF' : 'video') + ' slots hold kept clips — delete one or raise the slot count' };
    const id = 'c' + rid();
    await ClipDB.put({ id, kind, mime: blob.type || r.mime, size: blob.size, info: (r.info || '') + (m.infoSuffix || ''), created: Date.now(),
      converting: r.upgrade ? Date.now() : 0,
      name: S.noMeta ? 'Clip' : String(m.name || 'Clip').slice(0, 80),
      thumb: S.noMeta ? '' : (m.thumb || r.thumb || ''), src: S.noMeta || !/^https?:\/\//i.test(m.src || '') ? '' : String(m.src).slice(0, 2000),   // a web link only (a page can't plant javascript:)
      key: (kind === 'video' && m.keyVideo !== undefined ? m.keyVideo : m.key) || '', rg: S.noMeta ? '' : (m.rg || ''),
      incog: !!m.incog || undefined, native: m.native || undefined, w: r.w || 0, h: r.h || 0, dur: r.dur || 0,
      parent: root ? root.id : undefined, vk: m.vk || undefined, edit: m.edit || undefined, fav: root && root.fav || undefined,
      expires: root ? root.expires : S.ttlMin > 0 ? Date.now() + S.ttlMin * 60000 : null }, blob);
    if (root && !m.quiet && (!m.incog || root.incog)) { root.last = id; await ClipDB.putMeta(root); }
    if (!m.quiet) await chrome.storage.local.set({ selId: id });
    if (r.upgrade) setTimeout(() => upgrade(id).catch(() => {}), 0);
    else { setTimeout(() => prepareFits(id), 0); probeMissing([{ id }]); }
    return { ok: true, id };
  });
}

// ---- length and picture size of stored clips (badges in the popup and the Alt+G picker), measured off the page ----
const probed = new Set(), PROBE_V = 2;            // 2: also the moving preview strip for the Alt+G picker
let probeQ = Promise.resolve(), revT = 0;
const bumpRev = () => { counting = null; clearTimeout(revT); revT = setTimeout(() => chrome.storage.local.set({ libRev: Date.now() }).catch(() => {}), 150); };
function probeMissing(list) {
  for (const c of list) {
    if (c.probed >= PROBE_V || c.converting || c.expiredAt || probed.has(c.id)) continue;
    probed.add(c.id);
    probeQ = probeQ.then(() => probeClip(c.id)).catch(() => {}).finally(() => probed.delete(c.id));
  }
}
async function probeClip(id) {
  working();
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
    const st = await serial(() => state(true));
    const interrupted = st.live.concat(st.favs).filter(c => c.converting && !upgrades.has(c.id));
    if (!interrupted.length) return;
    const keys = interrupted.map(c => 'job:up-' + c.id);
    const session = await chrome.storage.session.get(keys);
    // Session records can outlive a crashed offscreen renderer.
    const running = !chrome.offscreen.hasDocument || await chrome.offscreen.hasDocument();
    for (const c of interrupted) {
      if (running && session['job:up-' + c.id]) continue;
      if (!upgrades.has(c.id)) await upgrade(c.id);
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
  working(); await restored;
  if (m.type === 'measure') { asking.get(m.job)?.(m); return; }
  const j = await loadJob(m.job);
  if (j && j.kind === 'variant') return variantMessage(j, m);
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

importScripts("fitting.js");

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
async function rgFile(gif, job, incog) {
  const u = gif.urls || {}, { rgLinkQ } = await settings();
  const tries = (rgLinkQ === 'hd' ? [[u.hd, 'HD'], [u.sd, 'SD']] : [[u.sd, 'SD'], [u.hd, 'HD']]).concat([[u.vthumbnail, 'small']]).filter(x => x[0]);
  if (!tries.length) throw new Error('RedGifs has no video file for this post');
  let got = null, quality = '', why = '';
  for (const [src, q] of tries) {
    const d = await download(src, { job, incog });
    if (d.reason === 'Cancelled') throw new Error('Cancelled');
    if (d.ok && d.size > 1000) { got = d.blob; quality = q; break; }
    why = (why ? why + '; ' : '') + q + ': ' + (d.reason || 'empty file');
  }
  if (!got) throw new Error('could not download the RedGifs file (' + why + ')');
  let poster = '';
  const p = u.poster || u.thumbnail;
  if (p) { const d = await download(p, { limit: 3 * MB, timeout: 15000, job, incog }); if (d.ok) poster = b64(new Uint8Array(await d.blob.arrayBuffer())); }
  const tags = Array.isArray(gif.tags) ? gif.tags.slice(0, 3).join(', ') : '';
  const title = (gif.description && String(gif.description).trim()) || [gif.userName, tags].filter(Boolean).join(' – ') || ('RedGifs ' + gif.id);
  return { got, poster, quality, hdWhy: why, title: title.slice(0, 70), duration: +gif.duration || NaN, id: gif.id };
}
// keep: the file stays inside the extension (ready for the converter) instead of travelling to the page and back
async function rgDownload(gif, job, keep, incog) {
  const f = await rgFile(gif, job, incog);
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
    const f = await rgFile(await rgInfo(c.rg, job), job, !!c.incog);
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

// ================= messages =================
function onMessage(msg, sender, send) {
  if (!msg || sender.id !== chrome.runtime.id || msg.target === 'offscreen') return;                       // for the offscreen page, not us
  (async () => {
    switch (msg.type) {
      case 'proc':
        if (sender.url !== chrome.runtime.getURL('offscreen.html')) return send({ ok: false });
        await onWorker(msg.data); return send({ ok: true });
      case 'putChunk':
        acceptChunk(msg, sender);
        return send({ ok: true });
      case 'process': {                          // a captured file → converted off the page → stored
        const inKey = 'in:' + msg.job;
        if (msg.stored) {                        // already in the work store (transfer frame, or a kept RedGifs download)
          const b = await ClipDB.workGet(inKey).catch(() => null);
          if (!b || !b.size) return send({ ok: false, retry: true, reason: 'the copied file did not arrive — try again' });
          if (b.size > MAX_FILE) { await ClipDB.workDel([inKey]); return send({ ok: false, reason: 'file too large (limit ' + Math.floor(MAX_FILE / 1e6) + ' MB)' }); }
        } else {
          await ClipDB.workPut(inKey, takeUpload(msg, sender));
        }
        await saveJob(msg.job, { tabId: sender.tab ? sender.tab.id : null, frameId: sender.frameId || 0, kind: 'process', meta: Object.assign({}, msg.meta, { incog: isPriv(sender) }) });
        await toWorker({ op: 'process', job: msg.job, inKey, outKey: 'out:' + msg.job, opts: msg.opts || {} });
        return send({ ok: true });
      }
      case 'makeGif': {                          // GIF from a stored clip (editor: a chosen part · page: "Copy as GIF" of a clip we have)
        const c = await ClipDB.getMeta(msg.id);
        if (c ? !canSee(c, isPriv(sender)) : !msg.inKey) return send({ ok: false, reason: 'that clip is gone (it may have expired)' });
        if (msg.reuse && c && c.key) {           // "paste as GIF": a GIF made from this clip before is used as it is
          const st = await serial(state), priv = isPriv(sender), g = st.live.concat(st.favs).find(x => x.key === c.key + '#gif' && canSee(x, priv));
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
        const nonce = issueBridge(sender.tab.id);
        return send({ ok: true, nonce });
      }
      case 'bridgeCheck': {                      // …and the frame (our own page, in that same tab) shows it once
        const b = bridges.get(msg.nonce); bridges.delete(msg.nonce);
        const ours = String(sender.url || '').split(/[?#]/)[0] === chrome.runtime.getURL('bridge.html');
        return send({ ok: !!(b && ours && sender.tab && sender.tab.id === b.tabId && Date.now() - b.t < 30000) });
      }
      case 'loadFull':                           // the small starter script asks for the full page script
        if (!sender.tab) return send({ ok: false, reason: 'no tab' });
        await chrome.scripting.executeScript({ target: { tabId: sender.tab.id, frameIds: [sender.frameId || 0] }, files: ['formats.js', 'm3u8.js', 'mpd.js', 'filenames.js', 'zipstore.js', 'capture.js', 'dock.js', 'place.js', 'content.js'] });
        return send({ ok: true });
      case 'version': return send({ v: BUILD });                // the version of this script, not of the folder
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
        grabbing.add(job); try {
        const prog = (p, t) => tabId !== null && tell(tabId, { type: 'jobProgress', job, text: '⬇ Downloading' + (t ? rateText(t) : ''), p: p * 0.45, abs: true }, frameId);
        let got = null, why = '';
        for (const url of (msg.urls || []).slice(0, 3)) {
          if (!/^https?:/i.test(url)) continue;
          const d = await download(url, { job, incog: isPriv(sender), onProgress: prog });
          if (d.reason === 'Cancelled' || dead.has(job)) return send({ ok: false, cancelled: true, reason: 'Cancelled' });
          if (d.ok && looksLikeVideo(d.head)) { got = d; break; }
          why = d.ok ? 'not a video file' : d.reason;
        }
        if (!got) return send({ ok: false, reason: why || 'nothing to download' });
        const inKey = 'in:' + job;
        await ClipDB.workPut(inKey, new Blob([got.blob], { type: got.head[0] === 0x1A ? 'video/webm' : 'video/mp4' }));
        await saveJob(job, { tabId, frameId, kind: 'process', meta: Object.assign({}, msg.meta, { incog: isPriv(sender) }, got.partial && { infoSuffix: (msg.meta?.infoSuffix || '') + ' · incomplete: the site sent only part of it' }) });
        await toWorker({ op: 'process', job, inKey, outKey: 'out:' + job, opts: msg.opts || {} });
        return send({ ok: true, size: got.size });
        } finally { grabbing.delete(job); }
      }
      case 'warm':                               // a copy button just appeared: start the converter now, not on click
        if (Date.now() - lastWork > 20000) ensureOffscreen().then(() => toWorker({ op: 'ping', job: 'ping' })).catch(() => {});
        return send({ ok: true });
      case 'claimPaste': {                       // one paste per key press, from whichever frame gets there first
        const now = Date.now();
        for (const [k, t] of claims) if (now - t > 60000) claims.delete(k);
        const first = !claims.has(msg.token);
        if (first) {
          if (claims.size >= 256) claims.delete(claims.keys().next().value);
          claims.set(msg.token, now);
        }
        return send({ first });
      }
      case 'keys': await checkKeys(); return send(await chrome.storage.local.get({ kbMissing: {} }));
      case 'findKey': if (msg.form) return send(await serial(() => findForm(msg.key, msg.form, isPriv(sender)))); return send(await serial(async () => {   // already copied? reuse it
        const st = await state(), priv = isPriv(sender), c = st.live.concat(st.favs).find(x => x.key && x.key === msg.key && canSee(x, priv));
        if (!c) return { found: false };
        const { ttlMin } = await settings();
        if (c.expires && (!priv || c.incog)) { c.expires = ttlMin > 0 ? Date.now() + ttlMin * 60000 : null; await ClipDB.putMeta(c); }
        await chrome.storage.local.set({ selId: c.id });
        refresh();
        return { found: true, id: c.id, name: c.name, kind: c.kind, mime: c.mime, size: c.size };
      }));
      case 'cancelFit': {
        pasteCtl.get(msg.token)?.abort();
        for (const task of fitting.values()) {
          const dest = task.listeners.get(msg.token);
          if (!dest || dest.tabId !== sender.tab?.id || dest.frameId !== (sender.frameId || 0)) continue;
          task.listeners.delete(msg.token);
          if (!task.listeners.size && jobs.has(task.job)) cancelJob(task.job);
        }
        return send({ ok: true });
      }
      case 'get': {                              // the clip to paste (optionally made Telegram-ready)
        const st = await serial(state), priv = isPriv(sender, msg);
        const id = msg.id || (await selectedId(st, priv));
        const c = st.live.concat(st.favs).find(x => x.id === id && canSee(x, priv));
        if (!c) return send({ clip: null });
        if (msg.metaOnly) return send({ clip: card(c) });
        if (c.converting) { await whenConverted(c, sender.tab && sender.tab.id, sender.frameId || 0); Object.assign(c, (await ClipDB.getMeta(id)) || {}); }
        let blob = await ClipDB.getData(id), fitted = '', ref = { store: 'data', key: id };
        if (!blob) return send({ clip: null });
        const tabId = sender.tab && sender.tab.id, frameId = sender.frameId || 0;
        const S2 = st.prefs;
        const exporting = msg.fit === 'export' && sender.url === chrome.runtime.getURL('downloads.html');
        let lim = exporting ? Math.min(24.99,Math.max(1,Number(msg.limit) || 24.99)) : msg.fit ? siteLimit(sender, S2) : 0;
        if (msg.fit && !exporting && +msg.maxMB >= 0.1) lim = lim ? Math.min(lim, +msg.maxMB) : +msg.maxMB;
        const want = msg.fit && !exporting ? pasteWant(msg, S2, sender) : 'original';
        let comparison = "";
        const pasteReady = async () => {            // the asked format, from the files this clip has or a new one
          const v = await pasteVariant(c, want, lim, priv, msg.token, m => tabId != null && tell(tabId, { type: 'jobProgress', job: m.job, text: m.text, p: m.p, token: msg.token }, frameId));
          if (v.cancelled) throw new Error('Cancelled'); if (!v.ok) throw new Error(v.reason || 'conversion failed');
          const made = await ClipDB.getMeta(v.id), data = made && await ClipDB.getData(v.id); if (!data) return false;
          if (v.id !== c.id) comparison = F.size(blob.size) + ' → ' + F.size(data.size);
          blob = data; ref = { store: 'data', key: v.id }; for (const k in c) delete c[k]; Object.assign(c, made); if (want === 'loop') c.kind = 'gif'; return true;
        };
        const fit = async mb => {
          const f = await fitCopy(c, mb, S2, tabId, frameId, msg.token);
          if (f.unchanged) return;
          comparison = (blob.size / 1e6).toFixed(2) + ' → ' + (f.blob.size / 1e6).toFixed(2) + ' MB' + (f.note ? ' · ' + f.note : '');
          blob = f.blob;
          fitted = mb ? 'size' : 'tg';
          ref = { store: 'work', key: f.key };
        };
        if (exporting && msg.compat) { try { const f = await compatCopy(c, msg.token, msg.compat === 'full' ? 'full' : 'least'); return send({ ref: { store: 'work', key: f.key }, comparison: f.info }); } catch (e) { return send({ clip: null, fitError: e.message }); } }
        try {
          if (want !== 'original' && !(await pasteReady(c, want, lim, blob))) return send({ clip: null, fitError: 'Could not prepare the ' + want + ' version' });
          if (msg.fit === 'tg' && !/^(mp4|muted)$/.test(want) && c.kind === 'gif' && (!/gif/.test(c.mime) || blob.size > TG_GIF_MAX)) await fit(0);
          const inspect = !fitted && S2.smartRepair && /^video\//.test(blob.type || c.mime);
          if (lim && (blob.size > uploadBytes(lim) || inspect)) await fit(lim);
        } catch (e) {
          // Never silently substitute the oversized original after an error.
          return send({ clip: null, fitError: e.message });
        }
        if (exporting) return send({ref, comparison, limit:lim});
        const here = S2.warnResend !== false && !priv ? chatKey(senderUrl(sender, msg)) : '';
        const sentHere = here ? ((c.sent || []).find(x => x.k === here) || {}).at || 0 : 0;
        return send(Object.assign({ clip: card(c), fitted, form: want, comparison, limit: lim, mime: blob.type || c.mime, ref, sentHere }, offer(blob)));
      }
      case 'pastePlan': {
        const st = await serial(state), priv = isPriv(sender, msg), all = st.live.concat(st.favs), S = st.prefs, ids = msg.ids && msg.ids[0] ? msg.ids : [await selectedId(st, priv)];
        let lim = siteLimit(sender, S); if (+msg.maxMB >= 0.1) lim = lim ? Math.min(lim, +msg.maxMB) : +msg.maxMB;
        const want = pasteWant(msg, S, sender), items = [];
        for (const id of ids.slice(0, 10)) {
          const c = all.find(x => x.id === id && canSee(x, priv)); if (!c) { items.push({ id, missing: true }); continue; }
          const from = F.formOf(c), to = want === 'gif' ? 'gif' : want === 'original' ? from : 'mp4', over = !!lim && c.size > uploadBytes(lim), convert = over || (want !== 'original' && !(to === from && want !== 'muted' && want !== 'loop'));
          const x = { id, name: S.noMeta || S.privacy ? '' : c.name, bytes: c.size, limit: lim, over, convert, from: from.toUpperCase(), to: to.toUpperCase(), estimate: 0, audio: to === 'gif' || want === 'muted' || want === 'loop' ? 'no sound' : from === 'gif' ? 'no sound' : 'sound kept if present' };
          if (convert && msg.estimate && ids.length === 1) { const m = await measureClip({ id, form: to }, priv).catch(() => null); if (m && m.ok && m.r) x.estimate = lim ? Math.min(m.r.bytes, uploadBytes(lim)) : m.r.bytes; }
          items.push(x);
        }
        return send({ ok: true, want, limit: lim, items });
      }
      case 'pasted': {                           // after a paste: "After pasting" rule, where it was sent, the last chat, the basket
        const priv = isPriv(sender), S = await settings(), how = afterPasteOf(S), ids = msg.ids || [msg.id];
        if (!priv && !S.noMeta && S.smartPrep) notePasteHost(sender).catch(() => {});
        noteChat(sender, priv, msg).catch(() => {});
        const k = !priv && !S.noMeta ? chatKey(senderUrl(sender, msg)) : '', name = chatName(pasteHost(sender));
        let removed = false, leavesIn = 0;
        await serial(async () => {
          const all = await ClipDB.allMeta(), given = new Set(ids);
          for (const c of withKin(all, ids)) {
            if (!canSee(c, priv)) continue;
            if (!priv && !S.noMeta && (given.has(c.id) || !c.parent)) {              // "Sent 2× · last to Telegram", and "already sent here"
              c.sentN = (c.sentN || 0) + 1; c.sentLast = { n: name, at: Date.now() };
              if (k) c.sent = [{ k, at: Date.now() }].concat((c.sent || []).filter(x => x.k !== k)).slice(0, 30);
            }
            if (how !== 'keep' && !c.fav && c.expires) {   // favourites and kept clips stay
              if (how === 'now') { c.deletedAt = Date.now(); if (msg.proven) c.quick = 1; removed = true; }   // a page that only answered the event may not have kept the file: normal time to undo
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
        if (isPriv(sender)) return send({ ok: true });
        if (msg.end) ticks.delete(msg.job); else ticks.set(msg.job, { p: +msg.p || 0, at: Date.now() });
        paintBadge().catch(() => {});
        return send({ ok: true });
      case 'copyDone': notifyDone(msg, sender).catch(() => {}); return send({ ok: true });
      case 'pull': return send({ ok: true, data: await piece(msg.big, msg.off, msg.len || CHUNK) });
      case 'drop': bigs.delete(msg.big); return send({ ok: true });
      case 'first': return send(await quickFirst().catch(() => null));
      case 'list': {
        const st = await ((msg.join && counting) || serial(state)), priv = isPriv(sender, msg), sel = await selectedId(st, priv), { slots } = st.prefs;
        const see = c => canSee(c, priv), live = st.live.filter(see), favs = st.favs.filter(see);
        const bytes = live.concat(favs, st.trash.filter(see)).reduce((a, c) => a + (c.size || 0), 0);
        probeMissing(live.concat(favs));
        const S2 = st.prefs, here = sender.tab && !priv && S2.warnResend !== false ? chatKey(senderUrl(sender, msg)) : '';
        const group = l => { const out = groupCards(l, sel, here); if (msg.lean) { const by = new Map(l.map(c => [c.id, c])); for (const o of out) if (o.thumb) { o.thumb = ''; o.thumbId = by.get(o.id).thumb ? o.id : (o.variants.find(v => by.get(v.id).thumb) || o).id; } } return out; };
        saveFirst(st).catch(() => {});
        return send({ clips: group(live), favs: group(favs), basket: await basketOf(priv, st),
          expired: st.expired.filter(see).map(c => card(c)), trash: [...families(st.trash.filter(see)).keys()], max: slots,
          stats: { count: families(live).size + families(favs).size, files: live.length + favs.length, bytes, priv: families(live.concat(favs).filter(c => c.incog)).size }, private: priv, running: jobs.size });
      }
      case 'select': await chrome.storage.local.set({ selId: msg.id }); return send({ ok: true });
      case 'strips': {                           // Alt+G picker: the moving previews (kept out of 'list' to keep it small)
        const st = await serial(state), priv = isPriv(sender, msg), want = new Set(msg.ids || []), out = {};
        for (const c of st.live.concat(st.favs)) if (want.has(c.id) && c.strip && canSee(c, priv)) out[c.id] = { strip: c.strip, n: c.stripN };
        return send({ ok: true, strips: out });
      }
      case 'collection': case 'rename': case 'tags': case 'keep': case 'extend': case 'fav': case 'setKind': case 'discard': case 'undo':
        return send(await serial(async () => {
          const ids = msg.ids || [msg.id];
          const S = await settings(), ttl = S.ttlMin > 0 ? S.ttlMin * 60000 : null;
          for (const c of withKin(await ClipDB.allMeta(), ids)) {
            if (sender.tab && !canSee(c, isPriv(sender))) continue;
            if (msg.type === 'rename') c.name = String(msg.name || '').trim().slice(0, 80) || c.name;
            if (msg.type === 'collection') { c.collection = String(msg.name || '').trim().slice(0,48); await noteCollection(c); }
            if (msg.type === 'tags') {                // op add / remove: several clips at once, each keeping its own other tags
              const own = F.splitTags(c.tags), given = F.splitTags(msg.tags);
              c.tags = msg.op === 'add' ? F.splitTags(own.concat(given).join(',')).join(', ') : msg.op === 'remove' ? own.filter(t => !given.some(g => g.toLowerCase() === t.toLowerCase())).join(', ') : String(msg.tags || '').slice(0, 400);
            }
            if (msg.type === 'keep') c.expires = msg.on ? null : (ttl ? Date.now() + ttl : null);
            if (msg.type === 'extend' && c.expires) c.expires = Math.max(c.expires, Date.now()) + 60 * 60000;
            if (msg.type === 'fav') { c.fav = !!msg.on; c.expires = msg.on ? null : (ttl ? Date.now() + ttl : null); }
            if (msg.type === 'setKind' && !c.parent) c.kind = msg.kind === 'gif' ? 'gif' : 'video';
            if (msg.type === 'discard') c.deletedAt = Date.now();
            if (msg.type === 'undo' && c.deletedAt) { delete c.deletedAt; delete c.quick; if (c.expires && c.expires < Date.now()) c.expires = ttl ? Date.now() + ttl : null; }
            await ClipDB.putMeta(c);
          }
          if (msg.type === 'setKind' || msg.type === 'undo' || (msg.type === 'fav' && !msg.on)) { await enforce('video', 0); await enforce('gif', 0); }
          refresh(); bumpRev();
          return { ok: true };
        }));
      case 'clear': return send(await serial(async () => {     // empties the Videos + GIFs lists (undo-able)
        const st = await state(), priv = isPriv(sender, msg), mine = st.live.filter(c => canSee(c, priv)), ids = mine.map(c => c.id);
        const now = Date.now();
        for (const c of mine) c.deletedAt = now;
        if (mine.length) await ClipDB.putMany(mine);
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
      case 'pasteInfo': {
        // Share the actual conversion rules with the UI. Only the origin
        // is supplied, and the messaging path rechecks the cap on paste.
        if (sender.url?.split('?')[0] !== chrome.runtime.getURL('popup.html')) return send({ok:false});
        const limit = siteLimit({url:msg.origin}, await settings());
        return send({ok:true, limit, bytes:uploadBytes(limit)});
      }
      case 'pasteActive': {                      // popup: paste a clip (or its link) into the page you're on
        if (msg.id) await chrome.storage.local.set({ selId: msg.id });
        const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
        if (!tab || !/^https?:/.test(tab.url || '')) return send({ ok: false, reason: 'open a chat page first' });
        const r = await chrome.tabs.sendMessage(tab.id, { type: 'paste', mode: msg.mode || 'paste', fromPopup: true, id: msg.id, ids: msg.ids, basket: !!msg.basket, form: msg.form }, { frameId: 0 }).catch(() => null);
        if (!r && !(await chrome.tabs.get(tab.id).catch(() => null))) return send({ ok: false, reason: 'the tab was closed before the paste finished' });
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
        const d = await download(msg.url, { range: msg.range, job: msg.job, incog: isPriv(sender), timeout: msg.piece ? 45000 : 180000 });
        if (!d.ok) return send({ ok: false, reason: d.reason });
        if (msg.media && !/^(?:video|audio)\/|^application\/(?:octet-stream|mp4|vnd\.yt-ump)$|^binary\/octet-stream$/.test(d.type)) return send({ ok: false, reason: 'not a media file' });
        return send(Object.assign({ ok: true, partial: d.partial }, d.size <= 4 * MB ? { data: b64(new Uint8Array(await d.blob.arrayBuffer())), size: d.size } : offer(d.blob)));
      }
      case 'transfers': return send({ ok: true, done: msg.op ? transferOp(msg.id, msg.op, isPriv(sender, msg)) : undefined, list: transferList(isPriv(sender, msg)) });
      case 'abort': await restored; if (leaveVariant(msg.job)) return send({ ok: true }); cancelJob(msg.job); ClipDB.workDel(['in:' + msg.job]).catch(() => {}); return send({ ok: true });
      case 'redgifs': {
        const id = await rgResolve(msg);
        let gif;
        try { gif = await rgInfo(id, msg.job); }
        catch (e) { if (msg.id && msg.url && e.gone) gif = await rgInfo(await rgResolve({ url: msg.url }), msg.job); else throw e; }
        return send(Object.assign(await rgDownload(gif, msg.job, msg.keep, isPriv(sender)), { id: gif.id }));
      }
      case 'rgResolve': return send({ ok: true, id: await rgResolve(msg) });
      case 'rgDownload': return send(await rgDownload(msg.gif, msg.job, msg.keep, isPriv(sender)));
      case 'loadLib':
        if (!sender.tab) return send({ ok: false, reason: 'no tab' });
        await chrome.scripting.executeScript({ target: { tabId: sender.tab.id, frameIds: [sender.frameId || 0] }, files: ['lib.js'] });
        return send({ ok: true });
      case 'toastTop': {
        if (!sender.tab) return send({ ok: false });
        try { const r = await chrome.tabs.sendMessage(sender.tab.id, { type: 'toast', text: msg.text, ms: msg.ms }, { frameId: 0 }); return send({ ok: !!(r && r.ok) }); }
        catch (_) { return send({ ok: false }); }
      }
      // ---- 5.0 ----
      case 'variant': {                          // another file of a stored clip: GIF, MP4, or an edited copy
        const fromPage = !!sender.tab && !String(sender.url || '').startsWith(chrome.runtime.getURL(''));
        return send(await makeVariant(msg, { tabId: fromPage ? sender.tab.id : null, frameId: sender.frameId || 0, ext: !fromPage, priv: isPriv(sender, msg) }));
      }
      case 'variantDrop': return send(await serial(() => removeVariant(msg.id, isPriv(sender, msg))));
      case 'variantPick': {
        const st = await serial(state), fam = familyOf(st.live.concat(st.favs), msg.id);
        if (!fam.length || !canSee(fam[0], isPriv(sender, msg))) return send({ ok: false });
        await pick(fam[0].id, msg.id); return send({ ok: true });
      }
      case 'measure': return send(await measureClip(msg, isPriv(sender, msg)));
      case 'look': return send(await measureClip({ id: msg.id, look: true }, isPriv(sender, msg)));   // what is in a stored video, and whether other programs commonly accept it
      case 'batch': return send(await batchOp(msg, isPriv(sender, msg)));
      default: { const f = Object.hasOwn(LIBRARY_OPS, msg.type) && fromOurPage(sender) && LIBRARY_OPS[msg.type]; return send(f ? await f(msg, sender) : { ok: false, reason: 'unknown request' }); }
    }
  })().catch(e => send({ ok: false, reason: String(e && e.message || e) }));
  return true;
}
// library management is for our own pages only, never for a script running in a web page
const fromOurPage = s => !!s && String(s.url || '').startsWith(chrome.runtime.getURL(''));
chrome.runtime.onMessage.addListener(onMessage);
refresh();
setTimeout(resumeUpgrades, 3000);
