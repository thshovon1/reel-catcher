"""Independent native Smart Paste worker test (Chrome for Testing WebCodecs).

Runs the shipped proc.js/fit-engine.js/idb.js UNCHANGED (copied into a temp
served folder) against synthetic fixtures at and around the 24,990,000 byte
cap, then analyses every output with ffprobe/ffmpeg: codecs, stream
durations, decode errors, A/V sync (flash/beep markers) and original hash.
Usage: python native_fit.py <app_dir> <out_dir> [--chrome PATH] [--only a,b]
"""
import argparse, hashlib, json, os, struct, subprocess, sys, time, threading
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
import shutil, tempfile

CAP = 24_990_000
ap = argparse.ArgumentParser()
ap.add_argument('app'); ap.add_argument('out')
ap.add_argument('--chrome', default='/usr/bin/google-chrome')
ap.add_argument('--only', default='')
ap.add_argument('--fixtures', default='')   # reuse a fixture cache dir
opt = ap.parse_args()
app = Path(opt.app).resolve(); out = Path(opt.out).resolve(); out.mkdir(parents=True, exist_ok=True)

def run(cmd, **kw):
    return subprocess.run(cmd, check=True, capture_output=True, text=True, **kw)

def sha(p): return hashlib.sha256(Path(p).read_bytes()).hexdigest()

# ---------- fixtures ----------
def marker_video(path, dur, size='1280x720', fps=30, vbit='12M', vcodec='libx264', acodec='aac', ext_args=(), audio=True, noise=25):
    """Noisy test pattern; every 2 s a white box flashes for 1 frame and a 1 kHz beep plays for 40 ms."""
    w, h = map(int, size.split('x'))
    vf = (f"noise=alls={noise}:allf=t,drawbox=x=0:y=0:w={w//8}:h={h//8}:color=black:t=fill,"
          f"drawbox=x=0:y=0:w={w//8}:h={h//8}:color=white:t=fill:enable='lt(mod(t\\,2)\\,{1/fps:.4f})'")
    cmd = ['ffmpeg', '-y', '-v', 'error', '-f', 'lavfi', '-i', f'testsrc2=size={size}:rate={fps}']
    if audio:
        cmd += ['-f', 'lavfi', '-i', "aevalsrc='if(lt(mod(t\\,2)\\,0.04)\\,0.8*sin(2*PI*1000*t)\\,0)':s=48000:c=stereo"]
    cmd += ['-t', str(dur), '-vf', vf, '-c:v', vcodec, '-b:v', vbit, '-maxrate', vbit, '-bufsize', '2M']
    if vcodec == 'libx264': cmd += ['-preset', 'veryfast', '-pix_fmt', 'yuv420p']
    if vcodec == 'libvpx-vp9': cmd += ['-deadline', 'realtime', '-cpu-used', '8', '-row-mt', '1']
    if audio: cmd += ['-c:a', acodec, '-b:a', '128k']
    cmd += list(ext_args) + [str(path)]
    run(cmd)

def pad_to(src, dst, target):
    """Append an ISO-BMFF 'free' box so the file is exactly `target` bytes."""
    data = Path(src).read_bytes()
    extra = target - len(data)
    assert extra >= 8, (len(data), target)
    Path(dst).write_bytes(data + struct.pack('>I', extra) + b'free' + b'\0' * (extra - 8))
    assert Path(dst).stat().st_size == target

def build_fixtures(d):
    d = Path(d); d.mkdir(exist_ok=True)
    fx = {}
    base = d / 'base20.mp4'
    if not base.exists():
        marker_video(base, 20, vbit='9M', ext_args=['-movflags', '+faststart'])
    assert base.stat().st_size < CAP - 100, base.stat().st_size
    for name, n in [('below_24989999', CAP - 1), ('at_24990000', CAP), ('above_24990001', CAP + 1), ('above_25000001', 25_000_001)]:
        p = d / (name + '.mp4')
        if not p.exists(): pad_to(base, p, n)
        fx[name] = p
    specs = {
        'mb30_720p_20s': dict(dur=20, vbit='12M'),
        'mb50_1080p_20s': dict(dur=20, size='1920x1080', vbit='20M'),
        'mb40_720p_60s': dict(dur=60, vbit='5.3M'),
        'vp9opus_webm_30mb': dict(dur=20, vbit='12M', vcodec='libvpx-vp9', acodec='libopus'),
        'noaudio_30mb': dict(dur=20, vbit='12M', audio=False),
        'vp9opus_webm_8mb': dict(dur=20, vbit='2.5M', vcodec='libvpx-vp9', acodec='libopus'),
        'vp9noaudio_webm_8mb': dict(dur=20, vbit='2.5M', vcodec='libvpx-vp9', audio=False),
        'h264opus_8mb': dict(dur=20, vbit='2.5M', acodec='libopus'),
        'clean30_720p_20s': dict(dur=20, vbit='12M', noise=4, ext_args=['-x264-params', 'nal-hrd=cbr:force-cfr=1', '-minrate', '12M']),
    }
    for name, kw in specs.items():
        p = d / (name + ('.webm' if 'webm' in name else '.mp4'))
        if not p.exists(): marker_video(p, **kw)
        fx[name] = p
    # Truncated (corrupt) oversized MP4: moov at the end is lost.
    p = d / 'corrupt_truncated.mp4'
    if not p.exists():
        src = d / 'mb30_720p_20s.mp4'
        p.write_bytes(src.read_bytes()[: int(src.stat().st_size * 0.8)])
    fx['corrupt_truncated'] = p
    # Garbage with an MP4 name
    p = d / 'garbage.mp4'
    if not p.exists(): p.write_bytes(os.urandom(26_000_000))
    fx['garbage'] = p
    # Too long to fit: 40 min of tiny video (bitrate budget < 90 kb/s after audio)
    p = d / 'toolong_40min.mp4'
    if not p.exists():
        run(['ffmpeg', '-y', '-v', 'error', '-f', 'lavfi', '-i', 'testsrc2=size=320x240:rate=15', '-f', 'lavfi', '-i', 'sine=frequency=500',
             '-t', '2400', '-vf', 'noise=alls=60:allf=t', '-c:v', 'libx264', '-preset', 'ultrafast', '-b:v', '120k', '-c:a', 'aac', '-b:a', '64k', str(p)])
    fx['toolong_40min'] = p
    return fx

# ---------- analysis ----------
def probe(p):
    j = json.loads(run(['ffprobe', '-v', 'error', '-show_streams', '-show_format', '-of', 'json', str(p)]).stdout)
    streams = [{k: s.get(k) for k in ('codec_type', 'codec_name', 'width', 'height', 'duration', 'start_time', 'bit_rate', 'sample_rate', 'channels', 'r_frame_rate', 'nb_frames', 'pix_fmt', 'profile')} for s in j['streams']]
    return {'format': j['format'].get('format_name'), 'duration': float(j['format'].get('duration', 0)), 'size': int(j['format']['size']), 'streams': streams}

def decode_errors(p):
    r = subprocess.run(['ffmpeg', '-v', 'error', '-i', str(p), '-f', 'null', '-'], capture_output=True, text=True)
    lines = [l for l in r.stderr.splitlines() if l.strip()]
    return {'exit': r.returncode, 'errorLines': len(lines), 'sample': lines[:3]}

def markers(p, has_audio):
    """Times of flash frames (video) and beep onsets (audio)."""
    info = probe(p)
    v = next(s for s in info['streams'] if s['codec_type'] == 'video')
    w, h = v['width'], v['height']
    # region = top-left 1/8 box; scale to 4x4 grey
    vt = subprocess.run(['ffprobe', '-v', 'error', '-select_streams', 'v:0', '-show_entries', 'frame=pts_time,best_effort_timestamp_time',
                         '-of', 'csv=p=0', str(p)], capture_output=True, text=True).stdout.split()
    times = []
    for row in vt:
        parts = [x for x in row.split(',') if x and x != 'N/A']
        times.append(float(parts[0]) if parts else None)
    raw = subprocess.run(['ffmpeg', '-v', 'error', '-i', str(p), '-map', '0:v:0', '-vsync', 'passthrough', '-vf',
                          f'crop={w//10}:{h//10}:{w//80}:{h//80},scale=4:4,format=gray', '-f', 'rawvideo', '-'], capture_output=True).stdout
    n = len(raw) // 16
    means = [sum(raw[i*16:(i+1)*16]) / 16 for i in range(n)]
    flashes = []
    for i, m in enumerate(means):
        if m > 160 and (i == 0 or means[i-1] <= 160) and i < len(times) and times[i] is not None:
            flashes.append(round(times[i], 4))
    beeps = []
    if has_audio:
        a = subprocess.run(['ffmpeg', '-v', 'error', '-i', str(p), '-map', '0:a:0', '-ac', '1', '-ar', '48000', '-f', 's16le', '-'], capture_output=True).stdout
        # audio start offset relative to timeline
        astart = float(next((s['start_time'] for s in info['streams'] if s['codec_type'] == 'audio'), 0) or 0)
        import array
        pcm = array.array('h'); pcm.frombytes(a[: len(a) // 2 * 2])
        win = 48  # 1 ms windows
        last = -10.0
        for i in range(0, len(pcm) - win, win):
            peak = max(abs(x) for x in pcm[i:i+win])
            t = i / 48000 + astart
            if peak > 6000 and t - last > 1.0:
                beeps.append(round(t, 4)); last = t
    offs = []
    for f in flashes:
        near = [b for b in beeps if abs(b - f) < 0.5]
        if near: offs.append(round((min(near, key=lambda b: abs(b - f)) - f) * 1000, 1))
    return {'flashes': len(flashes), 'beeps': len(beeps), 'avOffsetMs': offs,
            'avOffsetMaxAbsMs': max((abs(x) for x in offs), default=None),
            'avOffsetMeanMs': round(sum(offs) / len(offs), 1) if offs else None}

# ---------- browser run ----------
PAGE_JS = r"""
async ({name, file, mime, maxBytes, repair, quality, cancelAt, concurrent, repeat}) => {
  const input = await (await fetch(file)).blob();
  const blob = new Blob([input], {type: mime});
  const id = 'fx-' + name;
  await ClipDB.put({ id }, blob);
  const hash = async b => Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', await b.arrayBuffer()))).map(x=>x.toString(16).padStart(2,'0')).join('');
  const before = await hash(blob);
  const worker = new Worker('start.js');
  const errors = [];
  worker.onerror = e => errors.push(e.message);
  const runJob = (job, cancelFrac) => new Promise((resolve) => {
    window.__labels = new Set(); window.__dbg = []; const t0 = performance.now(); let progress = 0, cancelled = false, firstProgress = null;
    const timer = setTimeout(() => resolve({timeout: true, ms: performance.now() - t0}), 300000);
    const handler = ({ data }) => {
      if (data.job !== job) return;
      if (data.type === 'progress') {
        if (String(data.text||'').startsWith('DBG')) window.__dbg.push(data.text);
        progress++; (window.__labels ||= new Set()).add(String(data.text||'').replace(/ · ~\d+s left/,'')); if (firstProgress === null) firstProgress = performance.now() - t0;
        if (cancelFrac != null && !cancelled && (data.p || 0) >= cancelFrac) { cancelled = true; worker.postMessage({ op: 'cancel', job }); }
      }
      if (data.type === 'done') { clearTimeout(timer); worker.removeEventListener('message', handler);
        resolve({ ...data, dbg: window.__dbg, labels: [...(window.__labels||[])], ms: Math.round(performance.now() - t0), progressEvents: progress, firstProgressMs: firstProgress && Math.round(firstProgress) }); }
    };
    worker.addEventListener('message', handler);
    worker.postMessage({ op: 'fitSize', repair, quality, job, id, maxBytes, mb: maxBytes / 1e6, outKey: job });
  });
  const results = [];
  const upload = async (job) => {
    const out = await ClipDB.workGet(job);
    if (!out) return null;
    await fetch('/upload/' + name + '__' + job + '.mp4', { method: 'PUT', body: out });
    const info = { size: out.size, type: out.type };
    await ClipDB.workDel([job]);
    return info;
  };
  if (concurrent) {
    const [a, b] = await Promise.all([runJob('c1'), runJob('c2')]);
    results.push({ job: 'c1', r: a, out: await upload('c1') }, { job: 'c2', r: b, out: await upload('c2') });
  } else {
    for (let i = 0; i < (repeat || 1); i++) {
      const job = 'run' + i;
      const r = await runJob(job, i === 0 ? cancelAt : null);
      results.push({ job, r, out: await upload(job) });
    }
    if (cancelAt != null) {
      // recovery after cancel: same worker, same input, full run
      const r = await runJob('afterCancel');
      results.push({ job: 'afterCancel', r, out: await upload('afterCancel') });
    }
  }
  const leftovers = await ClipDB.workKeys();
  const after = await hash(await ClipDB.getData(id));
  worker.terminate();
  return { name, inputSize: input.size, originalPreserved: before === after, results, workLeftovers: leftovers, errors,
           heapMB: performance.memory ? Math.round(performance.memory.usedJSHeapSize / 1e5) / 10 : null };
}
"""

class H(SimpleHTTPRequestHandler):
    def log_message(self, *a): pass
    def do_PUT(self):
        n = int(self.headers['Content-Length']); name = self.path.rsplit('/', 1)[-1]
        Path(self.server.upload_dir, name).write_bytes(self.rfile.read(n))
        self.send_response(200); self.end_headers()

def main():
    from playwright.sync_api import sync_playwright
    fixdir = Path(opt.fixtures or (out / 'fixtures')); fixdir.mkdir(parents=True, exist_ok=True)
    t0 = time.time(); fx = build_fixtures(fixdir); print('fixtures ready', round(time.time() - t0, 1), 's', flush=True)
    serve = Path(tempfile.mkdtemp(prefix='rcserve-'))
    for f in ('proc.js', 'idb.js', 'fit-engine.js', 'worker.js', 'formats.js', 'frame-reader.js'):
        if (app / f).exists(): shutil.copyfile(app / f, serve / f)
    (serve / 'start.js').write_text("importScripts('worker.js')" if (app / 'frame-reader.js').exists() else "importScripts('proc.js')")   # the worker the extension itself starts
    (serve / 'index.html').write_text('<script src="idb.js"></script>')
    for name, p in fx.items(): os.symlink(p, serve / p.name)
    updir = out / 'outputs'; updir.mkdir(exist_ok=True)
    plan = [
        dict(name='below_24989999'), dict(name='at_24990000'), dict(name='above_24990001'), dict(name='above_25000001'),
        dict(name='mb30_720p_20s', repeat=3), dict(name='mb50_1080p_20s'), dict(name='mb40_720p_60s'),
        dict(name='vp9opus_webm_30mb', mime='video/webm'), dict(name='noaudio_30mb'),
        dict(name='corrupt_truncated'), dict(name='garbage'), dict(name='toolong_40min'),
        dict(name='mb30_720p_20s', tag='cancel_mid', cancelAt=0.5), dict(name='mb30_720p_20s', tag='cancel_early', cancelAt=0.0),
        dict(name='mb30_720p_20s', tag='concurrent', concurrent=True),
        dict(name='mb30_720p_20s', tag='repair_off', repair=False),
        dict(name='vp9opus_webm_8mb', mime='video/webm'), dict(name='vp9noaudio_webm_8mb', mime='video/webm'),
        dict(name='h264opus_8mb'),
        dict(name='vp9opus_webm_30mb', mime='video/webm', tag='vp9opus_repair_off', repair=False),
        dict(name='vp9opus_webm_30mb', mime='video/webm', tag='vp9opus_cap10', maxBytes=10_000_000),
        dict(name='mb30_720p_20s', tag='compact', quality='compact'), dict(name='mb30_720p_20s', tag='detail', quality='detail'),
        dict(name='mb30_720p_20s', tag='cap18_5', maxBytes=18_500_000),
        dict(name='mb30_720p_20s', tag='cap10_noisy20s', maxBytes=10_000_000),
        dict(name='mb40_720p_60s', tag='cap10_noisy60s', maxBytes=10_000_000),
        dict(name='clean30_720p_20s', tag='cap10_clean20s', maxBytes=10_000_000),
        dict(name='clean30_720p_20s', tag='clean_cap24_99'),
        dict(name='mb30_720p_20s', tag='cap15_noisy20s', maxBytes=15_000_000),
        dict(name='mb30_720p_20s', tag='probe_noisy', quality='probe'),
        dict(name='clean30_720p_20s', tag='probe_clean', quality='probe'),
    ]
    if opt.only: plan = [p for p in plan if (p.get('tag') or p['name']) in opt.only.split(',')]
    report = {'app': str(app), 'chrome': opt.chrome, 'runs': []}
    with ThreadingHTTPServer(('127.0.0.1', 0), partial(H, directory=str(serve))) as srv, sync_playwright() as pw:
        srv.upload_dir = str(updir)
        threading.Thread(target=srv.serve_forever, daemon=True).start()
        browser = pw.chromium.launch(executable_path=opt.chrome)
        report['browserVersion'] = browser.version
        page = browser.new_page(); page.goto(f'http://127.0.0.1:{srv.server_port}/')
        report['codecSupport'] = page.evaluate("""async () => {
          const v = c => VideoEncoder.isConfigSupported(c).then(r=>r.supported).catch(e=>'err '+e.message);
          const a = c => AudioEncoder.isConfigSupported(c).then(r=>r.supported).catch(e=>'err '+e.message);
          return { avc720: await v({codec:'avc1.42001f',width:1280,height:720,bitrate:5e6}),
                   avc720hw: await v({codec:'avc1.42001f',width:1280,height:720,bitrate:5e6,hardwareAcceleration:'prefer-hardware'}),
                   aac: await a({codec:'mp4a.40.2',sampleRate:48000,numberOfChannels:2,bitrate:128000}),
                   opus: await a({codec:'opus',sampleRate:48000,numberOfChannels:2,bitrate:128000}) };
        }""")
        print('codecs', report['codecSupport'], flush=True)
        for item in plan:
            name = item['name']; tag = item.get('tag') or name; p = fx[name]
            src_hash = sha(p)
            args = dict(name=tag, file=p.name, mime=item.get('mime', 'video/mp4'), maxBytes=item.get('maxBytes', CAP),
                        repair=item.get('repair', True), quality=item.get('quality', 'balanced'),
                        cancelAt=item.get('cancelAt'), concurrent=item.get('concurrent', False), repeat=item.get('repeat', 1))
            t = time.time()
            try:
                res = page.evaluate(PAGE_JS, args)
            except Exception as e:
                res = {'name': tag, 'exception': str(e)[:500]}
            res['wallS'] = round(time.time() - t, 2)
            res['fixtureHashUnchangedOnDisk'] = sha(p) == src_hash
            res['input'] = probe(p) if name not in ('garbage', 'corrupt_truncated') else {'size': p.stat().st_size}
            res['maxBytes'] = args['maxBytes']
            for r in res.get('results', []):
                f = updir / f"{tag}__{r['job']}.mp4"
                if r.get('out') and f.exists():
                    r['analysis'] = probe(f)
                    r['withinCap'] = f.stat().st_size <= args['maxBytes']
                    r['decode'] = decode_errors(f)
                    has_a = any(s['codec_type'] == 'audio' for s in r['analysis']['streams'])
                    try: r['sync'] = markers(f, has_a)
                    except Exception as e: r['sync'] = {'error': str(e)[:200]}
                    r['r'].pop('thumb', None)
            if name not in ('garbage', 'corrupt_truncated', 'toolong_40min') and not item.get('concurrent'):
                try: res['inputSync'] = markers(p, any(s['codec_type'] == 'audio' for s in res['input']['streams']))
                except Exception as e: res['inputSync'] = {'error': str(e)[:200]}
            report['runs'].append(res)
            summary = [(r['job'], r['r'].get('ok'), r['r'].get('unchanged'), r['r'].get('cancelled'), r['r'].get('reason'), (r.get('out') or {}).get('size'), r['r'].get('ms')) for r in res.get('results', [])]
            print(tag, 'preserved=', res.get('originalPreserved'), summary, res.get('exception', ''), flush=True)
            (out / 'native-fit.json').write_text(json.dumps(report, indent=1))
        browser.close()
    shutil.rmtree(serve, ignore_errors=True)

main()
