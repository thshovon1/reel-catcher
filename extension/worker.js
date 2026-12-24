// Reel Catcher — converter worker. proc.js keeps every 4.0 operation; 'convert' and 'measure' are the 5.0 engine.
importScripts('proc.js', 'formats.js', 'frame-reader.js');
(() => {
  const legacy = self.onmessage, running = new Map();
  let ready = false;
  self.onmessage = async ev => {
    const m = ev.data || {};
    if (m.op === 'cancel') { running.get(m.job)?.abort(); return legacy(ev); }
    if (m.op === 'info') {                         // length, frame rate and sound of a file, without decoding it
      try {
        const i = await RCCore.analyze(m.blob), s = await i.v.computePacketStats(300);
        postMessage({ type: 'info', job: m.job, ok: true, r: { dur: i.dur, w: i.w, h: i.h, fps: s.averagePacketRate || 0, audio: i.a ? i.a.codec || 'unknown' : '', aac: i.aac } });
      } catch (e) { postMessage({ type: 'info', job: m.job, ok: false, reason: String(e && e.message || e) }); }
      return;
    }
    if (m.op !== 'convert' && m.op !== 'measure' && m.op !== 'look') return legacy(ev);
    const ctl = new AbortController(); running.set(m.job, ctl);
    let last = 0;
    const progress = (text, p) => { ctl.signal.throwIfAborted(); const now = Date.now(); if (now - last > 180) { last = now; postMessage({ type: 'progress', job: m.job, text, p }); } };
    const t0 = performance.now();
    try {
      if (!ready) { importScripts('gif-engine.js', 'mp4-check.js', 'clip-engine.js'); ready = true; }
      const blob = m.blob || (m.inKey ? await ClipDB.workGet(m.inKey) : await ClipDB.getData(m.id));
      if (!blob) throw new Error('that clip is gone (it may have expired)');
      if (m.op === 'look') { postMessage({ type: 'measure', job: m.job, ok: true, r: await Mp4Check.look(blob) }); return; }   // what is in this file
      if (m.op === 'measure') { postMessage({ type: 'measure', job: m.job, ok: true, r: await ClipEngine.measure(blob, m, ctl.signal) }); return; }
      const r = await ClipEngine.convert(blob, m, progress, ctl.signal);
      ctl.signal.throwIfAborted();
      if (!r.blob.size) throw new Error('the converted file is empty');
      if (m.outKey) await ClipDB.workPut(m.outKey, r.blob);
      ctl.signal.throwIfAborted();
      postMessage({ type: 'done', job: m.job, ok: true, outKey: m.outKey, kind: m.to === 'gif' ? 'gif' : 'video', mime: r.blob.type, size: r.blob.size, info: r.info, note: r.note || '',
        thumb: await RCCore.thumb(r.blob), w: r.w, h: r.h, dur: r.dur, facts: r.facts, blob: m.blob && !m.outKey ? r.blob : undefined, times: { convert: Math.round(performance.now() - t0) } });
    } catch (e) {
      const cancelled = ctl.signal.aborted;
      if (m.outKey) await ClipDB.workDel([m.outKey]).catch(() => {});
      postMessage({ type: m.op === 'convert' ? 'done' : 'measure', job: m.job, ok: false, cancelled, reason: cancelled ? 'Cancelled' : String(e && e.message || e), code: e && e.code });
    } finally {
      running.delete(m.job);
      if (m.inKey) ClipDB.workDel([m.inKey]).catch(() => {});
    }
  };
})();
