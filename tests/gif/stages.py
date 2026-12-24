"""Splits a conversion into stages, each measured on its own in the browser: decode, +resize, +copies, +read back.
usage: stages.py out.json clip …"""
import json, statistics, sys
from lab import *
JS = """async ([c, side, fps, mode]) => {
  const src = (await RCCore.open(await (await fetch('/media/' + c + '.mp4')).blob())).src, k = Math.min(1, Math.sqrt(side * side * 9 / 16 / (src.sw * src.sh))), w = Math.round(src.sw * k / 2) * 2, h = Math.round(src.sh * k / 2) * 2;
  const n = Math.round(src.dur * fps), all = Array.from({length: n}, (_, i) => i / fps), few = Array.from({length: Math.min(14, n)}, (_, i) => (i + .5) * src.dur / Math.min(14, n)), ts = mode === 'samples' ? few : all;
  const mk = () => { const v = new OffscreenCanvas(w, h); return [v, v.getContext('2d', {willReadFrequently: true})] }, a = mk(), b = mk(), d = mk();
  const t = performance.now(); let sum = 0;
  for await (const f of src.frames(ts, mode === 'decode' ? 16 : w, mode === 'decode' ? 16 : h)) {
    if (mode === 'copies') { a[1].clearRect(0, 0, w, h); a[1].drawImage(f, 0, 0, w, h); b[1].drawImage(a[0], 0, 0); d[1].clearRect(0, 0, w, h); d[1].drawImage(b[0], 0, 0) }
    if (mode === 'read') { d[1].drawImage(f, 0, 0); sum += d[1].getImageData(0, 0, w, h).data[5] } }
  return performance.now() - t }"""
if __name__ == '__main__':
    out, clips, res = Path(sys.argv[1]), sys.argv[2:] or fixtures.VIDEO, {}
    for c in clips: fixtures.fixture(c)
    with lab({'b': Path(__file__).resolve().parents[2] / 'extension'}) as (p, b):
        p.evaluate("() => { window.importScripts = () => {} }")
        for f in ('fit-engine.js', 'proc.js'): p.add_script_tag(url='/first/' + f)
        for c in clips:
            r = {m: round(statistics.median(p.evaluate(JS, [c, 480, 15, m]) for _ in range(4)), 1) for m in ('samples', 'decode', 'resize', 'copies', 'read')}; res[c] = r; print(c, r, flush=True)
    out.parent.mkdir(parents=True, exist_ok=True); out.write_text(json.dumps(res, indent=1))
