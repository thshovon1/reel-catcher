"""Reading a large library at browser start: portions give the same records, small reads get in between, and nothing is read more often than needed. usage: startup_test.py [app]"""
import shutil, sys, tempfile
from harness import *
app = Path(sys.argv[1] if len(sys.argv) > 1 else 'extension').resolve(); out = []
def ok(name, cond, info=''): out.append((name, bool(cond))); print('PASS' if cond else 'FAIL', name, info, flush=True)
FILL = "async n => { const old = (await ClipDB.allMeta()).map(c => c.id); if (old.length) await ClipDB.del(old); if (n) await ClipDB.putMany(Array.from({length: n}, (_, i) => ({id: 'c' + (Date.now() - i * 1000).toString(36) + String(i % 7).padStart(6, '0'), name: 'Clip ' + i, kind: 'video', mime: 'video/mp4', created: Date.now() - i * 1000, fav: i % 2 === 0, expires: i % 2 ? Date.now() + 9e6 : null, size: 1000, probed: 999, thumb: 'data:image/jpeg;base64,' + 'A'.repeat(6000)}))) }"
SAME = "async () => { const a = await ClipDB.allMeta(), b = await ClipDB.allMeta(true); return [a.length, b.length, JSON.stringify(a) === JSON.stringify(b)] }"
with browser(str(app)) as x:
    got = []
    for n in (0, 1, 499, 500, 501, 1000, 1237): x.sw.evaluate(FILL, n); got.append(x.sw.evaluate(SAME))
    ok('read in portions: the same records in the same order', [g[0] for g in got] == [0, 1, 499, 500, 501, 1000, 1237] and all(a == b and s for a, b, s in got), got)
    x.sw.evaluate("async () => { const d = await new Promise(r => { const q = indexedDB.open('vcp'); q.onsuccess = () => r(q.result) }), t = d.transaction('meta', 'readwrite'), m = t.objectStore('meta'), k = await new Promise(r => { m.getAllKeys(null, 500).onsuccess = e => r(e.target.result[499]) }); m.put({id: 'a', name: 'odd', created: 1, fav: true}, k); await new Promise(r => { t.oncomplete = r }); d.close() }")
    r = x.sw.evaluate(SAME); ok('a record that does not carry its own key does not cut the list short or repeat it', r == [1237, 1237, True], r)
    x.sw.evaluate(FILL, 6000); r = x.sw.evaluate("async () => { const o = [], all = ClipDB.allMeta(true).then(() => o.push('library')); await new Promise(r => setTimeout(r, 5)); await ClipDB.workGet('view:first').then(() => o.push('first screen')); await all; return o }")
    ok('the first screen can be read while the library is being read', r == ['first screen', 'library'], r)
    # a panel that opens may use a reading that is under way, but never one that began before a change
    p = x.page('options.html'); ASK = "() => chrome.runtime.sendMessage({type: 'list', lean: true, join: true}).then(r => r.favs.concat(r.clips).filter(c => c.name === 'New one').length)"
    BUSY = "async change => { refresh(); for (let i = 0; i < 400 && !counting; i++) await new Promise(r => setTimeout(r, 1)); const was = !!counting; if (change) { await ClipDB.putMeta({id: 'czzz' + Date.now(), name: 'New one', kind: 'video', mime: 'video/mp4', created: Date.now(), fav: true, expires: null, size: 1, probed: 999, thumb: ''}); bumpRev() } return [was, !!counting] }"
    a = x.sw.evaluate(BUSY, False); x.sw.evaluate("async () => { for (let i = 0; i < 400 && counting; i++) await new Promise(r => setTimeout(r, 5)) }"); b = x.sw.evaluate(BUSY, True); n = p.evaluate(ASK)
    ok('a change ends the sharing of a reading that began before it', a == [True, True] and b == [True, False] and n == 1, [a, b, n])
# a copy that counts how often the background reads the whole library
with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as t, sync_playwright() as pw:
    copy = Path(t) / 'app'; shutil.copytree(app, copy); f = copy / 'idb.js'
    f.write_text("(() => { const g = IDBObjectStore.prototype.getAll; self.__whole = 0; IDBObjectStore.prototype.getAll = function (q, n) { if (this.name === 'meta' && q == null) self.__whole++; return g.call(this, q, n) } })();\n" + f.read_text())
    def start(): c = pw.chromium.launch_persistent_context(str(Path(t) / 'home'), channel='chromium', headless=True, args=[f'--disable-extensions-except={copy}', f'--load-extension={copy}']); return c, Ext(c, copy)
    def after(ms): p = c.new_page(); p.wait_for_timeout(ms); p.close()
    c, x = start(); x.sw.evaluate(FILL, 3000); x.sw.evaluate('refresh()'); after(1500); c.close()
    c, x = start(); after(2300); n = x.sw.evaluate('__whole'); badge = x.sw.evaluate('chrome.action.getBadgeText({})'); ok('browser start: the background reads the library at most twice', 1 <= n <= 2, n); ok('… and the badge is right', badge == '1500', badge)
    # a browser started by a test gives no "browser started" event to an extension from a folder, so that step is called directly
    x.sw.evaluate("async () => { await chrome.storage.local.set({wipeOnClose: true}); await startupCleanup(true) }"); after(1500); left = x.sw.evaluate("ClipDB.allMeta().then(l => [l.length, l.every(k => k.fav)])"); ok('"Delete when the browser closes": only the kept clips are left after a start', left == [1500, True], left)
    now = x.sw.evaluate('chrome.action.getBadgeText({})'); ok('… and the badge was counted again', now in ('', '0'), [badge, now]); c.close()
bad = [n for n, k in out if not k]; print(('FAIL ' + str(bad)) if bad else 'PASS %d checks' % len(out)); sys.exit(bool(bad))
