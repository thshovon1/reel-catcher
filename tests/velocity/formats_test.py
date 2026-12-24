"""Switching between GIF and MP4 on the page: 18 situations. What we transferred is counted byte by byte (harness.ledger),
and every stored file is opened with FFmpeg. usage: formats_test.py [app] [a|b|c|all]"""
import sys
from harness import *
app = sys.argv[1] if len(sys.argv) > 1 else 'extension'; part = sys.argv[2] if len(sys.argv) > 2 else 'all'; out = []
def ok(name, cond, info=''):
    out.append((name, bool(cond))); print('PASS' if cond else 'FAIL', name, info if not cond or isinstance(info, dict) else '', flush=True)
FILES = ('loop.mp4', 'loop2.mp4', 'loop3.mp4', 'anim.gif', 'anim2.gif', 'video.mp4', 'video2.mp4', 'big.mp4')
for n in FILES: media(n)
V = '<video id={i} src="/{n}{q}" autoplay loop muted playsinline width=480 height=270 style="position:absolute;left:{x}px;top:{y}px"></video>'
def video(i, n, x=20, y=20, q=''): return V.format(i=i, n=n, x=x, y=y, q=q)
def kind(b): return 'gif' if b[:6] in (b'GIF87a', b'GIF89a') else 'mp4' if b[4:8] == b'ftyp' else '?'
with serve() as url, browser(app) as x:
    x.sw.evaluate("chrome.storage.local.set({warnResend: false})")
    S0 = "chrome.storage.local.get(VCP_DEFAULTS)"; before = x.sw.evaluate(S0)
    class Page:
        def __init__(self, body):
            self.p = x.html(url, '<style>body{margin:0}</style>' + body, title='Clip page'); self.nav = 0; self.p.on('framenavigated', lambda f: setattr(self, 'nav', self.nav + 1))
            self.p.wait_for_function("[...document.querySelectorAll('video')].every(v=>v.readyState>=3)")
        def hover(self, sel):
            b = self.p.locator(sel).bounding_box(); self.p.mouse.move(b['x'] + b['width'] / 2, b['y'] + b['height'] * .7); self.p.mouse.move(b['x'] + b['width'] / 2 + 3, b['y'] + b['height'] * .7); self.p.wait_for_timeout(260)
            return x.wait(lambda: next((e for e in x.shadow(self.p) if e['cls'].startswith('btn') and e['box'] and e['box'][2] > 0), None), 15, 'buttons')
        def row(self): return [e['text'] for e in x.shadow(self.p) if e['tag'] == 'button' and e['box'] and e['box'][2] > 0 and re.search(r'btn', e['cls'])]
        def press(self, form, sel=None):
            if sel: self.hover(sel)
            return x.click(self.p, lambda e: e['tag'] == 'button' and re.search(r'\bf-' + form + r'\b', e['cls']))
        def busy(self): return any(e['cls'] == 'job' for e in x.shadow(self.p))
        def quiet(self, timeout=60): time.sleep(.3); x.wait(lambda: not self.busy() or None, timeout, 'the work to end'); time.sleep(.25)
    def fam(c): return c.get('parent') or c['id']
    known = set()
    def fresh(): return [c for c in x.clips() if c['id'] not in known]
    def forget(): known.update(c['id'] for c in x.clips())
    def check(name, clips, forms, dur=3, audio=None, families=1):
        """bytes, MIME type, container, pictures, length and sound of every stored file"""
        good, why = sorted(kind(x.bytes_of(c['id'])) for c in clips) == sorted(forms) and len({fam(c) for c in clips}) == families, [(c['mime'], c['size']) for c in clips]
        for c in clips:
            b = x.bytes_of(c['id']); k = kind(b); good &= c['mime'] == {'gif': 'image/gif', 'mp4': 'video/mp4'}.get(k) and len(b) == c['size']; i = ffprobe(b, '.' + k); v = [s for s in i['streams'] if s['codec_type'] == 'video']; a = [s for s in i['streams'] if s['codec_type'] == 'audio']
            good &= decodes(b, '.' + k) and len(v) == 1 and int(v[0]['nb_read_frames']) >= dur * 8 and abs(float(i['format']['duration']) - dur) < .2
            if k == 'mp4' and audio is not None: good &= bool(a) == audio
            why.append((k, i['format']['duration'], v[0]['nb_read_frames'], [s['codec_name'] for s in a]))
        ok(name, good, why)
    def once(name, file, copies=1, since=0):
        l = ledger(file, since); ok(name, l['copies'] == copies and l['twice'] == 0 and not l['other'], l)
    def pictures(b):                               # a fingerprint of every decoded picture: saving may repack the container, never the pictures
        with tempfile.NamedTemporaryFile(suffix='.mp4') as f:
            f.write(b); f.flush(); return subprocess.run(['ffmpeg', '-v', 'error', '-i', f.name, '-map', '0:v', '-fps_mode', 'passthrough', '-f', 'md5', '-'], capture_output=True, text=True, check=True).stdout
    def same(c, n): return pictures(x.bytes_of(c['id'])) == pictures(media(n).read_bytes())
    scratch = lambda: [k for k in x.sw.evaluate("ClipDB.workKeys()") if not k.startswith(('fit:', 'view:'))]
    if part in ('a', 'all'):
        p = Page(video('l', 'loop.mp4') + video('m', 'loop2.mp4', 540) + video('b', 'loop3.mp4', 20, 320) + video('v', 'video2.mp4', 540, 320))
        # 1, 12: a silent loop, MP4 → GIF → MP4 → GIF
        p.hover('#l'); r = p.row(); ok('12 a silent loop is offered as MP4 / GIF', r == ['↓ MP4', '↓ GIF', '•••'], r)
        a = {e['text']: e['attrs'].get('aria-label') for e in x.shadow(p.p) if e['tag'] == 'button' and re.search(r'\bf-(mp4|gif)\b', e['cls'])}; ok('12 the names read aloud match', a == {'↓ MP4': 'Save as MP4', '↓ GIF': 'Save as GIF'}, a)
        for f in ('mp4', 'gif', 'mp4', 'gif'): p.press(f, '#l'); p.quiet()
        check('1 MP4, GIF, MP4, GIF: one clip with one of each', fresh(), ['mp4', 'gif'], audio=False); once('1 the source was transferred once', 'loop.mp4')
        ok('1 no page reload', p.nav == 0); forget()
        # 2: GIF first
        for f in ('gif', 'mp4', 'gif', 'mp4'): p.press(f, '#m'); p.quiet()
        check('2 GIF, MP4, GIF, MP4: one clip with one of each', fresh(), ['mp4', 'gif']); once('2 the source was transferred once', 'loop2.mp4'); forget()
        # 4: ten quick alternating presses
        p.hover('#b')
        for i in range(10): p.press(('mp4', 'gif')[i % 2]); p.p.wait_for_timeout(70)
        p.quiet(); time.sleep(.5); got = fresh(); forms = [kind(x.bytes_of(c['id'])) for c in got]; l = ledger('loop3.mp4')
        ok('4 ten quick presses: never a second copy of anything', len(forms) == len(set(forms)) and len({fam(c) for c in got}) <= 1 and l['copies'] <= 1 and l['twice'] == 0, {'files': forms, **l})
        for f in ('mp4', 'gif'):
            if f not in [kind(x.bytes_of(c['id'])) for c in fresh()]: p.press(f, '#b'); p.quiet()
        check('4 afterwards both can be had', fresh(), ['mp4', 'gif']); forget()
        # 11, 5: a video with sound; the same button twice at once, then 6 the other format while it runs
        p.hover('#v'); r = p.row(); ok('11 a muted video that has sound is offered as Video / GIF', r == ['↓ Video', '↓ GIF', '•••'], r)
        Handler.slow['video2.mp4'] = 120000; at = len(Handler.log); p.press('gif', '#v'); p.p.wait_for_timeout(300); p.press('mp4'); p.p.wait_for_timeout(200); r = p.row(); p.quiet(); Handler.slow.clear()
        check('6 GIF, then MP4 while it runs: both from one transfer, sound kept', fresh(), ['mp4', 'gif'], audio=True); once('6 one transfer', 'video2.mp4', since=at); forget()
        # 8: kept source, after the page is opened again
        q = Page(video('l', 'loop.mp4')); at = len(Handler.log); gif = next(c for c in x.clips() if c.get('mime') == 'image/gif' and c['id'] in known); q.hover('#l'); q.p.wait_for_timeout(400); r = q.row(); ok('8 a new page knows what is saved', r[:2] == ['✓ MP4', '✓ GIF'], r)
        fam1 = [c for c in x.clips() if c['id'] in known]; g = min((c for c in fam1 if c['mime'] == 'image/gif'), key=lambda c: c['created']); x.sw.evaluate("id => serial(() => removeVariant(id, false, true))", g['id']); q.p.wait_for_timeout(500); q.press('gif', '#l'); q.quiet()
        n = fresh(); ok('8 the GIF is made again from the kept MP4, with no transfer', len(n) == 1 and kind(x.bytes_of(n[0]['id'])) == 'gif' and ledger('loop.mp4', at)['bytes'] == 0, {'new': len(n), **ledger('loop.mp4', at)}); forget()
        # 9: deleted, then expired
        for how in ('deleted', 'expired'):
            ids = [c['id'] for c in x.clips() if fam(c) in {fam(n[0])} or c['id'] == fam(n[0])]
            x.sw.evaluate("async ([ids, how]) => { if (how === 'deleted') { const r = await chrome.runtime.id; for (const id of ids) await serial(() => removeVariant(id, false, true)); } else { for (const id of ids) { const c = await ClipDB.getMeta(id); c.expires = Date.now() - 1000; await ClipDB.putMeta(c); } } }", [ids, how]); x.sw.evaluate("serial(state).then(() => { refresh(); bumpRev(); })"); q.p.wait_for_timeout(700)
            known.clear(); known.update(c['id'] for c in x.clips()); at = len(Handler.log); q.press('gif', '#l'); q.quiet(); n = fresh(); l = ledger('loop.mp4', at)
            ok('9 %s source: captured again, complete' % how, sorted(kind(x.bytes_of(c['id'])) for c in n) == ['gif', 'mp4'] and l['twice'] == 0 and l['copies'] <= 1, l); forget()
        # 16: the settings change while a job runs
        q = Page(video('b', 'big.mp4', q='?id=s16')); Handler.slow['big.mp4'] = 6_000_000; q.press('mp4', '#b'); q.p.wait_for_timeout(400); x.sw.evaluate("chrome.storage.local.set({gifFmt: 'gif', gifPreset: 'ultra', capture: 'gif'})"); q.quiet(90); Handler.slow.clear(); n = fresh()
        ok('16 changed settings do not change a running job', len(n) == 1 and kind(x.bytes_of(n[0]['id'])) == 'mp4' and same(n[0], 'big.mp4'), [(c['mime'], c['size']) for c in n]); x.sw.evaluate("d => chrome.storage.local.set(d)", before); forget()
        ok('no setting changed by itself', x.sw.evaluate(S0) == before)
    if part in ('b', 'all'):
        # 3: Capture both; 10: a real GIF
        p = Page(video('l', 'loop.mp4') + '<img id=g src="/anim2.gif" width=400 height=227 style="position:absolute;left:540px;top:20px">')
        p.hover('#l'); x.click(p.p, lambda e: e['tag'] == 'button' and e['text'] == '•••'); x.click(p.p, lambda e: e['tag'] == 'button' and e['text'].startswith('Capture both')); p.quiet(); check('3 Capture both', fresh(), ['gif', 'mp4']); once('3 one transfer', 'loop.mp4'); forget()
        p.hover('#g'); r = p.row(); ok('10 a real GIF is offered as GIF / MP4', r == ['↓ GIF', '↓ MP4', '•••'], r); p.press('mp4', '#g'); p.quiet(); n = fresh(); check('10 a real GIF becomes a playable MP4', n, ['gif', 'mp4'], dur=2, audio=False)
        ok('10 its original bytes are kept', any(x.bytes_of(c['id']) == media('anim2.gif').read_bytes() for c in n)); l = ledger('anim2.gif'); ok('10 at most one transfer', l['copies'] <= 1 and l['twice'] == 0, l); forget()
        # 13: a feed that reuses its player
        p = Page(video('l', 'video2.mp4')); p.hover('#l'); at = len(Handler.log); p.p.evaluate("l.src='/loop2.mp4'; l.play()"); p.p.wait_for_function("l.readyState>=3 && l.currentTime>.3"); p.press('mp4', '#l'); p.quiet(); n = fresh()
        ok('13 a reused player gives the video it shows now', len(n) == 1 and same(n[0], 'loop2.mp4') and ledger('video2.mp4', at)['bytes'] == 0, [(c['mime'], c['size']) for c in n]); forget()
        Handler.slow['loop3.mp4'] = 60000; p.p.evaluate("l.src='/loop3.mp4'; l.play()"); p.p.wait_for_function("l.readyState>=3 && l.currentTime>.2"); p.press('mp4', '#l'); p.p.wait_for_timeout(500); p.p.evaluate("l.src='/video.mp4'; l.play()"); p.quiet(); Handler.slow.clear(); n = fresh()
        ok('13 swapped during the transfer: the video that was clicked, whole', len(n) == 1 and same(n[0], 'loop3.mp4'), [(c['mime'], c['size']) for c in n]); forget()
        # 5: the same from two tabs at once; 14 tabs share the library
        Handler.slow['video.mp4'] = 250000; one, two = Page(video('v', 'video.mp4')), Page(video('v', 'video.mp4')); at = len(Handler.log)
        one.p.bring_to_front(); one.press('gif', '#v'); two.p.bring_to_front(); two.press('gif', '#v'); two.quiet(); one.p.bring_to_front(); one.quiet(); Handler.slow.clear(); n = fresh(); l = ledger('video.mp4', at)
        ok('5 two tabs ask for the same GIF at once: one clip, one file of each kind', sorted(kind(x.bytes_of(c['id'])) for c in n) == ['gif', 'mp4'] and len({fam(c) for c in n}) == 1, {'files': [c['mime'] for c in n], **l}); ok('5 transferred once', l['copies'] <= 1, l); forget()
        at = len(Handler.log); two.p.bring_to_front(); two.p.wait_for_timeout(300); two.press('mp4', '#v'); two.quiet(); ok('14 the other tab reuses it', not fresh() and ledger('video.mp4', at)['bytes'] == 0, ledger('video.mp4', at))
        # 7: one asker leaves, the other keeps its result
        big = Page(video('b', 'big.mp4', q='?id=s7')); big.press('mp4', '#b'); big.quiet(90); src = next(c for c in fresh())
        r = x.sw.evaluate("""async id => { const f = {id, form: 'gif', preset: 'balanced', start: 0, end: 12, quiet: true}, c = new AbortController(), a = variantNow({...f, job: 'one'}, {priv: false}, null, c.signal), b = variantNow({...f, job: 'two'}, {priv: false}); await new Promise(r => setTimeout(r, 600)); const n = making.size; c.abort(); const [x, y] = await Promise.all([a, b]); return {n, one: x, two: y} }""", src['id'])
        ok('7 two askers share one conversion; one leaves, the other gets the file', r['n'] == 1 and r['one'].get('cancelled') and r['two']['ok'] and len(fresh()) == 2, {k: str(v)[:160] for k, v in r.items()}); forget()
        # clips that differ only in the part of the address that names them; a new signature is still the same clip
        p = Page(video('l', 'loop.mp4', q='?id=77&sig=abc') + video('m', 'loop.mp4', 540, q='?id=78&sig=abc')); p.press('mp4', '#l'); p.quiet(); a = len(fresh()); p.press('mp4', '#m'); p.quiet(); b = len(fresh()); r = Page(video('l', 'loop.mp4', q='?id=78&sig=NEW')); r.press('mp4', '#l'); r.quiet()
        ok('identity: ?id=77 and ?id=78 are two clips, a new signature is not', (a, b, len(fresh())) == (1, 2, 2), (a, b, len(fresh()))); forget()
        # 17: the page goes away during the transfer
        Handler.slow['big.mp4'] = 4_000_000; big = Page(video('b', 'big.mp4', q='?id=s17')); big.press('mp4', '#b'); x.wait(big.busy, 10, 'start'); big.p.wait_for_timeout(700); big.p.goto(url + '/page?away'); time.sleep(3); Handler.slow.clear()
        n = fresh(); ok('17 leaving during the transfer: nothing half-finished is listed', all(same(c, 'big.mp4') for c in n) and not scratch(), {'clips': len(n), 'scratch': scratch()}); forget()
        # 18: the page goes away during the conversion
        big = Page(video('b', 'big.mp4', q='?id=s18')); big.press('gif', '#b'); x.wait(lambda: any('GIF' in e['text'] and '%' in e['text'] and 'Making' in e['text'] for e in x.shadow(big.p) if e['cls'].startswith('job')) or x.sw.evaluate('making.size') or None, 40, 'conversion'); big.p.goto(url + '/page?away')
        x.wait(lambda: x.sw.evaluate('making.size') == 0 or None, 60, 'end'); time.sleep(1); n = fresh(); ok('18 leaving during the conversion: the captured original is safe and every file is whole', any(c['mime'] == 'video/mp4' and same(c, 'big.mp4') for c in n) and all(decodes(x.bytes_of(c['id']), '.' + kind(x.bytes_of(c['id']))) for c in n) and not scratch(), {'files': [c['mime'] for c in n], 'scratch': scratch()}); forget()
        ok('no setting changed by itself', x.sw.evaluate(S0) == before)
    if part in ('c', 'all'):
        # 15: a normal and a real private window save the same address: two libraries that never meet
        q = x.ctx.new_page(); q.goto('chrome://extensions/'); q.evaluate("new Promise(r => chrome.developerPrivate.updateProfileConfiguration({inDeveloperMode: true}, r))"); q.evaluate("id => new Promise(r => chrome.developerPrivate.updateExtensionConfiguration({extensionId: id, incognitoAccess: true}, r))", x.base.split('/')[2]); time.sleep(1.5)
        def back():                                # the extension restarts after this change
            try: return x.page('popup.html')
            except Exception: return None
        q = x.wait(back, 15, 'the extension to restart')
        def alive():
            for w in reversed(x.ctx.service_workers):
                try:
                    if w.evaluate("typeof ClipDB") == 'object': x.sw = w; return True
                except Exception: pass
        x.wait(alive, 10, 'the background script'); (MEDIA / 'fix.html').write_text('<!doctype html><title>Clip page</title><body style="margin:0">' + video('l', 'loop.mp4'))
        try:
            n = Page(video('l', 'loop.mp4')); n.press('mp4', '#l'); n.quiet(); w = q.evaluate("u => chrome.windows.create({incognito: true, url: u}).then(w => ({id: w.id, tab: w.tabs[0].id, priv: w.incognito}))", url + '/fix.html'); time.sleep(2.5); at = len(Handler.log)
            tell = lambda m: x.sw.evaluate("([id, m]) => chrome.tabs.sendMessage(id, m, {frameId: 0}).catch(e => String(e))", [w['tab'], m]); show = lambda c: [(k['mime'], k.get('incog')) for k in c]
            tell({'type': 'copyHover', 'form': 'gif'}); x.wait(lambda: len(x.clips()) >= 2 or None, 40, 'the private GIF'); time.sleep(1); c = x.clips(); priv = [k for k in c if k.get('incog')]; norm = [k for k in c if not k.get('incog')]
            ok('15 a GIF made in the private window from a normal clip stays private', w['priv'] and [k['mime'] for k in priv] == ['image/gif'] and [k['mime'] for k in norm] == ['video/mp4'] and not norm[0].get('last') == priv[0]['id'] and ledger('loop.mp4', at)['bytes'] == 0, show(c))
            listed = lambda p: x.sw.evaluate("p => serial(state).then(st => groupCards(st.live.concat(st.favs).filter(c => canSee(c, p))).map(c => c.variants.map(v => v.form)))", p); ok('15 a normal window does not list it', listed(False) == [['mp4']] and listed(True) == [['mp4', 'gif']], [listed(False), listed(True)])
            n.press('gif', '#l'); n.quiet(); c = x.clips(); ok('15 a normal window does not reuse it', sorted(k['mime'] for k in c if not k.get('incog')) == ['image/gif', 'video/mp4'] and len(c) == 3, show(c))
            (MEDIA / 'fix.html').write_text('<!doctype html><title>Clip page</title><body style="margin:0">' + video('l', 'loop2.mp4')); x.sw.evaluate("id => chrome.tabs.reload(id)", w['tab']); time.sleep(2.5)
            tell({'type': 'copyHover', 'form': 'mp4'}); x.wait(lambda: len(x.clips()) >= 4 or None, 40, 'the private capture'); time.sleep(.6); c = x.clips(); ok('15 a capture in the private window is private', sum(bool(k.get('incog')) for k in c) == 2, show(c))
            m = Page(video('l', 'loop2.mp4')); m.press('mp4', '#l'); m.quiet(); c = x.clips(); ok('15 the normal window saves its own copy', sum(not k.get('incog') for k in c) == 3 and len(c) == 5, show(c))
            q.evaluate("id => chrome.windows.remove(id)", w['id']); x.wait(lambda: not any(k.get('incog') for k in x.clips()) or None, 15, 'the private files to go'); ok('15 closing the private window removes its files only', len(x.clips()) == 3)
        finally: (MEDIA / 'fix.html').unlink()
    ok('no page errors', not x.errors, x.errors)
bad = [n for n, k in out if not k]
print(('FAIL ' + str(bad)) if bad else 'PASS %d checks' % len(out)); sys.exit(bool(bad))
