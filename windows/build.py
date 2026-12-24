"""Puts the Windows check together: build.py app-folder target-folder. Needs FFmpeg for the synthetic clips."""
import hashlib, json, shutil, sys
from pathlib import Path
HERE = Path(__file__).resolve().parent; sys.path.insert(0, str(HERE.parent / 'tests/velocity'))
from harness import media, RECIPES, ff, SRC
import re
exec(re.search(r"^T = .*?^\}\)$", (HERE.parent / 'tests/velocity/compat_test.py').read_text(), re.S | re.M)[0])     # the same clips the compatibility test uses
RECIPES['hd.mp4'] = lambda o: ff('-f', 'lavfi', '-i', SRC.format(w=1280, h=720, r=30), '-f', 'lavfi', '-i', 'sine=frequency=330', '-t', 6, '-vf', 'noise=alls=6:allf=t', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', 30, '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-movflags', '+faststart', o)
MEDIA = 'video.mp4 loop.mp4 anim.gif sticker.gif vp9.webm hd.mp4 c-slow.mp4 c-frag.mp4 c-opus.mp4 c-vp9aac.mp4 c-10bit.mp4 c-hevc.mp4 c-sync.mp4 c-syncfrag.mp4 c-cut.mp4'.split()
# A public key only gives the unpacked test copy a fixed address, different from every installed Reel Catcher. The private half was never kept.
KEY = (HERE / 'test-copy-key.txt').read_text().strip()
def ext_id(key): import base64; return ''.join(chr(97 + int(c, 16)) for c in hashlib.sha256(base64.b64decode(key)).hexdigest()[:32])
def build(app, out):
    app, out = Path(app).resolve(), Path(out).resolve()
    if out.exists(): shutil.rmtree(out)
    out.mkdir(parents=True); shutil.copytree(app, out / 'extension'); (out / 'extension/qa').mkdir()
    files = {str(p.relative_to(app)).replace('\\', '/'): hashlib.sha256(p.read_bytes()).hexdigest() for p in sorted(app.rglob('*')) if p.is_file() and p.name != 'manifest.json'}
    m = json.loads((app / 'manifest.json').read_text()); version = m['version']; m['name'] = 'Reel Catcher QA test copy'; m['key'] = KEY; m['web_accessible_resources'] = m.get('web_accessible_resources', []) + [{'resources': ['qa/qa.html', 'qa/ping.txt'], 'matches': ['http://127.0.0.1/*']}]
    (out / 'extension/manifest.json').write_text(json.dumps(m, indent=2))
    for f in ('qa.html', 'qa.js', 'report.js', 'ping.txt'): shutil.copy(HERE / 'qa' / f, out / 'extension/qa' / f)
    (out / 'extension/qa/files.json').write_text(json.dumps({'version': version, 'files': files}, indent=1))
    shutil.copytree(HERE / 'pages', out / 'pages'); (out / 'media').mkdir()
    for n in MEDIA: shutil.copy(media(n), out / 'media' / n)
    for f in ('RUN-WINDOWS-QA.cmd', 'RUN-WINDOWS-QA.ps1', 'README-FIRST.txt'): (out / f).write_bytes((HERE / f).read_bytes().replace(b'\r\n', b'\n').replace(b'\n', b'\r\n'))
    ps = (out / 'RUN-WINDOWS-QA.ps1').read_bytes(); assert ps.isascii() and b"'" + ext_id(KEY).encode() + b"'" in ps, 'the script must be plain ASCII and know the address of the test copy: ' + ext_id(KEY)
    return out
if __name__ == '__main__': print(build(sys.argv[1], sys.argv[2]))
