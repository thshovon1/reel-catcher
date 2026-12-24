"""Looks at every page in every state, theme, width and Windows scaling, and measures what a person would trip over: clipped text, sideways scrolling,
weak contrast, tiny or nameless controls, controls on top of each other, invisible keyboard focus, layout that jumps.
usage: ui_audit.py [app] [out dir|-] [pages|keys|overlay|all]"""
import sys, base64
from harness import *
app = sys.argv[1] if len(sys.argv) > 1 else 'extension'; O = Path(sys.argv[2]) if len(sys.argv) > 2 and sys.argv[2] != '-' else None; part = sys.argv[3] if len(sys.argv) > 3 else 'all'; found = []; out = []
if O: O.mkdir(parents=True, exist_ok=True)
def ok(n, c, i=''): out.append((n, bool(c))); print('PASS' if c else 'FAIL', n, i, flush=True)
LOOK = r"""() => {
  const out = [], W = innerWidth, name = e => (e.id ? '#' + e.id : e.className && typeof e.className === 'string' ? '.' + e.className.split(' ')[0] : e.tagName.toLowerCase()) + ' "' + (e.innerText || e.value || e.getAttribute('aria-label') || '').trim().replace(/\s+/g, ' ').slice(0, 40) + '"';
  const cx = new OffscreenCanvas(1, 1).getContext('2d', { willReadFrequently: true }), rgba = c => { cx.clearRect(0, 0, 1, 1); cx.fillStyle = c; cx.fillRect(0, 0, 1, 1); const d = cx.getImageData(0, 0, 1, 1).data; return [d[0], d[1], d[2], d[3] / 255]; };
  const lum = c => { const f = v => (v /= 255) <= .03928 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4; return .2126 * f(c[0]) + .7152 * f(c[1]) + .0722 * f(c[2]); }, over = (a, b) => [0, 1, 2].map(i => a[i] * a[3] + b[i] * (1 - a[3])).concat(1);
  const under = e => { const l = []; let img = false; for (let n = e; n; n = n.parentElement) { const s = getComputedStyle(n), c = rgba(s.backgroundColor); if (s.backgroundImage !== 'none') img = true; if (c[3]) l.push(c); if (c[3] === 1) break; } return [l.reverse().reduce((b, a) => over(a, b), rgba(getComputedStyle(document.documentElement).backgroundColor).slice(0, 3).concat(1)), img]; };
  const seen = e => { const r = e.getBoundingClientRect(), s = getComputedStyle(e); return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && +s.opacity > .05 && e.checkVisibility({ opacityProperty: true, visibilityProperty: true }); };
  if (document.scrollingElement.scrollWidth > W + 1) out.push(['sideways', document.scrollingElement.scrollWidth + ' > ' + W + ' ' + [...document.querySelectorAll('body *')].filter(e => seen(e) && e.getBoundingClientRect().right > W + 1).slice(-1).map(name)]);
  const modal = document.querySelector('dialog:modal'), all = [...document.querySelectorAll('body *')].filter(e => seen(e) && (!modal || modal.contains(e)));   /* behind an open dialog nothing can be used */
  for (const e of all) {
    const s = getComputedStyle(e), r = e.getBoundingClientRect(), own = [...e.childNodes].some(n => n.nodeType === 3 && n.data.trim());
    if (own && r.top < innerHeight * 3) {
      if (e.scrollWidth > e.clientWidth + 1 && /hidden|clip/.test(s.overflowX) && s.textOverflow !== 'ellipsis' && e.clientWidth > 1) out.push(['cut sideways', name(e)]);
      if (e.scrollHeight > e.clientHeight + 3 && /hidden|clip/.test(s.overflowY) && s.webkitLineClamp === 'none' && e.clientHeight > 1) out.push(['cut below', name(e)]);
      if (s.textOverflow === 'ellipsis' && e.scrollWidth > e.clientWidth + 1 && !e.closest('[title]') && !e.closest('[aria-label]')) out.push(['shortened without the full text', name(e)]);
      const [bg, img] = under(e); let fg = rgba(s.color), o = 1; for (let n = e; n; n = n.parentElement) o *= +getComputedStyle(n).opacity; fg = over([fg[0], fg[1], fg[2], fg[3] * o], bg); const a = lum(fg), b = lum(bg), k = (Math.max(a, b) + .05) / (Math.min(a, b) + .05), big = parseFloat(s.fontSize) >= 18.6 || parseFloat(s.fontSize) >= 24;
      if (!img && k < (big ? 3 : 4.5) && !e.closest('[disabled],[aria-disabled=true]')) out.push(['contrast', k.toFixed(2) + ' ' + name(e)]);
      if (parseFloat(s.fontSize) < 10.5) out.push(['tiny text', s.fontSize + ' ' + name(e)]);
    }
  }
  const ctl = all.filter(e => e.matches('button,a[href],input:not([type=hidden]),select,textarea,summary,[role=button],[role=tab],[role=switch],[role=slider],[tabindex="0"]'));
  for (const e of ctl) {
    const r = e.getBoundingClientRect(), lab = e.labels && [...e.labels].map(l => l.innerText).join(' ').trim(), n = (e.getAttribute('aria-label') || e.getAttribute('aria-labelledby') || lab || e.innerText || e.title || e.placeholder || (e.matches('input[type=button],input[type=submit]') ? e.value : '') || [...e.querySelectorAll('img[alt],svg title')].map(i => i.alt || i.textContent).join('')).trim();
    if (!n) out.push(['no name', name(e) + ' ' + e.outerHTML.slice(0, 80)]);
    const hit = e.labels && e.labels.length ? Math.max(r.height, ...[...e.labels].map(l => l.getBoundingClientRect().height)) : r.height;
    const mx = r.left + r.width / 2, my = r.top + r.height / 2, on = (x, y) => { const h = document.elementFromPoint(x, y); return h === e || e.contains(h); }, inview = my > 12 && my < innerHeight - 12, wide = r.width >= 23.5 || inview && on(mx - 11.5, my) && on(mx + 11.5, my), tall = hit >= 23.5 || inview && on(mx, my - 11.5) && on(mx, my + 11.5);   // what counts is where a click lands
    if ((!tall || !wide && !(e.labels && e.labels.length)) && !(e.tagName === 'A' && getComputedStyle(e).display === 'inline')) out.push(['small target', Math.round(r.width) + '×' + Math.round(r.height) + ' ' + name(e)]);
  }
  const top = ctl.filter(e => { const r = e.getBoundingClientRect(); return r.top >= 0 && r.bottom <= innerHeight && r.left >= 0 && r.right <= W; });
  const shown = e => { const r = e.getBoundingClientRect(), y = r.top + r.height / 2; for (let n = e.parentElement; n; n = n.parentElement) if (/auto|scroll|hidden|clip/.test(getComputedStyle(n).overflowY)) { const q = n.getBoundingClientRect(); if (n !== document.body && n !== document.documentElement && (y > q.bottom || y < q.top)) return false; } return true; };   /* scrolled out of its list */
  for (const e of top.filter(shown)) { const r = e.getBoundingClientRect(), h = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); if (h && h !== e && !e.contains(h) && !h.contains(e) && !(e.labels && [...e.labels].some(l => l.contains(h))) && h.matches('button,a,input,select,button *,a *') && !(() => { for (let n = h; n; n = n.parentElement) if (/sticky|fixed/.test(getComputedStyle(n).position) && !n.contains(e)) return true; for (let n = e; n; n = n.parentElement) if (n.inert) return true; const f = document.querySelector('#viewer,#focus,dialog[open]'); return f && !f.hidden && f.contains(h) && !f.contains(e); })())   /* a bar that stays in place over a scrolling list is meant to */ out.push(['covered', name(e) + ' by ' + name(h)]); }
  return out;
}"""
PUT = "async ([id, b64s, mime, extra]) => { const b = new Blob([unb64(b64s)], {type: mime}); await ClipDB.put(Object.assign({id, kind: /gif/.test(mime)?'gif':'video', mime, size: b.size, info: '', created: Date.now(), name: id, thumb: '', src: 'https://example.com/a', key: '', expires: Date.now()+7.2e6}, extra), b) }"
def thumb(a, b):
    p = MEDIA / f'th-{a}-{b}.jpg'
    if not p.exists(): ff('-f', 'lavfi', '-i', f'gradients=size=328x184:c0=0x{a}:c1=0x{b}:x0=0:y0=0:x1=328:y1=184:d=1', '-frames:v', 1, p)
    return 'data:image/jpeg;base64,' + base64.b64encode(p.read_bytes()).decode()
def fill(x):
    T = [thumb('102a43', 'f0b429'), thumb('ffffff', 'ffe8d6'), thumb('1f4d3a', '9ae6b4'), thumb('3d2c5e', 'ff76af')]; now = int(time.time() * 1000)
    items = [('video.mp4', 'Harbour at dusk', {'fav': True, 'expires': None, 'note': 'for the talk', 'tags': ['sea', 'evening']}), ('loop.mp4', 'Reaction loop with a rather long descriptive title that keeps going on and on', {}), ('video2.mp4', 'Fractal zoom', {}), ('anim.gif', 'ঢেউয়ের ছোট্ট অ্যানিমেশন', {}), ('big.mp4', 'Big file', {})]
    for i, (f, n, e) in enumerate(items): x.sw.evaluate(PUT, [f'c{i}', base64.b64encode(media(f).read_bytes()).decode(), 'image/gif' if f.endswith('gif') else 'video/mp4', dict({'name': n, 'thumb': T[i % 4], 'created': now - i * 60000, 'w': 640, 'h': 360, 'dur': 4}, **e)])
    x.sw.evaluate(PUT, ['g0', base64.b64encode(media('anim.gif').read_bytes()).decode(), 'image/gif', {'name': 'Harbour at dusk', 'thumb': T[0], 'created': now - 30000, 'parent': 'c0', 'fav': True, 'expires': None, 'w': 240, 'h': 136, 'dur': 2}])
    x.sw.evaluate("()=>refresh()"); time.sleep(3)
THEMES = ['velocity', 'midnight', 'night', 'frost']
with browser(app) as x:
    fill(x); themes = x.page('options.html'); THEMES = [t for t in themes.evaluate("[...document.querySelector('#theme').options].map(o=>o.value)") if t != 'system']; themes.close()
    STATES = {   # page, address, width, height, what to do first
        'popup': ('popup.html', 438, 590, None), 'panel': ('popup.html?panel=1', 400, 760, None), 'panel narrow': ('popup.html?panel=1', 300, 700, None), 'panel wide': ('popup.html?panel=1', 720, 760, None),
        'gallery': ('popup.html?panel=1', 400, 760, lambda p: p.click('#viewBtn')), 'focus': ('popup.html?panel=1', 400, 760, lambda p: (p.keyboard.press('Tab'), p.locator('.card,.item').first.hover(), p.evaluate("(document.querySelector('.card [data-act=focus],.card .focus,[title*=\"ull\"][title*=\"iew\"]')||document.querySelector('.thumb,.th')).click()"))),
        'filter': ('popup.html?panel=1', 400, 760, lambda p: p.click('#filterBtn')), 'commands': ('popup.html?panel=1', 400, 760, lambda p: p.keyboard.press('Control+k')), 'more menu': ('popup.html?panel=1', 400, 760, lambda p: p.click('#toolsBtn')),
        'clip menu': ('popup.html?panel=1', 400, 760, lambda p: p.locator('[title="More actions"],[aria-label="More actions"]').nth(1).click()), 'format menu': ('popup.html?panel=1', 400, 760, lambda p: p.locator('.fc.more').nth(1).click()), 'select': ('popup.html?panel=1', 400, 760, lambda p: (p.click('#selBtn'), p.locator('.card').nth(0).click(), p.locator('.card').nth(2).click())),
        'montage': ('editor.html?id=c1', 1280, 800, lambda p: (p.click('#montageBtn'), p.wait_for_timeout(700))), 'montage narrow': ('editor.html?id=c1', 520, 800, lambda p: (p.click('#montageBtn'), p.wait_for_timeout(700))), 'settings full': ('options.html', 1200, 3200, lambda p: p.evaluate("document.querySelectorAll('details').forEach(d=>d.open=true)")), 'manager storage': ('manager.html#storage', 1200, 800, None), 'manager trash': ('manager.html#deleted', 1200, 800, None), 'manager duplicates': ('manager.html#duplicates', 1200, 800, None), 
        'settings': ('options.html', 1200, 800, None), 'settings 150%': ('options.html', 800, 533, None), 'settings narrow': ('options.html', 420, 760, None), 'downloads': ('downloads.html', 1200, 800, None), 'downloads narrow': ('downloads.html', 480, 760, None),
        'manager': ('manager.html', 1200, 800, None), 'manager narrow': ('manager.html', 480, 760, None), 'studio': ('editor.html?id=c1', 1280, 800, None), 'studio 150%': ('editor.html?id=c1', 853, 533, None), 'studio narrow': ('editor.html?id=c1', 520, 800, None), 'news': ('news.html', 900, 700, None), 'diagnostics': ('diag.html', 900, 700, None)}
    if part in ('pages', 'menus', 'all'):
        SMALL = {'filter', 'commands', 'more menu', 'clip menu', 'format menu', 'select', 'montage', 'montage narrow', 'settings full', 'manager storage', 'manager trash', 'manager duplicates'}
        for th in THEMES if part != 'menus' else [THEMES[0], 'frost']:
            x.sw.evaluate("t => chrome.storage.local.set({theme: t})", th)
            for n, (u, w, h, prep) in STATES.items():
                if (n in SMALL) != (part == 'menus') and part != 'all' or n in SMALL and th not in (THEMES[0], 'frost'): continue
                if th != THEMES[0] and re.search('narrow|wide|150', n): continue
                p = x.page(u, (w, h)); p.wait_for_timeout(1300 if 'editor' in u else 700)
                try: prep and prep(p); p.wait_for_timeout(300 if prep else 0)
                except Exception as e: found.append((th, n, 'state', str(e)[:90]))
                for f in p.evaluate(LOOK): found.append((th, n, *f))
                if O: p.screenshot(path=str(O / f'{n.replace(" ", "-").replace("%", "")}-{th}.png'))
                p.close()
        seen = {}; [seen.setdefault((k, re.sub(r'^[\d.×]+ ', '', d)), []).append((t, n, d)) for t, n, k, d in found]
        for (k, d), l in sorted(seen.items()): print('%-32s %s   [%s] %s' % (k, l[0][2], ', '.join(sorted({t for t, *_ in l})), ', '.join(sorted({n for _, n, _ in l}))[:90]))
        for k in ('sideways', 'cut sideways', 'cut below', 'shortened without the full text', 'contrast', 'no name', 'small target', 'covered', 'tiny text', 'state'): ok(k + ': none', not any(q[0] == k for q in seen), len([1 for q in seen if q[0] == k]))
        ok('no page errors', not x.errors, x.errors[:3])
FOCUS = r"""() => { let e = document.activeElement; while (e && e.shadowRoot && e.shadowRoot.activeElement) e = e.shadowRoot.activeElement; if (!e || e === document.body) return null;
  const s = getComputedStyle(e), r = e.getBoundingClientRect(), mark = [s.outlineStyle, s.outlineWidth, s.outlineColor, s.boxShadow, s.borderColor, s.backgroundColor].join('|'); const ring = s.outlineStyle !== 'none' && parseFloat(s.outlineWidth) >= 1;
  const lab = e.closest('label'), box = () => { const q = lab && getComputedStyle(lab); return q ? q.outlineStyle + q.outlineWidth + q.boxShadow + q.borderColor : ''; }, was = box();   /* a search box may show it on its frame */
  e.blur(); const other = box(), t = getComputedStyle(e), off = [t.outlineStyle, t.outlineWidth, t.outlineColor, t.boxShadow, t.borderColor, t.backgroundColor].join('|'); e.focus({ focusVisible: true, preventScroll: true });
  window.__n = window.__n || new Map(); if (!window.__n.has(e)) window.__n.set(e, window.__n.size); return { n: window.__n.get(e), id: (e.id || e.className || e.tagName) + ' "' + (e.innerText || e.getAttribute('aria-label') || '').trim().slice(0, 25) + '"', ring: ring || mark !== off || was !== other, seen: r.width > 0 && r.bottom > 0 && r.top < innerHeight && r.right > 0 && r.left < innerWidth }; }"""
if part in ('keys', 'all'):
    with browser(app, reduced_motion='reduce') as x:
        fill(x)
        for n, u, size in (('popup', 'popup.html', (438, 590)), ('panel', 'popup.html?panel=1', (400, 760)), ('settings', 'options.html', (1200, 800)), ('downloads', 'downloads.html', (1200, 800)), ('manager', 'manager.html', (1200, 800)), ('studio', 'editor.html?id=c1', (1280, 800))):
            p = x.page(u, size); p.wait_for_timeout(1300); dark, away, got = set(), set(), {}; p.evaluate("document.activeElement?.blur()")
            for _ in range(220):
                p.keyboard.press('Tab'); f = p.evaluate(FOCUS)
                if not f: 
                    if len(got) > 3: break
                    continue
                if f['n'] in got and f['n'] == 0: break
                got[f['n']] = f['id']
                if not f['ring']: dark.add(f['id'])
                if not f['seen']: away.add(f['id'])
            ok(n + ': the keyboard reaches %d controls, each shows it has the focus' % len(got), len(got) > 5 and not dark, sorted(dark)[:6]); ok('… and is in view', not away, sorted(away)[:6])
            run = p.evaluate("document.getAnimations().filter(a => a.playState === 'running' && a.effect.getTiming().iterations !== 1).map(a => a.animationName || a.transitionProperty)"); ok('… no endless motion with reduced motion on', not run, run); p.close()
if part in ('overlay', 'all'):
    from PIL import Image
    BG = {'bright': 'color=c=0xfdfdfa:size=480x270:rate=10', 'dark': 'color=c=0x050507:size=480x270:rate=10', 'colour': 'gradients=size=480x270:rate=10:c0=0xff2d95:c1=0x2dd4ff:speed=0.02', 'busy': 'testsrc2=size=480x270:rate=10', 'noise': 'nullsrc=size=480x270:rate=10,geq=random(1)*255:random(2)*255:random(3)*255', 'grey': 'color=c=0x8a8a92:size=480x270:rate=10'}
    for n, s in BG.items():
        if not (MEDIA / f'bg-{n}.mp4').exists(): ff('-f', 'lavfi', '-i', s, '-t', 2, '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-an', MEDIA / f'bg-{n}.mp4')
    lum = lambda c: sum(k * ((v / 255 / 12.92) if v / 255 <= .03928 else ((v / 255 + .055) / 1.055) ** 2.4) for k, v in zip((.2126, .7152, .0722), c)); ratio = lambda a, b: (max(lum(a), lum(b)) + .05) / (min(lum(a), lum(b)) + .05)
    for scale in (1, 1.25, 1.5):
        low = {}; edge = {}
        with serve() as url, browser(app, device_scale_factor=scale) as x:
            for n in BG:
                p = x.html(url, '<style>body{margin:20px;background:#fff}</style><video src="/bg-%s.mp4" autoplay loop muted width=480 height=270></video>' % n, 'BG ' + n); p.set_viewport_size({'width': 520, 'height': 310}); p.wait_for_function("document.querySelector('video').readyState>=3"); p.mouse.move(200, 150); p.mouse.move(240, 170)
                x.wait(lambda: next((e for e in x.shadow(p) if e['cls'].startswith('btn') and e['box'] and e['box'][2] > 0), None), 15, 'overlay'); p.mouse.move(300, 200); p.wait_for_timeout(500); raw = p.screenshot(); f = O and O / f'overlay-{n}-{int(scale * 100)}.png'
                if f: f.write_bytes(raw)
                import io; im = Image.open(io.BytesIO(raw)).convert('RGB'); bs = [e for e in x.shadow(p) if e['tag'] == 'button' and e['box'] and e['box'][2] > 0]
                for e in bs:
                    a, t, w, h = [v * scale for v in e['box']]; crop = im.crop((round(a + 6 * scale), round(t + 6 * scale), round(a + w - 6 * scale), round(t + h - 6 * scale))); px = sorted((crop.get_flattened_data if hasattr(crop, 'get_flattened_data') else crop.getdata)(), key=lum); text, back = px[-max(1, len(px) // 200)], px[len(px) // 3]; low[n + ' ' + e['text']] = round(ratio(text, back), 1)
                    outside = im.getpixel((round(a + w / 2), min(im.height - 1, round(t + h + 9 * scale)))); rim = im.getpixel((round(a + w / 2), int(t + h - 1))); edge[n + ' ' + e['text']] = round(max(ratio(rim, outside), ratio(back, outside)), 1)
                names = [e['text'] for e in bs]
                p.close()
        ok('scaling %d%%: button text is readable over every background (lowest %.1f : 1)' % (scale * 100, min(low.values())), min(low.values()) >= 7, sorted(low.items(), key=lambda q: q[1])[:3]); ok('… and stands out from the picture', min(edge.values()) >= 1.25, sorted(edge.items(), key=lambda q: q[1])[:3])
    # accidental double click, keyboard, narrow player, two players
    with serve() as url, browser(app) as x:
        p = x.html(url, '<style>body{margin:0}</style><video src="/video2.mp4" autoplay loop muted width=480 height=270></video>', 'Double'); p.wait_for_function("document.querySelector('video').readyState>=3"); p.mouse.move(200, 150); p.mouse.move(240, 170)
        g = lambda form: x.wait(lambda: next((e for e in x.shadow(p) if re.search(r'\bf-' + form + r'\b', e['cls']) and e['box'] and e['box'][2] > 0), None), 15, 'button')
        b = g('gif')['box']; p.mouse.dblclick(b[0] + b[2] / 2, b[1] + b[3] / 2); p.wait_for_timeout(6000); c = x.clips(); ok('double click on GIF starts it once and does not stop it', sorted(q['mime'] for q in c) == ['image/gif', 'video/mp4'], [q['mime'] for q in c])
        p.close()
bad = [n for n, k in out if not k]; print(('FAIL ' + str(bad)) if bad else 'PASS %d checks' % len(out)); sys.exit(bool(bad))
