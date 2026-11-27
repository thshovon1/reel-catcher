const { serve, launch, waitFor, check, fails } = require('./harness');
(async () => {
  const { srv, base } = await serve();
  const { ctx, sw, id } = await launch(require('path').join(require('./harness').TMP, 'prof-s1'));
  await sw.evaluate(() => chrome.storage.local.set({ warnResend: false }));   // this suite pastes the same clip here on purpose
  const page = await ctx.newPage();
  page.on('pageerror', e => console.log('PAGE ERROR', e.message));
  await page.goto(base + '/chat');
  await page.waitForFunction(() => document.getElementById('v').readyState >= 3);
  const lib = () => sw.evaluate(async () => (await state()).live.concat((await state()).favs).map(c => ({ id: c.id, kind: c.kind, mime: c.mime, size: c.size, dur: c.dur, w: c.w, h: c.h, probed: c.probed, expires: c.expires, deletedAt: c.deletedAt, key: c.key, name: c.name, src: c.src, incog: c.incog })));

  // ---- copy the reel through the hover button
  const vb = await page.locator('#v').boundingBox();
  await page.mouse.move(vb.x + vb.width / 2, vb.y + vb.height / 2);
  await page.mouse.move(vb.x + vb.width / 2 + 5, vb.y + vb.height / 2 + 5);
  const btn = page.locator('reel-catcher-ui .btn');
  await btn.waitFor({ state: 'visible', timeout: 10000 });
  check('copy button appears on hover', true, await btn.textContent());
  await btn.click();
  let clips = await waitFor(async () => { const l = await lib(); return l.length ? l : null; }, 30000);
  check('reel copied into the library', !!clips && clips.length === 1, clips && clips.map(c => c.mime + ' ' + c.size));
  // ---- length / size badge (probe)
  clips = await waitFor(async () => { const l = await lib(); return l[0] && l[0].probed ? l : null; }, 20000);
  const c0 = clips && clips[0];
  check('clip measured (length 6 s, 720x1280)', c0 && Math.abs(c0.dur - 6) < 0.3 && c0.w === 720 && c0.h === 1280, c0 && { dur: c0.dur, w: c0.w, h: c0.h });

  // ---- popup shows the badge
  const pop = await ctx.newPage();
  await pop.goto('chrome-extension://' + id + '/popup.html');
  await pop.waitForSelector('.card');
  check('popup length badge', (await pop.locator('.thumb .len').first().textContent()) === '0:06');
  check('popup quality label', /720p/.test(await pop.locator('.meta').first().textContent()), await pop.locator('.meta').first().textContent());
  check('no private note in a normal window', await pop.locator('#privNote').isHidden());

  // ---- What's new banner
  await sw.evaluate(() => chrome.storage.local.set({ newsFor: chrome.runtime.getManifest().version }));
  await pop.reload(); await pop.waitForSelector('.card');
  check("What's new banner shows after an update", await pop.locator('#news').isVisible(), await pop.locator('#newsText').textContent());
  await pop.locator('#newsX').click();
  check("banner dismissed", await pop.locator('#news').isHidden() && (await sw.evaluate(() => chrome.storage.local.get('newsFor'))).newsFor === '');
  const news = await ctx.newPage();
  await news.goto('chrome-extension://' + id + '/news.html');
  await news.waitForSelector('details');
  check('news page lists versions', (await news.locator('details').count()) >= 5 && (await news.locator('summary').first().textContent()).startsWith(require(require('path').join(require('./harness').EXT, 'manifest.json')).version), await news.locator('summary').first().textContent());
  check('news page marks your version', (await news.locator('.pill').count()) === 1);
  await news.close();

  // ---- after-paste: delete 10 min later
  await sw.evaluate(() => chrome.storage.local.set({ afterPaste: '10' }));
  await page.bringToFront();
  await page.click('#box');
  const tab = await sw.evaluate(async () => (await chrome.tabs.query({})).find(t => /chat/.test(t.url)).id);
  const pr = await sw.evaluate(t => chrome.tabs.sendMessage(t, { type: 'paste', mode: 'paste', fromPopup: true }, { frameId: 0 }), tab);
  check('paste into the chat box', pr && pr.ok, pr);
  const got = await page.evaluate(() => window.__got);
  check('the chat box received an mp4 file', got.length === 1 && got[0].files[0] && got[0].files[0].type === 'video/mp4', got);
  clips = await lib();
  const left = (clips[0].expires - Date.now()) / 60000;
  check('after paste: leaves in ~10 min', left > 9 && left <= 10.01, left.toFixed(2));
  const toastTxt = await page.locator('reel-catcher-ui .toast').textContent();
  check('toast says when it leaves', /leaves the list in 10 min/.test(toastTxt), toastTxt);
  // after-paste now
  await sw.evaluate(() => chrome.storage.local.set({ afterPaste: 'now' }));
  await sw.evaluate(t => chrome.tabs.sendMessage(t, { type: 'paste', mode: 'paste', fromPopup: true }, { frameId: 0 }), tab);
  const del = await sw.evaluate(async () => (await ClipDB.allMeta()).filter(c => c.deletedAt).length);
  check('after paste "right away": clip moved to the trash (undo-able)', del === 1);
  const cid = (await sw.evaluate(async () => (await ClipDB.allMeta())[0].id));
  await sw.evaluate(i => new Promise(r => onMessage({ type: 'undo', id: i }, {}, r)), cid);
  await sw.evaluate(() => chrome.storage.local.set({ afterPaste: 'keep' }));

  // ---- Alt+G picker: badge, Alt+Enter link, Shift+Enter GIF
  await page.click('#box');
  await page.keyboard.press('Alt+g');
  const tile = page.locator('reel-catcher-ui .pick .tile');
  await tile.first().waitFor({ state: 'visible', timeout: 5000 });
  check('picker tile length badge', (await page.locator('reel-catcher-ui .pick .tile .d').first().textContent()) === '0:06');
  check('picker hint lists the new keys', /Shift\+Enter as GIF/.test(await page.locator('reel-catcher-ui .pick .hint').textContent()));
  await page.keyboard.press('Alt+Enter');
  await waitFor(async () => (await page.evaluate(() => window.__got.length)) >= 3, 5000);
  let g2 = await page.evaluate(() => window.__got);
  const linkPaste = g2[g2.length - 1];
  check('Alt+Enter pastes the link', linkPaste && !linkPaste.files.length && /^http/.test(linkPaste.text), linkPaste);
  await page.click('#box');
  await page.keyboard.press('Alt+g');
  await tile.first().waitFor({ state: 'visible', timeout: 5000 });
  await page.keyboard.press('Shift+Enter');
  const gifPaste = await waitFor(async () => { const g = await page.evaluate(() => window.__got); const x = g[g.length - 1]; return x && x.files[0] && /gif/.test(x.files[0].type) ? x : null; }, 60000, 500);
  check('Shift+Enter makes a GIF and pastes it', !!gifPaste, gifPaste || (await page.evaluate(() => window.__got)).slice(-1));
  clips = await lib();
  check('the GIF joined the GIFs list', clips.some(c => c.kind === 'gif' && /gif/.test(c.mime)), clips.map(c => c.kind + ' ' + c.mime));
  const nBefore = clips.length;
  await page.click('#box');
  await page.keyboard.press('Alt+g');
  await tile.first().waitFor({ state: 'visible', timeout: 5000 });
  // the reel is in "Recent" — pick it (it's the video tile) and Shift+Enter again: the GIF made before is reused
  const idx = await page.evaluate(() => [...document.querySelector('reel-catcher-ui').shadowRoot.querySelectorAll('.pick .tile .k')].findIndex(k => k.textContent === 'VIDEO'));
  for (let i = 0; i < idx; i++) await page.keyboard.press('ArrowRight');
  const t0 = Date.now();
  await page.keyboard.press('Shift+Enter');
  const again = await waitFor(async () => { const g = await page.evaluate(() => window.__got); return g.length && g.filter(x => x.files[0] && /gif/.test(x.files[0].type)).length >= 2; }, 20000);
  check('second Shift+Enter reuses the GIF (no new clip, fast)', again && (await lib()).length === nBefore, (Date.now() - t0) + ' ms');

  // ---- Alt-hold copy button
  await sw.evaluate(() => chrome.storage.local.set({ btnShow: 'alt' }));
  await page.mouse.move(10, 600); await page.waitForTimeout(150);
  await page.mouse.move(vb.x + 50, vb.y + 50); await page.mouse.move(vb.x + 60, vb.y + 60); await page.waitForTimeout(300);
  check('alt mode: no button without Alt', await btn.isHidden());
  await page.keyboard.down('Alt'); await page.waitForTimeout(250);
  check('alt mode: button appears while Alt is held', await btn.isVisible());
  await page.keyboard.up('Alt'); await page.mouse.move(vb.x + 70, vb.y + 70); await page.waitForTimeout(250);
  check('alt mode: button stays after letting go (same video)', await btn.isVisible());
  await page.mouse.move(vb.x + vb.width + 300, vb.y + vb.height + 200); await page.waitForTimeout(300);
  await page.mouse.move(vb.x + 80, vb.y + 80); await page.waitForTimeout(300);
  check('alt mode: hidden again after leaving and coming back', await btn.isHidden());
  await sw.evaluate(() => chrome.storage.local.set({ btnShow: 'never' }));
  await page.keyboard.down('Alt'); await page.mouse.move(vb.x + 90, vb.y + 90); await page.waitForTimeout(250); await page.keyboard.up('Alt');
  check('never mode: no button even with Alt', await btn.isHidden());
  await sw.evaluate(() => chrome.storage.local.set({ btnShow: 'hover' }));

  // ---- private clips (simulated sender from a private tab)
  const res = await sw.evaluate(async () => {
    const call = (m, s) => new Promise(r => onMessage(m, s, r));
    const normal = { tab: { id: 991, incognito: false } }, priv = { tab: { id: 992, incognito: true } };
    await ClipDB.put({ id: 'cPRIV', kind: 'video', mime: 'video/mp4', size: 10, created: Date.now(), name: 'secret', key: 'k-priv', incog: true, expires: Date.now() + 3600e3, probed: 1 }, new Blob([new Uint8Array(10)], { type: 'video/mp4' }));
    await chrome.storage.local.set({ selId: 'cPRIV' }); refresh();
    const ln = await call({ type: 'list' }, normal), lp = await call({ type: 'list' }, priv), lpop = await call({ type: 'list', incog: false }, {});
    const gn = await call({ type: 'get', metaOnly: true }, normal), gp = await call({ type: 'get', metaOnly: true }, priv);
    const fn = await call({ type: 'findKey', key: 'k-priv' }, normal);
    await new Promise(r => setTimeout(r, 300));
    const keys = await chrome.storage.local.get(['clipKeys', 'clipKeysPriv']);
    await call({ type: 'log', entry: { at: 'x', site: 'other', host: 'secret.example', page: 'https://secret.example/a', steps: [] } }, priv);
    const { dbg, diag } = await chrome.storage.local.get(['dbg', 'diag']);
    const purged = await purgePrivate();
    const after = await ClipDB.getMeta('cPRIV'), dbg2 = (await chrome.storage.local.get('dbg')).dbg;
    return { normalSees: ln.clips.some(c => c.id === 'cPRIV'), privSees: lp.clips.some(c => c.id === 'cPRIV'), popupSees: lpop.clips.some(c => c.id === 'cPRIV'),
      normalGet: gn.clip && gn.clip.id, privGet: gp.clip && gp.clip.id, findNormal: fn.found,
      keysPub: keys.clipKeys.includes('k-priv'), keysPriv: (keys.clipKeysPriv || []).includes('k-priv'),
      logNoPage: dbg[0].incog === true && !dbg[0].page, notInDiag: !diag['secret.example'], purged, gone: !after, dbgGone: !dbg2.some(e => e.incog) };
  });
  check('private clip hidden from normal tabs', !res.normalSees && !res.popupSees, res);
  check('private clip visible in private tabs', res.privSees);
  check('normal paste never picks the private clip', res.normalGet && res.normalGet !== 'cPRIV' && res.privGet === 'cPRIV', { n: res.normalGet, p: res.privGet });
  check('"already copied" ignores private clips in normal tabs', !res.findNormal && !res.keysPub && res.keysPriv);
  check('private copy attempts: no page, not in diagnostics', res.logNoPage && res.notInDiag);
  check('purge with no private windows removes the clip and its log', res.purged === 1 && res.gone && res.dbgGone, res);

  await ctx.close(); srv.close();
  console.log(fails() ? '\n' + fails() + ' FAILED' : '\nALL PASSED');
  process.exit(fails() ? 1 : 0);
})().catch(e => { console.error(e); process.exit(2); });
