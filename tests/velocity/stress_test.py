"""Phase 6: what stays behind after a lot of use. Counts nodes, listeners, object URLs, workers, temporary files and process memory before, during and after.
JS heap = what scripts hold (after a collection); process memory = everything the renderer processes hold (Pss from /proc).
Never run two of these at the same time: when one browser closes, its share of common memory is counted for the other.
usage: stress_test.py [app] [popup|previews|convert|cancel|filter|batch|tabs|stop|idle|all] [out.json]"""
import base64, sys
from harness import *
app = sys.argv[1] if len(sys.argv) > 1 else 'extension'; part = sys.argv[2] if len(sys.argv) > 2 else 'all'; out, table = [], {}
def ok(name, cond, info=''): out.append((name, bool(cond))); print('PASS' if cond else 'FAIL', name, info, flush=True)
def renderers():
    kids, todo = [], [os.getpid()]
    while todo:
        for t in Path(f'/proc/{todo.pop()}/task').glob('*/children'):
            try: c = [int(v) for v in t.read_text().split()]
            except OSError: continue
            kids += c; todo += c
    def is_r(k):
        try: return b'--type=renderer' in Path(f'/proc/{k}/cmdline').read_bytes()
        except OSError: return False
    return [k for k in kids if is_r(k)]
def pss():
    n = 0
    for p in renderers():
        try: n += next(int(l.split()[1]) for l in Path(f'/proc/{p}/smaps_rollup').read_text().splitlines() if l.startswith('Pss:')) / 1000
        except (OSError, StopIteration): pass
    return round(n, 1)
for n in ('loop.mp4', 'anim.gif', 'video2.mp4', 'video.mp4', 'loop2.mp4', 'loop3.mp4'): media(n)
PUT = "async ([id, b64s, mime, extra]) => { const b = new Blob([unb64(b64s)], {type: mime}); await ClipDB.put(Object.assign({id, kind: /gif/.test(mime)?'gif':'video', mime, size: b.size, info:'', created: Date.now(), name:id, thumb:'', src:'', key:'', fav: true, expires: null, probed: 9}, extra), b); bumpRev() }"
COUNT = "(() => { const a = URL.createObjectURL, r = URL.revokeObjectURL, live = self.__urls = new Set(); URL.createObjectURL = b => { const u = a.call(URL, b); live.add(u); return u }; URL.revokeObjectURL = u => { live.delete(u); return r.call(URL, u) } })()"
MAKE = """async ([id, form, o]) => { const f = Object.assign({id, form, again: true, quiet: true}, o); const r = await variantNow(f, {priv: false}); if (r.ok && r.id !== id && !f.keep) await removeVariant(r.id, false).catch(() => {}); return r.ok ? 'ok' : r.reason }"""
with browser(app) as x:
    def put(id, src, mime, **e): x.sw.evaluate(PUT, [id, base64.b64encode(media(src).read_bytes()).decode(), mime, e])
    def heap(p):                                    # scripts, nodes and listeners of one page after a collection
        s = x.ctx.new_cdp_session(p); s.send('Performance.enable')
        for _ in range(2): s.send('HeapProfiler.collectGarbage')
        m = {k['name']: k['value'] for k in s.send('Performance.getMetrics')['metrics']}; s.detach(); return {'heapMB': round(m['JSHeapUsedSize'] / 1e6, 2), 'nodes': int(m['Nodes']), 'listeners': int(m['JSEventListeners']), 'documents': int(m['Documents'])}
    def swheap(): x.sw.evaluate("self.gc?.()"); return x.sw.evaluate("({jobs: jobs.size, ctl: jobCtl.size, making: making.size, fitting: fitting.size, bigs: bigs.size, ups: ups.size, ticks: ticks.size, transfers: transfers.size})")
    def left(): return sorted(k for k in x.sw.evaluate("ClipDB.workKeys()") if not k.startswith('view:'))
    def files():
        for i, (s, m) in enumerate((('video2.mp4', 'video/mp4'), ('loop.mp4', 'video/mp4'), ('anim.gif', 'image/gif'), ('loop2.mp4', 'video/mp4'), ('loop3.mp4', 'video/mp4'))): put('c%d' % i, s, m)
    # the hidden page that converts lets its helpers go after a while (5.0.0: 90 s, 5.0.1: 30 s), so memory is read again after 40 and after 100 quiet seconds
    def quiet(): keeper.wait_for_timeout(34000); q = pss(); keeper.wait_for_timeout(60000); return {'after_40s': q, 'after_100s': pss()}
    def row(name, **k): table[name] = k; print('  ', name, json.dumps(k), flush=True)
    files(); keeper = x.page('news.html')           # one quiet page keeps the browser open
    def offscreen(): return x.sw.evaluate("chrome.runtime.getContexts({contextTypes: ['OFFSCREEN_DOCUMENT']}).then(l => l.length)")
    if part in ('popup', 'all'):
        def cycle(n):
            for _ in range(n): p = x.page('popup.html'); p.wait_for_selector('#list .card'); p.close()
        cycle(5); keeper.wait_for_timeout(800); a = pss(); b0 = x.sw.evaluate("performance.memory?.usedJSHeapSize || 0"); t = time.time(); cycle(100); d = pss(); keeper.wait_for_timeout(3000); b = pss(); ok('100 openings of the popup leave nothing behind', b - a < 25 and all(v == 0 for v in swheap().values()), '%.0f → %.0f → %.0f MB' % (a, d, b)); row('popup ×100', before=a, during=d, after=b, seconds=round(time.time() - t, 1), counters=swheap())
    if part in ('previews', 'all'):
        p = x.ctx.new_page(); p.add_init_script(COUNT); p.on('pageerror', lambda e: x.errors.append(str(e))); p.set_viewport_size({'width': 438, 'height': 700}); p.goto(x.base + 'popup.html?panel=1'); p.wait_for_selector('#list .card'); th = p.locator('#list .thumb'); n = min(4, th.count())
        at = [th.nth(i).bounding_box() for i in range(n)]
        def hover(k):
            for i in range(k): q = at[i % n]; p.mouse.move(q['x'] + 30 + i % 9, q['y'] + 30); x.wait(lambda: p.evaluate("!!document.querySelector('.pvm')"), 5, 'preview'); p.mouse.move(2, 2)
        hover(8); p.wait_for_timeout(1500); a, m0 = heap(p), pss(); hover(100); m1 = pss(); p.wait_for_timeout(2500); b, m2 = heap(p), pss(); u = p.evaluate('__urls.size'); more = []   # the browser keeps players until it collects them: the total has to reach a ceiling
        for _ in range(4): hover(100); p.wait_for_timeout(2500); more.append(pss())
        ok('100 thumbnail previews: heap, nodes and listeners as before', b['heapMB'] - a['heapMB'] < .6 and b['nodes'] <= a['nodes'] + 60 and b['listeners'] <= a['listeners'] + 20 and u <= 6, [a, b, 'urls', u]); ok('… process memory reaches a ceiling', more[-1] < more[-2] * 1.06, ['%.0f → %.0f → %.0f MB' % (m0, m1, m2), 'after each 100 more', *map(round, more)]); row('previews ×500', before=m0, during=m1, after=m2, after_each_100_more=more, page_before=a, page_after=b, object_urls=u); p.close()
    KINDS = [('c0', 'gif', {}), ('c2', 'mp4', {}), ('c1', 'gif', {'preset': 'high'}), ('c0', 'mp4', {'side': 320}), ('c3', 'gif', {'preset': 'lightning'}), ('c0', 'mp4', {'fx': {'mute': True}}), ('c4', 'gif', {'fx': {'speed': 2}}), ('c1', 'mp4', {'fx': {'crop': {'x': 0, 'y': 0, 'w': .5, 'h': 1}}}), ('c2', 'gif', {'fx': {'rotate': 90}}), ('c3', 'gif', {'fx': {'reverse': True}})]
    if part in ('convert', 'all'):
        def go(n):
            got = []
            for i in range(n): c, f, o = KINDS[i % len(KINDS)]; got.append(x.sw.evaluate(MAKE, [c, f, o]))
            return got
        go(10); keeper.wait_for_timeout(1500); a = pss(); peak = a; res = []
        for i in range(5): res += go(10); peak = max(peak, pss())
        keeper.wait_for_timeout(3000); b = pss(); c = swheap(); ok('50 conversions of mixed kinds all work', res == ['ok'] * 50, [r for r in res if r != 'ok'][:3]); ok('… no temporary files or jobs left', left() == [] and all(v == 0 for v in c.values()), [left(), c]); late = quiet(); ok('… memory is back once the helper has gone', late['after_100s'] - a < 60, '%.0f → %.0f → %.0f MB, after 40 s %.0f, after 100 s %.0f' % (a, peak, b, late['after_40s'], late['after_100s'])); row('conversions ×50', before=a, during=peak, after=b, left=left(), counters=c, **late)
    if part in ('cancel', 'all'):
        put('big', 'big.mp4', 'video/mp4'); STOP = "async ([id, form, ms]) => { const ctl = new AbortController(), p = variantNow({id, form, again: true, quiet: true}, {priv: false}, null, ctl.signal); setTimeout(() => ctl.abort(), ms); const r = await p; return r.ok ? 'done' : r.cancelled ? 'cancelled' : r.reason }"
        def go(n): return [x.sw.evaluate(STOP, ['big', 'gif', 30 + 37 * i % 700]) for i in range(n)]
        # freed memory comes back when the browser collects it, so: a second round must not end higher than the first
        go(3); keeper.wait_for_timeout(1500); a = pss(); r = go(40); d = pss(); keeper.wait_for_timeout(6000); b = pss(); r2 = go(40); keeper.wait_for_timeout(6000); b2 = pss(); c = swheap(); ok('80 cancelled conversions: all really cancelled', r + r2 == ['cancelled'] * 80, {k: r.count(k) for k in set(r + r2)}); ok('… nothing left', left() == [] and all(v == 0 for v in c.values()) and b2 < b * 1.15 + 20 and len(x.clips()) == 6, ['%.0f → %.0f → %.0f MB, second round %.0f MB' % (a, d, b, b2), left(), c]); row('cancelled ×80', before=a, during=d, after=b, after_second_round=b2, left=left(), counters=c, **quiet()); ok('… and the next conversion works', x.sw.evaluate(MAKE, ['c0', 'gif', {}]) == 'ok')
    if part in ('filter', 'all'):
        x.sw.evaluate("async () => { const m = await ClipDB.getMeta('c0'); await ClipDB.putMany(Array.from({length: 1500}, (_, i) => ({...m, id: 'm' + i, name: ['river', 'kitten', 'train'][i % 3] + ' ' + i, created: Date.now() - i * 1000, kind: i % 2 ? 'gif' : 'video', src: 'https://s' + i % 4 + '.test/' + i}))); bumpRev() }")
        p = x.page('popup.html?panel=1', (438, 700)); x.wait(lambda: p.evaluate("typeof shown !== 'undefined' && shown.length > 1000"), 15, 'list')
        FAST = """async n => { const q = document.querySelector('#q'), m = document.querySelector('main'), f = () => new Promise(r => requestAnimationFrame(r)); let worst = 0;
          for (let i = 0; i < n; i++) { q.value = ['', 'ri', 'river', 'kit', 'zzz', 'train 1'][i % 6]; q.dispatchEvent(new Event('input', {bubbles: true})); await f(); m.scrollTop = (i * 7919) % Math.max(1, m.scrollHeight); await f(); if (i % 5 === 0) document.querySelector(['[data-k=gif]', '[data-k=all]', '[data-k=fav]'][i % 3]).click(); worst = Math.max(worst, document.querySelectorAll('#list .card').length) }
          q.value = ''; q.dispatchEvent(new Event('input', {bubbles: true})); document.querySelector('[data-k=all]').click(); await f(); await f(); return worst }"""
        p.evaluate(FAST, 40); a, m0 = heap(p), pss(); w = p.evaluate(FAST, 300); m1 = pss(); p.wait_for_timeout(1500); b, m2 = heap(p), pss(); ok('300 quick searches, jumps and tab changes', w <= 40 and b['heapMB'] - a['heapMB'] < 1.5 and b['nodes'] <= a['nodes'] + 200 and b['listeners'] <= a['listeners'] + 40, [w, a, b]); row('filter ×300', before=m0, during=m1, after=m2, page_before=a, page_after=b, most_cards=w)
        for i in range(100): x.sw.evaluate("i => chrome.storage.local.set({selId: 'm' + i})", i)
        p.wait_for_timeout(600); c = heap(p); ok('100 changes of the selected clip', p.evaluate("document.querySelectorAll('#list .card.sel').length") <= 1 and c['nodes'] <= a['nodes'] + 200, c); p.close(); x.sw.evaluate("ClipDB.allMeta().then(l => ClipDB.del(l.filter(c => /^m/.test(c.id)).map(c => c.id))).then(() => bumpRev())")
    if part in ('batch', 'all'):
        a = pss(); n0 = len(x.clips()); r = x.sw.evaluate("batchOp({op: 'start', ids: ['c0', 'c1', 'c2', 'c3', 'c4'], form: 'gif'}, false)"); x.wait(lambda: x.sw.evaluate("!batch || batch.items.every(i => !/wait|run/.test(i.state))"), 60, 'batch'); d = pss(); keeper.wait_for_timeout(2500); b = pss(); ok('a batch of five finishes and leaves nothing', left() == [] and all(v == 0 for v in swheap().values()), ['%.0f → %.0f → %.0f MB' % (a, d, b), left(), swheap()]); row('batch of 5', before=a, during=d, after=b)
    if part in ('tabs', 'all'):
        with serve() as url:
            V = '<style>body{margin:0}</style><video src="/%s" autoplay loop muted playsinline width=480 height=270></video>'; tabs = [x.html(url, V % ('loop.mp4', 'loop2.mp4', 'loop3.mp4')[i % 3]) for i in range(8)]; keeper.wait_for_timeout(1500)
            for q in tabs: q.bring_to_front(); q.mouse.move(200, 100); q.mouse.move(210, 110); q.wait_for_timeout(250)
            a = [heap(q) for q in tabs[:2]]
            for r in range(20):
                for q in tabs[:2]: q.mouse.move(700 + r, 500); q.mouse.move(200 + r, 100); q.wait_for_timeout(40)
            b = [heap(q) for q in tabs[:2]]; ok('eight tabs with videos: hovering 20 times adds nothing', all(v['nodes'] <= u['nodes'] + 40 and v['listeners'] <= u['listeners'] + 15 for u, v in zip(a, b)), [a, b]); d = pss()
            for q in tabs: q.close()
            keeper.wait_for_timeout(1500); row('8 tabs', during=d, after=pss(), page_before=a, page_after=b)
    if part in ('stop', 'all'):
        q = x.page('popup.html?panel=1'); s = x.ctx.new_cdp_session(q); s.send('ServiceWorker.enable'); bad = []; want = 6 if part == 'all' else 5   # the cancel part added the clip 'big'
        made = lambda: set(q.evaluate("ClipDB.allMeta().then(l => l.filter(c => c.parent === 'c4' && !c.deletedAt).map(c => c.id))"))
        for i in range(10):
            q.evaluate("id => { chrome.runtime.sendMessage({type: 'variant', id, form: 'gif', job: 'k' + Math.random(), again: true, preset: 'high'}).catch(() => {}) }", 'c%d' % (i % 2)); q.wait_for_timeout(60 + 40 * i); s.send('ServiceWorker.stopAllWorkers'); q.wait_for_timeout(250)
            r = q.evaluate("chrome.runtime.sendMessage({type: 'list', lean: true}).then(r => r.stats.count, e => String(e))"); bad += [] if r == want else [r]
        q.wait_for_timeout(4000); keys = q.evaluate("ClipDB.workKeys().then(k => k.filter(n => !n.startsWith('view:')))"); ok('ten stops of the background in the middle of work: the library is always there', not bad, bad); had = made(); r = q.evaluate("chrome.runtime.sendMessage({type: 'variant', id: 'c4', form: 'gif', job: 'last', again: true})"); q.wait_for_timeout(2500); new = made() - had; ok('… and converting still works', r.get('ok') and had <= made() and len(new) == 1, [r, len(had), len(new)]); s.send('ServiceWorker.stopAllWorkers'); q.wait_for_timeout(300); row('background stopped ×10', left_at_once=keys); q.close()
    if part in ('idle', 'all'):
        x.sw = next(w for w in x.ctx.service_workers if w.url.endswith('/background.js')); p = x.page('popup.html?panel=1', (438, 700)); p.wait_for_selector('#list .card'); p.wait_for_timeout(7000)
        x.sw.evaluate("() => { self.__m = {}; chrome.runtime.onMessage.addListener(m => { if (m && m.target !== 'offscreen') __m[m.type] = (__m[m.type] || 0) + 1 }) }"); s = x.ctx.new_cdp_session(p); s.send('Performance.enable'); cpu = lambda: {k['name']: k['value'] for k in s.send('Performance.getMetrics')['metrics']}['TaskDuration']; a = cpu(); p.wait_for_timeout(15000); used = (cpu() - a) * 1000; m = x.sw.evaluate('__m'); ok('an open side panel that shows nothing new lets the background sleep', sum(m.values()) == 0, [m, '%.0f ms of work in 15 s' % used]); row('idle panel 15 s', messages=m, work_ms=round(used, 1)); p.close()
    ok('no page errors', not x.errors, x.errors)
if len(sys.argv) > 3: f = Path(sys.argv[3]); f.parent.mkdir(parents=True, exist_ok=True); f.write_text(json.dumps({'app': app, 'part': part, 'checks': out, 'rows': table}, indent=1))
bad = [n for n, k in out if not k]; print(('FAIL %d: ' % len(bad) + str(bad)) if bad else 'PASS %d checks' % len(out)); sys.exit(bool(bad))
