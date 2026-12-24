"""Tables for docs/MEMORY-PROFILE.md from evidence/stress. Parts that were repeated (evidence/stress/repeat/<500|501>-<part>-<n>.json) are given as median (lowest–highest).
usage: stress_report.py"""
import json, statistics
from pathlib import Path
E = Path(__file__).resolve().parents[2] / 'evidence/stress'
def load(v, p):
    many = sorted((E / 'repeat').glob(f'{v}-{p}-*.json')); return [json.loads(f.read_text()) for f in (many or [E / f'{v}-{p}.json'])]
row = lambda d: next(iter(d['rows'].values()))
def cell(ds, k):
    x = [row(d).get(k) for d in ds]; x = [n for n in x if n is not None]
    return '–' if not x else f'{statistics.median(x):.0f}' + (f' ({min(x):.0f}–{max(x):.0f})' if len(x) > 1 else '')
print('| What | Version | Runs | Before | During | A few seconds after | After 40 s | After 100 s |\n|---|---|---|---|---|---|---|---|')
for p, n in (('convert', '50 conversions of mixed kinds'), ('cancel', '80 cancelled conversions'), ('popup', 'Popup opened 100 times'), ('batch', 'A batch of five'), ('previews', '100 previews of a clip'), ('filter', '300 searches, jumps and tab changes, 100 selections'), ('tabs', 'Eight tabs with videos, then closed')):
    for v in ('500', '501'):
        d = load(v, p); print(f"| {n if v == '500' else ''} | 5.0.{v[-1]} | {len(d)} | " + ' | '.join(cell(d, k) for k in ('before', 'during', 'after', 'after_40s', 'after_100s')) + ' |')
print('\n| Page after the test, against before | Version | JavaScript memory, MB | Nodes | Listeners |\n|---|---|---|---|---|')
for p, n in (('previews', '100 previews'), ('filter', '300 searches'), ('tabs', 'A web page, 20 hovers')):
    for v in ('500', '501'):
        k = row(load(v, p)[0]); b, a = k['page_before'], k['page_after']; b, a = (b[0], a[0]) if isinstance(b, list) else (b, a)
        print(f"| {n if v == '500' else ''} | 5.0.{v[-1]} | {b['heapMB']} → {a['heapMB']} | {b['nodes']} → {a['nodes']} | {b['listeners']} → {a['listeners']} |")
print()
for v in ('500', '501'):
    print(v, 'previews, each 100 more', row(load(v, 'previews')[0]).get('after_each_100_more'), '| idle', load(v, 'idle')[0]['rows'])
    print(v, 'failed checks', {p: [n for d in load(v, p) for n, good in d['checks'] if not good] for p in ('convert', 'cancel', 'popup', 'batch', 'previews', 'filter', 'tabs', 'stop', 'idle')})
