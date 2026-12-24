"""T03/T04: the converter in a real browser, every output checked with FFmpeg. Usage: engine_test.py [app]"""
import sys, json, base64
from harness import *
app = sys.argv[1] if len(sys.argv) > 1 else 'extension'
OUT = Path('evidence/engine'); OUT.mkdir(parents=True, exist_ok=True)
RUN = """async ([url, op]) => {
  const w = globalThis.__w ??= new Worker('worker.js'), blob = await (await fetch(url)).blob(), job = 't' + Math.random(); const t0 = performance.now();
  const r = await new Promise((res, rej) => { w.onerror = e => rej(new Error(e.message)); w.onmessage = ({data}) => { if (data.job === job && data.type !== 'progress') res(data);
     else if (data.type === 'progress' && op.cancelAt !== undefined && data.p >= op.cancelAt) w.postMessage({op: 'cancel', job}); }; w.postMessage(Object.assign({op: 'convert', job, blob, outKey: 'x' + job}, op)); });
  r.ms = Math.round(performance.now() - t0);
  if (r.ok && r.outKey) { const b = await ClipDB.workGet(r.outKey); r.data = await new Promise(f => { const q = new FileReader(); q.onload = () => f(q.result.split(',')[1]); q.readAsDataURL(b) }); }
  r.left = (await ClipDB.workKeys()).includes('x' + job); if (r.outKey) await ClipDB.workDel([r.outKey]); delete r.thumb; return r }"""
rows = []
with serve() as url, browser(app) as x:
    for n in RECIPES: media(n) if n != 'big.mp4' else None
    p = x.page('downloads.html')
    def go(name, src, **op):
        r = p.evaluate(RUN, [url + '/' + src, op]); data = base64.b64decode(r.pop('data', '') or ''); rows.append({'case': name, **r, 'bytes': len(data)})
        if data: (OUT / (name.replace(' ', '-') + ('.gif' if r['mime'] == 'image/gif' else '.mp4'))).write_bytes(data)
        print(name, '|', r.get('info') or r.get('reason'), '|', len(data), 'B |', r['ms'], 'ms', r.get('facts') or '', flush=True)
        return r, data
    def gif(name, src, dur, **op):
        r, d = go(name, src, to='gif', **op); assert r['ok'], r; assert d[:6] == b'GIF89a' and decodes(d, '.gif'), name
        i = ffprobe(d, '.gif'); v = i['streams'][0]; assert (v['width'], v['height']) == (r['w'], r['h']); assert abs(float(i['format']['duration']) - dur) < .15, (name, i['format']['duration'], dur); return r, d, i
    def mp4(name, src, dur, audio, **op):
        r, d = go(name, src, to='mp4', **op); assert r['ok'], r; assert decodes(d, '.mp4'), name
        i = ffprobe(d, '.mp4'); k = {s['codec_type']: s for s in i['streams']}; assert k['video']['codec_name'] == 'h264' and k['video']['pix_fmt'] == 'yuv420p' and k['video'].get('color_range') in (None, 'tv'), (name, k['video']['pix_fmt'], k['video'].get('color_range')); assert ('audio' in k) == audio, (name, k.keys())
        assert abs(float(i['format']['duration']) - dur) < .2, (name, i['format']['duration'], dur)
        if audio: assert abs(float(k['audio']['duration']) - dur) < .25, (name, 'audio', k['audio']['duration'])
        return r, d, k
    P = p.evaluate('Object.fromEntries(Object.keys(RCFormats.PRESETS).map(k => [k, RCFormats.gifRecipe(k)]))') if p.evaluate('!!self.RCFormats') else None
    if not P: p.add_script_tag(url=x.base + 'formats.js'); P = p.evaluate('Object.fromEntries(Object.keys(RCFormats.PRESETS).map(k => [k, RCFormats.gifRecipe(k)]))')
    for k in ('lightning', 'balanced', 'high', 'ultra'):
        r, d, i = gif('preset ' + k, 'video.mp4', 4, recipe=P[k]); assert r['facts']['fps'] == P[k]['fps'] and len(d) <= P[k]['maxBytes']
    r, d, i = gif('target 1MB', 'video.mp4', 4, recipe={**P['target'], 'maxBytes': 1000000}); assert len(d) <= 1000000
    r, d, i = gif('custom', 'video.mp4', 4, recipe={**P['custom'], 'side': 300, 'fps': 8, 'colors': 64, 'loop': 3}); assert b'NETSCAPE2.0\x03\x01\x03\x00' in d
    r, d, i = gif('gif stays original', 'anim.gif', 2, recipe=P['balanced']); assert d == media('anim.gif').read_bytes()
    # transparency and the GIF's own timing survive a conversion (5.0.0 turned the background black and evened out the timing)
    def alpha(d, k):                               # RGBA of picture k, decoded by FFmpeg
        with tempfile.NamedTemporaryFile(suffix='.gif') as f:
            f.write(d); f.flush(); i = ffprobe(d, '.gif')['streams'][0]; raw = subprocess.run(['ffmpeg', '-v', 'error', '-i', f.name, '-fps_mode', 'passthrough', '-f', 'rawvideo', '-pix_fmt', 'rgba', '-'], capture_output=True, check=True).stdout; n = i['width'] * i['height'] * 4; return raw[k * n:(k + 1) * n], i['width'], i['height'], len(raw) // n
    def delays(d):
        from PIL import Image; import io
        im = Image.open(io.BytesIO(d)); out = []
        for k in range(im.n_frames): im.seek(k); out.append(im.info['duration'])
        return out
    r, d, i = gif('sticker again', 'sticker.gif', 1.02, recipe=P['balanced'], force=True); a, w, h, n = alpha(d, 4); assert n == 9 and delays(d) == [200, 70, 70] * 3, (n, delays(d))
    at = lambda x, y: list(a[(y * w + x) * 4:(y * w + x) * 4 + 4]); assert at(3, 3)[3] == 0 and at(20, 75)[3] == 0, 'background or trail'; c = at(10 + 4 * 14 + 35, 75); assert c[3] == 255 and abs(c[0] - 255) < 9 and abs(c[1] - 183) < 9, c
    r, d, i = gif('sticker smaller, mirrored', 'sticker.gif', 1.02, recipe={**P['custom'], 'side': 160}, fx={'flipH': True}); a, w, h, n = alpha(d, 0); assert w < 200 and at(w - 2, 2)[3] == 0 and at(w - 1 - int(45 * w / 200), int(75 * h / 160))[3] == 255
    r, d, i = gif('gif from loop', 'loop.mp4', 3, recipe=P['balanced']); assert (r['w'], r['h']) == (480, 270)
    gif('gif from vp9', 'vp9.webm', 3, recipe=P['balanced'])
    gif('gif all edits', 'video.mp4', 2, recipe=P['balanced'], start=1, end=3, fx={'crop': {'x': .25, 'y': 0, 'w': .5, 'h': 1}, 'rotate': 90, 'flipH': True, 'speed': 2, 'boomerang': True, 'texts': [{'text': 'Hello there', 'y': .8}]})
    mp4('mp4 from gif', 'anim.gif', 2, False); mp4('mp4 from vp9', 'vp9.webm', 3, True)
    r, d, k = mp4('trim crop text', 'video.mp4', 2, True, start=1, end=3, fx={'crop': {'x': 0, 'y': 0, 'w': .5, 'h': .5}, 'texts': [{'text': 'Top', 'y': .1, 'look': 'box'}]}); assert k['video']['width'] == 320 and k['audio']['codec_name'] == 'aac'
    r, d, k = mp4('rotate', 'video.mp4', 4, True, fx={'rotate': 90}); assert (k['video']['width'], k['video']['height']) == (360, 640)
    mp4('speed 2x keeps sound', 'video.mp4', 2, True, fx={'speed': 2}); mp4('speed half', 'video.mp4', 8, True, fx={'speed': .5}); mp4('reverse keeps sound', 'video.mp4', 4, True, fx={'reverse': True})
    mp4('boomerang keeps sound', 'video.mp4', 4, True, start=0, end=2, fx={'boomerang': True}); mp4('volume', 'video.mp4', 4, True, fx={'volume': .5}); mp4('mute', 'video.mp4', 4, False, fx={'mute': True})
    mp4('gif edited to mp4', 'anim.gif', 1, False, fx={'speed': 2})
    r, _ = go('too long for size', 'video.mp4', to='gif', recipe={**P['target'], 'maxBytes': 15000}); assert not r['ok'] and 'larger than' in r['reason'] and not r['left'], r
    r, _ = go('cancel gif', 'video2.mp4', to='gif', recipe=P['ultra'], cancelAt=.1); assert r['cancelled'] and not r['left'], r
    r, _ = go('cancel mp4', 'video.mp4', to='mp4', fx={'reverse': True}, cancelAt=.1); assert r['cancelled'] and not r['left'], r
    m = p.evaluate(RUN, [url + '/video.mp4', {'op': 'measure', 'to': 'gif', 'recipe': P['balanced'], 'outKey': None}]); full = next(q for q in rows if q['case'] == 'preset balanced')
    print('measure', m['r'], 'actual', full['bytes']); assert .6 < m['r']['bytes'] / full['bytes'] < 1.6
    assert not x.errors, x.errors
(OUT / 'engine.json').write_text(json.dumps(rows, indent=1)); print('PASS engine', len(rows))
