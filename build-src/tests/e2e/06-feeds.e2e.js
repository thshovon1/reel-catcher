// Feed regression tests for the 2.6.x "wrong reel copied" bugs: Instagram-style feeds (served as www.instagram.com),
// same-length reels with identical setup bytes, players reused while scrolling, stacked preloaded players.
const { chromium } = require('playwright');
const https = require('https'), fs = require('fs'), path = require('path');
const { waitFor, check, fails } = require('./harness');
const { EXT } = require('./harness'), FX = require('path').join(require('./harness').FX, 'feed');
const PAGE = `<!doctype html><meta charset=utf-8><title>Feed</title>
<style>body{margin:0;font:14px sans-serif} article{margin:20px;width:300px} .m{position:relative;width:270px;height:480px;background:#000}
.m video{position:absolute;inset:0;width:100%;height:100%} #box{margin:20px;width:400px;height:60px;border:1px solid #888}</style>
<div style="display:flex">
<article id=a1><header><a id=l1 href="/reel/AAAAA1/"><time>1h</time></a></header><div class=m><video id=v1 muted loop playsinline></video></div></article>
<article id=a2><header><a id=l2 href="/reel/BBBBB2/"><time>2h</time></a></header><div class=m><video id=v2 muted loop playsinline></video></div></article>
<article id=a3><header><a id=l3 href="/reel/DDDDD4/"><time>3h</time></a></header><div class=m>
  <video id=v3 muted loop playsinline style="z-index:1"></video>
  <video id=v3hidden muted playsinline preload=auto style="z-index:2;opacity:0"></video></div></article>
</div><div id=box contenteditable=true></div>
<script>
async function feed(video, name, play = true) {
  const ms = new MediaSource();
  video.src = URL.createObjectURL(ms);
  await new Promise(r => ms.addEventListener('sourceopen', r, { once: true }));
  const vb = ms.addSourceBuffer('video/mp4; codecs="avc1.42E01E"'), ab = ms.addSourceBuffer('audio/mp4; codecs="mp4a.40.2"');
  const put = async (sb, url) => { const b = await (await fetch(url)).arrayBuffer(); sb.appendBuffer(b); await new Promise(r => sb.addEventListener('updateend', r, { once: true })); };
  await Promise.all([put(vb, '/media/' + name + '_v.mp4'), put(ab, '/media/' + name + '_a.mp4')]);
  ms.endOfStream();
  if (play) await video.play().catch(() => {});
}
window.ready = Promise.all([feed(v1, 'red'), feed(v2, 'green'), feed(v3, 'magenta'), feed(v3hidden, 'yellow', false)]);
// Instagram reuses a player while you scroll: same <video>, new stream, the block now shows another post
window.reuseA = async () => { l1.href = '/reel/CCCCC3/'; await feed(v1, 'blue'); };
window.reuseKeepLink = async () => { await feed(v2, 'yellow'); };
// the feed keeps preloading the next reels while one plays (hidden, paused players) — more than the helper keeps
window.preload = async n => { const all = []; for (let i = 0; i < n; i++) { const v = document.createElement('video'); v.muted = true; v.style.display = 'none'; document.body.appendChild(v); all.push(feed(v, ['yellow', 'green', 'blue'][i % 3], false)); } await Promise.all(all); };
</script>`;
const COLORS = { red: [208, 32, 32], green: [32, 160, 64], blue: [32, 80, 192], yellow: [224, 208, 32], magenta: [192, 32, 192] };
const nearest = rgb => Object.entries(COLORS).sort((a, b) => a[1].reduce((s, v, i) => s + (v - rgb[i]) ** 2, 0) - b[1].reduce((s, v, i) => s + (v - rgb[i]) ** 2, 0))[0][0];
(async () => {
  const srv = https.createServer({ key: fs.readFileSync(FX + '/key.pem'), cert: fs.readFileSync(FX + '/cert.pem') }, (q, r) => {
    const u = q.url.split('?')[0];
    if (u.startsWith('/media/')) { const f = path.join(FX, path.basename(u)); if (!fs.existsSync(f)) { r.writeHead(404); return r.end(); } r.writeHead(200, { 'content-type': 'video/mp4' }); return r.end(fs.readFileSync(f)); }
    r.writeHead(200, { 'content-type': 'text/html' }); r.end(PAGE);
  });
  await new Promise(r => srv.listen(0, '127.0.0.1', r));
  const port = srv.address().port, prof = require('path').join(require('./harness').TMP, 'prof-s6');
  fs.rmSync(prof, { recursive: true, force: true });
  const ctx = await chromium.launchPersistentContext(prof, { headless: true, channel: 'chromium', ignoreHTTPSErrors: true, viewport: { width: 1100, height: 900 },
    args: ['--disable-extensions-except=' + EXT, '--load-extension=' + EXT, '--autoplay-policy=no-user-gesture-required',
      '--host-resolver-rules=MAP www.instagram.com 127.0.0.1:' + port, '--ignore-certificate-errors', '--no-proxy-server'] });
  const sw = ctx.serviceWorkers()[0] || await ctx.waitForEvent('serviceworker');
  const id = sw.url().split('/')[2];
  await sw.evaluate(() => chrome.storage.local.set({ slots: 20, warnResend: false }));
  const extPage = await ctx.newPage(); await extPage.goto('chrome-extension://' + id + '/pack.html');
  const colorOf = async cid => nearest(await extPage.evaluate(async cid => {
    const b = await ClipDB.getData(cid), v = document.createElement('video'); v.muted = true; v.src = URL.createObjectURL(b);
    await new Promise(r => { v.onloadeddata = r; v.onerror = r; }); v.currentTime = 1; await new Promise(r => { v.onseeked = r; setTimeout(r, 2000); });
    const c = document.createElement('canvas'); c.width = c.height = 16; const x = c.getContext('2d'); let d;
    for (let i = 0; i < 20; i++) {              // under load "seeked" can come before the picture is there: black, which no reel is
      x.drawImage(v, 0, 0, 16, 16); d = x.getImageData(8, 8, 1, 1).data; if (d[0] + d[1] + d[2] > 30) break; await new Promise(r => setTimeout(r, 50));
    }
    return [d[0], d[1], d[2]];
  }, cid));
  const lib = () => sw.evaluate(async () => (await state()).live.sort((a, b) => b.created - a.created).map(c => ({ id: c.id, src: c.src, key: c.key, dur: c.dur })));

  async function suite(label, url, ig) {
    const page = await ctx.newPage(); page.on('pageerror', e => console.log('PAGE ERR', e.message));
    await page.goto(url);
    await page.evaluate(() => window.ready);
    await page.waitForFunction(() => [v1, v2, v3].every(v => !v.paused && v.currentTime > 0.3));
    const btn = page.locator('reel-catcher-ui .btn'), toastL = page.locator('reel-catcher-ui .toast');
    const hover = async sel => { const b = await page.locator(sel).boundingBox(); await page.mouse.move(10, 870); await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2, { steps: 3 }); await btn.waitFor({ state: 'visible' }); return b; };
    const copy = async sel => {
      const before = (await lib()).length;
      await hover(sel); await page.waitForTimeout(300); await btn.click();
      const ok = await waitFor(async () => (await lib()).length > before, 30000, 300);
      const t = await toastL.textContent().catch(() => '');
      return { made: !!ok, toast: t, clip: (await lib())[0] };
    };
    const P = label + ': ';
    // 2.12.3: the reel you watch was loaded first, then the feed preloaded 7 more (10 players, the helper keeps 6)
    await page.evaluate(() => window.preload(7));
    // two different reels of the same length, same page
    const A = await copy('#v1');
    const dA = (await sw.evaluate(() => chrome.storage.local.get('dbg'))).dbg[0];
    check(P + 'the playing reel is copied instantly after 7 more reels were preloaded (not recorded)', A.made && dA && dA.win === 'player' && !dA.fallback, dA && { win: dA.win, error: dA.error, steps: dA.steps.map(x => x.name + (x.ok ? '✓' : '✗')) });
    if (process.env.DBG) { await page.waitForTimeout(500); const d = await sw.evaluate(() => chrome.storage.local.get('dbg')); console.log(JSON.stringify(d.dbg.slice(0, 2), null, 1)); const hk = await page.evaluate(() => ({ port: !!globalThis.__rcPort })); console.log('hook port', hk); }
    check(P + 'reel A copied', A.made && await colorOf(A.clip.id) === 'red', A.clip && { color: await colorOf(A.clip.id), toast: A.toast });
    const B = await copy('#v2');
    check(P + 'reel B (same length, same page) is copied as its own clip', B.made && !/Already copied/.test(B.toast) && await colorOf(B.clip.id) === 'green', { color: B.clip && await colorOf(B.clip.id), toast: B.toast });
    if (ig) check(P + 'saved links are the reels themselves, not the feed', A.clip.src === 'https://www.instagram.com/reel/AAAAA1/' && B.clip.src === 'https://www.instagram.com/reel/BBBBB2/', { a: A.clip.src, b: B.clip.src });
    // A again: recognised
    await hover('#v1'); await page.waitForTimeout(400);
    check(P + 'reel A shows "✓ Video" when you come back to it', /^✓ (Video|MP4)$/.test(await btn.textContent()), await btn.textContent());
    // player reused for another reel
    await page.evaluate(() => window.reuseA());
    await page.waitForFunction(() => !v1.paused && v1.currentTime > 0.05);
    await hover('#v1'); await page.waitForTimeout(150);   // right away: within the old 1-second cache
    check(P + 'reused player with a new reel is not shown as copied', /^↓ (Video|MP4)$/.test(await btn.textContent()), await btn.textContent());
    const C = await copy('#v1');
    check(P + 'reused player: the NEW reel is copied (not "Already copied", not the old one)', C.made && !/Already copied/.test(C.toast) && await colorOf(C.clip.id) === 'blue', { color: C.clip && await colorOf(C.clip.id), toast: C.toast });
    if (ig) check(P + 'reused player: saved link is the new reel', C.clip.src === 'https://www.instagram.com/reel/CCCCC3/', C.clip.src);
    // stacked players: an invisible preloaded one on top of the visible playing one
    const S = await copy('#v3');
    check(P + 'stacked players: the visible, playing one is copied', S.made && await colorOf(S.clip.id) === 'magenta', { color: S.clip && await colorOf(S.clip.id) });
    // Alt+C with nothing under the mouse: the video in the middle of the screen (the stacked block, scrolled to the middle)
    await page.evaluate(() => { a1.style.display = a2.style.display = 'none'; });   // the stacked block is the only one left
    await page.mouse.move(1090, 10); await page.waitForTimeout(200);
    const tabId = await sw.evaluate(async u => (await chrome.tabs.query({})).find(t => t.url.startsWith(u)).id, url);
    await sw.evaluate(async ([t]) => { const c = await state(); await ClipDB.del(c.live.filter(x => x.key).map(x => x.id)); refresh(); }, [tabId]);   // forget copies so Alt+C really copies
    const before = (await lib()).length;
    await sw.evaluate(t => chrome.tabs.sendMessage(t, { type: 'copyHover' }), tabId);
    await waitFor(async () => (await lib()).length > before, 30000, 300);
    const M = (await lib())[0];
    check(P + 'Alt+C (nothing under the mouse): the visible playing video in the middle', M && await colorOf(M.id) === 'magenta', M && await colorOf(M.id));
    await page.close();
  }
  await suite('Instagram feed', 'https://www.instagram.com/', true);
  await sw.evaluate(async () => { await ClipDB.wipeAll(); refresh(); });
  await suite('Other site', 'https://127.0.0.1:' + port + '/feed', false);

  await ctx.close(); srv.close();
  console.log(fails() ? '\n' + fails() + ' FAILED' : '\nALL PASSED');
  process.exit(fails() ? 1 : 0);
})().catch(e => { console.error(e); process.exit(2); });
