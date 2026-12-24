"""How much of the browser's picture cache (shared memory of the extension's process) cancelled GIFs of a 720p clip leave behind.
usage: picture_cache.py [app]"""
import base64, sys
from harness import *
app = sys.argv[1] if len(sys.argv) > 1 else 'extension'; src = (Path(__file__).parent / 'stress_test.py').read_text()
exec(src[src.index('def renderers'):src.index('def pss')]); exec(next(l for l in src.splitlines() if l.startswith('PUT = ')))
CUT = "async ([ms]) => { const c = new AbortController(), p = variantNow({id: 'big', form: 'gif', again: true, quiet: true}, {priv: false}, null, c.signal); setTimeout(() => c.abort(), ms); await p }"
def biggest():
    o = []
    for p in renderers():
        d = {l.split(':')[0]: int(l.split()[1]) / 1000 for l in Path(f'/proc/{p}/smaps_rollup').read_text().splitlines()[1:] if l.startswith('Pss')}; o.append((d['Pss'], d.get('Pss_Anon', 0), d.get('Pss_Shmem', 0)))
    return 'whole process %.0f MB, private %.0f, shared (picture cache) %.0f' % max(o)
with browser(app) as x:
    x.sw.evaluate(PUT, ['big', base64.b64encode(media('big.mp4').read_bytes()).decode(), 'video/mp4', {}]); keeper = x.page('news.html'); keeper.wait_for_timeout(2000); print('start:', biggest())
    for ms in (30, 60, 100, 150, 200, 300, 400, 600, 800, 1200): x.sw.evaluate(CUT, [ms]); keeper.wait_for_timeout(300); print(f'cancelled after {ms} ms:', biggest(), flush=True)
