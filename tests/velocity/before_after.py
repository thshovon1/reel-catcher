"""The same situations in 5.0.0 and 5.0.1, side by side, and a contact sheet of 5.0.1. usage: before_after.py [out folder] [pairs|sheet|all] [5.0.0 folder] [5.0.1 folder]
Writes pair-*.png, now-*.png and contact-sheet.html (self-contained)."""
import base64, html, io, sys
from harness import *
from PIL import Image, ImageDraw, ImageFont
O = Path(sys.argv[1] if len(sys.argv) > 1 else ROOT / 'evidence/screenshots'); part = sys.argv[2] if len(sys.argv) > 2 else 'all'; OLD = Path(sys.argv[3] if len(sys.argv) > 3 else ROOT / 'previous/5.0.0'); NEW = Path(sys.argv[4] if len(sys.argv) > 4 else ROOT / 'app'); O.mkdir(parents=True, exist_ok=True)
PUT = "async ([id, b, mime, more]) => { const f = new Blob([unb64(b)], {type: mime}); await ClipDB.put(Object.assign({id, kind: /gif/.test(mime) ? 'gif' : 'video', mime, size: f.size, info: '', created: Date.now(), name: id, thumb: '', src: '', key: '', fav: false, expires: Date.now() + 7200000, probed: 9}, more), f) }"
BG = {'bright': "color=white:s=640x360:r=25,drawbox=x='mod(t*60\\,600)':y=150:w=40:h=40:color=0xffe8b0:t=fill", 'dark': "color=0x05070b:s=640x360:r=25,drawbox=x='mod(t*60\\,600)':y=150:w=40:h=40:color=0x142030:t=fill", 'busy': 'mandelbrot=s=640x360:r=25,noise=alls=40:allf=t', 'colour': 'testsrc2=s=640x360:r=25'}
for k, s in BG.items(): RECIPES['ba-%s.mp4' % k] = lambda o, s=s: ff('-f', 'lavfi', '-i', s, '-t', 3, '-c:v', 'libx264', '-preset', 'veryfast', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', o)
def thumb(i):
    p = MEDIA / ('ba-th%d.jpg' % i); MEDIA.mkdir(parents=True, exist_ok=True)
    if not p.exists(): subprocess.run(['ffmpeg', '-y', '-v', 'error', '-f', 'lavfi', '-i', 'gradients=size=292x164:c0=%s:c1=%s:n=2' % (('0x102a43', '0x7b2d26', '0x1f4d3a', '0x3d2c5e')[i], ('0xf0b429', '0xf7c59f', '0x9fd8cb', '0xff76af')[i]), '-frames:v', '1', str(p)], check=True)
    return 'data:image/jpeg;base64,' + base64.b64encode(p.read_bytes()).decode()
def fill(x):
    put = lambda id, f, mime, **m: x.sw.evaluate(PUT, [id, base64.b64encode(media(f).read_bytes()).decode(), mime, m]); now = int(time.time() * 1000)
    for i, (f, m, n) in enumerate((('video.mp4', 'video/mp4', 'Harbour at dusk'), ('video2.mp4', 'video/mp4', 'Fractal zoom'), ('vp9.webm', 'video/webm', 'Screen recording'), ('anim.gif', 'image/gif', 'Wave'))): put('c%d' % i, f, m, name=n, thumb=thumb(i), created=now - i * 60000, w=640, h=360, dur=4, **({'fav': True, 'expires': None} if i == 0 else {}))
    put('g1', 'anim.gif', 'image/gif', parent='c1', name='Fractal zoom', created=now - 50000); x.sw.evaluate("() => refresh()"); time.sleep(1)
grab = lambda p, **k: Image.open(io.BytesIO(p.screenshot(**k))).convert('RGB')
def video(f, w, h, extra=''): return '<video src="/%s" autoplay loop muted playsinline width=%d height=%d style="object-fit:cover;display:block;%s"></video>' % (f, w, h, extra)
def hover(x, url, body, size, at, box=None):
    p = x.html(url, '<style>body{margin:0;background:#fff}</style>' + body, 'A page'); p.set_viewport_size({'width': size[0], 'height': size[1]}); p.wait_for_timeout(700); p.mouse.move(*at); p.mouse.move(at[0] + 7, at[1] + 5); p.wait_for_timeout(1300); im = grab(p, **({'clip': dict(zip(('x', 'y', 'width', 'height'), box))} if box else {})); p.close(); return im
def tab(x, u, size, prep=None): p = x.page(u, size); p.wait_for_timeout(700); prep and prep(p); p.wait_for_timeout(500); im = grab(p); p.close(); return im
def pick(name): return lambda p: (p.locator('.row:has-text("%s") input' % name).click(), p.wait_for_timeout(900))
def pairs(app):
    o = {}
    with serve() as url, browser(app, device_scale_factor=2) as x:
        o['A silent loop: the first button names the format'] = hover(x, url, video('loop.mp4', 440, 248), (440, 248), (200, 120))
        media('ba-colour.mp4')
        o['A small player at the right edge of the window'] = hover(x, url, '<div style="position:absolute;left:330px;top:14px">' + video('ba-colour.mp4', 100, 100) + '</div>', (440, 130), (370, 80))
        fill(x)
        def low(p): pick('Screen')(p)
        o['Downloads on a laptop screen, a WebM selected'] = tab(x, 'downloads.html', (1366, 657), low)
        o['Clip Studio in a 1024 pixel wide window'] = tab(x, 'editor.html?id=c1', (1024, 700), lambda p: p.wait_for_timeout(1200))
        run = lambda p: p.evaluate("() => { busy.set('c0', {form: 'gif', p: .45}); document.querySelector('.card[data-id=c0] .forms').outerHTML = formChips(current.get('c0')) }")
        o['Side panel 360 pixels wide, while a GIF is made'] = tab(x, 'popup.html?panel=1', (360, 620), run)
    return o
def sheet(app):
    o = {}
    with serve() as url, browser(app, device_scale_factor=2) as x:
        for k in BG: media('ba-%s.mp4' % k)
        for k in BG: o['Buttons over a %s picture' % k] = hover(x, url, video('ba-%s.mp4' % k, 400, 225), (400, 225), (200, 120))
        o['Ordinary video with sound'] = hover(x, url, '<video src="/video.mp4" autoplay muted controls width=400 height=225 style="display:block"></video>', (400, 225), (200, 100))
        o['Native animated GIF'] = hover(x, url, '<img src="/anim.gif" width=400 height=225 style="display:block">', (400, 225), (200, 120)); fill(x); L = lambda s, u, z, f=None: o.__setitem__(s, tab(x, u, z, f))
        L('Library in the side panel', 'popup.html?panel=1', (400, 700)); L('Gallery', 'popup.html?panel=1', (400, 700), lambda p: p.click('#viewBtn')); L('All files of a clip', 'popup.html?panel=1', (400, 700), lambda p: (p.evaluate("document.querySelector('.grid') && document.querySelector('#viewBtn').click()"), p.wait_for_timeout(200), p.locator('.card[data-id=c1] [data-act=forms]').click()))
        L('Clip menu', 'popup.html?panel=1', (400, 700), lambda p: p.locator('.card[data-id=c1] .dots').click()); L('Narrow panel', 'popup.html?panel=1', (292, 700)); L('Quick settings', 'popup.html', (438, 590), lambda p: p.evaluate("document.querySelector('#settings').showPopover()"))
        L('Clip Studio', 'editor.html?id=c1', (1280, 760), lambda p: p.wait_for_timeout(1300)); L('Downloads', 'downloads.html', (1280, 760), pick('Screen')); L('Settings', 'options.html', (1280, 760)); L('Library manager', 'manager.html', (1280, 760)); L('Library manager: storage', 'manager.html#storage', (1280, 760))
        for t, n in (('velocity', 'Velocity'), ('midnight', 'Obsidian'), ('night', 'Midnight'), ('graphite', 'Graphite'), ('aurora', 'Aurora'), ('frost', 'Porcelain'), ('oled', 'OLED Black'), ('original', 'Original')): x.sw.evaluate("t => chrome.storage.local.set({theme: t})", t); time.sleep(.2); L('Theme: ' + n, 'popup.html?panel=1', (400, 520))
    return o
def name(s): return ''.join(c if c.isalnum() else '-' for c in s.lower()).strip('-')[:48]
def jpg(im, w): im = im.resize((w, round(im.height * w / im.width)), Image.LANCZOS) if im.width > w else im; b = io.BytesIO(); im.save(b, 'JPEG', quality=86); return 'data:image/jpeg;base64,' + base64.b64encode(b.getvalue()).decode()
if __name__ == '__main__':
    if part in ('pairs', 'all'):
        a, b = pairs(OLD), pairs(NEW)
        for k in b: a[k].save(O / ('pair-%s-5.0.0.png' % name(k))); b[k].save(O / ('pair-%s-5.0.1.png' % name(k)))
        (O / 'pairs.json').write_text(json.dumps([[k, 'pair-%s-5.0.0.png' % name(k), 'pair-%s-5.0.1.png' % name(k)] for k in b], indent=1)); print('PASS', len(b), 'pairs')
    if part in ('sheet', 'all'):
        s = sheet(NEW)
        for k, im in s.items(): im.save(O / ('now-%s.png' % name(k)))
        (O / 'sheet.json').write_text(json.dumps([[k, 'now-%s.png' % name(k)] for k in s], indent=1)); print('PASS', len(s), 'pictures')
    if (O / 'pairs.json').exists() and (O / 'sheet.json').exists():
        P, N = json.loads((O / 'pairs.json').read_text()), json.loads((O / 'sheet.json').read_text()); im = lambda f, w: jpg(Image.open(O / f).convert('RGB'), w); e = html.escape
        (O / 'contact-sheet.html').write_text('<!doctype html><html lang=en><meta charset=utf-8><meta name=viewport content="width=device-width"><title>Reel Catcher 5.0.1: contact sheet</title><style>:root{color-scheme:light dark}body{font:16px/1.5 system-ui,sans-serif;max-width:1240px;margin:0 auto;padding:32px 20px;background:light-dark(#fff,#191919);color:light-dark(#191919,#efefef)}p,figcaption{color:light-dark(#555,#aaa)}.two{display:grid;grid-template-columns:1fr 1fr;gap:16px;align-items:start}.all{display:grid;grid-template-columns:repeat(auto-fill,minmax(360px,1fr));gap:24px 16px;align-items:start}figure{margin:0}img{max-width:100%;border:1px solid light-dark(#ddd,#444);border-radius:8px;display:block}figcaption{font-size:14px;margin-top:6px}@media(max-width:760px){.two,.all{grid-template-columns:1fr}}</style><h1>Reel Catcher 5.0.1: contact sheet</h1><p>Real screenshots from Chromium on Linux with synthetic clips. Nothing is drawn by hand.</p><h2>Before and after</h2>'
            + ''.join('<h3>%s</h3><div class=two><figure><img alt="5.0.0" src="%s"><figcaption>5.0.0</figcaption></figure><figure><img alt="5.0.1" src="%s"><figcaption>5.0.1</figcaption></figure></div>' % (e(k), im(a, 1200), im(b, 1200)) for k, a, b in P) + '<h2>5.0.1</h2><div class=all>' + ''.join('<figure><img alt="%s" src="%s"><figcaption>%s</figcaption></figure>' % (e(k), im(f, 900), e(k)) for k, f in N) + '</div></html>'); print('PASS contact sheet', round((O / 'contact-sheet.html').stat().st_size / 1e6, 2), 'MB')
