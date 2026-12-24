"""Does a paste on a generic (non-Facebook) site attach to an unrelated file input?
Synthetic page: composer (contenteditable, no file input of its own) + an unrelated
'profile photo' uploader elsewhere on the page. Usage: python wrong_input.py <app> <out_json>"""
import json, shutil, subprocess, sys, tempfile, base64
from pathlib import Path
from playwright.sync_api import sync_playwright, expect

PAGE = """<!doctype html><title>Generic</title>
<section id="profile"><h2>Profile photo</h2><input type="file" id="avatar" accept="image/*,video/*"></section>
<div role="main"><div id="box" contenteditable="true" style="border:1px solid;min-height:40px"></div></div>
<script>window.hits=[];document.getElementById('avatar').addEventListener('change',e=>hits.push('avatar:'+e.target.files[0]?.size));
document.addEventListener('paste',e=>hits.push('paste-event:'+(e.clipboardData?.files?.length||0)),true);
document.addEventListener('drop',e=>hits.push('drop-event'),true);</script>"""
app_src, out = Path(sys.argv[1]).resolve(), Path(sys.argv[2])
res = {}
with tempfile.TemporaryDirectory() as tmp, sync_playwright() as pw:
    app = Path(tmp)/'app'; shutil.copytree(app_src, app)
    v = Path(tmp)/'v.mp4'
    subprocess.run(['ffmpeg','-v','error','-f','lavfi','-i','testsrc2=size=320x240','-t','1','-c:v','libx264','-pix_fmt','yuv420p',str(v)],check=True)
    ctx = pw.chromium.launch_persistent_context(str(Path(tmp)/'p'), channel='chromium', headless=True,
        args=[f'--disable-extensions-except={app}', f'--load-extension={app}'])
    ctx.route('**/*', lambda r: r.fulfill(content_type='text/html', body=PAGE) if r.request.url.startswith('https://forum.qa.test/')
              else (r.continue_() if not r.request.url.startswith('http') else r.abort()))
    sw = ctx.service_workers[0] if ctx.service_workers else ctx.wait_for_event('serviceworker')
    base = sw.url.rsplit('/',1)[0]+'/'
    ext = ctx.new_page(); ext.goto(base+'popup.html')
    ext.evaluate("""async b64 => { const bin=atob(b64),u=new Uint8Array(bin.length); for(let i=0;i<bin.length;i++)u[i]=bin.charCodeAt(i);
       const f=new Blob([u],{type:'video/mp4'}); await ClipDB.put({id:'x',name:'Clip',kind:'video',mime:'video/mp4',size:f.size,created:Date.now(),expires:Date.now()+3600e3,probed:999},f) }""",
       base64.b64encode(v.read_bytes()).decode())
    site = ctx.new_page(); site.goto('https://forum.qa.test/thread'); site.bring_to_front(); site.click('#box')
    res['response'] = ext.evaluate("chrome.runtime.sendMessage({type:'pasteActive',id:'x',mode:'paste'})")
    site.wait_for_timeout(800)
    res['hits'] = site.evaluate('hits')
    res['avatarFiles'] = site.evaluate("document.getElementById('avatar').files.length")
    ctx.close()
out.write_text(json.dumps(res, indent=1)); print(res)
