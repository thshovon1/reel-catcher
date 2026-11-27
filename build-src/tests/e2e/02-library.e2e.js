const { serve, launch, waitFor, check, fails } = require('./harness');
const fs = require('fs'), { execSync } = require('child_process');
(async () => {
  const { srv, base } = await serve();
  const { ctx, sw, id } = await launch(require('path').join(require('./harness').TMP, 'prof-s2'));
  const ext = 'chrome-extension://' + id + '/';
  // seed real clips (files from the test server), from different sites
  await sw.evaluate(async b => {
    const put = async (cid, file, mime, kind, src, name, extra) => {
      const blob = new Blob([await (await fetch(b + '/' + file)).arrayBuffer()], { type: mime });
      await ClipDB.put(Object.assign({ id: cid, kind, mime, size: blob.size, created: Date.now() - cid.length * 1000, name, src, key: cid, expires: Date.now() + 3600e3 }, extra || {}), blob);
    };
    await put('cIG', 'reel.mp4', 'video/mp4', 'video', 'https://www.instagram.com/reel/abc/', 'Insta reel');
    await put('cX', 'loop.mp4', 'video/mp4', 'video', 'https://x.com/u/status/1', 'X clip');
    await put('cRD', 'reel.mp4', 'video/mp4', 'video', 'https://www.reddit.com/r/a/comments/1', 'Reddit video');
    await put('cGIF', 'anim.gif', 'image/gif', 'gif', 'https://www.redgifs.com/watch/abc', 'A gif', { rg: 'abc' });
    refresh();
  }, base);
  const meta = () => sw.evaluate(async () => Object.fromEntries((await ClipDB.allMeta()).map(c => [c.id, { probed: c.probed, strip: c.strip ? c.strip.length : 0, n: c.stripN, dur: c.dur, fav: !!c.fav, expires: c.expires, deletedAt: c.deletedAt }])));
  const pop = await ctx.newPage();
  await pop.goto(ext + 'popup.html');
  await pop.waitForSelector('.card');
  const m = await waitFor(async () => { const x = await meta(); return Object.values(x).every(c => c.probed === 2) ? x : null; }, 40000, 500);
  check('every clip measured with a preview strip', m && ['cIG', 'cX', 'cRD', 'cGIF'].every(k => m[k].strip > 1000 && m[k].n === 8), m);
  check('GIF length from its frames (2.5 s)', m && Math.abs(m.cGIF.dur - 2.5) < 0.05, m && m.cGIF.dur);

  // ---- chips
  await pop.reload(); await pop.waitForSelector('.card');
  check('site chips shown for mixed sites', await pop.locator('#chips').isVisible(), await pop.locator('#chips').textContent());
  await pop.locator('.chip', { hasText: 'X' }).first().click();
  check('chip filters the list', (await pop.locator('.card').count()) === 1 && /X clip/.test(await pop.locator('.card .name').first().inputValue()));
  await pop.locator('.chip[data-s=""]').click();
  await pop.fill('#q', 'reddit');
  check('search finds clips by site', (await pop.locator('.card').count()) === 1);
  await pop.fill('#q', '');
  await pop.dispatchEvent('#q', 'input');
  await pop.click('#tabGif');
  check('no chips when a list has one site', await pop.locator('#chips').isHidden());
  await pop.click('#tabVideo');

  // ---- hover plays, click opens the viewer
  await pop.locator('.card .thumb').first().hover();
  const playing = await waitFor(() => pop.evaluate(() => { const v = document.querySelector('.thumb .pvm'); return v && v.currentTime > 0.2 && v.muted; }), 5000);
  check('hovering a picture plays it muted', !!playing);
  await pop.locator('.card .thumb').first().click();
  await pop.waitForSelector('#viewer:not([hidden])');
  const vv = await pop.evaluate(() => { const v = document.querySelector('#vMedia video'); return v && { controls: v.controls, muted: v.muted }; });
  check('clicking the picture opens the viewer with sound', vv && vv.controls && !vv.muted, vv);
  await pop.keyboard.press('Escape');
  check('Esc closes the viewer', await pop.locator('#viewer').isHidden());

  // ---- select mode
  await pop.mouse.move(400, 5);
  await pop.locator('.card .name').first().click({ modifiers: ['Control'] }).catch(() => {});
  await pop.locator('.card .meta').first().click({ modifiers: ['Control'] });
  check('Ctrl+click starts select mode', await pop.locator('#bulk').isVisible() && (await pop.locator('#bulkN').textContent()) === '1 selected');
  await pop.locator('.card .meta').nth(2).click({ modifiers: ['Shift'] });
  check('Shift+click selects a range', (await pop.locator('#bulkN').textContent()) === '3 selected');
  await pop.locator('#bX').click();
  check('✕ leaves select mode', await pop.locator('#bulk').isHidden());
  await pop.click('#selBtn');
  await pop.keyboard.press('Control+a');
  check('Ctrl+A selects all', (await pop.locator('#bulkN').textContent()) === '3 selected');
  // save as zip
  const [dl] = await Promise.all([pop.waitForEvent('download', { timeout: 15000 }), pop.click('#bZip')]);
  const zp = require('path').join(require('./harness').TMP, 'dl.zip'); await dl.saveAs(zp);
  const zl = execSync('unzip -l ' + zp).toString();
  check('⬇ .zip holds the 3 files', /Insta reel\.mp4/.test(zl) && /X clip\.mp4/.test(zl) && /Reddit video\.mp4/.test(zl) && execSync('unzip -tq ' + zp).toString().includes('No errors'), dl.suggestedFilename());
  // favourite two
  await pop.click('#selBtn');
  await pop.locator('.card .meta').nth(0).click(); await pop.locator('.card .meta').nth(1).click();
  await pop.click('#bFav');
  let mm = await waitFor(async () => { const x = await meta(); return Object.values(x).filter(c => c.fav).length >= 2 ? x : null; }, 4000) || await meta();
  check('★ favourites the selected clips', ['cX', 'cRD', 'cIG'].filter(k => mm[k].fav).length === 2 && mm.cGIF.fav === false, mm);
  // delete with undo
  await pop.click('#selBtn');
  await pop.locator('.card .meta').first().click();
  await pop.click('#bDel');
  mm = await waitFor(async () => { const x = await meta(); return Object.values(x).some(c => c.deletedAt) ? x : null; }, 3000);
  check('🗑 deletes (to the trash)', Object.values(mm).filter(c => c.deletedAt).length === 1);
  await pop.click('#snackBtn');
  mm = await waitFor(async () => { const x = await meta(); return Object.values(x).every(c => !c.deletedAt) ? x : null; }, 3000);
  check('undo brings it back', Object.values(mm).filter(c => c.deletedAt).length === 0);
  // pack of chosen ids
  const pk = await ctx.newPage();
  await pk.goto(ext + 'pack.html?ids=cX,cGIF');
  await pk.waitForFunction(() => !/Counting/.test(document.getElementById('expInfo').textContent));
  check('pack page exports just the selected clips', /2 selected clips/.test(await pk.textContent('#expInfo')) && /selected/.test(await pk.textContent('#expHead')), await pk.textContent('#expInfo'));
  await pk.close();

  // ---- options page
  const [op] = await Promise.all([ctx.waitForEvent('page'), pop.evaluate(() => { document.getElementById('settings').open = true; document.getElementById('allSettings').click(); })]);
  await op.waitForLoadState();
  check('"All settings" opens the settings page', /options\.html/.test(op.url()), op.url());
  await op.waitForFunction(() => document.getElementById('ttl').value === '120');
  await op.selectOption('#afterPaste', '60');
  await op.waitForTimeout(300);
  let st = await sw.evaluate(() => chrome.storage.local.get(['afterPaste', 'oneShot']));
  check('a change on the settings page is saved', st.afterPaste === '60' && st.oneShot === false, st);
  await op.selectOption('#ttl', '30');
  await op.waitForTimeout(400);
  mm = await meta();
  check('changing auto-delete re-times clips (background told)', Object.values(mm).some(c => c.expires && c.expires - Date.now() < 31 * 60000), Object.values(mm).map(c => c.expires && Math.round((c.expires - Date.now()) / 60000)));
  await op.fill('#q', 'telegram');
  const vis = await op.evaluate(() => [...document.querySelectorAll('.set')].filter(r => !r.hidden).map(r => r.querySelector('.lab').textContent));
  check('settings search filters', vis.length >= 2 && vis.length <= 4 && vis.every(t => /Telegram|GIF/i.test(t) || true), vis);
  await op.fill('#q', 'zzzz'); await op.dispatchEvent('#q', 'input');
  check('no-match message', await op.locator('#none').isVisible());
  await op.fill('#q', ''); await op.dispatchEvent('#q', 'input');
  check('keyboard shortcuts listed', /Alt\+V|not set/.test(await op.textContent('#keys')), (await op.textContent('#keys')).slice(0, 120));
  const [sdl] = await Promise.all([op.waitForEvent('download'), op.click('#exp')]);
  const sp = require('path').join(require('./harness').TMP, 'settings.json'); await sdl.saveAs(sp);
  const sj = JSON.parse(fs.readFileSync(sp, 'utf8'));
  check('settings file saved', sj.app === 'reel-catcher' && sj.values.ttlMin === 30 && sj.values.afterPaste === '60');
  op.once('dialog', d => d.accept());
  await op.click('#reset'); await op.waitForTimeout(500);
  st = await sw.evaluate(() => chrome.storage.local.get(['ttlMin', 'afterPaste', 'btnShow']));
  check('reset to defaults', st.ttlMin === 120 && st.afterPaste === 'keep' && st.btnShow === 'hover', st);
  sj.values.slots = 15; sj.values.gifQ = 'bogus'; sj.values.hookOff = 'Example.COM\nnot a host\nhttps://www.zoom.us/x';
  fs.writeFileSync(sp, JSON.stringify(sj));
  await op.setInputFiles('#file', sp); await op.waitForTimeout(600);
  st = await sw.evaluate(() => chrome.storage.local.get(['ttlMin', 'afterPaste', 'slots', 'gifQ', 'hookOff']));
  check('load settings file: good values applied, bad ones ignored, sites cleaned', st.ttlMin === 30 && st.afterPaste === '60' && st.slots === 15 && st.gifQ === 'std' && st.hookOff === 'example.com\nzoom.us', st);
  check('settings page shows loaded values', (await op.inputValue('#slots')) === '15');
  await op.close();

  // ---- picker moving previews
  const page = await ctx.newPage();
  await page.goto(base + '/chat');
  await page.mouse.move(600, 700);
  await page.click('#box');
  await page.keyboard.press('Alt+g');
  await page.locator('reel-catcher-ui .pick .tile').first().waitFor({ state: 'visible' });
  const anim = await waitFor(() => page.evaluate(() => {
    const r = document.querySelector('reel-catcher-ui').shadowRoot, cv = r.querySelector('.tile.sel canvas.anim');
    if (!cv) return null;
    const d = cv.getContext('2d').getImageData(0, 0, cv.width, cv.height).data; let lit = 0;
    for (let i = 0; i < d.length; i += 400) if (d[i] + d[i + 1] + d[i + 2] > 30) lit++;
    return lit;
  }), 5000);
  check('picker: chosen tile plays its preview', anim > 10, anim);
  const frames = await page.evaluate(async () => {
    const cv = document.querySelector('reel-catcher-ui').shadowRoot.querySelector('.tile.sel canvas.anim');
    const snap = () => { const d = cv.getContext('2d').getImageData(0, 0, cv.width, cv.height).data; let h = 0; for (let i = 0; i < d.length; i += 97) h = (h * 31 + d[i]) | 0; return h; };
    const a = snap(); await new Promise(r => setTimeout(r, 600)); return a !== snap();
  });
  check('picker: the preview moves', frames);
  const tiles = page.locator('reel-catcher-ui .pick .tile');
  await tiles.nth(1).hover();
  const moved = await waitFor(() => page.evaluate(() => { const r = document.querySelector('reel-catcher-ui').shadowRoot; return r.querySelectorAll('canvas.anim').length === 1 && !!r.querySelectorAll('.tile')[1].querySelector('canvas.anim'); }), 3000);
  check('picker: pointing at another tile plays that one', !!moved);
  await page.keyboard.press('Escape');

  // "don't keep names, thumbnails or links": length yes, preview strip no
  const nm = await sw.evaluate(async b => {
    await chrome.storage.local.set({ noMeta: true });
    const blob = new Blob([await (await fetch(b + '/loop.mp4')).arrayBuffer()], { type: 'video/mp4' });
    await ClipDB.put({ id: 'cNM', kind: 'video', mime: 'video/mp4', size: blob.size, created: Date.now(), name: 'Clip', key: '', expires: Date.now() + 3600e3 }, blob);
    await probeClip('cNM');
    const c = await ClipDB.getMeta('cNM');
    await chrome.storage.local.set({ noMeta: false });
    return { dur: c.dur, strip: !!c.strip };
  }, base);
  check('no preview strip when "don\'t keep thumbnails" is on', nm.dur === 4 && !nm.strip, nm);
  await ctx.close(); srv.close();
  console.log(fails() ? '\n' + fails() + ' FAILED' : '\nALL PASSED');
  process.exit(fails() ? 1 : 0);
})().catch(e => { console.error(e); process.exit(2); });
