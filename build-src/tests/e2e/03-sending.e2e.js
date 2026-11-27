const { serve, launch, waitFor, check, fails } = require('./harness');
(async () => {
  const { srv, base } = await serve();
  const { ctx, sw, id } = await launch(require('path').join(require('./harness').TMP, 'prof-s3'));
  const ext = 'chrome-extension://' + id + '/';
  const call = (m, s) => sw.evaluate(([m, s]) => new Promise(r => onMessage(m, s, r)), [m, s]);
  await sw.evaluate(async b => {
    const blob = new Blob([await (await fetch(b + '/anim.gif')).arrayBuffer()], { type: 'image/gif' });
    await ClipDB.put({ id: 'cSEED', kind: 'gif', mime: 'image/gif', size: blob.size, created: Date.now() - 60000, name: 'Seed gif', src: 'https://www.redgifs.com/watch/x', key: 'seed', expires: Date.now() + 3600e3 }, blob);
    await chrome.storage.local.set({ selId: 'cSEED' }); refresh();
  }, base);
  const chatP = await ctx.newPage(); chatP.on('pageerror', e => console.log('CHAT ERR', e.message));
  await chatP.goto(base + '/chat#room-1');
  const feedP = await ctx.newPage(); feedP.on('pageerror', e => console.log('FEED ERR', e.message));
  await feedP.goto(base + '/chat?feed=1');
  const tabs = await sw.evaluate(async () => (await chrome.tabs.query({})).map(t => ({ id: t.id, url: t.url })));
  const chatTab = tabs.find(t => /#room-1/.test(t.url)).id, feedTab = tabs.find(t => /feed=1/.test(t.url)).id;
  const got = () => chatP.evaluate(() => window.__got);

  // 1. paste once into the chat → it is remembered
  await chatP.bringToFront(); await chatP.mouse.move(300, 650); await chatP.click('#box');
  let r = await sw.evaluate(t => chrome.tabs.sendMessage(t, { type: 'paste', mode: 'paste', fromPopup: true }, { frameId: 0 }), chatTab);
  check('first paste into the chat', r && r.ok && (await got()).length === 1, r);
  const lc = await sw.evaluate(() => chrome.storage.session.get('lastChat'));
  check('the chat is remembered as the last chat', lc.lastChat && lc.lastChat.tabId === chatTab, lc);
  const sentMeta = await sw.evaluate(async () => { const c = await ClipDB.getMeta('cSEED'); return { n: c.sentN, k: (c.sent || []).length, to: c.sentLast && c.sentLast.n }; });
  check('the clip notes where it was sent (count, hashed chat)', sentMeta.n === 1 && sentMeta.k === 1 && sentMeta.to === '127.0.0.1', sentMeta);

  // 2. already sent here → asks first
  r = await sw.evaluate(t => chrome.tabs.sendMessage(t, { type: 'paste', mode: 'paste', fromPopup: true, id: 'cSEED' }, { frameId: 0 }), chatTab);
  const warnTxt = await chatP.locator('reel-catcher-ui .toast').textContent();
  check('pasting it again here asks first', !r.ok && /already sent here/.test(r.reason) && (await got()).length === 1 && /already sent this here/.test(warnTxt), warnTxt);
  await chatP.locator('reel-catcher-ui .toast button', { hasText: 'Paste anyway' }).click();
  await waitFor(async () => (await got()).length === 2, 5000);
  check('"Paste anyway" pastes it', (await got()).length === 2);
  // a different chat (another hash) does not warn
  await chatP.evaluate(() => { location.hash = '#room-2'; });
  r = await sw.evaluate(t => chrome.tabs.sendMessage(t, { type: 'paste', mode: 'paste', fromPopup: true, id: 'cSEED' }, { frameId: 0 }), chatTab);
  check('another chat (different address) does not warn', r.ok && (await got()).length === 3, r);
  await chatP.evaluate(() => { location.hash = '#room-1'; });
  // setting off → no warning
  await sw.evaluate(() => chrome.storage.local.set({ warnResend: false }));
  r = await sw.evaluate(t => chrome.tabs.sendMessage(t, { type: 'paste', mode: 'paste', fromPopup: true, id: 'cSEED' }, { frameId: 0 }), chatTab);
  check('warning off in settings → pastes without asking', r.ok, r);
  await sw.evaluate(() => chrome.storage.local.set({ warnResend: true }));
  const n0 = (await got()).length;

  // 3. copy in the feed → "→ chat" in the toast sends it
  await feedP.bringToFront();
  await feedP.waitForFunction(() => document.getElementById('v2').readyState >= 3);
  const vb = await feedP.locator('#v2').boundingBox();
  await feedP.mouse.move(vb.x + 40, vb.y + 40); await feedP.mouse.move(vb.x + 50, vb.y + 50);
  const btn = feedP.locator('reel-catcher-ui .btn'); await btn.waitFor({ state: 'visible' }); await btn.click();
  const sendBtn = feedP.locator('reel-catcher-ui .toast button', { hasText: '→ 127.0.0.1' });
  await sendBtn.waitFor({ state: 'visible', timeout: 30000 });
  check('after a copy the message offers "→ <last chat>" and "＋ To send"', await feedP.locator('reel-catcher-ui .toast button', { hasText: 'To send' }).isVisible());
  await sendBtn.click();
  await waitFor(async () => (await got()).length > n0, 15000);
  const g3 = await got();
  const active = await sw.evaluate(async () => (await chrome.tabs.query({ active: true, lastFocusedWindow: true }))[0].id);
  check('"→ chat" switches to the chat and pastes the new clip there', g3.length === n0 + 1 && g3[g3.length - 1].files[0].size !== 92011 && active === chatTab, { files: g3[g3.length - 1].files, active, chatTab });

  // 4. Alt+Shift+C in the feed: copy + send
  await feedP.bringToFront();
  await feedP.waitForFunction(() => document.getElementById('v').readyState >= 3);
  const rb = await feedP.locator('#v').boundingBox();
  await feedP.mouse.move(rb.x + 60, rb.y + 60); await feedP.mouse.move(rb.x + 70, rb.y + 70);
  await feedP.keyboard.press('Alt+Shift+C');
  const ok4 = await waitFor(async () => (await got()).length > n0 + 1, 40000, 500);
  const g4 = await got();
  check('Alt+Shift+C copies and sends to the last chat', !!ok4 && g4[g4.length - 1].files[0].size > 100000, g4.length && g4[g4.length - 1]);

  // 5. multi-paste through the picker: mark two, Enter
  const lib = await sw.evaluate(async () => (await state()).live.map(c => c.id));
  await chatP.bringToFront(); await chatP.click('#box');
  await chatP.keyboard.press('Alt+g');
  const tiles = chatP.locator('reel-catcher-ui .pick .tile');
  await tiles.first().waitFor({ state: 'visible' });
  check('picker marks clips already sent here', (await chatP.locator('reel-catcher-ui .pick .tile .sh').count()) >= 1, await chatP.locator('reel-catcher-ui .pick .tile .sh').count());
  await tiles.nth(0).click({ modifiers: ['Control'] }); await tiles.nth(1).click({ modifiers: ['Control'] });
  check('Ctrl+click marks tiles', (await chatP.locator('reel-catcher-ui .pick .tile.mk').count()) === 2);
  const n5 = (await got()).length;
  await chatP.keyboard.press('Enter');
  // these two were sent here already → asked first; paste anyway
  const pa = chatP.locator('reel-catcher-ui .toast button', { hasText: 'Paste anyway' });
  await pa.waitFor({ state: 'visible', timeout: 8000 });
  check('several already-sent clips: one question for all', /of these 2 clips were already sent here/.test(await chatP.locator('reel-catcher-ui .toast').textContent()), await chatP.locator('reel-catcher-ui .toast').textContent());
  await pa.click();
  await waitFor(async () => (await got()).length > n5, 10000);
  const g5 = await got();
  check('Enter pastes the marked clips in ONE paste', g5.length === n5 + 1 && g5[g5.length - 1].files.length === 2, g5[g5.length - 1]);

  // 6. the To send basket
  r = await call({ type: 'basket', op: 'add', ids: lib.slice(0, 2) }, { tab: { id: feedTab, incognito: false } });
  check('basket holds two clips', r.ok && r.basket.length === 2, r);
  await chatP.click('#box');
  await chatP.keyboard.press('Alt+g');
  await tiles.first().waitFor({ state: 'visible' });
  await chatP.waitForFunction(() => /📤 2/.test(document.querySelector('reel-catcher-ui').shadowRoot.querySelector('.pick .tab.bk').textContent), null, { timeout: 5000 }).catch(() => {});
  check('picker shows the To send tab', /📤 2/.test(await chatP.locator('reel-catcher-ui .pick .tab.bk').textContent()) && await chatP.locator('reel-catcher-ui .pick .tab.bk').isVisible());
  await chatP.keyboard.press('Tab'); await chatP.keyboard.press('Tab');
  check('Tab reaches To send', (await chatP.locator('reel-catcher-ui .pick .tile').count()) === 2 && await chatP.locator('reel-catcher-ui .pick .tab.bk.on').count() === 1);
  await sw.evaluate(() => chrome.storage.local.set({ warnResend: false }));
  const n6 = (await got()).length;
  await chatP.keyboard.press('Enter');
  await waitFor(async () => (await got()).length > n6, 10000);
  const g6 = await got();
  const bkAfter = await sw.evaluate(() => chrome.storage.local.get('basket'));
  check('Enter in To send pastes all of them together and empties the basket', g6[g6.length - 1].files.length === 2 && bkAfter.basket.length === 0, { files: g6[g6.length - 1].files.length, basket: bkAfter.basket });
  check('the message says the basket was emptied', /To send" emptied/.test(await chatP.locator('reel-catcher-ui .toast').textContent()));
  await sw.evaluate(() => chrome.storage.local.set({ warnResend: true }));

  // 7. popup: send button, tray, basket bar, sent count
  const pop = await ctx.newPage();
  await pop.goto(ext + 'popup.html'); await pop.waitForSelector('.card');
  await waitFor(() => pop.locator('.ib.send').count(), 5000);
  check('popup: ➤ send button on clips', (await pop.locator('.ib.send').count()) >= 1, await pop.locator('.ib.send').first().getAttribute('title'));
  check('popup: "sent N×" on sent clips', (await pop.locator('.meta .sent').count()) >= 1, await pop.locator('.meta .sent').first().textContent());
  await pop.locator('.ib.bk').first().click();
  await pop.waitForSelector('#basketBar:not([hidden])');
  check('popup: tray button puts a clip in To send, bar appears', /To send: 1/.test(await pop.textContent('#basketN')) && await pop.locator('#bkSend').isVisible());
  await pop.locator('.ib.dots').first().click();
  check('popup: ⋯ shows the rare buttons', await pop.locator('.card.showmore .ib.mv, .card.showmore .ib.open').first().isVisible());
  await pop.click('#bkClear'); await pop.waitForSelector('#basketBar[hidden]', { state: 'attached' });
  check('popup: Clear empties the basket', (await sw.evaluate(() => chrome.storage.local.get('basket'))).basket.length === 0);
  // popup ➤ sends to the chat
  const n7 = (await got()).length;
  await sw.evaluate(() => chrome.storage.local.set({ warnResend: false }));
  await pop.locator('.ib.send').first().click().catch(() => {});   // the popup closes itself after sending
  await waitFor(async () => (await got()).length > n7, 10000);
  check('popup: ➤ sends the clip to the last chat', (await got()).length === n7 + 1);
  await sw.evaluate(() => chrome.storage.local.set({ warnResend: true }));

  // 8. progress badge
  await call({ type: 'jobTick', job: 'jT', p: 0.42 }, { tab: { id: feedTab } });
  const b1 = await sw.evaluate(() => chrome.action.getBadgeText({}));
  await call({ type: 'jobTick', job: 'jT', end: true }, { tab: { id: feedTab } });
  await new Promise(r => setTimeout(r, 200));
  const b2 = await sw.evaluate(() => chrome.action.getBadgeText({}));
  check('toolbar shows progress while copying, then the count again', b1 === '42%' && /^\d+$/.test(b2), { b1, b2 });

  // 9. notification for a copy done in a tab you're not looking at
  const nres = await sw.evaluate(async ([feed]) => {
    const t = await chrome.tabs.get(feed);
    const cid = (await state()).live[0].id;
    await new Promise(r => onMessage({ type: 'copyDone', ok: true, id: cid }, { tab: t }, r));
    await new Promise(r => setTimeout(r, 300));
    const after = [...notes.values()];
    await chrome.storage.local.set({ notifyDone: false });
    const before2 = notes.size;
    await new Promise(r => onMessage({ type: 'copyDone', ok: true, id: cid }, { tab: t }, r));
    await new Promise(r => setTimeout(r, 300));
    await chrome.storage.local.set({ notifyDone: true });
    return { made: after.length, ok: after[0] && after[0].ok, offMade: notes.size - before2 };
  }, [feedTab]);
  check('a notification is made for a background copy (with the clip to send)', nres.made === 1 && nres.ok, nres);
  check('no notification when that setting is off', nres.offMade === 0, nres);

  // 10. settings page has the Sending section
  const op = await ctx.newPage(); await op.goto(ext + 'options.html');
  await op.waitForFunction(() => document.getElementById('warnResend').checked === true);
  await op.click('label.switch:has(#notifyDone)');
  await op.waitForTimeout(300);
  check('settings: Sending switches save', (await sw.evaluate(() => chrome.storage.local.get('notifyDone'))).notifyDone === false);
  check('settings: Alt+Shift+C listed', /Alt\+Shift\+C/.test(await op.textContent('#keys')));

  await ctx.close(); srv.close();
  console.log(fails() ? '\n' + fails() + ' FAILED' : '\nALL PASSED');
  process.exit(fails() ? 1 : 0);
})().catch(e => { console.error(e); process.exit(2); });
