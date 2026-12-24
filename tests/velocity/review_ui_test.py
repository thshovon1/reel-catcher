"""Regression tests for review 4 (interface). R4-F1 = review 4, finding F1. usage: review_ui_test.py [app] [downloads|muted|names|popup|pages|buttons|all] [folder for pictures]"""
import base64, sys
from harness import *
app = sys.argv[1] if len(sys.argv) > 1 else 'extension'; part = sys.argv[2] if len(sys.argv) > 2 else 'all'; shots = Path(sys.argv[3]) if len(sys.argv) > 3 else None; out = []
def ok(name, cond, info=''): out.append((name, bool(cond))); print('PASS' if cond else 'FAIL', name, '' if cond else info, flush=True)
def shot(p, name):
    if shots: shots.mkdir(parents=True, exist_ok=True); p.screenshot(path=str(shots / (name + '.png')))
for n in ('loop.mp4', 'loop2.mp4', 'video.mp4', 'video2.mp4', 'vp9.webm', 'anim.gif', 'loop3.mp4'): media(n) if n in RECIPES else None
PUT = "async ([id, b, mime, more]) => { const f = new Blob([unb64(b)], {type: mime}); await ClipDB.put(Object.assign({id, kind: /gif/.test(mime) ? 'gif' : 'video', mime, size: f.size, info: '', created: Date.now(), name: 'Clip ' + id, thumb: '', src: '', key: '', fav: false, expires: Date.now() + 3600000, probed: 9, incog: false}, more), f) }"
# buttons in the row of a card that cover each other, are smaller than 24 pixels or lie outside the card
ROW="""() => { const bad = []; for (const c of document.querySelectorAll('.card')) { const r = [...c.querySelectorAll('.actions .fc, .actions .ib')].map(e => [e.textContent.trim().slice(0,9) || e.className, e.getBoundingClientRect()]).filter(x => x[1].width), box = c.getBoundingClientRect();
 for (const [n, a] of r) { if (a.right > box.right || a.width < 24 - .6 || a.height < 24 - .6) bad.push([c.dataset.id, n, 'small or outside', +a.width.toFixed(1), +a.height.toFixed(1)]); for (const [m, b] of r) if (a !== b && a.left < b.left && a.right > b.left + .6 && a.top < b.bottom - .6 && b.top < a.bottom - .6) bad.push([c.dataset.id, n, m, +(a.right - b.left).toFixed(1)]); }
 if (c.querySelectorAll('.fc:not(.more)').length > 1 && [...c.querySelectorAll('.fc:not(.more)')].some(e => !e.getBoundingClientRect().width)) bad.push([c.dataset.id, 'format hidden']); } return bad }"""
with serve() as url, browser(app) as x:
    def put(id, file, mime, **m): x.sw.evaluate(PUT, [id, base64.b64encode(media(file).read_bytes()).decode(), mime, m])
    def wipe(): x.sw.evaluate("async () => { await ClipDB.del((await ClipDB.allMeta()).map(c => c.id)) }")
    if part in ('downloads', 'all'):
        put('a', 'video2.mp4', 'video/mp4', name='Plain clip'); put('w', 'vp9.webm', 'video/webm', name='Webm clip', created=1e12); put('g', 'anim.gif', 'image/gif', name='أهلا وسهلا clip', created=1e12)
        TOP = "() => { const r = document.querySelector('#save').getBoundingClientRect(); return [Math.round(r.top), Math.round(r.bottom), innerHeight] }"
        for size in ((1366, 677), (1200, 760), (1536, 730), (1920, 950), (1024, 560)):
            p = x.page('downloads.html', size); p.wait_for_selector('.row input'); p.wait_for_timeout(250); seen = set(); last = []
            p.evaluate("() => { window.L = []; const f = () => { const y = Math.round(document.querySelector('#save').getBoundingClientRect().top); if (L[L.length - 1] !== y) L.push(y); requestAnimationFrame(f) }; f() }")
            for prof in ('0', 'compat', 'full', 'audio'):
                p.select_option('#profile', prof); p.wait_for_timeout(60); r = p.evaluate(TOP); last.append(r[1] <= r[2] and r[0] >= 0)
            p.select_option('#profile', '0'); ok('R4-F1 Downloads at %d×%d: the Download button is always in reach' % size, all(last), last)
            p.wait_for_timeout(100); p.evaluate("L.length = 0"); p.locator('.row:has-text("Webm") input').click(); x.wait(lambda: p.evaluate("!document.querySelector('#check').hidden"), 15, 'the check'); p.wait_for_timeout(200)
            ys = p.evaluate('L'); ok('R4-F2 … and does not move when the check of the clip arrives', max(ys) - min(ys) <= 1 if ys else True, ys)
            shot(p, 'downloads-%d' % size[0]); p.close()
        p = x.page('downloads.html', (600, 700)); p.wait_for_selector('.row input'); p.locator('.row:has-text("Webm") input').click(); p.wait_for_timeout(900); p.evaluate("document.querySelector('.summary').scrollIntoView()"); p.wait_for_timeout(200); r = p.evaluate(TOP); ok('R4-F1 in a narrow window it is on the screen with the settings', 0 <= r[0] and r[1] <= r[2], r); ok('no sideways scrolling', p.evaluate("document.documentElement.scrollWidth <= innerWidth")); shot(p, 'downloads-600')
        t = p.evaluate("[...document.querySelector('#profile').options].filter(o => o.value).map(o => o.textContent)"); ok('R4-F10 every kind of processing says what it makes', all(any(w in o for w in ('MP4', 'WAV', 'Original', 'Fit ')) for o in t), t)
        p.select_option('#form', 'gif'); a = p.is_visible('#missing'); p.select_option('#profile', 'compat'); ok('R4-F12 a choice without effect is not shown', a and not p.is_visible('#missing'))
        ok('R4-F13 names in Arabic or Hebrew are written the right way round', p.locator('.row strong').first.get_attribute('dir') == 'auto'); p.close(); wipe()
    if part in ('muted', 'all'):
        put('g', 'anim.gif', 'image/gif', name='Only a GIF'); put('s', 'loop.mp4', 'video/mp4', name='Silent loop', created=1e12); put('v', 'video2.mp4', 'video/mp4', name='With sound', created=1e11)
        p = x.page('downloads.html', (1366, 900)); p.wait_for_selector('.row input'); p.select_option('#profile', 'muted'); p.click('#all')
        got = []; p.on('download', lambda d: got.append(d)); p.click('#save'); x.wait(lambda: 'Handed' in p.inner_text('#status') or 'failed' in p.inner_text('#status'), 60, 'the files'); t = p.inner_text('#comparisons'); ok('R4-F4 Muted MP4 of a GIF: made, not refused', 'made from the GIF' in t and 'failed' not in p.inner_text('#status'), [t, p.inner_text('#status')])
        ok('R4-F4 a clip without sound is not said to have lost it', 'Silent loop · had no sound already' in t and 'With sound · sound removed' in t, t); shot(p, 'downloads-muted'); p.close()
        n = x.sw.evaluate("ClipDB.allMeta().then(l => l.filter(c => c.parent === 's').length)"); ok('… and no needless copy of it is added to the library', n == 0, n)
        q = x.page('downloads.html'); r = q.evaluate("async () => { const w = new Worker('worker.js'), blob = await ClipDB.getData('v'), r = await new Promise(ok => { w.onmessage = e => { if (e.data.type !== 'progress') ok(e.data) }; w.postMessage({op: 'convert', job: 'j', blob, to: 'mp4', compat: 'full'}) }); return [r.ok, r.info || r.reason] }"); ok('R4-F3 H.264 + AAC, fully rebuilt in a browser that cannot write AAC: works, the sound is copied', r[0] and ('copied' in r[1] or '+ AAC' in r[1]), r); q.close(); wipe()
    if part in ('names', 'all'):                      # a WebM is called WebM wherever a file is named, and can be pasted as a real MP4
        put('w', 'vp9.webm', 'video/webm', name='Recorded', w=320, h=180); put('wg', 'anim.gif', 'image/gif', parent='w', created=1e12); x.sw.evaluate("() => refresh()"); time.sleep(.3)
        p = x.page('popup.html?panel=1', (400, 760)); p.wait_for_selector('.card[data-id=w]'); p.wait_for_timeout(300); c = p.locator('.card[data-id=w]')
        ok('the card says WebM, not MP4', 'WebM' in c.inner_text() and 'MP4' not in c.inner_text(), c.inner_text()); c.locator('.dots').click(); p.wait_for_timeout(200); m = p.locator('.menu').last.inner_text(); ok('the menu says Download WebM and offers Paste as MP4', 'Download WebM' in m and 'Paste as MP4' in m, m); p.keyboard.press('Escape')
        c.locator('.dots').click(); p.locator('.menu button:has-text("Files and formats")').last.click(); p.wait_for_timeout(200); m = p.inner_text('.menu.wide'); ok('the list of files says WebM and GIF', 'WebM' in m and 'GIF' in m, m); p.keyboard.press('Escape')
        put('m', 'loop.mp4', 'video/mp4', name='Both formats', created=1e12); put('mg', 'anim.gif', 'image/gif', parent='m'); put('o', 'loop.mp4', 'video/mp4', name='One format', created=1e11); x.sw.evaluate("() => { refresh(); bumpRev() }"); p.reload(); p.wait_for_selector('.card[data-id=o]'); p.wait_for_timeout(200)
        for run in (False, True):
            if run: p.evaluate("() => { for (const id of ['w', 'o']) { busy.set(id, {form: 'gif', p: 1}); document.querySelector(`.card[data-id=${id}] .forms`).outerHTML = formChips(current.get(id)) } }")
            bad = {}
            for w in range(280, 461, 5):
                p.set_viewport_size({'width': w, 'height': 760}); p.wait_for_timeout(30); b = p.evaluate(ROW)
                if b: bad[w] = b[:3]
            ok('no button of a card covers another one, 280 to 460 pixels wide' + (', while a GIF is made' if run else ''), not bad, bad)
        p.set_viewport_size({'width': 400, 'height': 760}); p.click('#viewBtn'); p.wait_for_timeout(300); bad = {}
        for run in (False, True):
            if run: p.evaluate("() => { for (const id of ['w', 'o']) { busy.set(id, {form: 'gif', p: 1}); document.querySelector(`.card[data-id=${id}] .forms`).outerHTML = formChips(current.get(id)) } }")
            else: p.evaluate("() => { for (const id of ['w', 'o']) { busy.delete(id); document.querySelector(`.card[data-id=${id}] .forms`).outerHTML = formChips(current.get(id)) } }")
            for w in range(300, 521, 10):
                p.set_viewport_size({'width': w, 'height': 760}); p.wait_for_timeout(40); b = p.evaluate(ROW)
                if b: bad[(w, run)] = b[:3]
        ok('… nor in the gallery', not bad, bad); x.sw.evaluate("chrome.storage.local.set({view: 'list'})")
        p.close(); x.sw.evaluate("ClipDB.del(['m', 'mg', 'o'])")
        x.sw.evaluate("chrome.storage.local.set({gifPreset: 'high', workMode: 'performance', ctrlStyle: 'compact', defForm: 'gif'})"); q = x.page('popup.html', (438, 590)); q.wait_for_timeout(500); n = len(x.errors); q.evaluate("document.querySelector('#settings').showPopover()"); q.wait_for_timeout(300)
        v = q.evaluate("['qForm', 'qGif', 'qMode', 'qStyle'].map(i => document.getElementById(i).value)"); w = x.sw.evaluate("chrome.storage.local.get(['defForm', 'gifPreset', 'workMode', 'ctrlStyle']).then(o => [o.defForm, o.gifPreset, o.workMode, o.ctrlStyle])"); ok('quick settings open without an error and show the saved choices', len(x.errors) == n and v == w, [x.errors[n:], v, w]); q.close()
        d = x.page('downloads.html', (1200, 800)); d.wait_for_selector('.row-main, .row strong'); t = d.locator('.row:has(strong)').first.inner_text(); ok('Downloads says WebM', 'WebM' in t and 'MP4' not in t, t); d.close(); wipe()
    if part in ('popup', 'all'):
        for i in range(6): put('c%d' % i, 'loop.mp4', 'video/mp4', created=int(time.time() * 1000) - i * 1000, name='Clip number %d' % i)
        put('g0', 'anim.gif', 'image/gif', parent='c0'); x.sw.evaluate("() => refresh()"); time.sleep(.3)
        p = x.page('popup.html?panel=1', (400, 760)); p.wait_for_selector('.card[data-id=c1]'); p.wait_for_timeout(300); p.evaluate("() => { window.sent = []; const o = chrome.runtime.sendMessage.bind(chrome.runtime); chrome.runtime.sendMessage = (m, ...a) => { if (['pasteActive', 'paste', 'quickPaste', 'discard'].includes(m?.type)) sent.push(m.type + ':' + m.id); return o(m, ...a) } }")
        at = lambda: p.evaluate("() => { const e = document.activeElement; return [e.closest('.card')?.dataset.id || '', e.className || e.tagName, e.dataset.file || ''] }")
        p.locator('.card[data-id=c1] .fav').focus(); p.keyboard.press('Enter'); p.wait_for_timeout(500); r = at(); ok('R4-F6 Enter on the star: the keyboard stays on the star of that clip', r[0] == 'c1' and 'fav' in r[1], r)
        p.keyboard.press('Enter'); p.wait_for_timeout(400); ok('… and Enter again takes the star back instead of pasting a clip', p.evaluate('sent') == [] and x.sw.evaluate("ClipDB.getMeta('c1').then(c => !c.fav)"), p.evaluate('sent'))
        p.locator('.card[data-id=c0] [data-file=g0]').focus(); p.keyboard.press('Enter'); p.wait_for_timeout(500); r = at(); ok('R4-F6 Enter on a format: stays there', r[0] == 'c0' and r[2] == 'g0', r); p.keyboard.press('Enter'); p.wait_for_timeout(300); ok('… and Enter again pastes nothing', p.evaluate('sent') == [], p.evaluate('sent'))
        p.locator('.card[data-id=c3] .dots').focus(); p.keyboard.press('Enter'); p.wait_for_timeout(150); p.locator('.menu .del').focus(); p.keyboard.press('Enter'); p.wait_for_timeout(600); r = at(); ok('R4-F6 after deleting a clip the keyboard is on the clip that took its place', r[0] == 'c4' and p.evaluate('sent') == ['discard:c3'], [r, p.evaluate('sent')])
        p.focus('#filterBtn'); p.keyboard.press('Enter'); p.wait_for_timeout(250); p.locator('#filterBody [data-form=gif]').focus(); p.keyboard.press('Enter'); p.wait_for_timeout(400); r = p.evaluate("document.activeElement.dataset.form"); ok('R4-F6 a filter keeps the keyboard', r == 'gif', r); p.keyboard.press('Enter'); p.wait_for_timeout(200); p.keyboard.press('Escape')
        html = (Path(app) / 'popup.html').read_text().split('id="tabFav"')[1].split('>')[1].split('<')[0]; ok('R4-F13 the tab is called the same before and after loading', html in p.inner_text('#tabFav'), [html, p.inner_text('#tabFav')])
        ok('R4-F13 names take their own writing direction', p.locator('.card .name').first.get_attribute('dir') == 'auto'); p.close(); wipe()
    if part in ('pages', 'all'):
        put('c1', 'video2.mp4', 'video/mp4', name='One')
        for w in (1280, 1093, 1024, 950, 910, 853, 520):
            p = x.page('editor.html?id=c1', (w, 700)); p.wait_for_timeout(350); r = p.evaluate("document.querySelector('#capText').getBoundingClientRect().width"); ok('R4-F5 Clip Studio, %d wide: the caption field can be used (%d px)' % (w, r), r > 150, r); shot(p, 'studio-%d' % w) if w == 1024 else None; p.close()
        for w in (1000, 420):
            p = x.page('options.html#system', (w, 900)); p.wait_for_timeout(300); r = p.evaluate("() => { const b = document.querySelector('#updNow'), q = b.getBoundingClientRect(); return [b.scrollWidth <= b.clientWidth, q.right <= innerWidth, q.height < 50, document.documentElement.scrollWidth <= innerWidth] }"); ok('R4-F13 "Check now" fits its button at %d' % w, all(r), r); p.close()
        p = x.page('options.html', (1000, 900)); p.wait_for_timeout(300); t = p.evaluate("document.querySelector('#gifQ').closest('.set').querySelector('.tip').textContent"); want = x.sw.evaluate("['std', 'high', 'max'].map(q => RCFormats.recipeOf({gifPreset: '', gifQ: q}).side)"); ok('R4-F8 / R1-M15 the GIF tip states the sizes that are really made', all(str(s) in t for s in want) and '1080p' not in t, [t, want])
        t = p.evaluate("document.querySelector('#gifPreset').options[0].textContent"); ok('R4-F13 a new installation does not speak of older versions', '5.0' not in t and 'Balanced' in t, t); p.close(); wipe()
    if part in ('buttons', 'all'):
        V = lambda f, w, h: '<video src="/%s" autoplay loop muted width=%d height=%d style="object-fit:cover;display:block"></video>' % (f, w, h)
        def btns(p): return [(e['text'], [round(q) for q in e['box']]) for e in x.shadow(p) if e['tag'] == 'button' and e['box'] and e['box'][2] > 0 and e['cls'].startswith(('btn', 'gbtn'))]
        for name, body, size, at in (('a small player at the right edge', '<style>body{margin:0}</style><div style="position:absolute;left:450px;top:20px">' + V('loop.mp4', 110, 110) + '</div>', (560, 240), (490, 100)), ('a player partly outside', '<style>body{margin:0;overflow:hidden}</style><div style="position:absolute;left:420px;top:20px">' + V('loop.mp4', 300, 170) + '</div>', (560, 240), (480, 100)), ('a player at the left edge', '<style>body{margin:0;overflow:hidden}</style><div style="position:absolute;left:-60px;top:20px">' + V('loop.mp4', 240, 170) + '</div>', (560, 240), (60, 100)), ('a wide player', '<style>body{margin:0}</style>' + V('loop.mp4', 480, 270), (700, 400), (200, 100))):
            p = x.html(url, body); p.set_viewport_size({'width': size[0], 'height': size[1]}); p.wait_for_timeout(500); p.mouse.move(*at); p.mouse.move(at[0] + 6, at[1] + 6); x.wait(lambda: btns(p), 8, 'the buttons'); p.wait_for_timeout(500); b = btns(p)
            ok('R4-F7 %s: every button is inside the window' % name, b and all(q[0] >= 0 and q[1] >= 0 and q[0] + q[2] <= size[0] and q[1] + q[3] <= size[1] for _, q in b), b)
            if name == 'a wide player': ok('… and a wide one still shows MP4, GIF and the menu', [t for t, _ in b] == ['↓ Video', '↓ GIF', '•••'] or [t for t, _ in b] == ['↓ MP4', '↓ GIF', '•••'], b)
            shot(p, 'buttons-' + name.replace(' ', '-')); p.close()
        p = x.html(url, '<style>body{margin:0}</style><div style="display:flex;gap:8px;padding:8px;width:440px">' + ''.join(V(f, 100, 100) for f in ('loop.mp4', 'loop2.mp4', 'video2.mp4')) + '</div>'); p.set_viewport_size({'width': 440, 'height': 300}); p.wait_for_timeout(500); p.mouse.move(50, 80); p.mouse.move(55, 85); x.wait(lambda: btns(p), 8, 'the buttons'); p.wait_for_timeout(500); b = btns(p); ok('R4-F7 small players side by side: the button names its format', b[0][0] in ('↓ MP4', '↓ Video', '✓ MP4', '✓ Video'), b); ok('R4-F7 small players side by side: no format button lies over the next clip', all(q[0] + q[2] <= 116 + 60 for _, q in b) and not any('GIF' in t for t, _ in b), b); shot(p, 'buttons-small-row'); p.close()
    ok('no page errors', not x.errors, x.errors)
bad = [n for n, c in out if not c]; print('FAIL %d: %s' % (len(bad), bad) if bad else 'PASS %d checks' % len(out)); sys.exit(bool(bad))
