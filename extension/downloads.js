'use strict';
const $ = id => document.getElementById(id);
const selected = new Set();
let matches;
const audioMode = () => $('profile').value === 'audio', asMp4 = () => /^(compat|full|muted)$/.test($('profile').value), F = RCFormats, size = F.size;
const formOf = v => /^image\/gif/.test(v.mime || '') ? 'gif' : /^video\//.test(v.mime || '') ? 'mp4' : 'other';
const picked = c => (c.variants || []).find(v => v.id === c.pick) || c;
const asFile = (c, v) => v === c ? c : Object.assign({}, c, { id: v.id, kind: v.kind, mime: v.mime, size: v.size, w: v.w || c.w, h: v.h || c.h, dur: v.dur || c.dur });
// which files an export takes from a clip: { clip, file } or { clip, make } when that format has to be made first
function wanted(c) {
  const files = c.variants || [c], pick = picked(c), want = audioMode() || asMp4() ? 'pick' : $('form').value, one = form => {
    const v = [pick, ...files.filter(v => !v.edit), ...files].find(v => formOf(v) === form); if (v) return [{ clip: c, file: v }];
    return $('missing').value === 'make' && formOf(pick) !== 'other' ? [{ clip: c, make: form }] : $('missing').value === 'other' ? [{ clip: c, file: pick }] : [];
  };
  if (want === 'pick') { const v = (audioMode() || asMp4()) && formOf(pick) !== 'mp4' && files.find(v => formOf(v) === 'mp4') || pick; return [{ clip: c, file: v }]; }
  if (want === 'all') return files.map(v => ({ clip: c, file: v }));
  if (want === 'both') { const l = one('mp4').concat(one('gif')); return l.filter((x, i) => x.make || l.findIndex(y => y.file && y.file.id === x.file.id) === i); }
  return one(want);
}
let clips = [], visible = [], privacy = true, task, refreshId = 0;
const selection = () => clips.filter(c => selected.has(c.id));

function update() {
  const list = selection();
  const n = visible.filter(c => selected.has(c.id)).length;
  $('all').checked = n > 0 && n === visible.length;
  $('all').indeterminate = n > 0 && n < visible.length;
  $('total').textContent = visible.length+' visible';
  const plan = list.flatMap(wanted), make = plan.filter(p => p.make).length, skipped = list.filter(c => !wanted(c).length).length;
  $('count').textContent = list.length ? list.length+' selected · '+size(plan.reduce((a,p) => a+(p.file ? p.file.size : 0),0)) : 'No selection';
  $('plan').textContent = !list.length ? '' : [plan.length + (plan.length === 1 ? ' file' : ' files'), make && make + ' to make first', skipped && skipped + (skipped === 1 ? ' clip' : ' clips') + ' skipped'].filter(Boolean).join(' · ');
  $('missBox').hidden = audioMode() || asMp4() || !['mp4','gif','both'].includes($('form').value); $('form').disabled = !!task || audioMode() || asMp4(); $('missing').disabled = !!task;
  $('scan').disabled = !!task || clips.length < 2;
  $('audioHint').hidden = !audioMode();
  $('profileHint').textContent = { compat:'Changes only what is needed and says what it did. Check the result where you upload it: no program can promise that a site takes a file.', full:'The last resort when a site still refuses the file: pictures and sound are written anew, evenly timed and turned the right way up. Slower, and slightly less sharp.', muted:'The pictures are copied without loss, the sound is left out. The clip in your library keeps its sound.' }[$('profile').value] || '';
  look(list.length === 1 ? wanted(list[0]).find(p => p.file && formOf(p.file) === 'mp4')?.file.id : '');
  $('preview').textContent = privacy ? 'Preview hidden for privacy' : names(plan.slice(0,3)) + (plan.length > 3 ? '\n…' : '');
  $('save').textContent = plan.length > 1 ? 'Download ZIP' : 'Download';
  $('move').disabled = $('save').disabled = $('folder').disabled = !plan.length || !!task;
  $('move').disabled = !list.length || !!task;
}
// one clip selected: what is really in its video, and what other programs may not like about it
let looked = '';
async function look(id) {
  if (id === looked) return; looked = id; const box = $('check'); box.hidden = true; if (!id) return;
  const m = await chrome.runtime.sendMessage({type:'look',id}).catch(() => null); if (looked !== id || !m?.ok) return;
  const r = m.r, line = (text,cls) => { const p = document.createElement('p'); p.textContent = text; if (cls) p.className = cls; return p; };
  box.replaceChildren(line(r.label),...r.issues.map(i => line(i.text,'bad')),...(r.issues.length ? [] : [line('Commonly accepted format. Nothing to change.','good')]),...r.notes.map(n => line(n,'note'))); box.hidden = false;
}
const mimeOf = p => audioMode() ? 'audio/wav' : asMp4() ? 'video/mp4' : $('profile').value !== '0' && formOf(p.file || {}) !== 'gif' ? 'video/mp4' : p.make ? (p.make === 'gif' ? 'image/gif' : 'video/mp4') : p.file.mime;
const names = plan => { const used = new Set(); return plan.map((p,i) => clipFilename(p.file ? asFile(p.clip,p.file) : p.clip,{type:mimeOf(p)},$('pattern').value,used,i+1)).join('\n'); };
const PAGE = 200;
let drawn = [], limit = PAGE;
function render() {
  const q = $('q').value.trim().toLowerCase(), filter = $('filter').value;
  const groups = matches?.[filter];
  visible = clips.filter(c => {
    if (groups && !groups.has(c.id)) return false;
    if (filter === 'fav' && !c.fav) return false;
    if (filter === 'large' && c.size <= 25000000) return false;
    if (filter.startsWith('#') && c.collection !== filter.slice(1)) return false;
    return !q || [c.name,...(c.variants || []).map(v => v.name),c.collection,c.tags,c.site,c.fmt].join(' ').toLowerCase().includes(q);
  });
  if (groups) visible.sort((a,b) => groups.get(a.id) - groups.get(b.id));
  drawn = visible.slice(0,limit);
  const nodes = drawn.map(c => {
    const row = document.createElement('label'), check = document.createElement('input');
    const info = document.createElement('div'), name = document.createElement('strong');
    const meta = document.createElement('small'), bytes = document.createElement('span');
    row.className = 'row';
    check.type = 'checkbox'; check.checked = selected.has(c.id); check.disabled = !!task;
    check.onchange = () => { if (check.checked) selected.add(c.id); else selected.delete(c.id); update(); };
    name.dir = 'auto'; name.textContent = name.title = privacy ? 'Private clip' : c.name || 'Untitled';
    meta.textContent = [(c.variants || [c]).map(v => F.typeName(v)+' '+F.size(v.size)).join(' + '),privacy ? '' : c.site,privacy ? '' : c.collection,c.h && Math.min(c.w || c.h,c.h)+'p',c.fav && 'Favourite'].filter(Boolean).join(' · ');
    meta.title = meta.textContent;
    bytes.textContent = size((c.variants || [c]).reduce((n,v) => n+v.size,0));
    info.append(name,meta);
    if (matches) {
      const labels = [];
      if (matches.exact.has(c.id)) labels.push('Identical group ' + matches.exact.get(c.id));
      if (matches.related.has(c.id)) labels.push('Similar preview ' + matches.related.get(c.id));
      if (labels.length) {
        const badge = document.createElement('small');
        badge.className = 'match';
        badge.textContent = labels.join(' · ');
        info.append(badge);
      }
    }
    row.append(check,info,bytes);
    return row;
  });
  $('clips').replaceChildren(...(nodes.length ? nodes : ['No matching clips.']));
  if (visible.length > drawn.length) { const more = document.createElement('div'); more.id = 'more'; more.textContent = 'Showing '+drawn.length+' of '+visible.length; $('clips').append(more); near.observe(more); }
  update();
}
// long lists are added as you reach the end
const near = new IntersectionObserver(l => { if (l.some(e => e.isIntersecting)) { near.disconnect(); limit += PAGE; render(); } }, {rootMargin:'600px'});
async function refresh() {
  const id = ++refreshId;
  const incog = (await chrome.windows.getCurrent()).incognito;
  const [data,prefs] = await Promise.all([chrome.runtime.sendMessage({type:'list',incog}),
    chrome.storage.local.get({privacy:false,downloadPattern:DEFAULT_PATTERN})]);
  if (id !== refreshId) return;
  if (!$('pattern').dataset.dirty) $('pattern').value = prefs.downloadPattern;
  privacy = prefs.privacy;
  clips = data.clips.concat(data.favs).sort((a,b) => b.created-a.created);
  const previous = $('filter').value;
  $('filter').length = 5;
  if (matches && !sameLibrary(matches.source)) {
    matches = null;
    $('exact').disabled = $('related').disabled = true;
    $('scanInfo').textContent = 'Library changed. Scan again to update matches.';
  }
  $('collections').replaceChildren();
  if (!privacy) {
    for (const name of [...new Set(clips.map(c => c.collection).filter(Boolean))].sort()) {
      $('filter').add(new Option(name,'#'+name));
      $('collections').append(new Option(name,name));
    }
  }
  $('filter').value = previous;
  if ($('filter').selectedIndex < 0 || $('filter').selectedOptions[0].disabled) $('filter').selectedIndex = 0;
  const ids = new Set(clips.map(c => c.id));
  for (const key of selected) if (!ids.has(key)) selected.delete(key);
  render();
}
function sameLibrary(source) {
  return source.length === clips.length && source.every((c,i) =>
    c.id === clips[i].id && c.size === clips[i].size && c.thumb === clips[i].thumb);
}
$('scan').onclick = async () => {
  if (task) return;
  task = new AbortController();
  const source = clips;
  const report = n => { $('scanInfo').textContent = 'Comparing ' + n + ' / ' + source.length; };
  report(0);
  $('cancel').hidden = false;
  $('all').disabled = true;
  render();
  try {
    const result = await ClipTools.scan(source, task.signal, report, c => ClipDB.getData(c.id));
    if (!sameLibrary(source)) throw new Error('Library changed. Please scan again.');
    matches = {...result, source};
    $('exact').disabled = !result.groups;
    $('related').disabled = !result.pairs;
    $('scanInfo').textContent = result.groups + ' exact groups · ' + result.pairs + ' possible groups from ' +
      result.compared + ' previews. Use the filter to review matches.' +
      (result.unavailable ? ' Unavailable clips: ' + result.unavailable : '');
    $('filter').value = result.groups ? 'exact' : result.pairs ? 'related' : '';
    $('q').value = '';
  } catch (e) {
    $('scanInfo').textContent = e.name === 'AbortError' ? 'Scan cancelled.' : e.message;
  } finally {
    task = null;
    $('cancel').hidden = true;
    $('all').disabled = false;
    render();
  }
};
$('profile').onchange = $('form').onchange = $('missing').onchange = update;
document.querySelector('.tokens').onclick = e => { const t = e.target.dataset?.token, i = $('pattern'); if (!t) return; const at = i.selectionStart ?? i.value.length; i.setRangeText(t,at,i.selectionEnd ?? at,'end'); i.dispatchEvent(new Event('input')); i.focus(); };
$('all').onchange = () => {
  for (const c of visible) if ($('all').checked) selected.add(c.id); else selected.delete(c.id);
  render();
};
$('filter').onchange = $('q').oninput = () => { limit = PAGE; render(); };
$('pattern').oninput = () => { $('pattern').dataset.dirty = '1'; update(); };
$('apply').onclick = async () => {
  await chrome.storage.local.set({downloadPattern:$('pattern').value.trim() || DEFAULT_PATTERN});
  delete $('pattern').dataset.dirty;
  $('status').textContent = 'Template saved for single and ZIP downloads.';
};
$('move').onclick = async () => {
  const name = $('collection').value.trim();
  const result = await chrome.runtime.sendMessage({type:'collection',ids:[...selected],name});
  if (!result?.ok) return $('status').textContent = 'Could not change collection.';
  $('collection').value = '';
  selected.clear();
  $('status').textContent = name ? 'Collection updated.' : 'Removed from collection.';
  await refresh();
};
// ---- making files. Everything is prepared first; one failing file never spoils the others. ----
function convert(clip, form, extra, signal, note) {
  const job = 'd-'+crypto.randomUUID().slice(0,12);
  return new Promise((ok,no) => {
    const end = (fn,v) => { chrome.runtime.onMessage.removeListener(hear); signal.removeEventListener('abort',stop); fn(v); };
    const stop = () => { chrome.runtime.sendMessage({type:'abort',job}).catch(()=>{}); end(no,signal.reason); };
    const hear = m => {
      if (m?.job !== job) return;
      if (m.type === 'gifJob') note(m.p || 0);
      if (m.type === 'gifJobDone') m.ok ? end(ok,m.id) : end(no,new Error(m.reason || 'conversion failed'));
    };
    chrome.runtime.onMessage.addListener(hear); signal.addEventListener('abort',stop,{once:true});
    chrome.runtime.sendMessage(Object.assign({type:'variant',job,id:picked(clip).id,form,quiet:true},extra)).then(r => {
      if (!r?.ok) end(no,new Error(r?.reason || 'conversion failed')); else if (r.existing) end(ok,r.existing);
    },e => end(no,e));
  });
}
// Smaller and compatible copies are the same verified, cached files Smart Paste uses. Originals stay in the library.
async function prepared(p, mode, signal, note) {
  const mb = Number(mode) || 0; let id = p.file?.id, gif = (p.make || formOf(p.file)) === 'gif', comparison = '';
  const own = mb && gif ? {preset:'target',own:{mb:Math.floor(mb*98)/100}} : {};
  if (mode === 'audio') return {blob:await ClipTools.audio(asFile(p.clip,p.file),signal),comparison};
  if (p.make || mb && gif && p.file.size > mb*1e6) { id = await convert(p.clip,p.make || 'gif',own,signal,note); const m = await ClipDB.getMeta(id); if (p.file) comparison = F.size(p.file.size)+' → '+F.size(m?.size || 0); }
  if (mode === 'muted') {                          // the copy is kept with the clip, like every file made from it
    const heard = !gif && (await chrome.runtime.sendMessage({type:'look',id}).catch(() => null))?.r;
    if (gif) id = await convert(p.clip,'mp4',{id},signal,note); else if (!heard || heard.audio || !/mp4/.test(p.file.mime)) id = await convert(p.clip,'mp4',{id,fx:{mute:true}},signal,note);
    const m = await ClipDB.getMeta(id); return {blob:await ClipDB.getData(id),comparison:(gif ? 'made from the GIF, which has no sound' : heard && !heard.audio ? 'had no sound already' : 'sound removed')+' · '+F.size(m?.size || 0),meta:m};
  }
  const compat = /^(compat|full)$/.test(mode) && mode;
  if (compat || !gif && mb) {
    const token = crypto.randomUUID(), stop = () => chrome.runtime.sendMessage({type:'cancelFit',token}).catch(()=>{});
    signal.addEventListener('abort',stop,{once:true});
    const r = await chrome.runtime.sendMessage({type:'get',fit:'export',id,limit:mb,compat,token}).finally(() => signal.removeEventListener('abort',stop));
    signal.throwIfAborted();
    if (!r?.ref) throw new Error(r?.fitError || 'Could not prepare this file.');
    const blob = await (r.ref.store === 'work' ? ClipDB.workGet(r.ref.key) : ClipDB.getData(r.ref.key));
    if (!blob?.size || mb && blob.size > Math.floor(mb*1e6)) throw new Error('This file failed its size check.');
    return {blob:compat ? new Blob([blob],{type:'video/mp4'}) : blob,comparison:r.comparison};
  }
  const blob = await ClipDB.getData(id);
  if (!blob?.size) throw new Error('This clip has expired. Refresh your selection and try again.');
  if (mb && blob.size > Math.floor(mb*1e6)) throw new Error('This file cannot be made small enough.');
  return {blob,comparison,meta:await ClipDB.getMeta(id)};
}
// written in pieces, then read back from the disk and compared: only then is a file called checked
// One file at a time: written in small parts, then read back and compared. False = the saved copy differs.
async function writeFile(dir,{name,blob},signal,progress) {
  const handle = await dir.getFileHandle(name,{create:true}), writer = await handle.createWritable();
  try {
    for (let i=0; i<blob.size; i+=4194304) {
      signal.throwIfAborted();
      const part = blob.slice(i,i+4194304); await writer.write(part); progress((i+part.size)/blob.size*.8);
    }
    signal.throwIfAborted(); await writer.close();
  } catch (error) { await writer.abort().catch(()=>{}); throw error; }
  const same = await ClipTools.identical(await handle.getFile(),blob,signal); progress(1); return same;
}
let failed = [];
function report(text, bad) { const li = document.createElement('li'); li.textContent = text; if (bad) li.className = 'bad'; $('comparisons').append(li); }
async function start(folder, only) {
  if (task) return;
  const plan = only || selection().flatMap(wanted), mode = $('profile').value, pattern = $('pattern').value; if (!plan.length) return;
  task = new AbortController();
  const {signal} = task; let startTime;
  const progress = (fraction,written) => {
    signal.throwIfAborted(); $('progress').value = fraction;
    const speed = written / Math.max(.1,(performance.now()-startTime)/1000);
    $('status').textContent = Math.floor(fraction*100)+'% · '+size(speed)+'/s';
  };
  failed = []; $('retry').hidden = true;
  $('comparisons').replaceChildren(); $('status').textContent = 'Preparing files…'; $('progress').value = 0;
  $('cancel').hidden = $('progress').hidden = false;
  $('profile').disabled = $('all').disabled = $('pattern').disabled = true;
  render();
  try {
    const dir = folder ? await window.showDirectoryPicker({mode:'readwrite'}) : null, used = new Set(), files = []; let saved = 0;
    if (dir) for await (const name of dir.keys()) { signal.throwIfAborted(); used.add(name.toLowerCase()); }
    for (const [i,p] of plan.entries()) {
      signal.throwIfAborted();
      const title = privacy ? 'File '+(i+1) : p.clip.name || 'Untitled', note = v => { $('progress').value = (i+v)/plan.length; $('status').textContent = 'Preparing '+(i+1)+' of '+plan.length+(v ? ' · '+Math.round(v*100)+'%' : ''); };
      note(0);
      try {
        const r = await prepared(p,mode,signal,note), info = Object.assign({},p.file ? asFile(p.clip,p.file) : p.clip,r.meta ? {w:r.meta.w,h:r.meta.h,mime:r.meta.mime} : {});
        const file = {name:clipFilename(info,r.blob,pattern,used,i+1),blob:r.blob,p};
        if (!dir) files.push(file);
        else {   // saved before the next one is prepared, so finished files stay if you stop here
          if (!await writeFile(dir,file,signal,v => { $('progress').value = (i+v)/plan.length; $('status').textContent = 'Saving '+(i+1)+' of '+plan.length+' · '+Math.round(v*100)+'%'; })) throw new Error('the saved copy does not match');
          saved++;
        }
        if (r.comparison) report(title+' · '+r.comparison);
      } catch (e) { if (signal.aborted) throw e; failed.push(p); report(title+' · '+e.message,true); }
    }
    let text = dir && saved ? saved+(saved === 1 ? ' file' : ' files')+' saved and checked in your folder.' : '';
    if (files.length) {
      startTime = performance.now();
      if (files.length === 1) { saveBlob(files[0].blob,files[0].name); text = 'Handed to your browser for download. Its download list shows when the file is complete.'; }
      else {
        const zip = await ZipStore.write(files,progress); signal.throwIfAborted();
        saveBlob(zip,'Reel-Catcher-'+new Date().toISOString().slice(0,10)+'.zip'); text = 'Handed to your browser for download: a ZIP of '+files.length+' files, with checksums.';
      }
    }
    $('status').textContent = [text,failed.length && failed.length+(failed.length === 1 ? ' file' : ' files')+' failed.'].filter(Boolean).join(' ');
  } catch (e) {
    $('status').textContent = signal.aborted || e.name === 'AbortError' ? 'Cancelled.'+(folder ? ' Completed files remain in the folder.' : '') : e.message;
  } finally {
    task = null;
    $('cancel').hidden = $('progress').hidden = true; $('retry').hidden = !failed.length; $('retry').onclick = () => start(folder,failed.slice());
    $('profile').disabled = $('all').disabled = $('pattern').disabled = false;
    render();
  }
}
$('folder').hidden = !window.showDirectoryPicker;
$('folder').onclick = () => start(true);
$('save').onclick = () => start(false);
$('cancel').onclick = () => task?.abort(new DOMException('Cancelled','AbortError'));
chrome.storage.onChanged.addListener((changes,area) => {
  if (area !== 'local') return;
  if (changes.privacy || changes.clipKeys || changes.clipKeysPriv || changes.libRev || changes.downloadPattern) refresh();
});
refresh().catch(() => { $('status').textContent = 'Cannot load the library. Reopen Downloads.'; });
