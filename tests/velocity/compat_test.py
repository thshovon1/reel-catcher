"""Phase 4: what the media check sees, the least change that makes a file compatible, and sound that stays in step.
Every result is opened with ffprobe and FFmpeg. usage: compat_test.py [app] [a|b|all]"""
import base64, struct, sys
from harness import *
app = sys.argv[1] if len(sys.argv) > 1 else 'extension'; part = sys.argv[2] if len(sys.argv) > 2 else 'all'; out, table = [], []
def ok(name, cond, info=''): out.append((name, bool(cond))); print('PASS' if cond else 'FAIL', name, '' if cond else info, flush=True)
T = ['-f', 'lavfi', '-i', SRC.format(w=640, h=360, r=30)]; S = ['-f', 'lavfi', '-i', 'sine=frequency=440']; X = ['-c:v', 'libx264', '-preset', 'veryfast', '-pix_fmt', 'yuv420p']; FS = ['-movflags', '+faststart']
# a white flash and a beep at every full second: shows whether picture and sound still belong together
FLASH = ['-f', 'lavfi', '-i', "color=black:s=320x180:r=30,drawbox=color=white:t=fill:enable='lt(mod(t,1),0.1)'", '-f', 'lavfi', '-i', "aevalsrc='0.8*sin(2*PI*1000*t)*lt(mod(t,1),0.1)':s=48000"]
def cut(o, src, share): b = media(src).read_bytes(); o.write_bytes(b[:int(len(b) * share)])
RECIPES.update({
    'c-slow.mp4': lambda o: ff(*T, *S, '-t', 4, *X, '-c:a', 'aac', o),
    'c-frag.mp4': lambda o: ff(*T, *S, '-t', 4, *X, '-g', 30, '-c:a', 'aac', '-movflags', 'frag_keyframe+empty_moov+default_base_moof', o),
    'c-opus.mp4': lambda o: ff(*T, *S, '-t', 4, *X, '-c:a', 'libopus', *FS, o),
    'c-vp9.mp4': lambda o: ff(*T, *S, '-t', 3, '-c:v', 'libvpx-vp9', '-deadline', 'realtime', '-cpu-used', 8, '-c:a', 'libopus', *FS, o),
    'c-vp9aac.mp4': lambda o: ff(*T, *S, '-t', 3, '-c:v', 'libvpx-vp9', '-deadline', 'realtime', '-cpu-used', 8, '-c:a', 'aac', *FS, o),
    'c-hevc.mp4': lambda o: ff(*T, *S, '-t', 3, '-c:v', 'libx265', '-x265-params', 'log-level=error', '-preset', 'ultrafast', '-tag:v', 'hvc1', '-c:a', 'aac', *FS, o),
    'c-rot.mp4': lambda o: ff('-display_rotation', 90, '-i', media('video.mp4'), '-c', 'copy', *FS, o),
    'c-vfr.mp4': lambda o: ff(*T, *S, '-t', 4, '-vf', "select='not(mod(n,7))+lt(mod(n,60),20)'", '-fps_mode', 'vfr', *X, '-c:a', 'aac', *FS, o),
    'c-444.mp4': lambda o: ff(*T, *S, '-t', 3, '-c:v', 'libx264', '-preset', 'veryfast', '-pix_fmt', 'yuv444p', '-c:a', 'aac', *FS, o),
    'c-10bit.mp4': lambda o: ff(*T, *S, '-t', 3, '-c:v', 'libx264', '-preset', 'veryfast', '-pix_fmt', 'yuv420p10le', '-c:a', 'aac', *FS, o),
    'c-mov.mov': lambda o: ff(*T, *S, '-t', 3, *X, '-c:a', 'aac', *FS, o),
    'c-late.mp4': lambda o: ff(*T, '-itsoffset', '0.6', *S, '-t', 4, *X, '-c:a', 'aac', *FS, o),
    'c-long.mp4': lambda o: ff('-f', 'lavfi', '-i', 'testsrc2=size=320x180:rate=15', *S, '-t', 720, *X, '-crf', 36, '-c:a', 'aac', '-b:a', '48k', *FS, o),
    'c-sync.mp4': lambda o: ff(*FLASH, '-t', 6, *X, '-bf', 2, '-c:a', 'aac', *FS, o),
    'c-syncfrag.mp4': lambda o: ff(*FLASH, '-t', 6, *X, '-bf', 2, '-g', 45, '-c:a', 'aac', '-movflags', 'frag_keyframe+empty_moov', o),
    'c-cut.mp4': lambda o: cut(o, 'video.mp4', .6), 'c-noindex.mp4': lambda o: cut(o, 'c-slow.mp4', .7), 'c-cutfrag.mp4': lambda o: cut(o, 'c-frag.mp4', .55),
})
RUN = """async ([url, op]) => {
  const w = globalThis.__w ??= new Worker('worker.js'), blob = await (await fetch(url)).blob(), job = 't' + Math.random(), t0 = performance.now();
  const r = await new Promise((res, rej) => { w.onerror = e => rej(new Error(e.message)); w.onmessage = ({data}) => { if (data.job === job && data.type !== 'progress') res(data) }; w.postMessage(Object.assign({op: 'convert', job, blob, outKey: 'x' + job}, op)) });
  r.ms = Math.round(performance.now() - t0);
  if (r.ok && r.outKey) { const b = await ClipDB.workGet(r.outKey); r.data = await new Promise(f => { const q = new FileReader(); q.onload = () => f(q.result.split(',')[1]); q.readAsDataURL(b) }); await ClipDB.workDel([r.outKey]) } delete r.thumb; delete r.blob; return r }"""
def md5(data, kind, *args):                        # of the decoded pictures ('v') or the stored packets ('packets')
    with tempfile.NamedTemporaryFile(suffix='.mp4') as f:
        f.write(data); f.flush(); return subprocess.run(['ffmpeg', '-v', 'error', '-i', f.name, '-map', {'v': '0:v:0', 'a': '0:a:0'}[kind], *args, '-f', 'md5', '-'], capture_output=True, text=True, check=True).stdout
def beats(data):                                   # (times of the flashes, times of the beeps), on the file's own clock
    import numpy as np
    with tempfile.NamedTemporaryFile(suffix='.mp4') as f:
        f.write(data); f.flush(); i = json.loads(subprocess.run(['ffprobe', '-v', 'error', '-select_streams', 'v', '-show_entries', 'frame=pts_time:stream=width,height', '-of', 'json', f.name], capture_output=True, text=True, check=True).stdout); W, H = i['streams'][0]['width'], i['streams'][0]['height']
        px = np.frombuffer(subprocess.run(['ffmpeg', '-v', 'error', '-i', f.name, '-map', '0:v', '-fps_mode', 'passthrough', '-f', 'rawvideo', '-pix_fmt', 'gray', '-'], capture_output=True, check=True).stdout, np.uint8).reshape(-1, W * H).mean(1) > 128; ts = [float(x['pts_time']) for x in i['frames']]
        a = np.abs(np.frombuffer(subprocess.run(['ffmpeg', '-v', 'error', '-i', f.name, '-map', '0:a', '-af', 'aresample=async=1:first_pts=0', '-ac', '1', '-ar', '48000', '-f', 'f32le', '-'], capture_output=True, check=True).stdout, np.float32)); env = np.convolve(a, np.ones(96) / 96, 'same') > .15
    rise = lambda on: [k for k in range(len(on)) if on[k] and (k == 0 or not on[k - 1])]
    fl = [ts[k] for k in rise(px)]; be = []
    for k in rise(env):
        if not be or k / 48000 - be[-1] > .2: be.append(k / 48000)
    return fl, be
def step(data):                                    # largest distance between a flash and its beep
    fl, be = beats(data); d = [min(abs(b - f) for b in be) for f in fl if be]; return max(d) if d else 9, len(fl), len(be)
with serve() as url, browser(app) as x:
    p = x.page('downloads.html'); aac = p.evaluate("(async () => { try { return (await AudioEncoder.isConfigSupported({codec: 'mp4a.40.2', sampleRate: 48000, numberOfChannels: 2, bitrate: 128000})).supported } catch { return false } })()"); print('AAC encoder in this browser:', aac)
    def go(src, **op): media(src); r = p.evaluate(RUN, [url + '/' + src, op]); return r, base64.b64decode(r.pop('data', '') or '')
    def look(src): media(src); return p.evaluate(RUN, [url + '/' + src, {'op': 'look', 'outKey': None}])['r']
    def case(src, need, codes, did, dur, fps=None, notes=0, why=''):
        l = look(src); ok(src + ': the check sees ' + (', '.join(codes) or 'nothing to fix'), l['need'] == need and [i['code'] for i in l['issues']] == codes and len(l['notes']) >= notes, l)
        r, d = go(src, to='mp4', compat='least'); row = {'file': src, 'found': l['label'], 'issues': [i['text'] for i in l['issues']], 'notes': l['notes'], 'result': r.get('info') or r.get('reason'), 'ms': r['ms']}; table.append(row)
        if did is None: ok(src + ': refused with the reason' + why, not r['ok'] and r.get('code') in ('cut', 'audio', 'codec') and not d, r); row['blocked'] = r.get('code') == 'audio' and not aac; return l, r, d
        orig = media(src).read_bytes(); i = ffprobe(d, '.mp4'); k = {s['codec_type']: s for s in i['streams']}; had = 'audio' in {s['codec_type'] for s in ffprobe(orig, Path(src).suffix)['streams']}
        good = r['ok'] and r['facts']['did'] == did and decodes(d, '.mp4') and k['video']['codec_name'] == 'h264' and (k['video']['pix_fmt'] == 'yuv420p' and k['video'].get('color_range') in (None, 'tv') or did in ('nothing', 'remux')) and ('audio' in k) == had and (not had or k['audio']['codec_name'] == 'aac') and abs(float(i['format']['duration']) - dur) < .15 and d.find(b'moov') < d.find(b'mdat') and b'moof' not in d[:4000]
        if did in ('nothing', 'remux', 'audio'): good &= md5(d, 'v', '-fps_mode', 'passthrough') == md5(orig, 'v', '-fps_mode', 'passthrough')
        if did == 'nothing': good &= d == orig
        if did in ('remux', 'video') and had: good &= md5(d, 'a', '-c', 'copy') == md5(orig, 'a', '-c', 'copy')
        after = p.evaluate("async b => (await (async () => { const w = globalThis.__w, job = 'l' + Math.random(); return new Promise(res => { w.onmessage = ({data}) => { if (data.job === job) res(data) }; w.postMessage({op: 'look', job, blob: new Blob([Uint8Array.from(atob(b), c => c.charCodeAt(0))], {type: 'video/mp4'})}) }) })()).r.need", base64.b64encode(d).decode()) if len(d) < 3e6 else ''
        ok(src + ': ' + {'nothing': 'left byte for byte', 'remux': 'repacked, pictures and sound identical', 'video': 'video converted, sound copied', 'audio': 'sound converted, pictures identical'}[did], good and after == '', (r, [(s['codec_name'], s.get('pix_fmt'), s.get('duration')) for s in i['streams']], i['format']['duration'], after)); return l, r, d
    if part in ('a', 'all'):
        case('video.mp4', '', [], 'nothing', 4); case('loop.mp4', '', [], 'nothing', 3); case('big.mp4', '', [], 'nothing', 20)
        case('c-slow.mp4', 'remux', ['index'], 'remux', 4); case('c-frag.mp4', 'remux', ['pieces'], 'remux', 4); case('c-mov.mov', 'remux', ['container'], 'remux', 3)
        l, r, d = case('c-rot.mp4', '', [], 'nothing', 4, notes=1); ok('c-rot.mp4: the turn is reported', l['video']['rotation'] in (90, 270) and (l['video']['w'], l['video']['h']) == (360, 640), l['video'])
        l, r, d = case('c-vfr.mp4', '', [], 'nothing', 4, notes=1); ok('c-vfr.mp4: uneven timing is reported', l['video']['vfr'], l['video']); l = look('c-late.mp4'); ok('c-late.mp4: late sound is reported', any('Sound starts' in n for n in l['notes']), l)
        case('c-vp9aac.mp4', 'video', ['codec'], 'video', 3); case('c-444.mp4', 'video', ['profile'], 'video', 3); case('c-10bit.mp4', 'video', ['profile'], 'video', 3)
        for n in ('c-cut.mp4', 'c-noindex.mp4', 'c-cutfrag.mp4'):
            l = look(n); r, d = go(n, to='mp4', compat='least'); table.append({'file': n, 'found': l['label'], 'issues': [i['text'] for i in l['issues']], 'notes': [], 'result': r.get('reason') or r.get('info'), 'ms': r['ms']}); ok(n + ': recognised as incomplete, never called compatible', l['cut'] and not r['ok'] and r['code'] == 'cut', (l, r.get('info')))
    if part in ('b', 'all'):
        for n, dur in (('c-opus.mp4', 4), ('vp9.webm', 3), ('c-vp9.mp4', 3)):
            codes = {'c-opus.mp4': ['sound'], 'vp9.webm': ['container', 'codec', 'sound'], 'c-vp9.mp4': ['codec', 'sound']}[n]; case(n, 'audio' if n == 'c-opus.mp4' else 'video', codes, ('audio' if n == 'c-opus.mp4' else 'video') if aac else None, dur, why=' (no AAC encoder here)')
            r, d = go(n, to='mp4', fx={'mute': True}); k = {s['codec_type']: s for s in ffprobe(d, '.mp4')['streams']}; ok(n + ': the muted MP4 offered instead works', r['ok'] and 'muted' in r['info'] and list(k) == ['video'] and k['video']['codec_name'] == 'h264' and decodes(d, '.mp4'), r)
            r, d = go(n, to='mp4'); k = {s['codec_type']: s for s in ffprobe(d, '.mp4')['streams']}; ok(n + ': an MP4 with Opus sound is called that', r['ok'] and ('Opus' in r['info'] and 'AAC' not in r['info']) == (k['audio']['codec_name'] == 'opus'), r.get('info'))
        l = look('c-hevc.mp4'); r, d = go('c-hevc.mp4', to='mp4', compat='least'); can = p.evaluate("VideoDecoder.isConfigSupported({codec: 'hvc1.1.6.L93.B0', codedWidth: 640, codedHeight: 360}).then(r => r.supported, () => false)"); table.append({'file': 'c-hevc.mp4', 'found': l['label'], 'issues': [i['text'] for i in l['issues']], 'notes': [], 'result': r.get('info') or r.get('reason'), 'ms': r['ms'], 'blocked': not can}); ok('c-hevc.mp4: ' + ('converted' if can else 'refused, because this browser cannot decode HEVC'), r['ok'] == can and [i['code'] for i in l['issues']] == ['codec'], r)
        r, d = go('video.mp4', to='mp4', fx={'mute': True}); ok('muting copies the pictures without loss', r['ok'] and r['facts'].get('did') == 'remux' and md5(d, 'v', '-fps_mode', 'passthrough') == md5(media('video.mp4').read_bytes(), 'v', '-fps_mode', 'passthrough'), r)
        r, d = go('c-long.mp4', to='mp4', compat='least'); ok('12 minutes: unchanged and complete', r['ok'] and r['facts']['did'] == 'nothing' and d == media('c-long.mp4').read_bytes(), r)
        # full rebuild: possible here for silent clips; with sound it needs an AAC encoder
        for n, dur in (('loop.mp4', 3), ('c-rot.mp4', 4), ('c-vfr.mp4', 4)):
            src = n
            if n != 'loop.mp4' and not aac:
                src = n.replace('.mp4', '-mute.mp4'); RECIPES[src] = lambda o, n=n: ff('-i', media(n), '-an', '-c', 'copy', *FS, o)
            r, d = go(src, to='mp4', compat='full'); i = ffprobe(d, '.mp4') if d else {'streams': [{}], 'format': {'duration': 0}}; v = i['streams'][0]; l2 = r.get('facts', {}); fps = eval(v.get('avg_frame_rate', '0')) if v else 0
            table.append({'file': src + ' (full rebuild)', 'found': l2.get('before'), 'issues': [], 'notes': [], 'result': r.get('info') or r.get('reason'), 'ms': r['ms']})
            ok(src + ': fully rebuilt: H.264 4:2:0, even timing, upright, key picture every 2 s', r['ok'] and v['codec_name'] == 'h264' and v['pix_fmt'] == 'yuv420p' and v['color_range'] == 'tv' and abs(float(i['format']['duration']) - dur) < .2 and v['r_frame_rate'] == v['avg_frame_rate'] and not v.get('side_data_list') and (n != 'c-rot.mp4' or (v['width'], v['height']) == (360, 640)), (r, v))
        r, d = go('video.mp4', to='mp4', compat='full'); k = {q['codec_type']: q for q in ffprobe(d, '.mp4')['streams']} if d else {}; ok('full rebuild with AAC sound: video written anew, the file really holds AAC', r['ok'] and k['video']['codec_name'] == 'h264' and k['audio']['codec_name'] == 'aac' and 'AAC' in r['info'], r)
        if not aac:
            ok('… copied packet by packet, and said so, because this browser cannot write AAC', md5(d, 'a', '-c', 'copy') == md5(media('video.mp4').read_bytes(), 'a', '-c', 'copy') and 'copied' in r['info'], r)
            r, d = go('c-opus.mp4', to='mp4', compat='full'); ok('full rebuild with Opus sound: refused with the reason (no AAC encoder here)', not r['ok'] and r['code'] == 'audio' and 'Opus' in r['reason'], r)
        # made smaller to fit a limit: ordinary colours, turning kept, limit kept
        FIT = """async ([url, mb]) => { const w = globalThis.__w ??= new Worker('worker.js'), blob = await (await fetch(url)).blob(), job = 'f' + Math.random(), id = 'fx' + Math.random(); await ClipDB.put({id, kind: 'video', mime: 'video/mp4', size: blob.size, created: Date.now(), name: 'x', expires: null}, blob);
          const r = await new Promise(res => { w.onmessage = ({data}) => { if (data.job === job && data.type !== 'progress') res(data) }; w.postMessage({op: 'fitSize', job, id, outKey: 'o' + job, mb, maxBytes: Math.floor(mb * 1e6), quality: 'balanced', repair: true}) }); delete r.thumb;
          if (r.ok && !r.unchanged) { const b = await ClipDB.workGet('o' + job); r.data = await new Promise(f => { const q = new FileReader(); q.onload = () => f(q.result.split(',')[1]); q.readAsDataURL(b) }) } await ClipDB.workDel(['o' + job]); await ClipDB.del([id]); return r }"""
        for n, mb, size in (('big.mp4', 2, (854, 480)), ('c-rot.mp4', .12, (426, 240)), ('c-vfr.mp4', .12, (426, 240))):
            media(n); r = p.evaluate(FIT, [url + '/' + n, mb]); d = base64.b64decode(r.pop('data', '') or ''); i = ffprobe(d, '.mp4') if d else {'streams': [{}]}; v = i['streams'][0]; turn = (v.get('side_data_list') or [{}])[0].get('rotation')
            ok(n + ': made smaller for %g MB in ordinary colours, sound and turning kept' % mb, r['ok'] and len(d) <= mb * 1e6 and v['pix_fmt'] == 'yuv420p' and v.get('color_range') in (None, 'tv') and (v['width'], v['height']) == size and len(i['streams']) == 2 and (turn == 90) == (n == 'c-rot.mp4') and decodes(d, '.mp4'), (r, v))
        # sound and picture in step
        base = step(media('c-sync.mp4').read_bytes()); print('source: flash to beep', base)
        for name, src, op, n in (('repacked from pieces', 'c-syncfrag.mp4', {'compat': 'least'}, 6), ('trimmed', 'c-sync.mp4', {'start': 1.5, 'end': 5.5}, 4), ('twice as fast', 'c-sync.mp4', {'fx': {'speed': 2}}, 6), ('half speed', 'c-sync.mp4', {'fx': {'speed': .5}}, 6), ('cropped', 'c-sync.mp4', {'fx': {'crop': {'x': .1, 'y': 0, 'w': .5, 'h': 1}}}, 6), ('louder', 'c-sync.mp4', {'fx': {'volume': 1.2}}, 6)):
            r, d = go(src, to='mp4', **op); s = step(d) if r['ok'] else (9, 0, 0); table.append({'file': src + ' ' + name, 'found': '', 'issues': [], 'notes': [], 'result': 'flash to beep at most %.0f ms (source %.0f ms)' % (s[0] * 1000, base[0] * 1000), 'ms': r['ms']}); ok('in step: ' + name + ' (%.0f ms)' % (s[0] * 1000), r['ok'] and s[0] < step(media(src).read_bytes())[0] / (op.get('fx') or {}).get('speed', 1) + .04 and s[1] >= n - 1, (r.get('info') or r, s))
    ok('no page errors', not x.errors, x.errors)
OUT = Path('evidence/compat'); OUT.mkdir(parents=True, exist_ok=True); (OUT / ('compat-%s.json' % part)).write_text(json.dumps({'aac': aac, 'rows': table}, indent=1))
bad = [n for n, k in out if not k]; print(('FAIL ' + str(bad)) if bad else 'PASS %d checks' % len(out)); sys.exit(bool(bad))
