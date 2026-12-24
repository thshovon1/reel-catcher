// One offscreen conversion per output profile. Concurrent pastes share its result.
// Each tab can withdraw its own request without cancelling a different tab's paste.
const fitting = new Map();
const uploadBytes = mb => Math.floor(mb * 1_000_000);
function fitCopy(c, mb, options, tabId, frameId, token) {
  const quality = ['detail', 'compact'].includes(options.smartQuality) ? options.smartQuality : 'balanced';
  const repair = !!mb && options.smartRepair === true;
  const maxBytes = mb ? uploadBytes(mb) : TG_GIF_MAX;
  const key = 'fit:' + (mb ? 'b' + maxBytes + '-' + quality + '-' + Number(repair) : 'tg') + ':' + c.id;
  touchFit(key);
  let task = fitting.get(key);
  if (!task) {
    task = { job: 'fit-' + rid(), listeners: new Map() };
    fitting.set(key, task);
    task.promise = convertCopy(c.id, task, key, maxBytes, mb, quality, repair).finally(() => fitting.delete(key));
  }
  if (tabId != null && token) task.listeners.set(token, {tabId, frameId});
  return task.promise;
}
async function convertCopy(id, task, key, maxBytes, mb, quality, repair) {
  const cached = await ClipDB.workGet(key);
  if (cached && cached.size && cached.size <= maxBytes) return { blob: cached, key };
  const { job, listeners } = task;
  const done = new Promise(resolve => saveJob(job, { kind: 'fit', listeners, resolve }));
  try {
    await toWorker({ op: mb ? 'fitSize' : 'fit', job, id, outKey: key, maxBytes, mb, quality, repair });
    const r = await done;
    if (!r.ok) throw new Error(r.reason || 'Could not compress this clip');
    if (r.unchanged) return { unchanged: true };
    const blob = await ClipDB.workGet(key);
    const source = await ClipDB.getMeta(id);
    if (!blob || !blob.size || blob.size > maxBytes || !source || source.expiredAt || source.deletedAt) {
      await ClipDB.workDel([key]);
      throw new Error('The clip expired or the output did not meet the size limit');
    }
    return { blob, key, note: r.note };
  } finally {
    if (jobs.has(job)) forgetJob(job);
  }
}

// H.264 video with AAC sound: the pair players, editors and upload forms commonly accept. A file that is already that stays byte for
// byte the same. how: 'least' = only what is needed, 'full' = everything written anew.
async function compatCopy(c, token, how = 'least') {
  const key = (how === 'full' ? 'fit:h264full:' : 'fit:h264aac:') + c.id; touchFit(key);
  let task = fitting.get(key);
  if (!task) {
    task = { job: 'fit-' + rid(), listeners: new Map() }; fitting.set(key, task);
    task.promise = (async () => {
      const old = await ClipDB.workGet(key); if (old?.size) return { key, info: F.size(c.size) + ' → ' + F.size(old.size) + ' · prepared earlier' };
      const done = new Promise(resolve => saveJob(task.job, { kind: 'fit', listeners: task.listeners, resolve }));
      try {
        await toWorker({ op: 'convert', job: task.job, id: c.id, outKey: key, to: 'mp4', compat: how, heavy: c.size || 0 });
        const r = await done; if (!r.ok) throw new Error(r.reason || 'Could not convert this clip');
        return { key, info: F.size(c.size) + ' → ' + F.size(r.size) + ' · ' + r.info };
      } finally { if (jobs.has(task.job)) forgetJob(task.job); }
    })().finally(() => fitting.delete(key));
  }
  if (token) { const stop = pasteCtl.get(token) || new AbortController(); pasteCtl.set(token, stop); stop.signal.addEventListener('abort', () => cancelJob(task.job), { once: true }); task.promise.catch(() => {}).finally(() => pasteCtl.delete(token)); }
  return task.promise;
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
    if (h.length > bestLen) { bestLen = h.length; best = Math.min(mb, MAX_FILE / 1e6); }  // rules are decimal MB, like uploadBytes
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
    if (tg && S.tgFit !== false && c.kind === 'gif' && (!/gif/.test(c.mime) || c.size > TG_GIF_MAX)) await fitCopy(c, 0, S).catch(() => {});
    const limits = [...new Set(recent.map(h => siteLimit({ url: 'https://' + h + '/' }, S)).filter(Boolean))];
    for (const mb of limits) {
      const now = await ClipDB.getMeta(id);
      if (!now || now.deletedAt) return;
      if (now.size > uploadBytes(mb)) await fitCopy(now, mb, S).catch(() => {});
    }
  } catch (_) {}
}


// ---- the format a paste should have: asked for this paste > this site's rule > the general setting ----
const pasteWant = (msg, S, sender) => F.PASTE_FORMS.includes(msg.form) ? msg.form : F.pasteForm(S, pasteHost(sender));
const pasteCtl = new Map();                       // paste token -> its conversion (Cancel in the page)
async function pasteVariant(c, want, lim, priv, token, onProgress) {
  const ctl = new AbortController(); if (token) pasteCtl.set(token, ctl);
  try {
    const st = await serial(state), fam = familyOf(st.live.concat(st.favs), c.id), max = lim ? uploadBytes(lim) : 0;
    const base = { quiet: true, onlyExisting: false }, run = o => variantNow(Object.assign({ id: c.id }, base, o), { priv }, onProgress, ctl.signal);
    if (want === 'gif') {
      if (F.satisfies(c, 'gif') && (!max || c.size <= max)) return { ok: true, id: c.id };
      const small = fam.filter(x => !x.edit === !c.edit && F.satisfies(x, 'gif') && (!max || x.size <= max)).sort((a, b) => b.size - a.size)[0];
      if (small && !c.edit) return { ok: true, id: small.id };
      const first = max ? null : await run({ form: 'gif' });
      return first || run({ form: 'gif', preset: 'target', own: { mb: Math.max(0.1, Math.floor(max * 0.98) / 1e6) } });
    }
    const silent = want === 'muted' || want === 'loop';
    if (!silent && F.satisfies(c, 'mp4')) return { ok: true, id: c.id };
    return run(silent ? { form: 'mp4', fx: { mute: true } } : { form: 'mp4' });
  } finally { if (token) pasteCtl.delete(token); }
}
