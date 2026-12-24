"""Writes docs/BENCHMARKS.md and evidence/bench/summary.json from the raw files in evidence/bench. No number is typed in by hand. usage: bench_report.py [bench folder]"""
import json, re, statistics as st, sys
from pathlib import Path
R = Path(__file__).resolve().parents[2]; B = Path(sys.argv[1]) if len(sys.argv) > 1 else R / 'evidence/bench'; V = ('4.0.0', '5.0.0', '5.0.1'); o, S, MISSING = [], {}, []
def load(n):
    p = B / (n + '.json')
    if not p.exists(): MISSING.append(n); return None
    return json.loads(p.read_text())
p95 = lambda v: sorted(v)[max(0, -(-len(v) * 95 // 100) - 1)]
def stat(v): return {'median': st.median(v), 'p95': p95(v), 'min': min(v), 'max': max(v), 'n': len(v)} if v else None
def fmt(x, d): return f'{x:,.{d}f}'
def cell(s, d): return '–' if not s else fmt(s['median'], d) if s['min'] == s['max'] else f"**{fmt(s['median'], d)}** · {fmt(s['p95'], d)} · {fmt(s['min'], d)}–{fmt(s['max'], d)}"
def pct(a, b): return '–' if not a or not b or not b['median'] else f"{(a['median'] / b['median'] - 1) * 100:+.0f} %"
def table(key, title, rows, d=0, unit='ms', note='', up=False):
    """rows: [(label, {version: [values]})]"""
    o.extend(['', '### ' + title, '']); note and o.extend([note, ''])
    o.extend([f'Median · 95th percentile · smallest–largest, {unit}.' + (' Higher is better.' if up else ' Lower is better.'), '', '| | 4.0.0 | 5.0.0 | 5.0.1 | 5.0.1 vs 4.0.0 | vs 5.0.0 | Trials |', '|---|---|---|---|---|---|---|']); S[key] = {'title': title, 'unit': unit, 'up': up, 'rows': []}
    for label, vals in rows:
        s = {v: stat([x for x in vals.get(v, []) if x is not None]) for v in V}; S[key]['rows'].append({'label': label, **{v: s[v] for v in V}})
        n = [str(s[v]['n']) if s[v] else '–' for v in V]; o.append(f"| {label} | {cell(s['4.0.0'], d)} | {cell(s['5.0.0'], d)} | {cell(s['5.0.1'], d)} | {pct(s['5.0.1'], s['4.0.0'])} | {pct(s['5.0.1'], s['5.0.0'])} | {n[0] if len(set(n)) == 1 else ' / '.join(n)} |")
def pick(d, field, div=1, **w): return {v: [r[field] / div for r in d['raw'] if r['build'] == v and r.get(field) is not None and 'error' not in r and all(r.get(k) == x for k, x in w.items())] for v in V}
names = lambda d, f: list(dict.fromkeys(r[f] for r in d['raw']))
gif, q, mp4, flow, pages, paste, mem, idle = [load(n) for n in ('three-gif', 'gif-quality', 'three-mp4', 'three-flow', 'three-pages', 'three-paste', 'three-memory', 'three-idle')]; lib = [load(n) for n in ('library', 'library-10000', 'library-huge')]; cold = load('library-cold'); peak = [load('gif-memory-long-480'), load('gif-memory-photo-960')]
o += ['# Benchmarks: 4.0.0, 5.0.0 and 5.0.1', '', 'Written by `tests/velocity/bench_report.py` from the raw samples in `bench/` of the QA archive.', '',
 f"**Machine:** cloud Linux container, 4 virtual processors, 15 GB memory, no graphics card, headless Chromium {(gif or {}).get('browser') or (q or {}).get('browser', '')}. All conversions run in software. Your computer will show other numbers.", '',
 '**Method:** same clips, sizes, frame rates and durations for every version. The versions take turns inside every round, and the order is reversed every other round. The conversion benchmarks have one warm-up round that is not counted. Nothing else ran at the same time. The GIF, MP4 and memory parts ran before the last change to the extension, which only concerns how the list of clips is read; the converter files are the same. The clips were made for these tests: drawn by a program, or slow moves over free sample photos (`tests/gif/assets/SOURCES.txt`).', '', '**With 10 trials or fewer the 95th percentile is the largest value.**', '', '## GIF']
if gif:
    C = names(gif, 'clip'); table('gif_time', '1. Time to make a GIF', [(c, pick(gif, 'ms', 1000, clip=c)) for c in C], 2, 'seconds', '480 px, 15 pictures per second, 4 seconds (the long clip: 20), Balanced, from the click to the finished clip in the library.')
    table('gif_size', '2. Size of the GIF', [(c, pick(gif, 'bytes', 1e6, clip=c)) for c in C], 3, 'MB')
    bad = [r for r in gif['raw'] if 'error' in r]; o += ['', f'Failed conversions: {len(bad)} of {len(gif["raw"])}.']
    o += ['', '### 4a. Timing', '', '| Clip | Version | Pictures in the file | Length, s |', '|---|---|---|---|'] + [f"| {c} | {v} | {'/'.join(map(str, sorted({r['frames'] for r in gif['raw'] if r['clip'] == c and r['build'] == v and 'frames' in r})))} | {'/'.join(map(str, sorted({r['dur'] for r in gif['raw'] if r['clip'] == c and r['build'] == v and 'dur' in r})))} |" for c in C for v in V] + ['', 'Fewer pictures at the same length means equal pictures were joined and shown longer.']
if q:
    z = q['quality']; C = list(dict.fromkeys(r['clip'] for r in z)); g = lambda c, v, k: next((r[k] for r in z if r['clip'] == c and r['build'] == v), None)
    o += ['', '### 3. Closeness to the source, 14 clips', '', 'FFmpeg decodes GIF and source. PSNR and SSIM compare every picture (every fifth of the long clip). "Seen" means after a slight blur, as at normal viewing distance. Flicker is change between pictures that the source does not have: lower is better. One file per version, because the result is the same every time.', '',
     '| Clip | PSNR 4.0.0 | 5.0.0 | 5.0.1 | SSIM 4.0.0 | 5.0.0 | 5.0.1 | Seen SSIM 4.0.0 | 5.0.0 | 5.0.1 | Flicker 4.0.0 | 5.0.0 | 5.0.1 |', '|' + '---|' * 13]
    for c in C: o.append(f'| {c} | ' + ' | '.join('–' if g(c, v, k) is None else f'{g(c, v, k):.{d}f}' for k, d in (('psnr', 2), ('ssim', 4), ('seen_ssim', 4), ('flicker', 3)) for v in V) + ' |')
    o.append('| **Average** | ' + ' | '.join(f'**{st.mean(g(c, v, k) for c in C):.{d}f}**' for k, d in (('psnr', 2), ('ssim', 4), ('seen_ssim', 4), ('flicker', 3)) for v in V) + ' |'); S['quality'] = z
    table('lab_time', 'The GIF maker alone, 14 clips: time', [(c, pick(q, 'ms', 1000, clip=c)) for c in C], 2, 'seconds'); table('lab_size', 'The GIF maker alone, 14 clips: size', [(c, pick(q, 'bytes', 1e6, clip=c)) for c in C], 3, 'MB')
    gm = lambda k, a, b: st.geometric_mean([st.median([r[k] for r in q['raw'] if r['clip'] == c and r['build'] == a and k in r]) / st.median([r[k] for r in q['raw'] if r['clip'] == c and r['build'] == b and k in r]) for c in C])
    S['gmean'] = {k: {f'{a}/{b}': gm(k, a, b) for a, b in (('5.0.0', '4.0.0'), ('5.0.1', '4.0.0'), ('5.0.1', '5.0.0'))} for k in ('ms', 'bytes')}; t = lambda x: f'{(x - 1) * 100:+.0f} %'
    o += ['', 'Geometric mean over the 14 clips:', '', '| | 5.0.0 vs 4.0.0 | 5.0.1 vs 4.0.0 | 5.0.1 vs 5.0.0 |', '|---|---|---|---|'] + [f"| {n} | {t(S['gmean'][k]['5.0.0/4.0.0'])} | {t(S['gmean'][k]['5.0.1/4.0.0'])} | {t(S['gmean'][k]['5.0.1/5.0.0'])} |" for n, k in (('Time', 'ms'), ('Size', 'bytes'))]
    o += ['', '### 4b. Timing against the source, 14 clips', '', '| Clip | Asked, s | 4.0.0 | 5.0.0 | 5.0.1 |', '|---|---|---|---|---|'] + [f"| {c} | {20 if c == 'long' else 4} | " + ' | '.join('–' if g(c, v, 'dur') is None else f"{g(c, v, 'dur'):.2f} ({g(c, v, 'frames')} pictures)" for v in V) + ' |' for c in C]
if mp4:
    W = names(mp4, 'what'); o += ['', '## MP4']; table('mp4_time', '5. Time to make an MP4', [(w, pick(mp4, 'ms', 1000, what=w)) for w in W], 2, 'seconds', '4.0.0 cannot make an MP4 from a GIF on request.'); table('mp4_size', 'Size of the MP4', [(w, pick(mp4, 'bytes', 1e6, what=w)) for w in W], 3, 'MB')
    f = [r for r in mp4['raw'] if r['trial'] == 0]; S['mp4_first'] = f; val = lambda r, k: '–' if r.get(k) in (None, '') else str(r[k])
    o += ['', '### 6. Quality of the MP4, 7. sound and picture', '', f"SSIM against the source at 30 pictures per second (FFmpeg). In step: the largest distance between a flash and its beep, in ms; the source itself measures {val(mp4, 'source step ms')} ms.", '', '| Test | Version | SSIM | Size in pixels | Pixel format · range | Sound | Length, s | Decodes | In step, ms |', '|---|---|---|---|---|---|---|---|---|']
    o += [f"| {r['what']} | {r['build']} | {val(r, 'ssim')} | {r.get('w')}×{r.get('h')} | {val(r, 'pix')} · {val(r, 'range')} | {val(r, 'sound')} | {val(r, 'dur')} | {'yes' if r.get('decodes') else 'no'} | {val(r, 'step_ms')} |" if 'error' not in r else f"| {r['what']} | {r['build']} | failed: {r['error'][:80]} | | | | | | |" for r in f]
if any(lib):
    rows = [r for d in lib if d for r in d['raw']]; N = sorted({r['n'] for r in rows}); M = lambda k: [(f'{n:,} clip' + 's' * (n != 1), {v: [r['m'][k] for r in rows if r['n'] == n and r['build'] == v and r['m'].get(k) is not None] for v in V}) for n in N]; keep = lambda l: [x for x in l if any(x[1].values())]
    o += ['', '## Library', '', '4.0.0 was not measured with 10,000 clips and more: in the 5.0.0 benchmark it gave no result within 7 minutes. The two largest sizes have fewer trials.']
    for key, t, k, d, u, up in (('first', '8. Opening: first card painted', 'firstCardMs', 0, 'ms', 0), ('whole', 'Opening: whole library searchable', 'wholeLibraryMs', 0, 'ms', 0), ('key', '9. Typing in search', 'keystrokeMs', 1, 'ms', 0), ('clear', '10. Clearing the search', 'clearMs', 1, 'ms', 0), ('fps', '11. Scrolling', 'scrollFps', 1, 'pictures per second', 1), ('heap', 'JavaScript memory of the page (not the whole process)', 'heapMB', 1, 'MB', 0), ('mounted', 'Cards in the page', 'mounted', 0, 'cards', 0)): table(key, t, keep(M(k)), d, u, up=bool(up))
    if cold:
        W = sorted({r['n'] for r in cold['raw']}); note = 'The browser was closed and started anew before every trial, so nothing was ready in memory. In the first seconds the background reads the library, so it matters how soon the panel is opened.'
        for key, t, k in (('cold_first', '8b. Opening after a browser start: first card', 'first_ms'), ('cold_whole', 'Opening after a browser start: whole library searchable', 'whole_ms')): table(key, t, [(f'{n:,} clips, opened ' + ('at once' if w < 500 else 'after 1.5 s'), pick(cold, k, n=n, wait=w)) for n in W for w in (100, 1500)], 0, 'ms', note)
    table('empty', 'Opening an empty library', [('no clips', {v: [r['m']['emptyStateMs'] for r in rows if r['n'] == 0 and r['build'] == v and 'emptyStateMs' in r['m']] for v in V})], 0)
o += ['', '## Processor and memory']
if idle: table('idle', '12. Side panel open, nothing happening', [('12 clips', pick(idle, 'cpu_ms_per_s'))], 1, 'ms of processor time per second')
if mem: table('memory', '13. and 14. Memory, 20 GIFs one after the other', [('before', pick(mem, 'before')), ('highest', pick(mem, 'peak')), ('8 s after the last one', pick(mem, 'after')), ('100 s after', pick(mem, 'late'))], 0, 'MB', 'All browser processes together, shared memory counted once (PSS). This is not the JavaScript memory.'); table('batch20', '20. Batch: time for the 20 GIFs', [('20 GIFs', pick(mem, 'ms', 1000))], 1, 'seconds')
if any(peak): table('peak', 'Memory of the converting process while it makes one GIF', [(n + ', ' + w, {v: [r[k] / 1e6 - (r['before'] / 1e6 if k == 'peak' else 0) for r in d if r['build'] == v and not r.get('error')] for v in V}) for n, d in (('20 s at 480 px', peak[0]), ('4 s at 960 px', peak[1])) if d for k, w in (('peak', 'growth at the highest point'), ('after', 'level 2 s after'))], 0, 'MB')
o += ['', '## Reliability and flow']
if flow:
    table('cancel', '15. From Cancel to the answer', [('20 s GIF', pick(flow, 'ms', what='cancel'))], 1); L = flow.get('left after cancel', {}); o += ['', 'Work files left after the cancels: ' + ', '.join(f"{v}: {sum(L.get(v, []))}" for v in V) + '.']
    table('reuse', '16. The same GIF asked for twice', [('first time', pick(flow, 'ms', what='same GIF asked twice')), ('second time', pick(flow, 'second', what='same GIF asked twice'))], 1); a = lambda v: [r for r in flow['raw'] if r['build'] == v and r['what'] == 'same GIF asked twice']
    o += ['', 'GIFs in the library afterwards: ' + ', '.join(f"{v}: {'/'.join(map(str, sorted({r['gifs'] for r in a(v)})))}" for v in V) + '.']; table('five', '20. Batch: five GIFs asked for at once', [('5 GIFs', pick(flow, 'ms', 1000, what='five GIFs at once'))], 2, 'seconds')
if pages:
    table('copies', '17. MP4, GIF, MP4, GIF of one clip on a page: complete copies fetched by the extension', [('copies', pick(pages, 'copies')), ('bytes, thousand', pick(pages, 'bytes', 1000))], 0, 'count and thousand bytes', '4.0.0 has one button, so its format setting was switched between the clicks.')
    o += ['', 'Stored afterwards: ' + ', '.join(f"{v}: {' + '.join(next((r['stored'] for r in pages['raw'] if r['build'] == v), []))}" for v in V) + '.']
D = {}
for v in V:
    f = B / f'downloads-{v}.log'
    if f.exists(): t = f.read_text(); D[v] = (len([l for l in re.findall(r'^PASS (.*)$', t, re.M) if not re.match(r'\d+ checks', l)]), re.findall(r'^FAIL (?!\d+:)(.*)$', t, re.M), 'Traceback' in t)
if D: S['downloads'] = {v: {'passed': D[v][0], 'failed': len(D[v][1]), 'stopped': D[v][2]} for v in D}; o += ['', '### 18. Downloads that go wrong', '', '`download_test.py` of 5.0.1 against each version. It was written for 5.0.1, so failures of the older versions include functions they do not have.', '', '| Version | Passed | Failed | Remark |', '|---|---|---|---|'] + [f"| {v} | {D[v][0]} | {len(D[v][1])} | {'The test could not continue after that' if D[v][2] else ''} |" for v in D]
if paste: table('paste', '19. Smart Paste, from the command to the attached file', [(w, pick(paste, 'ms', what=w)) for w in names(paste, 'what')], 0); o += ['', 'Attached within the limit: ' + ', '.join(f"{v}: {sum(r['ok'] for r in paste['raw'] if r['build'] == v)} of {sum(r['build'] == v for r in paste['raw'])}" for v in V) + '.']
# what is not better, found by the same numbers
worse = []
for k, t in S.items():
    if not isinstance(t, dict) or 'rows' not in t or k == 'mounted': continue
    for r in t['rows']:
        n = r['5.0.1']
        for b in ('4.0.0', '5.0.0'):
            a = r[b]
            if a and n and a['median'] and (n['median'] / a['median'] < .97 if t['up'] else n['median'] / a['median'] > 1.03): worse.append(f"| {t['title']} | {r['label']} | {b} | {fmt(a['median'], 3 if a['median'] < 10 else 1)} | {fmt(n['median'], 3 if n['median'] < 10 else 1)} {t['unit']} | {(n['median'] / a['median'] - 1) * 100:+.0f} % | {'yes' if (n['max'] < a['min'] if t['up'] else n['min'] > a['max']) else 'no'} |")
o += ['', '## Where 5.0.1 is worse', '', 'Every row above where the median of 5.0.1 is more than 3 % worse than an older version. "Clear" means that the two ranges do not overlap at all.', '', '| Measure | Case | Compared with | Before | 5.0.1 | Change | Clear |', '|---|---|---|---|---|---|---|'] + (worse or ['| none | | | | | | |'])
if q:
    w = [(c, b, k, g(c, b, k), g(c, '5.0.1', k)) for c in C for b in ('4.0.0', '5.0.0') for k, tol in (('ssim', .002), ('seen_ssim', .002), ('psnr', .2)) if None not in (g(c, b, k), g(c, '5.0.1', k)) and g(c, b, k) - g(c, '5.0.1', k) > tol] + [(c, b, 'flicker', g(c, b, 'flicker'), g(c, '5.0.1', 'flicker')) for c in C for b in ('4.0.0', '5.0.0') if None not in (g(c, b, 'flicker'), g(c, '5.0.1', 'flicker')) and g(c, '5.0.1', 'flicker') > g(c, b, 'flicker') * 1.03 + .005]
    S['quality_worse'] = w; o += ['', 'GIF quality below an older version (SSIM by more than .002, PSNR by more than .2 dB, flicker by more than 3 %):', '', '| Clip | Compared with | Measure | Before | 5.0.1 |', '|---|---|---|---|---|'] + ([f'| {c} | {b} | {k} | {a:.4g} | {n:.4g} |' for c, b, k, a, n in w] or ['| none | | | | |'])
o += ['', '## Not measured', '', '- Windows, Opera, a graphics card, hardware encoders, power use.', '- Real clips and real sites.', '- Animations inside pages other than the test pages.', '']
if MISSING: o.append('Missing raw files: ' + ', '.join(MISSING) + '.')
S['worse'] = worse; (R / 'docs/BENCHMARKS.md').write_text('\n'.join(o) + '\n'); B.mkdir(parents=True, exist_ok=True); (B / 'summary.json').write_text(json.dumps(S, indent=1)); print('\n'.join(o) if '-v' in sys.argv else f'{len(o)} lines, {len(worse)} rows worse, missing {MISSING}')
