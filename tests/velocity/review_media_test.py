"""Regression tests for review 1 (GIF encoding and media). R1-M3 = review 1, finding M3. Every result is measured from the file by FFmpeg
or by a decoder of its own, not taken from what the converter says. usage: review_media_test.py [app] [gif|size|sync|sound|all]"""
import base64, hashlib, io, sys
import numpy as np
from PIL import Image, ImageDraw, ImageSequence, ImageFilter
from harness import *
app = sys.argv[1] if len(sys.argv) > 1 else 'extension'; part = sys.argv[2] if len(sys.argv) > 2 else 'all'; out = []
def ok(name, cond, info=''): out.append((name, bool(cond))); print('PASS' if cond else 'FAIL', name, '' if cond else info, flush=True)
def mk(name, *a):
    o = MEDIA / ('m1-' + name)
    if not o.exists(): MEDIA.mkdir(parents=True, exist_ok=True); ff(*a, o)
    return o
X = ['-c:v', 'libx264', '-preset', 'veryfast', '-pix_fmt', 'yuv420p']; FS = ['-movflags', '+faststart']; TONE = ['-f', 'lavfi', '-i', 'sine=frequency=440:sample_rate=48000']
def T(w, h, r=30): return ['-f', 'lavfi', '-i', 'testsrc2=size=%dx%d:rate=%s' % (w, h, r)]
def drawn(name, n, fn, size, fps=20):               # a video of pictures drawn here
    o = MEDIA / ('m1-' + name)
    if not o.exists():
        MEDIA.mkdir(parents=True, exist_ok=True)
        p = subprocess.Popen(['ffmpeg', '-y', '-v', 'error', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-s', '%dx%d' % size, '-r', str(fps), '-i', '-', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '12', '-pix_fmt', 'yuv420p', *FS, str(o)], stdin=subprocess.PIPE)
        for i in range(n): p.stdin.write(fn(i).astype(np.uint8).tobytes())
        p.stdin.close(); assert p.wait() == 0
    return o
RUN = """async ([b64, mime, op]) => { const w = globalThis.__w ??= new Worker('worker.js'), blob = new Blob([Uint8Array.from(atob(b64), c => c.charCodeAt(0))], {type: mime}), job = 't' + Math.random();
  const r = await new Promise((res, rej) => { w.onerror = e => rej(new Error(e.message)); w.onmessage = ({data}) => { if (data.job === job && data.type !== 'progress') res(data) }; w.postMessage(Object.assign({op: 'convert', job, blob, outKey: 'x' + job}, op)) });
  if (r.ok && r.outKey) { const b = await ClipDB.workGet(r.outKey); r.data = await new Promise(f => { const q = new FileReader(); q.onload = () => f(q.result.split(',')[1]); q.readAsDataURL(b) }); await ClipDB.workDel([r.outKey]) } delete r.thumb; delete r.blob; return r }"""
MIME = {'.mp4': 'video/mp4', '.webm': 'video/webm', '.gif': 'image/gif', '.mov': 'video/quicktime'}
PUT = "async ([id, b, mime]) => { const f = new Blob([unb64(b)], {type: mime}); await ClipDB.put({id, kind: /gif/.test(mime) ? 'gif' : 'video', mime, size: f.size, info: '', created: Date.now(), name: id, thumb: '', src: '', key: '', fav: true, expires: null, probed: 9, incog: false}, f) }"
def probe(d):
    with tempfile.NamedTemporaryFile(suffix='.mp4') as f: f.write(d); f.flush(); return json.loads(subprocess.run(['ffprobe', '-v', 'error', '-count_packets', '-show_streams', '-show_format', '-of', 'json', f.name], capture_output=True, text=True).stdout or '{}')
def level(d):                                       # mean loudness of the sound in dB
    with tempfile.NamedTemporaryFile(suffix='.mp4') as f: f.write(d); f.flush(); e = subprocess.run(['ffmpeg', '-v', 'info', '-i', f.name, '-map', '0:a', '-af', 'volumedetect', '-f', 'null', '-'], capture_output=True, text=True).stderr
    m = re.findall(r'mean_volume: (-?[\d.]+)', e); return float(m[0]) if m else -999
def beats(d):                                       # when it flashes, when it beeps (both at the full second in the source)
    with tempfile.NamedTemporaryFile(suffix='.mp4') as f:
        f.write(d); f.flush(); i = json.loads(subprocess.run(['ffprobe', '-v', 'error', '-select_streams', 'v', '-show_entries', 'frame=pts_time:stream=width,height', '-of', 'json', f.name], capture_output=True, text=True).stdout); s = i['streams'][0]; ts = [float(x['pts_time']) for x in i['frames']]
        px = np.frombuffer(subprocess.run(['ffmpeg', '-v', 'error', '-i', f.name, '-map', '0:v', '-fps_mode', 'passthrough', '-f', 'rawvideo', '-pix_fmt', 'gray', '-'], capture_output=True).stdout, np.uint8).reshape(-1, s['width'] * s['height']).mean(1) > 128
        a = np.abs(np.frombuffer(subprocess.run(['ffmpeg', '-v', 'error', '-copyts', '-i', f.name, '-map', '0:a?', '-af', 'aresample=async=1:first_pts=0', '-ac', '1', '-ar', '48000', '-f', 'f32le', '-'], capture_output=True).stdout, np.float32))
    on = np.convolve(a, np.ones(96) / 96, 'same') > .1 if len(a) else np.zeros(1, bool); be = []
    for k in np.flatnonzero(on & ~np.r_[False, on[:-1]]):
        if not be or k / 48000 - be[-1] > .15: be.append(round(k / 48000, 3))
    return [round(ts[k], 3) for k in range(len(px)) if px[k] and (k == 0 or not px[k - 1])], be
def pics(d): im = Image.open(io.BytesIO(d)); return [np.array(f.convert('RGB')) for f in ImageSequence.Iterator(im)]
with browser(app) as x:
    p = x.page('downloads.html'); p.add_script_tag(url=x.base + 'formats.js'); p.add_script_tag(url=x.base + 'frame-reader.js')
    recipe = lambda n, **own: p.evaluate('([n, o]) => RCFormats.gifRecipe(n, o)', [n, own])
    def go(src, **op): r = p.evaluate(RUN, [base64.b64encode(src if isinstance(src, bytes) else src.read_bytes()).decode(), 'video/mp4' if isinstance(src, bytes) else MIME[src.suffix], op]); return r, base64.b64decode(r.pop('data', '') or '')
    if part in ('gif', 'all'):
        yy, xx = np.mgrid[0:360, 0:640]
        def fade(i, to): a = np.dstack([(xx * .3 + yy * .2 + k * 40 + i) % 256 for k in range(3)]); k = max(0, min(1, (i - 30) / 25)); return a * (1 - k) + to * k
        for to, name in ((255, 'white'), (0, 'black')):
            f = drawn('fade-%s.mp4' % name, 60, lambda i: fade(i, to), (640, 360)); r = [go(f, to='gif', recipe=recipe('high'))[1]]
            r += [go(f, to='gif', recipe=recipe('high'))[1] for i in range(2)]; last = pics(r[0])[-1].reshape(-1, 3).mean(0); ok('R1-M1 fade to %s: the same file every time, and the last picture really is %s' % (name, name), len({hashlib.sha1(d).digest() for d in r}) == 1 and abs(last - to).max() <= 4, [len(set(r)), last.round().tolist()])
        def title(i): a = np.dstack([40 + xx * .12, 60 + yy * .15, 110 + xx * .1]); im = Image.fromarray(a.astype(np.uint8)); d = ImageDraw.Draw(im); [d.text((60 + i, 120 + k * 40), 'Gradient title, line %d' % k, fill=(255, 255, 255), font_size=30) for k in range(3)]; return np.array(im)
        f = drawn('title.mp4', 20, title, (640, 360)); r, d = go(f, to='gif', recipe=recipe('high')); a, want = pics(d)[0], title(0); row = [tuple(c) for c in a[-20]]; run = best = 0
        for i in range(1, 640): run = run + 1 if row[i] == row[i - 1] else 0; best = max(best, run)
        soft = lambda a: np.array(Image.fromarray(a.astype(np.uint8)).filter(ImageFilter.GaussianBlur(2)), float); psnr = 10 * np.log10(65025 / np.mean((soft(a) - soft(want)) ** 2)); ok('R1-M7 writing on a gradient is not taken for flat graphics: no wide bands', r['facts']['kind'] != 'graphics' and r['facts']['dither'] > 0 and best < 120, [r['facts'], best, psnr])
        r, d = go(f, to='gif', recipe=recipe('custom', side=640, fps=20, colors=255, grade=2, dither=.8)); ok('R1-M7 settings of your own keep their number of colours', r['facts']['used'] > 230 and r['facts']['dither'] == .8, r['facts'])
        flat = lambda i: np.array((lambda im: (ImageDraw.Draw(im).rectangle((40 + i * 4, 60, 200 + i * 4, 200), fill=(200, 60, 40)), ImageDraw.Draw(im).text((300, 100), 'Menu  File  Edit', fill=(20, 20, 20), font_size=30), im)[2])(Image.new('RGB', (640, 360), (244, 245, 247)))); r, d = go(drawn('ui.mp4', 20, flat, (640, 360)), to='gif', recipe=recipe('high')); ok('… and real flat graphics still are', r['facts']['kind'] == 'graphics', r['facts'])
        big, even = MEDIA / 'm1-odd.gif', MEDIA / 'm1-even.gif'; fr = []
        for i in range(10): im = Image.new('RGB', (499, 281), 'white'); q = ImageDraw.Draw(im); [q.text((8, 6 + k * 15), 'The quick brown fox jumps over the lazy dog %d' % (k + i), fill=(0, 0, 0), font_size=12) for k in range(18)]; fr.append(im)
        fr[0].save(big, save_all=True, append_images=fr[1:], duration=100, loop=0); r, d = go(big, to='gif', recipe=recipe('ultra'), start=.2, end=.8); a = pics(d); ok('R1-M8 a trimmed GIF with an odd size keeps its size and its sharpness', a[0].shape == (281, 499, 3) and np.abs(a[0].astype(int) - np.array(fr[2])).mean() < 2, [a[0].shape, r['info']])
        r, d = go(cutmp4 := media('video.mp4').read_bytes()[:int(media('video.mp4').stat().st_size * .6)], to='gif', recipe=recipe('lightning')); ok('R1-M11 a GIF from a cut file says that the end is missing', r['ok'] and 'incomplete' in r['note'], r)
        r, d = go(media('video.mp4'), to='gif', recipe=recipe('lightning')); ok('… a whole file does not', r['ok'] and not r['note'], r)
        r = p.evaluate("""async () => { const mk = c => { const o = new OffscreenCanvas(640, 360), x = o.getContext('2d'); x.fillStyle = c; x.fillRect(0, 0, 640, 360); return new VideoFrame(o, {timestamp: 0}) }; let bad = 0;
          for (let k = 0; k < 40; k++) { const a = mk('#f00'), b = mk('#00f'), A = new OffscreenCanvas(64, 36).getContext('2d'), B = new OffscreenCanvas(64, 36).getContext('2d'); await Promise.all([FrameReader.still(a, A, 0, 0, 64, 36), FrameReader.still(b, B, 0, 0, 64, 36)]); a.close(); b.close(); if (A.getImageData(9, 9, 1, 1).data[0] < 200 || B.getImageData(9, 9, 1, 1).data[2] < 200) bad++ } return bad }"""); ok('R1-M16 two previews at once never mix', r == 0, r)
        r = subprocess.run(['node', str(Path(__file__).resolve().parents[1] / 'gif/engine_random.cjs'), app, '600'], capture_output=True, text=True); ok('R1-M12 600 random clips: the file shows what the encoder believes, every picture has its end code', r.returncode == 0, r.stdout[-700:] + r.stderr[-300:])
    if part in ('size', 'all'):
        rs = np.random.RandomState(4); still = np.array(Image.fromarray(rs.randint(60, 200, (6, 9, 3), np.uint8)).resize((640, 360), 3)); noise = lambda i: np.random.RandomState(i).randint(0, 255, (180, 320, 3), np.uint8).repeat(2, 0).repeat(2, 1)
        f = drawn('front.mp4', 160, lambda i: noise(i) if i < 35 else still, (640, 360)); full, fd = go(f, to='gif', recipe=recipe('target', mb=100))
        r, d = go(f, to='gif', recipe=recipe('target', mb=1)); ok('R1-M9 1 MB for a clip that is wild at first and then stands still: at least 55 %% used, never more than all (%.2f MB, %d×%d)' % (len(d) / 1e6, r['w'], r['h']), .55e6 < len(d) <= 1e6, [len(d), r['facts']])
        mb = len(fd) * 1.4 / 1e6; r, d = go(f, to='gif', recipe=recipe('target', mb=mb)); ok('R1-M9 when the full size fits, the full size is made', (r['w'], r['h']) == (full['w'], full['h']) and len(d) <= mb * 1e6, [mb, len(d), r['info']])
        g = MEDIA / 'm1-native.gif'
        if not g.exists(): ff('-f', 'lavfi', '-i', 'testsrc2=size=480x270:rate=20,noise=alls=40:allf=t', '-t', 2, g)
        x.sw.evaluate(PUT, ['nat', base64.b64encode(g.read_bytes()).decode(), 'image/gif']); n = g.stat().st_size; ask = lambda **o: x.sw.evaluate("o => variantNow(Object.assign({id: 'nat', form: 'gif'}, o), {priv: false})", o)
        r = ask(); ok('R1-M3 a clip that is a GIF stays as it is', r['size'] == n, r); r = ask(preset='target', own={'mb': 20}); ok('… also when it fits the target size', r['size'] == n and n > 2e6, [r, n]); r = ask(preset='target', own={'mb': 1}); ok('R1-M3 a target size holds for GIFs too', r['ok'] and r['size'] <= 1e6, r)
        r = ask(preset='custom', own={'side': 120, 'fps': 5, 'colors': 16, 'loop': 3}); d = x.bytes_of(r['id']) if r['ok'] else b''; ok('R1-M3 so do settings of your own', d[6] | d[7] << 8 == 120 and len(pics(d)) == 10, [r, len(d)])
    BP = ['-f', 'lavfi', '-i', "aevalsrc='0.8*sin(2*PI*1000*t)*lt(mod(t,1),0.1)':s=48000"]; FL = ['-f', 'lavfi', '-i', "color=black:s=320x180:r=30,drawbox=color=white:t=fill:enable='lt(mod(t,1),0.1)'"]
    if part in ('sync', 'all'):
        sync = mk('sync.mp4', *FL, *BP, '-t', 6, *X, '-c:a', 'aac', *FS); S = {'both from the start': (sync, 0), 'WebM that starts at 100 s': (mk('off.webm', *FL, *BP, '-t', 6, '-c:v', 'libvpx', '-deadline', 'realtime', '-cpu-used', 8, '-c:a', 'libopus', '-output_ts_offset', 100.35), 0),
          'picture .4 s later': (mk('vlate.mp4', '-i', sync, '-itsoffset', .4, '-i', sync, '-map', '1:v', '-map', '0:a', '-c', 'copy', *FS), .4), 'sound .4 s later': (mk('alate.mp4', '-i', sync, '-itsoffset', .4, '-i', sync, '-map', '0:v', '-map', '1:a', '-c', 'copy', *FS), -.4)}
        for name, (f, lead) in S.items():
            for what, op, speed in (('volume', {'fx': {'volume': .6}}, 1), ('speed 2×', {'fx': {'speed': 2}}, 2), ('part + volume', {'start': 1.5, 'end': 5.5, 'fx': {'volume': .6}}, 1), ('part', {'start': 1.5, 'end': 5.5}, 1)):
                r, d = go(f, to='mp4', **op); v, a = beats(d) if d else ([], []); gaps = [min((b - t for b in a), key=lambda g: abs(g + lead / speed)) for t in v if t > .3 / speed] if a else [9]
                ok('R1-M4 %s, %s: picture and sound stay together (largest error %d ms)' % (name, what, 1000 * max(abs(g + lead / speed) for g in gaps)), r['ok'] and len(v) >= 3 and max(abs(g + lead / speed) for g in gaps) <= .055, [v, a, r.get('info') or r.get('reason')])
    if part in ('sound', 'all'):
        for w, h in ((576, 1024), (1024, 576), (1366, 768)):
            f = mk('s-%d.mp4' % w, *T(w, h), *TONE, '-t', 1, *X, '-c:a', 'aac', *FS)
            for what, fx in (('volume', {'volume': .6}), ('speed', {'speed': 2}), ('boomerang', {'boomerang': True})): r, d = go(f, to='mp4', fx=fx); ok('R1-M2 %d×%d, %s' % (w, h, what), r['ok'] and probe(d)['streams'][0]['width'] == w, r)
        f = mk('51.mp4', *T(320, 180), '-f', 'lavfi', '-i', "aevalsrc=0|0|0.4*sin(2*PI*440*t)|0|0|0:c=5.1:s=48000", '-t', 3, *X, '-c:a', 'aac', '-b:a', '384k', *FS); src = level(f.read_bytes())
        for what, op in (('volume', {'fx': {'volume': .6}}), ('speed', {'fx': {'speed': 1.5}}), ('reverse', {'fx': {'reverse': True}})): r, d = go(f, to='mp4', **op); ok('R1-M5 surround sound, speech in the middle, %s: still heard (%.0f dB)' % (what, level(d)), r['ok'] and level(d) > -30, [r.get('info'), level(d), src])
        for fps in (24, 60):
            f = mk('r%d.mp4' % fps, *T(320, 180, fps), *TONE, '-t', 2, *X, '-c:a', 'aac', *FS); n = fps * 2
            r, d = go(f, to='mp4', fx={'volume': .6}); v = probe(d)['streams'][0]; ok('R1-M6 %d pictures a second, only the volume: the pictures are copied' % fps, int(v['nb_read_packets']) == n and v['bit_rate'] == probe(f.read_bytes())['streams'][0]['bit_rate'], [v['nb_read_packets'], n])
            r, d = go(f, to='mp4', fx={'reverse': True}); v = probe(d)['streams'][0]; ok('R1-M6 %d pictures a second, reversed: all of them are there' % fps, int(v['nb_read_packets']) == n and v['avg_frame_rate'] == '%d/1' % fps, [v['nb_read_packets'], v['avg_frame_rate']])
        whole = media('video.mp4').read_bytes()
        for what, b in (('100 zero bytes', whole + bytes(100)), ('a tag', whole + b'TAG' + b'x' * 125), ('some text', whole + b'\r\n--boundary--\r\n')): r, d = go(b, to='mp4', compat='least'); ok('R1-M10 %s behind a whole file: not called incomplete' % what, r['ok'], r)
        r, d = go(whole[:int(len(whole) * .6)], to='mp4', compat='least'); ok('… a cut file still is', not r['ok'] and 'incomplete' in r['reason'], r)
        f = mk('alac.mov', *T(320, 180), *TONE, '-t', 2, *X, '-c:a', 'alac'); r, d = go(f, to='mp4'); ok('R1-M13 sound that cannot be read is never dropped without a word', not r['ok'] and 'sound' in r['reason'] or r['ok'] and level(d) > -40, r); r, d = go(f, to='mp4', fx={'mute': True}); ok('… muting it on request works', r['ok'] and 'muted' in r['info'], r)
        f = mk('ulaw.mov', *T(320, 180), *TONE, '-t', 2, *X, '-c:a', 'pcm_mulaw'); r, d = go(f, to='mp4'); a = [s['codec_name'] for s in probe(d)['streams'] if s['codec_type'] == 'audio']; ok('R1-M13 the label names the sound that is in the file', r['ok'] and a and a[0].lower() in r['info'].lower(), [r.get('info'), a])
        for what, op in (('whole', {}), ('mirrored', {'fx': {'flipH': True}}), ('a part', {'start': 0, 'end': .3})):
            r, d = go(media('sticker.gif'), to='mp4', **op)
            with tempfile.NamedTemporaryFile(suffix='.mp4') as q: q.write(d); q.flush(); px = np.frombuffer(subprocess.run(['ffmpeg', '-v', 'error', '-i', q.name, '-frames:v', '1', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'], capture_output=True).stdout, np.uint8)[:9]
            ok('R1-M14 a see-through GIF as MP4, %s: white behind it' % what, len(px) and px.min() > 245, px.tolist())
    ok('no page errors', not x.errors, x.errors)
bad = [n for n, c in out if not c]; print('FAIL %d: %s' % (len(bad), bad) if bad else 'PASS %d checks' % len(out)); sys.exit(bool(bad))
