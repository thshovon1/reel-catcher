"""Library UI in a real browser: windowing, formats, batch, filters, tags, collections, palette, Focus. usage: library_test.py [app] [shots dir]"""
import sys, base64
from harness import *
app = sys.argv[1] if len(sys.argv) > 1 else 'extension'; shots = Path(sys.argv[2]) if len(sys.argv) > 2 else None
out = []
def ok(name, cond, info=''): out.append((name, bool(cond))); print('PASS' if cond else 'FAIL', name, info, flush=True)
PUT = """async ([id, b64s, mime, extra]) => { const u = unb64(b64s), b = new Blob([u], {type: mime}); await ClipDB.put(Object.assign({id, kind: /gif/.test(mime)?'gif':'video', mime, size: b.size, info:'', created: Date.now()-extra.n*1000, name:id,
  thumb:extra.thumb||'', src:'https://example.test/'+id, key:'k'+id, expires: Date.now()+7200000, probed: 0}, extra), b); refresh() }"""
def frame(name, t):
    r = subprocess.run(['ffmpeg','-v','error','-ss',str(t),'-i',str(media(name)),'-frames:v','1','-vf','scale=292:-2,format=yuvj420p','-c:v','mjpeg','-f','image2pipe','-'],capture_output=True); return 'data:image/jpeg;base64,'+base64.b64encode(r.stdout).decode()
with browser(app) as x:
    def put(id, src, **extra): x.sw.evaluate(PUT, [id, base64.b64encode(media(src).read_bytes()).decode(), 'image/gif' if src.endswith('gif') else 'video/mp4', {'n': len(x.clips()), 'thumb': frame(src, .5), **extra}])
    x.sw.evaluate("chrome.storage.local.set({slots: 30})")
    put('a', 'video.mp4', name='Harbour at dusk', tags='travel, sea', collection='Trips'); put('b', 'loop.mp4', name='Test pattern loop', tags='loops'); put('c', 'anim.gif', name='Small reaction', tags='reaction, travel'); put('d', 'video2.mp4', name='Fractal zoom', collection='Art')
    p = x.page('popup.html'); x.wait(lambda: all(c.get('probed') == 2 for c in x.clips()), 15, 'probe'); card = lambda n: p.locator('.card', has=p.locator(f'input[value="{n}"]'))
    until = lambda js, t=15: x.wait(lambda: p.evaluate(js), t, js[:90])       # the extension's CSP forbids Playwright's own polling
    until("document.querySelectorAll('.card .thumb[style*=url]').length===4")
    def shot(n):
        if shots: shots.mkdir(parents=True, exist_ok=True); p.wait_for_timeout(150); p.screenshot(path=str(shots / (n + '.png')))
    shot('list')
    ok('each card shows its format and offers the other', card('Harbour at dusk').locator('.fc').all_inner_texts()[:2] == ['MP4' + card('Harbour at dusk').locator('.fc i').first.inner_text(), '+ GIF'] or card('Harbour at dusk').locator('.fc.add').inner_text() == '+ GIF')
    card('Harbour at dusk').locator('.fc.add').click(); p.wait_for_selector('.fc.run', timeout=5000); shot('converting')
    until("[...document.querySelectorAll('.card')].find(c=>c.dataset.id==='a').querySelectorAll('.fc[data-file]').length===2", 40)
    kids = [c for c in x.clips() if c.get('parent') == 'a']; ok('+ GIF makes a real GIF in the same card', len(kids) == 1 and x.bytes_of(kids[0]['id'])[:3] == b'GIF' and p.locator('.card').count() == 4)
    until("document.querySelector('.fc.f-gif[aria-pressed=true]')"); ok('footer names the file to paste', '· GIF' in p.locator('#pasteName').inner_text(), p.locator('#pasteName').inner_text())
    card('Harbour at dusk').locator('.fc.f-mp4').click(); until("document.querySelector('#pasteName').textContent.endsWith('MP4')"); ok('choosing MP4 on the card selects it', x.sw.evaluate("chrome.storage.local.get('selId')")['selId'] == 'a')
    card('Harbour at dusk').locator('.fc.more').click(); p.wait_for_selector('.menu.wide'); shot('files'); ok('files menu lists both', p.locator('.menu .file').count() == 2)
    p.locator('.menu .file').nth(1).locator('[data-do=drop]').click(); until("document.querySelector('#snack').style.display==='flex'"); x.wait(lambda: len(x.clips()) == 4, 5, 'drop')
    p.locator('#snackBtn').click(); x.wait(lambda: len(x.clips()) == 5, 5, 'undo'); ok('removing one file can be undone', True)

    # cancel a conversion from the card
    card('Fractal zoom').locator('.fc.add').click(); p.locator('.fc.run').click(); until("document.querySelector('#snackText').textContent.includes('Cancelled')", 8); ok('conversion cancelled from the card, nothing added', len(x.clips()) == 5)
    # batch
    p.locator('#selBtn').click(); p.locator('#bAll').click(); shot('select'); p.locator('#bGif').click()
    until("document.querySelector('#batchText').textContent.startsWith('Made')", 60); t = p.locator('#batchText').inner_text(); shot('batch')
    ok('batch: 4 GIFs, existing ones reused', '4 of 4' in t and len([c for c in x.clips() if c['mime'] == 'image/gif']) == 4, t)
    p.locator('#batchClear').click()
    # labels
    card('Fractal zoom').click(button='right'); p.locator('.menu .label').click(); p.locator('#lbTags').fill('math, art, travel'); p.locator('#lbColl').fill('Trips'); shot('labels'); p.locator('#lbForm .go').click()
    until("[...document.querySelectorAll('.labels')].some(e=>e.textContent.includes('#math'))"); ok('tags and collection saved from one sheet', True)
    p.locator('#selBtn').click(); p.locator('#bAll').click(); p.locator('#bTags').click(); p.locator('#lbTags').fill('new, -loops'); p.locator('#lbForm .go').click()
    x.wait(lambda: all('new' in (c.get('tags') or '') for c in x.clips()), 5, 'bulk tags'); ok('bulk tags add and remove, others kept', not any('loops' in c['tags'] for c in x.clips()) and any('math' in c['tags'] for c in x.clips()))
    # filters
    p.wait_for_timeout(300); p.locator('#filterBtn').click(); p.locator('#filterBody [data-tag=travel]').click(); p.locator('#filterBody [data-coll=Trips]').click(); shot('filters'); p.keyboard.press('Escape')
    ok('collection and tag filters combine', p.locator('.card').count() == 2 and p.locator('#chips [data-off]').count() == 2, p.locator('.card').count())
    p.locator('#q').fill('fractal'); ok('search works inside filters', p.locator('.card').count() == 1); p.locator('#q').fill('')
    for _ in range(2): p.locator('#chips [data-off]').first.click()
    ok('chips remove filters', p.locator('.card').count() == 4)
    # palette
    p.keyboard.press('Control+Shift+KeyP'); p.wait_for_selector('#palette[open]'); p.keyboard.type('gallery'); shot('palette'); p.keyboard.press('Enter'); p.wait_for_selector('body.tiles'); shot('grid'); ok('palette runs a command by keyboard', True)
    p.keyboard.press('Control+Shift+KeyP'); p.keyboard.type('show list'); p.keyboard.press('Enter'); until("!document.body.classList.contains('tiles')")
    # Focus
    card('Harbour at dusk').locator('.thumb').click(); until("document.querySelector('#vMedia video')?.readyState>=2 || document.querySelector('#vMedia img')?.complete"); shot('focus')
    p.locator('#vForms .f-gif').click(); p.wait_for_selector('#vMedia img'); ok('Focus switches between the MP4 and the GIF', True); p.locator('#vForms .f-mp4').click(); until("document.querySelector('#vMedia video')?.readyState>=2")
    with p.expect_download() as d: p.locator('#vFrame').click()
    raw = Path(d.value.path()).read_bytes(); ok('frame saved at video size', raw[:4] == b'\x89PNG' and int.from_bytes(raw[16:20], 'big') == 640 and int.from_bytes(raw[20:24], 'big') == 360, d.value.suggested_filename)
    p.keyboard.press('End'); p.wait_for_timeout(100); ok('End goes to the last clip', p.locator('#vNext').is_disabled()); p.keyboard.press('Escape'); ok('Escape closes Focus, player gone', p.locator('#vMedia > *').count() == 0)
    # widths and zoom
    bad = []; p.goto(x.base + 'popup.html?panel=1'); until("document.querySelectorAll('.card').length===4")
    for w in (270, 320, 360, 400, 438, 480):
        p.set_viewport_size({'width': w, 'height': 640}); p.wait_for_timeout(80)
        r = p.evaluate("""()=>[document.documentElement.scrollWidth<=innerWidth, [...document.querySelectorAll('.card')].every(c=>{const b=c.getBoundingClientRect();return [...c.querySelectorAll('button,.meta')].every(e=>{const r=e.getBoundingClientRect();return !r.width||r.right<=b.right+1&&r.bottom<=b.bottom+1})})]""")
        if not all(r): bad.append((w, r))
        shot('w%d' % w)
    ok('no overflow from 270 to 480 px', not bad, bad)
    # scale
    x.sw.evaluate("""async () => { for (let o=0;o<10000;o+=2000) await ClipDB.putMany(Array.from({length:2000},(_,j)=>({id:'s'+(o+j),name:'Clip '+(o+j),fav:true,kind:'video',mime:'video/mp4',created:Date.now()-1e6-(o+j)*1000,size:1e6,probed:999,w:720,h:480,dur:9}))); refresh() }""")
    p.set_viewport_size({'width': 438, 'height': 600}); p.reload(); until("document.querySelector('#tabAll i')?.textContent==='10004'", 20)
    most = 0
    for y in (0, 5e4, 3e5, 7e5, 1e7, 0): p.evaluate("y=>{document.querySelector('main').scrollTop=y}", y); p.wait_for_timeout(60); most = max(most, p.locator('.card').count()); vis = p.evaluate("(()=>{const m=document.querySelector('main').getBoundingClientRect();return !!document.elementFromPoint(200,m.top+m.height/2).closest('.card')})()"); assert vis, y
    ok('10,004 clips: bounded cards, always something on screen', most <= 24, most)
    p.locator('#q').fill('clip 9999'); ok('last clip is found', p.locator('.card').count() == 1); p.locator('#q').fill('')
    # typing in a name survives a refresh and scrolling away
    n = p.locator('.card .name').first; n.click(); n.fill('Renamed'); p.evaluate("document.querySelector('main').scrollTop=90000"); p.wait_for_timeout(100); ok('editing a name survives scrolling', p.evaluate("document.activeElement.value") == 'Renamed'); p.keyboard.press('Enter'); x.wait(lambda: any(c['name'] == 'Renamed' for c in x.clips()), 5, 'rename')
    ok('no page errors', not x.errors, x.errors)
bad = [n for n, k in out if not k]; print(('FAIL ' + str(bad)) if bad else 'PASS %d checks' % len(out)); sys.exit(bool(bad))
