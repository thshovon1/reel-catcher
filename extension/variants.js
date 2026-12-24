// ================= one clip, several files =================
// A variant (GIF, MP4, fitted or edited copy) is an ordinary clip record with `parent`: 4.0 can still read every one.
// Families are one level deep: a variant of a variant belongs to the same first clip.
const F = self.RCFormats;
const baseKey = k => String(k || '').replace(/#(gif|mp4|video)$/, '');
function families(list) {
  const by = new Map(list.map(c => [c.id, c])), out = new Map();
  for (const c of list) {
    const p = c.parent && by.get(c.parent), id = p && !p.parent ? p.id : c.id;
    if (!out.has(id)) out.set(id, []);
    if (id === c.id) out.get(id).unshift(c); else out.get(id).push(c);
  }
  return out;
}
const familyOf = (list, id) => { for (const f of families(list).values()) if (f.some(c => c.id === id)) return f; return []; };
// every record an action on these clips touches (the clip and all of its variants)
const withKin = (list, ids) => { const s = new Set(ids), out = []; for (const f of families(list).values()) if (f.some(c => s.has(c.id))) out.push(...f); return out; };

const variantCard = (c, root) => ({ id: c.id, form: F.formOf(c), kind: c.kind || 'video', mime: c.mime, size: c.size, fmt: c.info || '', w: c.w || 0, h: c.h || 0, dur: c.dur || 0,
  root: c === root, name: c.name && c.name !== root.name ? c.name : '', edit: c.edit || '', converting: !!c.converting, created: c.created });
function groupCard(fam, sel, here) {
  const [root] = fam, picked = fam.find(c => c.id === sel), pick = picked || fam.find(c => c.id === root.last) || root, o = card(root, sel, here);
  o.selected = !!picked; o.pick = pick.id;
  o.variants = fam.map(c => variantCard(c, root));
  o.total = fam.reduce((n, c) => n + (c.size || 0), 0);
  if (!o.thumb) o.thumb = (fam.find(c => c.thumb) || {}).thumb || '';
  if (!o.dur) o.dur = (fam.find(c => c.dur) || {}).dur || 0;
  if (!o.w) { const s = fam.find(c => c.w) || {}; o.w = s.w || 0; o.h = s.h || 0; }
  o.converting = fam.some(c => c.converting);
  o.strip = o.strip || fam.some(c => c.strip);
  o.sentN = fam.reduce((n, c) => Math.max(n, c.sentN || 0), 0);
  if (here) o.sentHere = fam.reduce((n, c) => Math.max(n, ((c.sent || []).find(x => x.k === here) || {}).at || 0), 0);
  return o;
}
const groupCards = (list, sel, here) => [...families(list).values()].map(f => groupCard(f, sel, here));

// ---- find a stored file that really is the asked format ----
// edited or trimmed copies carry no key, so they are never taken for the whole clip
async function findForm(key, form, priv) {
  const st = await state(), base = baseKey(key), all = st.live.concat(st.favs).filter(c => canSee(c, priv)), seed = all.filter(c => c.key && baseKey(c.key) === base);
  if (!base || !seed.length) return { found: false };
  const fam = withKin(all, seed.map(c => c.id)).filter(c => !c.edit), hit = form ? fam.filter(c => F.satisfies(c, form)).sort((a, b) => b.created - a.created)[0] : seed.find(c => c.key === key) || seed[0];
  const touched = withKin(all, seed.map(c => c.id)).filter(c => !priv || c.incog), { ttlMin } = st.prefs, now = Date.now();
  for (const c of touched) if (c.expires) c.expires = ttlMin > 0 ? now + ttlMin * 60000 : null;
  if (hit) for (const c of touched) if (!c.parent) c.last = hit.id;
  await ClipDB.putMany(touched);
  if (!hit) { const from = fam.find(c => /^video\//.test(c.mime || '')) || fam[0]; refresh(); return { found: false, from: from && from.id }; }
  await chrome.storage.local.set({ selId: hit.id });
  refresh();
  return { found: true, id: hit.id, name: hit.name, kind: hit.kind, mime: hit.mime, size: hit.size, form: F.formOf(hit) };
}

// ---- one capture at a time per clip, across tabs. A port belongs to a page: when the page goes, its turn ends ----
const turns = new Map();                           // key -> ports, the first one is capturing
const grabbing = new Set();                        // jobs whose file the background is downloading
chrome.runtime.onConnect.addListener(port => {
  if (!port.name.startsWith('turn:') || port.sender?.id !== chrome.runtime.id) return;
  const key = (port.sender.tab?.incognito ? 'private|' : '') + port.name.slice(5, 300), line = turns.get(key) || []; turns.set(key, line); line.push(port);
  let job = ''; port.onMessage.addListener(m => { job = String(m?.job || '').slice(0, 40); });
  const next = () => { const i = line.indexOf(port), was = i === 0; line.splice(i, 1); if (!line.length) turns.delete(key); else if (was) line[0].postMessage({ go: true }); };
  port.onDisconnect.addListener(() => {
    void chrome.runtime.lastError; const until = Date.now() + 600000;
    // the page is gone, but its file may still be on the way into the library: whoever waits would fetch it a second time
    (function look() { if (line[0] === port && job && (grabbing.has(job) || jobs.has(job)) && Date.now() < until) setTimeout(look, 250); else next(); })();
  });
  port.postMessage(line[0] === port ? { go: true } : { wait: true });
});

// ---- conversions: the same request asked twice runs once; each asker can leave without stopping the other ----
const making = new Map();                          // full key -> { job, watchers: Map(asker's job -> where to answer) }
const answer = (d, msg) => {
  if (d.resolve) { if (msg.type === 'jobDone') d.resolve(msg); else d.onProgress?.(msg); return; }
  if (d.ext) chrome.runtime.sendMessage(Object.assign({}, msg, { type: msg.type === 'jobDone' ? 'gifJobDone' : 'gifJob' })).catch(() => {});
  else if (d.tabId !== undefined && d.tabId !== null) tell(d.tabId, Object.assign({}, msg, d.token ? { token: d.token } : {}), d.frameId);
};
// the GIF settings of the moment you pressed the button; what changes meanwhile is for the next one
const givenPrefs = p => p && typeof p === 'object' ? Object.fromEntries(['gifPreset', 'gifQ', 'gifTargetMB', 'gifLoop', 'gifCustom'].filter(k => p[k] !== undefined).map(k => [k, p[k]])) : null;
// The background can be stopped and started again while the converter keeps running: ask it what it is working on and take that
// over, so that a request for the same file joins it and Cancel still reaches it.
const restored = (async () => {
  const s = await chrome.storage.session.get(null).catch(() => ({})); if (s.lastWork) lastWork = s.lastWork;
  const kept = Object.entries(s).filter(([k, j]) => k.startsWith('job:') && j && j.kind === 'variant' && j.full); if (!kept.length || !await chrome.offscreen.hasDocument?.().catch(() => false)) return;
  const at = await Promise.race([chrome.runtime.sendMessage({ target: 'offscreen', running: true }).catch(() => null), new Promise(r => setTimeout(r, 1500))]);
  for (const [k, j] of kept) {
    const job = k.slice(4); if (!at?.jobs?.includes(job) || jobs.has(job) || making.has(j.full)) continue;
    j.watchers = new Map(j.ext || j.tabId !== null && j.tabId !== undefined ? [[j.first, { tabId: j.tabId, frameId: j.frameId, ext: j.ext }]] : []);
    jobs.set(job, j); making.set(j.full, { job, watchers: j.watchers, meta: j.meta });
  }
})().catch(() => {});
async function makeVariant(o, dest) {
  await restored;
  const form = o.form === 'gif' ? 'gif' : 'mp4', st = await serial(state), S = Object.assign({}, st.prefs, givenPrefs(o.prefs)), all = st.live.concat(st.favs).filter(c => canSee(c, dest.priv)), fam = familyOf(all, o.id), asked = fam.find(c => c.id === o.id);
  if (!asked || !canSee(asked, dest.priv)) return { ok: false, reason: 'that clip is gone (it may have expired)' };
  const root = fam[0], secret = !!(root.incog || dest.priv), fx = F.cleanFx(o.fx), part = o.start !== undefined || o.end !== undefined;
  if (part && !(+o.end > +o.start && +o.start >= 0)) return { ok: false, reason: 'pick a part of the clip first' };
  const own = Object.assign({ mb: S.gifTargetMB, loop: S.gifLoop }, S.gifCustom, o.own), recipe = form === 'gif' ? (o.preset || o.own ? F.gifRecipe(o.preset || F.presetOf(S), own) : F.recipeOf(S)) : null;
  const plain = !fx && !part && !o.side && !o.maxBytes, side = Math.round(F.clamp(o.side, 80, 3840, 0)) || undefined;
  if (plain && !o.again) {
    const same = fam.filter(c => !c.edit && F.satisfies(c, form)), vk0 = F.variantKey({ priv: secret, form, recipe });
    // a chosen preset is only met by a GIF made that way, or by a GIF that was a GIF to begin with
    // ... if that one is within the size limit, and settings of your own were not asked for. The two small presets also mean a small picture.
    const mine = o.preset === 'custom' || o.own && Object.keys(o.own).some(k => k !== 'maxBytes' && k !== 'mb' && o.own[k] !== undefined);
    const enough = c => (c === root || c.native) && (!recipe || !mine && c.size <= recipe.maxBytes && (!['lightning', 'balanced'].includes(o.preset) || !c.w || c.w * c.h <= recipe.side ** 2 * 9 / 16 * 1.1));
    const hit = same.find(c => c.vk === vk0) || (o.preset || o.own ? same.find(enough) : same.sort((a, b) => b.created - a.created)[0]);
    if (hit) { await pick(root.id, hit.id, o.quiet, dest.priv); return { ok: true, existing: hit.id, id: hit.id, size: hit.size, mime: hit.mime, info: hit.info || '' }; }
  }
  const from = plain && form === 'gif' ? fam.find(c => !c.edit && /^video\//.test(c.mime || '')) || asked : asked;
  const vk = F.variantKey({ priv: secret, form, recipe, fx, start: part ? o.start : undefined, end: part ? o.end : undefined, side, maxBytes: form === 'mp4' ? o.maxBytes : undefined });
  if (!plain && !o.again) { const hit = fam.find(c => c.vk === vk); if (hit) { await pick(root.id, hit.id, o.quiet, dest.priv); return { ok: true, existing: hit.id, id: hit.id, size: hit.size, mime: hit.mime, info: hit.info || '' }; } }
  const full = root.id + '|' + from.id + '|' + vk, running = making.get(full);
  if (running) { running.watchers.set(o.job, dest); if (!o.quiet) running.meta.quiet = false; return { ok: true, joined: true }; }
  const job = 'v-' + rid(), label = [fx && F.fxLabel(fx), part && (+o.start).toFixed(1) + '–' + (+o.end).toFixed(1) + ' s', side && !fx && !part ? 'up to ' + side : ''].filter(Boolean).join(', ');
  const meta = { name: String(o.name || root.name || 'Clip').slice(0, 80), src: root.src || '', rg: '', key: plain && root.key ? baseKey(root.key) + '#' + form : '', incog: secret,
    parent: root.id, vk, edit: label, quiet: !!o.quiet, only: !!o.only, from: F.formOf(from), inSize: from.size || 0, preset: recipe ? recipe.id : '', at: Date.now(), alone: !!o.alone, batch: !!o.batch || undefined };
  const task = { job, watchers: new Map([[o.job, dest]]), meta };
  making.set(full, task);
  const j = { tabId: dest.tabId ?? null, frameId: dest.frameId || 0, ext: !!dest.ext, kind: 'variant', full, first: o.job, meta, watchers: task.watchers };
  try {
    await saveJob(job, j);
    await toWorker({ op: 'convert', job, id: from.id, outKey: 'out:' + job, to: form, recipe, fx, force: form === 'gif' && plain || undefined, start: part ? +o.start : undefined, end: part ? +o.end : undefined, side, bitrate: undefined, urgent: !o.batch, heavy: from.size || 0 });
  } catch (e) { if (making.get(full) === task) making.delete(full); forgetJob(job); throw e; }
  return { ok: true, started: true };
}
// the same, awaited (paste, batches). onProgress(msg)
function variantNow(o, dest, onProgress, signal) {
  return new Promise((resolve, reject) => {
    const id = o.job || 'n-' + rid(), stop = () => { leaveVariant(id); resolve({ ok: false, cancelled: true, reason: 'Cancelled' }); };
    if (signal) { if (signal.aborted) return stop(); signal.addEventListener('abort', stop, { once: true }); }
    makeVariant(Object.assign({}, o, { job: id }), { priv: dest.priv, resolve, onProgress }).then(r => { if (!r.ok || r.existing) resolve(r); }, reject);
  });
}
// one asker leaves; the work stops only when nobody is waiting for it
function leaveVariant(askJob) {
  for (const [full, t] of making) {
    const d = t.watchers.get(askJob); if (!d) continue;
    t.watchers.delete(askJob);
    if (!t.watchers.size) { making.delete(full); cancelJob(t.job); }
    answer(d, { type: 'jobDone', job: askJob, ok: false, cancelled: true, reason: 'Cancelled' });
    return true;
  }
  return false;
}
async function variantMessage(j, m) {
  const watchers = j.watchers || new Map([[j.first, j]]);
  if (m.type === 'progress') { for (const [job, d] of watchers) answer(d, { type: 'jobProgress', job, text: m.text, p: m.p }); return; }
  let res = m.ok ? await storeResult(j, m).catch(e => ({ ok: false, reason: String(e && e.message || e) })) : { ok: false, cancelled: m.cancelled, reason: m.reason, code: m.code };
  forgetJob(m.job); if (making.get(j.full)?.job === m.job) making.delete(j.full);   // a cancelled job may answer after the same request was started again
  noteHistory(j, m, res).catch(() => {});
  if (res.ok && j.meta.only) await dropSource(j.meta.parent, res.id).catch(() => {});
  refresh(); bumpRev();
  for (const [job, d] of watchers) answer(d, Object.assign({ type: 'jobDone', job, info: m.info || '', kind: m.kind, mime: m.mime, size: m.size, note: m.note, facts: m.facts, times: m.times }, res));
}
const pick = (rootId, id, quiet, priv) => quiet ? null : serial(async () => {
  const c = await ClipDB.getMeta(rootId); if (c && c.last !== id && (!priv || c.incog)) { c.last = id; await ClipDB.putMeta(c); }
  await chrome.storage.local.set({ selId: id }); bumpRev();
});

// ---- removing one file of a clip. When it is the first one, the next best takes its place, so the clip lives on ----
async function removeVariant(id, priv, hard) {
  const all = (await ClipDB.allMeta()).filter(c => !c.deletedAt && !c.expiredAt), fam = familyOf(all, id), c = fam.find(x => x.id === id);
  if (!c || !canSee(c, priv)) return { ok: false, reason: 'already gone' };
  const rest = fam.filter(x => x !== c && !!x.incog === !!c.incog), changed = [];   // a private file never takes over a normal clip
  if (!c.parent && rest.length) {
    const next = rest.find(x => /^video\//.test(x.mime || '') && !x.edit) || rest.find(x => !x.edit) || rest[0];
    if (!next.name) next.name = c.name; for (const k of ['collection', 'tags', 'fav', 'expires', 'src', 'rg', 'incog', 'sent', 'sentN', 'sentLast']) if (c[k] !== undefined) next[k] = c[k];
    if (!next.thumb) next.thumb = c.thumb; delete next.parent; delete next.last;
    for (const x of rest) if (x !== next) x.parent = next.id;
    c.parent = next.id;                              // undo brings it back as a file of the same clip
    changed.push(...rest);
  }
  if (hard) { if (changed.length) await ClipDB.putMany(changed); await ClipDB.del([id]); await dropFits([id]); }
  else { c.deletedAt = Date.now(); await ClipDB.putMany(changed.concat(c)); }
  refresh(); bumpRev();
  return { ok: true, id };
}
// "only the GIF": the captured original was needed to make it, and is not kept
const dropSource = (rootId, keepId) => serial(async () => {
  const fam = familyOf(await ClipDB.allMeta(), rootId);
  if (fam.some(c => c.id === keepId) && fam[0].id === rootId && fam.length === 2 && !fam[0].fav) await removeVariant(rootId, true, true);
});

// ---- the last conversions, for the History page. Nothing from private windows; no names when details are off ----
const HISTORY_KEEP = 200;
async function noteHistory(j, m, res) {
  const S = await settings(), x = j.meta || {};
  if (x.incog || S.convHistory === false) return;
  await serial(async () => {
    const { convHist = [] } = await chrome.storage.local.get('convHist');
    convHist.unshift({ at: Date.now(), name: S.noMeta ? '' : x.name, clip: S.noMeta ? '' : x.parent, made: res.id || '', from: x.from, to: m.kind === 'gif' || /\|gif\|/.test(x.vk || '') ? 'gif' : 'mp4', preset: x.preset || '', edit: x.edit || '',
      inSize: x.inSize || 0, outSize: res.ok ? m.size || 0 : 0, ms: Date.now() - (x.at || Date.now()), state: res.ok ? 'done' : res.cancelled ? 'cancelled' : 'failed', why: res.ok ? m.note || '' : String(res.reason || '').slice(0, 160) });
    convHist.length = Math.min(convHist.length, HISTORY_KEEP);
    await chrome.storage.local.set({ convHist });
  });
}

// ---- a real measured estimate (a short piece is encoded, nothing is stored) ----
const asking = new Map();
function measureClip(o, priv) {
  return new Promise(async (resolve, reject) => {
    const job = 'm-' + rid(), timer = setTimeout(() => { asking.delete(job); toWorker({ op: 'cancel', job }).catch(() => {}); resolve({ ok: false, reason: 'took too long to estimate' }); }, 45000);
    asking.set(job, r => { clearTimeout(timer); asking.delete(job); resolve(r); });
    try {
      const c = await ClipDB.getMeta(o.id), S = await settings();
      if (!canSee(c, priv)) { asking.get(job)({ ok: false, reason: 'that clip is gone' }); return; }
      if (o.look) return void await toWorker({ op: 'look', job, id: o.id, urgent: true });
      const recipe = o.form === 'gif' ? (o.preset || o.own ? F.gifRecipe(o.preset || F.presetOf(S), Object.assign({ mb: S.gifTargetMB }, S.gifCustom, o.own)) : F.recipeOf(S)) : null;
      await toWorker({ op: 'measure', job, id: o.id, to: o.form === 'gif' ? 'gif' : 'mp4', recipe, fx: F.cleanFx(o.fx), start: o.start, end: o.end, side: o.side, urgent: true });
    } catch (e) { clearTimeout(timer); asking.delete(job); reject(e); }
  });
}

// ---- several clips to one format: progress, cancel, retry what failed. Survives a background restart ----
let batch = null;                                  // { id, form, preset, items: [{ id, name, state, p, why, made }], priv }
const batchCtl = new Map();
const batchView = b => b && { id: b.id, form: b.form, preset: b.preset, items: b.items, running: b.items.some(i => i.state === 'waiting' || i.state === 'running') };
let batchSaved = 0;
async function batchSave(now) {
  chrome.runtime.sendMessage({ type: 'batchState', priv: !!(batch && batch.priv), batch: batchView(batch) }).catch(() => {});
  if (now || Date.now() - batchSaved > 1000) { batchSaved = Date.now(); await chrome.storage.session.set({ batch }).catch(() => {}); }
}
async function batchLoad() {
  if (batch) return batch;
  batch = (await chrome.storage.session.get('batch').catch(() => ({}))).batch || null;
  if (batch) for (const i of batch.items) if (i.state === 'running') i.state = 'waiting';
  return batch;
}
async function batchStart(o, priv) {
  await batchLoad();
  if (batch && batch.items.some(i => i.state === 'running' || i.state === 'waiting')) return { ok: false, reason: 'Another batch is running. Wait for it or cancel it.' };
  const st = await serial(state), fams = [...families(st.live.concat(st.favs)).values()], want = new Set(o.ids || []);
  const items = fams.filter(f => f.some(c => want.has(c.id)) && canSee(f[0], priv)).map(f => ({ id: f[0].id, name: st.prefs.noMeta || f[0].incog ? 'Clip' : f[0].name, state: 'waiting', p: 0 }));
  if (!items.length) return { ok: false, reason: 'Select at least one clip.' };
  batch = { id: rid(), form: o.form === 'gif' ? 'gif' : 'mp4', preset: o.preset || '', items, priv };
  await batchSave(true); batchRun();
  return { ok: true, batch: batchView(batch) };
}
async function batchRun() {
  const b = batch; if (!b) return;
  const lanes = await workerCount();
  const lane = async () => {
    for (let i; b === batch && (i = b.items.find(x => x.state === 'waiting'));) {
      i.state = 'running'; i.p = 0; i.why = '';
      const ctl = new AbortController(); batchCtl.set(i.id, ctl); await batchSave(true);
      const r = await variantNow({ id: i.id, form: b.form, preset: b.preset || undefined, quiet: true, batch: true }, { priv: b.priv }, m => { i.p = m.p || 0; batchSave(); }, ctl.signal).catch(e => ({ ok: false, reason: e.message }));
      batchCtl.delete(i.id);
      i.state = r.ok ? 'done' : r.cancelled ? 'cancelled' : 'failed'; i.p = r.ok ? 1 : 0; i.why = r.ok ? (r.existing ? 'Already had it' : r.note || '') : r.reason || ''; i.made = r.id || '';
      await batchSave(true);
    }
  };
  await Promise.all(Array.from({ length: lanes }, lane));
}
// the last private window closed: its batch stops and is forgotten
function dropPrivateBatch() { if (!batch || !batch.priv) return; batch = null; for (const c of batchCtl.values()) c.abort(); chrome.storage.session.remove('batch').catch(() => {}); }
async function batchOp(msg, priv) {
  await batchLoad();
  if (msg.op === 'start') return batchStart(msg, priv);
  if (!batch || batch.priv && !priv) return { ok: true, batch: null };
  if (msg.op === 'cancel') { for (const i of batch.items) if (i.state === 'waiting') i.state = 'cancelled'; for (const c of batchCtl.values()) c.abort(); await restored; for (const [full, t] of making) if (t.meta.batch && !t.watchers.size) { making.delete(full); cancelJob(t.job); } await batchSave(true); }
  if (msg.op === 'retry') { let n = 0; for (const i of batch.items) if (i.state === 'failed' || i.state === 'cancelled') { i.state = 'waiting'; n++; } await batchSave(true); if (n) batchRun(); }
  if (msg.op === 'clear' && !batchCtl.size) { const priv = !!batch.priv; batch = null; await chrome.storage.session.remove('batch').catch(() => {}); chrome.runtime.sendMessage({ type: 'batchState', priv, batch: null }).catch(() => {}); }
  return { ok: true, batch: batchView(batch) };
}
setTimeout(() => batchLoad().then(b => { if (b && b.items.some(i => i.state === 'waiting')) batchRun(); }).catch(() => {}), 2500);

async function workerCount() {
  const { workMode } = await settings(), spare = Math.max(1, (navigator.hardwareConcurrency || 2) - 1);
  return Math.min(spare, workMode === 'eco' ? 1 : workMode === 'performance' ? 3 : 2);
}
