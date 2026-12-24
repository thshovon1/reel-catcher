"""T03/T05/T06/T09: tabs with opposite choices, frames, fullscreen, recycled players, Telegram mode, styles, real composers, basket, wipe and tab close during work, storage full, hover preview, worker stop.
usage: flows_test.py [app] [shots|-] [page|chat|work|all]"""
import sys, base64
from harness import *
out, app = [], sys.argv[1] if len(sys.argv) > 1 else 'extension'; shots = Path(sys.argv[2]) if len(sys.argv) > 2 and sys.argv[2] != '-' else None; part = sys.argv[3] if len(sys.argv) > 3 else 'all'
def ok(name, cond, info=''): out.append((name, bool(cond))); print('PASS' if cond else 'FAIL', name, info, flush=True)
def kind(b): return 'gif' if b[:6] in (b'GIF87a', b'GIF89a') else 'mp4' if b[4:8] == b'ftyp' else '?'
for n in ('loop.mp4', 'anim.gif', 'video2.mp4', 'big.mp4', 'video.mp4'): media(n)
V = lambda s, id='v', w=480, h=270, extra='': f'<video id={id} src="/{s}" autoplay loop muted playsinline width={w} height={h} {extra}></video>'
CSS = '<style>body{margin:0}</style>'
READY = "[...document.querySelectorAll('video')].every(v=>v.readyState>=3)"
PUT = "async ([id, b64s, mime, extra]) => { const b = new Blob([unb64(b64s)], {type: mime}); await ClipDB.put(Object.assign({id, kind: /gif/.test(mime)?'gif':'video', mime, size: b.size, info:'', created: Date.now(), name:id, thumb:'', src:'', key:'', expires: Date.now()+7200000, probed: 9}, extra), b); bumpRev() }"
with serve() as url, browser(app) as x:
    x.sw.evaluate("chrome.storage.local.set({warnResend: false})")
    def put(id, raw, mime, **e): x.sw.evaluate(PUT, [id, base64.b64encode(raw).decode(), mime, e])
    def clear():
        x.sw.evaluate("async () => { await serial(wipeEverything) }")
    def busy(p): return any(e['cls'] == 'job' for e in x.shadow(p))
    def row(p): return [e['text'] for e in x.shadow(p) if e['tag'] == 'button' and e['box'] and e['box'][2] > 0 and re.search(r'btn', e['cls'])]
    def hover(p, at=(260, 150)):
        p.bring_to_front(); p.mouse.move(at[0] - 30, at[1]); p.mouse.move(*at); p.mouse.move(at[0] + 2, at[1]); p.wait_for_timeout(120)
        return x.wait(lambda: next((e for e in x.shadow(p) if e['cls'].startswith('btn') and e['box'] and e['box'][2] > 0), None), 15, 'overlay')
    def press(p, form, at=(260, 150)): hover(p, at); return x.click(p, lambda e: e['tag'] == 'button' and re.search(r'\bf-' + form + r'\b', e['cls']))
    def have(n): x.wait(lambda: len(x.clips()) >= n, 60, '%d clips, have %d' % (n, len(x.clips())))
    if part in ('all', 'page'):
        # two tabs, opposite choices at the same time
        a, b = x.html(url, CSS + V('loop.mp4'), 'Tab A'), x.html(url.replace('127.0.0.1', 'localhost'), CSS + V('video2.mp4'), 'Tab B')
        for p in (a, b): p.wait_for_function(READY)
        s0 = x.sw.evaluate("chrome.storage.local.get(VCP_DEFAULTS)"); press(a, 'gif'); press(b, 'mp4'); have(3); x.wait(lambda: not busy(a) and not busy(b), 60); cs = x.clips()
        ok('two tabs, opposite choices: each got its own format', sorted((c['name'], kind(x.bytes_of(c['id']))) for c in cs) == [('Tab A', 'gif'), ('Tab A', 'mp4'), ('Tab B', 'mp4')] and s0 == x.sw.evaluate("chrome.storage.local.get(VCP_DEFAULTS)"), [(c['name'], c['mime']) for c in cs]); b.close()
        # recycled player: the same <video> now shows another file
        clear(); a.evaluate("async () => { const v = document.querySelector('video'); v.src = '/video2.mp4'; await new Promise(r => v.onloadeddata = r); await v.play() }"); press(a, 'mp4'); have(1); x.wait(lambda: not busy(a), 60)
        ok('recycled player: the file shown now is saved, not the earlier one', abs(float(ffprobe(x.bytes_of(x.clips()[0]['id']), '.mp4')['format']['duration']) - 3) < .1 and ffprobe(x.bytes_of(x.clips()[0]['id']), '.mp4')['streams'][0]['width'] == 480 and len(x.clips()) == 1); a.close()
        # inside a frame
        clear(); f = x.ctx.new_page(); f.set_viewport_size({'width': 1000, 'height': 700}); f.route('**/page*', lambda r: r.fulfill(content_type='text/html', body='<!doctype html><title>Outer</title>' + CSS + '<iframe src="/inner" width=700 height=500 style="border:0" allowfullscreen></iframe>')); f.route('**/inner', lambda r: r.fulfill(content_type='text/html', body='<!doctype html>' + CSS + V('video2.mp4'))); f.goto(url + '/page'); f.frames[1].wait_for_function(READY)
        press(f, 'gif'); have(2); x.wait(lambda: not busy(f), 60); ok('player inside a frame: GIF and its source', sorted(kind(x.bytes_of(c['id'])) for c in x.clips()) == ['gif', 'mp4']); f.close()
        # fullscreen
        clear(); p = x.html(url, CSS + '<div id=box>' + V('loop.mp4', extra='style="width:100%;height:100%"') + '</div>', 'Full'); p.wait_for_function(READY); p.mouse.click(5, 790); p.evaluate("document.querySelector('#box').requestFullscreen()"); p.wait_for_timeout(500)
        press(p, 'mp4', (500, 400)); have(1); ok('buttons work in fullscreen', p.evaluate("!!document.fullscreenElement") and kind(x.bytes_of(x.clips()[0]['id'])) == 'mp4'); p.evaluate("document.exitFullscreen()"); p.wait_for_timeout(300)
        clear(); p.evaluate("document.querySelector('video').requestFullscreen()"); p.wait_for_timeout(400); p.mouse.move(300, 300); p.mouse.move(400, 330); p.wait_for_timeout(600); dead = row(p); x.tell(p, {'type': 'copyHover', 'form': 'mp4'}); have(1); ok('a bare full-screen video: no dead buttons, Alt+C works', dead == [], dead); p.evaluate("document.exitFullscreen()"); p.wait_for_timeout(300); hover(p); ok('buttons are back after leaving full screen', len(row(p)) == 3)
        # Telegram mode and GIF default do not change an explicit choice
        clear(); x.sw.evaluate("chrome.storage.local.set({tgMode: true, defForm: 'gif'})"); p.reload(); p.wait_for_function(READY); press(p, 'mp4', (260, 150)); have(1); x.wait(lambda: not busy(p), 40); m = [kind(x.bytes_of(c['id'])) for c in x.clips()]
        press(p, 'gif', (260, 150)); have(2); g = next(c for c in x.clips() if c['mime'] == 'image/gif'); ok('Telegram mode on, GIF as default: MP4 stays MP4, GIF is a real GIF within 10 MB', m == ['mp4'] and kind(x.bytes_of(g['id'])) == 'gif' and g['size'] < 10e6, m)
        x.sw.evaluate("chrome.storage.local.set({tgMode: false})"); x.sw.evaluate("chrome.storage.local.remove('defForm')")
        # control styles, live
        got = {}
        for s in ('compact', 'adaptive', 'classic', 'dual'):
            x.sw.evaluate("s => chrome.storage.local.set({ctrlStyle: s})", s); p.mouse.move(900, 700); p.wait_for_timeout(500); hover(p); p.wait_for_timeout(250); got[s] = row(p)
            if shots: shots.mkdir(parents=True, exist_ok=True); p.screenshot(path=str(shots / ('style-' + s + '.png')), clip={'x': 0, 'y': 0, 'width': 520, 'height': 300})
        ok('styles change without a reload', len(got['dual']) == 3 and got['compact'] != got['dual'] and len({json.dumps(v) for v in got.values()}) >= 3, got); p.close()
    if part in ('all', 'chat'):
        # composers
        clear(); v2, g1, v1 = media('video2.mp4').read_bytes(), media('anim.gif').read_bytes(), media('loop.mp4').read_bytes()
        put('one', v2, 'video/mp4'); put('two', g1, 'image/gif'); put('three', v1, 'video/mp4')
        LOG = "<script>window.hits=[];for(const i of document.querySelectorAll('input[type=file]'))i.addEventListener('change',()=>hits.push([i.id,...[...i.files].map(f=>f.size)]));{document.addEventListener('drop',e=>{e.preventDefault();hits.push(['drop',...[...e.dataTransfer.files].map(f=>f.size)])});}</script>"
        def chat(body, path='/page'): q = x.html(url, CSS + body + LOG, 'Chat'); q.wait_for_timeout(300); return q
        BOX = '<div id=%s contenteditable=true style="border:1px solid;min-height:40px;width:300px">x</div>'
        def paste(q, ids=None, id=None, **kw): return x.tell(q, dict({'type': 'paste', 'mode': 'paste', 'fromPopup': True, 'id': id}, **({'ids': ids} if ids else {}), **kw))
        q = chat('<section><h2>Profile photo</h2><input type=file id=avatar accept="image/*,video/*"></section><div role=main><form>' + BOX % 'c' + '<input type=file id=attach multiple accept="image/*,video/*"></form></div>'); q.click('#c'); x.sw.evaluate("chrome.storage.local.set({basket:['three','one','two']})"); r = paste(q, ids=['three', 'one', 'two'], basket=True); q.wait_for_timeout(700); h = q.evaluate('hits')
        ok('three clips pasted in the chosen order into the composer, the profile uploader untouched', h == [['attach', len(v1), len(v2), len(g1)]], [r, h]); ok('the basket empties after success', x.sw.evaluate("chrome.storage.local.get('basket')")['basket'] == []); q.close()
        q = chat('<div role=main><form>' + BOX % 'c' + '<input type=file id=attach multiple accept="image/*"></form></div>'); q.click('#c'); x.sw.evaluate("chrome.storage.local.set({basket:['one','two']})"); r = paste(q, ids=['one', 'two'], basket=True); q.wait_for_timeout(700); h = q.evaluate('hits')
        ok('a composer that takes images only: no half paste, basket kept', not any(k[0] == 'attach' for k in h) and (x.sw.evaluate("chrome.storage.local.get('basket')")['basket'] == ['one', 'two'] or r.get('ok')), [r, h]); q.close(); x.sw.evaluate("chrome.storage.local.set({basket:[]})")
        q = chat('<div role=main><form>' + BOX % 'c' + '<input type=file id=attach accept="video/*" disabled></form></div>'); q.click('#c'); r = paste(q, id='one'); q.wait_for_timeout(600); ok('a disabled file input is not used', not any(k[0] == 'attach' for k in q.evaluate('hits')), r); q.close()
        q = chat('<form>' + BOX % 'c' + '<input type=file id=behind accept="video/*"></form><div role=dialog aria-modal=true style="position:fixed;inset:120px;background:#fff"><form>' + BOX % 'd' + '<input type=file id=front accept="video/*"></form></div>'); q.click('#d'); r = paste(q, id='one'); q.wait_for_timeout(600); h = q.evaluate('hits'); ok('open dialog: only its own input gets the file', h == [['front', len(v2)]], [r, h]); q.close()
        q = chat('<div role=main>' + BOX % 'c' + '</div>'); q.click('#c'); r = paste(q, id='one', mode='drop'); q.wait_for_timeout(600); ok('explicit drop delivers one file by drop', q.evaluate('hits') == [['drop', len(v2)]], [r, q.evaluate('hits')])
        r = [x.sw.evaluate("([id]) => Promise.all([0,1].map(() => chrome.tabs.sendMessage(id,{type:'paste',mode:'drop',fromPopup:true,id:'three'},{frameId:0})))", [x.tab_id(q)])]; q.wait_for_timeout(700); ok('a double trigger sends once', sum(k == ['drop', len(v1)] for k in q.evaluate('hits')) == 1, q.evaluate('hits')); q.close()
    if part in ('all', 'work'):
        for i, f in enumerate(('video2.mp4', 'anim.gif', 'loop.mp4')): put('h%d' % i, media(f).read_bytes(), 'image/gif' if 'gif' in f else 'video/mp4', created=int(time.time() * 1000) - i * 1000)
        # hover preview
        l = x.page('popup.html?panel=1', (400, 700)); x.wait(lambda: l.locator('.card').count() >= 3); th = l.locator('.card').nth(0).locator('.thumb'); t = time.time(); th.hover(); l.wait_for_timeout(120); early = l.locator('.thumb video').count(); x.wait(lambda: l.locator('.thumb video').count() == 1 and l.evaluate("document.querySelector('.thumb video').muted"), 5, 'preview'); dt = time.time() - t; l.mouse.move(200, 5); x.wait(lambda: l.locator('.thumb video').count() == 0, 5, 'preview gone'); ok('hover preview: not at once, one, muted, gone on leave', early == 0 and dt > .28, round(dt, 2)); l.close()
        # wipe and tab close during a conversion
        clear(); put('big', media('big.mp4').read_bytes(), 'video/mp4'); x.sw.evaluate("() => { globalThis.__r = null; makeVariant({job:'w1',id:'big',form:'gif',preset:'ultra'}, {priv:false,resolve:r => { globalThis.__r = r }}) }"); time.sleep(1.5); x.sw.evaluate("serial(wipeEverything)"); r = x.wait(lambda: x.sw.evaluate("globalThis.__r"), 40, 'the conversion to end'); time.sleep(1); ok('wipe during a conversion: nothing comes back', not r.get('ok') and not x.clips() and all(k == 'view:first' for k in x.sw.evaluate("ClipDB.workKeys()")) and not (x.sw.evaluate("ClipDB.workGet('view:first')") or {}).get('cards'), [r.get('reason'), x.sw.evaluate("ClipDB.workKeys()")])
        put('big', media('big.mp4').read_bytes(), 'video/mp4'); e = x.page('editor.html?id=big', (1200, 800)); x.wait(lambda: e.evaluate("!document.querySelector('#make').disabled")); e.click('#make'); time.sleep(1.5); e.close(); x.wait(lambda: len(x.clips()) == 2 or not x.sw.evaluate("making.size"), 60, 'the job to end'); time.sleep(.5); ok('studio closed while exporting: no leftover work', not [k for k in x.sw.evaluate("ClipDB.workKeys()") if not k.startswith(('fit:', 'view:'))], [len(x.clips()), x.sw.evaluate("ClipDB.workKeys()")])
        clear(); put('big', media('big.mp4').read_bytes(), 'video/mp4'); x.sw.evaluate("() => { globalThis.__r = null; makeVariant({job:'d1',id:'big',form:'gif',preset:'high'}, {priv:false,resolve:r => { globalThis.__r = r }}) }"); time.sleep(1); x.sw.evaluate("removeVariant('big', false)"); r = x.wait(lambda: x.sw.evaluate("globalThis.__r"), 60, 'the conversion to end'); ok('clip deleted while converting: it does not come back as a GIF', not r.get('ok') and not x.clips(), r)
        clear(); put('big', media('big.mp4').read_bytes(), 'video/mp4'); r = x.sw.evaluate("""async () => { const out = []; for (let i = 0; i < 3; i++) out.push(await new Promise(ok => { let t = 0; makeVariant({job:'r'+i,id:'big',form:'gif',preset:'ultra'}, {priv:false, resolve: m => ok({cancelled: !!m.cancelled, ms: Date.now() - t}), onProgress: m => { if (m.p > .03 && !t) { t = Date.now(); leaveVariant('r'+i) } }}) })); return out }"""); ok('cancel, start the same again, cancel again: each cancel works', all(k['cancelled'] and k['ms'] < 300 for k in r) and len(x.clips()) == 1, r)
        # background script stopped in the middle
        clear(); put('big', media('big.mp4').read_bytes(), 'video/mp4'); l = x.page('popup.html?panel=1', (400, 700)); x.wait(lambda: l.locator('.card').count() == 1); d = x.ctx.new_cdp_session(l); d.send('ServiceWorker.enable'); l.evaluate("() => { chrome.runtime.sendMessage({type:'variant',job:'k1',id:'big',form:'gif',preset:'high'}) ; }"); time.sleep(1.5); d.send('ServiceWorker.stopAllWorkers'); time.sleep(1); l.evaluate("chrome.runtime.sendMessage({type:'version'})")
        end = time.time() + 45; n = 0; st = None
        while time.time() < end:
            st = l.evaluate("(async()=>{const m=(await ClipDB.allMeta()).filter(c=>!c.deletedAt);return {n:m.length,conv:m.some(c=>c.converting),work:(await ClipDB.workKeys()).filter(k=>!/^(fit|view):/.test(k))}})()")
            if st['n'] == 2 or (n > 25 and not st['work']): break
            n += 1; time.sleep(.5)
        ok('background script stopped mid-way: the clip is intact, nothing half-made', st['n'] in (1, 2) and not st['conv'], st)
        r = l.evaluate("new Promise(ok=>{const j='k2',h=m=>{if(m.type==='gifJobDone'&&m.job===j){chrome.runtime.onMessage.removeListener(h);ok({ok:m.ok,reason:m.reason})}};chrome.runtime.onMessage.addListener(h);chrome.runtime.sendMessage({type:'variant',job:j,id:'big',form:'gif',preset:'high'}).then(r=>{if(r.existing||!r.ok)ok(r)})})"); ok('it can be asked again and works', r.get('ok'), r)
        # storage full
        c = x.ctx.new_cdp_session(l); before = l.evaluate("ClipDB.allMeta().then(a=>a.length)")
        try:
            c.send('Storage.overrideQuotaForOrigin', {'origin': x.base.rstrip('/'), 'quotaSize': 1000}); r = l.evaluate("ClipDB.put({id:'nospace',kind:'video',mime:'video/mp4',size:3e7,created:Date.now(),expires:null},new Blob([crypto.getRandomValues(new Uint8Array(65536)),new Uint8Array(3e7)])).then(()=>'stored',e=>e.name)")
            if r == 'stored': print('BLOCKED storage full: this browser does not apply the limit to extensions', flush=True)
            else: ok('storage full is an error, not half a clip', 'Quota' in r and l.evaluate("ClipDB.allMeta().then(a=>a.length)") == before, r)
        except Exception as e: print('BLOCKED storage full:', str(e)[:100], flush=True)
    if part in ('all', 'work'):   # the database itself refuses (simulated error, real code around it)
        clear(); p = x.html(url, CSS + V('loop.mp4'), 'Quota'); p.wait_for_function(READY); hover(p)
        w = next(w for w in reversed(x.ctx.service_workers) if 'background' in w.url); w.evaluate("() => { const P = IDBObjectStore.prototype; globalThis.__put = P.put; P.put = function () { throw new DOMException('Quota exceeded', 'QuotaExceededError') } }"); press(p, 'mp4'); t = x.wait(lambda: next((e['text'] for e in x.shadow(p) if e['cls'].startswith('toast') and re.search('full|space|storage', e['text'], re.I)), None), 30, 'a message about space'); n1 = len(w.evaluate("ClipDB.allMeta()")); w.evaluate("() => { IDBObjectStore.prototype.put = globalThis.__put }"); press(p, 'mp4'); x.wait(lambda: len(w.evaluate("ClipDB.allMeta()")) == 1, 30, 'the retry'); ok('no space (simulated): clear message, no half clip, works again after', n1 == 0, t)
    ok('no page errors', not x.errors, x.errors)
bad = [n for n, k in out if not k]; print(('FAIL ' + str(bad)) if bad else 'PASS %d checks' % len(out)); sys.exit(bool(bad))
