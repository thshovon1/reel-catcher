// Reel Catcher end-to-end tests — shared harness: a small web server (with Range support) + Chromium with the
// extension loaded. See README.txt in this folder.
const { chromium } = require('playwright');
const http = require('http'), fs = require('fs'), path = require('path');
const { FX, EXT, TMP } = require('./paths');
const PAGE = `<!doctype html><meta charset=utf-8><title>Chat test</title>
<body style="margin:0;font:14px sans-serif">
<div style="display:flex;gap:20px;padding:20px">
<video id=v src="/reel.mp4" muted autoplay loop playsinline style="width:270px;height:480px;background:#000"></video>
<video id=v2 src="/loop.mp4" muted autoplay loop playsinline style="width:320px;height:180px;background:#000"></video>
<img id=g src="/anim.gif" style="width:160px;height:120px">
</div>
<div id=box contenteditable=true style="margin:20px;width:500px;height:80px;border:1px solid #888"></div>
<script>
window.__got = [];
box.addEventListener('paste', e => {
  const files = [...e.clipboardData.files].map(f => ({ name: f.name, type: f.type, size: f.size }));
  __got.push({ files, text: e.clipboardData.getData('text/plain') });
  if (files.length) e.preventDefault();
});
</script></body>`;
function serve() {
  return new Promise(res => {
    const srv = http.createServer((q, r) => {
      const u = q.url.split('?')[0];
      if (u === '/' || u === '/chat') { r.writeHead(200, { 'content-type': 'text/html' }); return r.end(PAGE); }
      const f = path.join(FX, path.basename(u));
      if (!fs.existsSync(f)) { r.writeHead(404); return r.end(); }
      const buf = fs.readFileSync(f), type = /gif$/.test(f) ? 'image/gif' : 'video/mp4';
      const m = /bytes=(\d+)-(\d*)/.exec(q.headers.range || '');
      if (m) { const a = +m[1], b = m[2] ? +m[2] : buf.length - 1;
        r.writeHead(206, { 'content-type': type, 'content-range': `bytes ${a}-${b}/${buf.length}`, 'accept-ranges': 'bytes', 'content-length': b - a + 1 });
        return r.end(buf.subarray(a, b + 1)); }
      r.writeHead(200, { 'content-type': type, 'accept-ranges': 'bytes', 'content-length': buf.length }); r.end(buf);
    }).listen(0, '127.0.0.1', () => res({ srv, base: 'http://127.0.0.1:' + srv.address().port }));
  });
}
async function launch(profile) {
  fs.rmSync(profile, { recursive: true, force: true });
  const ctx = await chromium.launchPersistentContext(profile, { headless: true, channel: 'chromium', viewport: { width: 1200, height: 900 },
    args: ['--disable-extensions-except=' + EXT, '--load-extension=' + EXT, '--autoplay-policy=no-user-gesture-required'] });
  const sw = ctx.serviceWorkers()[0] || await ctx.waitForEvent('serviceworker', { timeout: 15000 });
  const id = sw.url().split('/')[2];
  return { ctx, sw, id };
}
const waitFor = async (fn, ms = 20000, step = 250) => { const t = Date.now(); let v; while (Date.now() - t < ms) { v = await fn(); if (v) return v; await new Promise(r => setTimeout(r, step)); } return v; };
let fails = 0;
const check = (name, ok, extra) => { if (!ok) fails++; console.log((ok ? 'PASS ' : 'FAIL ') + name + (extra !== undefined ? ' — ' + (typeof extra === 'string' ? extra : JSON.stringify(extra)) : '')); };
module.exports = { serve, launch, waitFor, check, fails: () => fails, TMP, EXT, FX };
