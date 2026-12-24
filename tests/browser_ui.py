"""Run with an isolated Chromium profile and synthetic library records."""
from pathlib import Path
from tempfile import TemporaryDirectory
from playwright.sync_api import sync_playwright, expect

app = Path('extension').resolve()
output = Path('evidence')
output.mkdir(exist_ok=True)
errors = []
with TemporaryDirectory() as profile, sync_playwright() as pw:
    ctx = pw.chromium.launch_persistent_context(
        profile, channel='chromium', headless=True, color_scheme='dark',
        args=[f'--disable-extensions-except={app}', f'--load-extension={app}'])
    page = ctx.new_page()
    page.on('pageerror', lambda error: errors.append(str(error)))
    page.set_default_timeout(10000)

    def snapshot(name):
        page.evaluate("() => new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r(true))))")
        page.screenshot(path=output / (name+'.png'), animations='disabled',full_page=name=='smart-paste')

    try:
        worker = next((w for w in ctx.service_workers if w.url.endswith('/background.js')), None)
        if not worker:
            worker = ctx.wait_for_event('serviceworker', timeout=15000)
        base = worker.url.rsplit('/', 1)[0] + '/'
        assert base.startswith('chrome-extension://'), base
        page.set_viewport_size({'width':438, 'height':586})
        page.goto(base+'popup.html')
        assert page.evaluate('chrome.runtime.getManifest().version') == '5.0.1'
        page.evaluate("""async () => {
          for (let i=0;i<3;i++) {
            const canvas = document.createElement('canvas');
            canvas.width=400; canvas.height=240;
            const pen=canvas.getContext('2d');
            const colors=[['#81dcde','#218da9','#05648c','#1f365e'],['#cfe5cc','#579988','#205951','#0b3837'],['#ffc39d','#c88092','#794f80','#362858']][i];
            pen.fillStyle=colors[0]; pen.fillRect(0,0,400,240);
            pen.fillStyle='#fff3d8';pen.beginPath();pen.arc(295,65,31,0,2*Math.PI);pen.fill();
            for(let layer=1;layer<4;layer++){
              pen.fillStyle=colors[layer];pen.beginPath();pen.moveTo(0,240);
              for(let x=0;x<=400;x++){
                let y=32+layer*48+Math.sin(x/55+layer+i)*28+Math.sin(x/19+i)*6;
                if(i===2)y+=30*Math.abs(Math.sin(x/28))-18;
                if(i===1)y-=Math.abs(Math.sin(x/4))*14;
                pen.lineTo(x,y);
              }
              pen.lineTo(400,240);pen.fill();
            }
            await ClipDB.putMeta({thumb:canvas.toDataURL('image/png'),id:'fixture'+i, name:['Pacific coast','Pine forest','Alpine glow'][i],
              kind:'video',mime:'video/mp4',size:27000000,created:Date.now()-i*1000,
              expires:Date.now()+3600000,w:1280,h:720,dur:20});
          }
        }""")
        page.reload()
        cards = page.locator('#list .card')
        expect(cards).to_have_count(3)
        footer = page.locator('#pasteSelected')
        expect(footer).to_contain_text('Pacific coast')
        expect(page.locator('#capture')).to_be_in_viewport(ratio=1)
        snapshot('list')
        # Compare stable header pixels before and after changing schemes.
        header = page.locator('header')
        dark = header.screenshot(animations='disabled')
        page.emulate_media(color_scheme='light')
        expect(page.locator("html")).to_have_attribute("data-theme","frost")
        snapshot('light')
        assert header.screenshot(animations='disabled') != dark
        assert page.evaluate("document.querySelector('header h1').offsetHeight < 34")
        page.emulate_media(color_scheme='dark')
        page.evaluate("chrome.storage.local.set({privacy:true})")
        expect(footer).to_contain_text('Paste clip')
        page.evaluate("chrome.storage.local.set({privacy:false})")
        expect(footer).to_contain_text('Pacific coast')
        page.locator('#q').fill('forest')
        expect(cards).to_have_count(1)
        expect(footer).to_contain_text('Pine forest')
        page.locator('#q').fill('xyz123')
        expect(footer).to_be_hidden()
        page.locator('#q').fill('')
        expect(cards).to_have_count(3)
        page.locator('#viewBtn').click()
        expect(page.locator('body.tiles')).to_have_count(1)
        snapshot('grid')
        page.reload()
        expect(page.locator('body.tiles')).to_have_count(1)
        page.locator('#settingsBtn').click()
        page.locator('#appearance').select_option('night')
        expect(page.locator('html')).to_have_attribute('data-theme','night')
        page.keyboard.press('Escape')
        page.reload()
        expect(page.locator('html')).to_have_attribute('data-theme','night')
        snapshot('midnight')
        page.evaluate('chrome.storage.local.set({theme:"system"})')
        expect(page.locator('html')).to_have_attribute('data-theme','velocity')
        # Simulate a real stored image, using the synthetic thumbnail as the file.
        page.evaluate('''async () => {
          for (let i=0;i<3;i++){
            const c=await ClipDB.getMeta('fixture'+i);
            const file=await (await fetch(c.thumb)).blob();
            await ClipDB.put({...c,mime:file.type,size:file.size,probed:999},file);
          }
        }''')
        page.reload()
        expect(cards).to_have_count(3)
        page.locator('.thumb').first.click()
        expect(page.locator('#viewer')).to_be_visible()
        expect(page.locator('#vMedia img')).to_be_visible()
        expect(page.locator('#vPaste')).to_be_enabled()
        expect(page.locator('#vStrip button')).to_have_count(3)
        page.keyboard.press('ArrowRight')
        expect(page.locator('#vName')).to_have_text('Pine forest')
        expect(page.locator('#vMedia img')).to_be_visible()
        snapshot('focus')
        page.locator('#vStrip button').last.click()
        expect(page.locator('#vName')).to_have_text('Alpine glow')
        page.evaluate('chrome.storage.local.set({privacy:true})')
        expect(page.locator('#vPaste')).to_have_text('Paste clip')
        expect(page.locator('#vName')).to_have_text('Clip 3')
        page.keyboard.press('Escape')
        expect(page.locator('#viewer')).to_be_hidden()
        expect(page.locator('#vMedia > *')).to_have_count(0)
        page.evaluate('chrome.storage.local.set({privacy:false})')
        expect(footer).to_contain_text('Pacific coast')
        page.locator('#viewBtn').click()
        page.reload()
        expect(page.locator('body.tiles')).to_have_count(0)
        expect(cards).to_have_count(3)
        info=page.evaluate('''chrome.runtime.sendMessage({type:"pasteInfo",origin:"https://www.messenger.com"})''')
        assert info['bytes']==24990000, info
        print('PASS Focus navigation and teardown, privacy, persisted theme and layout, destination limit')
        page.set_viewport_size({'width':320,'height':720})
        page.goto(base+'popup.html?panel=1')
        expect(cards).to_have_count(3)
        expect(footer).to_be_in_viewport(ratio=1)
        snapshot('panel')
        for width in [270,320,360,420]:
            page.set_viewport_size({'width':width,'height':700})
            expect(footer).to_be_in_viewport(ratio=1)
            assert page.evaluate('document.documentElement.scrollWidth <= innerWidth'), width
        assert page.evaluate('document.documentElement.scrollWidth <= innerWidth')
        page.set_viewport_size({'width':1200,'height':850})
        page.goto(base+'options.html#paste')
        expect(page.locator('#smartPaste')).to_be_checked()
        expect(page.locator('#smartMB')).to_have_value('24.99')
        expect(page.locator('#heading')).to_have_count(1)
        expect(page.locator('.brand')).to_have_count(1)
        snapshot('smart-paste')
        page.locator('#smartMB').fill('18.5')
        page.locator('#smartMB').press('Tab')
        page.reload()
        expect(page.locator("#smartMB")).to_have_value("18.5")
        page.goto(base+'downloads.html')
        expect(page.locator('#clips input')).to_have_count(3)
        page.locator('#all').check()
        expect(page.locator('#save')).to_have_text('Download ZIP')
        snapshot('downloads')
        page.goto(base+'popup.html?panel=1')
        expect(cards).to_have_count(3)
        stats = page.evaluate("""async () => {
          const input = document.querySelector('#q'), times = [];
          for(let i=0;i<20;i++) {
            const start = performance.now();
            input.value = i%2 ? '' : 'forest';
            input.dispatchEvent(new Event('input'));
            await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
            times.push(performance.now()-start);
          }
          times.sort((a,b)=>a-b);
          return {medianMs:times[10],p95Ms:times[18],nodes:document.querySelectorAll('*').length};
        }""")
        import json
        print('Search and two animation frames',stats)
        (output/'benchmark.json').write_text(json.dumps(stats))
        expect(cards).to_have_count(3)
        # Exercise the popup's real tab lookup and lazy frame injection.
        site = ctx.new_page()
        site.route('http://127.0.0.1:9175/**',lambda r:r.fulfill(content_type='text/html',
            body='<title>Demo</title><video preload="none" title="Sample"><source src="/a.mp4" label="720p"><source src="/b.mp4" label="360p"></video>'))
        site.goto('http://127.0.0.1:9175/demo')
        site.bring_to_front()
        page.evaluate("document.querySelector('#capture').click()")
        expect(site.locator('reel-catcher-ui')).to_have_count(1)
        session = ctx.new_cdp_session(site)
        def tree():
            return json.dumps(session.send('DOM.getDocument',{'depth':-1,'pierce':True}))
        assert 'Preferred source' in tree() and '720p' in tree()
        site.screenshot(path=output/'capture.png')
        assert not errors, errors
        print('PASS Chromium extension startup, list, search, grid, panel, settings and export selection')
    except Exception:
        print('Browser errors',errors)
        snapshot('failure')
        raise
    finally:
        ctx.close()
