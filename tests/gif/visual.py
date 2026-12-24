"""Side-by-side pictures of difficult clips: source, 4.0.0, 5.0.0, 5.0.1. Same moment, same crop, enlarged without smoothing.
usage: visual.py <folder with clip-version.gif from lab.py --keep> <out folder> [clip …]"""
import json, subprocess, sys
from pathlib import Path
import numpy as np
from PIL import Image, ImageDraw, ImageFont
sys.path.insert(0, str(Path(__file__).resolve().parent)); import fixtures, metrics
I, O = Path(sys.argv[1]), Path(sys.argv[2]); O.mkdir(parents=True, exist_ok=True); V = ('4.0.0', '5.0.0', '5.0.1'); font = ImageFont.load_default(15)
CLIPS = sys.argv[3:] or ['gradient', 'skin', 'night', 'portrait', 'photo', 'screen', 'cartoon', 'noisy']; index = []
def source(c, w, h, n):                            # the clips do not name their colour matrix; the browser takes BT.709, FFmpeg would take BT.601
    vf = f'fps=15:round=near,scale={w}:{h}:flags=area+accurate_rnd+full_chroma_int+full_chroma_inp:in_color_matrix=bt709,format=rgb24'
    b = subprocess.run(['ffmpeg', '-v', 'error', '-i', str(fixtures.fixture(c)), '-vf', vf, '-frames:v', str(n + 1), '-f', 'rawvideo', '-'], capture_output=True, check=True).stdout
    return np.frombuffer(b, np.uint8).reshape(-1, h, w, 3)[n]
for c in CLIPS:
    if not all((I / f'{c}-{v}.gif').exists() for v in V): print('no files for', c); continue
    t = 2.0; n = int(t * 15); gifs = {v: metrics.parse((I / f'{c}-{v}.gif').read_bytes()) for v in V}; w, h = gifs['5.0.1']['w'], gifs['5.0.1']['h']; src = source(c, w, h, n); pics = {'Source': src}
    for v in V: a, at = metrics.shown(I / f'{c}-{v}.gif', gifs[v], [(n + .5) / 15]); pics[v] = a[at[0]]
    # the crop with the largest difference between any version and the source, on a 32 px grid
    cw, ch = min(160, w), min(120, h); dif = sum(np.abs(metrics.gauss(pics[v].astype(np.float32), 2) - metrics.gauss(src.astype(np.float32), 2)).sum(2) for v in V); s = np.pad(dif.cumsum(0).cumsum(1), ((1, 0), (1, 0)))
    x, y = max(((x, y) for y in range(0, h - ch + 1, 8) for x in range(0, w - cw + 1, 8)), key=lambda p: s[p[1] + ch, p[0] + cw] - s[p[1], p[0] + cw] - s[p[1] + ch, p[0]] + s[p[1], p[0]])
    im = Image.new('RGB', (4 * 328 - 8, 28 + 246 + 28), 'white'); d = ImageDraw.Draw(im)
    for i, (k, a) in enumerate(pics.items()): im.paste(Image.fromarray(a[y:y + ch, x:x + cw]).resize((320, round(ch * 320 / cw)), Image.NEAREST), (i * 328, 28)); d.text((i * 328, 5), k + ('' if k == 'Source' else '   %.2f MB' % ((I / f'{c}-{k}.gif').stat().st_size / 1e6)), fill='#191919', font=font)
    d.text((0, 28 + 246 + 4), f'{c}: part of the picture at {t:.0f} s where the versions differ most from the source, twice as large', fill='#555', font=font); im.save(O / f'{c}.png'); index.append(c); print(c, (x, y))
(O / 'index.json').write_text(json.dumps(index))
