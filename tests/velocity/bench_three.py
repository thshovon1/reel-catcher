"""4.0.0, 5.0.0 and 5.0.1 side by side in the real extension: same browser, same clips, same settings, order turned round every trial.
usage: bench_three.py out.json gif|mp4|paste|flow|memory|idle|pages trials build=folder …   (raw samples are kept; bench_report.py makes the tables)"""
import base64, statistics, sys, platform
from harness import *
import re as _re
exec(_re.search(r"^FLASH = .*?$", (Path(__file__).parent / 'compat_test.py').read_text(), _re.M)[0]); src = (Path(__file__).parent / 'compat_test.py').read_text(); exec(src[src.index('def beats('):src.index('with serve()')])
sys.path.insert(0, str(Path(__file__).resolve().parent)); out, part, trials, builds = Path(sys.argv[1]), sys.argv[2], int(sys.argv[3]), dict(a.split('=', 1) for a in sys.argv[4:])
X = ['-c:v', 'libx264', '-preset', 'veryfast', '-pix_fmt', 'yuv420p']; L = ['-f', 'lavfi', '-i']; FS = ['-movflags', '+faststart']; T4 = ['-t', 4, '-c:v', 'libx264', '-crf', 12, '-preset', 'veryfast', '-pix_fmt', 'yuv420p']
GIFS = {'motion': [*L, 'testsrc2=size=854x480:rate=30'], 'gradient': [*L, 'gradients=size=854x480:rate=30:c0=0x102040:c1=0x70a0d0:c2=0xf0c0a0:n=3:speed=0.02:seed=7'], 'skin tones': [*L, 'gradients=size=854x480:rate=30:c0=0x8d5524:c1=0xe0ac69:c2=0xffdbac:c3=0xc68642:n=4:speed=0.01:seed=7'],
  'noisy': [*L, 'mandelbrot=size=854x480:rate=30', '-vf', 'noise=alls=14:allf=t'], 'still, small move': [*L, 'color=0x335577:size=854x480:rate=30', *L, 'color=orange:size=50x50:rate=30', '-filter_complex', "[0][1]overlay=x='mod(t*120,800)':y=200"], 'long, 20 s': [*L, 'mandelbrot=size=854x480:rate=30'], 'changing frame rate': [*L, 'testsrc2=size=854x480:rate=30', '-vf', "select='if(lt(t,2),1,not(mod(n,3)))'", '-fps_mode', 'vfr']}
fn = lambda n: 'b3-' + n.replace(' ', '_').replace(',', '') + '.mp4'
for n, a in GIFS.items(): RECIPES[fn(n)] = lambda o, a=a, n=n: ff(*a, *(T4 if '20 s' not in n else ['-t', 20, *T4[2:]]), o)
RECIPES['b3-hd.mp4'] = lambda o: ff(*L, 'testsrc2=size=1280x720:rate=30', *L, 'sine=frequency=440', '-t', 10, '-vf', 'noise=alls=10:allf=t', *X, '-crf', 24, '-c:a', 'aac', '-b:a', '128k', *FS, o)
RECIPES['b3-sync.mp4'] = lambda o: ff(*L, "testsrc2=size=1280x720:rate=30,eq=brightness=-0.5,noise=alls=16:allf=t,drawbox=color=white:t=fill:enable='lt(mod(t,1),0.1)'", *FLASH[4:], '-t', 8, *X, '-crf', 24, '-c:a', 'aac', *FS, o)
data = {'platform': platform.platform(), 'cpus': os.cpu_count(), 'part': part, 'trials': trials, 'raw': []}; GETB = "async k => { const b = k.store === 'work' ? await ClipDB.workGet(k.key) : await ClipDB.getData(k.key), u = new Uint8Array(await b.arrayBuffer()); let s = ''; for (let i = 0; i < u.length; i += 32768) s += String.fromCharCode(...u.subarray(i, i + 32768)); return btoa(s) }"
PUT = "async ([id, b64s, mime, extra]) => { const t = atob(b64s), u = new Uint8Array(t.length); for (let i = 0; i < t.length; i++) u[i] = t.charCodeAt(i); const b = new Blob([u], {type: mime}); await ClipDB.put(Object.assign({id, kind: /gif/.test(mime)?'gif':'video', mime, size: b.size, info:'', created: Date.now(), name:id, thumb:'', src:'', key:'', expires: null, fav: true, probed: 9}, extra), b) }"
JOB = "msg => new Promise(ok => { const t = performance.now(), h = m => { if (m.type === 'gifJobDone' && m.job === msg.job) { chrome.runtime.onMessage.removeListener(h); ok(Object.assign({ms: performance.now() - t}, m)) } }; chrome.runtime.onMessage.addListener(h); chrome.runtime.sendMessage(msg).then(r => { if (!r || !r.ok || r.existing) { chrome.runtime.onMessage.removeListener(h); ok(Object.assign({ms: performance.now() - t, id: r && r.existing}, r)) } }) })"
STOP = "msg => new Promise(ok => { let t = 0; const h = m => { if (m.job !== msg.job) return; if (m.type === 'gifJob' && !t) { t = performance.now(); chrome.runtime.sendMessage({type: 'abort', job: msg.job}) } if (m.type === 'gifJobDone') { chrome.runtime.onMessage.removeListener(h); ok({ms: t ? performance.now() - t : null, ok: m.ok}) } }; chrome.runtime.onMessage.addListener(h); chrome.runtime.sendMessage(msg); setTimeout(() => ok({ms: null, late: true}), 30000) })"
def save(): out.parent.mkdir(parents=True, exist_ok=True); out.write_text(json.dumps(data, indent=1))
def add(**k): data['raw'].append(k); print({a: b for a, b in k.items() if a != 'detail'}, flush=True); save()
def put(x, id, f, mime='video/mp4', **e): x.sw.evaluate(PUT, [id, base64.b64encode(media(f).read_bytes()).decode(), mime, e])
def gif(v, job, id, seconds, side=480, fps=15): return {'type': 'makeGif', 'job': job, 'id': id, 'opts': {'start': 0, 'end': seconds, 'side': side, 'fps': fps, 'limit': 'none', 'fx': None}, 'name': 'x', 'whole': True} if v[0] == '4' else {'type': 'variant', 'job': job, 'id': id, 'form': 'gif', 'preset': 'balanced', 'again': True}
def newest(x, known): return next((c for c in sorted(x.sw.evaluate("ClipDB.allMeta()"), key=lambda c: -c['created']) if c['id'] not in known and c.get('mime') == 'image/gif'), None)
def tree(root):
    kids, todo = [], [root]
    while todo:
        for t in Path(f'/proc/{todo.pop()}/task').glob('*/children'):
            try: c = [int(q) for q in t.read_text().split()]
            except OSError: continue
            kids += c; todo += c
    return kids
def owned(mark): return [k for k in tree(os.getpid()) if mark in (Path(f'/proc/{k}/cmdline').read_bytes() if Path(f'/proc/{k}').exists() else b'')]
def cpu(pids):
    n = 0
    for p in pids:
        try: f = Path(f'/proc/{p}/stat').read_text().rsplit(')', 1)[1].split(); n += int(f[11]) + int(f[12])
        except OSError: pass
    return n / os.sysconf('SC_CLK_TCK')
def pss(pids):
    n = 0
    for p in pids:
        try: n += next(int(l.split()[1]) for l in Path(f'/proc/{p}/smaps_rollup').read_text().splitlines() if l.startswith('Pss:')) / 1000
        except (OSError, StopIteration): pass
    return n
def rounds():
    for t in range(-1 if part not in ('memory', 'idle') else 0, trials):       # round -1 warms up and is not kept
        for v in (list(builds) if t % 2 == 0 else list(builds)[::-1]): yield t, v
if part == 'gif':
    tmp = Path(tempfile.mkdtemp())
    for t, v in rounds():
        with browser(builds[v]) as x:
            data['browser'] = x.ctx.browser.version if x.ctx.browser else x.sw.evaluate('navigator.userAgent'); p = x.page('popup.html'); put(x, 'warm', fn('still, small move')); p.evaluate(JOB, gif(v, 'w', 'warm', 4))
            if t < 0: continue
            for n in GIFS:
                put(x, n, fn(n)); known = {c['id'] for c in x.sw.evaluate("ClipDB.allMeta()")}; r = p.evaluate(JOB, gif(v, 'g%d' % (time.time() * 1000 % 1e9), n, 20 if '20 s' in n else 4)); c = newest(x, known)
                if not r.get('ok', True) or not c: add(clip=n, build=v, trial=t, error=str(r)[:200]); continue
                g = tmp / 'o.gif'; g.write_bytes(base64.b64decode(x.sw.evaluate(GETB, {'store': 'data', 'key': c['id']}))); i = json.loads(subprocess.check_output(['ffprobe', '-v', 'error', '-count_frames', '-show_streams', '-show_format', '-of', 'json', str(g)])); s = i['streams'][0]
                add(clip=n, build=v, trial=t, ms=round(r['ms'], 1), bytes=g.stat().st_size, w=s['width'], h=s['height'], frames=int(s['nb_read_frames']), dur=float(i['format']['duration'])); x.sw.evaluate("ids => ClipDB.del(ids)", [c['id'], n])
if part == 'mp4':
    ASK = "async m => { const t = performance.now(), r = await chrome.runtime.sendMessage(m); return {ms: performance.now() - t, ref: r && r.ref, why: r && (r.fitError || ''), note: r && r.comparison} }"
    for t, v in rounds():
        with browser(builds[v]) as x:
            d = x.page('downloads.html')
            for n, f, mime, msg in (('720p, 10 s, to fit 2 MB', 'b3-hd.mp4', 'video/mp4', {'fit': 'export', 'limit': 2}), ('sound and picture, 8 s, to fit 1 MB', 'b3-sync.mp4', 'video/mp4', {'fit': 'export', 'limit': 1}), ('GIF to MP4', 'anim2.gif', 'image/gif', None)):
                if not msg and v[0] == '4': continue               # 4.0.0 cannot make an MP4 from a GIF on request
                put(x, 'm', f, mime)
                if msg: r = d.evaluate(ASK, {'type': 'get', 'id': 'm', 'token': 'k' + str(time.time()), **msg})
                else: j = d.evaluate(JOB, {'type': 'variant', 'job': 'x%d' % (time.time() * 1000 % 1e9), 'id': 'm', 'form': 'mp4', 'again': True}); r = {'ms': j['ms'], 'ref': {'store': 'data', 'key': j['id']}} if j.get('ok') else {'ref': None, 'why': j}
                if not r['ref'] or r['ref']['store'] == 'data' and 'GIF' not in n: add(what=n, build=v, trial=t, error=str(r)[:200]); continue
                if t < 0: continue
                b = base64.b64decode(x.sw.evaluate(GETB, r['ref'])); row = {'what': n, 'build': v, 'trial': t, 'ms': round(r['ms'], 1), 'bytes': len(b)}
                if t == 0:
                    if b[:4] == b'GIF8': row['error'] = 'stayed a GIF'
                    else:
                        i = ffprobe(b, '.mp4'); k = {s['codec_type']: s for s in i['streams']}; q = k['video']; row.update(w=q['width'], h=q['height'], pix=q['pix_fmt'], range=q.get('color_range'), frames=int(q['nb_read_frames']), dur=float(i['format']['duration']), sound=k.get('audio', {}).get('codec_name', ''), decodes=decodes(b, '.mp4'))
                        with tempfile.NamedTemporaryFile(suffix='.mp4') as g:
                            g.write(b); g.flush(); e = subprocess.run(['ffmpeg', '-i', g.name, '-i', str(media(f)), '-lavfi', '[1]fps=30,format=yuv420p,split[s][r];[0]fps=30[a];[a][s]scale2ref=flags=bicubic[b][c];[c]nullsink;[b]setsar=1,format=yuv420p[d];[r]setsar=1[r2];[d][r2]ssim', '-f', 'null', '-'], capture_output=True, text=True).stderr; m = _re.search(r'All:([\d.]+)', e); row['ssim'] = float(m[1]) if m else None
                        if 'sound' in n: row['step_ms'], row['flashes'], row['beeps'] = (lambda s: (round(s[0] * 1000, 1), s[1], s[2]))(step(b))
                add(**row)
            if t < 0: continue
    s = step(media('b3-sync.mp4').read_bytes()); data['source step ms'] = round(s[0] * 1000, 1); save()
if part == 'paste':
    PAGE = '<form id=f><div id=c contenteditable=true role=textbox aria-label=Message style="border:1px solid;min-height:40px;width:300px">x</div><input type=file id=att multiple></form><script>window.hits=[];document.addEventListener("change",e=>hits.push([...e.target.files].map(f=>f.size)),true)</script>'
    TELL = "async ([id, m]) => { const t = performance.now(), r = await chrome.tabs.sendMessage(id, m, {frameId: 0}).catch(e => ({error: String(e)})); return {ms: performance.now() - t, r} }"
    with serve() as url:
        for t, v in rounds():
            with browser(builds[v]) as x:
                x.sw.evaluate("chrome.storage.local.set({warnResend: false, fitRules: '127.0.0.1 2'})")
                for n, f in (('fits already (0.4 MB)', 'video.mp4'), ('made to fit 2 MB', 'b3-hd.mp4')):
                    put(x, 'p', f); q = x.html(url, PAGE, 'Chat'); q.wait_for_timeout(300); q.click('#c'); r = x.sw.evaluate(TELL, [x.tab_id(q), {'type': 'paste', 'mode': 'paste', 'fromPopup': True, 'id': 'p'}]); h = q.evaluate('hits'); q.close()
                    if t >= 0: add(what=n, build=v, trial=t, ms=round(r['ms'], 1), files=h, ok=bool(h and h[0] and h[0][0] <= 2e6), detail=str(r['r'])[:200])
if part == 'flow':
    for t, v in rounds():
        with browser(builds[v]) as x:
            p = x.page('popup.html?panel=1'); put(x, 'warm', fn('still, small move')); p.evaluate(JOB, gif(v, 'w', 'warm', 4)); put(x, 'a', 'loop.mp4', key='https://a.example/1|v')
            if t < 0: continue
            again = lambda j: {'type': 'makeGif', 'job': j, 'id': 'a', 'opts': {'quality': 'std'}, 'whole': True} if v[0] == '4' else {'type': 'variant', 'job': j, 'id': 'a', 'form': 'gif'}
            count = lambda: len([c for c in x.sw.evaluate("ClipDB.allMeta()") if c.get('mime') == 'image/gif' and not c.get('deletedAt')]); had = count()
            r1 = p.evaluate(JOB, again('r1')); r2 = p.evaluate(JOB, again('r2')); n = count() - had
            add(what='same GIF asked twice', build=v, trial=t, ms=round(r1['ms'], 1), second=round(r2['ms'], 1), reused=bool(r2.get('existing')), gifs=n)
            put(x, 'big', fn('long, 20 s')); c = p.evaluate(STOP, gif(v, 'c%d' % t, 'big', 20)); add(what='cancel', build=v, trial=t, ms=c['ms'], ok=c.get('ok'))
            time.sleep(.5); left = [k for k in x.sw.evaluate("ClipDB.workKeys()") if not k.startswith('view:')]; data.setdefault('left after cancel', {}).setdefault(v, []).append(len(left))
            for i in range(5): put(x, 'q%d' % i, 'loop.mp4')
            r = p.evaluate("([jobs, src]) => { const run = eval('(' + src + ')'), t = performance.now(); return Promise.all(jobs.map(run)).then(l => ({ms: performance.now() - t, ok: l.filter(x => x.ok !== false).length})) }".replace("eval('(' + src + ')')", JOB), [[gif(v, 'five%d' % i, 'q%d' % i, 3) for i in range(5)], '']); add(what='five GIFs at once', build=v, trial=t, ms=round(r['ms'], 1), ok=r['ok'])
if part == 'memory':
    for t, v in rounds():
        with browser(builds[v]) as x:
            p = x.page('popup.html?panel=1'); clips = ['loop.mp4', 'video2.mp4', 'loop2.mp4', 'video.mp4', 'loop3.mp4']
            for i, f in enumerate(clips): put(x, 'c%d' % i, f)
            time.sleep(2); every = tree(os.getpid()); me = [k for k in every if Path(f'/proc/{k}').exists() and b'--type=' in Path(f'/proc/{k}/cmdline').read_bytes()]; before = pss(me); peak, on = [before], [True]
            def watch():
                while on[0]: peak[0] = max(peak[0], pss([k for k in tree(os.getpid()) if b'--type=' in (Path(f'/proc/{k}/cmdline').read_bytes() if Path(f'/proc/{k}').exists() else b'')])); time.sleep(.05)
            w = Thread(target=watch); w.start(); t0 = time.time(); good = 0
            for i in range(20): r = p.evaluate(JOB, gif(v, 'm%d' % i, 'c%d' % (i % 5), 3)); good += r.get('ok') is not False
            ms = (time.time() - t0) * 1000; on[0] = False; w.join(); time.sleep(8); now = lambda: pss([k for k in tree(os.getpid()) if b'--type=' in Path(f'/proc/{k}/cmdline').read_bytes()]); after = now(); time.sleep(92); late = now(); s = x.ctx.new_cdp_session(p); s.send('HeapProfiler.collectGarbage')
            add(what='20 GIFs one after the other', build=v, trial=t, before=round(before, 1), peak=round(peak[0], 1), after=round(after, 1), late=round(late, 1), ms=round(ms), good=good, heap=round(s.send('Runtime.getHeapUsage')['usedSize'] / 1e6, 2))
if part == 'idle':
    for t, v in rounds():
        with browser(builds[v]) as x:
            for i in range(12): put(x, 'i%d' % i, 'loop.mp4')
            p = x.page('popup.html?panel=1', (400, 700)); time.sleep(12); a = cpu(tree(os.getpid())); time.sleep(20); b = cpu(tree(os.getpid())); add(what='panel open, nothing happening', build=v, trial=t, cpu_ms_per_s=round((b - a) / 20 * 1000, 2))
if part == 'pages':                                # MP4, GIF, MP4, GIF of one loop on a page: what is fetched, what is stored
    with serve() as url:
        for t, v in rounds():
            with browser(builds[v]) as x:
                q = x.html(url, '<video id=l src="/loop.mp4?x=%d" muted loop autoplay playsinline style="width:480px;height:270px"></video>' % (t + 5), 'Loop'); q.wait_for_timeout(700); since = len(Handler.log); t0 = time.time(); steps = []
                for form in ('MP4', 'GIF', 'MP4', 'GIF'):
                    if v[0] == '4': x.sw.evaluate("f => chrome.storage.local.set({gifFmt: f})", form.lower()); q.wait_for_timeout(200)
                    a = time.time(); q.mouse.move(5, 500); q.wait_for_timeout(120); q.mouse.move(240, 150); q.wait_for_timeout(300)
                    if v[0] == '4': x.click(q, lambda e: e['tag'] == 'button' and 'btn' in e['cls'])
                    else: x.click(q, lambda e: e['tag'] == 'button' and 'btn' in e['cls'] and (e['text'].endswith('GIF') if form == 'GIF' else e['text'].endswith(('MP4', 'Video'))))      # 5.0.0 called this one Video
                    q.wait_for_timeout(500); x.wait(lambda: not any(e['cls'] == 'job' for e in x.shadow(q)), 60, 'job'); q.wait_for_timeout(300); steps.append(round(time.time() - a, 2))
                l = ledger('loop.mp4', since); k = [('gif' if x.bytes_of(c['id'])[:4] == b'GIF8' else 'mp4') for c in x.clips()]
                if t >= 0: add(what='MP4, GIF, MP4, GIF on a page', build=v, trial=t, copies=l['copies'], bytes=l['bytes'], stored=sorted(k), steps=steps)
save()
