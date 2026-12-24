"""5.0.0 -> 5.0.1 -> 5.0.0 -> 5.0.1 in one real profile, and 4.0.0 -> 5.0.1 killed or restarted in the middle.
usage: upgrade_test.py [app] [path|cut|all]   path: the 5.0.0 round trip · cut: interrupted upgrades from 4.0.0"""
import sys, base64, hashlib, signal
from harness import *
app = Path(sys.argv[1] if len(sys.argv) > 1 else 'extension').resolve(); part = sys.argv[2] if len(sys.argv) > 2 else 'all'; V4, V5 = ROOT / 'previous/4.0.0', ROOT / 'previous/5.0.0'; out = []
def ok(n, c, i=''): out.append((n, bool(c))); print('PASS' if c else 'FAIL', n, i, flush=True)
PUT = "async ([id, b64s, mime, extra]) => { const t = atob(b64s), u = new Uint8Array(t.length); for (let i = 0; i < t.length; i++) u[i] = t.charCodeAt(i); const b = new Blob([u], {type: mime}); await ClipDB.put(Object.assign({id, kind: /gif/.test(mime)?'gif':'video', mime, size: b.size, info:'', created: Date.now(), name:id, thumb:'', src:'', key:'', expires: Date.now()+7200000, probed: 9}, extra), b) }"
RAW = "async id => { const b = await ClipDB.getData(id), u = new Uint8Array(await b.arrayBuffer()); let s = ''; for (let i = 0; i < u.length; i += 32768) s += String.fromCharCode(...u.subarray(i, i + 32768)); return btoa(s) }"
Ext.bytes_of = lambda self, i: base64.b64decode(self.sw.evaluate(RAW, i))
KEEP = ('name', 'tags', 'collection', 'fav', 'expires', 'size', 'parent', 'last', 'vk', 'edit', 'note', 'key', 'deletedAt', 'created', 'mime', 'w', 'h')
def digest(x, skip=()): return {c['id']: [c.get(k) for k in KEEP if k not in skip] + [hashlib.sha256(x.bytes_of(c['id'])).hexdigest()] for c in x.clips() + x.sw.evaluate("async () => (await ClipDB.allMeta()).filter(c => c.deletedAt)")}
version = lambda b: json.loads((b / 'manifest.json').read_text())['version']
@contextmanager
def run(pw, home, build, wait=True):
    ext = home / 'ext'; shutil.rmtree(ext, ignore_errors=True); shutil.copytree(build, ext); want = version(build)
    ctx = pw.chromium.launch_persistent_context(str(home / 'profile'), channel='chromium', headless=True, color_scheme='dark', accept_downloads=True, args=[f'--disable-extensions-except={ext}', f'--load-extension={ext}'])
    try:
        x = Ext(ctx, ext); ID = x.base.split('/')[2]; x.pw = ctx
        def fresh():                                # the version of the running script, not of the folder
            for w in reversed(ctx.service_workers):
                try:
                    if w.evaluate("typeof BUILD === 'undefined' ? (typeof makeVariant === 'function' ? '5' : '4.0.0') : BUILD") == want: x.sw = w; return True
                except Exception: pass
        if wait:
            q = ctx.new_page(); q.goto('chrome://extensions/'); q.evaluate("chrome.developerPrivate.updateProfileConfiguration({inDeveloperMode: true})"); q.close(); x.stale = not fresh()
            if x.stale and want == '5.0.1': p = ctx.new_page(); p.goto(x.base + 'popup.html'); time.sleep(2.5)          # just opening it has to be enough
            elif x.stale: q = ctx.new_page(); q.goto('chrome://extensions/'); q.evaluate("id => chrome.developerPrivate.reload(id, {failQuietly: true})", ID); time.sleep(1.5); q.close()
            if x.stale: p = ctx.new_page(); p.goto(x.base + 'popup.html'); x.wait(fresh, 20, 'the background script of ' + want); p.close()
        yield x
    finally:
        try: ctx.close()
        except Exception: pass
SETTINGS = {'ttlMin': 720, 'theme': 'aurora', 'accent': '#33cc99', 'dockEnabled': True, 'fitRules': 'chat.example 7', 'downloadPattern': '{title}-{date}-{seq}', 'slots': 40, 'ctrlStyle': 'compact', 'defForm': 'both', 'siteForms': 'a.example gif', 'gifPreset': 'high', 'gifTargetMB': 6, 'gifLoop': 3,
            'gifCustom': {'side': 640, 'fps': 20, 'colors': 128, 'dither': False}, 'keepSource': False, 'keepSourceMB': 60, 'privacy': True, 'noMeta': False, 'pasteForm': 'gif', 'pasteForms': 'b.example mp4', 'trashKeep': 240, 'convHistory': True, 'workMode': 'eco', 'btnOpacity': 80, 'btnSites': {'a.example': {'fx': .5, 'fy': .2}},
            'formKeys': {'capture-gif': 'Alt+J'}, 'dlGlobal': 3, 'dlHost': 1, 'dlRetries': 5, 'hookOff': 'x.example', 'wipeOnClose': False, 'collections': ['Trips', 'Empty one'], 'afterPaste': 'keep'}
with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as tmp, sync_playwright() as pw:
    v, v2, l, g = (media(n).read_bytes() for n in ('video.mp4', 'video2.mp4', 'loop.mp4', 'anim.gif'))
    if part in ('path', 'all'):
        home = Path(tmp) / 'a'; home.mkdir()
        with run(pw, home, V5) as x:
            now = int(time.time() * 1000); put = lambda id, raw, mime, **e: x.sw.evaluate(PUT, [id, base64.b64encode(raw).decode(), mime, e])
            put('fav1', v, 'video/mp4', name='Harbour ☀ ঢেউ', key='https://a.example/p/1|v', fav=True, expires=None, tags='boats, sun', collection='Trips', note='for the talk', last='fav1g'); put('fav1g', g, 'image/gif', name='Harbour ☀ ঢেউ', parent='fav1', vk='gif:balanced', fav=True, expires=None)
            put('plain1', v2, 'video/mp4', name='Fractal', key='https://a.example/p/2|v'); put('bin1', l, 'video/mp4', name='Gone', deletedAt=now, trashUntil=now + 9e6)
            x.sw.evaluate("s => chrome.storage.local.set(s)", SETTINGS); r = x.sw.evaluate("async () => { const r = await new Promise(ok => { makeVariant({job:'j1',id:'plain1',form:'gif',preset:'lightning'}, {priv:false,resolve:ok}).then(r => { if (!r.ok||r.existing) ok(r) }) }); return r.ok }")
            x.wait(lambda: len(x.clips()) == 4, 20, 'four files'); time.sleep(1); before, hist = digest(x), x.sw.evaluate("chrome.storage.local.get(null)")
        with run(pw, home, app) as x:
            ok('5.0.0 folder replaced while its script lives on: opening Reel Catcher starts the new one', x.stale and x.sw.evaluate("BUILD") == '5.0.1', x.stale); time.sleep(1.5); after, s = digest(x), x.sw.evaluate("chrome.storage.local.get(null)")
            ok('every file, format, favourite, tag, collection, note, expiry and the deleted clip kept', before == after, [k for k in before if before[k] != after.get(k)]); ok('all %d settings kept exactly' % len(SETTINGS), all(s.get(k) == w for k, w in SETTINGS.items()), [k for k, w in SETTINGS.items() if s.get(k) != w])
            lost = [k for k in hist if k not in s and k not in ('healed',)]; ok('nothing else the old version had stored disappeared', not lost, lost); ok('no new kinds of data in the library', x.sw.evaluate("new Promise(r => { const q = indexedDB.open('vcp'); q.onsuccess = () => { r([q.result.version, ...q.result.objectStoreNames]); q.result.close() } })") == [3, 'data', 'meta', 'work'])
            p = x.page('options.html', (1200, 900)); p.wait_for_timeout(900); ok('Settings shows them', p.evaluate("[document.querySelector('#theme').value, document.querySelector('#ctrlStyle').value]") == ['aurora', 'compact']); p.close()
            p = x.page('popup.html?panel=1', (400, 700)); x.wait(lambda: p.locator('.card').count() == 2, 10, 'two cards'); ok('two clips shown, privacy still hides the names', 'Harbour' not in p.locator('#list').inner_text(), p.locator('.card').count()); p.close(); x.sw.evaluate("chrome.storage.local.set({privacy:false})")
            r = x.sw.evaluate("async () => { const r = await new Promise(ok => { makeVariant({job:'j2',id:'fav1',form:'gif',preset:'ultra'}, {priv:false,resolve:ok}).then(r => { if (!r.ok||r.existing) ok(r) }) }); return r.ok }"); x.wait(lambda: len(x.clips()) == 5, 40, 'a fifth file'); time.sleep(1); five = digest(x); ok('new GIF made after the update, old files untouched', r and all(five[k] == before[k] or k == 'fav1' for k in before))
        with run(pw, home, V5) as x:
            back = digest(x); ok('rolled back to 5.0.0: every file is there, the new one too', x.sw.evaluate("BUILD") == '5.0.0' and back == five, [k for k in five if back.get(k) != five[k]]); s = x.sw.evaluate("chrome.storage.local.get(null)"); ok('… and the settings', all(s.get(k) == w for k, w in SETTINGS.items() if k != 'privacy')); p = x.page('popup.html?panel=1', (400, 700)); x.wait(lambda: p.locator('.card').count() == 2, 10, 'two cards'); ok('… and 5.0.0 shows them', True)
        with run(pw, home, app) as x: ok('updated once more without loss', digest(x) == five); ok('no page errors', not x.errors, x.errors[:3])
    if part in ('cut', 'all'):
        N = 400
        home = Path(tmp) / 'j'; home.mkdir()
        with run(pw, home, app) as x:                # exactly what a crash between journal and library leaves behind
            r = x.sw.evaluate("""async () => { await serial(wipeEverything); const b = new Blob([new Uint8Array(50)], {type:'video/mp4'}), o = {info:'', thumb:'', src:'', expires: Date.now() + 9e6, probed: 9, size: 50};
              await ClipDB.put({...o, id:'v1', kind:'video', mime:'video/mp4', key:'https://a.example/1|v', created: 1e12, name:'a'}, b); await ClipDB.put({...o, id:'g1', kind:'gif', mime:'image/gif', key:'https://a.example/1|v#gif', created: 1e12 + 5, name:'a'}, b);
              await chrome.storage.local.set({rcMigration: {v: 5, from: '4.0.0', state: 'running', started: 1, clips: 2, links: [['g1', 'v1']]}}); await migrate(); const l = (await LIBRARY_OPS.upgrade({})).log, k = (await ClipDB.getMeta('g1')).parent, u = await LIBRARY_OPS.upgrade({op: 'undo'}); return [l.state, l.grouped, k, u.n] }""")
            ok('crash between the journal and the library: finished, each link noted once', r == ['done', 1, 'v1', 1], r)
        for how in (.05, .15, .3, .6, 'reload'):
            home = Path(tmp) / ('k%s' % how); home.mkdir()
            with run(pw, home, V4) as x:
                x.sw.evaluate("""async n => { const b = new Blob([new Uint8Array(3000)], {type:'video/mp4'}), g = new Blob([new Uint8Array(900)], {type:'image/gif'}); const jobs = [];
                  for (let i = 0; i < n; i++) { const o = {info:'', name:'Clip ' + i, thumb:'', src:'', tags: 'n' + i, fav: i % 9 === 0, expires: i % 9 ? Date.now() + 9e6 : null, probed: 9};
                    jobs.push(ClipDB.put({...o, id:'v' + i, kind:'video', mime:'video/mp4', size:3000, key:'https://a.example/' + i + '|v', created: Date.now() - i * 1000}, b), ClipDB.put({...o, id:'g' + i, kind:'gif', mime:'image/gif', size:900, key:'https://a.example/' + i + '|v#gif', created: Date.now() - i * 1000 + 5}, g)); } await Promise.all(jobs) }""", N)
                meta = "async () => Object.fromEntries((await ClipDB.allMeta()).map(c => [c.id, [c.name, c.tags, !!c.fav, c.expires, c.size].join('|')]))"; before = x.sw.evaluate(meta)
            state = '?'
            if how == 'reload':
                with run(pw, home, app) as x:
                    try: x.sw.evaluate("() => { chrome.runtime.reload() }")
                    except Exception: pass
                    time.sleep(2)
            else:
                cm = run(pw, home, app, wait=False); x = cm.__enter__(); p = x.pw.new_page()
                try: p.goto(x.base + 'popup.html', wait_until='commit', timeout=4000)
                except Exception: pass
                time.sleep(how)
                try: state = (x.sw.evaluate("chrome.storage.local.get('rcMigration')").get('rcMigration') or {}).get('state')
                except Exception: state = 'script being replaced'
                for q in subprocess.run(['pgrep', '-f', str(home / 'profile')], capture_output=True, text=True).stdout.split():      # only the browser of this throwaway profile
                    try: os.kill(int(q), signal.SIGKILL)
                    except ProcessLookupError: pass
                try: cm.__exit__(None, None, None)
                except Exception: pass
                time.sleep(.5)
                for f in (home / 'profile').glob('Singleton*'): f.unlink(missing_ok=True)
            with run(pw, home, app) as x:
                x.wait(lambda: (x.sw.evaluate("chrome.storage.local.get('rcMigration')").get('rcMigration') or {}).get('state') == 'done', 25, 'the upgrade to finish'); now = x.sw.evaluate(meta); kids = x.sw.evaluate("async () => (await ClipDB.allMeta()).filter(c => c.parent).map(c => [c.id, c.parent])"); files = x.sw.evaluate("async () => { let n = 0; for (const c of await ClipDB.allMeta()) { const b = await ClipDB.getData(c.id); if (b && b.size === c.size) n++ } return n }")
                ok('browser killed %s s into the upgrade (it was: %s)' % (how, state) if how != 'reload' else 'extension restarted during the upgrade', now == before and files == 2 * N and len(kids) == N and all(a[1:] == b[1:] and b[0] == 'v' for a, b in kids), [len(now), files, len(kids)])
                log = x.sw.evaluate("LIBRARY_OPS.upgrade({})")['log']; ok('… the journal knows every link, so it can be undone', log['grouped'] == N and x.sw.evaluate("LIBRARY_OPS.upgrade({op:'undo'})")['ok'] and not x.sw.evaluate("async () => (await ClipDB.allMeta()).filter(c => c.parent).length"), log)
bad = [n for n, k in out if not k]; print(('FAIL ' + str(bad)) if bad else 'PASS %d checks' % len(out)); sys.exit(bool(bad))
