"""With Chromium and ffmpeg installed, test a real source, waveform, merge, download and decode."""
from pathlib import Path
from playwright.sync_api import sync_playwright, expect
from tempfile import TemporaryDirectory
import base64, subprocess, json

app = Path('extension').resolve()
with TemporaryDirectory() as temp, sync_playwright() as pw:
    path = Path(temp) / 'test.webm'
    subprocess.run(['ffmpeg','-v','error','-f','lavfi','-i','testsrc2=size=320x240:rate=24',
                    '-f','lavfi','-i','sine=frequency=600','-t','2','-c:v','libvpx','-c:a','libopus',str(path)],check=True)
    ctx = pw.chromium.launch_persistent_context(str(Path(temp)/'profile'), channel='chromium', headless=True,
        args=[f'--disable-extensions-except={app}', f'--load-extension={app}'])
    try:
        worker = ctx.service_workers[0] if ctx.service_workers else ctx.wait_for_event('serviceworker')
        page=ctx.new_page()
        url=worker.url.rsplit('/',1)[0]+'/editor.html?id=montage'
        page.goto(url)
        page.evaluate("""async data=>{
          const file = new Blob([Uint8Array.from(atob(data),c=>c.charCodeAt(0))], {type:'video/webm'});
          await ClipDB.put({id:'montage',kind:'video',name:'Montage test',size:file.size,mime:file.type,created:Date.now(),probed:99},file)
        }""",base64.b64encode(path.read_bytes()).decode())
        page.set_viewport_size({'width':438, 'height':590})
        page.goto(worker.url.rsplit('/',1)[0]+'/popup.html')
        page.locator('.thumb').first.click()
        player = page.locator('#vMedia video')
        expect(player).to_be_visible()
        expect(player).to_have_js_property('videoWidth',320)
        expect(page.locator('#vStudio')).to_be_visible()
        expect(page.locator('#vStrip')).to_be_hidden()
        page.locator('#vX').click()
        expect(player).to_have_count(0)
        page.set_viewport_size({'width':1280,'height':800})
        page.goto(url)
        expect(page.locator("#framePng")).to_be_enabled()
        page.locator("#v").evaluate("""v => v.readyState >= 2 && !v.seeking ? true : new Promise(resolve => {
            v.addEventListener(v.seeking ? "seeked" : "loadeddata", () => resolve(true), {once:true});
        })""")
        with page.expect_download() as frame:
            page.click('#framePng')
        assert frame.value.path().read_bytes().startswith(b'\x89PNG')
        page.click('#waveBtn')
        expect(page.locator('#wave')).to_be_visible()
        page.fill('#outS','1')
        page.press('#outS','Enter')
        page.click('#addRange')
        page.click('#montageBtn')
        page.set_input_files('#localMix',path)
        expect(page.locator('#mixList li')).to_have_count(2)
        page.select_option('#mask','pixel')
        page.fill('#stamp','Sample')
        Path('evidence').mkdir(exist_ok=True)
        page.screenshot(path='evidence/montage.png')
        page.click('#renderMix')
        expect(page.locator('#saveMix')).to_be_visible(timeout=25000)
        with page.expect_download() as info:
            page.click('#saveMix')
        out = Path(temp)/info.value.suggested_filename
        info.value.save_as(out)
        data=json.loads(subprocess.check_output(['ffprobe','-v','error','-show_streams','-of','json',str(out)]))
        assert {'video','audio'} <= {s['codec_type'] for s in data['streams']}
        subprocess.run(['ffmpeg','-v','error','-xerror','-i',str(out),'-f','null','-'],check=True)
        print('Waveform, timeline, merge and downloaded video passed')
    except Exception:
        print(page.locator("body").inner_text()[-800:])
        Path("evidence").mkdir(exist_ok=True)
        page.screenshot(path="evidence/studio-error.png")
        raise
    finally:
        ctx.close()
