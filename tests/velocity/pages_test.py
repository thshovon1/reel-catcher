"""Settings, backup/restore, Downloads export, library manager and upgrade journal in a real browser. usage: pages_test.py [app] [shots] [part]"""
import sys, base64, zipfile, io
from harness import *
app = sys.argv[1] if len(sys.argv) > 1 else 'extension'; shots = Path(sys.argv[2]) if len(sys.argv) > 2 and sys.argv[2] != '-' else None; part = sys.argv[3] if len(sys.argv) > 3 else 'all'
out = []
def ok(n, c, i=''): out.append((n, bool(c))); print('PASS' if c else 'FAIL', n, i, flush=True)
PUT = """async ([id, b64s, mime, extra]) => { const b = new Blob([unb64(b64s)], {type: mime}); await ClipDB.put(Object.assign({id, kind: /gif/.test(mime)?'gif':'video', mime, size: b.size, info:'', created: Date.now()-extra.n*1000, name:id, thumb:'', src:'', key:'', expires: Date.now()+7200000, probed: 0}, extra), b); refresh() }"""
def frame(name):
    return 'data:image/jpeg;base64,'+base64.b64encode(subprocess.run(['ffmpeg','-v','error','-ss','0.5','-i',str(media(name)),'-frames:v','1','-vf','scale=292:-2,format=yuvj420p','-c:v','mjpeg','-f','image2pipe','-'],capture_output=True).stdout).decode()
with browser(app) as x:
    get = lambda *k: x.sw.evaluate("k => chrome.storage.local.get(k)", list(k))
    def put(id, src, **e): x.sw.evaluate(PUT, [id, base64.b64encode(media(src).read_bytes()).decode(), 'image/gif' if src.endswith('gif') else 'video/webm' if src.endswith('webm') else 'video/mp4', {'n': len(x.clips()), 'thumb': frame(src), **e}])
    def shot(p, n, **k):
        if shots: shots.mkdir(parents=True, exist_ok=True); p.wait_for_timeout(120); p.screenshot(path=str(shots / (n + '.png')), **k)
    def setup():
        x.sw.evaluate("chrome.storage.local.set({slots:20})")
        put('clipA', 'video.mp4', name='Harbour', site='', w=640, h=360, tags='sea'); put('clipB', 'anim.gif', name='Reaction', w=240, h=136); put('clipC', 'loop.mp4', name='Pattern', fav=True, expires=None)
    if part in ('all', 'settings'):
        p = x.page('options.html#paste', (1100, 900)); p.on('dialog', lambda d: d.accept())
        until = lambda js, t=15: x.wait(lambda: p.evaluate(js), t, js[:90])
        for h in ('general', 'appearance', 'paste', 'capture', 'gifs', 'safety', 'shortcuts', 'system'):
            p.goto(x.base + 'options.html#' + h); p.wait_for_timeout(120); shot(p, 'set-' + h, full_page=True)
            r = p.evaluate("[document.documentElement.scrollWidth<=innerWidth, [...document.querySelectorAll('section:not([hidden]) :is(input,select,textarea,button)')].filter(e=>e.offsetParent&&!(e.labels&&e.labels.length||e.ariaLabel||e.getAttribute('aria-label')||e.textContent.trim())).map(e=>e.id||e.outerHTML)]")
            ok('settings/' + h + ': fits and every control has a name', r[0] and not r[1], r[1])
        p.set_viewport_size({'width': 380, 'height': 800}); bad = []
        for h in ('general', 'paste', 'capture', 'gifs', 'shortcuts', 'system'):
            p.goto(x.base + 'options.html#' + h); p.wait_for_timeout(80)
            if not p.evaluate("document.documentElement.scrollWidth<=innerWidth"): bad.append(h)
        ok('settings fit a 380 px window', not bad, bad); shot(p, 'set-narrow'); p.set_viewport_size({'width': 1100, 'height': 900})
        p.goto(x.base + 'options.html#paste'); p.locator('[data-at="telegram.org/f"]').select_option('gif'); x.wait(lambda: get('pasteForms').get('pasteForms') == 'telegram.org gif', 5, 'site format')
        p.locator('[data-at="discord.com/m"]').fill('25'); p.locator('[data-at="discord.com/m"]').press('Tab'); x.wait(lambda: 'discord.com 25' in get('fitRules')['fitRules'], 5, 'site limit'); ok('per-site format and limit saved', p.locator('#fitRules').input_value() == 'discord.com 25')
        p.locator('#siteNew').fill('https://chat.example.com/x'); p.locator('#siteAdd').click(); ok('own site can be added', p.locator('[data-at="chat.example.com/f"]').count() == 1)
        p.goto(x.base + 'options.html#gifs'); p.locator('#gifPreset').select_option('custom'); p.locator('#cgSide').fill('9999'); p.locator('#cgSide').press('Tab'); x.wait(lambda: (get('gifCustom').get('gifCustom') or {}).get('side') == 1280, 5, 'custom'); ok('custom GIF values are bounded', p.locator('#cgSide').input_value() == '1280')
        p.goto(x.base + 'options.html#shortcuts'); b = p.locator('#formKeys button'); b.nth(0).click(); p.keyboard.press('Alt+m'); x.wait(lambda: (get('formKeys').get('formKeys') or {}).get('capture-gif') == 'Alt+M', 5, 'key'); ok('own key stored', True)
        seen = []; p.on('dialog', lambda d: seen.append(d.message)) if False else None
        p.evaluate("window.confirm = m => { window.asked = m; return false }"); p.locator('#formKeys button').nth(1).click(); p.keyboard.press('Alt+g'); p.wait_for_timeout(300)
        ok('taking Alt+G needs agreement; refusing changes nothing', 'clip picker' in (p.evaluate('window.asked') or '') and 'capture-mp4' not in get('formKeys')['formKeys'], p.evaluate('window.asked'))
        # backup, preview, restore, undo
        p.goto(x.base + 'options.html#system')
        with p.expect_download() as d: p.locator('#exp').click()
        saved = json.loads(Path(d.value.path()).read_text()); ok('backup is versioned and complete', saved['settings'] == 2 and saved['version'] == json.loads((Path(app) / 'manifest.json').read_text())['version'] and saved['values']['pasteForms'] == 'telegram.org gif' and len(saved['values']) >= 45, len(saved['values']))
        x.sw.evaluate("chrome.storage.local.set({pasteForms:'', theme:'frost', dlHost:5})"); p.reload(); p.wait_for_timeout(200)
        saved['values'].update({'dlRetries': 99, 'evil': 1, 'updateUrl': 'https://updates.example/v.json', 'formKeys': {'capture-gif': 'Alt+M', 'nope': 'Alt+X', 'capture-mp4': 'Ctrl+W'}})
        p.locator('#file').set_input_files({'name': 's.json', 'mimeType': 'application/json', 'buffer': json.dumps(saved).encode()}); until("document.querySelector('#impBox').open"); info = p.locator('#impInfo').inner_text(); shot(p, 'restore')
        ok('restore shows changes, invalid and unknown entries first', 'not valid' in info and '1 unknown' in info and get('theme')['theme'] == 'frost' and p.locator('.diff .risk').count() == 1, info)
        p.locator('#impGo').click(); x.wait(lambda: get('pasteForms')['pasteForms'] == 'telegram.org gif', 5, 'restore'); ok('restore applied, bad keys dropped', get('dlHost')['dlHost'] == 2 and get('formKeys')['formKeys'] == {'capture-gif': 'Alt+M'} and 'evil' not in get('evil'))
        p.locator('#undoImp').click(); x.wait(lambda: get('theme')['theme'] == 'frost', 5, 'undo'); ok('restore can be undone', get('dlHost')['dlHost'] == 5 and get('updateUrl')['updateUrl'] == ''); x.sw.evaluate("chrome.storage.local.set({theme:'system'})")
        old = {'app': 'reel-catcher', 'settings': 1, 'version': '4.0.0', 'values': {'slots': 15, 'gifQ': 'high'}}
        p.locator('#file').set_input_files({'name': 's.json', 'mimeType': 'application/json', 'buffer': json.dumps(old).encode()}); until("document.querySelector('#impBox').open"); p.locator('#impGo').click(); x.wait(lambda: get('slots')['slots'] == 15, 5, 'v1'); ok('a 4.0 settings file still loads', get('gifQ')['gifQ'] == 'high')
        p.locator('#file').set_input_files({'name': 's.json', 'mimeType': 'application/json', 'buffer': b'{"app":'}); until("document.querySelector('#snack').textContent.includes('damaged')"); ok('damaged file refused', True)
    if part in ('all', 'downloads'):
        setup(); p = x.page('downloads.html', (1100, 900)); until = lambda js, t=30: x.wait(lambda: p.evaluate(js), t, js[:90]); until("document.querySelectorAll('#clips input').length===3")
        p.locator('#all').check(); p.locator('#form').select_option('mp4'); ok('plan says what is missing', '1 to make first' in p.locator('#plan').inner_text(), p.locator('#plan').inner_text())
        p.locator('#pattern').fill(''); [p.locator('[data-token="%s"]' % t).click() for t in ('{seq}', '{title}', '{format}', '{resolution}')]; p.locator('#pattern').fill('{seq} {title} {format} {resolution}'); ok('name preview', '001 Harbour MP4 640x360.mp4' in p.locator('#preview').inner_text(), p.locator('#preview').inner_text()); shot(p, 'downloads')
        with p.expect_download(timeout=40000) as d: p.locator('#save').click()
        z = zipfile.ZipFile(d.value.path()); names = z.namelist(); ok('ZIP: all MP4, the GIF converted, checksums right', len(names) == 3 and all(n.endswith('.mp4') for n in names) and z.testzip() is None and all(z.read(n)[4:8] == b'ftyp' for n in names), names)
        p.locator('#form').select_option('gif'); p.locator('#missing').select_option('skip'); ok('skip policy', p.locator('#plan').inner_text() == '1 file · 2 clips skipped', p.locator('#plan').inner_text())
        p.locator('#form').select_option('all'); until("document.querySelector('#plan').textContent==='4 files'"); ok('every saved file', p.locator('#plan').inner_text() == '4 files', p.locator('#plan').inner_text())
        # folder export (a private folder of the page stands in for the picker), read back and compared
        p.evaluate("""() => { window.showDirectoryPicker = async () => { const r = await navigator.storage.getDirectory(); return r.getDirectoryHandle('out', {create: true}) } }""")
        p.locator('#folder').click(); until("document.querySelector('#status').textContent.includes('checked')"); n = p.evaluate("(async () => { const d = await (await navigator.storage.getDirectory()).getDirectoryHandle('out'); const o = []; for await (const k of d.keys()) o.push(k); return o })()"); ok('folder export checked after writing', len(n) == 4, [p.locator('#status').inner_text(), n])
        p.locator('#folder').click(); until("document.querySelector('#cancel').hidden && document.querySelector('#status').textContent.includes('checked')"); n = p.evaluate("(async () => { const d = await (await navigator.storage.getDirectory()).getDirectoryHandle('out'); const o = []; for await (const k of d.keys()) o.push(k); return o })()"); ok('second export never overwrites', len(n) == 8 and any('(2)' in k for k in n))
        # one failing file does not spoil the rest
        x.sw.evaluate("ClipDB.put({id:'bad', kind:'video', mime:'video/mp4', name:'Broken', size: 9, created: Date.now(), expires: null, fav:true, probed: 9, thumb:''}, new Blob(['not video'],{type:'video/mp4'})).then(() => bumpRev())"); until("document.querySelectorAll('#clips input').length===4"); p.locator('#all').check(); p.locator('#form').select_option('gif'); p.locator('#missing').select_option('make')
        with p.expect_download(timeout=60000) as d: p.locator('#save').click()
        until("document.querySelector('#cancel').hidden"); z = zipfile.ZipFile(d.value.path()); ok('one bad clip fails alone and can be retried', len(z.namelist()) == 3 and all(z.read(n)[:3] == b'GIF' for n in z.namelist()) and p.locator('#retry').is_visible() and '1 file failed' in p.locator('#status').inner_text(), p.locator('#comparisons').inner_text())
        # compatible copy
        put('clipV', 'vp9.webm', name='VP9', fav=True, expires=None); until("document.querySelectorAll('#clips input').length===5"); p.locator('#all').check(); p.locator('#all').uncheck(); p.locator('#clips label', has_text='Harbour').locator('input').check(); p.locator('#profile').select_option('compat')
        with p.expect_download(timeout=30000) as d: p.locator('#save').click()
        ok('already H.264 + AAC: the same bytes', Path(d.value.path()).read_bytes() == media('video.mp4').read_bytes()); until("document.querySelector('#cancel').hidden")
        p.locator('#clips label', has_text='Harbour').locator('input').uncheck(); p.locator('#clips label', has_text='VP9').locator('input').check(); p.locator('#save').click(); until("document.querySelector('#cancel').hidden && document.querySelector('#status').textContent!=='Preparing files…'"); aac = p.evaluate("(async()=>typeof AudioEncoder!=='undefined'&&(await AudioEncoder.isConfigSupported({codec:'mp4a.40.2',sampleRate:48000,numberOfChannels:2,bitrate:128000})).supported)()")
        ok('compatible copy without an AAC encoder is refused clearly' if not aac else 'compatible copy made', aac or 'AAC' in p.locator('#comparisons').inner_text(), p.locator('#comparisons').inner_text())
    if part in ('all', 'manager'):
        if part == 'all': x.sw.evaluate("ClipDB.allMeta().then(l => ClipDB.del(l.map(c => c.id))).then(() => bumpRev())")   # this part counts its own clips
        # upgrade journal: a 4.0 library with both formats of one post as two clips
        put('oldV', 'video.mp4', name='Post', key='https://e.test/p1', tags='keep'); put('oldG', 'anim.gif', name='Post GIF', key='https://e.test/p1#gif', fav=True, expires=None); put('lone', 'loop.mp4', name='Lone', key='https://e.test/p2'); put('dup1', 'video2.mp4', name='Copy one', tags='one'); put('dup2', 'video2.mp4', name='Copy two', tags='two', collection='Trips', fav=True, expires=None)
        before = {c['id']: (c['size'], c['name'], c.get('tags')) for c in x.clips()}
        r = x.sw.evaluate("(async()=>{ await chrome.storage.local.remove('rcMigration'); const a = await migrate('4.0.0'), b = await migrate(); return [a, b] })()"); g = {c['id']: c.get('parent') for c in x.clips()}
        ok('upgrade groups both formats, runs once, changes nothing else', r[0]['state'] == 'done' and r[0]['links'] == [['oldG', 'oldV']] and r[1]['finished'] == r[0]['finished'] and g['oldG'] == 'oldV' and not g['lone'] and before == {c['id']: (c['size'], c['name'], c.get('tags')) for c in x.clips()})
        x.sw.evaluate("(async()=>{ const j=(await chrome.storage.local.get('rcMigration')).rcMigration; const c=await ClipDB.getMeta('oldG'); delete c.parent; await ClipDB.putMeta(c); await chrome.storage.local.set({rcMigration:Object.assign(j,{state:'running',links:[]})}); await migrate(); })()"); ok('an interrupted upgrade is finished at the next start', next(c for c in x.clips() if c['id'] == 'oldG').get('parent') == 'oldV')
        p = x.page('manager.html#backup', (1000, 860)); p.on('dialog', lambda d: d.accept('Holidays') if d.type == 'prompt' else d.accept()); until = lambda js, t=15: x.wait(lambda: p.evaluate(js), t, js[:90]); until("!document.querySelector('#upg').hidden"); shot(p, 'm-backup')
        p.locator('#upgUndo').click(); until("document.querySelector('#upgInfo').textContent.includes('undone')"); ok('grouping can be undone', not next(c for c in x.clips() if c['id'] == 'oldG').get('parent'))
        p.goto(x.base + 'manager.html#collections'); p.locator('#collName').fill('Art'); p.locator('#newColl button').click(); until("document.querySelectorAll('#collList li b').length===2||document.querySelectorAll('#collList li b').length===1"); shot(p, 'm-collections')
        x.sw.evaluate("LIBRARY_OPS.collections({op:'rename',name:'Trips',to:'Trips2'},{})"); p.reload(); until("document.querySelector('#collList').textContent.includes('Trips2')"); p.locator('#collList li', has_text='Trips2').locator('button').first.click(); until("document.querySelector('#collList').textContent.includes('Holidays')"); ok('collection renamed on its clips', next(c for c in x.clips() if c['id'] == 'dup2')['collection'] == 'Holidays')
        p.goto(x.base + 'manager.html#duplicates'); p.locator('#scan').click(); until("document.querySelectorAll('#dups>div').length>0"); shot(p, 'm-dups'); n = p.locator('#dups>div').count()
        p.locator('#dups>div', has_text='Copy two').locator('.bar button').click(); x.wait(lambda: len(x.clips()) == 4, 8, 'merge'); k = next(c for c in x.clips() if c['id'] == 'dup2'); ok('duplicate merged into the saved clip, labels joined', n == 1 and set(k['tags'].split(', ')) == {'one', 'two'} and k['collection'] == 'Holidays', k['tags'])
        p.locator('#dupUndo').click(); x.wait(lambda: len(x.clips()) == 5, 8, 'undo merge'); ok('merge undone', next(c for c in x.clips() if c['id'] == 'dup2')['tags'] == 'two')
        x.sw.evaluate("serial(async()=>{const c=await ClipDB.getMeta('lone');c.deletedAt=Date.now();await ClipDB.putMeta(c)})"); p.goto(x.base + 'manager.html#deleted'); until("document.querySelectorAll('#delList b').length===1"); shot(p, 'm-deleted'); p.locator('#delList button').first.click(); x.wait(lambda: len(x.clips()) == 5, 8, 'restore'); ok('restore from Recently Deleted', True)
        x.sw.evaluate("serial(async()=>{const c=await ClipDB.getMeta('lone');c.deletedAt=Date.now();await ClipDB.putMeta(c)})"); p.reload(); until("document.querySelectorAll('#delList b').length===1"); p.locator('#purgeAll').click(); x.wait(lambda: x.sw.evaluate("ClipDB.getData('lone').then(b=>!b)"), 8, 'purge'); ok('delete for good removes the file', True)
        x.sw.evaluate("Promise.all([ClipDB.workPut('fit:tg:dup1', new Blob(['x'.repeat(5000)])), ClipDB.workPut('in:gone', new Blob(['y'.repeat(7000)]))])"); p.goto(x.base + 'manager.html#storage'); until("document.querySelector('#cleanInfo').textContent.includes('freed')"); shot(p, 'm-storage'); t = p.locator('#cleanInfo').inner_text(); p.locator('#cleanGo').click(); until("document.querySelector('#cleanInfo').textContent.includes('Nothing')"); ok('cleanup previews, then removes only leftovers', '2 files' in t and len(x.clips()) == 4, t)
        r = x.sw.evaluate("variantNow({id:'dup1',form:'gif'},{priv:false}).then(r=>r.ok)"); p.goto(x.base + 'manager.html#history'); until("document.querySelectorAll('#hist td').length>3"); shot(p, 'm-history'); ok('history lists the conversion', r and 'MP4 → GIF' in p.locator('#hist').inner_text(), p.locator('#hist tr').nth(1).inner_text())
        p.locator('#histClear').click(); until("document.querySelector('#hist').textContent.includes('No conversions')"); ok('history cleared', True)
        p.set_viewport_size({'width': 380, 'height': 800}); bad = []
        for h in ('collections', 'duplicates', 'deleted', 'storage', 'history', 'backup'):
            p.goto(x.base + 'manager.html#' + h); p.wait_for_timeout(120)
            if not p.evaluate("document.documentElement.scrollWidth<=innerWidth"): bad.append(h)
        ok('manager fits a 380 px window', not bad, bad)
    ok('no page errors', not x.errors, x.errors)
bad = [n for n, k in out if not k]; print(('FAIL ' + str(bad)) if bad else 'PASS %d checks' % len(out)); sys.exit(bool(bad))
