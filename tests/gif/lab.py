"""Runs the converters of several builds on the same clips, in the same browser, without the extension around them.
usage: lab.py out.json trials build=folder … [--clips=a,b] [--set='{"dither":0}'] [--keep] [--profile]
A build before 5.0 is driven through its own 'gif' job. Trials alternate the order of the builds."""
import base64, functools, json, os, statistics, sys, threading, time
from concurrent.futures import ProcessPoolExecutor
from contextlib import contextmanager
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from playwright.sync_api import sync_playwright
sys.path.insert(0, str(Path(__file__).resolve().parent))
import fixtures, metrics
PAGE = """<!doctype html><script src="/first/idb.js"></script><script>
const pool = {};
async function run(build, legacy, clip, o, urls) {
  const blob = await (await fetch('/media/' + clip)).blob(), job = 'j' + Math.random(), inKey = 'in' + job, outKey = 'out' + job; await ClipDB.workPut(inKey, blob);
  const w = pool[build] ??= new Worker('/' + build + '/' + (legacy ? 'proc.js' : 'worker.js')); const t0 = performance.now();
  const r = await new Promise((ok, no) => { w.onerror = e => no(new Error(e.message)); w.onmessage = ({data}) => { if (data.job === job && data.type !== 'progress') ok(data) };
    w.postMessage(legacy ? {op: 'gif', job, inKey, outKey, opts: Object.assign({limit: 'none', side: o.side, fps: o.fps}, o.fx ? {fx: o.fx} : {})} : {op: 'convert', job, inKey, outKey, to: 'gif', recipe: o, fx: o.fx, force: true}) });
  const ms = performance.now() - t0; if (!r.ok) return {error: r.reason};
  const b = await ClipDB.workGet(outKey); await ClipDB.workDel([outKey]);
  const data = await new Promise(f => { const q = new FileReader(); q.onload = () => f(q.result.split(',')[1]); q.readAsDataURL(b) });
  return {ms, facts: r.facts, times: r.times, data};
}</script>"""
RECIPE = {'id': 'custom', 'side': 480, 'fps': 15, 'colors': 255, 'dither': .4, 'keep': 16, 'maxSec': 120, 'maxBytes': 2e8, 'loop': 0}
@contextmanager
def lab(builds, headless=True):
    fixtures.OUT.mkdir(parents=True, exist_ok=True); roots = {**{k: Path(v).resolve() for k, v in builds.items()}, 'media': fixtures.OUT}; roots['first'] = next(iter(roots.values()))
    class H(SimpleHTTPRequestHandler):
        def log_message(self, *a): pass
        def translate_path(self, p):
            p = p.split('?')[0].lstrip('/'); k, _, rest = p.partition('/'); return str(roots[k] / rest) if k in roots else '/nonexistent'
        def do_GET(self):
            if self.path == '/': self.send_response(200); self.send_header('Content-Type', 'text/html'); self.end_headers(); self.wfile.write(PAGE.encode()); return
            super().do_GET()
    s = ThreadingHTTPServer(('127.0.0.1', 0), H); threading.Thread(target=s.serve_forever, daemon=True).start()
    with sync_playwright() as pw:
        b = pw.chromium.launch(channel='chromium', headless=headless); p = b.new_page(); p.goto(f'http://127.0.0.1:{s.server_port}/')
        try: yield p, b
        finally: b.close(); s.shutdown()
def recipe_for(folder, o, asked=()):
    """5.0.0 carries dithering and keep in its presets; from 5.0.1 (engine 2) a preset is a grade and dithering is chosen from the clip."""
    f = Path(folder) / 'formats.js'
    if f.exists() and 'const ENGINE = 1;' not in f.read_text(): return {**{k: v for k, v in o.items() if k not in ('keep', 'dither') or k in asked}, 'grade': o.get('grade', 1)}
    return o
def is_old(folder): return not (Path(folder) / 'worker.js').exists()
def score(a): return metrics.compare(*a)
if __name__ == '__main__':
    args = [a for a in sys.argv[1:] if not a.startswith('--')]; opt = dict((a[2:].split('=', 1) + [''])[:2] for a in sys.argv[1:] if a.startswith('--'))
    out, trials, builds = Path(args[0]), int(args[1]), dict(a.split('=', 1) for a in args[2:]); clips = opt['clips'].split(',') if 'clips' in opt else fixtures.VIDEO
    own = json.loads(opt.get('set', '{}')); o = {**RECIPE, **own}; use = {k: recipe_for(v, o, own) for k, v in builds.items()}; keep = out.with_suffix(''); keep.mkdir(parents=True, exist_ok=True); rows, todo = [], []
    for c in clips: fixtures.fixture(c)
    with lab(builds) as (p, b):
        for k, v in builds.items(): p.evaluate('([b,l,c,o]) => run(b,l,c,o)', [k, is_old(v), 'still.mp4', use[k]])        # warm-up, not counted
        for t in range(trials):
            for c in clips:
                for k in (list(builds) if t % 2 == 0 else list(builds)[::-1]):
                    r = p.evaluate('([b,l,c,o]) => run(b,l,c,o)', [k, is_old(builds[k]), c + '.mp4', use[k]])
                    if 'error' in r: print(c, k, r); rows.append({'clip': c, 'build': k, 'error': r['error']}); continue
                    g = keep / f'{c}-{k}.gif'; d = base64.b64decode(r.pop('data'))
                    if t == 0: g.write_bytes(d); todo.append((c, k, g))
                    rows.append({'clip': c, 'build': k, 'trial': t, 'ms': round(r['ms'], 1), 'bytes': len(d), 'times': (r.get('times') or {}), 'facts': r.get('facts')})
        version = b.version
    with ProcessPoolExecutor() as ex: q = list(ex.map(score, [(g, fixtures.fixture(c), o['fps'], fixtures.SECONDS[c], 5 if c == 'long' else 1) for c, k, g in todo]))
    quality = [{'clip': c, 'build': k, **m} for (c, k, g), m in zip(todo, q)]; out.write_text(json.dumps({'browser': version, 'cpus': os.cpu_count(), 'recipe': use, 'raw': rows, 'quality': quality}, indent=1))
    for c in clips:
        for k in builds:
            v = [r['ms'] for r in rows if r['clip'] == c and r['build'] == k and 'ms' in r]; m = next((x for x in quality if x['clip'] == c and x['build'] == k), None)
            if v: print(f"{c:12}{k:7}{statistics.median(v):7.0f} ms {m['bytes']/1e3:7.0f} KB  psnr {m['psnr']:5.2f} ssim {m['ssim']:.4f} | seen {m['seen_ssim']:.4f} {m['seen_psnr']:5.2f} bands {m['bands']:5.2f} flicker {m['flicker']:.3f} | fr {m['frames']} col {m['colours'][0]}{'+' + str(len(m['colours']) - 1) if len(m['colours']) > 1 else ''} dur {m['dur']}")
    if 'keep' not in opt: import shutil; shutil.rmtree(keep)
