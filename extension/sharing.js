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
  const st = await serial(state), have = new Set(st.live.concat(st.favs).filter(c => canSee(c, priv)).map(c => c.id));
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
async function basketOf(priv, snapshot) {
  const { basket = [] } = await chrome.storage.local.get('basket');
  const st = snapshot || await state(), have = new Map(st.live.concat(st.favs).map(c => [c.id, c]));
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
  const hideDetails = S.privacy || S.noMeta || priv;
  const plain = hideDetails || !c;      // no clip names on screen in these cases
  const opt = { type: 'basic', iconUrl: chrome.runtime.getURL('icons/icon128.png'), priority: 0,
    title: msg.ok ? 'Copied ✓' : 'Copy failed',
    message: msg.ok ? (plain ? 'Your clip is ready to paste.' : String(c.name || 'Clip').slice(0, 120)) : hideDetails ? 'Return to the tab for details.' : String(msg.reason || 'unknown error').slice(0, 160),
    contextMessage: msg.ok ? (chat ? 'Send it to ' + chat.name + ' — or press Alt+V in a chat' : 'Press Alt+V in a chat to paste it') : 'Click to go back to that tab',
    buttons: msg.ok && chat ? [{ title: '→ Send to ' + chat.name }] : [] };
  notes.set(nid, { ids: msg.id ? [msg.id] : [], tabId: sender.tab.id, windowId: sender.tab.windowId, priv, ok: !!msg.ok });
  await chrome.storage.session.set({ ['note:' + nid]: notes.get(nid) }).catch(() => {});
  chrome.notifications.create(nid, opt, () => void chrome.runtime.lastError);
  setTimeout(() => forgetNote(nid), 25000);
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
