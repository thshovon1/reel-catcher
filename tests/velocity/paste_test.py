"""Phase 5: Smart Paste must never put a clip in the wrong place, never lose what is already there, and say what happened.
Synthetic pages only; nothing is sent anywhere. usage: paste_test.py [app] [fields|moves|sizes|all]"""
import base64, sys
from harness import *
app = sys.argv[1] if len(sys.argv) > 1 else 'extension'; part = sys.argv[2] if len(sys.argv) > 2 else 'all'; out = []
def ok(name, cond, info=''): out.append((name, bool(cond))); print('PASS' if cond else 'FAIL', name, '' if cond else info, flush=True)
for n in ('loop.mp4', 'anim.gif', 'video2.mp4', 'big.mp4', 'video.mp4'): media(n)
PUT = "async ([id, b64s, mime, extra]) => { const b = new Blob([unb64(b64s)], {type: mime}); await ClipDB.put(Object.assign({id, kind: /gif/.test(mime)?'gif':'video', mime, size: b.size, info:'', created: Date.now(), name:id, thumb:'', src:'', key:'', expires: Date.now()+7200000, probed: 9}, extra), b); bumpRev() }"
LOG = """<script>window.hits=[];const names=l=>[...l].map(f=>f.name+':'+f.size);document.addEventListener('change',e=>{if(e.target.type==='file')hits.push([e.target.id,...names(e.target.files)])},true);
if(!window.deaf){document.addEventListener('drop',e=>{e.preventDefault();hits.push(['drop',...names(e.dataTransfer.files)])});document.addEventListener('paste',e=>{if(e.clipboardData.files.length){e.preventDefault();hits.push(['paste',...names(e.clipboardData.files)])}})}</script>"""
BOX = '<div id=%s contenteditable=true role=textbox aria-label="%s" style="border:1px solid;min-height:40px;width:300px">x</div>'
with serve() as url, browser(app) as x:
    x.sw.evaluate("chrome.storage.local.set({warnResend: false})")
    def put(id, src, mime, **e): x.sw.evaluate(PUT, [id, base64.b64encode(media(src).read_bytes()).decode(), mime, e])
    def reset(): x.sw.evaluate("async () => { await serial(wipeEverything) }"); put('mp4', 'video2.mp4', 'video/mp4'); put('gif', 'anim.gif', 'image/gif'); put('two', 'loop.mp4', 'video/mp4'); put('big', 'big.mp4', 'video/mp4')
    def chat(body, deaf=False): q = x.html(url, ('<script>window.deaf=1</script>' if deaf else '') + body + LOG, 'Chat'); q.wait_for_timeout(250); return q
    def limit(mb): x.sw.evaluate("m => chrome.storage.local.set({fitRules: m ? '127.0.0.1 ' + m : ''})", mb)   # the rule a person writes in Settings
    def paste(q, id=None, ids=None, **kw): return x.tell(q, dict({'type': 'paste', 'mode': 'paste', 'fromPopup': True, 'id': id}, **({'ids': ids} if ids else {}), **kw))
    def begin(q, **kw):                             # without waiting for the end
        x.sw.evaluate("([id, m]) => { self.__r = null; chrome.tabs.sendMessage(id, m, {frameId: 0}).then(r => self.__r = r || {none: 1}, e => self.__r = {error: String(e)}); }", [x.tab_id(q), dict({'type': 'paste', 'mode': 'paste', 'fromPopup': True}, **kw)])
    def end(t=40): return x.wait(lambda: x.sw.evaluate("self.__r"), t, 'the paste to end')
    def forget(): x.sw.evaluate("ClipDB.workKeys().then(k => ClipDB.workDel(k.filter(n => n.startsWith('fit:')))).then(() => fitRecent.clear())")   # so the next paste has to convert again
    def busy(): return x.sw.evaluate("fitting.size + pasteCtl.size > 0")
    def said(q): return ' | '.join(e['text'] for e in x.shadow(q) if 'toast' in e['cls'])
    def files(q, i): return q.evaluate("i => [...document.getElementById(i).files].map(f => f.name)", i)
    PIC = {'name': 'mine.png', 'mimeType': 'image/png', 'buffer': b'\x89PNG....'}
    if part in ('fields', 'all'):
        reset()
        q = chat('<form><fieldset disabled><input type=file id=off></fieldset>' + BOX % ('c', 'Message') + '</form>'); q.click('#c'); r = paste(q, 'mp4'); ok('a field switched off by its group is left alone', files(q, 'off') == [], [r, q.evaluate('hits')]); q.close()
        q = chat('<form id=f>' + BOX % ('c', 'Message') + '<input type=file id=in></form><input type=file id=out form=f>'); q.click('#c'); r = paste(q, 'mp4'); ok('two fields of one form, one of them placed elsewhere: neither is guessed', files(q, 'in') == [] and files(q, 'out') == [], [r, q.evaluate('hits')]); q.close()
        for bad, label in (('<label>Profile photo <input type=file id=av></label>', 'label'), ('<input type=file id=av name=avatar>', 'name'), ('<input type=file id=av aria-label="Upload your CV">', 'spoken name')):
            q = chat('<form><textarea id=c>bio</textarea>' + bad + '</form>'); q.click('#c'); r = paste(q, 'mp4'); ok('a profile picture or document field in the same form is not an attachment field (%s)' % label, files(q, 'av') == [], [r, q.evaluate('hits')]); q.close()
        q = chat('<form>' + BOX % ('c', 'Message') + '<input type=file id=one></form>'); q.set_input_files('#one', PIC); q.click('#c'); r = paste(q, 'mp4'); ok('a file you already chose is not replaced without asking', files(q, 'one') == ['mine.png'] and 'mine.png' in said(q), [r, files(q, 'one'), said(q)])
        if files(q, 'one') == ['mine.png']: x.click(q, lambda e: e['tag'] == 'button' and e['text'] == 'Replace it'); q.wait_for_timeout(900); ok('… and is replaced when you say so', files(q, 'one') == ['mp4.mp4'], files(q, 'one'))
        q.close()
        q = chat('<form>' + BOX % ('c', 'Message') + '<input type=file id=many multiple></form>'); q.set_input_files('#many', PIC); q.click('#c'); r = paste(q, 'mp4')
        if files(q, 'many') == ['mine.png']: x.click(q, lambda e: e['tag'] == 'button' and e['text'] == 'Add to it'); q.wait_for_timeout(900)
        ok('several files allowed: yours stays, the clip is added', files(q, 'many') == ['mine.png', 'mp4.mp4'], [r, files(q, 'many')]); q.close()
        q = chat('<form>' + BOX % ('c', 'Message') + '<input type=file id=dir webkitdirectory></form>'); q.click('#c'); r = paste(q, 'mp4'); ok('a folder field is left alone', files(q, 'dir') == [], r); q.close()
        q = chat('<form>' + BOX % ('c', 'Message') + '<input type=file id=pic accept="image/*"></form>', deaf=True); q.click('#c'); r = paste(q, 'mp4'); ok('a field that takes only pictures: refused, the GIF is offered', files(q, 'pic') == [] and not r['ok'] and 'Paste as GIF' in said(q), [r, said(q)])
        if 'Paste as GIF' in said(q): x.click(q, lambda e: e['tag'] == 'button' and e['text'] == 'Paste as GIF'); x.wait(lambda: files(q, 'pic'), 30, 'the GIF'); ok('… and works', files(q, 'pic') == ['mp4.gif'], files(q, 'pic'))
        q.close()
        # accept rules and several files
        for accept, good in (('video/mp4', 1), ('.MP4', 1), ('VIDEO/*', 1), ('image/*,video/webm', 0), ('*/*', 1), ('application/pdf', 0), ('', 1)):
            q = chat('<form>' + BOX % ('c', 'Message') + '<input type=file id=a accept="%s"></form>' % accept); q.click('#c'); paste(q, 'mp4'); ok('accept="%s" → %s' % (accept, 'attached' if good else 'not attached there'), len(files(q, 'a')) == good); q.close()
        q = chat('<form>' + BOX % ('c', 'Message') + '<input type=file id=a accept="video/*"></form>'); q.click('#c'); r = paste(q, ids=['mp4', 'two']); ok('two clips never go into a one-file field', files(q, 'a') == [], [r, q.evaluate('hits')]); q.close()
        # drop and unanswered pastes are not counted as delivered
        x.sw.evaluate("chrome.storage.local.set({afterPaste: 'now'})")
        q = chat('<div role=main>' + BOX % ('c', 'Message') + '</div>', deaf=True); q.click('#c'); r = paste(q, 'mp4', mode='drop'); ok('a drop the page ignored is reported, the clip stays', not r['ok'] and any(c['id'] == 'mp4' for c in x.clips()), [r, [c['id'] for c in x.clips()]]); q.close()
        q = chat('<div role=main>' + BOX % ('c', 'Message') + '</div>'); q.click('#c'); r = paste(q, 'mp4', mode='drop'); ok('a drop the page took counts, "remove after pasting" applies', r['ok'] and not any(c['id'] == 'mp4' for c in x.clips()) and q.evaluate('hits')[0][0] == 'drop', [r, q.evaluate('hits')]); q.close()
        x.sw.evaluate("chrome.storage.local.set({afterPaste: 'keep'})")
    if part in ('moves', 'all'):
        reset(); FORM = '<div role=main><h2 id=h>Ann</h2><form>' + BOX % ('c', 'Message') + '<input type=file id=att></form></div>'; SLOW = {}; limit(2)
        def moved(name, js, body=FORM, menu=False):
            forget(); q = chat(body); q.click('#c'); begin(q, id='big', **SLOW); x.wait(busy, 10, 'conversion'); q.wait_for_timeout(150); q.evaluate(js); r = end(); h = q.evaluate('hits'); ok(name, not r.get('ok') and h == [], [r, h]); t = said(q); q.close(); return r, t
        moved('same address, same box, another conversation (heading changes)', "document.getElementById('h').textContent='Bob'")
        moved('same address, same box, another conversation (the box is named differently)', "document.getElementById('c').setAttribute('aria-label','Message Bob')")
        moved('another conversation by address', "history.pushState({}, '', '/page/2')")
        moved('the box was replaced by a new one', "document.getElementById('c').outerHTML = document.getElementById('c').outerHTML")
        moved('you moved on to another box', "document.body.insertAdjacentHTML('beforeend','<textarea id=z></textarea>'); document.getElementById('z').focus()")
        r, t = moved('the box was hidden', "document.querySelector('[role=main]').style.display='none'"); ok('the message says what to do and that the clip is ready', 'again' in t or 'again' in r['reason'], [r, t])
        q = chat(FORM); q.click('#c'); t0 = time.time(); r = paste(q, 'big', **SLOW); ok('the prepared clip was kept: the next paste is at once', r['ok'] and time.time() - t0 < 1 and len(q.evaluate('hits')) == 1, [r, time.time() - t0]); q.close()
        forget()
        # harmless changes do not cancel
        q = chat(FORM); q.click('#c'); begin(q, id='big', **SLOW); x.wait(busy, 10, 'conversion'); q.evaluate("document.title='(3) Chat'; document.querySelector('[role=main]').insertAdjacentHTML('beforeend','<p>new message</p>'); document.getElementById('c').textContent='typing on'"); r = end(); h = q.evaluate('hits'); ok('new messages, a new page title or typing on do not cancel', r.get('ok') and len(h) == 1 and h[0][0] == 'att', [r, h]); q.close()
        # twice at once
        forget()
        q = chat(FORM); q.click('#c'); begin(q, id='big', **SLOW); x.wait(busy, 10, 'conversion'); r2 = paste(q, 'big', **SLOW); r = end(); q.wait_for_timeout(300); h = q.evaluate('hits'); ok('a second paste during the first is refused: one file arrives', r['ok'] and not r2['ok'] and len(h) == 1, [r, r2, h]); q.close()
        # another tab in front: the clip still goes to the box it was meant for
        forget()
        q = chat(FORM); q.click('#c'); other = x.html(url, FORM.replace('Ann', 'Carl') + LOG, 'Other'); other.evaluate("history.replaceState({}, '', '/page?o')"); other.click('#c'); q.bring_to_front(); q.click('#c'); begin(q, id='big', **SLOW); x.wait(busy, 10, 'conversion'); other.bring_to_front(); r = end(); ok('switching tabs: only the first tab gets the clip', r['ok'] and len(q.evaluate('hits')) == 1 and other.evaluate('hits') == [], [r, q.evaluate('hits'), other.evaluate('hits')]); q.close(); other.close()
        # leaving the page
        forget()
        q = chat(FORM); q.click('#c'); begin(q, id='big', **SLOW); x.wait(busy, 10, 'conversion'); q.goto(url + '/page?next'); r = end(); q.wait_for_timeout(400); ok('page left during conversion: nothing arrives, nothing is lost', not r.get('ok') and q.evaluate('hits') == [] and any(c['id'] == 'big' for c in x.clips()), r); x.wait(lambda: not busy(), 20, 'conversion to stop'); q.close()
        # expired
        x.sw.evaluate("async () => { const c = await ClipDB.getMeta('two'); c.expires = Date.now() - 1000; await ClipDB.putMeta(c); bumpRev() }"); q = chat(FORM); q.click('#c'); r = paste(q, 'two'); ok('an expired clip: nothing is attached, the message says so', not r['ok'] and q.evaluate('hits') == [] and 'expired' in said(q), [r, said(q)]); r = paste(q, ids=['mp4', 'two']); ok('one of two expired: neither is attached', not r['ok'] and q.evaluate('hits') == [], r); q.close()
    if part in ('sizes', 'all'):
        reset(); FORM = '<form>' + BOX % ('c', 'Message') + '<input type=file id=att></form>'; bigger = media('big.mp4').stat().st_size
        for mb in (10, 5, 2, 1.5):
            limit(mb); q = chat(FORM); q.click('#c'); r = paste(q, 'big'); h = q.evaluate('hits'); n = int(h[0][1].split(':')[1]) if h else 0; ok('limit %g MB: %d bytes, %.0f %% used' % (mb, n, n / mb / 1e4), r['ok'] and .8 * mb * 1e6 < n <= mb * 1e6, [r, h, bigger]); q.close()
        limit(2); q = chat(FORM); q.click('#c'); r = paste(q, 'big', form='gif'); h = q.evaluate('hits'); n = int(h[0][1].split(':')[1]) if h else 0; ok('GIF for 2 MB: %d bytes' % n, r['ok'] and h[0][1].startswith('big.gif') and .6 * 2e6 < n <= 2e6, [r, h]); q.close()
    ok('no page errors', not x.errors, x.errors)
bad = [n for n, k in out if not k]; print(('FAIL %d: ' % len(bad) + str(bad)) if bad else 'PASS %d checks' % len(out)); sys.exit(bool(bad))
