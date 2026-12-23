"""Run with Python 3, FFmpeg including libx264, ffprobe, and Node 20+.

python tests/test_fit.py extension
python tests/test_fit.py extension --browser /path/to/chromium  # also needs Python Playwright

The first test uses a local FFmpeg adapter for the codec calls in the bundled
worker. The optional second test runs that worker unchanged with real browser
WebCodecs and IndexedDB. Both tests use a synthetic clip in a temporary folder.
"""
import argparse
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
import shutil
import subprocess
from tempfile import TemporaryDirectory
from threading import Thread


def make_video(folder):
    subprocess.run([
        "ffmpeg", "-v", "error", "-f", "lavfi", "-i", "testsrc2=size=1280x720:rate=30",
        "-f", "lavfi", "-i", "sine=frequency=440", "-t", "10", "-c:v", "libx264",
        "-preset", "ultrafast", "-crf", "5", "-pix_fmt", "yuv420p", "-c:a", "aac", "source.mp4",
    ], check=True, cwd=folder)
    subprocess.run([
        "ffmpeg", "-v", "error", "-stream_loop", "1", "-i", "source.mp4", "-c", "copy", "test.mp4",
    ], check=True, cwd=folder)


def check_browser(app, folder, browser):
    from playwright.sync_api import sync_playwright
    for file in ("proc.js", "idb.js", "fit-engine.js"):
        shutil.copyfile(app / file, folder / file)
    (folder / "index.html").write_text('<script src="idb.js"></script>')
    handler = partial(SimpleHTTPRequestHandler, directory=str(folder))
    with ThreadingHTTPServer(("127.0.0.1", 0), handler) as server, sync_playwright() as playwright:
        Thread(target=server.serve_forever, daemon=True).start()
        try:
            instance = playwright.chromium.launch(executable_path=browser)
            page = instance.new_page()
            page.goto(f"http://127.0.0.1:{server.server_port}")
            result = page.evaluate(Path(__file__).with_name("fit-browser.js").read_text())
            print(result)
            import json
            Path('evidence').mkdir(exist_ok=True)
            Path('evidence/conversions.json').write_text(json.dumps(result,indent=2))
            assert result["original"] > 25_000_000
            assert 0 < result["size"] <= 24_990_000
            assert abs(result["duration"] - 20) < 0.2
            assert result["cancelled"] and result["preserved"]
            instance.close()
        finally:
            server.shutdown()


if __name__ == "__main__":
    args = argparse.ArgumentParser(description=__doc__)
    args.add_argument("app", type=Path, help="Folder containing proc.js and idb.js")
    args.add_argument("--browser", help="Path to a Chromium binary with H.264 support")
    options = args.parse_args()
    worker_test = Path(__file__).resolve().with_name("fit-worker.cjs")
    with TemporaryDirectory() as tmp:
        make_video(tmp)
        subprocess.run(["node", worker_test, options.app.resolve()], check=True, cwd=tmp)
        if options.browser:
            check_browser(options.app, Path(tmp), options.browser)
