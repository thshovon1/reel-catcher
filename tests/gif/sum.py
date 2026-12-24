"""Table from lab.py results: each build against the first one. usage: sum.py a.json [b.json …]"""
import json, statistics as st, sys
R = [json.load(open(f)) for f in sys.argv[1:]]; raw = [r for x in R for r in x['raw'] if 'ms' in r]; Q = [q for x in R for q in x['quality']]; clips = list(dict.fromkeys(q['clip'] for q in Q)); B = list(dict.fromkeys(q['build'] for q in Q)); base = B[0]
ms = lambda c, b: st.median(r['ms'] for r in raw if r['clip'] == c and r['build'] == b); q = lambda c, b: next(x for x in Q if x['clip'] == c and x['build'] == b); sums = {b: [] for b in B}
for c in clips:
    for b in B:
        m, o = q(c, b), q(c, base); row = [ms(c, b) / ms(c, base), m['bytes'] / o['bytes'], *(m[k] - o[k] for k in ('psnr', 'ssim', 'seen_psnr', 'bands')), m['flicker'] / max(.01, o['flicker'])]; sums[b].append(row)
        kind = next((r['facts'].get('kind', '') + '/' + r['facts'].get('motion', '') for r in raw if r['clip'] == c and r['build'] == b and r.get('facts')), '')
        print(f"{c:11}{b:7}{ms(c, b):6.0f} ms {100*row[0]-100:+4.0f}% {m['bytes']/1e3:7.0f} KB {100*row[1]-100:+4.0f}%  psnr {m['psnr']:5.2f} {row[2]:+.2f}  ssim {m['ssim']:.4f} {row[3]:+.4f}  seen {m['seen_psnr']:5.2f} {row[4]:+.2f}  bands {row[5]:+.2f}  flicker x{row[6]:.2f}  colours {m['colours'][0]:3}  fr {m['frames']} {kind}")
for b in B: v = [st.mean(x) for x in zip(*sums[b])]; print(f"MEAN {b:7} time {100*v[0]-100:+.0f}%  size {100*v[1]-100:+.0f}%  psnr {v[2]:+.2f}  ssim {v[3]:+.4f}  seen {v[4]:+.2f}  bands {v[5]:+.2f}  flicker x{v[6]:.2f}")
