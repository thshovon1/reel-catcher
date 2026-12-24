'use strict';
const $ = id => document.getElementById(id);
const selected = new Set();
const size = bytes => (bytes/1e6).toFixed(2)+' MB';
let matches;
const audioMode = () => $('profile').value === 'audio';
let clips = [], visible = [], privacy = true, task, refreshId = 0;
const selection = () => clips.filter(c => selected.has(c.id));

function update() {
  const list = selection();
  const n = visible.filter(c => selected.has(c.id)).length;
  $('all').checked = n > 0 && n === visible.length;
  $('all').indeterminate = n > 0 && n < visible.length;
  $('total').textContent = visible.length+' visible';
  $('count').textContent = list.length ? list.length+' selected · '+size(list.reduce((a,c) => a+c.size,0)) : 'No selection';
  $('scan').disabled = !!task || clips.length < 2;
  $('audioHint').hidden = !audioMode();
  $('preview').textContent = privacy ? 'Preview hidden for privacy' : list.length ? clipFilename(list[0],audioMode() ? {type:'audio/wav'} : null,$('pattern').value) : '';
  $('save').textContent = list.length > 1 ? 'Download ZIP' : 'Download';
  $('move').disabled = $('save').disabled = $('folder').disabled = !list.length || !!task;
}
function render() {
  const q = $('q').value.trim().toLowerCase(), filter = $('filter').value;
  const groups = matches?.[filter];
  visible = clips.filter(c => {
    if (groups && !groups.has(c.id)) return false;
    if (filter === 'fav' && !c.fav) return false;
    if (filter === 'large' && c.size <= 25000000) return false;
    if (filter.startsWith('#') && c.collection !== filter.slice(1)) return false;
    return !q || [c.name,c.collection,c.tags,c.site,c.fmt].join(' ').toLowerCase().includes(q);
  });
  if (groups) visible.sort((a,b) => groups.get(a.id) - groups.get(b.id));
  const nodes = visible.map(c => {
    const row = document.createElement('label'), check = document.createElement('input');
    const info = document.createElement('div'), name = document.createElement('strong');
    const meta = document.createElement('small'), bytes = document.createElement('span');
    row.className = 'row';
    check.type = 'checkbox'; check.checked = selected.has(c.id); check.disabled = !!task;
    check.onchange = () => { if (check.checked) selected.add(c.id); else selected.delete(c.id); update(); };
    name.textContent = privacy ? 'Private clip' : c.name || 'Untitled';
    meta.textContent = [privacy ? '' : c.site,privacy ? '' : c.collection,c.mime,c.h && c.h+'p',c.fav && 'Favourite'].filter(Boolean).join(' · ');
    bytes.textContent = size(c.size);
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
  update();
}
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
$('profile').onchange = update;
$('all').onchange = () => {
  for (const c of visible) if ($('all').checked) selected.add(c.id); else selected.delete(c.id);
  render();
};
$('filter').onchange = $('q').oninput = render;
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
// Use the same verified, cached output as Smart Paste. Keep originals in the library.
function exportReader(limit,signal) {
  if (audioMode()) return clip => {
    $('status').textContent = 'Extracting audio locally…';
    return ClipTools.audio(clip,signal);
  };
  if (!limit) return undefined;
  const token = crypto.randomUUID();
  signal.addEventListener('abort', () => chrome.runtime.sendMessage({type:'cancelFit',token}).catch(()=>{}), {once:true});
  let index = 0;
  return async clip => {
    $('status').textContent = 'Checking file '+(++index)+' · '+limit+' MB limit';
    const result = await chrome.runtime.sendMessage({type:'get',fit:'export',id:clip.id,limit,token});
    signal.throwIfAborted();
    if (!result?.ref) throw new Error(result?.fitError || 'Could not prepare file.');
    if (result.comparison) {
      const note = document.createElement('li');
      note.textContent = 'File ' + index + ' · ' + result.comparison;
      $('comparisons').append(note);
    }
    const {store,key} = result.ref;
    const blob = await (store === 'work' ? ClipDB.workGet(key) : ClipDB.getData(key));
    if (!blob?.size || blob.size > Math.floor(limit*1e6)) throw new Error('File failed size verification.');
    return blob;
  };
}
async function writeFolder(dir,clips,load,signal,progress) {
  const total = clips.reduce((sum,c) => sum + c.size,0);
  let done = 0, written = 0;
  for (const clip of clips) {
    const {name,blob} = await load(clip);
    const handle = await dir.getFileHandle(name,{create:true});
    const writer = await handle.createWritable();
    try {
      for (let i=0; i<blob.size; i+=4194304) {
        signal.throwIfAborted();
        const part = blob.slice(i,i+4194304);
        await writer.write(part);
        written += part.size;
        progress((done + clip.size * ((i + part.size) / blob.size)) / total,written);
      }
      await writer.close();
      done += clip.size;
    } catch (error) {
      await writer.abort().catch(()=>{});
      throw error;
    }
  }
}
async function start(folder) {
  if (task) return;
  task = new AbortController();
  const {signal} = task;
  const list = selection(), pattern = $('pattern').value, limit = Number($('profile').value);
  let startTime;
  const progress = (fraction,written) => {
    signal.throwIfAborted();
    $('progress').value = fraction;
    const speed = written / Math.max(.1,(performance.now()-startTime)/1000);
    $('status').textContent = Math.floor(fraction*100)+'% · '+size(speed)+'/s';
  };
  $('comparisons').replaceChildren();
  $('status').textContent = 'Preparing files…';
  $('progress').value = 0;
  $('cancel').hidden = $('progress').hidden = false;
  $('profile').disabled = $('all').disabled = $('pattern').disabled = true;
  render();
  try {
    const dir = folder ? await window.showDirectoryPicker({mode:'readwrite'}) : null;
    const used = new Set();
    if (dir) for await (const name of dir.keys()) { signal.throwIfAborted(); used.add(name.toLowerCase()); }
    const read = exportReader(limit,signal);
    const load = async clip => {
      const [file] = await clipFiles([clip],pattern,signal,used,read);
      signal.throwIfAborted();
      return file;
    };
    startTime = performance.now();
    if (dir) await writeFolder(dir,list,load,signal,progress);
    else if (list.length === 1) {
      const {blob,name} = await load(list[0]);
      saveBlob(blob,name);
    } else {
      const zip = await ZipStore.write(list,progress,load);
      signal.throwIfAborted();
      saveBlob(zip,'Reel-Catcher-'+new Date().toISOString().slice(0,10)+'.zip');
    }
    $('status').textContent = dir ? 'Saved to your folder.' : 'Handed to your browser for download.';
  } catch (e) {
    $('status').textContent = e.name === 'AbortError' ? 'Cancelled. Completed files remain in the folder.' : e.message;
  } finally {
    task = null;
    $('cancel').hidden = $('progress').hidden = true;
    $('profile').disabled = $('all').disabled = $('pattern').disabled = false;
    render();
  }
}
$('folder').hidden = !window.showDirectoryPicker;
$('folder').onclick = () => start(true);
$('save').onclick = () => start(false);
$('cancel').onclick = () => task?.abort();
chrome.storage.onChanged.addListener((changes,area) => {
  if (area !== 'local') return;
  if (changes.privacy || changes.clipKeys || changes.clipKeysPriv || changes.libRev || changes.downloadPattern) refresh();
});
refresh().catch(() => { $('status').textContent = 'Cannot load the library. Reopen Downloads.'; });
