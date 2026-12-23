'use strict';
const $ = id => document.getElementById(id);
const selected = new Set();
const size = bytes => (bytes/1e6).toFixed(2)+' MB';
let clips = [], visible = [], privacy = true, task, refreshId = 0;
const selection = () => clips.filter(c => selected.has(c.id));

function update() {
  const list = selection();
  const n = visible.filter(c => selected.has(c.id)).length;
  $('all').checked = n > 0 && n === visible.length;
  $('all').indeterminate = n > 0 && n < visible.length;
  $('total').textContent = visible.length+' visible';
  $('count').textContent = list.length ? list.length+' selected · '+size(list.reduce((a,c) => a+c.size,0)) : 'No selection';
  $('preview').textContent = privacy ? 'Preview hidden for privacy' : list.length ? clipFilename(list[0],null,$('pattern').value) : '';
  $('save').textContent = list.length > 1 ? 'Download ZIP' : 'Download';
  $('move').disabled = $('save').disabled = $('folder').disabled = !list.length || !!task;
}
function render() {
  const q = $('q').value.trim().toLowerCase(), filter = $('filter').value;
  visible = clips.filter(c => (!filter || (filter === 'fav' ? c.fav : filter === 'large' ? c.size > 25000000 : c.collection === filter.slice(1))) &&
    (!q || [c.name,c.collection,c.tags,c.site,c.fmt].join(' ').toLowerCase().includes(q)));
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
    info.append(name,meta); row.append(check,info,bytes);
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
  $('filter').length = 3;
  $('collections').replaceChildren();
  if (!privacy) {
    for (const name of [...new Set(clips.map(c => c.collection).filter(Boolean))].sort()) {
      $('filter').add(new Option(name,'#'+name));
      $('collections').append(new Option(name,name));
    }
    $('filter').value = previous;
    if ($('filter').selectedIndex < 0) $('filter').selectedIndex = 0;
  }
  const ids = new Set(clips.map(c => c.id));
  for (const key of selected) if (!ids.has(key)) selected.delete(key);
  render();
}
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
  if (!limit) return undefined;
  const token = crypto.randomUUID();
  signal.addEventListener('abort', () => chrome.runtime.sendMessage({type:'cancelFit',token}).catch(()=>{}), {once:true});
  let index = 0;
  return async clip => {
    $('status').textContent = 'Checking file '+(++index)+' · '+limit+' MB limit';
    const result = await chrome.runtime.sendMessage({type:'get',fit:'export',id:clip.id,limit,token});
    signal.throwIfAborted();
    if (!result?.ref) throw new Error(result?.fitError || 'Could not prepare file.');
    const {store,key} = result.ref;
    const blob = await (store === 'work' ? ClipDB.workGet(key) : ClipDB.getData(key));
    if (!blob?.size || blob.size > Math.floor(limit*1e6)) throw new Error('File failed size verification.');
    return blob;
  };
}
async function writeFolder(dir,files,signal,progress,total) {
  let done = 0;
  for (const {name,blob} of files) {
    signal.throwIfAborted();
    const handle = await dir.getFileHandle(name,{create:true});
    const writer = await handle.createWritable();
    try {
      for (let i=0; i<blob.size; i+=4194304) {
        signal.throwIfAborted();
        const part = blob.slice(i,i+4194304);
        await writer.write(part);
        done += part.size; progress(done/total);
      }
      await writer.close();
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
  const progress = fraction => {
    signal.throwIfAborted();
    $('progress').value = fraction;
    const speed = fraction * total / Math.max(.1,(performance.now()-startTime)/1000);
    $('status').textContent = Math.floor(fraction*100)+'% · '+size(speed)+'/s';
  };
  let total = 0;
  $('status').textContent = 'Preparing files…';
  $('progress').value = 0;
  $('cancel').hidden = $('progress').hidden = false;
  $('profile').disabled = $('all').disabled = $('pattern').disabled = true;
  render();
  try {
    const dir = folder ? await window.showDirectoryPicker({mode:'readwrite'}) : null;
    const used = new Set();
    if (dir) for await (const name of dir.keys()) { signal.throwIfAborted(); used.add(name.toLowerCase()); }
    const files = await clipFiles(list,pattern,signal,used,exportReader(limit,signal));
    startTime = performance.now();
    total = files.reduce((sum,f)=>sum+f.blob.size,0);
    signal.throwIfAborted();
    if (dir) await writeFolder(dir,files,signal,progress,total);
    else if (files.length === 1) saveBlob(files[0].blob,files[0].name);
    else {
      const zip = await ZipStore.write(files,progress);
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
