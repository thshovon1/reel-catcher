const { serve, launch, waitFor, check, fails } = require('./harness');
(async () => {
  const { srv, base } = await serve();
  const { ctx, sw, id } = await launch(require('path').join(require('./harness').TMP, 'prof-s4'));
  const ext = 'chrome-extension://' + id + '/';
  await sw.evaluate(async b => {
    const put = async (cid, file, mime, kind, src, name) => {
      const blob = new Blob([await (await fetch(b + '/' + file)).arrayBuffer()], { type: mime });
      await ClipDB.put({ id: cid, kind, mime, size: blob.size, created: Date.now() - cid.length * 1000, name, src, key: cid, expires: Date.now() + 3600e3 }, blob);
    };
    await put('cIG', 'reel.mp4', 'video/mp4', 'video', 'https://www.instagram.com/reel/abc/', 'Insta reel');
    await put('cX', 'loop.mp4', 'video/mp4', 'video', 'https://x.com/u/status/1', 'X clip');
    refresh();
  }, base);
  // 1. registration
  const reg = await sw.evaluate(async () => ({ opts: await chrome.sidePanel.getOptions({}), beh: await chrome.sidePanel.getPanelBehavior(), miss: (await chrome.storage.local.get('kbMissing')).kbMissing }));
  check('side panel registered with the popup page in panel mode', reg.opts.path === 'popup.html?panel=1' && reg.opts.enabled, reg.opts);
  check('the optional panel key is not reported as "missing"', !('open-panel' in (reg.miss || {})), reg.miss);
  // 2. popup mode shows ⇥ Panel
  const pop = await ctx.newPage(); await pop.setViewportSize({ width: 444, height: 600 });
  await pop.goto(ext + 'popup.html'); await pop.waitForSelector('.card');
  check('popup: "⇥ Panel" button shown', await pop.locator('#toPanel').isVisible());
  await pop.close();
  // 3. panel mode
  const chat = await ctx.newPage(); await chat.goto(base + '/chat');
  const panel = await ctx.newPage(); await panel.setViewportSize({ width: 380, height: 900 });
  await panel.goto(ext + 'popup.html?panel=1'); await panel.waitForSelector('.card');
  const lay = await panel.evaluate(() => ({ cls: document.documentElement.classList.contains('panel'), bw: document.body.getBoundingClientRect().width, lmh: getComputedStyle(document.getElementById('list')).maxHeight }));
  check('panel: fills the panel width, no list height cap', lay.cls && lay.bw >= 370 && lay.lmh === 'none', lay);
  check('panel: no "⇥ Panel" button inside the panel', await panel.locator('#toPanel').isHidden());
  await panel.click('#newsLink');
  await panel.waitForTimeout(500);
  check('panel: stays open after opening a page from it', !panel.isClosed());
  // follows the active tab
  await chat.bringToFront(); await panel.waitForTimeout(600);
  await panel.evaluate(() => { document.getElementById('settings').open = true; });
  const lab = await panel.textContent('#hookSiteLab');
  check('panel: follows the tab you switch to ("Capture videos on <site>")', /127\.0\.0\.1/.test(lab), lab);
  await panel.bringToFront();

  // 4. drag payload
  await panel.locator('.card').first().hover();
  await waitFor(() => panel.evaluate(() => blobs.size >= 1), 3000);
  const d1 = await panel.evaluate(() => {
    const th = document.querySelector('.card .thumb'), dt = new DataTransfer();
    const ev = new DragEvent('dragstart', { dataTransfer: dt, bubbles: true, cancelable: true });
    th.dispatchEvent(ev);
    return { prevented: ev.defaultPrevented, types: [...dt.types], files: [...dt.files].map(f => ({ n: f.name, t: f.type, s: f.size })), dl: dt.getData('DownloadURL'), draggable: th.draggable };
  });
  check('drag: the picture is draggable', d1.draggable);
  check('drag: carries the file (name, type, size)', !d1.prevented && d1.files.length === 1 && /\.mp4$/.test(d1.files[0].n) && d1.files[0].t === 'video/mp4' && d1.files[0].s > 100000, d1.files);
  check('drag: carries a DownloadURL for folders / the desktop', /^video\/mp4:.+\.mp4:blob:chrome-extension:\/\//.test(d1.dl), d1.dl);
  check('drag: no text that a chat would paste instead of the file', !d1.types.includes('text/plain') && !d1.types.includes('text/uri-list'), d1.types);
  // not loaded yet → asks to drag again
  const d2 = await panel.evaluate(() => {
    blobs.clear();
    const th = document.querySelectorAll('.card .thumb')[1], dt = new DataTransfer();
    const ev = new DragEvent('dragstart', { dataTransfer: dt, bubbles: true, cancelable: true });
    th.dispatchEvent(ev);
    return { prevented: ev.defaultPrevented, snack: document.getElementById('snackText').textContent };
  });
  check('drag before the file is read: cancelled with "drag it again"', d2.prevented && /Drag it again/.test(d2.snack), d2);
  // select mode: all selected
  await panel.click('#selBtn');
  await panel.locator('.card .meta').nth(0).click(); await panel.locator('.card .meta').nth(1).click();
  await panel.locator('.card').nth(0).hover(); await panel.locator('.card').nth(1).hover();
  await waitFor(() => panel.evaluate(() => blobs.size >= 2), 3000);
  const d3 = await panel.evaluate(() => {
    const th = document.querySelector('.card.picked .thumb'), dt = new DataTransfer();
    th.dispatchEvent(new DragEvent('dragstart', { dataTransfer: dt, bubbles: true, cancelable: true }));
    return [...dt.files].map(f => f.name);
  });
  check('drag in select mode: all selected clips', d3.length === 2, d3);
  // a dropped file is taken by a page like any file from the computer (the chat test page)
  const dropped = await chat.evaluate(async () => {
    const got = [];
    const box = document.getElementById('box');
    box.addEventListener('drop', e => { e.preventDefault(); got.push(...[...e.dataTransfer.files].map(f => f.type)); });
    const dt = new DataTransfer(); dt.items.add(new File([new Uint8Array(10)], 'x.mp4', { type: 'video/mp4' }));
    box.dispatchEvent(new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true }));
    return got;
  });
  check('(control) the test chat takes dropped files', dropped[0] === 'video/mp4');

  // 5. toolbar button opens: panel
  const op = await ctx.newPage(); await op.goto(ext + 'options.html');
  await op.waitForFunction(() => document.getElementById('actionOpens').value === 'popup');
  await op.selectOption('#actionOpens', 'panel'); await op.waitForTimeout(500);
  let a = await sw.evaluate(async () => ({ popup: await chrome.action.getPopup({}), beh: await chrome.sidePanel.getPanelBehavior() }));
  check('"toolbar button opens: side panel" applied', a.popup === '' && a.beh.openPanelOnActionClick === true, a);
  await op.selectOption('#actionOpens', 'popup'); await op.waitForTimeout(500);
  a = await sw.evaluate(async () => ({ popup: await chrome.action.getPopup({}), beh: await chrome.sidePanel.getPanelBehavior() }));
  check('…and back to the popup', /popup\.html$/.test(a.popup) && a.beh.openPanelOnActionClick === false, a);
  check('settings: panel key shown as optional', /no key yet/.test(await op.textContent('#keys')));

  await ctx.close(); srv.close();
  console.log(fails() ? '\n' + fails() + ' FAILED' : '\nALL PASSED');
  process.exit(fails() ? 1 : 0);
})().catch(e => { console.error(e); process.exit(2); });
