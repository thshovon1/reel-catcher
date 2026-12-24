"""T01/T02: exact formats from the on-page buttons, Capture Both, reuse, cancel, private windows, paste formats. usage: capture_test.py [app]"""
import sys
from harness import *
out, app = [], sys.argv[1] if len(sys.argv) > 1 else 'extension'
def ok(name, cond, info=''):
    out.append((name, bool(cond))); print('PASS' if cond else 'FAIL', name, info, flush=True)
def kind(b): return 'gif' if b[:6] in (b'GIF87a', b'GIF89a') else 'mp4' if b[4:8] == b'ftyp' else '?'
for n in ('loop.mp4', 'anim.gif', 'video2.mp4', 'big.mp4'): media(n)
BODY = '''<style>body{margin:0}video,img,.box{position:absolute}</style>
<video id=v src="/video.mp4" autoplay loop muted playsinline width=480 height=270 style="left:20px;top:20px"></video>
<video id=l src="/loop.mp4" autoplay loop muted playsinline width=480 height=270 style="left:560px;top:20px"></video>
<img id=g src="/anim.gif" width=400 height=227 style="left:20px;top:330px">
<video id=w src="/video2.mp4" autoplay loop muted playsinline width=480 height=270 style="left:560px;top:330px"></video>
<div class=box id=c contenteditable=true style="left:20px;top:620px;width:480px;height:60px;border:1px solid">chat</div>
<script>window.got=[];c.addEventListener('paste',async e=>{const f=e.clipboardData.files[0];if(!f)return;e.preventDefault();const b=new Uint8Array(await f.arrayBuffer());got.push({type:f.type,name:f.name,size:f.size,head:[...b.slice(0,12)]})})</script>'''
AT = {'v': (260, 200), 'l': (800, 200), 'g': (220, 480), 'w': (800, 500)}
with serve() as url, browser(app) as x:
    p = x.html(url, BODY); p.wait_for_function("[...document.querySelectorAll('video')].every(v=>v.readyState>=3)")
    def busy(): return any(e['cls'] == 'job' for e in x.shadow(p))
    def settle(n=None):
        time.sleep(.25); x.wait(lambda: not busy() and (n is None or len(x.clips()) == n), 60, 'capture (have %d, want %s)' % (len(x.clips()), n))
    def hover(t):
        p.mouse.move(*AT[t]); p.mouse.move(AT[t][0] + 2, AT[t][1]); p.wait_for_timeout(120)
        return x.wait(lambda: next((e for e in x.shadow(p) if e['cls'].startswith('btn') and e['box'] and e['box'][2] > 0), None), 15, 'overlay')
    def press(t, form):
        hover(t); return x.click(p, lambda e: e['tag'] == 'button' and re.search(r'\bf-' + form + r'\b', e['cls']))
    def row(): return [e['text'] for e in x.shadow(p) if e['tag'] == 'button' and e['box'] and e['box'][2] > 0 and re.search(r'btn', e['cls'])]
    def fam(c): return c.get('parent') or c['id']
    x.sw.evaluate("chrome.storage.local.set({warnResend: false})"); before = x.sw.evaluate("chrome.storage.local.get(VCP_DEFAULTS)")

    hover('v'); p.wait_for_timeout(300); ok('regular video offers Video / GIF / more', row() == ['↓ Video', '↓ GIF', '•••'], row())
    hover('l'); p.wait_for_timeout(300); ok('GIF-like loop offers MP4 / GIF / more', row() == ['↓ MP4', '↓ GIF', '•••'], row())
    hover('g'); p.wait_for_timeout(300); ok('native GIF offers GIF / convert to MP4', row() == ['↓ GIF', '↓ MP4', '•••'], row())

    press('l', 'mp4'); settle(1); c = x.clips()[0]
    ok('loop → MP4 stores real MP4 bytes', kind(x.bytes_of(c['id'])) == 'mp4', c['mime'])
    press('l', 'gif'); settle(2); g = next(y for y in x.clips() if y['id'] != c['id']); b = x.bytes_of(g['id'])
    ok('loop → GIF after its MP4 stores real GIF bytes', kind(b) == 'gif' and decodes(b, '.gif') and g['mime'] == 'image/gif')
    ok('both are one clip', fam(g) == fam(c))
    ok('the loop was transferred by us exactly once', ledger('loop.mp4')['copies'] == 1 and ledger('loop.mp4')['twice'] == 0, ledger('loop.mp4'))
    press('l', 'gif'); settle(2); press('l', 'mp4'); settle(2)
    ok('asking again reuses both', x.sw.evaluate("chrome.storage.local.get('selId')")['selId'] == c['id'])
    hover('l'); p.wait_for_timeout(500); ok('buttons show what is saved', row()[:2] == ['✓ MP4', '✓ GIF'], row())

    press('g', 'mp4'); settle(4); new = [y for y in x.clips() if y['id'] not in (c['id'], g['id'])]
    ok('native GIF → MP4 keeps the GIF and adds a real MP4', sorted(kind(x.bytes_of(y['id'])) for y in new) == ['gif', 'mp4'] and len({fam(y) for y in new}) == 1)
    ok('the original GIF is byte-identical', any(x.bytes_of(y['id']) == media('anim.gif').read_bytes() for y in new))

    press('v', 'gif'); settle(6); v = [y for y in x.clips() if y['id'] not in {c['id'], g['id'], *[n['id'] for n in new]}]
    ok('regular video → GIF, source kept with it', sorted(kind(x.bytes_of(y['id'])) for y in v) == ['gif', 'mp4'])
    src = next(y for y in v if y['mime'].startswith('video')); pr = ffprobe(x.bytes_of(src['id']), '.mp4')
    ok('source keeps its sound', any(s['codec_type'] == 'audio' for s in pr['streams']))

    Handler.hits['video2.mp4'] = 0
    hover('w'); x.click(p, lambda e: e['tag'] == 'button' and e['text'] == '•••'); x.click(p, lambda e: e['tag'] == 'button' and e['text'].startswith('Capture both')); settle(8)
    w = x.clips(); w = [y for y in w if y['id'] not in {c['id'], g['id'], *[n['id'] for n in new], *[n['id'] for n in v]}]
    ok('Capture both: MP4 and GIF from one acquisition', sorted(kind(x.bytes_of(y['id'])) for y in w) == ['gif', 'mp4'] and Handler.hits['video2.mp4'] <= 1, Handler.hits['video2.mp4'])
    after = x.sw.evaluate("chrome.storage.local.get(VCP_DEFAULTS)")
    ok('explicit choices never change a setting', before == after)
    listed = x.sw.evaluate("(async()=>{const st=await serial(state);return groupCards(st.live.concat(st.favs)).map(c=>[c.name,c.variants.map(v=>v.form)])})()")
    ok('library shows 4 clips, 2 formats each', len(listed) == 4 and all(len(l[1]) == 2 for l in listed), listed)

    # paste in a chosen format
    mp4 = next(y for y in w if y['mime'].startswith('video'))
    p.mouse.click(200, 650)
    def paste(cid, form=None, n=1, timeout=40, **kw):
        k = p.evaluate('got.length'); r = x.tell(p, {'type': 'paste', 'mode': 'paste', 'fromPopup': True, 'id': cid, 'form': form, **kw})
        if not r or not r.get('ok'): return r
        p.wait_for_function('n => got.length > n', arg=k, timeout=timeout * 1000); return p.evaluate('got.at(-1)')
    r = paste(mp4['id'], 'gif'); ok('paste as GIF sends GIF bytes', r.get('type') == 'image/gif' and bytes(r['head'][:3]) == b'GIF', r)
    r = paste(mp4['id'], 'original'); ok('paste original sends the stored file', r.get('size') == mp4['size'], r)
    r = paste(mp4['id'], 'muted'); m = next(y for y in x.clips() if y['size'] == r['size'] and y['id'] != mp4['id'])
    ok('paste muted MP4 has no sound track, the clip keeps its own', not any(s['codec_type'] == 'audio' for s in ffprobe(x.bytes_of(m['id']), '.mp4')['streams']) and len(x.bytes_of(mp4['id'])) == mp4['size'])
    gv = next(y for y in w if y['mime'] == 'image/gif'); lim = 0.4
    x.sw.evaluate("l => chrome.storage.local.set({fitRules: '127.0.0.1 1'})", lim)
    r = paste(next(y for y in v if y['mime'].startswith('video'))['id'], 'gif'); ok('GIF over nothing: within the site limit', r.get('type') == 'image/gif' and r['size'] <= 1_000_000, r)

    # confirmation
    x.sw.evaluate("chrome.storage.local.set({pasteConfirm: true, pasteForms: '127.0.0.1 gif'})"); p.wait_for_timeout(200)
    new_mp4 = next(y for y in new if y['mime'].startswith('video')); k = p.evaluate('got.length')
    x.sw.evaluate("async id => { await serial(()=>removeVariant(id, false)) }", next(y for y in new if y['mime'] == 'image/gif')['id'])
    r = x.tell(p, {'type': 'paste', 'mode': 'paste', 'fromPopup': True, 'id': new_mp4['id']})
    t = next(e for e in x.shadow(p) if e['cls'].startswith('toast')); ok('asks before optimizing', r and r['reason'] == 'asked first' and 'Optimize' in t['text'] and p.evaluate('got.length') == k, t['text'])
    x.click(p, lambda e: e['text'] == 'Optimize & paste'); p.wait_for_function('n => got.length > n', arg=k, timeout=40000)
    ok('confirmed: pastes the asked format', p.evaluate('got.at(-1).type') == 'image/gif')
    x.sw.evaluate("chrome.storage.local.set({pasteConfirm: false, pasteForms: '', fitRules: ''})")
    r = paste(None, None, ids=[mp4['id'], 'gone']); ok('several clips: a missing one stops the paste before it starts', r and not r['ok'] and 'missing' in r['reason'], r)

    # cancel leaves nothing half-made
    q = x.html(url, '<style>body{margin:0}</style><video src="/big.mp4" autoplay loop muted width=640 height=360></video>'); q.wait_for_function("document.querySelector('video').readyState>=3")
    p = q; n = len(x.clips()); AT['b'] = (320, 250); press('b', 'gif'); x.wait(busy, 10, 'job'); p.wait_for_timeout(1500)
    x.click(p, lambda e: e['tag'] == 'button' and e['cls'] == 'x'); settle(); time.sleep(.6)
    ok('cancel leaves no clip and no scratch files', len(x.clips()) == n and not [k for k in x.sw.evaluate("ClipDB.workKeys()") if not k.startswith(('fit:', 'view:'))], (len(x.clips()), n))
    press('b', 'mp4'); settle(); ok('works again after a cancel', len(x.clips()) == n + 1, (len(x.clips()), n))
    ok('no page errors', not x.errors, x.errors)
bad = [n for n, k in out if not k]
print(('FAIL ' + str(bad)) if bad else 'PASS %d checks' % len(out)); sys.exit(bool(bad))
