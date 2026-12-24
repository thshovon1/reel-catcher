"""A real 4.0.0 profile updated in place to 5.0.0, restarted, and rolled back to 4.0.0; packs both ways; a private window.
usage: lifecycle_test.py [app] [old build]"""
import sys, base64
from harness import *
app = Path(sys.argv[1] if len(sys.argv) > 1 else 'extension').resolve(); old = Path(sys.argv[2] if len(sys.argv) > 2 else ROOT / 'previous/4.0.0').resolve(); out = []
def ok(n, c, i=''): out.append((n, bool(c))); print('PASS' if c else 'FAIL', n, i, flush=True)
PUT = "async ([id, b64s, mime, extra]) => { const t = atob(b64s), u = new Uint8Array(t.length); for (let i = 0; i < t.length; i++) u[i] = t.charCodeAt(i); const b = new Blob([u], {type: mime}); await ClipDB.put(Object.assign({id, kind: /gif/.test(mime)?'gif':'video', mime, size: b.size, info:'', created: Date.now(), name:id, thumb:'', src:'', key:'', expires: Date.now()+7200000, probed: 9}, extra), b) }"
@contextmanager
def run(pw, home, build):
    ext = home / 'ext'; shutil.rmtree(ext, ignore_errors=True); shutil.copytree(build, ext)     # same folder = same extension id = an update in place
    ctx = pw.chromium.launch_persistent_context(str(home / 'profile'), channel='chromium', headless=True, color_scheme='dark', accept_downloads=True, args=[f'--disable-extensions-except={ext}', f'--load-extension={ext}'])
    try:
        x = Ext(ctx, ext); ID = x.base.split('/')[2]; new = (ext / 'variants.js').exists()
        q = ctx.new_page(); q.goto('chrome://extensions/'); q.evaluate("chrome.developerPrivate.updateProfileConfiguration({inDeveloperMode: true})"); q.close()
        def fresh():
            for w in reversed(ctx.service_workers):
                try:
                    if (w.evaluate("typeof makeVariant") == 'function') == new: x.sw = w; return True
                except Exception: pass
        # The browser keeps running the previous background script after a folder swap. 5.0.0 notices when a page opens;
        # for 4.0.0 the person presses Reload on the extensions page.
        x.stale = not fresh()
        if x.stale and new:
            p = ctx.new_page(); p.goto(x.base + 'popup.html'); time.sleep(2.5)
        elif x.stale:
            q = ctx.new_page(); q.goto('chrome://extensions/'); q.evaluate("id => chrome.developerPrivate.reload(id, {failQuietly: true})", ID); time.sleep(1.5); q.close()
        if x.stale: p = ctx.new_page(); p.goto(x.base + 'popup.html'); x.wait(fresh, 15, 'the new background script'); p.close()
        yield x
    finally: ctx.close()
def digest(x): return {c['id']: [c['name'], c.get('tags'), c.get('collection'), bool(c.get('fav')), c.get('expires'), c['size'], __import__('hashlib').sha256(x.bytes_of(c['id'])).hexdigest()] for c in x.clips()}
OLD_BYTES = "async id => { const b = await ClipDB.getData(id), u = new Uint8Array(await b.arrayBuffer()); let s = ''; for (let i = 0; i < u.length; i += 32768) s += String.fromCharCode(...u.subarray(i, i + 32768)); return btoa(s) }"
Ext.bytes_of = lambda self, i: base64.b64decode(self.sw.evaluate(OLD_BYTES, i))
def export_pack(p, url):
    p.goto(url)
    for _ in range(80):
        if p.evaluate("!document.querySelector('#exp').disabled"): break
        p.wait_for_timeout(100)
    with p.expect_download() as d: p.locator('#exp').click()
    return Path(d.value.path()).read_bytes(), p.locator('#expInfo').inner_text()
def import_pack(p, url, raw, name='pack.zip'):
    p.goto(url); p.set_input_files('#file', {'name': name, 'mimeType': 'application/zip', 'buffer': raw})
    for _ in range(150):
        t = p.locator('#impMsg').inner_text()
        if t and 'Reading' not in t: return t
        p.wait_for_timeout(100)
with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as tmp, sync_playwright() as pw:
    home = Path(tmp) / 'a'; home.mkdir(); v, v2, l, g = (media(n).read_bytes() for n in ('video.mp4', 'video2.mp4', 'loop.mp4', 'anim.gif')); t = "document.documentElement.scrollWidth"
    with run(pw, home, old) as x:
        now = int(time.time() * 1000)
        def put(id, raw, mime, **e): x.sw.evaluate(PUT, [id, base64.b64encode(raw).decode(), mime, e])
        put('fav1', v, 'video/mp4', name='Harbour ☀', key='https://a.example/p/1|v', fav=True, expires=None, tags='boats, sun', collection='Trips')
        put('plain1', v2, 'video/mp4', name='Fractal', key='https://a.example/p/2|v')
        put('loopv', l, 'video/mp4', name='Loop', key='https://a.example/p/3|v', created=now - 5000); put('loopg', g, 'image/gif', name='Loop', key='https://a.example/p/3|v#gif', created=now - 4000)
        put('trash1', v2, 'video/mp4', name='Gone', deletedAt=now)
        x.sw.evaluate("chrome.storage.local.set({ttlMin: 720, theme: 'aurora', dockEnabled: true, fitRules: 'chat.example 7', downloadPattern: '{title}-{date}', slots: 40})")
        before, setts = digest(x), x.sw.evaluate("chrome.storage.local.get(null)"); ver = x.sw.evaluate("chrome.runtime.getManifest().version"); oldbase = x.base
    with run(pw, home, app) as x:
        ok('files replaced under a running profile: the old script is noticed and replaced', x.stale)
        ok('same extension, updated in place', x.base == oldbase and ver == '4.0.0' and x.sw.evaluate("chrome.runtime.getManifest().version") == '5.0.1', ver)
        x.wait(lambda: (x.sw.evaluate("chrome.storage.local.get('rcMigration')").get('rcMigration') or {}).get('state') == 'done', 15, 'migration')
        after, s2 = digest(x), x.sw.evaluate("chrome.storage.local.get(null)"); ok('every clip, file, name, tag, collection and expiry kept', before == after, [k for k in before if before[k] != after.get(k)])
        ok('settings kept', all(s2.get(k) == setts[k] for k in ('ttlMin', 'theme', 'dockEnabled', 'fitRules', 'downloadPattern', 'slots')))
        by = {c['id']: c for c in x.clips()}; ok('the two formats of one post became one clip', by['loopg'].get('parent') == 'loopv' and not by['plain1'].get('parent'))
        p = x.page('popup.html?panel=1', (400, 700)); x.wait(lambda: p.locator('.card').count() == 3, 10, 'three cards'); ok('three clips shown for four files', True)
        raw5, info = export_pack(p, x.base + 'pack.html?ids=loopv,fav1'); ok('pack of two clips holds all three files', '2 selected clips' in info and '3 files' in info, info)
        x.sw.evaluate("LIBRARY_OPS.upgrade({op:'undo'})"); ok('grouping can be undone', not any(c.get('parent') for c in x.clips()) and digest(x) == before)
        x.sw.evaluate("async () => { await chrome.storage.local.remove('rcMigration'); await migrate('4.0.0') }")
        x.sw.evaluate("async () => { const r = await new Promise(ok => { makeVariant({job:'j1',id:'plain1',form:'gif',preset:'lightning'}, {priv:false,resolve:ok}).then(r => { if (!r.ok||r.existing) ok(r) }) }); return r.ok }"); five = digest(x); ok('new format made after the update', len(five) == 5)
    with run(pw, home, app) as x: ok('restart keeps everything and does not migrate again', digest(x) == five and x.sw.evaluate("chrome.storage.local.get('rcMigration')")['rcMigration']['state'] == 'done')
    with run(pw, home, old) as x:
        rolled = digest(x); ok('rolled back to 4.0.0: it opens the library with every file, the new one included', x.sw.evaluate("chrome.runtime.getManifest().version") == '4.0.0' and rolled == five, [k for k in five if rolled.get(k) != five[k]])
        p = x.page('popup.html'); p.wait_for_timeout(900); ok('4.0.0 shows them', p.locator('#list .card').count() == 5, p.locator('#list .card').count()); raw4, _ = export_pack(p, x.base + 'pack.html')
        for i in ('loopv', 'loopg', 'fav1'): x.sw.evaluate("id => ClipDB.del([id])", i)
        m = import_pack(p, x.base + 'pack.html', raw5); ok('4.0.0 imports a 5.0.0 pack', '3 clip' in m, m)
    with run(pw, home, app) as x: ok('updated once more without loss', len(x.clips()) == 5)
    clean = Path(tmp) / 'b'; clean.mkdir()
    with run(pw, clean, app) as x:
        p = x.page('pack.html'); u = x.base + 'pack.html'; m = import_pack(p, u, raw4); ok('5.0.0 imports a 4.0.0 pack', '1 clip added' in m, m); m = import_pack(p, u, raw5); c = x.clips(); root = next(k for k in c if k['name'] == 'Loop' and not k.get('parent')); ok('5.0.0 pack: versions stay together, the clip already here is skipped', 'already there' in m and len(c) == 3 and sum(k.get('parent') == root['id'] for k in c) == 1, m)
        m = import_pack(p, u, raw5); ok('importing twice adds nothing', len(x.clips()) == 3 and '3 already' in m, m)
        # hostile and damaged packs
        i = raw5.index(b'ftyp') + 5000; dmg = raw5[:i] + bytes([raw5[i] ^ 255]) + raw5[i + 1:]
        for k in x.clips(): x.sw.evaluate("id => ClipDB.del([id])", k['id'])
        m = import_pack(p, u, dmg); ok('a damaged file in a pack is refused, the rest is kept', '1 could not be read' in m and len(x.clips()) == 2, m)
        n = len(x.clips()); r = [import_pack(p, u, raw5[:len(raw5) // 2]), import_pack(p, u, b'PK' + bytes(500)), import_pack(p, u, raw5.replace(b'"pack": 1', b'"pack": 9'))]; ok('cut, fake and unknown packs refused', all('Could not import' in q for q in r) and len(x.clips()) == n, r)
        # a real private window
        q = x.ctx.new_page(); q.goto('chrome://extensions/'); ID = x.base.split('/')[2]; opened = False
        try:
            q.evaluate("id => new Promise(r => chrome.developerPrivate.updateExtensionConfiguration({extensionId: id, incognitoAccess: true}, r))", ID); time.sleep(1.5)
            q = x.page('popup.html'); time.sleep(1)
            def alive():
                for w in reversed(x.ctx.service_workers):
                    try:
                        if w.evaluate("typeof ClipDB") == 'object': x.sw = w; return True
                    except Exception: pass
            x.wait(alive, 10, 'the background script'); allowed = q.evaluate("new Promise(r => chrome.extension.isAllowedIncognitoAccess(r))"); w = q.evaluate("chrome.windows.create({incognito: true, url: 'about:blank'}).then(w => w && {id: w.id, priv: w.incognito})")
            opened = True; ok('private window opened with the extension allowed', allowed and w and w['priv'], w)
            x.sw.evaluate(PUT, ['secret', base64.b64encode(v2).decode(), 'video/mp4', {'name': 'Private thing', 'incog': True, 'key': 'https://a.example/s|v'}]); q.goto(x.base + 'popup.html?panel=1'); q.wait_for_timeout(700); ok('a private clip is not listed in a normal window', 'Private thing' not in q.locator('body').inner_text())
            r = q.evaluate("chrome.runtime.sendMessage({type:'variant',job:'zz',id:'secret',form:'gif'})"); ok('a normal window cannot convert it', not r.get('ok'), r)
            f = x.sw.evaluate("async () => JSON.stringify(await ClipDB.workGet('view:first') || {})"); ok('it is not in the stored first screen', 'Private' not in f)
            q.evaluate("() => { window.__seen = []; chrome.runtime.onMessage.addListener(m => { if (m.type === 'batchState') window.__seen.push(m.batch && m.batch.items.length) }) }")
            r = x.sw.evaluate("batchStart({ids: ['secret'], form: 'gif', preset: 'ultra'}, true)"); q.wait_for_timeout(400); n = x.sw.evaluate("batchOp({op: 'state'}, false)")
            ok('a private batch is invisible to a normal window', r['ok'] and n['batch'] is None and not q.locator('#batchBar').is_visible() and 'Clip' not in (q.locator('#batchBar').inner_text() or ''), [r, n])
            q.evaluate("id => chrome.windows.remove(id)", w['id']); x.wait(lambda: not any(c['id'] == 'secret' for c in x.clips()), 15, 'private clip wiped'); ok('closing the last private window removes it', True); time.sleep(1); ok('its batch stops, is forgotten and brings nothing back', x.sw.evaluate("(async () => !batch && !(await chrome.storage.session.get('batch')).batch)()") and not any(c.get('incog') or c.get('parent') == 'secret' for c in x.clips()))
        except Exception as e:
            if opened: ok('the private window part ran to its end', False, str(e).split('\n')[0][:300])      # only a window that cannot be opened is a blocked test
            else: print('BLOCKED private window in this browser:', str(e).split('\n')[0][:200], flush=True)
bad = [n for n, k in out if not k]; print(('FAIL ' + str(bad)) if bad else 'PASS %d checks' % len(out)); sys.exit(bool(bad))
