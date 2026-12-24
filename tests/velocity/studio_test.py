"""Clip Studio 2.0 through its own page; outputs are checked with FFmpeg. usage: studio_test.py [app] [shots]"""
import sys, base64
from harness import *
from PIL import Image
import io
app = sys.argv[1] if len(sys.argv) > 1 else 'extension'; shots = Path(sys.argv[2]) if len(sys.argv) > 2 else None; out = []
def ok(n, c, i=''): out.append((n, bool(c))); print('PASS' if c else 'FAIL', n, i, flush=True)
PUT = "async ([id, b64s, mime, extra]) => { const b = new Blob([unb64(b64s)], {type: mime}); await ClipDB.put(Object.assign({id, kind: /gif/.test(mime)?'gif':'video', mime, size: b.size, info:'', created: Date.now(), name:id, thumb:'', src:'', key:'', expires: Date.now()+7200000, probed: 9}, extra), b); refresh() }"
tmp = Path(tempfile.mkdtemp())
def probe(raw, ext):
    f = tmp / ('o.' + ext); f.write_bytes(raw)
    j = json.loads(subprocess.check_output(['ffprobe','-v','error','-count_frames','-show_streams','-show_format','-of','json',str(f)])); v = next(s for s in j['streams'] if s['codec_type'] == 'video'); a = next((s for s in j['streams'] if s['codec_type'] == 'audio'), None)
    return {'w': v['width'], 'h': v['height'], 'n': int(v['nb_read_frames']), 'dur': float(j['format']['duration']), 'v': v['codec_name'], 'a': a and a['codec_name'], 'adur': a and float(a.get('duration') or 0)}
def pic(raw, ext, t=0):
    f = tmp / ('p.' + ext); f.write_bytes(raw); return Image.open(io.BytesIO(subprocess.check_output(['ffmpeg','-v','error','-ss',str(t),'-i',str(f),'-frames:v','1','-f','image2pipe','-c:v','png','-']))).convert('RGB')
def last(raw): im = Image.open(io.BytesIO(raw)); im.seek(im.n_frames - 1); return im.convert('RGB')
with browser(app) as x:
    def put(id, raw, mime, **e): x.sw.evaluate(PUT, [id, base64.b64encode(raw).decode(), mime, e])
    put('vid', media('video.mp4').read_bytes(), 'video/mp4', name='Harbour'); put('gif', media('anim.gif').read_bytes(), 'image/gif', name='Reaction')
    # four coloured corners, to see turns and mirrors; and a file whose frame rate changes
    q = tmp / 'q.mp4'; ff('-f','lavfi','-i','color=red:160x90:r=25','-f','lavfi','-i','color=lime:160x90:r=25','-f','lavfi','-i','color=blue:160x90:r=25','-f','lavfi','-i','color=white:160x90:r=25','-filter_complex','[0][1]hstack[a];[2][3]hstack[b];[a][b]vstack','-t',2,'-pix_fmt','yuv420p','-c:v','libx264',q); put('corners', q.read_bytes(), 'video/mp4', name='Corners')
    r = tmp / 'r.mp4'; ff('-f','lavfi','-i',"testsrc2=size=320x180:rate=30",'-t',3,'-vf',"select='if(lt(t,1.5),1,not(mod(n,3)))'",'-fps_mode','vfr','-pix_fmt','yuv420p','-c:v','libx264',r); put('vfr', r.read_bytes(), 'video/mp4', name='Changing rate')
    p = x.page('editor.html?id=vid', (1360, 900)); until = lambda js, t=20: x.wait(lambda: p.evaluate(js), t, js[:100]); p.on('dialog', lambda d: d.accept())
    def go(id): p.goto(x.base + 'editor.html?id=' + id); until("!document.querySelector('#make').disabled"); until("document.querySelector('#v').readyState>=2&&!document.querySelector('#v').seeking")
    def export(btn, t=60):
        n = {c['id'] for c in x.clips()}; p.locator(btn).click(); until("getComputedStyle(document.querySelector('#done')).display==='flex'||getComputedStyle(document.querySelector('#err')).display==='block'||getComputedStyle(document.querySelector('#soundAsk')).display==='block'", t)
        if p.evaluate("getComputedStyle(document.querySelector('#done')).display!=='flex'"): return None
        c = next(c for c in x.clips() if c['id'] == p.evaluate("document.querySelector('#done').dataset.id")); return c, x.bytes_of(c['id'])
    def shot(n):
        if shots: shots.mkdir(parents=True, exist_ok=True); p.wait_for_timeout(200); p.screenshot(path=str(shots / (n + '.png')))
    go('vid'); until("document.querySelector('#frameInfo').textContent.includes('30 fps')"); until("document.querySelector('#est .big')"); until("document.querySelector('#estMp4 .big')"); shot('s-open'); ok('both sizes estimated, frame rate read', True, [p.locator('#est .big').inner_text(), p.locator('#estMp4 .big').inner_text()])
    est = p.locator('#est .big').inner_text(); c, raw = export('#make'); i = probe(raw, 'gif'); near = float(re.findall(r'[\d.]+', est)[0]) * (1 if 'MB' in est else .001); ok('GIF export is a GIF of the whole clip, close to the estimate', raw[:3] == b'GIF' and abs(i['dur'] - 4) < .15 and c['parent'] == 'vid' and .6 < near * 1.048576e6 / len(raw) < 1.6, [est, len(raw), i])
    # frame steps and exact cut
    p.locator('#v').evaluate("v=>{v.pause();v.currentTime=1.001}"); p.wait_for_timeout(300); p.keyboard.press('ArrowRight'); p.wait_for_timeout(250); p.keyboard.press('ArrowRight'); p.wait_for_timeout(250); p.keyboard.press('i'); p.wait_for_timeout(100); a = float(p.locator('#inS').input_value())
    for _ in range(3): p.keyboard.press('ArrowRight'); p.wait_for_timeout(200)
    p.keyboard.press('ArrowLeft'); p.wait_for_timeout(200); p.keyboard.press('o'); p.wait_for_timeout(100); b = float(p.locator('#outS').input_value()); ok('steps land on frames: start is a frame time, the end includes the shown frame', abs(a * 30 - round(a * 30)) < .05 and abs(a - 1.0667) < .02 and round((b - a) * 30) == 3, [a, b])
    c, raw = export('#cut'); i = probe(raw, 'mp4'); ok('MP4 cut has exactly those frames', i['n'] == 3 and i['v'] == 'h264', i)
    # turns: right turn then mirror, verified by corner colours
    go('corners'); p.locator('#turnSeg [data-v=right]').click(); shot('s-turn'); vis = p.evaluate("(()=>{const v=document.querySelector('#v').getBoundingClientRect(),s=document.querySelector('#stage').getBoundingClientRect();return [v.width<v.height, v.top>=s.top-1&&v.bottom<=s.bottom+1]})()"); ok('turned picture fits the stage', all(vis), vis)
    name = lambda px: 'red' if px[0] > 180 and px[1] < 90 else 'lime' if px[1] > 180 and px[0] < 90 else 'blue' if px[2] > 180 and px[0] < 90 else 'white' if min(px) > 180 else px
    corners = lambda im: [name(im.getpixel((int(im.width * fx), int(im.height * fy)))) for fx, fy in ((.25, .25), (.75, .25), (.25, .75), (.75, .75))]
    c, raw = export('#cut'); i = probe(raw, 'mp4'); ok('rotate right', (i['w'], i['h']) == (180, 320) and corners(pic(raw, 'mp4')) == ['blue', 'red', 'white', 'lime'], corners(pic(raw, 'mp4')))
    p.locator('#turnSeg [data-v=flipH]').click(); p.locator('#viewSeg [data-v=after]').click(); until("!document.querySelector('#after').hidden && document.querySelector('#after').width===180"); p.wait_for_timeout(500)
    pre = p.evaluate("(()=>{const c=document.querySelector('#after'),g=c.getContext('2d');return [[.25,.25],[.75,.25],[.25,.75],[.75,.75]].map(([x,y])=>[...g.getImageData(c.width*x|0,c.height*y|0,1,1).data].slice(0,3))})()"); shot('s-after')
    c, raw = export('#cut'); ok('rotate + mirror; the After preview shows the same picture', corners(pic(raw, 'mp4')) == ['red', 'blue', 'lime', 'white'] == [name(tuple(q)) for q in pre], [name(tuple(q)) for q in pre])
    p.locator('#viewSeg [data-v=edit]').click(); p.locator('#cropSeg [data-v="1"]').click(); c, raw = export('#cut'); i = probe(raw, 'mp4'); ok('crop is taken from the turned picture', (i['w'], i['h']) == (180, 180), i)
    p.locator('#undo').click(); p.locator('#undo').click(); ok('undo covers turns and crop', p.evaluate("document.querySelector('#turnSeg [data-v=flipH]').getAttribute('aria-pressed')") == 'false'); 
    # reverse, boomerang, speed, volume, sound
    go('vid'); p.fill('#outS', '2'); p.press('#outS', 'Enter'); p.locator('#speedSeg [data-v="2"]').click(); p.locator('#fxSeg [data-v=boomerang]').click(); hint = p.locator('#fxHint').inner_text(); c, raw = export('#cut'); i = probe(raw, 'mp4')
    ok('speed + boomerang: right length, sound kept and as long as the picture', abs(i['dur'] - 2) < .1 and i['a'] and abs(i['adur'] - 2) < .1 and 'same pitch' in hint and 'backwards' in hint, [i, hint])
    p.locator('#hear').click(); until("(!document.querySelector('#heard').paused||document.querySelector('#heard').ended)&&document.querySelector('#heard').duration>0"); ok('sound can be heard before exporting', p.evaluate("document.querySelector('#heard').duration") > 1.8)
    p.locator('#muteSeg [data-v=mute]').click(); c, raw = export('#cut'); ok('mute removes the sound', probe(raw, 'mp4')['a'] is None)
    # presets
    p.fill('#mineName', 'Square loop'); p.locator('#mineSave').click(); go('vid'); ok('a new clip starts clean', p.evaluate("document.querySelector('#fxSeg [data-v=boomerang]').getAttribute('aria-pressed')") == 'false'); p.locator('#mineUse').click(); ok('saved preset applied', p.evaluate("['#fxSeg [data-v=boomerang]','#muteSeg [data-v=mute]','#speedSeg [data-v=\"2\"]'].every(s=>document.querySelector(s).getAttribute('aria-pressed')==='true')"))
    # text layer: add, type, drag, time window; the picture changes only while it shows
    go('corners'); p.locator('#addText').click(); p.keyboard.type('HELLO'); L = p.locator('.layer').bounding_box(); p.mouse.move(L['x'] + 5, L['y'] + 5); p.mouse.down(); p.mouse.move(L['x'] + 85, L['y'] + 65, steps=4); p.mouse.up(); M = p.locator('.layer').bounding_box(); p.locator('#textList .more input').nth(3).fill('1'); p.locator('#textList .more input').nth(3).press('Tab'); shot('s-text')
    c, raw = export('#cut'); d = lambda t: sum(1 for px in pic(raw, 'mp4', t).getdata() if max(px) < 40); ok('text follows the drag and its end time', abs(M['x'] - L['x'] - 80) < 3 and d(.4) > 60 and d(1.5) < 10, [d(.4), d(1.5)])
    go('vid')
    # fine-tune values reach the encoder; estimates follow
    p.locator('.fine summary').click(); p.fill('#ftSide', '200'); p.press('#ftSide', 'Tab'); p.fill('#ftFps', '7'); p.press('#ftFps', 'Tab'); c, raw = export('#make'); i = probe(raw, 'gif'); ok('fine-tuned width and frame rate used', i['w'] in range(190, 212) and abs(i['n'] / i['dur'] - 7) < 1.6, i)
    # a file with a changing frame rate keeps its length and pictures
    go('vfr'); c, raw = export('#make'); i = probe(raw, 'gif'); ok('changing frame rate: GIF keeps the length', abs(i['dur'] - 3) < .2, i)
    # GIF as source
    go('gif'); p.locator('#fxSeg [data-v=reverse]').click(); c, raw = export('#make'); i = probe(raw, 'gif'); ok('a GIF can be edited: reversed GIF', raw[:3] == b'GIF' and abs(i['dur'] - 2) < .15 and c['parent'] == 'gif', i); src, rev = pic(media('anim.gif').read_bytes(), 'gif', 0), last(raw); df = sum(abs(a - b) for A, B in zip(src.resize((24, 14)).getdata(), rev.resize((24, 14)).getdata()) for a, b in zip(A, B)) / (24 * 14 * 3); ok('its last picture is the first of the source', df < 14, round(df, 1))
    # the clip leaves the library while it is open
    go('corners'); x.sw.evaluate("ClipDB.del(['corners'])"); c, raw = export('#cut'); ok('clip gone while editing: the export still works and only it is kept', raw[4:8] == b'ftyp' and not any(k['id'] == 'corners' for k in x.clips()) and not c.get('parent'), [k['name'] for k in x.clips() if k['name'] == 'Corners'].__len__())
    # sizes
    bad = []
    for w in (380, 700, 1000, 1360):
        p.set_viewport_size({'width': w, 'height': 860}); p.wait_for_timeout(120)
        if not p.evaluate("document.documentElement.scrollWidth<=innerWidth"): bad.append(w)
    ok('no sideways scrolling from 380 to 1360 px', not bad, bad); p.set_viewport_size({'width': 380, 'height': 860}); shot('s-narrow')
    ok('no page errors', not x.errors, x.errors)
bad = [n for n, k in out if not k]; print(('FAIL ' + str(bad)) if bad else 'PASS %d checks' % len(out)); shutil.rmtree(tmp); sys.exit(bool(bad))
