"""MV3: stop the service worker during a Smart Paste conversion. Usage: python sw_kill.py <app> <fixture.mp4> <out_json>"""
import base64, json, shutil, sys, tempfile, time
from pathlib import Path
from playwright.sync_api import sync_playwright
CHAT = """<!doctype html><div role=main><form><div id=box contenteditable=true></div><input type=file id=f accept="video/*"></form></div>
<script>window.att=[];document.getElementById('f').addEventListener('change',e=>att.push(e.target.files[0].size))</script>"""
app_src, fx, out = Path(sys.argv[1]).resolve(), Path(sys.argv[2]), Path(sys.argv[3])
res = {}
with tempfile.TemporaryDirectory() as tmp, sync_playwright() as pw:
    app = Path(tmp)/'app'; shutil.copytree(app_src, app)
    ctx = pw.chromium.launch_persistent_context(str(Path(tmp)/'p'), channel='chromium', headless=True,
        args=[f'--disable-extensions-except={app}', f'--load-extension={app}'])
    ctx.route('**/*', lambda r: r.fulfill(content_type='text/html', body=CHAT) if r.request.url.startswith('https://www.messenger.com/')
              else (r.continue_() if not r.request.url.startswith('http') else r.abort()))
    sw = ctx.service_workers[0] if ctx.service_workers else ctx.wait_for_event('serviceworker')
    base = sw.url.rsplit('/',1)[0]+'/'
    ext = ctx.new_page(); ext.goto(base+'popup.html')
    ext.evaluate("""async b64 => { const bin=atob(b64),u=new Uint8Array(bin.length); for(let i=0;i<bin.length;i++)u[i]=bin.charCodeAt(i);
       const f=new Blob([u],{type:'video/mp4'}); await ClipDB.put({id:'big',name:'Big',kind:'video',mime:'video/mp4',size:f.size,created:Date.now(),expires:Date.now()+3600e3,probed:999},f) }""",
       base64.b64encode(fx.read_bytes()).decode())
    cdp = ctx.new_cdp_session(ext); cdp.send('ServiceWorker.enable')
    for attempt, path in [('killed', '/t/a'), ('retry', '/t/b')]:
        site = ctx.new_page(); site.goto('https://www.messenger.com' + path); site.bring_to_front(); site.click('#box')
        ext.evaluate("() => { window.__p = chrome.runtime.sendMessage({type:'pasteActive',id:'big',mode:'paste'}).catch(e=>({error:String(e)})); }")
        t = time.time()
        if attempt == 'killed':
            time.sleep(2.0); cdp.send('ServiceWorker.stopAllWorkers'); res['stoppedAtS'] = 2.0
        r = ext.evaluate("() => Promise.race([window.__p, new Promise(r=>setTimeout(()=>r({timeout:true}),120000))])")
        site.wait_for_timeout(1500)
        res[attempt] = {'response': r, 'seconds': round(time.time()-t, 2), 'attachments': site.evaluate('att')}
        res[attempt+'WorkKeys'] = ext.evaluate("() => ClipDB.workKeys()")
        site.close()
    ctx.close()
out.write_text(json.dumps(res, indent=1)); print(json.dumps(res, indent=1))
