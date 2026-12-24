const { serve, launch, waitFor, check, fails } = require('./harness');
(async () => {
  const { srv, base } = await serve();
  const { ctx, sw, id } = await launch(require('path').join(require('./harness').TMP, 'prof-s5'));
  const ext = 'chrome-extension://' + id + '/';
  await sw.evaluate(async b => {
    const put = async (cid, file, name) => {
      const blob = new Blob([await (await fetch(b + '/' + file)).arrayBuffer()], { type: 'video/mp4' });
      await ClipDB.put({ id: cid, kind: 'video', mime: 'video/mp4', size: blob.size, created: Date.now(), name, src: 'https://example.com/' + cid, key: 'k-' + cid, expires: Date.now() + 3600e3 }, blob);
    };
    await chrome.storage.local.set({ slots: 20 });     // this suite makes many parts; keep the source clips in the list
    await put('cBLUE', 'blue.mp4', 'Blue clip'); await put('cREEL', 'reel.mp4', 'Reel');
    refresh();
  }, base);
  const ed = await ctx.newPage(); ed.on('pageerror', e => console.log('EDITOR ERR', e.message));
  await ed.setViewportSize({ width: 1000, height: 1100 });
  await ed.goto(ext + 'editor.html?id=cBLUE');
  await ed.waitForFunction(() => document.getElementById('stageMsg').style.display === 'none', null, { timeout: 15000 });
  await ed.waitForFunction(() => /MB|KB/.test(document.getElementById('est').textContent), null, { timeout: 20000 });
  // a helper worker in the editor page to inspect results
  const inspect = cid => ed.evaluate(async cid => {
    const blob = await ClipDB.getData(cid), m = await ClipDB.getMeta(cid);
    const w = new Worker('proc.js');
    const r = await new Promise(res => { w.onmessage = ev => { if (ev.data.type === 'probe') res(ev.data); }; w.postMessage({ op: 'probe', job: 'x', blob }); });
    w.terminate();
    return Object.assign({ mime: blob.type, size: blob.size, info: m.info, name: m.name, key: m.key }, r.r || { err: r.reason });
  }, cid);
  const gifFacts = cid => ed.evaluate(async cid => {
    const u = new Uint8Array(await (await ClipDB.getData(cid)).arrayBuffer());
    const w = u[6] | u[7] << 8, h = u[8] | u[9] << 8; let p = 13, dur = 0, frames = 0, delay = 0;
    if (u[10] & 0x80) p += 3 * (1 << ((u[10] & 7) + 1));
    const skip = () => { while (p < u.length) { const n = u[p++]; if (!n) break; p += n; } };
    while (p < u.length) { const b = u[p++]; if (b === 0x3B) break;
      if (b === 0x21) { const l = u[p++]; if (l === 0xF9) delay = u[p + 2] | u[p + 3] << 8; skip(); }
      else if (b === 0x2C) { const pf = u[p + 8]; p += 9; if (pf & 0x80) p += 3 * (1 << ((pf & 7) + 1)); p++; skip(); frames++; dur += delay <= 1 ? 10 : delay; delay = 0; } else break; }
    return { w, h, dur: dur / 100, frames };
  }, cid);
  const newest = async () => (await sw.evaluate(async () => (await state()).live.sort((a, b) => b.created - a.created)[0].id));
  const make = async (btn) => {
    const before = await newest();
    await ed.click(btn);
    await ed.waitForFunction(() => document.getElementById('done').style.display === 'flex' || document.getElementById('err').style.display === 'block', null, { timeout: 90000 });
    const err = await ed.evaluate(() => document.getElementById('err').style.display === 'block' ? document.getElementById('err').textContent : '');
    if (err) return { err };
    const nid = await ed.evaluate(() => document.getElementById('done').dataset.id);
    await ed.click('#again');
    return { id: nid, changed: nid !== before };
  };

  // 1. studio controls
  check('studio panel shown', await ed.locator('#studio').isVisible());
  await ed.click('#cropSeg button[data-v="1"]');
  const box = await ed.locator('#cropBox').boundingBox(), vb = await ed.locator('#v').boundingBox();
  check('1:1 crop frame drawn over the video (square, full height)', box && Math.abs(box.width - box.height) < 2 && Math.abs(box.height - vb.height) < 2, { box, vb });
  check('size shows the cropped GIF size', /→ \d+×\d+/.test(await ed.textContent('#dims')) && (() => true)(), await ed.textContent('#dims'));
  const [dw, dh] = (await ed.textContent('#dims')).match(/(\d+)×(\d+)/).slice(1).map(Number);
  check('…and it is square', dw === dh, dw + '×' + dh);
  // drag the frame to the left edge
  await ed.mouse.move(box.x + box.width / 2, box.y + box.height / 2); await ed.mouse.down();
  await ed.mouse.move(box.x - 400, box.y + box.height / 2, { steps: 5 }); await ed.mouse.up();
  const box2 = await ed.locator('#cropBox').boundingBox();
  check('dragging moves the crop frame (stops at the edge)', Math.abs(box2.x - vb.x) < 2, { x: box2.x, vx: vb.x });
  await ed.click('#speedSeg button[data-v="2"]');
  check('speed 2×: length shows how long it plays', /plays 2\.0 s/.test(await ed.textContent('#len')), await ed.textContent('#len'));
  check('preview plays at 2×', (await ed.evaluate(() => document.getElementById('v').playbackRate)) === 2);
  await ed.click('#speedSeg button[data-v="1"]');
  await ed.click('#fxSeg button[data-v="boomerang"]');
  check('boomerang doubles the length', /plays 8\.0 s/.test(await ed.textContent('#len')), await ed.textContent('#len'));
  await ed.click('#speedSeg button[data-v="2"]');
  check('2× + boomerang: plays as long as the part', /^4\.0 s$/.test(await ed.textContent('#len')), await ed.textContent('#len'));
  await ed.fill('#capText', 'HELLO THERE');
  check('caption preview on the video', (await ed.textContent('#capPrev')) === 'HELLO THERE' && await ed.locator('#capPrev').isVisible());
  // boomerang preview goes backward after the end
  await ed.evaluate(() => { const v = document.getElementById('v'); v.currentTime = 3.7; v.play(); });
  await ed.waitForTimeout(900);
  const back = await ed.evaluate(() => { const v = document.getElementById('v'); return { t: v.currentTime, paused: v.paused }; });
  check('boomerang preview plays backward after the end', back.paused && back.t < 3.6 && back.t > 0.5, back);
  await ed.click('#pp');
  await ed.waitForFunction(() => /MB|KB/.test(document.getElementById('est').textContent), null, { timeout: 20000 });
  check('size estimate includes the effects', /4\.0 s/.test(await ed.textContent('#est')), await ed.textContent('#est'));

  // 2. make the GIF: square, cropped, 2×, boomerang (≈ 4 s), caption pixels
  const g = await make('#make');
  check('GIF made', !g.err && g.changed, g);
  const gi = await inspect(g.id), gf = await gifFacts(g.id);
  check('GIF is square and about 4 s (2 s forward + 2 s back)', gi.mime === 'image/gif' && gf.w === gf.h && Math.abs(gf.dur - 4) < 0.35, gf);
  check('GIF info names the effects; not taken as "the GIF of this clip"', /cropped, 2×, boomerang, text/.test(gi.info) && !gi.key, { info: gi.info, key: gi.key });
  const px = await ed.evaluate(async cid => {
    const blob = await ClipDB.getData(cid), dec = new ImageDecoder({ data: await blob.arrayBuffer(), type: 'image/gif' });
    await dec.tracks.ready;
    const { image } = await dec.decode({ frameIndex: 0 });
    const c = new OffscreenCanvas(image.displayWidth, image.displayHeight), x = c.getContext('2d'); x.drawImage(image, 0, 0); image.close();
    const count = (y0, y1) => { const d = x.getImageData(0, Math.round(y0 * c.height), c.width, Math.round((y1 - y0) * c.height)).data; let wh = 0, bl = 0; for (let i = 0; i < d.length; i += 4) { if (d[i] > 235 && d[i + 1] > 235 && d[i + 2] > 235) wh++; if (d[i] < 25 && d[i + 1] < 25 && d[i + 2] < 25) bl++; } return { wh, bl }; };
    return { bottom: count(0.75, 0.97), top: count(0.02, 0.3) };
  }, g.id);
  check('caption is drawn at the bottom (white text, black outline), not at the top', px.bottom.wh > 50 && px.bottom.bl > 50 && px.top.wh === 0, px);

  // 3. video part: crop 1:1 + caption + mute, normal speed → square MP4 without sound
  await ed.click('#speedSeg button[data-v="1"]'); await ed.click('#fxSeg button[data-v="boomerang"]'); await ed.click('#muteSeg button[data-v="mute"]');
  const v1 = await make('#cut');
  const vi1 = await inspect(v1.id);
  check('video part: 360×360, 4 s, no sound (muted)', !v1.err && vi1.w === 360 && vi1.h === 360 && Math.abs(vi1.dur - 4) < 0.2 && vi1.audio === false, Object.assign({}, vi1, v1.err ? { err: v1.err } : {}));
  // keep the sound when not muted
  await ed.click('#muteSeg button[data-v="mute"]');
  const v2 = await make('#cut');
  const vi2 = await inspect(v2.id);
  check('video part with crop + caption keeps its sound', !v2.err && vi2.audio === true && vi2.w === 360, vi2);
  // 2× → half as long; since 5.0.0 the sound is sped up with the picture
  await ed.click('#speedSeg button[data-v="2"]');
  const v3 = await make('#cut');
  const vi3 = await inspect(v3.id);
  check('video part at 2×: half as long, with its sound', !v3.err && Math.abs(vi3.dur - 2) < 0.2 && vi3.audio === true && /2×/.test(vi3.info), Object.assign({}, vi3, v3.err ? { err: v3.err } : {}));
  // boomerang → twice as long
  await ed.click('#speedSeg button[data-v="1"]'); await ed.click('#fxSeg button[data-v="boomerang"]');
  const v4 = await make('#cut');
  const vi4 = await inspect(v4.id);
  check('video part as boomerang: twice as long', !v4.err && Math.abs(vi4.dur - 8) < 0.25, Object.assign({}, vi4, v4.err ? { err: v4.err } : {}));
  // no effects → same as before (regression)
  await ed.click('#fxSeg button[data-v="boomerang"]'); await ed.click('#cropSeg button[data-v=""]'); await ed.fill('#capText', '');
  await ed.dispatchEvent('#capText', 'input');
  const v5 = await make('#cut');
  const vi5 = await inspect(v5.id);
  check('no effects: the part is the full picture with sound (as before)', !v5.err && vi5.w === 640 && vi5.h === 360 && vi5.audio === true && !/cropped|caption|text/.test(vi5.info), vi5);
  const g2 = await make('#make');
  const gi2 = await inspect(g2.id), gf2 = await gifFacts(g2.id);
  check('no effects: GIF of the whole clip is "the GIF of this clip" again', gi2.key === 'k-cBLUE#gif' && Math.abs(gf2.dur - 4) < 0.3, { key: gi2.key, dur: gf2.dur });

  // 4. a vertical reel to 4:5 at 0.5×
  const ed2 = await ctx.newPage(); ed2.on('pageerror', e => console.log('EDITOR2 ERR', e.message));
  await ed.close(); await ed2.bringToFront();
  await ed2.goto(ext + 'editor.html?id=cREEL');
  await ed2.waitForFunction(() => document.getElementById('stageMsg').style.display === 'none', null, { timeout: 15000 });
  await ed2.click('#cropSeg button[data-v="0.8"]'); await ed2.click('#speedSeg button[data-v="0.5"]');
  await ed2.fill('#inS', '1'); await ed2.press('#inS', 'Enter'); await ed2.fill('#outS', '3'); await ed2.press('#outS', 'Enter');
  check('0.5× doubles how long it plays', /plays 4\.0 s/.test(await ed2.textContent('#len')), await ed2.textContent('#len'));
  const before = await newest();
  await ed2.click('#make');
  await ed2.waitForFunction(() => document.getElementById('done').style.display === 'flex' || document.getElementById('err').style.display === 'block', null, { timeout: 90000 });
  const nid = await ed2.evaluate(() => document.getElementById('done').dataset.id);
  const gi3 = await ed2.evaluate(async cid => { const b = await ClipDB.getData(cid), u = new Uint8Array(await b.slice(0, 10).arrayBuffer()); return { w: u[6] | u[7] << 8, h: u[8] | u[9] << 8 }; }, nid);
  check('vertical reel cropped to 4:5', nid && nid !== before && Math.abs(gi3.w / gi3.h - 0.8) < 0.02, gi3);

  // 5. boomerang on a moving clip: forward then the same frames backward
  await ed2.click('#again').catch(() => {});
  await ed2.click('#speedSeg button[data-v="1"]'); await ed2.click('#cropSeg button[data-v=""]'); await ed2.click('#fxSeg button[data-v="boomerang"]');
  await ed2.click('#make');
  await ed2.waitForFunction(() => document.getElementById('done').style.display === 'flex' && document.getElementById('done').dataset.id, null, { timeout: 90000 });
  await ed2.waitForTimeout(300);
  const bid = await ed2.evaluate(() => document.getElementById('done').dataset.id);
  const mirror = await ed2.evaluate(async cid => {
    const blob = await ClipDB.getData(cid), dec = new ImageDecoder({ data: await blob.arrayBuffer(), type: 'image/gif' });
    await dec.tracks.ready; const n = dec.tracks.selectedTrack.frameCount;
    const snap = async i => { const { image } = await dec.decode({ frameIndex: i }); const c = new OffscreenCanvas(64, 64), x = c.getContext('2d'); x.drawImage(image, 0, 0, 64, 64); image.close(); return x.getImageData(0, 0, 64, 64).data; };
    const diff = (a, b) => { let d = 0; for (let i = 0; i < a.length; i += 4) d += Math.abs(a[i] - b[i]) + Math.abs(a[i + 1] - b[i + 1]) + Math.abs(a[i + 2] - b[i + 2]); return d / (a.length / 4); };
    const q = Math.floor(n / 4);
    const a = await snap(q), b = await snap(n - 1 - q), mid = await snap(Math.floor(n / 2));
    return { n, mirrored: diff(a, b), vsMiddle: diff(a, mid) };
  }, bid);
  const bf = await ed2.evaluate(async cid => { const u = new Uint8Array(await (await ClipDB.getData(cid)).arrayBuffer()); let p = 13, dur = 0, delay = 0; if (u[10] & 0x80) p += 3 * (1 << ((u[10] & 7) + 1)); const skip = () => { while (p < u.length) { const n = u[p++]; if (!n) break; p += n; } }; while (p < u.length) { const b = u[p++]; if (b === 0x3B) break; if (b === 0x21) { const l = u[p++]; if (l === 0xF9) delay = u[p + 2] | u[p + 3] << 8; skip(); } else if (b === 0x2C) { const pf = u[p + 8]; p += 9; if (pf & 0x80) p += 3 * (1 << ((pf & 7) + 1)); p++; skip(); dur += delay <= 1 ? 10 : delay; delay = 0; } else break; } return dur / 100; }, bid);
  check('boomerang GIF of a 2 s part plays 4 s', Math.abs(bf - 4) < 0.35, bf);
  check('boomerang: the way back mirrors the way there', mirror.n > 20 && mirror.mirrored < mirror.vsMiddle / 3, mirror);

  await ctx.close(); srv.close();
  console.log(fails() ? '\n' + fails() + ' FAILED' : '\nALL PASSED');
  process.exit(fails() ? 1 : 0);
})().catch(e => { console.error(e); process.exit(2); });
