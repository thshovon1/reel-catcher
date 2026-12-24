"""Compare two unpacked builds in clean Chromium profiles. No live websites."""
import json, statistics, sys, time
from pathlib import Path
from tempfile import TemporaryDirectory
from playwright.sync_api import sync_playwright, expect

out = Path("evidence")
out.mkdir(exist_ok=True)
def sample(pw, app):
    app = Path(app).resolve()
    version = json.loads((app / "manifest.json").read_text())["version"]
    result = {"version":version}
    with TemporaryDirectory() as d:
        ctx = pw.chromium.launch_persistent_context(d,channel="chromium",headless=True,
            args=[f'--disable-extensions-except={app}', f'--load-extension={app}'])
        try:
            worker = ctx.service_workers[0] if ctx.service_workers else ctx.wait_for_event('serviceworker')
            base = worker.url.rsplit('/',1)[0]+'/'
            ctx.route('http://127.0.0.1:9123/**', lambda r:r.fulfill(content_type='text/html',
                body='<title>Article</title><p>Plain page</p><input>'))
            pages=[]
            for i in range(50):
                page=ctx.new_page()
                page.goto('http://127.0.0.1:9123/'+str(i))
                page.mouse.move(24,15)
                page.locator('input').fill('search')
                pages.append(page)
            # Query from the same extension's isolated world. No test flags in production.
            status=worker.evaluate("""async () => {
              const tabs=await chrome.tabs.query({url:'http://127.0.0.1/*'});
              return Promise.all(tabs.map(async t=>(await chrome.scripting.executeScript({
                target:{tabId:t.id},func:()=>[!!globalThis.__rcBoot,!!globalThis.__vcp]
              }))[0].result));
            }""")
            result['tabs']=sum(s[0] for s in status)
            result['fullLoads']=sum(s[1] for s in status)
            print('Tab status',result,flush=True)
            assert result['tabs']==50
            if version in ('3.1.1', '4.0.0', '5.0.0', '5.0.1'):
                assert not result['fullLoads']
            sessions=[ctx.new_cdp_session(p) for p in pages]
            for session in sessions:
                session.send('Performance.enable')
                session.send('HeapProfiler.collectGarbage')
            def metrics():
                readings=[s.send('Performance.getMetrics')['metrics'] for s in sessions]
                return {name:sum(m['value'] for row in readings for m in row if m['name']==name)
                        for name in ('TaskDuration','JSHeapUsedSize')}
            initial=metrics()
            time.sleep(3)
            last=metrics()
            result['idleRendererTaskMs3s']=round((last['TaskDuration']-initial['TaskDuration'])*1000,2)
            result['pageHeapSampleMB']=round(initial['JSHeapUsedSize']/1e6,2)
            for s in sessions: s.detach()
            for p in pages[:-1]: p.close()
            page=pages[-1]
            page.bring_to_front()
            page.evaluate("""() => {document.body.innerHTML='<video style="width:400px;height:260px"></video><div style="position:absolute;inset:0"></div>'}""")
            page.mouse.move(120,120)
            expect(page.locator('reel-catcher-ui')).to_have_count(1,timeout=10000)
            page.goto(base+'popup.html?panel=1')
            page.evaluate("""async () => ClipDB.putMany(Array.from({length:1000},(_,i)=>({
              id:'bench'+i, name:'Video '+i, fav:true, kind:'video', mime:'video/mp4', created:Date.now()-i,
              size:1000000, w:720,h:480,dur:10,probed:999
            })))""")
            start=time.perf_counter()
            page.reload()
            # 5.0.0 mounts only the cards near the screen. The count must be right in the heading and the DOM must stay small.
            windowed = int(version.split('.')[0]) >= 5
            if windowed:
                expect(page.locator('#list .card').first).to_be_visible(timeout=30000)
                page.wait_for_timeout(0)
            else:
                expect(page.locator('#list .card')).to_have_count(1000,timeout=30000)
            result['libraryReadyMs']=round((time.perf_counter()-start)*1000,1)
            session=ctx.new_cdp_session(page)
            def heap():
                session.send('HeapProfiler.collectGarbage')
                return round(session.send('Runtime.getHeapUsage')['usedSize']/1e6,2)
            def cycle():
                return page.evaluate("""async windowed => {
                  const q=document.querySelector('#q'), times=[];
                  for(let i=0;i<10;i++){
                    const start=performance.now();
                    q.value=i%2?'':'video 999';
                    q.dispatchEvent(new Event('input'));
                    await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
                    times.push(performance.now()-start);
                    const n=document.querySelectorAll('#list .card').length, first=document.querySelector('#list .card')?.dataset.id;
                    if(windowed ? (i%2 ? n<4||n>60||first!=='bench0' : n!==1||first!=='bench999') : n!==(i%2?1000:1)) throw Error('wrong search results '+n+' '+first);
                  }
                  return times;
                }""", windowed)
            times=cycle()
            result['heapAfter10MB']=heap()
            times+=cycle()
            result['heapAfter20MB']=heap()
            result['searchAndRestoreMedianMs']=round(statistics.median(times),2)
            result['restoreMedianMs']=round(statistics.median(times[1::2]),2)
            result['filterMedianMs']=round(statistics.median(times[::2]),2)
            print('Stress',result,flush=True)
            (out/('profile-'+version+'.json')).write_text(json.dumps(result,indent=2))
        finally:
            ctx.close()
if __name__=='__main__':
    with sync_playwright() as pw:
        for app in sys.argv[1:] or ['extension']:
            sample(pw,app)
