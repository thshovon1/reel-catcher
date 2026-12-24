// ================= library tools: collections, Recently Deleted, storage, duplicates, history =================
async function noteCollection(c) {
  if (c.incog || !c.collection) return;
  const { collections = [] } = await chrome.storage.local.get('collections');
  if (!collections.includes(c.collection)) await chrome.storage.local.set({ collections: collections.concat(c.collection).sort((a, b) => a.localeCompare(b)).slice(0, 200) });
}
const liveNow = async () => { const st = await state(); return st.live.concat(st.favs); };
// ---- upgrade from 4.0. Only adds: copies of one post saved in several formats become one clip (`parent`, which 4.0 ignores).
// The journal is written before anything changes, so an interrupted upgrade continues, a finished one never runs twice,
// and it can be undone. Files and names are not touched; the tags and the collection of a second file are added to its clip.
const MIGRATION = 5;
const legacyGroups = all => {
  const by = new Map(), out = [];
  for (const c of all) if (c && c.id && c.key && !c.parent && !c.edit && !c.deletedAt && !c.expiredAt) { const k = (c.incog ? 'p|' : 'n|') + baseKey(c.key); by.has(k) ? by.get(k).push(c) : by.set(k, [c]); }
  const has = new Set(all.map(c => c.parent).filter(Boolean));
  for (const l of by.values()) if (l.length > 1) { l.sort((a, b) => (b.key === baseKey(b.key)) - (a.key === baseKey(a.key)) || a.created - b.created); const [root, ...rest] = l, kids = rest.filter(c => !has.has(c.id)); if (kids.length) out.push([root, kids]); }
  return out;
};
// 4.0 kept every file with its own labels. As one clip they share them, so nothing may get lost: tags are joined, a collection
// is taken over, and if one file was saved for good the clip is. Files filed in two different collections stay two clips.
// Changes the records in place; returns what they were before, for undo.
function carryLabels(all) {
  const was = {}, note = (c, set) => { const k = Object.keys(set).filter(n => (c[n] ?? '') !== (set[n] ?? '')); if (!k.length) return; const w = was[c.id] ||= { from: {}, to: {} }; for (const n of k) { if (!(n in w.from)) w.from[n] = c[n] ?? null; w.to[n] = set[n]; c[n] = set[n]; } };
  for (const [root, ...rest] of families(all.filter(c => !c.deletedAt && !c.expiredAt)).values()) {
    const kids = rest.filter(c => { if (!c.edit && c.collection && root.collection && c.collection !== root.collection) { note(c, { parent: '' }); delete c.parent; return false; } return !!c.incog === !!root.incog; });
    if (!kids.length) continue;
    const tags = F.splitTags([root, ...kids].map(c => c.tags || '').join(',')).filter((t, i, l) => l.findIndex(x => x.toLowerCase() === t.toLowerCase()) === i), coll = root.collection || (kids.find(c => c.collection) || {}).collection || '';
    const same = new Set([root, ...kids].map(c => F.splitTags(c.tags).join().toLowerCase())).size === 1;
    if (!same) note(root, { tags: tags.join(', ') }); if (coll) note(root, { collection: coll });
    if ([root, ...kids].some(c => c.fav)) for (const c of [root, ...kids]) if (!c.fav) note(c, { fav: true, expires: null });
  }
  return was;
}
function migrate(from) {
  return serial(async () => {
    const { rcMigration: j } = await chrome.storage.local.get('rcMigration');
    const again = j && j.state === 'done' && parseInt(from) < 5;       // went back to 4.x for a while: group what was saved there
    const labels = j && j.state === 'done' && !j.carried;              // grouped by 5.0.0, which did not take the labels along
    if (j && j.v >= MIGRATION && j.state !== 'running' && !again && !labels) return j;
    const all = await ClipDB.allMeta(), groups = labels && !again ? [] : legacyGroups(all), doneBefore = (j && j.links) || [];
    const edit = new Set(); for (const [root, kids] of groups) for (const c of kids) { c.parent = root.id; edit.add(c); }
    const was = carryLabels(all); for (const c of all) if (was[c.id]) edit.add(c);
    const links = [...new Map(doneBefore.concat(groups.flatMap(([root, kids]) => kids.map(c => [c.id, root.id]))))],   // after a crash some are noted already
       log = { v: MIGRATION, from: (j && j.from) || from || '', state: 'running', started: (j && j.started) || Date.now(), clips: all.length, links, carried: 1, was: Object.assign(was, j && j.was) };
    await chrome.storage.local.set({ rcMigration: log });
    if (edit.size) await ClipDB.putMany([...edit]);
    Object.assign(log, { state: 'done', finished: Date.now(), clips: all.length });
    await chrome.storage.local.set({ rcMigration: log });
    if (edit.size) { for (const c of all) if (was[c.id]?.to.collection) await noteCollection(c); refresh(); bumpRev(); }
    return log;
  });
}
const LIBRARY_OPS = {
  // what the upgrade did, and undo for it
  upgrade: msg => msg.op !== 'undo' ? chrome.storage.local.get('rcMigration').then(r => ({ ok: true, log: r.rcMigration ? Object.assign({}, r.rcMigration, { links: undefined, was: undefined, grouped: (r.rcMigration.links || []).length }) : null })) : serial(async () => {
    const { rcMigration: j } = await chrome.storage.local.get('rcMigration'); if (!j || !j.links) return { ok: false, reason: 'Nothing to undo.' };
    const by = new Map((await ClipDB.allMeta()).map(c => [c.id, c])), back = j.links.map(([id, p]) => by.get(id)?.parent === p ? by.get(id) : null).filter(Boolean);
    const edit = new Set(back); for (const c of back) delete c.parent;
    for (const [id, w] of Object.entries(j.was || {})) {               // labels go back too, unless they were changed since
      const c = by.get(id); if (!c || w.to.parent !== undefined) continue;
      for (const k of ['tags', 'collection']) if (k in w.to && (c[k] ?? '') === w.to[k]) { c[k] = w.from[k] ?? ''; edit.add(c); }
      if (w.to.fav && c.fav) { c.fav = false; c.expires = w.from.expires ? Math.max(w.from.expires, Date.now() + 3600000) : null; edit.add(c); }
    }
    if (edit.size) await ClipDB.putMany([...edit]);
    await chrome.storage.local.set({ rcMigration: Object.assign({}, j, { state: 'undone', links: [], was: {}, undone: back.length }) }); refresh(); bumpRev(); return { ok: true, n: back.length };
  }),
  // create, rename or remove a collection. Removing one never removes a clip.
  collections: (msg, sender) => serial(async () => {
    const priv = isPriv(sender, msg), { collections = [] } = await chrome.storage.local.get('collections'), all = (await liveNow()).filter(c => canSee(c, priv));
    const name = String(msg.name || '').trim().slice(0, 48), to = String(msg.to || '').trim().slice(0, 48); let list = collections.slice();
    if (msg.op === 'create') { if (!name) return { ok: false, reason: 'Give it a name.' }; if (list.some(x => x.toLowerCase() === name.toLowerCase())) return { ok: false, reason: 'That collection already exists.' }; list.push(name); }
    if (msg.op === 'rename' || msg.op === 'remove') {
      if (msg.op === 'rename' && !to) return { ok: false, reason: 'Give it a name.' };
      const hit = all.filter(c => c.collection === name); for (const c of hit) c.collection = msg.op === 'rename' ? to : '';
      if (hit.length) await ClipDB.putMany(hit);
      list = list.filter(x => x !== name); if (msg.op === 'rename' && !list.includes(to)) list.push(to);
      bumpRev();
    }
    list.sort((a, b) => a.localeCompare(b)); if (msg.op) await chrome.storage.local.set({ collections: list });
    const count = new Map(list.map(n => [n, 0])); for (const [root] of families(all).values()) if (root.collection) count.set(root.collection, (count.get(root.collection) || 0) + 1);
    return { ok: true, list: [...count].map(([n, k]) => ({ name: n, count: k })) };
  }),
  trashList: (msg, sender) => serial(async () => {
    const st = await state(), see = st.trash.filter(c => canSee(c, isPriv(sender, msg)));
    return { ok: true, keep: +st.prefs.trashKeep || 0, clips: [...families(see).values()].map(f => Object.assign(groupCard(f), { deletedAt: f[0].deletedAt, leaves: f[0].deletedAt + trashMs(f[0], st.prefs) })).sort((a, b) => b.deletedAt - a.deletedAt) };
  }),
  // delete for good: these clips, or everything in Recently Deleted
  purge: (msg, sender) => serial(async () => {
    const priv = isPriv(sender, msg), trash = (await ClipDB.allMeta()).filter(c => c.deletedAt && canSee(c, priv)), ids = (msg.all ? trash : withKin(trash, msg.ids || [])).map(c => c.id);
    if (ids.length) { await ClipDB.del(ids); await dropFits(ids); }
    refresh(); bumpRev(); return { ok: true, n: ids.length };
  }),
  // what the library holds on disk. The numbers are file sizes; the browser's own overhead is shown separately.
  storage: (msg, sender) => serial(async () => {
    const st = await state(), priv = isPriv(sender, msg), sum = l => l.filter(c => canSee(c, priv)).reduce((o, c) => ({ n: o.n + 1, bytes: o.bytes + (c.size || 0) }), { n: 0, bytes: 0 });
    const work = { cache: { n: 0, bytes: 0 }, temp: { n: 0, bytes: 0 } };
    for (const k of await ClipDB.workKeys()) { if (/^view:/.test(k)) continue; const b = await ClipDB.workGet(k), w = fitIdOf(k) ? work.cache : work.temp; w.n++; w.bytes += b && b.size || 0; }
    const all = st.live.concat(st.favs), kids = new Set(all.filter(c => c.parent && all.some(x => x.id === c.parent)).map(c => c.id));
    let quota = null; try { const e = await navigator.storage.estimate(); quota = { used: e.usage || 0, max: e.quota || 0 }; } catch (_) {}
    return { ok: true, saved: sum(st.favs.filter(c => !kids.has(c.id))), recent: sum(st.live.filter(c => !kids.has(c.id))), variants: sum(all.filter(c => kids.has(c.id))), trash: sum(st.trash), ...work, quota, busy: jobs.size };
  }),
  // what a cleanup would remove, then (with go) remove it. Clips and variants are never part of it.
  cleanup: (msg, sender) => serial(async () => {
    const priv = isPriv(sender, msg), parts = new Set(msg.parts || []), keys = (await ClipDB.workKeys()).filter(k => !/^view:/.test(k)), active = new Set(fitting.keys()), idle = !jobs.size && !ups.size && !bridges.size && !jobCtl.size;
    const work = keys.filter(k => !active.has(k) && (fitIdOf(k) ? parts.has('cache') : parts.has('temp') && idle)), trash = parts.has('trash') ? (await ClipDB.allMeta()).filter(c => c.deletedAt && canSee(c, priv)) : [];
    let bytes = trash.reduce((n, c) => n + (c.size || 0), 0); for (const k of work) { const b = await ClipDB.workGet(k); bytes += b && b.size || 0; }
    if (msg.go) { if (work.length) await ClipDB.workDel(work); if (trash.length) { const ids = trash.map(c => c.id); await ClipDB.del(ids); await dropFits(ids); } fitRecent.clear(); refresh(); bumpRev(); }
    return { ok: true, n: work.length + trash.length, bytes, skipped: parts.has('temp') && !idle };
  }),
  // exact duplicates: keep one clip, move the others to Recently Deleted. Their tags, collection and Saved mark carry over.
  consolidate: (msg, sender) => serial(async () => {
    const priv = isPriv(sender, msg), all = (await liveNow()).filter(c => canSee(c, priv)), keep = familyOf(all, msg.keep), done = [];
    if (!keep.length) return { ok: false, reason: 'That clip is gone.' };
    const root = keep[0], mine = await ClipDB.getData(msg.keep), before = { id: root.id, tags: root.tags || '', collection: root.collection || '', fav: !!root.fav, expires: root.expires };
    const same = async b => { if (!b || !mine || b.size !== mine.size) return false; const h = async x => new Uint8Array(await crypto.subtle.digest('SHA-256', await x.arrayBuffer())).join(); return await h(b) === await h(mine); };
    for (const id of msg.drop || []) {
      const c = all.find(x => x.id === id); if (!c || keep.some(k => k.id === id) || !!c.incog !== !!root.incog) continue;
      if (!await same(await ClipDB.getData(id))) continue;      // checked again now: only identical files are ever removed
      const fam = familyOf(all, id), r = fam[0];
      root.tags = F.splitTags([root.tags, r.tags].join(',')).join(', '); if (!root.collection) root.collection = r.collection || ''; if (r.fav) { for (const k of keep) { k.fav = true; k.expires = null; } }
      const lone = fam.length === 1, gone = lone ? fam : [c];
      if (!lone) { await removeVariant(id, priv); } else { for (const k of gone) k.deletedAt = Date.now(); await ClipDB.putMany(gone); }
      done.push(id);
    }
    await ClipDB.putMany(keep); refresh(); bumpRev();
    return { ok: true, removed: done, before };
  }),
  unconsolidate: (msg, sender) => serial(async () => {
    const priv = isPriv(sender, msg), all = await ClipDB.allMeta(), back = withKin(all, msg.ids || []).filter(c => (msg.ids || []).includes(c.id) && canSee(c, priv));
    for (const c of back) delete c.deletedAt; const b = msg.before, keep = b ? withKin(all, [b.id]).filter(c => !back.includes(c) && canSee(c, priv)) : [];
    for (const c of keep) { c.fav = b.fav; c.expires = b.expires; if (c.id === b.id) { c.tags = b.tags; c.collection = b.collection; } }
    await ClipDB.putMany(back.concat(keep)); refresh(); bumpRev(); return { ok: true, n: back.length };
  }),
  history: async (msg, sender) => {
    if (isPriv(sender, msg)) return { ok: true, list: [] };
    if (msg.op === 'clear') await serial(() => chrome.storage.local.set({ convHist: [] }));
    return { ok: true, list: (await chrome.storage.local.get({ convHist: [] })).convHist };
  }
};
