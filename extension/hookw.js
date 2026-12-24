// Runs in the page (MAIN world), after hook.js: some players feed their video from a Web Worker (Media Source in a
// worker), where hook.js can't see it. Workers the page starts are wrapped so the same capture core runs inside
// them first; the page side asks them for their data through a private message port when a copy needs it.
// Registered separately (Settings → "Capture inside page workers") so it can be switched off if a site misbehaves.
(() => {
  const ext = window.__vcpExt;
  if (!ext || window.__vcpHookW || typeof Worker === 'undefined' || typeof MessageChannel === 'undefined') return;
  Object.defineProperty(window, '__vcpHookW', { value: true });

  // inside the worker: the real script was loaded from a blob address, so make relative addresses, location and
  // importScripts behave as if it had been loaded from its own address; then answer the page side's questions
  function workerPart(SRC, core) {
    try {
      const base = new URL(SRC), abs = u => { try { return new URL(String(u), base).href; } catch (_) { return u; } };
      try { Object.defineProperty(self, 'location', { configurable: true, get: () => Object.assign(new URL(SRC), { toString: () => SRC }) }); } catch (_) {}
      const oImport = self.importScripts;
      if (oImport) self.importScripts = function (...u) { return oImport.apply(self, u.map(abs)); };
      const oFetch = self.fetch;
      if (oFetch) self.fetch = function (input, init) { return oFetch.call(self, typeof input === 'string' ? abs(input) : input, init); };
      if (self.XMLHttpRequest) {
        const oOpen = XMLHttpRequest.prototype.open;
        XMLHttpRequest.prototype.open = function (m, u, ...r) { return oOpen.call(this, m, abs(u), ...r); };
      }
      if (self.Worker) {
        const OW = self.Worker;
        self.Worker = function (u, o) { return new OW(typeof u === 'string' ? abs(u) : u, o); };
        self.Worker.prototype = OW.prototype;
      }
    } catch (_) {}
    const own = ev => {
      const d = ev.data;
      if (!d || !d.__rcPort || !(d.__rcPort instanceof MessagePort)) return;
      ev.stopImmediatePropagation();
      self.removeEventListener('message', own, true);
      const port = d.__rcPort;
      port.onmessage = m => {
        const q = m.data || {};
        try {
          if (q.op === 'list') {
            port.postMessage({ id: q.id, list: core.entries.map(e => {
              const ms = e.ms && e.ms.deref();
              return { id: e.id, duration: ms ? ms.duration : NaN, bytes: e.bytes, t: e.t, live: !!e.live, cut: !!e.cut,
                bufs: e.bufs.map(b => ({ has: b.gens.some(g => g.media.length), seen: b.seen || [] })) };
            }) });
          } else if (q.op === 'get') {
            const e = core.entries.find(x => x.id === q.eid);
            if (!e) return port.postMessage({ id: q.id, entry: null });
            // a copy is sent (the worker keeps its own, the player may still need it)
            port.postMessage({ id: q.id, entry: { id: e.id, live: !!e.live, cut: !!e.cut, bufs: e.bufs.map(b => ({ mime: b.mime,
              gens: b.gens.map(g => ({ key: g.key, init: g.init, media: g.media, bytes: g.bytes, webm: g.webm, t: g.t })) })) } });
          }
        } catch (err) { port.postMessage({ id: q.id, error: String(err && err.message || err) }); }
      };
    };
    self.addEventListener('message', own, true);
  }

  const ports = [];
  const ask = (port, q) => new Promise(res => {
    const id = Math.random().toString(36).slice(2);
    const to = setTimeout(() => { port.removeEventListener('message', h); res(null); }, 8000);
    const h = m => { if (m.data && m.data.id === id) { clearTimeout(to); port.removeEventListener('message', h); res(m.data); } };
    port.addEventListener('message', h); port.start();
    port.postMessage(Object.assign({ id }, q));
  });
  const pickIn = async D => {
    let best = null;
    for (const p of ports) {
      const r = await ask(p, { op: 'list' });
      for (const e of (r && r.list) || []) {
        if (!e.bytes && !e.live) continue;
        if (isFinite(D) && isFinite(e.duration) && Math.abs(e.duration - D) >= 1.5) continue;
        if (!best || e.t > best.e.t) best = { p, e };
      }
    }
    return best;
  };
  ext.addProvider({
    async status(D) { const b = await pickIn(D); return b ? b.e : null; },
    async find(D, wantWorker) {
      let best = null;
      for (const p of ports) {
        const r = await ask(p, { op: 'list' });
        for (const e of (r && r.list) || []) {
          if (!e.bytes && !e.live) continue;
          const okLen = !isFinite(D) || !isFinite(e.duration) || Math.abs(e.duration - D) < 1.5;
          if (!okLen) continue;
          if (!best || e.t > best.e.t) best = { p, e };
        }
      }
      if (!best) return null;
      const r = await ask(best.p, { op: 'get', eid: best.e.id });
      const e = r && r.entry;
      if (!e) return null;
      e.bufs.forEach(b => { b.sb = null; b.cur = null; });   // no SourceBuffer here: gaps can't be evicted, only refilled
      e.worker = true;
      return e;
    }
  });

  let blobOk = true;
  try { document.addEventListener('securitypolicyviolation', e => { if (/^blob/.test(e.blockedURI || '') || e.violatedDirective && /worker/.test(e.violatedDirective)) blobOk = false; }, true); } catch (_) {}
  const OW = window.Worker, oPost = OW.prototype.postMessage, oCreate = URL.createObjectURL.bind(URL), oRevoke = URL.revokeObjectURL.bind(URL);
  // A page may start a worker from a blob address and revoke that address right away (allowed: the browser has already
  // read it). Our replacement worker reads it a moment later, so that revoke would kill the page's worker (Facebook's
  // chat could not send pictures). Revoking a blob address one of our workers still has to load waits a little.
  const loading = new Map();                     // blob address -> time it was handed to one of our workers
  const oRevokeDesc = Object.getOwnPropertyDescriptor(URL, 'revokeObjectURL');
  try {
    Object.defineProperty(URL, 'revokeObjectURL', Object.assign({}, oRevokeDesc, { value: function revokeObjectURL(u) {
      try {
        const at = loading.get(String(u));
        if (at !== undefined) { loading.delete(String(u)); setTimeout(() => { try { oRevoke(u); } catch (_) {} }, Math.max(0, 30000 - (Date.now() - at))); return; }
      } catch (_) {}
      return oRevoke(u);
    } }));
  } catch (_) {}
  function RcWorker(url, opts) {
    if (!new.target) return OW.apply(this, arguments);   // (throws, as the original does)
    const plain = () => Reflect.construct(OW, [url, opts], new.target);
    if (!blobOk) return plain();
    let src;
    try { src = new URL(url instanceof URL ? url.href : String(url), location.href); } catch (_) { return plain(); }
    // only workers the page itself could start: same site, or made from its own blob/data
    if (!(src.origin === location.origin || src.protocol === 'blob:')) return plain();
    if (src.protocol === 'data:') return plain();
    // module workers are left alone: their code would load after the page's first messages, which are then lost
    if (opts && opts.type === 'module') return plain();
    const module = false;
    const S = JSON.stringify(src.href);
    const code = 'const __rcCore=(' + ext.coreSrc + ')(self);(' + workerPart.toString() + ')(' + S + ',__rcCore);' +
      (module ? 'await import(' + S + ');' : 'importScripts(' + S + ');');
    let w, bu;
    if (src.protocol === 'blob:') { loading.set(src.href, Date.now()); setTimeout(() => loading.delete(src.href), 30000); }
    try {
      bu = oCreate(new Blob([code], { type: 'text/javascript' }));
      w = Reflect.construct(OW, [bu, opts], new.target);
    } catch (_) { blobOk = false; return plain(); }
    setTimeout(() => { try { oRevoke(bu); } catch (_) {} }, 60000);
    try {
      const ch = new MessageChannel();
      oPost.call(w, { __rcPort: ch.port1 }, [ch.port1]);
      ports.push(ch.port2);
      if (ports.length > 24) ports.shift();
    } catch (_) {}
    return w;
  }
  RcWorker.prototype = OW.prototype;
  Object.setPrototypeOf(RcWorker, OW);
  try { Object.defineProperty(RcWorker, 'name', { value: 'Worker' }); } catch (_) {}
  RcWorker.toString = () => OW.toString();
  window.Worker = RcWorker;
})();
