"""Where the time goes: CPU profile of one GIF conversion, run in a page so DevTools can sample it.
usage: profile.py build-folder clip [clip …] [--lines]   (5.x builds)"""
import collections, json, sys
from lab import *
def page_for(p):
    p.evaluate("""() => { window.importScripts = () => {}; const w = window.postMessage; }""")
    for f in ('fit-engine.js', 'proc.js', 'formats.js', 'gif-engine.js', 'clip-engine.js'): p.add_script_tag(url='/first/' + f)
def run(folder, clips, lines=False, o={}):
    res = {}
    with lab({'b': folder}) as (p, b):
        page_for(p); s = p.context.new_cdp_session(p); s.send('Profiler.enable'); s.send('Profiler.setSamplingInterval', {'interval': 200})
        go = """async ([c, o]) => { const blob = await (await fetch('/media/' + c + '.mp4')).blob(), t = performance.now(), r = await ClipEngine.convert(blob, {to: 'gif', recipe: o, force: true}, () => {}, new AbortController().signal); return {ms: performance.now() - t, bytes: r.blob.size, facts: r.facts} }"""
        p.evaluate(go, ['still', {**RECIPE, **o}])
        for c in clips:
            p.evaluate(go, [c, {**RECIPE, **o}]); s.send('Profiler.start'); r = p.evaluate(go, [c, {**RECIPE, **o}]); prof = s.send('Profiler.stop')['profile']
            nodes = {n['id']: n for n in prof['nodes']}; self_t = collections.Counter(); line_t = collections.Counter(); par = {k: n['id'] for n in prof['nodes'] for k in n.get('children', [])}
            for sid, dt in zip(prof['samples'], prof['timeDeltas']):
                n = nodes[sid]; f = n['callFrame']; name = f['functionName'] or '(anonymous)'; where = f['url'].rsplit('/', 1)[-1]
                if not where:                      # native call: name the caller too
                    q = par.get(sid); g = nodes[q]['callFrame'] if q else None
                    if g and g['url']: name += ' < ' + (g['functionName'] or '(anonymous)') + ' ' + g['url'].rsplit('/', 1)[-1]
                self_t[(name, where)] += dt / 1000
            for n in prof['nodes']:
                if n['callFrame']['url'].endswith('gif-engine.js'):
                    for t in n.get('positionTicks', []): line_t[t['line']] += t['ticks'] * .2
            tot = sum(self_t.values()); print(f"\n== {c}: {r['ms']:.0f} ms, {r['bytes']/1e3:.0f} KB, sampled {tot:.0f} ms", r['facts'].get('times', ''))
            for (n, w), t in self_t.most_common(16): print(f'{t:8.1f} ms {100*t/tot:5.1f}%  {n}  {w}')
            if lines: src = (Path(folder) / 'gif-engine.js').read_text().split('\n'); [print(f'   {t:7.1f} ms  L{l}: {src[l-1].strip()[:120]}') for l, t in line_t.most_common(22)]
            res[c] = {f'{n} {w}': round(t, 1) for (n, w), t in self_t.most_common(40)}
    return res
if __name__ == '__main__':
    a = [x for x in sys.argv[1:] if not x.startswith('--')]; run(a[0], a[1:], '--lines' in sys.argv)
