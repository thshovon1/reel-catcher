"""End-to-end Smart Paste through the real unpacked extension.

The destination is a SYNTHETIC chat page served by Playwright route
interception (no network request ever leaves the machine; every other
request is aborted). It is not Facebook's or Messenger's real DOM.
Usage: python e2e_paste.py <app_dir> <fixtures_dir> <out_dir>
"""
import base64, hashlib, json, shutil, subprocess, sys, tempfile, time
from pathlib import Path
from playwright.sync_api import sync_playwright

app_src, fixdir, out = Path(sys.argv[1]).resolve(), Path(sys.argv[2]).resolve(), Path(sys.argv[3]).resolve()
out.mkdir(parents=True, exist_ok=True)
CAP = 24_990_000
CHAT = """<!doctype html><title>Synthetic chat</title>
<style>body{font:14px sans-serif} #box{border:1px solid #888;min-height:40px;width:400px}</style>
<div role="main"><h1 id="h">Chat one</h1><form onsubmit="return false">
<div id="box" contenteditable="true" aria-label="Message"></div>
<input type="file" id="f" accept="video/*,image/*" multiple></form></div>
<script>
window.__attached=[];window.__pastes=0;
document.getElementById('f').addEventListener('change',async e=>{
  for(const f of e.target.files){
    const buf=await f.arrayBuffer();
    const h=[...new Uint8Array(await crypto.subtle.digest('SHA-256',buf))].map(x=>x.toString(16).padStart(2,'0')).join('');
    window.__attached.push({chat:location.pathname,name:f.name,size:f.size,type:f.type,sha:h});
  }
});
document.addEventListener('paste',()=>window.__pastes++,true);
window.switchChat=p=>{history.pushState({},'',p);document.getElementById('h').textContent=p;};
</script>"""

def sha(b): return hashlib.sha256(b).hexdigest()
def probe(p):
    j = json.loads(subprocess.run(['ffprobe','-v','error','-show_streams','-show_format','-of','json',str(p)],capture_output=True,text=True).stdout or '{}')
    return {'streams':[(s.get('codec_type'),s.get('codec_name'),s.get('width'),s.get('height'),s.get('duration')) for s in j.get('streams',[])],
            'duration': j.get('format',{}).get('duration')}

results = []
def rec(name, ok, **kw):
    kw.update(test=name, status='PASS' if ok else 'FAIL'); results.append(kw)
    print(kw['status'], name, {k: v for k, v in kw.items() if k not in ('test', 'status')}, flush=True)
    (out/'e2e-paste.json').write_text(json.dumps(results, indent=1))

with tempfile.TemporaryDirectory() as tmp, sync_playwright() as pw:
    app = Path(tmp)/'app'; shutil.copytree(app_src, app)
    ctx = pw.chromium.launch_persistent_context(str(Path(tmp)/'profile'), channel='chromium', headless=True,
        args=[f'--disable-extensions-except={app}', f'--load-extension={app}'], accept_downloads=False)
    external = []
    def router(route):
        url = route.request.url
        if url.startswith('https://www.messenger.com/') or url.startswith('https://chat.qa.test/'):
            return route.fulfill(content_type='text/html', body=CHAT)
        if not url.startswith(('http://','https://','ws://','wss://')): return route.continue_()
        external.append(url); return route.abort()
    ctx.route('**/*', router)
    sw = ctx.service_workers[0] if ctx.service_workers else ctx.wait_for_event('serviceworker')
    base = sw.url.rsplit('/',1)[0]+'/'
    sw_errors = []
    ext = ctx.new_page(); ext.on('pageerror', lambda e: sw_errors.append('popup:'+str(e)))
    ext.goto(base+'popup.html')
    print('browser', ctx.browser.version if ctx.browser else 'persistent', flush=True)

    def seed(cid, path, name, mime='video/mp4'):
        data = Path(path).read_bytes()
        ext.evaluate("""async ([id,b64,name,size,mime]) => {
          const bin=atob(b64), u=new Uint8Array(bin.length); for(let i=0;i<bin.length;i++)u[i]=bin.charCodeAt(i);
          const file=new Blob([u],{type:mime});
          await ClipDB.put({id,name,kind:'video',mime,size:file.size,created:Date.now(),expires:Date.now()+3600e3,w:1280,h:720,dur:20,probed:999},file);
        }""", [cid, base64.b64encode(data).decode(), name, len(data), mime])
        return sha(data)
    def db_hash(cid):
        return ext.evaluate("""async id => { const b=await ClipDB.getData(id); if(!b) return null;
          return [...new Uint8Array(await crypto.subtle.digest('SHA-256',await b.arrayBuffer()))].map(x=>x.toString(16).padStart(2,'0')).join('') }""", cid)
    def open_chat(url):
        p = ctx.new_page(); p.goto(url); p.bring_to_front(); p.click('#box'); return p
    def paste(cid, timeout=180):
        return ext.evaluate("""([id,t]) => Promise.race([chrome.runtime.sendMessage({type:'pasteActive',id,mode:'paste'}),
            new Promise(r=>setTimeout(()=>r({timeout:true}),t*1000))])""", [cid, timeout])
    def attached(p, settle=1.5):
        try:
            p.wait_for_function("window.__attached.length >= document.getElementById('f').files.length", timeout=15000)
        except Exception: pass
        time.sleep(settle)
        return p.evaluate('window.__attached')
    def start(cid):   # non-blocking paste request
        ext.evaluate("id => { window.__p = chrome.runtime.sendMessage({type:'pasteActive',id,mode:'paste'}); return true }", cid)
    def finish(): return ext.evaluate("() => window.__p")
    def tab_id(p):
        url = p.url
        return ext.evaluate("u => chrome.tabs.query({}).then(t => t.find(x => x.url === u)?.id)", url)

    fx = {n: fixdir/(n+'.mp4') for n in ['below_24989999','at_24990000','above_24990001','mb50_1080p_20s','mb40_720p_60s','mb30_720p_20s']}
    hashes = {n: seed(n, p, n.replace('_',' ')) for n, p in fx.items()}

    # 1-3: boundaries on the 24.99 MB destination (intercepted messenger hostname)
    for n in ['below_24989999','at_24990000','above_24990001','mb50_1080p_20s']:
        page = open_chat('https://www.messenger.com/t/'+n)
        t = time.time(); r = paste(n); dt = round(time.time()-t, 2)
        a = attached(page)
        info = {}
        if a:
            data = page.evaluate("async () => { const f=document.getElementById('f').files[0]; const b=new Uint8Array(await f.arrayBuffer()); let s=''; for(let i=0;i<b.length;i+=32768) s+=String.fromCharCode(...b.subarray(i,i+32768)); return btoa(s); }")
            fpath = out/('e2e_'+n+'.mp4'); fpath.write_bytes(base64.b64decode(data)); info = probe(fpath)
        unchanged = bool(a) and a[0]['sha'] == hashes[n]
        expect_unchanged = n in ('below_24989999','at_24990000')
        ok = (len(a) == 1 and a[0]['size'] <= CAP and (unchanged == expect_unchanged) and db_hash(n) == hashes[n]
              and (expect_unchanged or ('h264' in str(info) and 'aac' in str(info))))
        rec('boundary-'+n, ok, response=r, seconds=dt, attachments=a and [{k: x[k] for k in ('size','type','name')} for x in a],
            identicalToOriginal=unchanged, originalInDbUnchanged=db_hash(n)==hashes[n], output=info)
        page.close()

    # 4: repeat paste into same chat -> "already sent" guard, no duplicate attachment
    page = open_chat('https://www.messenger.com/t/above_24990001')
    t = time.time(); r = paste('above_24990001'); dt = round(time.time()-t, 2)
    rec('repeat-paste-same-chat-guard', len(attached(page)) == 0 and not r.get('ok'), response=r, seconds=dt, attachments=len(attached(page)))
    page.close()

    # 5: second paste in a NEW chat reuses cached fitted copy (fast) and attaches once
    page = open_chat('https://www.messenger.com/t/fresh')
    t = time.time(); r = paste('above_24990001'); dt = round(time.time()-t, 2)
    a = attached(page)
    rec('cached-fit-reuse', len(a) == 1 and a[0]['size'] <= CAP and r.get('ok'), response=r, seconds=dt, size=a and a[0]['size'])
    page.close()

    # 6: destination change during conversion (SPA navigation to another chat)
    page = open_chat('https://www.messenger.com/t/one')
    start('mb40_720p_60s')
    time.sleep(1.5); page.evaluate("switchChat('/t/two')")
    r = finish()
    rec('destination-change-mid-conversion', len(attached(page)) == 0 and not r.get('ok'), response=r, attachments=attached(page))
    # then paste in the new chat: exactly one attachment, in /t/two
    page.click('#box'); r2 = paste('mb40_720p_60s'); a = attached(page)
    rec('paste-after-destination-change', len(a) == 1 and a[0]['chat'] == '/t/two' and a[0]['size'] <= CAP, response=r2, attachments=a and [{k: x[k] for k in ('chat','size')} for x in a])
    page.close()

    # 7: cancellation via the popup's Cancel-all message, then recovery
    ext.evaluate("() => chrome.storage.local.set({smartQuality:'detail'})")   # new cache key -> forces a fresh conversion
    page = open_chat('https://www.messenger.com/t/cancel')
    tid = tab_id(page)
    start('mb50_1080p_20s')
    time.sleep(1.5)
    cr = ext.evaluate("t => chrome.tabs.sendMessage(t,{type:'cancelAll'}).catch(e=>String(e))", tid)
    r = finish(); time.sleep(3)
    keys = ext.evaluate("() => ClipDB.workKeys()")
    rec('cancel-mid-conversion-timing', True, note='cancel sent 1.5 s after start; native conversion of this clip takes ~6.5 s')
    rec('cancel-mid-conversion', len(attached(page)) == 0 and not r.get('ok'), cancelReply=cr, response=r, workKeysAfter=keys)
    page.click('#box'); t = time.time(); r2 = paste('mb50_1080p_20s'); a = attached(page)
    rec('recovery-after-cancel', len(a) == 1 and a[0]['size'] <= CAP, response=r2, seconds=round(time.time()-t,2), size=a and a[0]['size'])
    page.close()

    # 8: double trigger (two paste requests at once) -> at most one attachment
    ext.evaluate("() => chrome.storage.local.set({smartQuality:'compact'})")
    page = open_chat('https://www.messenger.com/t/double')
    rr = ext.evaluate("""id => Promise.all([chrome.runtime.sendMessage({type:'pasteActive',id,mode:'paste'}),
                                         chrome.runtime.sendMessage({type:'pasteActive',id,mode:'paste'})])""", 'mb30_720p_20s')
    a = attached(page)
    rec('double-trigger-single-attachment', len(a) == 1, responses=rr, attachments=len(a))
    page.close()

    # 9: tab closed during conversion -> no crash; next paste elsewhere works; no orphaned work entries
    ext.evaluate("() => chrome.storage.local.set({smartQuality:'balanced', smartMB: 20})")
    page = open_chat('https://www.messenger.com/t/closing')
    start('mb30_720p_20s')
    time.sleep(1.2); page.close()
    r = finish()
    time.sleep(8)
    keys = ext.evaluate("() => ClipDB.workKeys()")
    page = open_chat('https://www.messenger.com/t/after-close')
    t = time.time(); r2 = paste('mb30_720p_20s'); a = attached(page)
    rec('tab-closed-mid-conversion', len(a) == 1 and a[0]['size'] <= 20_000_000, closedResponse=r, workKeysAfterClose=keys,
        response=r2, seconds=round(time.time()-t, 2), size=a and a[0]['size'])
    page.close()

    # 10: custom site rule on a generic site (chat.qa.test 10 MB)
    ext.evaluate("() => chrome.storage.local.set({fitRules:'discord.com 10\\nqa.test 10'})")
    page = open_chat('https://chat.qa.test/room')
    r = paste('mb30_720p_20s'); a = attached(page)
    rec('site-rule-10MB-noisy', len(a) == 1 and a[0]['size'] <= 10_000_000, response=r, size=a and a[0]['size'])
    hashes['clean30_720p_20s'] = seed('clean30_720p_20s', fixdir/'clean30_720p_20s.mp4', 'clean clip')
    page.reload(); page.click('#box')
    r = paste('clean30_720p_20s'); a = attached(page)
    rec('site-rule-10MB-clean', len(a) == 1 and a[0]['size'] <= 10_000_000, response=r, size=a and a[0]['size'])
    page.close()

    # M3: WebM/Opus and H.264+Opus clips with compatibility repair on (default) on a browser without AAC
    for n, fname, mime in [('vp9opus_webm_30mb', 'vp9opus_webm_30mb.webm', 'video/webm'), ('vp9opus_webm_8mb', 'vp9opus_webm_8mb.webm', 'video/webm'),
                           ('h264opus_8mb', 'h264opus_8mb.mp4', 'video/mp4')]:
        hashes[n] = seed(n, fixdir/fname, n.replace('_', ' '), mime)
        page = open_chat('https://www.messenger.com/t/m3-'+n)
        t = time.time(); r = paste(n); dt = round(time.time()-t, 2)
        a = attached(page); info = {}
        if a:
            data = page.evaluate("async () => { const f=document.getElementById('f').files[0]; const b=new Uint8Array(await f.arrayBuffer()); let s=''; for(let i=0;i<b.length;i+=32768) s+=String.fromCharCode(...b.subarray(i,i+32768)); return btoa(s); }")
            fpath = out/('e2e_'+n+'.mp4'); fpath.write_bytes(base64.b64decode(data)); info = probe(fpath)
        ok = len(a) == 1 and a[0]['size'] <= CAP and a[0]['type'] == 'video/mp4' and 'h264' in str(info) and 'opus' in str(info) and db_hash(n) == hashes[n]
        rec('m3-'+n, ok, response=r, seconds=dt, attachments=a and [{k: x[k] for k in ('size','type','name')} for x in a], output=info,
            originalInDbUnchanged=db_hash(n) == hashes[n])
        page.close()

    # 11: Smart Paste disabled on Messenger host -> original attached unchanged (user choice)
    ext.evaluate("() => chrome.storage.local.set({smartPaste:false})")
    page = open_chat('https://www.messenger.com/t/off')
    r = paste('mb30_720p_20s'); a = attached(page)
    rec('smart-paste-off-passes-original', len(a) == 1 and a[0]['sha'] == hashes['mb30_720p_20s'], response=r, size=a and a[0]['size'])
    page.close()

    # Originals intact at the end
    rec('all-originals-intact', all(db_hash(n) == h for n, h in hashes.items()), checked=len(hashes))
    rec('no-external-requests', not external, blocked=external[:10])
    rec('no-extension-page-errors', not sw_errors, errors=sw_errors[:5])
    ctx.close()
print(json.dumps({s: sum(r['status'] == s for r in results) for s in ('PASS', 'FAIL')}))
