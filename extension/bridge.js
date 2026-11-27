// Reel Catcher — transfer frame. A hidden frame of the extension's own origin that a page's Reel Catcher script
// opens, so clip files move between the page and the library as Blobs (no base64, no 8 MB pieces, nothing held
// in the background worker's memory).
// Safety: this page can be framed by any website, so it does nothing until it is handed a one-time pass that the
// background worker issued to the Reel Catcher script of this very tab. A website has no way to get such a pass.
(() => {
  const MAX = 200 * 1048576, PUT_KEY = /^in:[\w-]{4,80}$/, FIT_KEY = /^fit:[\w.]{1,12}:[\w-]{2,60}$/;
  let port = null, tries = 0;
  addEventListener('message', async ev => {
    const d = ev.data;
    if (port || tries >= 3 || ev.source !== parent || !d || d.vcp !== 'bridge' || typeof d.nonce !== 'string' || !ev.ports || !ev.ports[0]) return;
    tries++;
    const p = ev.ports[0];
    let ok = false;
    try { const r = await chrome.runtime.sendMessage({ type: 'bridgeCheck', nonce: d.nonce }); ok = !!(r && r.ok); } catch (_) {}
    if (!ok || port) { try { p.postMessage({ ready: false }); p.close(); } catch (_) {} return; }
    port = p;
    p.onmessage = async e => {
      const m = e.data || {};
      try {
        if (m.op === 'get') {
          const key = String(m.key || '');
          const blob = m.store === 'data' ? await ClipDB.getData(key) : m.store === 'work' && FIT_KEY.test(key) ? await ClipDB.workGet(key) : null;
          if (!blob) throw new Error('not found');
          p.postMessage({ id: m.id, ok: true, blob });
        } else if (m.op === 'put') {
          if (!PUT_KEY.test(String(m.key)) || !(m.blob instanceof Blob)) throw new Error('bad request');
          if (m.blob.size > MAX) throw new Error('file too large (limit ' + MAX / 1048576 + ' MB)');
          await ClipDB.workPut(m.key, m.blob);
          p.postMessage({ id: m.id, ok: true });
        } else throw new Error('unknown request');
      } catch (err) { try { p.postMessage({ id: m.id, ok: false, reason: String(err && err.message || err) }); } catch (_) {} }
    };
    p.postMessage({ ready: true });
  });
})();
