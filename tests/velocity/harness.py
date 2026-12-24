"""Shared real-browser harness: synthetic media, a local server and a throwaway Chromium profile.

Nothing here touches a live site or profile. Media is generated with FFmpeg on demand.
"""
import json, os, re, shutil, subprocess, sys, tempfile, time
from contextlib import contextmanager
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from threading import Thread
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[2]
MEDIA = Path(os.environ.get('RC_MEDIA') or Path(tempfile.gettempdir()) / 'rc-velocity-media')
SRC = 'testsrc2=size={w}x{h}:rate={r}'

def ff(*args):
    subprocess.run(['ffmpeg', '-y', '-v', 'error', *map(str, args)], check=True)

RECIPES = {
    'video.mp4': lambda o: ff('-f', 'lavfi', '-i', SRC.format(w=640, h=360, r=30), '-f', 'lavfi', '-i', 'sine=frequency=440',
                              '-t', 4, '-c:v', 'libx264', '-preset', 'veryfast', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-movflags', '+faststart', o),
    'video2.mp4': lambda o: ff('-f', 'lavfi', '-i', 'mandelbrot=size=480x270:rate=24', '-f', 'lavfi', '-i', 'sine=frequency=880',
                               '-t', 3, '-c:v', 'libx264', '-preset', 'veryfast', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-movflags', '+faststart', o),
    'loop.mp4': lambda o: ff('-f', 'lavfi', '-i', SRC.format(w=480, h=270, r=25), '-t', 3, '-c:v', 'libx264', '-preset', 'veryfast',
                             '-pix_fmt', 'yuv420p', '-an', '-movflags', '+faststart', o),
    'anim.gif': lambda o: ff('-f', 'lavfi', '-i', SRC.format(w=240, h=136, r=10), '-t', 2, o),
    'loop2.mp4': lambda o: ff('-f', 'lavfi', '-i', 'mandelbrot=size=480x270:rate=25', '-t', 3, '-c:v', 'libx264', '-preset', 'veryfast', '-pix_fmt', 'yuv420p', '-an', '-movflags', '+faststart', o),
    'loop3.mp4': lambda o: ff('-f', 'lavfi', '-i', 'life=size=240x136:rate=20:mold=10:ratio=.4:death_color=#C83232:life_color=#00ff00,scale=480:-2:flags=neighbor', '-t', 3, '-c:v', 'libx264', '-preset', 'veryfast', '-pix_fmt', 'yuv420p', '-an', '-movflags', '+faststart', o),
    'anim2.gif': lambda o: ff('-f', 'lavfi', '-i', 'mandelbrot=size=240x136:rate=10', '-t', 2, o),
    'sticker.gif': lambda o: sticker(o),
    'vp9.webm': lambda o: ff('-f', 'lavfi', '-i', SRC.format(w=320, h=180, r=25), '-f', 'lavfi', '-i', 'sine=frequency=300', '-t', 3,
                             '-c:v', 'libvpx-vp9', '-deadline', 'realtime', '-cpu-used', 8, '-c:a', 'libopus', o),
    'big.mp4': lambda o: ff('-f', 'lavfi', '-i', 'testsrc2=size=1280x720:rate=30', '-f', 'lavfi', '-i', 'sine=frequency=440', '-t', 20,
                            '-c:v', 'libx264', '-preset', 'ultrafast', '-crf', 5, '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-movflags', '+faststart', o),
}

def sticker(o):
    """See-through background, moving shape, uneven timing (0.2 s, 0.07 s, 0.07 s, …)."""
    from PIL import Image, ImageDraw
    fr, ms = [], []
    for i in range(9):
        im = Image.new('RGBA', (200, 160), (0, 0, 0, 0)); ImageDraw.Draw(im).ellipse((10 + i * 14, 40, 80 + i * 14, 110), fill=(255, 183, 3, 255), outline=(2, 48, 71, 255), width=6); fr.append(im); ms.append(200 if i % 3 == 0 else 70)
    fr[0].save(o, format='GIF', save_all=True, append_images=fr[1:], duration=ms, loop=0, disposal=2)

def media(name):
    MEDIA.mkdir(parents=True, exist_ok=True)
    path = MEDIA / name
    if not path.exists():
        tmp = MEDIA / ('tmp-%d-%s' % (os.getpid(), name))
        RECIPES[name](tmp)
        tmp.replace(path)
    return path

class Handler(SimpleHTTPRequestHandler):
    hits = {}
    log = []                                       # one entry per request: who asked, for which bytes, how many were sent
    slow = {}                                      # file name -> bytes per second, to have time to act during a transfer
    def log_message(self, *a): pass
    def do_GET(self):
        name = self.path.split('?')[0].lstrip('/')
        Handler.hits[name] = Handler.hits.get(name, 0) + 1
        path = Path(self.directory) / name
        if not path.is_file(): return self.send_error(404)
        size, rng = path.stat().st_size, re.match(r'bytes=(\d+)-(\d*)', self.headers.get('Range') or '')
        a, b = (int(rng[1]), int(rng[2] or size - 1)) if rng else (0, size - 1)
        b = min(b, size - 1)
        self.send_response(206 if rng else 200)
        kind = {'.mp4': 'video/mp4', '.webm': 'video/webm', '.gif': 'image/gif', '.html': 'text/html'}.get(path.suffix, 'text/plain')
        self.send_header('Content-Type', kind); self.send_header('Content-Length', str(b - a + 1))
        self.send_header('Accept-Ranges', 'bytes'); self.send_header('ETag', '"%d-%d"' % (size, int(path.stat().st_mtime)))
        self.send_header('Access-Control-Allow-Origin', '*')
        if rng: self.send_header('Content-Range', 'bytes %d-%d/%d' % (a, b, size))
        self.end_headers(); e = {'name': name, 'query': self.path.partition('?')[2], 'at': time.time(), 'who': requester(self.headers), 'range': [a, b] if rng else None, 'size': size, 'from': a, 'sent': 0}; Handler.log.append(e); pace = Handler.slow.get(name)
        try:
            with path.open('rb') as f:
                f.seek(a); left = b - a + 1
                while left > 0:
                    data = f.read(min(pace // 20 if pace and e['who'] == 'extension' else 262144, left))
                    if not data: break
                    self.wfile.write(data); left -= len(data); e['sent'] += len(data)
                    if pace and e['who'] == 'extension': time.sleep(.05)
        except (BrokenPipeError, ConnectionResetError): pass

def requester(h):
    """The browser says what a request is for: a player, a picture, or a script. Our test pages never fetch by script, so that is us."""
    to = h.get('Sec-Fetch-Dest', '')
    return {'video': 'player', 'image': 'picture', 'document': 'page', 'empty': 'extension'}.get(to, to or 'unknown')

def ledger(name, since=0):
    """What Reel Catcher itself transferred for one file since a moment: requests, bytes, bytes sent more than once, complete copies."""
    es = [e for e in Handler.log[since:] if e['name'] == name]; mine = [e for e in es if e['who'] == 'extension']
    got = bytearray(max([e['size'] for e in mine], default=0)); again = 0
    for e in mine:
        for i in range(e['from'], e['from'] + e['sent']): again += got[i]; got[i] = 1
    kinds = {'metadata': 0, 'range': 0, 'whole': 0, 'cut': 0}
    for e in mine:
        want = e['range'][1] - e['range'][0] + 1 if e['range'] else e['size']
        kinds['cut' if e['sent'] < want else 'whole' if e['sent'] == e['size'] else 'metadata' if want <= 65536 and want < e['size'] / 4 else 'range'] += 1
    return {'requests': len(mine), **kinds, 'bytes': sum(e['sent'] for e in mine), 'size': len(got), 'twice': again, 'copies': round(sum(e['sent'] for e in mine) / len(got), 2) if got else 0, 'player': sum(e['sent'] for e in es if e['who'] == 'player'), 'picture': sum(e['sent'] for e in es if e['who'] == 'picture'), 'other': sorted({e['who'] for e in es} - {'player', 'picture', 'extension'})}

@contextmanager
def serve():
    media('video.mp4')
    server = ThreadingHTTPServer(('127.0.0.1', 0), partial(Handler, directory=str(MEDIA)))
    Thread(target=server.serve_forever, daemon=True).start()
    try: yield 'http://127.0.0.1:%d' % server.server_port
    finally: server.shutdown()

class Ext:
    def __init__(self, ctx, app):
        self.ctx, self.app, self.errors = ctx, Path(app), []
        self.sw = next((w for w in ctx.service_workers if w.url.endswith('/background.js')), None) or ctx.wait_for_event('serviceworker', timeout=20000)
        self.base = self.sw.url.rsplit('/', 1)[0] + '/'
    def page(self, path='popup.html', size=(438, 600)):
        p = self.ctx.new_page(); p.on('pageerror', lambda e: self.errors.append(str(e)))
        p.set_viewport_size({'width': size[0], 'height': size[1]}); p.goto(self.base + path); return p
    def html(self, url, body, title='Fixture'):
        p = self.ctx.new_page()
        p.set_viewport_size({'width': 1100, 'height': 800})
        p.route('**/page*', lambda r: r.fulfill(content_type='text/html', body='<!doctype html><title>%s</title>%s' % (title, body)))
        p.goto(url + '/page'); return p
    def tab_id(self, page):
        return self.sw.evaluate("async u => (await chrome.tabs.query({})).find(t => t.url === u).id", page.url)
    def tell(self, page, msg):
        return self.sw.evaluate("([id, m]) => chrome.tabs.sendMessage(id, m, {frameId: 0}).catch(() => null)", [self.tab_id(page), msg])
    def clips(self):
        return [c for c in self.sw.evaluate("ClipDB.allMeta()") if not c.get('deletedAt') and not c.get('expiredAt')]
    def bytes_of(self, clip_id):
        import base64
        return base64.b64decode(self.sw.evaluate("async id => { const b = await ClipDB.getData(id); return b ? b64(new Uint8Array(await b.arrayBuffer())) : '' }", clip_id))
    def wait(self, fn, timeout=60, what='condition'):
        end = time.time() + timeout
        while time.time() < end:
            r = fn()
            if r: return r
            time.sleep(.15)
        raise AssertionError('timed out waiting for ' + what)
    def shadow(self, page):
        """Our UI lives in a closed shadow root: read it through DevTools, never through a test hook in the product."""
        s = self.ctx.new_cdp_session(page)
        try: root = s.send('DOM.getDocument', {'depth': -1, 'pierce': True})['root']
        except Exception: s.detach(); raise
        out = []
        def text(n): return n.get('nodeValue', '') if n['nodeType'] == 3 else ''.join(text(c) for c in n.get('children', []))
        def walk(n, inside):
            inside = inside or n.get('localName') == 'reel-catcher-ui'
            if inside and n['nodeType'] == 1:
                at = dict(zip(n.get('attributes', [])[::2], n.get('attributes', [])[1::2]))
                out.append({'tag': n['localName'], 'cls': at.get('class', ''), 'attrs': at, 'text': text(n), 'node': n['nodeId']})
            for k in ('children', 'shadowRoots'):
                for c in n.get(k, []): walk(c, inside)
            if n.get('contentDocument'): walk(n['contentDocument'], False)
        walk(root, False)
        for e in out:
            try:
                q = s.send('DOM.getBoxModel', {'nodeId': e['node']})['model']['border']
                e['box'] = (q[0], q[1], q[2] - q[0], q[5] - q[1])
            except Exception: e['box'] = None
        s.detach(); return out
    def click(self, page, match, **kw):
        e = self.wait(lambda: next((x for x in self.shadow(page) if x['box'] and x['box'][2] > 0 and match(x)), None), kw.pop('timeout', 15), 'on-page control')
        x, y, w, h = e['box']
        page.mouse.click(x + w / 2, y + h / 2, **kw); return e

@contextmanager
def browser(app='extension', headless=True, **kw):
    app = Path(app).resolve()
    with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as profile, sync_playwright() as pw:
        ctx = pw.chromium.launch_persistent_context(profile, channel='chromium', headless=headless, color_scheme=kw.pop('color_scheme', 'dark'),
            args=[f'--disable-extensions-except={app}', f'--load-extension={app}', '--autoplay-policy=no-user-gesture-required'], **kw)
        try: yield Ext(ctx, app)
        finally: ctx.close()

def ffprobe(data, suffix):
    with tempfile.NamedTemporaryFile(suffix=suffix) as f:
        f.write(data); f.flush()
        r = subprocess.run(['ffprobe', '-v', 'error', '-count_frames', '-show_streams', '-show_format', '-of', 'json', f.name], capture_output=True, text=True)
        if r.returncode: raise AssertionError('ffprobe: ' + r.stderr)
        return json.loads(r.stdout)

def decodes(data, suffix):
    with tempfile.NamedTemporaryFile(suffix=suffix) as f:
        f.write(data); f.flush()
        r = subprocess.run(['ffmpeg', '-v', 'error', '-xerror', '-i', f.name, '-f', 'null', '-'], capture_output=True, text=True)
        return r.returncode == 0 and not r.stderr.strip()
