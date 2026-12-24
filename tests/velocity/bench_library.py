"""Library benchmark. usage: bench_library.py out.json trials build=path [build=path ...] [--sizes 0,1,48]
Builds alternate inside every trial so drift in the machine affects both. Raw samples are kept."""
import sys, json, statistics, platform
# --sizes=a,b
from harness import *
args = [a for a in sys.argv[1:] if not a.startswith('--')]
out, trials, builds = Path(args[0]), int(args[1]), [a.split('=', 1) for a in args[2:]]
sizes = [int(x) for x in next((a.split('=')[1] for a in sys.argv if a.startswith('--sizes=')), '0,1,48,1000,5000,10000').split(',')]
SEED = """async n => {
  const c = document.createElement('canvas'); c.width = 292; c.height = 164; const g = c.getContext('2d'); const thumbs = [];
  for (let i = 0; i < 24; i++) { const q = g.createLinearGradient(0,0,292,164); q.addColorStop(0,`hsl(${i*15} 70% 55%)`); q.addColorStop(1,`hsl(${i*15+60} 60% 20%)`);
    g.fillStyle = q; g.fillRect(0,0,292,164); for (let k=0;k<40;k++){ g.fillStyle=`hsl(${k*9} 60% 60%)`; g.fillRect((k*37+i*11)%292,(k*53)%164,18,9); } thumbs.push(c.toDataURL('image/jpeg',.7)); }
  const old = (await ClipDB.allMeta()).map(x => x.id); if (old.length) await ClipDB.del(old);
  const words = ['river','market','skate','sunset','concert','kitten','drone','train'];
  for (let o = 0; o < n; o += 2000) await ClipDB.putMany(Array.from({length: Math.min(2000, n-o)}, (_, j) => { const i = o + j; return {
    id: 'c'+(Date.now()-i*1000).toString(36)+String(i%999).padStart(6,'0'), name: 'Clip '+i+' '+words[i%8], fav: true, kind: i%3 ? 'video' : 'gif', mime: i%3 ? 'video/mp4' : 'image/gif', created: Date.now()-i*1000,
    size: 500000+i*97%9000000, w: 720, h: 480, dur: 10, probed: 999, tags: words[(i*3)%8], thumb: thumbs[i%24], src: 'https://site'+(i%5)+'.example/v/'+i }; }));
  return thumbs[0].length }"""
FIRST = """() => new Promise(res => { const t0 = performance.timeOrigin; const tick = () => {
  const c = document.querySelector('#list .card'), e = document.querySelector('#list .empty, #list [class*=empty]');
  if (c || e) requestAnimationFrame(() => setTimeout(() => res({ms: performance.now(), card: !!c}), 0)); else setTimeout(tick, 1) }; tick() })"""
KEYS = """async () => { const q = document.querySelector('#q'), out = {key: [], clear: []};
  const frames = () => new Promise(r => requestAnimationFrame(() => setTimeout(r, 0)));
  const set = async v => { const t = performance.now(); q.value = v; q.dispatchEvent(new Event('input', {bubbles:true})); document.body.offsetHeight; await frames(); return performance.now() - t };
  for (const word of ['ri', 'riv', 'rive', 'river']) out.key.push(await set(word));
  out.clear.push(await set('')); return out }"""
SCROLL = """() => new Promise(res => { const m = document.querySelector('main'), d = []; let last = 0, n = 0; const max = m.scrollHeight - m.clientHeight;
  if (max < 50) return res({fps: null, max}); const step = t => { if (last) d.push(t - last); last = t; m.scrollTop = Math.min(max, m.scrollTop + 160); if (++n < 90) requestAnimationFrame(step);
  else { d.sort((a,b)=>a-b); const at = m.scrollTop; m.scrollTop = 0; res({fps: 1000 / (d.reduce((a,b)=>a+b)/d.length), p95frame: d[Math.floor(d.length*.95)], scrolled: at}) } }; requestAnimationFrame(step) })"""
raw = []
def save(): out.parent.mkdir(parents=True, exist_ok=True); out.write_text(json.dumps({'platform': platform.platform(), 'browser': ver, 'trials': trials, 'raw': raw, 'summary': summary()}, indent=1))
def summary():
    rows = {}
    for r in raw:
        for k, v in r['m'].items():
            if v is not None: rows.setdefault((r['build'], r['n'], k), []).append(v)
    return [{'build': b, 'n': n, 'metric': k, 'median': round(statistics.median(v), 2), 'p95': round(sorted(v)[max(0, -(-len(v)*95//100)-1)], 2), 'samples': len(v)} for (b, n, k), v in sorted(rows.items())]
import contextlib
ver = ''
def run(x, name, n):
    global ver
    p = x.page('popup.html?panel=1'); s = x.ctx.new_cdp_session(p); m = {}
    f = p.evaluate(FIRST); m['firstCardMs' if n else 'emptyStateMs'] = f['ms']; 
    if n: m['wholeLibraryMs'] = p.evaluate("n => new Promise(ok => { const t = () => { let k = 0; try { k = shown.length } catch (_) { k = document.querySelectorAll('#list .card').length } k >= n ? ok(performance.now()) : setTimeout(t, 2) }; t() })", n)
    p.wait_for_timeout(250 if n < 2000 else 700)
    m['mounted'] = p.evaluate("document.querySelectorAll('#list .card').length"); m['nodes'] = p.evaluate("document.querySelectorAll('*').length")
    if n > 1:
        k = p.evaluate(KEYS); m['keystrokeMs'] = statistics.median(k['key']); m['keystrokeMaxMs'] = max(k['key']); m['clearMs'] = k['clear'][0]
        c = p.evaluate(SCROLL); m['scrollFps'] = c['fps']; m['scrollP95FrameMs'] = c.get('p95frame')
    s.send('HeapProfiler.collectGarbage'); m['heapMB'] = s.send('Runtime.getHeapUsage')['usedSize'] / 1e6
    ver = x.ctx.browser.version if x.ctx.browser else x.sw.evaluate('navigator.userAgent')
    raw.append({'build': name, 'n': n, 'm': m}); p.close()
for n in sizes:
    with contextlib.ExitStack() as st:
        exts = []
        for name, path in builds:
            pass
        # one build at a time per profile, alternating by trial: a browser is kept per build
        pw = st.enter_context(sync_playwright())
        for name, path in builds:
            d = st.enter_context(tempfile.TemporaryDirectory(ignore_cleanup_errors=True)); app = Path(path).resolve()
            ctx = pw.chromium.launch_persistent_context(d, channel='chromium', headless=True, args=[f'--disable-extensions-except={app}', f'--load-extension={app}'])
            st.callback(ctx.close); x = Ext(ctx, app); exts.append((name, x))
            p = x.page('popup.html?panel=1'); p.evaluate(SEED, n); p.close(); w = x.page('popup.html?panel=1'); w.wait_for_timeout(800); w.close()
        for t in range(trials):
            for name, x in (exts if t % 2 == 0 else exts[::-1]): run(x, name, n)
    save(); print(n, [(s['build'], s['metric'], s['median'], s['p95']) for s in summary() if s['n'] == n and s['metric'] in ('firstCardMs','keystrokeMs','clearMs','scrollFps','mounted')], flush=True)
