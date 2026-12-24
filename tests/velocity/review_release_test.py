"""Regression tests for review 5 (tests and release). R5-T1 are the 14 deliberate faults no earlier test noticed; R5-R1…R5 are defects of the app.
usage: review_release_test.py [app] [pictures|private|labels|swap|records|backup|all]"""
import base64, io, re, sys, zipfile
from harness import *
app = sys.argv[1] if len(sys.argv) > 1 else 'extension'; part = sys.argv[2] if len(sys.argv) > 2 else 'all'; out = []
def ok(name, cond, info=''): out.append((name, bool(cond))); print('PASS' if cond else 'FAIL', name, '' if cond else str(info)[:700], flush=True)
V4 = ROOT / 'previous/4.0.0'; V5 = ROOT / 'previous/5.0.0'; version = lambda b: json.loads((Path(b) / 'manifest.json').read_text())['version']
src = (Path(__file__).parent / 'engine_test.py').read_text(); RUN = src[src.index('RUN = """') + 9:]; RUN = RUN[:RUN.index('"""')]
# brightness steps up every second and so does the loudness; the right half is lighter than the left
RECIPES['count.mp4'] = lambda o: ff('-f', 'lavfi', '-i', "color=black:s=320x180:r=30,geq=lum='16+50*floor(T)+(gt(X,160))*20':cb=128:cr=128", '-f', 'lavfi', '-i', "aevalsrc='0.1*(1+floor(t)*2)*sin(2*PI*440*t)':s=48000", '-t', 4, '-c:v', 'libx264', '-crf', 12, '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-movflags', '+faststart', o)
PUT = "async ([id, b, mime, more]) => { const t = atob(b), u = new Uint8Array(t.length); for (let i = 0; i < t.length; i++) u[i] = t.charCodeAt(i); const f = new Blob([u], {type: mime}); await ClipDB.put(Object.assign({id, kind: /gif/.test(mime) ? 'gif' : 'video', mime, size: f.size, info: '', created: Date.now(), name: 'Clip ' + id, thumb: '', src: '', key: '', fav: false, expires: Date.now() + 7200000, probed: 9}, more), f) }"
b64 = lambda n: base64.b64encode(media(n).read_bytes()).decode()
def put(x, id, file, mime='video/mp4', **m): x.sw.evaluate(PUT, [id, b64(file), mime, m])
def kinds(d):
    with tempfile.NamedTemporaryFile(suffix='.mp4') as f: f.write(d); f.flush(); return subprocess.run(['ffprobe', '-v', 'error', '-show_entries', 'stream=codec_type', '-of', 'csv=p=0', f.name], capture_output=True, text=True).stdout.split()
def levels(d, kind):
    """brightness of the left and right half and the loudness (RMS), four times a second"""
    import numpy as np
    with tempfile.NamedTemporaryFile(suffix=kind) as f:
        f.write(d); f.flush(); b = subprocess.run(['ffmpeg', '-v', 'error', '-i', f.name, '-vf', 'fps=4,scale=2:1:flags=area,format=gray', '-f', 'rawvideo', '-'], capture_output=True).stdout; a = np.frombuffer(b, np.uint8).reshape(-1, 2).astype(int)
        q = np.frombuffer(subprocess.run(['ffmpeg', '-v', 'error', '-i', f.name, '-vn', '-ac', '1', '-ar', '4000', '-f', 'f32le', '-'], capture_output=True).stdout, np.float32); n = json.loads(subprocess.run(['ffprobe', '-v', 'error', '-count_frames', '-select_streams', 'v', '-show_entries', 'stream=nb_read_frames,avg_frame_rate', '-of', 'json', f.name], capture_output=True, text=True).stdout)['streams'][0]
        return a[:, 0].tolist(), a[:, 1].tolist(), [float(np.sqrt((q[i:i + 1000] ** 2).mean())) for i in range(0, len(q) - 900, 1000)], int(n['nb_read_frames'])
@contextmanager
def run(pw, home, build, heal=True):
    ext = home / 'ext'; shutil.rmtree(ext, ignore_errors=True); shutil.copytree(build, ext, copy_function=shutil.copyfile); want = version(build)
    ctx = pw.chromium.launch_persistent_context(str(home / 'profile'), channel='chromium', headless=True, args=[f'--disable-extensions-except={ext}', f'--load-extension={ext}']); x = Ext(ctx, ext); x.ID = x.base.split('/')[2]
    def who():
        o = []
        for w in reversed(ctx.service_workers):
            try: v = w.evaluate("typeof BUILD === 'undefined' ? (typeof makeVariant === 'function' ? '5' : '4.0.0') : BUILD"); o.append(v); x.sw = w if v == want else x.sw
            except Exception: pass
        return o
    x.who = who; x.want = want
    try:
        q = ctx.new_page(); q.goto('chrome://extensions/'); q.evaluate("chrome.developerPrivate.updateProfileConfiguration({inDeveloperMode: true})")
        if heal and want not in who():
            if want.startswith('5'): p = ctx.new_page(); p.goto(x.base + 'popup.html'); time.sleep(2.5)
            else: q.evaluate("id => chrome.developerPrivate.reload(id, {failQuietly: true})", x.ID); time.sleep(1.5)
            p = ctx.new_page(); p.goto(x.base + 'popup.html'); x.wait(lambda: want in who(), 20, 'the background script of ' + want); p.close()
        q.close(); yield x
    finally: ctx.close()
migrated = lambda x: x.wait(lambda: (x.sw.evaluate("chrome.storage.local.get('rcMigration')").get('rcMigration') or {}).get('state') == 'done', 15, 'the upgrade')
@contextmanager
def profile():
    with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as tmp, sync_playwright() as pw: home = Path(tmp) / 'a'; home.mkdir(); yield pw, home

if part in ('pictures', 'all'):
    media('count.mp4'); G = {'side': 320, 'fps': 15, 'colors': 255, 'maxSec': 60, 'maxBytes': 5e7, 'loop': 0}
    with serve() as url, browser(app) as x:
        p = x.page('downloads.html'); own = levels(media('count.mp4').read_bytes(), '.mp4')[2]
        def make(**op): r = p.evaluate(RUN, [url + '/count.mp4', op]); d = base64.b64decode(r.pop('data', '') or ''); assert d, r; return levels(d, '.gif' if op['to'] == 'gif' else '.mp4')
        sec = lambda a, k: a[k * 4 + 1]; up = lambda a: all(b - c > 25 for b, c in zip(a[1:], a))
        L, R, S, n = make(to='mp4', fx={'speed': 1, 'crop': {'x': .5, 'y': 0, 'w': .5, 'h': 1}}); ok('R5-T1 cropping to the right half shows the right half', all(abs(sec(L, k) - (16 + 50 * k + 20 - 16) * 255 / 219) < 9 for k in range(4)), (L, R))
        for to in ('mp4', 'gif'):
            o = dict(to=to, start=2, end=4); o.update(recipe=G) if to == 'gif' else None; L, R, S, n = make(**o); ok('R5-T1 cutting second 2 to 4 gives exactly that part (%s)' % to, abs(sec(L, 0) - 100 * 255 / 219) < 9 and abs(sec(L, 1) - 150 * 255 / 219) < 9, L)
            if to == 'mp4': ok('… with its own sound', all(abs(S[i] - own[8 + i]) < .02 for i in range(8)), (S, own))
        L, R, S, n = make(to='mp4', fx={'reverse': True}); a = [sec(L, k) for k in range(4)]; ok('R5-T1 Reverse plays the pictures backwards', up(a[::-1]), a); ok('R5-T1 … and the sound, at its full loudness', all(abs(S[i] - own[15 - i]) < .03 for i in range(16)), (S, own)); ok('R5-T1 an edited MP4 keeps its 30 pictures per second', 118 <= n <= 122, n)
        L, R, S, n = make(to='mp4', fx={'boomerang': True}); ok('R5-T1 Boomerang goes there and back, with sound', L[1] < 20 and L[13] > 160 and L[17] > 160 and L[-2] < 20 and all(abs(S[i] - own[i]) < .03 for i in range(15)) and abs(S[17] - own[13]) < .04 and .05 < S[-3] < .1, (L, S))
        L, R, S, n = make(to='gif', recipe=G); ok('R5-T1 a GIF begins with the first picture and stays in step', [abs(L[i] - (i // 4) * 50 * 255 / 219) < 12 for i in range(15) if i % 4 != 3 and i % 4 != 0].count(False) == 0 and L[3] < 20, L)
if part in ('private', 'all'):
    with browser(app) as x:
        put(x, 'n1', 'video.mp4', name='Normal'); put(x, 'n2', 'loop.mp4', name='Normal 2')
        r = x.sw.evaluate("async () => { const c = await ClipDB.getMeta('n1'), r = await pasteVariant(c, 'loop', 0, false, ''); return r.id }"); d = base64.b64decode(x.sw.evaluate("async id => { const b = await ClipDB.getData(id), u = new Uint8Array(await b.arrayBuffer()); let s = ''; for (let i = 0; i < u.length; i += 32768) s += String.fromCharCode(...u.subarray(i, i + 32768)); return btoa(s) }", r))
        ok('R5-T1 "Silent loop" is pasted without sound', kinds(d) == ['video'], kinds(d))
        x.sw.evaluate("batchStart({ids: ['n2', 'n1'], form: 'gif', preset: 'lightning'}, false)"); x.wait(lambda: x.sw.evaluate("!batch || batch.items.every(i => !/wait|run/.test(i.state))"), 60, 'the batch'); c = x.clips(); b = x.sw.evaluate('batch ? batch.items : []')
        ok('R5-T1 a GIF batch gives each clip a GIF file', all(sum(k['mime'] == 'image/gif' for k in c if k.get('parent') == i) == 1 for i in ('n1', 'n2')) and all(i['state'] == 'done' for i in b), [(k['id'], k.get('parent'), k['mime']) for k in c])
        put(x, 's1', 'loop.mp4', name='Secret name', key='https://secret.example/1|v', incog=True); r = x.sw.evaluate("variantNow({id:'s1', form:'gif', preset:'lightning'}, {priv:true})"); x.sw.evaluate("() => { refresh(); bumpRev() }"); time.sleep(1.2); s = x.sw.evaluate("chrome.storage.local.get(null)"); priv = {k: v for k, v in s.items() if 'riv' in k}; rest = json.dumps({k: v for k, v in s.items() if k not in priv})
        ok('R5-T1 a private clip leaves no name and no address in anything a normal window or page reads', 'Secret' not in rest and 'secret.example' not in rest, [r, rest[max(0, rest.find('ecret') - 80):][:200]]); ok('… its address is only in the private list', 'secret.example' in json.dumps(priv), priv)
        x.sw.evaluate("async () => { for (const [id, more] of [['s1', {fav: true, expires: null}], ['n1', {fav: true, expires: null}]]) { const c = await ClipDB.getMeta(id); await ClipDB.putMeta(Object.assign(c, more)); } }"); q = x.page('pack.html'); q.wait_for_timeout(600); t = q.inner_text('#expInfo')
        with q.expect_download(timeout=30000) as d: q.click('#exp')
        raw = Path(d.value.path()).read_bytes(); names = zipfile.ZipFile(io.BytesIO(raw)); every = b''.join(names.read(n) for n in names.namelist() if n.endswith('.json')); ok('a private favourite is not in the pack of favourites', '1 favourite' in t and b'Normal' in every and b'Secret' not in every and b's1' not in every, [t, every[:300]])
        q.goto(x.base + 'pack.html?ids=s1'); q.wait_for_timeout(500); ok('… nor in a pack asked for by its id from a normal window', q.is_disabled('#exp') and 'gone' in q.inner_text('#expInfo'), q.inner_text('#expInfo')); q.close()
        s = json.dumps(x.sw.evaluate("async () => { await purgePrivate(); return chrome.storage.local.get(null) }")); ok('R5-T1 after the private window closes the private list is empty too', 'ecret' not in s and not any(k.get('incog') for k in x.clips()), s[s.find('ecret') - 60:][:200])
LAB = {'fav': True, 'expires': None}
if part in ('labels', 'all'):
    with profile() as (pw, home):
        with run(pw, home, V4) as x:
            now = int(time.time() * 1000); K = 'https://a.example/%s|v'
            for q, vm, gm in (('a', {}, LAB), ('b', LAB, dict(LAB, name='Best reaction', tags='funny, Cat', collection='Cats')), ('c', dict(tags='sea'), dict(tags='Sea, boat', name='Boats')), ('d', dict(LAB, collection='Dogs'), dict(LAB, collection='Cats')), ('e', {}, {})):
                put(x, q + 'v', 'loop.mp4', **dict(dict(name='Page ' + q, key=K % q, created=now - 9000), **vm)); put(x, q + 'g', 'anim.gif', 'image/gif', **dict(dict(name='Page ' + q, key=K % q + '#gif', created=now - 4000), **gm))
        with run(pw, home, app) as x:
            migrated(x); c = {k['id']: k for k in x.clips()}; p = x.page('popup.html?panel=1', (400, 760)); p.wait_for_selector('.card'); p.wait_for_timeout(500)
            cards = lambda: p.evaluate("[...document.querySelectorAll('#list .card')].map(e => e.dataset.id).sort()"); ok('R5-R1 one saved and one unsaved file of a post: one clip, one card, saved', c['ag'].get('parent') == 'av' and c['av']['fav'] and c['av']['expires'] is None and [i for i in cards() if i[0] == 'a'] == ['av'], [cards(), c['av']])
            find = lambda w: (p.locator('#q').fill(w), p.wait_for_timeout(250), cards())[2]; r = [find(w) for w in ('reaction', 'funny', 'cats', 'boats')]; ok('R5-R3 the name, tags and collection of the GIF still find it', all('bv' in k for k in r[:3]) and r[3] == ['cv'], r); p.locator('#q').fill(''); p.wait_for_timeout(200)
            ok('R5-R3 tags are joined once', c['cv']['tags'].lower() == 'sea, boat', c['cv']['tags']); ok('R5-R3 filed in two collections: they stay two clips', not c['dg'].get('parent') and {'dv', 'dg'} <= set(cards()), cards()); ok('nothing else changed', not c['ev'].get('fav') and c['ev']['expires'], c['ev'])
            p.locator('.card[data-id=bv] [data-act=forms]').click(); p.wait_for_timeout(200); ok('R5-R3 the list of files names the GIF', 'Best reaction' in p.inner_text('.menu.wide'), p.inner_text('.menu.wide')); p.keyboard.press('Escape'); p.close()
            r = x.sw.evaluate("removeVariant('bv', false)"); g = next(k for k in x.clips() if k['id'] == 'bg'); ok('R5-R3 removing the MP4 leaves the GIF its own name', g['name'] == 'Best reaction' and not g.get('parent'), g)
            r = x.sw.evaluate("LIBRARY_OPS.upgrade({op: 'undo'})"); c = {k['id']: k for k in x.clips()}; ok('undoing the upgrade gives every file its own labels back', r['ok'] and not c['ag'].get('parent') and not c['av']['fav'] and c['av']['expires'] and c['cv']['tags'] == 'sea' and c['ag']['fav'], [c['av'], c['cv']])
    with profile() as (pw, home):                    # grouped by 5.0.0, which left the labels behind; then back on 4.0.0 for a while
        with run(pw, home, V4) as x:
            for q in 'ab': put(x, q + 'v', 'loop.mp4', key='https://a.example/%s|v' % q, name='Page', created=1e12); put(x, q + 'g', 'anim.gif', 'image/gif', key='https://a.example/%s|v#gif' % q, name='Best', tags='funny', **(LAB if q == 'a' else {}))
        with run(pw, home, V5) as x: migrated(x); c = {k['id']: k for k in x.clips()}; before = (c['ag'].get('parent'), c['av']['fav'], c['bv'].get('tags'))
        with run(pw, home, app) as x: x.wait(lambda: x.sw.evaluate("chrome.storage.local.get('rcMigration').then(r => r.rcMigration.carried)"), 15, 'the labels'); c = {k['id']: k for k in x.clips()}; ok('R5-R1/R3 a library grouped by 5.0.0 is put right too', before[0] == 'av' and not before[1] and c['av']['fav'] and c['bv']['tags'] == 'funny', [before, c['av'], c['bv']])
        with run(pw, home, V4) as x: put(x, 'zv', 'loop.mp4', key='https://a.example/z|v'); put(x, 'zg', 'anim.gif', 'image/gif', key='https://a.example/z|v#gif')
        with run(pw, home, app) as x: x.wait(lambda: next(k for k in x.clips() if k['id'] == 'zg').get('parent') == 'zv' or None, 10, 'the new pair'); ok('R5-R4 files saved while 4.0.0 was back are grouped as well', True)
if part in ('swap', 'all'):
    for old in ((V4, '4.0.0'), (V5, '5')):
        with profile() as (pw, home):
            with run(pw, home, old[0]) as x: x.sw.evaluate("v => chrome.storage.local.set({healed: {v, at: Date.now()}})", version(app)); time.sleep(.6)
            with run(pw, home, app, heal=False) as x:
                first = x.who(); n = 0
                while version(app) not in x.who() and n < 4: n += 1; p = x.ctx.new_page(); p.goto(x.base + 'popup.html'); time.sleep(3.2)
                ok('R5-R2 the browser ended between the note and the restart (%s): the next openings still start the new script' % old[1], version(app) in x.who(), [first, n])
if part in ('records', 'all'):
    KEYS = {'gifQ': 'high', 'recMax': 90, 'ttlMin': 720, 'smartPrep': True, 'noMeta': False}
    with profile() as (pw, home):
        full = dict(thumb='data:image/jpeg;base64,/9j/4AAQ', src='https://a.example/p/1', info='H.264 + AAC', sent=[{'k': 'chat', 'at': 5}], sentN=3, sentLast=5, sentTo='Telegram', dur=3, w=480, h=270, site='a.example', note='x')
        with run(pw, home, V4) as x:
            put(x, 'v', 'loop.mp4', key='https://a.example/1|v', **full); put(x, 'g', 'anim.gif', 'image/gif', key='https://a.example/1|v#gif', **dict(full, src='https://a.example/p/1b', sentN=1)); put(x, 'o', 'video.mp4', key='https://a.example/2|v', **full)
            x.sw.evaluate("o => chrome.storage.local.set(o)", dict(KEYS, basket=['v', 'o'])); time.sleep(.8); a = {k['id']: k for k in x.clips()}; s4 = x.sw.evaluate("chrome.storage.local.get(null)")
        with run(pw, home, app) as x:
            migrated(x); b = {k['id']: k for k in x.clips()}; d = {i: {f: (a[i].get(f), b[i].get(f)) for f in set(a[i]) | set(b[i]) if a[i].get(f) != b[i].get(f)} for i in a}; added = {'parent'}
            ok('R5-T1 4.0.0 → this version: every field of every clip is the same', all(set(k) <= added for k in d.values()), d); s = x.sw.evaluate("chrome.storage.local.get(null)"); ok('R5-T1 … and every stored value', all(s.get(k) == v for k, v in s4.items() if k in KEYS or k == 'basket'), {k: (v, s.get(k)) for k, v in s4.items() if s.get(k) != v})
            x.sw.evaluate("variantNow({id: 'v', form: 'gif', preset: 'lightning'}, {priv: false})"); time.sleep(.3); h = x.sw.evaluate("chrome.storage.local.get(['convHist', 'basket', 'gifQ', 'recMax', 'pasteHosts'])")
            x.sw.evaluate("chrome.storage.local.set({pasteHosts: {'a.example': 1}})"); time.sleep(.8)
        with run(pw, home, app) as x: time.sleep(1.2); k = x.sw.evaluate("chrome.storage.local.get(['convHist', 'basket', 'gifQ', 'recMax', 'pasteHosts'])"); ok('R5-T1 a restart keeps history, queue, sites and settings', h.get('convHist') and k['convHist'] == h['convHist'] and k['basket'] == ['v', 'o'] and k['gifQ'] == 'high' and k['recMax'] == 90 and k.get('pasteHosts') == {'a.example': 1}, [h, k])
if part in ('backup', 'all'):
    with browser(app) as x:
        x.sw.evaluate("chrome.storage.local.set({downloadPattern: '{title}-{date}', collections: ['Trips', 'Empty one'], ttlMin: 720})"); p = x.page('options.html#system', (1100, 900)); p.wait_for_timeout(400)
        with p.expect_download() as d: p.evaluate("document.querySelector('#exp').click()")
        raw = Path(d.value.path()).read_bytes(); j = json.loads(raw)['values']; ok('R5-R5 the settings file has the file name template and your collections', j.get('downloadPattern') == '{title}-{date}' and sorted(j.get('collections') or []) == ['Empty one', 'Trips'], j)
        x.sw.evaluate("chrome.storage.local.set({downloadPattern: '{title}', collections: ['Mine'], ttlMin: 60})"); p.reload(); p.wait_for_timeout(400); p.set_input_files('#file', {'name': 's.json', 'mimeType': 'application/json', 'buffer': raw}); p.wait_for_timeout(300); p.click('#impGo'); p.wait_for_timeout(400)
        s = x.sw.evaluate("chrome.storage.local.get(['downloadPattern', 'collections', 'ttlMin'])"); ok('R5-R5 restoring brings them back and removes none of yours', s == {'downloadPattern': '{title}-{date}', 'collections': ['Empty one', 'Mine', 'Trips'], 'ttlMin': 720}, s)
        p.on('dialog', lambda d: d.accept()); p.evaluate("document.querySelector('#reset').click()"); p.wait_for_timeout(400); s = x.sw.evaluate("chrome.storage.local.get(['downloadPattern', 'collections'])"); ok('resetting the settings keeps your collections', s == {'downloadPattern': '{title}', 'collections': ['Empty one', 'Mine', 'Trips']}, s)
bad = [n for n, c in out if not c]; print('FAIL %d: %s' % (len(bad), bad) if bad else 'PASS %d checks' % len(out)); sys.exit(bool(bad))
