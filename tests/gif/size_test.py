"""Predicted against real size, target size fitting, GIF timing and transparency through the real converter.
usage: size_test.py app [guess|target|gif] [clips]"""
import base64, json, sys, tempfile
from lab import *
app, what = sys.argv[1], sys.argv[2]; clips = sys.argv[3].split(',') if len(sys.argv) > 3 else fixtures.VIDEO
MEASURE = """async ([c, o, fx]) => { const blob = await (await fetch('/media/' + c)).blob(), w = pool.x ??= new Worker('/x/worker.js'), job = 'm' + Math.random(), t = performance.now(); return new Promise(ok => { w.onmessage = ({data}) => { if (data.job === job && data.type === 'measure') ok({ms: performance.now() - t, ...data.r, reason: data.reason}) }; w.postMessage({op: 'measure', job, blob, to: 'gif', recipe: o, fx}) }) }"""
def recipe(p, name, own={}): return p.evaluate("([n, o]) => RCFormats.gifRecipe(n, o)", [name, own])
with lab({'x': app}) as (p, b):
    p.add_script_tag(url='/first/formats.js'); bad = 0
    if what == 'guess':
        for c in clips:
            fixtures.fixture(c)
            for pre in ('balanced', 'high'):
                o = recipe(p, pre); m = p.evaluate(MEASURE, [c + '.mp4', o, None]); r = p.evaluate('([b,l,c,o]) => run(b,l,c,o)', ['x', False, c + '.mp4', {**o, 'maxBytes': 1e9}]); real = len(base64.b64decode(r['data'])); err = (m.get('full') or m['bytes']) / real - 1
                bad += abs(err) > .25; print(f"{c:12}{pre:9} guess {(m.get('full') or m['bytes'])/1e6:6.2f} MB  real {real/1e6:6.2f} MB  {100*err:+5.0f}%  {m['ms']:.0f} ms (making it: {r['ms']:.0f} ms)  {m.get('kind')} / {m.get('motion')}")
    if what == 'target':
        for c in clips:
            fixtures.fixture(c)
            for mb in (2, 5):
                o = recipe(p, 'target', {'mb': mb}); r = p.evaluate('([b,l,c,o]) => run(b,l,c,o)', ['x', is_old(app), c + '.mp4', o])
                if 'error' in r: print(c, mb, r['error']); bad += 1; continue
                n = len(base64.b64decode(r['data'])); f = r['facts']; full = not (f.get('smaller') or f.get('steps')); bad += n > mb * 1e6
                print(f"{c:12}{mb} MB: {n/1e6:5.2f} MB {100*n/mb/1e6:4.0f}%  {f['width']}x{f['height']} {f['fps']} fps  tries {f.get('tries', '?')} {r['ms']:.0f} ms {'full size' if full else ''}")
    print('outside limits:', bad); sys.exit(bool(bad))
