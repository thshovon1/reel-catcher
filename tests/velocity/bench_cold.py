"""Cold start: the browser is started anew on a stored library, then the side panel is opened, at once or after 1.5 seconds. Nothing is prepared in memory.
usage: bench_cold.py out.json trials sizes build=path [build=path ...]     sizes like 5000,10000"""
import json, statistics, sys, tempfile
from harness import *
out, trials, sizes, builds = Path(sys.argv[1]), int(sys.argv[2]), [int(n) for n in sys.argv[3].split(',')], dict(a.split('=', 1) for a in sys.argv[4:])
src = (Path(__file__).parent / 'bench_library.py').read_text(); exec(src[src.index('SEED = '):src.index('KEYS = ')])
WHOLE = "n => new Promise(ok => { const t = () => { let k = 0; try { k = shown.length } catch (_) { k = document.querySelectorAll('#list .card').length } k >= n ? ok(performance.now()) : setTimeout(t, 2) }; t() })"
raw = []
with sync_playwright() as pw:
    def start(folder, app): return pw.chromium.launch_persistent_context(folder, channel='chromium', headless=True, args=[f'--disable-extensions-except={app}', f'--load-extension={app}'])
    for n in sizes:
        homes = {}
        for v, path in builds.items():
            homes[v] = tempfile.TemporaryDirectory(ignore_cleanup_errors=True); app = Path(path).resolve(); ctx = start(homes[v].name, app); p = Ext(ctx, app).page('popup.html?panel=1'); p.evaluate(SEED, n); p.close()
            w = ctx.new_page(); w.wait_for_timeout(3000); ctx.close()
        for t in range(-1, trials):                 # round -1 warms up the disk cache and is not kept
            for wait, v in [(q, b) for q in (100, 1500) for b in (list(builds) if t % 2 == 0 else list(builds)[::-1])]:
                app = Path(builds[v]).resolve(); ctx = start(homes[v].name, app); x = Ext(ctx, app); k = ctx.new_page(); k.wait_for_timeout(wait)
                p = x.page('popup.html?panel=1'); first = p.evaluate(FIRST); whole = p.evaluate(WHOLE, n)
                if t >= 0: raw.append({'build': v, 'n': n, 'trial': t, 'wait': wait, 'first_ms': round(first['ms'], 1), 'whole_ms': round(whole, 1), 'card': first['card']})
                ctx.close()
        for v, w in [(b, q) for q in (100, 1500) for b in builds]: r = [q for q in raw if q['n'] == n and q['build'] == v and q['wait'] == w]; print(n, v, 'opened after', w, 'ms:', 'first card', statistics.median(q['first_ms'] for q in r), max(q['first_ms'] for q in r), '| whole library', statistics.median(q['whole_ms'] for q in r), len(r), flush=True)
        for h in homes.values(): h.cleanup()
out.write_text(json.dumps({'trials': trials, 'raw': raw}, indent=1))
