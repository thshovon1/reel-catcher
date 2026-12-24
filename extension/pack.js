// Reel Catcher — clip packs: export favourites to one .zip, import a pack into favourites.
(() => {
  const $ = id => document.getElementById(id);
  const MB = 1048576, MAX_FILE = 200 * MB;
  const mb = n => (n / MB).toFixed(n < 10 * MB ? 1 : 0) + ' MB';
  const say = (id, text, cls) => { const e = $(id); e.textContent = text; e.className = 'msg' + (cls ? ' ' + cls : ''); };
  const bar = (k, p) => { $(k + 'Track').style.display = p === null ? 'none' : 'block'; if (p !== null) $(k + 'Bar').style.width = Math.round(Math.max(0, Math.min(1, p)) * 100) + '%'; };
  const safe = s => String(s || '').replace(/[^\x20-\x7E]/g, '').replace(/[\\/:*?"<>|]+/g, '').trim().slice(0, 50);
  const extOf = m => /gif/.test(m) ? 'gif' : /webm/.test(m) ? 'webm' : 'mp4';
  const OK_MIME = /^(video\/(mp4|webm)|image\/gif)$/, OK_THUMB = /^data:image\/[a-z]+;base64,[A-Za-z0-9+/=]+$/;
  const privateWindow = chrome.windows.getCurrent().then(w => !!w.incognito, () => false);
  // Backups never silently include private clips. A private window can export
  // them only when they were explicitly selected in that window.
  const active = c => c && c.id && !c.deletedAt && !c.expiredAt && (!c.expires || c.expires > Date.now());
  const source = value => {
    if (typeof value !== 'string' || value.length > 2000) return '';
    try {
      const url = new URL(value);
      return /^https?:$/.test(url.protocol) && !url.username && !url.password ? url.href : '';
    } catch (_) { return ''; }
  };
  const validHeader = (bytes, mime) => {
    const header = String.fromCharCode(...bytes);
    if (mime === 'image/gif') return /^GIF8[79]a/.test(header);
    if (mime === 'video/webm') return header.startsWith('\x1A\x45\xDF\xA3');
    return /^(ftyp|styp|moov|mdat|free|wide)$/.test(header.slice(4, 8));
  };

  // pack.html?ids=a,b,c: export the clips chosen in the popup (select mode) instead of the favourites
  const chosen = (new URLSearchParams(location.search).get('ids') || '').split(',').filter(x => /^[A-Za-z0-9]{2,40}$/.test(x));
  if (chosen.length) $('expHead').textContent = 'Export the clips you selected';
  async function favs() {
    return (await ClipDB.allMeta()).filter(c => active(c) && c.fav && !c.incog).sort((a, b) => b.created - a.created);
  }
  async function toExport() {
    if (!chosen.length) return favs();
    const want = new Set(chosen), priv = await privateWindow;
    return (await ClipDB.allMeta()).filter(c => active(c) && want.has(c.id) && (!c.incog || priv)).sort((a, b) => b.created - a.created);
  }
  async function count() {
    const f = await toExport(), what = chosen.length ? 'selected clip' : 'favourite';
    $('expInfo').textContent = f.length ? f.length + ' ' + what + (f.length === 1 ? '' : 's') + ' · ' + mb(f.reduce((a, c) => a + (c.size || 0), 0))
      : chosen.length ? 'The clips you selected are gone (they may have expired).' : 'No favourites yet — press ☆ on a clip in the popup first.';
    $('exp').disabled = !f.length;
  }

  $('exp').onclick = async () => {
    $('exp').disabled = true; say('expMsg', 'Packing…'); bar('exp', 0);
    try {
      const withLinks = $('withLinks').checked, list = await toExport(), files = [], clips = [];
      for (const c of list) {
        const blob = await ClipDB.getData(c.id);
        if (!blob) continue;
        const file = 'clips/' + String(files.length + 1).padStart(3, '0') + '-' + (safe(c.name) || 'clip') + '.' + extOf(blob.type || c.mime);
        files.push({ name: file, blob });
        clips.push({ file, name: c.name || 'Clip', collection: c.collection || '', tags: c.tags || '', kind: c.kind === 'gif' ? 'gif' : 'video', mime: blob.type || c.mime || 'video/mp4',
          info: c.info || '', thumb: withLinks ? (c.thumb || '') : '', src: withLinks ? (c.src || '') : '', rg: withLinks ? (c.rg || '') : '' });
      }
      if (!files.length) throw new Error('nothing to export');
      const head = { app: 'reel-catcher', pack: 1, made: new Date().toISOString().slice(0, 10), clips };
      files.unshift({ name: 'pack.json', blob: new Blob([JSON.stringify(head, null, 1)], { type: 'application/json' }) });
      const zip = await ZipStore.write(files, p => bar('exp', p));
      const a = document.createElement('a');
      a.href = URL.createObjectURL(zip);
      a.download = 'reel-catcher-pack-' + head.made + '.zip';
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 120000);
      say('expMsg', '✓ Pack saved: ' + clips.length + ' clip' + (clips.length === 1 ? '' : 's') + ' · ' + mb(zip.size), 'ok');
    } catch (e) { say('expMsg', 'Could not make the pack: ' + (e && e.message || e), 'bad'); }
    bar('exp', null); count();
  };

  $('imp').onclick = () => $('file').click();
  $('file').onchange = async () => {
    const file = $('file').files[0]; $('file').value = '';
    if (!file) return;
    $('imp').disabled = true; say('impMsg', 'Reading the pack…'); bar('imp', 0);
    let added = 0, skipped = 0, bad = 0;
    try {
      const entries = await ZipStore.read(file);
      const idx = entries.find(e => e.name === 'pack.json');
      if (!idx || idx.blob.size > 20 * MB) throw new Error('this is not a Reel Catcher pack');
      let head;
      try { head = JSON.parse(await idx.blob.text()); } catch (_) { throw new Error('the pack\'s list of clips is damaged'); }
      if (!head || head.app !== 'reel-catcher' || head.pack !== 1 || !Array.isArray(head.clips) || head.clips.length >= entries.length) throw new Error('this is not a Reel Catcher pack');
      const by = new Map(entries.map(e => [e.name, e.blob]));
      if (by.size !== entries.length || entries.reduce((sum, e) => sum + e.blob.size, 0) > file.size)
        throw new Error('the pack index contains duplicate or overlapping files');
      by.delete('pack.json');
      const priv = await privateWindow;
      const have = new Set((await favs()).map(c => (c.name || '') + '|' + c.size));
      const now = Date.now();
      for (let i = 0; i < head.clips.length; i++) {
        const c = head.clips[i] || {}, raw = by.get(c.file);
        by.delete(c.file);
        bar('imp', i / head.clips.length);
        const type = typeof c.mime === 'string' ? c.mime.split(';')[0].trim().toLowerCase() : '';
        const mime = OK_MIME.test(type) ? type : '';
        if (!raw || !mime || !raw.size || raw.size > MAX_FILE) { bad++; continue; }
        const name = String(c.name || 'Clip').slice(0, 80);
        if (have.has(name + '|' + raw.size)) { skipped++; continue; }
        const blob = raw.slice(0, raw.size, mime);
        const sig = new Uint8Array(await blob.slice(0, 12).arrayBuffer());
        if (!validHeader(sig, mime)) { bad++; continue; }
        await ClipDB.put({ id: 'c' + crypto.randomUUID().replaceAll('-', ''), incog: priv, kind: c.kind === 'gif' ? 'gif' : 'video', mime, size: blob.size, info: String(c.info || '').slice(0, 120),
          created: now - i, name, collection: String(c.collection || '').slice(0,48), tags: String(c.tags || '').slice(0, 120), fav: true, expires: null, key: '', converting: 0,
          thumb: typeof c.thumb === 'string' && c.thumb.length < 200000 && OK_THUMB.test(c.thumb) ? c.thumb : '',
          src: source(c.src), rg: typeof c.rg === 'string' && /^[a-z0-9]{3,60}$/i.test(c.rg) ? c.rg : '' }, blob);
        have.add(name + '|' + raw.size); added++;
      }
      try { await chrome.runtime.sendMessage({ type: 'poke' }); } catch (_) {}
      say('impMsg', '✓ ' + added + ' clip' + (added === 1 ? '' : 's') + ' added to favourites' + (skipped ? ' · ' + skipped + ' already there' : '') + (bad ? ' · ' + bad + ' could not be read' : ''), added || skipped ? 'ok' : 'bad');
    } catch (e) { say('impMsg', 'Could not import: ' + (e && e.message || e) + (added ? ' (' + added + ' were added before it stopped)' : ''), 'bad'); }
    bar('imp', null); $('imp').disabled = false; count();
  };
  privateWindow.then(priv => { if (priv) $('imp').parentElement.previousElementSibling.textContent = 'Imported clips expire when the last private window closes.'; });
  count();
})();
