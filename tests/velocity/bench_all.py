"""Every benchmark of the three-version comparison, strictly one after the other. usage: bench_all.py [out folder] [only names containing …]
4.0.0 is expected in previous/4.0.0, 5.0.0 in previous/5.0.0 (npm run previous), 5.0.1 in extension/. Run nothing else at the same time. About two hours."""
import subprocess, sys, time
from pathlib import Path
R = Path(__file__).resolve().parents[2]; O = Path(sys.argv[1] if len(sys.argv) > 1 else R / 'evidence/bench').resolve(); only = sys.argv[2] if len(sys.argv) > 2 else ''; O.mkdir(parents=True, exist_ok=True)
B = {'4.0.0': R / 'previous/4.0.0', '5.0.0': R / 'previous/5.0.0', '5.0.1': R / 'extension'}; three = ['%s=%s' % x for x in B.items()]; two = three[1:]; V = 'tests/velocity/'; G = 'tests/gif/'
T = [(p, [V + 'bench_three.py', O / ('three-%s.json' % p), p, str(n), *three]) for p, n in (('gif', 10), ('mp4', 10), ('paste', 10), ('flow', 10), ('pages', 10), ('memory', 5), ('idle', 5))]
T += [('library', [V + 'bench_library.py', O / 'library.json', '10', *three, '--sizes=0,1,48,1000,5000']), ('library-10000', [V + 'bench_library.py', O / 'library-10000.json', '10', *two, '--sizes=10000']), ('library-huge', [V + 'bench_library.py', O / 'library-huge.json', '3', *two, '--sizes=25000,50000'])]
T += [('library-cold', [V + 'bench_cold.py', O / 'library-cold.json', '10', '5000,10000', *two])]
T += [('quality', [G + 'lab.py', O / 'gif-quality.json', '5', *three, '--keep'])]
T += [('gif-memory-%s-%d' % (c, s), [G + 'memory.py', O / ('gif-memory-%s-%d.json' % (c, s)), c, str(s), str(f), '5', *three]) for c, s, f in (('long', 480, 15), ('photo', 960, 25))]
T += [('downloads-' + v, [V + 'download_test.py', p]) for v, p in B.items()]
for name, c in T:
    if only and only not in name: continue
    t = time.time(); f = open(O / (name + '.log'), 'w'); r = subprocess.run([sys.executable, *map(str, c)], cwd=R, stdout=f, stderr=subprocess.STDOUT, env={**__import__('os').environ, 'PYTHONPATH': str(R / 'tests/velocity'), 'PYTHONDONTWRITEBYTECODE': '1'})
    print('done' if r.returncode == 0 else 'FAILED', name, round(time.time() - t), 's', flush=True)
