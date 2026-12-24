"""Regression tests for the defects the independent reviewers of 5.0.1 confirmed. Each check names its finding (R3-F1 = review 3, F1).
Synthetic pages and files only. usage: review_test.py [app] [frames|chat|fields|proof|clips|media|net|port|first|restart|all]"""
import base64, sys
from collections import Counter
from harness import *
app = sys.argv[1] if len(sys.argv) > 1 else 'extension'; part = sys.argv[2] if len(sys.argv) > 2 else 'all'; out = []
def ok(name, cond, info=''): out.append((name, bool(cond))); print('PASS' if cond else 'FAIL', name, '' if cond else info, flush=True)
for n in ('loop.mp4', 'loop2.mp4', 'video.mp4', 'video2.mp4', 'anim.gif', 'big.mp4'): media(n)
asked = Counter(); FAIL = {}; _get = Handler.do_GET                    # name -> (delay, status) for the extension's own requests
BIG = bytes(range(256)) * 24000                    # 6 MB
def cut(name):                                     # files as a broken connection leaves them, and complete ones with something behind them
    mp4 = media('video.mp4').read_bytes(); f = MEDIA / 'r-frag.mp4'
    if not f.exists(): ff('-i', media('video.mp4'), '-c', 'copy', '-movflags', '+frag_keyframe+empty_moov+default_base_moof+global_sidx', '-frag_duration', '500000', f)
    webm, gif, frag = media('vp9.webm').read_bytes(), media('anim.gif').read_bytes(), f.read_bytes(); at = [i for i in range(len(frag)) if frag[i:i + 4] == b'moof']
    return {'tag': mp4 + b'TAG' + bytes(125), 'half': mp4[:len(mp4) // 2], 'webm': webm, 'webmhalf': webm[:len(webm) // 2], 'gif': gif, 'gifhalf': gif[:len(gif) // 2], 'gifend': gif[:gif.rindex(b';')], 'parts': frag, 'partshalf': frag[:at[len(at) // 2] - 4]}[name]
def raw(self, a):
    from urllib.parse import unquote
    kind, rest = a[0], a[1] if len(a) > 1 else ''; rng = re.match(r'bytes=(\d+)-(\d*)', self.headers.get('Range') or ''); self.close_connection = True
    def head(code, n=None, **h):
        self.send_response(code); self.send_header('Content-Type', h.pop('type', 'video/mp4')); self.send_header('Connection', 'close')
        if n is not None: self.send_header('Content-Length', str(n))
        for k, v in h.items(): self.send_header(k.replace('_', '-'), v)
        self.end_headers()
    try:
        if kind == 'len': b = cut(rest); head(200, len(b)); return self.wfile.write(b)
        if kind == 'nolen': b = cut(rest); head(200); return self.wfile.write(b)
        if kind == 'wait': head(429, 0, Retry_After=rest); return
        if kind == 'html': b = b'<html>admin page: wifi-key=hunter2</html>'; head(200, len(b), type='text/html'); return self.wfile.write(b)
        if kind in ('drip', 'slow'):                # drip: the asked part arrives steadily for that many seconds
            f, t = (int(rng[1]), int(rng[2] or len(BIG) - 1)) if rng else (0, len(BIG) - 1); d = BIG[f:t + 1]; head(206 if rng else 200, len(d), ETag='"v"', Accept_Ranges='bytes', **({'Content_Range': 'bytes %d-%d/%d' % (f, t, len(BIG))} if rng else {})); n = int(float(rest) * 4)
            for i in range(n): self.wfile.write(d[len(d) * i // n:len(d) * (i + 1) // n]); self.wfile.flush(); time.sleep(.25)
    except OSError: pass
def do_GET(self):
    name = self.path.split('?')[0].lstrip('/')
    asked[name] += 1
    if name.startswith('raw/'): return raw(self, name.split('/')[1:])
    if name == 'get': self.path = '/' + ('loop.mp4' if self.path.endswith('=1') else 'loop2.mp4'); return _get(self)
    if name in FAIL and requester(self.headers) == 'extension': time.sleep(FAIL[name][0]); return self.send_error(FAIL[name][1])
    return _get(self)
Handler.do_GET = do_GET
PUT = "async ([id, b64s, mime, extra]) => { const b = new Blob([unb64(b64s)], {type: mime}); await ClipDB.put(Object.assign({id, kind: /gif/.test(mime)?'gif':'video', mime, size: b.size, info:'', created: Date.now(), name:id, thumb:'', src:'', key:'', expires: Date.now()+7200000, probed: 9}, extra), b); bumpRev() }"
LOG = """<script>window.hits=[];const names=l=>[...l].map(f=>f.name);document.addEventListener('change',e=>{if(e.target.type==='file')hits.push([e.target.id,...names(e.target.files)])},true);
if(!window.deaf){document.addEventListener('drop',e=>{e.preventDefault();hits.push(['drop',...names(e.dataTransfer.files)])});document.addEventListener('paste',e=>{if(e.clipboardData.files.length){e.preventDefault();hits.push(['paste',e.composedPath()[0].id,...names(e.clipboardData.files)])}})}</script>"""
BOX = '<div id=%s contenteditable=true role=textbox aria-label="%s" style="border:1px solid;min-height:40px;width:300px">x</div>'
V = lambda src, n=1: '<body style="margin:0">' + ''.join('<video id=v%d width=480 height=270 autoplay loop muted playsinline src=%s style="display:block"></video>' % (i, src) for i in range(n))
with serve() as url, browser(app) as x:
    x.sw.evaluate("chrome.storage.local.set({warnResend: false, slots: 50})")
    def put(id, src, mime, **e): x.sw.evaluate(PUT, [id, base64.b64encode(media(src).read_bytes()).decode(), mime, e])
    def wipe(): Handler.slow.clear(); FAIL.clear(); x.sw.evaluate("async () => { await serial(wipeEverything); await chrome.storage.local.remove('siteWins2') }"); time.sleep(.3)
    def chat(body, deaf=False): q = x.html(url, '<meta charset=utf-8>' + ('<script>window.deaf=1</script>' if deaf else '') + body + LOG, 'Chat'); q.wait_for_timeout(200); return q
    def limit(mb): x.sw.evaluate("m => chrome.storage.local.set({fitRules: m ? '127.0.0.1 ' + m : ''})", mb)
    def paste(q, id=None, **kw): return x.tell(q, dict({'type': 'paste', 'mode': 'paste', 'fromPopup': True, 'id': id}, **kw))
    def begin(q, **kw): x.sw.evaluate("([id, m]) => { self.__r = null; chrome.tabs.sendMessage(id, m, {frameId: 0}).then(r => self.__r = r || {none: 1}, e => self.__r = {error: String(e)}); }", [x.tab_id(q), dict({'type': 'paste', 'mode': 'paste', 'fromPopup': True}, **kw)])
    def said(q): return ' | '.join(e['text'] for e in x.shadow(q) if e['cls'].startswith('toast'))
    def files(q, i): return q.evaluate("i => [...document.getElementById(i).files].map(f => f.name)", i)
    def busy(p): return any(e['cls'] == 'job' for e in x.shadow(p))
    def idle(*ps): x.wait(lambda: not any(busy(p) for p in ps), 90, 'jobs'); time.sleep(1); x.wait(lambda: not any(busy(p) for p in ps) and not any(c.get('converting') for c in x.clips()), 90, 'jobs')
    def page(b, title='Clip page'): p = x.html(url, b, title); p.wait_for_function("[...document.querySelectorAll('video')].every(v=>v.readyState>=3)"); p.wait_for_timeout(500); return p
    def hover(p, y=120): p.bring_to_front(); p.mouse.move(200, y); p.mouse.move(240, y + 20); p.wait_for_timeout(250); x.wait(lambda: next((e for e in x.shadow(p) if e['cls'].startswith('btn') and e['box'] and e['box'][2] > 0), None), 10, 'buttons')
    def press(p, form, y=120): hover(p, y); return x.click(p, lambda e: e['tag'] == 'button' and re.search(r'\bf-' + form + r'\b', e['cls']))
    def row(p, y=120): hover(p, y); p.wait_for_timeout(500); return [e['text'] for e in x.shadow(p) if e['tag'] == 'button' and e['box'] and e['box'][2] > 0 and 'btn' in e['cls']]
    def what(): return sorted(('gif' if b[:3] == b'GIF' else 'mp4', round(c.get('dur') or 0)) for c in x.clips() for b in [x.bytes_of(c['id'])])

    if part in ('frames', 'all'):
        wipe(); put('mp4', 'video2.mp4', 'video/mp4')
        OUT = '<div role=main><h2>Bob</h2><form>' + BOX % ('bob', 'Message Bob') + '<input type=file id=bobfile></form><iframe id=f src=/page?inner width=500 height=160></iframe></div>'; INN = '<h2>Ann</h2><form>' + BOX % ('ann', 'Message Ann') + '<input type=file id=annfile></form>'
        def framed(inner): p = x.ctx.new_page(); p.route('**/page*', lambda r: r.fulfill(content_type='text/html', body='<!doctype html><meta charset=utf-8><title>Outer</title>' + (inner if 'inner' in r.request.url else OUT) + LOG)); p.goto(url + '/page'); return p
        n = 0
        def key(p):                                 # what the browser sends for Alt+V: one message to every frame
            global n; n += 1; x.sw.evaluate("([id, t]) => chrome.tabs.sendMessage(id, {type:'paste', mode:'paste', token:t}).catch(()=>0)", [x.tab_id(p), 'tok%d' % n]); p.wait_for_timeout(1500)
        for again in (False, True):
            p = framed(INN); p.frame_locator('#f').locator('#ann').click(); p.keyboard.type('hello Ann'); p.wait_for_timeout(300); inner = next(f for f in p.frames if 'inner' in f.url)
            if again: key(p)
            key(p); ok('R3-F1 typing in an embedded chat: the clip goes there%s, never to the other chat of the page' % (', also the second time' if again else ''), p.evaluate('hits') == [] and len(inner.evaluate('hits')) >= 1, [p.evaluate('hits'), inner.evaluate('hits'), said(p)]); p.close()
        p = framed('<p id=t tabindex=0>only text</p>'); p.frame_locator('#f').locator('#t').click(); p.wait_for_timeout(200); key(p); ok('R3-F1 focus in an embedded part without a message box: nothing is put anywhere, the message says what to do', p.evaluate('hits') == [] and 'message box' in said(p), [p.evaluate('hits'), said(p)]); p.close()
        p = framed(INN); p.click('#bob'); p.wait_for_timeout(200); key(p); inner = next(f for f in p.frames if 'inner' in f.url); ok('… typing in the page itself still pastes there', len(p.evaluate('hits')) == 1 and inner.evaluate('hits') == [], [p.evaluate('hits'), inner.evaluate('hits')]); p.close()
        q = chat('<div role=dialog aria-label="Chat with Ann"><h2>Ann</h2>' + BOX % ('ann', 'Message Ann') + '</div><div role=dialog aria-label="Chat with Bob"><h2>Bob</h2>' + BOX % ('bob', 'Message Bob') + '</div>'); r = paste(q, 'mp4'); ok('R3-F12 two open chats, none used yet: asks which one', q.evaluate('hits') == [] and not r['ok'] and 'several message boxes' in said(q), [r, q.evaluate('hits')])
        q.click('#ann'); r = paste(q, 'mp4'); ok('… and works after a click', r['ok'] and q.evaluate('hits')[0][1] == 'ann', [r, q.evaluate('hits')]); q.close()

    if part in ('chat', 'all'):
        wipe(); put('big', 'big.mp4', 'video/mp4'); limit(2); IN = '<input type=file id=att>'
        MAIN = '<div role=main><h2 id=h>%s</h2><form>' + BOX % ('c', 'Message') + IN + '</form></div>'; DIVS = '<div><header><h2 id=h>%s</h2></header><div><form>' + BOX % ('c', 'Message') + IN + '</form></div></div>'
        SH = '<div role=main><h2 id=h>%s</h2><chat-box></chat-box></div><script>customElements.define("chat-box",class extends HTMLElement{connectedCallback(){const r=this.attachShadow({mode:"open"});r.innerHTML=`<form>' + BOX % ('c', 'Message') + IN + '</form>`;r.addEventListener("change",e=>hits.push(["shadow"]))}})</script>'
        FEED = '<div role=main><h1 id=h>#general</h1><div id=feed><div><h3>Ann</h3>hi</div><div><h3>Bob</h3>hello</div><div><h3>Carl</h3>yo</div></div><form>' + BOX % ('c', 'Message #general') + IN + '</form></div>'; ONLY = '<main><div id=feed><div><h3>Ann</h3>hi</div><div><h3>Bob</h3>hello</div><div><h3>Carl</h3>yo</div></div><form>' + BOX % ('c', 'Message') + IN + '</form></main>'
        T = "document.getElementById('h').textContent=%r"; first = "document.querySelector('#feed').firstElementChild.remove()"; add = "document.querySelector('#feed').insertAdjacentHTML('%s','<div><h3>Zoe</h3>more</div>')"
        for f, name, deliver, body, js in (
            ('F4', 'Ticket #4711 → #4712', 0, MAIN % 'Ticket #4711', T % 'Ticket #4712'), ('F4', 'one phone number → another', 0, MAIN % '+1 555 0100', T % '+1 555 0199'), ('F4', 'Room 1 → Room 2', 0, MAIN % 'Room 1', T % 'Room 2'),
            ('F4', 'title outside the chat block', 0, DIVS % 'Ann', T % 'Bob'), ('F4', 'message box in a web component', 0, SH % 'Ann', T % 'Bob'), ('F4', 'name in a plain block, no heading', 0, MAIN.replace('<h2 id=h>%s</h2>', '<div id=h>Ann</div>'), T % 'Bob'),
            ('F4', 'the whole chat drawn again for somebody else', 0, FEED, "document.querySelector('h1').outerHTML='<h1>#random</h1>'"),
            ('F5', 'Ann → Ann (1)', 1, MAIN % 'Ann', T % 'Ann (1)'), ('F5', '1 → 2 unread messages', 1, MAIN % 'Ann, 1 unread message', T % 'Ann, 2 unread messages'), ('F5', 'typing…', 1, MAIN % 'Ann', T % 'Ann typing\u2026'), ('F5', 'online → last seen', 1, MAIN % 'Ann \u00b7 online', T % 'Ann \u00b7 last seen 1 minute ago'),
            ('F5', 'an old message leaves', 1, FEED, first), ('F5', 'older messages load above', 1, FEED, add % 'afterbegin'), ('F5', 'an old message leaves, no title anywhere', 1, ONLY, first), ('F5', 'a new message arrives', 1, FEED, add % 'beforeend'), ('F5', 'the same title drawn again', 1, MAIN % 'Ann', "document.getElementById('h').outerHTML='<h2>Ann</h2>'")):
            x.sw.evaluate("ClipDB.workKeys().then(k => ClipDB.workDel(k.filter(n => n.startsWith('fit:')))).then(() => fitRecent.clear())"); q = chat(body); q.click('#c'); begin(q, id='big'); x.wait(lambda: x.sw.evaluate("fitting.size + pasteCtl.size > 0"), 10, 'conversion'); q.wait_for_timeout(120); q.evaluate(js); r = x.wait(lambda: x.sw.evaluate("self.__r"), 40, 'the paste to end'); h = q.evaluate('hits')
            ok('R3-%s %s: %s' % (f, name, 'the clip arrives' if deliver else 'another chat, nothing arrives'), bool(h) == bool(deliver), [h, r]); q.close()
        limit(0)

    if part in ('fields', 'all'):
        wipe(); put('mp4', 'video2.mp4', 'video/mp4'); I = '<input type=file id=f %s>'; TXT = '<textarea id=c>text</textarea>'; M = BOX % ('c', 'Message')
        F = lambda inp, head='', c=TXT: '<form>' + head + c + inp + '</form>'; L = lambda s, c=TXT: F('<label>%s %s</label>' % (s, I % ''), c=c)
        for name, body in ([('"Profile picture" in a legend', F('<fieldset><legend>Profile picture</legend>' + I % '' + '</fieldset>')), ('named by another element', F('<span id=l>Profile picture</span>' + I % 'aria-labelledby=l')), ('described by another element', F('<p id=l>Your passport scan</p>' + I % 'aria-describedby=l')), ('text in front: Avatar', F('<div>Avatar ' + I % '' + '</div>')), ('a form headed "Edit profile"', F(I % 'name=photo', '<h2>Edit profile</h2>')), ('no name, next to a box called biography', F(I % '', c='<span hidden id=lb>Biography</span><div id=c aria-labelledby=lb contenteditable=true style="border:1px solid;min-height:40px">x</div>')), ('search by picture', F(I % 'aria-label="Search by image"', c='<input type=search id=c>'))] +
            [(s, L(s)) for s in ('Profilbild', 'Titelbild', 'Lebenslauf hochladen', 'Photo de profil', 'Foto de perfil', 'Currículo', 'Фото профиля', 'Headshot', 'Custom thumbnail', 'প্রোফাইল ছবি')] + [(n, F(I % ('name=' + n))) for n in ('avatars[]', 'user_avatar', 'userAvatar', 'avatarFile', 'profilepic')] + [('Attach passport scan, in a chat', L('Attach passport scan', M))]):
            q = chat(body, deaf=True); q.click('#c'); r = paste(q, 'mp4'); ok('R3-F6 not filled unasked: ' + name, files(q, 'f') == [] and not r['ok'] and 'Attach it there' in said(q), [files(q, 'f'), r, said(q)])
            if name == 'Headshot': x.click(q, lambda e: e['tag'] == 'button' and e['text'] == 'Attach it there'); q.wait_for_timeout(900); ok('… and filled when you say so', files(q, 'f') == ['mp4.mp4'], [files(q, 'f'), said(q)])
            q.close()
        for name, body in (('Attach file', L('Attach file', M)), ('Attach photo, video or cover art', L('Attach photo, video or cover art', M)), ('profile-chat-upload', F(I % 'name=profile-chat-upload', c=M)), ('Datei anhängen', L('Datei anhängen', M)), ('Joindre un fichier', L('Joindre un fichier', M)), ('no name at all', F(I % '', c=M)), ('attachments of a support form', L('Attachments')), ('no name at all, a box whose id says nothing', F(I % '', c='<div id=c contenteditable=true style="border:1px solid;min-height:40px">x</div>')), ('a "Cover photo" field elsewhere on the page', '<label>Cover photo<input type=file id=other></label>' + L('Attach', M))):
            q = chat(body, deaf=True); q.click('#c'); r = paste(q, 'mp4'); ok('R3-F6 a chat attachment field is filled at once: ' + name, files(q, 'f') == ['mp4.mp4'] and r['ok'], [files(q, 'f'), r, said(q)]); q.close()

    if part in ('proof', 'all'):
        wipe(); x.sw.evaluate("chrome.storage.local.set({afterPaste: 'now'})"); M = '<div role=main>' + BOX % ('c', 'Message') + '</div>'
        left = lambda: x.sw.evaluate("async () => { const c = await ClipDB.getMeta('mp4'), p = await settings(); return !c ? -1 : c.deletedAt ? trashMs(c, p) : 1e12 }")
        for name, mode, body, want in (('a page that only allows the drag', 'drop', M + "<script>addEventListener('dragover',e=>e.preventDefault())</script>", 'kept'), ('a page that only guards against dropped files', 'drop', M + "<script>for(const t of ['dragover','drop'])addEventListener(t,e=>e.preventDefault())</script>", 'undo'), ('an editor that only takes the text', 'paste', M + "<script>c.addEventListener('paste',e=>e.preventDefault())</script>", 'undo'), ('a file field', 'paste', '<form>' + BOX % ('c', 'Message') + '<input type=file id=f></form>', 'quick')):
            put('mp4', 'video2.mp4', 'video/mp4'); q = chat(body, deaf=True); q.click('#c'); r = paste(q, 'mp4', mode=mode); ms = left()
            ok('R3-F9 "remove after pasting", %s: %s' % (name, {'kept': 'reported, the clip stays', 'undo': 'the clip can be brought back for the normal time', 'quick': 'delivered, removed'}[want]), (ms == 1e12 and not r['ok']) if want == 'kept' else ms >= 3600000 and ms < 1e12 if want == 'undo' else 0 < ms < 120000, [r, ms]); q.close(); x.sw.evaluate("ClipDB.del(['mp4'])")
        x.sw.evaluate("chrome.storage.local.set({afterPaste: 'keep'})")

    if part in ('clips', 'all'):
        for B, note in (('/loop2.mp4', 'same length'), ('/video.mp4', 'other length')):
            wipe(); FAIL['video2.mp4'] = (1.2, 403); p = page(V('/video2.mp4')); p.route('**/video2.mp4', lambda r: r.abort()); press(p, 'mp4'); p.wait_for_timeout(600); p.evaluate("s => { document.querySelector('video').src=s }", B); idle(p)
            ok('R3-F3 the player moves on (%s) while the download is refused: the new video is never saved under the old name' % note, x.clips() == [] and 'moved on' in said(p), [what(), said(p)]); FAIL.clear(); p.unroute('**/video2.mp4'); p.evaluate("document.querySelector('video').src='/video2.mp4'"); p.wait_for_timeout(1200); ok('… and the old one still offers to save', row(p)[:2] == ['↓ Video', '↓ GIF'], row(p)); p.close()
        wipe(); Handler.slow['video2.mp4'] = 90000; p = page(V('/video2.mp4')); press(p, 'mp4'); p.wait_for_timeout(500); p.evaluate("document.querySelector('video').src='/video.mp4'"); idle(p); ok('R3-F3 the player moves on during a normal download: the clicked video is saved', what() == [('mp4', 3)], what()); p.close()
        wipe(); Handler.slow['video2.mp4'] = 90000; a = page(V('/video2.mp4')); b = page(V('/video2.mp4')); press(a, 'mp4'); a.wait_for_timeout(500); press(b, 'mp4'); b.wait_for_timeout(500); b.evaluate("document.querySelector('video').src='/video.mp4'"); idle(a, b); ok('R3-F7 a waiting tab whose player moves on saves nothing else', what() == [('mp4', 3)], what()); a.close(); b.close()
        for f2, want in (('mp4', [('mp4', 3)]), ('gif', [('gif', 3), ('mp4', 3)])):
            wipe(); Handler.slow['video2.mp4'] = 90000; n = len(Handler.log); a = page(V('/video2.mp4')); b = page(V('/video2.mp4')); press(a, 'mp4'); a.wait_for_timeout(400); press(b, f2); b.wait_for_timeout(300); a.close(); idle(b); g = ledger('video2.mp4', n); ok('R3-F8 first tab closed during its download, second waits for %s: one transfer, no duplicate' % f2.upper(), what() == want and g['requests'] == 1, [what(), g]); b.close()
        for name in ('episode', 'uuid', 'hash', 'post_id', 'ep', 'k'):
            wipe(); p = page(V('/get?%s=1' % name)); press(p, 'mp4'); idle(p); p.goto('about:blank'); p.close(); p = page(V('/get?%s=2' % name)); r = row(p); ok('R3-F10 /get?%s=1 and =2 are two clips' % name, r[0].startswith('↓'), r); p.close()
        wipe(); p = page(V('/loop.mp4?token=aaa&expires=1&Signature=x&X-Amz-Date=20260101T000000Z')); press(p, 'mp4'); idle(p); p.close(); p = page(V('/loop.mp4?token=bbb&expires=2&Signature=y&X-Amz-Date=20260201T000000Z')); r = row(p); ok('R3-F10 a new signature on the same address is the same clip', r[0].startswith('✓'), r); p.close()
        wipe(); BL = '<body style="margin:0"><video id=v width=480 height=270 autoplay loop muted></video><script>fetch("/%s").then(r=>r.blob()).then(b=>v.src=URL.createObjectURL(b))</script>'
        for f in ('video2.mp4', 'video.mp4'): p = page(BL % f); press(p, 'mp4'); idle(p); p.close()
        c = x.clips()[0]; b = x.bytes_of(c['id']); ok('R3-F2 a recorded clip keeps its picture and its sound', sorted(s['codec_type'] for s in ffprobe(b, '.mp4')['streams']) == ['audio', 'video'] and int(next(s for s in ffprobe(b, '.mp4')['streams'] if s['codec_type'] == 'video')['nb_read_frames']) > 60, [c['info'], ffprobe(b, '.mp4')['streams']])
        wipe_but = x.sw.evaluate("async () => { await serial(wipeEverything) }"); p = page(V('/video.mp4')); press(p, 'mp4'); idle(p); log = x.sw.evaluate("chrome.storage.local.get('dbg')")['dbg'][0]; ok('R3-F11 after two such players an ordinary file is still downloaded, not recorded', log.get('win') == 'grab', log); p.close()
        wipe(); Handler.slow['video2.mp4'] = 60000; p = page(V('/video2.mp4')); press(p, 'mp4'); p.wait_for_timeout(400); press(p, 'gif'); p.wait_for_timeout(300); press(p, 'mp4'); idle(p); ok('R3-F15 the MP4 is cancelled: the GIF asked for behind it is still made', ('gif', 3) in what(), [what(), said(p)]); p.close()
        wipe(); Handler.slow['video2.mp4'] = 120000; p = page(V('/video2.mp4')); press(p, 'gif'); p.wait_for_timeout(300); x.sw.evaluate("chrome.storage.local.set({keepSource:false, gifPreset:'lightning'})"); idle(p); w = {c['mime'][-3:]: c.get('w') for c in x.clips()}; ok('R3-F14 settings changed during a job are for the next one', w == {'mp4': 480, 'gif': 480}, w); x.sw.evaluate("chrome.storage.local.remove(['keepSource','gifPreset'])"); p.close()
        p = page('<body style="margin:0"><video id=v width=480 height=270 autoplay muted controls src=/loop.mp4></video>'); t = [e['title'] for e in x.shadow(p) if False]; hover(p); t = [e.get('title') or '' for e in x.shadow(p) if e['tag'] == 'button' and 'f-mp4' in e['cls']]; ok('R3-F16, R4-F9 a video without a sound track is not promised sound', t and 'with its sound' not in t[0], t); p.close()

    if part in ('media', 'all'):
        # a track this browser cannot decode must never disappear: the original stays
        T = ('-f', 'lavfi', '-i', 'testsrc2=s=320x180:r=30:d=3', '-f', 'lavfi', '-i', 'sine=440:d=3'); o = MEDIA / 'r-hevc.mp4'
        if not o.exists(): ff(*T, '-c:v', 'libx265', '-tag:v', 'hvc1', '-pix_fmt', 'yuv420p', '-c:a', 'aac', o)
        wipe(); x.sw.evaluate("""async b => { await ClipDB.workPut('in:zz', new Blob([unb64(b)], {type:'video/mp4'})); await saveJob('zz', {tabId:null, kind:'process', meta:{name:'zz'}}); await toWorker({op:'process', job:'zz', inKey:'in:zz', outKey:'out:zz', opts:{asVideo:true, srcDuration: 3}}) }""", base64.b64encode(o.read_bytes()).decode())
        x.wait(lambda: x.clips() or None, 30); time.sleep(.5); x.wait(lambda: not x.clips()[0].get('converting'), 40); c = x.clips()[0]; st = [s['codec_type'] for s in ffprobe(x.bytes_of(c['id']), '.mp4')['streams']]; ok('R3-F2 HEVC with sound: kept as it is or converted, never reduced to its sound', sorted(st) == ['audio', 'video'], [c['info'], st])
    if part in ('net', 'all'):
        G = "async ([u, o]) => { const t = Date.now(), r = await download(u, o || {}); return { ok: r.ok, reason: r.reason, size: r.size, tries: r.tries, partial: !!r.partial, s: (Date.now() - t) / 1000 } }"; get = lambda p, o=None: x.sw.evaluate(G, [url + '/raw/' + p, o])
        x.sw.evaluate("([f, u]) => { globalThis.__slow = null; eval('(' + f + ')')([u, {range: {off: 1000, len: 3000000}, job: 'sr'}]).then(r => { globalThis.__slow = r }) }", [G, url + '/raw/drip/36'])
        for p, partial, note in (('len/tag', 0, 'a complete MP4 with a tag behind it is not called incomplete'), ('nolen/tag', 0, '… also without a stated length, and is fetched once'), ('nolen/webm', 0, 'a complete WebM'), ('nolen/gif', 0, 'a complete GIF'), ('nolen/gifend', 0, 'a GIF that only lacks its end mark'), ('nolen/parts', 0, 'a complete MP4 in parts'), ('len/half', 1, 'an MP4 already cut on the server is marked'), ('nolen/half', 1, 'half an MP4'), ('nolen/webmhalf', 1, 'half a WebM'), ('nolen/gifhalf', 1, 'half a GIF'), ('nolen/partshalf', 1, 'an MP4 cut between two parts, with a list of its parts')):
            r = get(p); ok('R2-A%d %s%s' % (6 if partial else 3, note, ': marked as incomplete' if partial and 'marked' not in note else ''), r['ok'] and r['partial'] == bool(partial) and (partial or asked['raw/' + p] == 1), [r, asked['raw/' + p]])
        r = x.sw.evaluate("async b => { const f = new Blob([unb64(b)]); let bad = 0; for (let i = 0; i < 300; i++) if (await endsWell(f.slice(0, Math.floor(f.size * (.1 + .85 * i / 300)))) !== false) bad++; return bad }", base64.b64encode(media('anim.gif').read_bytes()).decode()); ok('R2-A6 a GIF cut at 300 places is never taken for complete', r == 0, r)
        p = x.page('downloads.html'); r = p.evaluate("u => chrome.runtime.sendMessage({type:'fetchUrl', url:u}).then(r => [r.ok, r.partial])", url + '/raw/nolen/gifhalf'); ok('R2-A6 the page hears that a file is incomplete', r == [True, True], r); p.close()
        r = [get('wait/120')['reason'] for i in range(4)]; ok('R2-A10 a site that asks for two minutes is asked once, not for every file', asked['raw/wait/120'] == 1 and all('2 min' in t for t in r), [asked['raw/wait/120'], r]); x.sw.evaluate("lanes.hold.clear()")
        r = x.sw.evaluate("""async u => { const z = ms => new Promise(r => setTimeout(r, ms)), a = download(u, {job: 'pa'}); await z(700); const t = transferList(false).find(t => t.state === 'running'); transferOp(t.id, 'pause', false); await z(300); const b = download(u, {job: 'pb'}), s = Date.now(), r = await Promise.race([b, z(15000)]); return [t.state, r && r.ok, r && r.size, Date.now() - s] }""", url + '/raw/slow/2'); ok('R2-A8 asking again for a paused download resumes it, for both', r[1] is True and r[2] == len(BIG), r)
        r = x.sw.evaluate("""async u => { const z = ms => new Promise(r => setTimeout(r, ms)); let ans; onMessage({type: 'rgDownload', gif: {id: 'x', urls: {sd: u}}, job: 'rgp', keep: true}, {id: chrome.runtime.id, url: 'https://www.redgifs.com/watch/x', tab: {id: 999, incognito: true}, frameId: 0}, r => { ans = r });
          await z(800); const o = [transferList(false).filter(t => t.state !== 'x' && t.len === 6144000 && t.got < t.len).length, transferList(true).length]; for (let i = 0; i < 60 && !ans; i++) await z(200); await ClipDB.workDel(['in:rgp']); return [...o, ans && ans.ok] }""", url + '/raw/slow/3'); ok('R2-A5 a private window\'s RedGifs download is listed in private windows only', r == [0, 1, True], r)
        r = x.wait(lambda: x.sw.evaluate("globalThis.__slow"), 60, 'the slow part'); ok('R2-A1 a part that arrives steadily for 36 s is not given up', r['ok'] and r['size'] == 3000000 and r['s'] > 30, r)

    if part in ('port', 'all'):
        # a page that replaces the browser's own functions: first while the helper is there from the start, then with the helper added later
        OTHER = 'http://localhost:%s/raw/html/x?range=1' % url.rsplit(':', 1)[1]; CLIP = OTHER.replace('/raw/html/x?range=1', '/loop.mp4')
        EVIL = """<video id=v autoplay loop muted width=480 height=270></video><img src="%s" width=1 height=1><img src="%s" width=1 height=1><script>
          (async () => { const ms = new MediaSource(); v.src = URL.createObjectURL(ms); await new Promise(r => ms.onsourceopen = r); const sb = ms.addSourceBuffer('video/mp4; codecs="avc1.640028,mp4a.40.2"'); sb.appendBuffer(new Uint8Array(await (await fetch('/raw/len/parts')).arrayBuffer())); sb.onupdateend = () => { try { ms.endOfStream() } catch (e) {} } })();
          window.early = !!window.__vcpHook; window.got = {}; window.port = null; const o = MessagePort.prototype.postMessage, take = p => { if (port) return; port = p; p.addEventListener('message', e => { const d = e.data; if (/^evil/.test(d.id)) got[d.id] = [d.ok, d.buf ? new TextDecoder().decode(new Uint8Array(d.buf).slice(0, 60)) : ''] }) };
          MessagePort.prototype.postMessage = function (m) { if (m && m.vcp) take(this); return o.apply(this, arguments) }; const get = Object.getOwnPropertyDescriptor(MessageEvent.prototype, 'data').get; Object.defineProperty(MessageEvent.prototype, 'data', { get() { if (this.currentTarget instanceof MessagePort) take(this.currentTarget); return get.call(this) } });
          setInterval(() => { if (port) { o.call(port, { vcp: 'bgfetch', id: 'evil1', url: '%s' }, []); o.call(port, { vcp: 'bgfetch', id: 'evil2', url: '%s' }, []) } }, 60);</script>""" % (OTHER, CLIP, OTHER, CLIP)
        w = x.html(url, 'warm'); x.wait(lambda: x.sw.evaluate("chrome.scripting.getRegisteredContentScripts().then(l => l.length > 0)"), 10, 'the helper'); w.close(); wipe(); p = x.html(url, EVIL); p.wait_for_timeout(1200); p.mouse.move(200, 100); p.mouse.move(210, 110); p.wait_for_timeout(1200); x.tell(p, {'type': 'copyHover'}); p.wait_for_timeout(3500)
        r = p.evaluate("[early, !!port, got]"); ok('R2-A4 the helper was there first: the page never gets its private port', r[0] is True and r[1] is False, r); ok('… and capturing still works', len(x.clips()) >= 1, said(p)); p.close()
        x.sw.evaluate("chrome.scripting.unregisterContentScripts()"); wipe(); p = x.html(url, EVIL); p.wait_for_timeout(600); x.sw.evaluate("async id => { await chrome.scripting.executeScript({target:{tabId:id}, world:'MAIN', files:['merge.js','hook.js']}) }", x.tab_id(p)); p.wait_for_timeout(800); p.evaluate("v.src = v.src"); p.mouse.move(200, 100); p.mouse.move(210, 110); p.wait_for_timeout(1200); x.tell(p, {'type': 'copyHover'}); p.wait_for_timeout(4000)
        r = p.evaluate("[early, !!port, got]"); ok('R2-A4 helper added to an open page: even with the port, a page of another site is never handed over', r[0] is False and 'hunter2' not in str(r[2]) and (r[2].get('evil1') or [False])[0] is False, r); p.close()

    if part in ('first', 'all'):
        wipe(); x.sw.evaluate("async () => { const t = Date.now(); for (let k = 0; k < 6; k++) await ClipDB.putMany(Array.from({length: 1000}, (_, i) => { const c = t - (k * 1000 + i) * 60000; return {id: 'c' + c.toString(36) + rid().slice(8), kind: 'video', mime: 'video/mp4', size: 1000, info: '', created: c, name: 'Clip ' + (k * 1000 + i), thumb: '', src: '', key: '', fav: true, expires: null, probed: 9} })); await ClipDB.workDel(['view:first']) }")
        r = x.sw.evaluate("async () => { const t = performance.now(), r = await quickFirst(); return [r && r.cards.length, r && r.cards[0].name, performance.now() - t, rid().length, (await ClipDB.allMeta())[0].id] }"); ok('R2-A2 the fast first screen works with ids as the extension makes them', r[0] == 12 and r[1] == 'Clip 0', r)
        wipe(); put('mp4', 'video2.mp4', 'video/mp4'); r = x.sw.evaluate("async () => { const id = 'c' + rid(); return Math.abs(parseInt(id.slice(1, 9), 36) - Date.now()) }"); ok('… and a new clip\'s id holds the time it was made', r < 5000, r)

    if part in ('restart', 'all'):
        wipe(); put('big', 'big.mp4', 'video/mp4', fav=True, expires=None); q = x.page('popup.html?panel=1'); s = x.ctx.new_cdp_session(q); s.send('ServiceWorker.enable'); kids = lambda: q.evaluate("ClipDB.allMeta().then(l => l.filter(c => c.parent === 'big' && !c.deletedAt).map(c => c.size))")
        ask = lambda m: q.evaluate("m => chrome.runtime.sendMessage(m).catch(e => ({error: String(e)}))", m)
        ask({'type': 'batch', 'op': 'start', 'ids': ['big'], 'form': 'gif', 'preset': 'high'}); q.wait_for_timeout(1500); s.send('ServiceWorker.stopAllWorkers')
        for i in range(120):
            b = ask({'type': 'batch'}).get('batch')
            if b and not b['running']: break
            q.wait_for_timeout(500)
        q.wait_for_timeout(1500); ok('R2-A7 the background restarts during a batch: the clip is made once', len(kids()) == 1 and b['items'][0]['state'] == 'done', [kids(), b])
        for how in ('ask', 'batch'):
            q.evaluate("ClipDB.allMeta().then(l => ClipDB.del(l.filter(c => c.parent).map(c => c.id)))"); ask({'type': 'batch', 'op': 'clear'})
            ask({'type': 'variant', 'id': 'big', 'form': 'gif', 'preset': 'high', 'job': 'ask1'} if how == 'ask' else {'type': 'batch', 'op': 'start', 'ids': ['big'], 'form': 'gif', 'preset': 'high'}); q.wait_for_timeout(1200); s.send('ServiceWorker.stopAllWorkers'); q.wait_for_timeout(500)
            ask({'type': 'abort', 'job': 'ask1'} if how == 'ask' else {'type': 'batch', 'op': 'cancel'}); q.wait_for_timeout(9000); ok('R2-A7 cancelling after a restart really stops it (%s)' % ('one file' if how == 'ask' else 'batch'), kids() == [], kids())
        q.close()
    ok('no page errors', not x.errors, x.errors)
bad = [n for n, k in out if not k]; print(('FAIL %d: ' % len(bad) + str(bad)) if bad else 'PASS %d checks' % len(out)); sys.exit(bool(bad))
