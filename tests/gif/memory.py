"""Most memory of the page's process (JavaScript, canvases, decoder buffers) while a build converts. Read from /proc, not the JS heap.
usage: memory.py out.json clip side fps trials build=folder …"""
import json, sys, threading, time, statistics as st
from lab import *
out, clip, side, fps, trials = Path(sys.argv[1]), sys.argv[2], int(sys.argv[3]), int(sys.argv[4]), int(sys.argv[5]); builds = dict(a.split('=', 1) for a in sys.argv[6:]); fixtures.fixture(clip); rows = []
def renderers(root):                               # our browser's renderer processes only
    kids, todo = [], [root]
    while todo:
        q = todo.pop()
        for t in Path(f'/proc/{q}/task').glob('*/children'):
            try: c = [int(x) for x in t.read_text().split()]
            except OSError: continue
            kids += c; todo += c
    o = []
    for k in kids:
        try:
            if b'--type=renderer' in Path(f'/proc/{k}/cmdline').read_bytes(): o.append(k)
        except OSError: pass
    return o
def used(pids):
    n = 0
    for p in pids:
        try: n += next(int(l.split()[1]) for l in Path(f'/proc/{p}/smaps_rollup').read_text().splitlines() if l.startswith('Pss:')) * 1024
        except (OSError, StopIteration): pass
    return n
for t in range(trials):
    for k in (list(builds) if t % 2 == 0 else list(builds)[::-1]):
        with lab({k: builds[k]}) as (p, b):
            o = recipe_for(builds[k], {**RECIPE, 'side': side, 'fps': fps}); pids = renderers(os.getpid()); time.sleep(.5); before = used(pids); peak, on = [before], [True]
            def watch():
                while on[0]: peak[0] = max(peak[0], used(pids)); time.sleep(.02)
            w = threading.Thread(target=watch); w.start(); r = p.evaluate('([b,l,c,o]) => run(b,l,c,o).then(r => ({ms: r.ms, error: r.error, n: (r.data || "").length}))', [k, is_old(builds[k]), clip + '.mp4', o]); on[0] = False; w.join(); time.sleep(2); after = used(pids)
            rows.append({'build': k, 'clip': clip, 'side': side, 'fps': fps, 'before': before, 'peak': peak[0], 'after': after, 'ms': r['ms'], 'error': r.get('error')})
out.write_text(json.dumps(rows, indent=1))
for k in builds: v = [r for r in rows if r['build'] == k]; f = lambda n: st.median(r[n] for r in v) / 1e6; print(f"{clip} {side}/{fps} {k:7} before {f('before'):4.0f}  peak {f('peak'):5.0f}  grew {f('peak') - f('before'):5.0f}  2 s after {f('after'):5.0f} MB  ({len(v)} runs)")
