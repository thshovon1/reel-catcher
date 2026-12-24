"""Every suite, two at a time, each in its own disposable browser profile. usage: run_all.py [app] [log folder] [only names containing …]
Writes one log per suite and SUMMARY.txt. A suite fails when it exits with an error; nothing is retried."""
import os, subprocess, sys, time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
R = Path(__file__).resolve().parents[1]; app = Path(sys.argv[1] if len(sys.argv) > 1 else 'extension').resolve(); logs = Path(sys.argv[2] if len(sys.argv) > 2 else 'evidence/final').resolve(); only = sys.argv[3] if len(sys.argv) > 3 else ''
V = 'tests/velocity/'; A = str(app)
S = [[V + f, A, *a.split()] for f, l in {
 'capture_test.py': [''], 'first_action_test.py': [''], 'studio_test.py': [''], 'download_test.py': [''], 'library_test.py': [''], 'engine_test.py': [''], 'capture_bytes.py': [''], 'lifecycle_test.py': [''], 'startup_test.py': [''],
 'formats_test.py': ['a', 'b', 'c'], 'compat_test.py': ['a', 'b'], 'paste_test.py': ['fields', 'moves', 'sizes'], 'upgrade_test.py': ['path', 'cut'], 'flows_test.py': ['- page', '- chat', '- work'],
 'pages_test.py': ['- settings', '- downloads', '- manager'], 'ui_audit.py': ['- pages', '- menus', '- keys', '- overlay'], 'review_test.py': ['frames', 'chat', 'fields', 'proof', 'clips', 'media', 'net', 'port', 'first', 'restart'],
 'review_media_test.py': ['gif', 'size', 'sync', 'sound'], 'review_ui_test.py': ['downloads', 'muted', 'names', 'popup', 'pages', 'buttons'], 'review_release_test.py': ['pictures', 'private', 'labels', 'swap', 'records', 'backup']}.items() for a in l]
N = [['node', str(p)] for p in sorted((R / 'tests').glob('*.cjs')) if p.name != 'fit-worker.cjs'] + [['node', str(R / 'tests/gif/engine_check.cjs')], ['node', str(R / 'tests/gif/engine_random.cjs'), '.', '1500']]
def run(c):
    node = c[0] == 'node'; name = '-'.join(Path(x).stem if '/' in x else x for x in (c[1:] if node else c) if x not in (A, '-', '.')); t = time.time()
    if only and only not in name: return
    env = dict(os.environ, PYTHONPATH=str(R / 'tests/velocity'), PYTHONDONTWRITEBYTECODE='1', REEL_APP=A)
    try: r = subprocess.run(c if node else [sys.executable] + c, cwd=app if node else R, env=env, capture_output=True, text=True, timeout=600); o, code = r.stdout + r.stderr, r.returncode
    except subprocess.TimeoutExpired as e: o, code = str(e.stdout or ''), 'timeout'
    (logs / (name + '.txt')).write_text(o); l = o.splitlines(); n = sum(x.startswith('PASS ') for x in l); b = [x for x in l if x.startswith(('FAIL', 'BLOCKED'))]
    line = '%s %-34s %4d s  %3d lines passed  %s' % ('PASS' if code == 0 else 'FAIL', name, time.time() - t, n, ' | '.join(b)[:300]); print(line, flush=True); return line
logs.mkdir(parents=True, exist_ok=True)
with ThreadPoolExecutor(2) as pool: res = [r for r in pool.map(run, S + N) if r]
bad = [r for r in res if r.startswith('FAIL')]; (logs / 'SUMMARY.txt').write_text('\n'.join(res + ['', '%d suites, %d failed' % (len(res), len(bad))]) + '\n'); print(len(res), 'suites,', len(bad), 'failed'); sys.exit(bool(bad))
