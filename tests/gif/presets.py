"""Every preset of a build on the same clips: are they really different? usage: presets.py out.json app [clips]"""
import json, sys
from lab import *
out, app = Path(sys.argv[1]), sys.argv[2]; clips = sys.argv[3].split(',') if len(sys.argv) > 3 else ['photo', 'gradient', 'screen']
rows = []; keep = out.with_suffix(''); keep.mkdir(parents=True, exist_ok=True)
with lab({'x': app}) as (p, b):
    p.add_script_tag(url='/first/formats.js'); names = p.evaluate('Object.keys(RCFormats.PRESETS)'); p.evaluate('([b,l,c,o]) => run(b,l,c,o)', ['x', False, 'still.mp4', RECIPE])
    for c in clips:
        fixtures.fixture(c)
        for n in names:
            o = p.evaluate("n => RCFormats.gifRecipe(n, {mb: 2, side: 320, fps: 12, colors: 64, grade: 2})", n); r = p.evaluate('([b,l,c,o]) => run(b,l,c,o)', ['x', False, c + '.mp4', o])
            if 'error' in r: rows.append({'clip': c, 'preset': n, 'error': r['error']}); continue
            d = base64.b64decode(r['data']); g = keep / f'{c}-{n}.gif'; g.write_bytes(d); rows.append({'clip': c, 'preset': n, 'ms': r['ms'], 'bytes': len(d), 'facts': r['facts'], 'file': str(g), 'limit': o['maxBytes']})
def one(r): f = r['facts']; return {**r, **{k: v for k, v in metrics.compare(r['file'], fixtures.fixture(r['clip']), f['fps'], fixtures.SECONDS[r['clip']], 2).items() if k in ('psnr', 'ssim', 'seen_psnr', 'bands', 'flicker', 'colours', 'dur')}}
with ProcessPoolExecutor() as ex: good = list(ex.map(one, [r for r in rows if 'ms' in r]))
out.write_text(json.dumps(good + [r for r in rows if 'ms' not in r], indent=1))
for r in good: f = r['facts']; print(f"{r['clip']:10}{r['preset']:10}{f['width']}x{f['height']} {f['fps']:>4} fps {r['ms']:6.0f} ms {r['bytes']/1e6:6.2f} MB (limit {r['limit']/1e6:g}) psnr {r['psnr']:5.2f} ssim {r['ssim']:.4f} seen {r['seen_psnr']:5.2f} colours {r['colours'][0]:3} {f.get('kind')}")
