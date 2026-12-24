// Reel Catcher — clip storage shared by the background worker, the popup and the processing worker.
// 'meta': small records (name, size, thumbnail, expiry, source link…) · 'data': the clip file (Blob)
// 'work': scratch space for files being converted (input/output of the processing worker)
(function (root) {
  const NAME = 'vcp', VER = 3;
  let dbP = null;

  function b64ToU8(s) {
    const bin = atob(s), u = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
    return u;
  }

  function open() {
    if (dbP) return dbP;
    dbP = new Promise((res, rej) => {
      let abandoned = false;
      const r = indexedDB.open(NAME, VER);
      r.onupgradeneeded = () => {
        const d = r.result, t = r.transaction;
        for (const s of ['meta', 'data', 'work']) if (!d.objectStoreNames.contains(s)) d.createObjectStore(s);
        if (d.objectStoreNames.contains('clips')) {          // 1.x stored everything (base64) in one record
          const old = t.objectStore('clips'), m = t.objectStore('meta'), da = t.objectStore('data');
          old.openCursor().onsuccess = ev => {
            const c = ev.target.result;
            if (!c) { d.deleteObjectStore('clips'); return; }
            const v = c.value;
            if (v && v.id && typeof v.data === 'string') {
              try {
                const blob = new Blob([b64ToU8(v.data)], { type: v.mime || 'video/mp4' });
                const meta = Object.assign({}, v); delete meta.data; meta.size = blob.size;
                m.put(meta, v.id); da.put(blob, v.id);
              } catch (_) {}
            }
            c.continue();
          };
        }
      };
      r.onsuccess = () => {
        const d = r.result;
        if (abandoned) { d.close(); return; }
        d.onversionchange = () => { d.close(); dbP = null; };
        d.onclose = () => { dbP = null; };
        res(d);
      };
      r.onerror = () => { if (abandoned) return; dbP = null; rej(r.error); };
      r.onblocked = () => { abandoned = true; dbP = null; rej(new Error('storage is busy — close other Reel Catcher windows')); };
    });
    return dbP;
  }

  const full = e => e && e.name === 'QuotaExceededError' ? Object.assign(new Error('Your storage is full. Free some space in Library manager → Storage, then try again.'), { name: 'QuotaExceededError', code: 'full' }) : e;
  async function tx(stores, mode, fn) {
    const d = await open();
    return new Promise((res, rej) => {
      const t = d.transaction(stores, mode);
      const s = Array.isArray(stores) ? stores.map(n => t.objectStore(n)) : [t.objectStore(stores)];
      let rq;
      try { rq = fn(...s); } catch (err) { t.abort(); rej(full(err)); return; }
      t.oncomplete = () => res(rq && 'result' in rq ? rq.result : rq);
      t.onerror = () => rej(full(t.error));
      t.onabort = () => rej(full(t.error) || new Error('storage aborted'));
    });
  }

  root.ClipDB = {
    fitKey: /^fit:(?:tg|h264aac|h264full|b[0-9]{1,9}-(?:balanced|detail|compact)-[01]):[\w-]{2,60}$/,
    // gentle: in portions inside one transaction (so still one consistent picture), for housekeeping. It takes a fifth longer, but the
    // panel's saved first screen can be read in between; with 10,000 clips one big read keeps it waiting for up to half a second.
    allMeta: gentle => tx('meta', 'readonly', m => {
      if (gentle !== true) return m.getAll();
      const out = [], N = 500, more = after => { m.getAll(after === null ? null : IDBKeyRange.lowerBound(after, true), N).onsuccess = e => {
        const a = e.target.result, last = a.length === N ? a[N - 1]?.id : null; for (const c of a) out.push(c);
        if (a.length < N) return;
        if (typeof last === 'string' && (after === null || last > after)) more(last); else { out.length = 0; m.getAll().onsuccess = r => { for (const c of r.target.result) out.push(c); }; }
      }; };
      more(null); return { result: out };
    }).then(a => a || []),
    // the n records with the highest ids, newest ids first; reads nothing else
    newest: n => open().then(d => new Promise((res, rej) => {
      const out = [], rq = d.transaction('meta').objectStore('meta').openCursor(null, 'prev');
      rq.onsuccess = () => { const c = rq.result; if (!c || out.length >= n) return res(out); out.push(c.value); c.continue(); }; rq.onerror = () => rej(rq.error);
    })),
    getMeta: id => tx('meta', 'readonly', m => m.get(id)),
    getMany: ids => open().then(d => new Promise((res, rej) => {
      const t = d.transaction('meta'), s = t.objectStore('meta'), out = []; ids.forEach((id, k) => { s.get(id).onsuccess = e => { out[k] = e.target.result; }; });
      t.oncomplete = () => res(out); t.onerror = t.onabort = () => rej(t.error);
    })),
    putMany: clips => tx('meta', 'readwrite', m => { for (const c of clips) m.put(c, c.id); }),
    putMeta: meta => tx('meta', 'readwrite', m => m.put(meta, meta.id)),
    getData: id => tx('data', 'readonly', d => d.get(id)),
    put: (meta, blob) => tx(['meta', 'data'], 'readwrite', (m, d) => { d.put(blob, meta.id); m.put(meta, meta.id); return null; }),
    // Never leave expired metadata paired with a full video after a failed write.
    expire: clips => tx(['meta', 'data'], 'readwrite', (m, d) => {
      for (const c of clips) { m.put(c, c.id); d.delete(c.id); }
    }),
    del: ids => tx(['meta', 'data'], 'readwrite', (m, d) => { ids.forEach(i => { m.delete(i); d.delete(i); }); return null; }),
    workGet: k => tx('work', 'readonly', w => w.get(k)),
    workPut: (k, blob) => tx('work', 'readwrite', w => w.put(blob, k)),
    workDel: ks => tx('work', 'readwrite', w => { ks.forEach(k => w.delete(k)); return null; }),
    workKeys: () => tx('work', 'readonly', w => w.getAllKeys()).then(a => a || []),
    wipeAll: () => tx(['meta', 'data', 'work'], 'readwrite', (m, d, w) => { m.clear(); d.clear(); w.clear(); return null; })
  };

  root.VCP_DEFAULTS = { ttlMin: 120, slots: 5, wipeOnClose: false, gifFmt: 'gif', gifQ: 'std',
    btnPos: 'tl', btnCustom: null, btnHide: false, btnShow: '', tgMode: false, tgFit: true,
    oneShot: false, afterPaste: '', privacy: false, noMeta: false, rgLinkQ: 'sd',
    smartPaste: true, smartMB: 24.99, smartPrep: false, smartQuality: 'balanced', smartRepair: true,
    dockEnabled: false, theme: 'system', accent: '',
    fitRules: 'discord.com 10',                    // "site  MB" per line: clips are shrunk to this when pasted there
    hookOff: 'meet.google.com\nzoom.us\nteams.microsoft.com\nteams.live.com\nnetflix.com\nprimevideo.com\ndisneyplus.com\nopen.spotify.com',
    onFail: 'short', recMax: 180, preferSpeed: false, workerCap: false,
    warnResend: true, notifyDone: true, actionOpens: 'popup',   // 2.10: the toolbar button opens the popup or the side panel              // 2.9: "already sent here" warning · notice when a background copy ends
    updateUrl: '',
    // 5.0
    ctrlStyle: 'dual', defForm: 'auto', siteForms: '', gifPreset: '', gifTargetMB: 10, gifLoop: 0, gifCustom: { side: 480, fps: 15, colors: 255, dither: true },
    keepSource: true, keepSourceMB: 100, workMode: 'balanced', pasteForm: 'original', pasteForms: '', pasteConfirm: false, trashKeep: 60, convHistory: true,
    hoverPreview: true, btnOpacity: 100, btnAvoid: true, btnSites: {}, formKeys: {}, dlGlobal: 4, dlHost: 2, dlRetries: 3 };
})(typeof self !== 'undefined' ? self : this);
