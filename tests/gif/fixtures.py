"""Deterministic clips for the GIF tests. fixture(name) returns the path of the file, made on first use.
The first seven are exactly those of the 5.0.0 benchmark. The others are closer to what people really convert."""
import math, os, subprocess, tempfile
from pathlib import Path
import numpy as np
from PIL import Image, ImageDraw, ImageFont
HERE = Path(__file__).resolve().parent
OUT = Path(os.environ.get('RC_GIF_MEDIA') or Path(tempfile.gettempdir()) / 'rc-gif-media')
W, H, R = 854, 480, 30
X264 = ['-c:v', 'libx264', '-crf', '12', '-preset', 'veryfast', '-pix_fmt', 'yuv420p']
def ff(*a): subprocess.run(['ffmpeg', '-y', '-v', 'error', *map(str, a)], check=True)

LAVFI = {   # name: (seconds, arguments)
 'motion': (4, ['-f','lavfi','-i','testsrc2=size=854x480:rate=30','-t',4]),
 'gradient': (4, ['-f','lavfi','-i','gradients=size=854x480:rate=30:c0=0x102040:c1=0x70a0d0:c2=0xf0c0a0:n=3:speed=0.02:seed=7','-t',4]),
 'skin': (4, ['-f','lavfi','-i','gradients=size=854x480:rate=30:c0=0x8d5524:c1=0xe0ac69:c2=0xffdbac:c3=0xc68642:n=4:speed=0.01:seed=7','-t',4]),
 'noisy': (4, ['-f','lavfi','-i','mandelbrot=size=854x480:rate=30','-t',4,'-vf','noise=alls=14:allf=t']),
 'still': (4, ['-f','lavfi','-i','color=0x335577:size=854x480:rate=30','-f','lavfi','-i','color=orange:size=50x50:rate=30','-filter_complex',"[0][1]overlay=x='mod(t*120,800)':y=200",'-t',4]),
 'long': (20, ['-f','lavfi','-i','mandelbrot=size=854x480:rate=30','-t',20]),
 'slow': (12, ['-f','lavfi','-i','gradients=size=854x480:rate=30:c0=0x102040:c1=0x70a0d0:c2=0xf0c0a0:n=3:speed=0.006:seed=7','-t',12]),
 'vfr': (4, ['-f','lavfi','-i','testsrc2=size=854x480:rate=30','-t',4,'-vf',"select='if(lt(t,2),1,not(mod(n,3)))'",'-fps_mode','vfr'])}

def pic(name, w=None):
    im = Image.open(HERE / 'assets' / name).convert('RGB'); return im if not w else im.resize((w, round(im.height * w / im.width)), Image.LANCZOS)
def font(px, bold=False):
    for f in ('/usr/share/fonts/truetype/dejavu/DejaVuSans%s.ttf' % ('-Bold' if bold else ''), 'C:/Windows/Fonts/%s.ttf' % ('arialbd' if bold else 'arial')):
        if Path(f).exists(): return ImageFont.truetype(f, px)
    return ImageFont.load_default(px)
def crop(im, cx, cy, w):                          # a W×H view of the picture, w source pixels wide, with sub-pixel position
    k = w / W; return im.transform((W, H), Image.AFFINE, (k, 0, cx - w / 2, 0, k, cy - w * H / W / 2), Image.BICUBIC)
def noise(im, rng, s):
    a = np.asarray(im, np.int16) + rng.normal(0, s, (H, W, 1)).astype(np.int16) + rng.normal(0, s * .5, (H, W, 3)).astype(np.int16)
    return Image.fromarray(np.clip(a, 0, 255).astype(np.uint8))

def photo(n):
    im, rng = pic('coffee.png', 1500), np.random.default_rng(1)
    for i in range(n):
        t = i / R; yield noise(crop(im, 620 + 60 * t + 6 * math.sin(t * 5.1), 480 + 20 * t + 5 * math.sin(t * 7.3), 900 - 30 * t), rng, 3)
def portrait(n):
    im, rng = pic('astronaut.png', 1100), np.random.default_rng(2)
    for i in range(n): t = i / R; yield noise(crop(im, 480 + 5 * math.sin(t * 1.7), 300 + 4 * math.sin(t * 2.3), 620 - 12 * t), rng, 2)
def still_photo(n):                               # a tripod shot: only the noise and one small thing move
    im, rng = crop(pic('chelsea.png', 1000), 500, 330, 900), np.random.default_rng(3)
    for i in range(n):
        f = im.copy(); d = ImageDraw.Draw(f); a = i / R * 2.2; x, y = 640 + 70 * math.cos(a), 120 + 50 * math.sin(a); d.ellipse((x - 14, y - 14, x + 14, y + 14), fill='#ff4060'); yield noise(f, rng, 1.6)
def screen(n):
    f, b = font(15), font(20, True); words = 'the quick brown fox jumps over a lazy dog while seven bright wizards pack my box with liquor jugs'.split(); rng = np.random.default_rng(4)
    page = Image.new('RGB', (620, 2400), '#ffffff'); d = ImageDraw.Draw(page); y = 20
    while y < 2350:
        d.text((24, y), ' '.join(rng.choice(words, 4)).title(), font=b, fill='#14213d'); y += 34
        for _ in range(4): d.text((24, y), ' '.join(rng.choice(words, 10)), font=f, fill='#333333'); y += 22
        d.rounded_rectangle((24, y + 6, 170, y + 38), 8, fill='#2563eb'); d.text((48, y + 12), 'Read more', font=f, fill='white'); y += 66
    for i in range(n):
        t = i / R; im = Image.new('RGB', (W, H), '#f1f3f5'); d = ImageDraw.Draw(im); s = int(min(900, max(0, (t - .6) * 260)) // 1) if t < 3 else 624
        im.paste(page.crop((0, s, 620, s + 440)), (210, 40)); d.rectangle((0, 0, W, 40), fill='#1f2937'); d.text((14, 10), 'Example app', font=f, fill='white'); d.rectangle((0, 40, 200, H), fill='#e5e7eb')
        for k in range(8): d.rounded_rectangle((14, 60 + k * 44, 186, 92 + k * 44), 6, fill='#2563eb' if k == int(t * 1.5) % 8 else '#d1d5db')
        x, y = 500 + 120 * math.sin(t * 1.3), 250 + 80 * math.cos(t * 1.1); d.polygon([(x, y), (x, y + 18), (x + 5, y + 14), (x + 12, y + 13)], fill='black', outline='white'); yield im
def cartoon(n):
    for i in range(n):
        t = i / R; im = Image.new('RGB', (W * 2, H * 2), '#8ecae6'); d = ImageDraw.Draw(im); d.rectangle((0, 720, W * 2, H * 2), fill='#52b788'); d.ellipse((1400, 80, 1560, 240), fill='#ffb703', outline='#023047', width=8)
        for k in range(3): x = (k * 640 + t * 160) % 2100 - 200; [d.ellipse((x + dx, 140 + dy + k * 40, x + dx + 150, 230 + dy + k * 40), fill='white') for dx, dy in ((0, 20), (70, -10), (140, 20))]
        x, y = 380 + t * 230, 700 - abs(math.sin(t * 4)) * 260
        d.ellipse((x - 110, y - 110, x + 110, y + 110), fill='#fb8500', outline='#023047', width=10); d.ellipse((x - 50, y - 50, x - 20, y - 10), fill='#023047'); d.ellipse((x + 20, y - 50, x + 50, y - 10), fill='#023047'); d.arc((x - 50, y - 20, x + 50, y + 60), 20, 160, fill='#023047', width=10)
        yield im.resize((W, H), Image.LANCZOS)
def cuts(n):
    a, b, c = pic('coffee.png', 1300), pic('rocket.jpg', 1100), pic('chelsea.png', 1100); rng = np.random.default_rng(5)
    for i in range(n):
        t = i / R; f = crop(a, 600 + 40 * t, 420, 860) if t < 1.3 else crop(b, 560, 380 - 20 * t, 800 - 20 * t) if t < 2.6 else crop(c, 560, 350 + 10 * t, 850)
        if t > 3.4: f = Image.eval(f, lambda v, k=max(0, 1 - (t - 3.4) / .55): int(v * k))
        yield noise(f, rng, 1.5)
def night(n):                                     # dark, smooth, slowly changing: where bands show first
    y, x = np.mgrid[0:H, 0:W].astype(np.float32); rng = np.random.default_rng(6)
    for i in range(n):
        t = i / R; g = np.exp(-(((x - 250 - 60 * t) / 260) ** 2 + ((y - 200) / 200) ** 2)); s = y / H
        a = np.stack([10 + 34 * s + 60 * g, 14 + 26 * s + 44 * g, 34 + 40 * s + 70 * g], -1) + rng.normal(0, .6, (H, W, 1)); yield Image.fromarray(np.clip(a, 0, 255).astype(np.uint8))
def film(n):                                      # several scenes of different kinds
    k = n // 5; yield from photo(k); yield from cartoon(k); yield from still_photo(k); yield from screen(k); yield from portrait(n - 4 * k)
DRAWN = {'photo': photo, 'portrait': portrait, 'still_photo': still_photo, 'screen': screen, 'cartoon': cartoon, 'cuts': cuts, 'night': night}
SECONDS = {**{k: v[0] for k, v in LAVFI.items()}, **{k: 4 for k in DRAWN}, 'sticker': 1.6, 'film': 14}
VIDEO = [k for k in LAVFI if k != 'slow'] + [*DRAWN]     # the measured set. 'slow' and 'film' are only for size prediction

def sticker(o):                                   # animated GIF with a see-through background and uneven timing
    fr, ms = [], []
    for i in range(12):
        im = Image.new('RGBA', (320, 320), (0, 0, 0, 0)); d = ImageDraw.Draw(im); a = i * math.pi / 6; r = 110 + 14 * math.sin(a)
        d.ellipse((160 - r, 160 - r, 160 + r, 160 + r), fill=(255, 183, 3, 255), outline=(2, 48, 71, 255), width=8); d.ellipse((110, 110, 140, 150), fill=(2, 48, 71, 255)); d.ellipse((180, 110, 210, 150), fill=(2, 48, 71, 255)); d.arc((105, 120, 215, 230), 20, 160, fill=(2, 48, 71, 255), width=9)
        fr.append(im); ms.append(200 if i % 4 == 0 else 110)
    fr[0].save(o, save_all=True, append_images=fr[1:], duration=ms, loop=0, disposal=2)

def fixture(name):
    OUT.mkdir(parents=True, exist_ok=True); p = OUT / (name + ('.gif' if name == 'sticker' else '.mp4'))
    if p.exists(): return p
    t = OUT / ('tmp-%d-%s' % (os.getpid(), p.name))
    if name == 'sticker': sticker(t)
    elif name in LAVFI: ff(*LAVFI[name][1], *X264, t)
    else:
        q = subprocess.Popen(['ffmpeg', '-y', '-v', 'error', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-s', f'{W}x{H}', '-r', str(R), '-i', '-', *X264, str(t)], stdin=subprocess.PIPE)
        for f in (film if name == 'film' else DRAWN[name])(SECONDS[name] * R): q.stdin.write(f.tobytes())
        q.stdin.close(); assert q.wait() == 0
    t.replace(p); return p
if __name__ == '__main__':
    from concurrent.futures import ProcessPoolExecutor
    with ProcessPoolExecutor() as ex: [print(p, p.stat().st_size) for p in ex.map(fixture, [*VIDEO, 'sticker'])]
