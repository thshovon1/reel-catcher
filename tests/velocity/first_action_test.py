"""The very first hover and the very first shortcut on a freshly opened page must already follow your settings (5.0.0 could use the defaults).
Also: a message bar uses the width it has, a long title ends in an ellipsis. usage: first_action_test.py [app]"""
import sys
from harness import *
app = sys.argv[1] if len(sys.argv) > 1 else 'extension'; out = []
def ok(n, c, i=''): out.append((n, bool(c))); print('PASS' if c else 'FAIL', n, i, flush=True)
PAGE = '<body style="margin:0"><video src="/loop.mp4" autoplay loop muted width=480 height=270></video>'
row = lambda x, p: ' '.join(e['text'] for e in x.shadow(p) if e['tag'] == 'button' and e['box'] and e['box'][2] > 0)
with serve() as url, browser(app) as x:
    for style, want in (('compact', 'Copy video •••'), ('classic', 'Copy video  GIF ↓ Save •••')):
        x.sw.evaluate("s => chrome.storage.local.set({ctrlStyle: s})", style); time.sleep(.6); got = []
        for n in range(8):
            p = x.html(url, PAGE, 'T'); p.wait_for_timeout(60 * n); p.mouse.move(200, 150); p.mouse.move(240, 170)
            x.wait(lambda: next((e for e in x.shadow(p) if e['cls'].startswith('btn') and e['box'] and e['box'][2] > 0), None), 8, 'overlay'); p.wait_for_timeout(500); got.append(row(x, p)); p.close()
        ok('first hover on 8 new pages: always the chosen style (%s)' % style, set(got) == {want}, sorted(set(got)))
    x.sw.evaluate("chrome.storage.local.set({btnShow: 'never', ctrlStyle: 'dual'})"); seen = 0
    for n in range(5):
        p = x.html(url, PAGE, 'T'); p.mouse.move(200, 150); p.mouse.move(240, 170)
        for _ in range(8): p.wait_for_timeout(60); seen += bool(row(x, p))
        p.close()
    ok('buttons turned off: never shown, not even for a moment', seen == 0, seen); x.sw.evaluate("chrome.storage.local.set({btnShow: ''})")
    got = []
    for n in range(5):
        x.sw.evaluate("async () => { await serial(wipeEverything); await chrome.storage.local.set({defForm: 'gif', keepSource: true, warnResend: false}) }")
        p = x.html(url, PAGE, 'T'); p.wait_for_timeout(600); p.bring_to_front()
        x.sw.evaluate("async () => { const [t] = await chrome.tabs.query({active: true, lastFocusedWindow: true}); chrome.tabs.sendMessage(t.id, {type: 'copyHover'}).catch(() => {}) }")
        try: x.wait(lambda: len(x.clips()) >= 2, 12, 'two files')
        except AssertionError: pass
        got.append(sorted(c['mime'] for c in x.clips())); p.close()
    ok('first shortcut on 5 new pages: GIF as chosen, and its source is kept', got == [['image/gif', 'video/mp4']] * 5, got)
    x.sw.evaluate("async () => { await serial(wipeEverything); await chrome.storage.local.set({defForm: 'auto'}) }")
    p = x.html(url, '<body style="margin:0"><video src="/big.mp4" autoplay loop muted width=760 height=430></video>', 'A page with a rather long title for a clip to see it shortened'); p.set_viewport_size({'width': 820, 'height': 560}); p.wait_for_function("document.querySelector('video').readyState>=3"); p.mouse.move(400, 150); p.mouse.move(420, 160)
    x.click(p, lambda e: e['tag'] == 'button' and 'f-gif' in e['cls']); bar = x.wait(lambda: next((e for e in x.shadow(p) if e['cls'].startswith('toast') and e['box'] and e['box'][2] > 0 and 'saved' in e['text'].lower()), None), 60, 'message')
    ok('the message bar may use more than half the window', bar['box'][2] > 420 and bar['box'][0] >= 0 and bar['box'][0] + bar['box'][2] <= 820, bar['box']); ok('no page errors', not x.errors, x.errors[:3])
bad = [n for n, k in out if not k]; print(('FAIL ' + str(bad)) if bad else 'PASS %d checks' % len(out)); sys.exit(bool(bad))
