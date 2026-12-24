"""How close a GIF is to its source, from decoded pictures only (FFmpeg decodes both).
psnr / ssim    plain, picture by picture
seen_ssim, seen_psnr   after a small blur: what is left at normal viewing distance. Credits dithering, punishes bands
bands          PSNR after a strong blur: large wrong areas (banding, colour casts)
flicker        change between pictures that is not in the source (0 = none), after the small blur
"""
import json, re, struct, subprocess, sys
import numpy as np
def raw(path, w, h, fps, n, bg=None):
    vf = f'fps={fps}:round=near,scale={w}:{h}:flags=area,format=rgb24' if bg is None else f'fps={fps}:round=near,scale={w}:{h}:flags=neighbor,format=rgb24'
    b = subprocess.run(['ffmpeg', '-v', 'error', '-i', str(path), '-vf', vf, '-frames:v', str(n), '-f', 'rawvideo', '-'], capture_output=True, check=True).stdout
    return np.frombuffer(b, np.uint8).reshape(-1, h, w, 3)
def gauss(a, s):                                  # a: H,W,C float32
    r = max(1, int(s * 2.5 + .5)); k = np.exp(-np.arange(-r, r + 1) ** 2 / (2 * s * s)).astype(np.float32); k /= k.sum()
    for ax in (0, 1):
        p = np.pad(a, [(r, r) if i == ax else (0, 0) for i in range(3)], 'edge'); o = np.zeros_like(a)
        for i, v in enumerate(k): o += v * (p[i:i + a.shape[0]] if ax == 0 else p[:, i:i + a.shape[1]])
        a = o
    return a
Y = np.array([.299, .587, .114], np.float32)
def ssim(a, b):
    a, b = a @ Y[:, None], b @ Y[:, None]; g = lambda v: gauss(v, 1.5); ma, mb = g(a), g(b); sa, sb, sab = g(a * a) - ma * ma, g(b * b) - mb * mb, g(a * b) - ma * mb
    return float((((2 * ma * mb + 6.5025) * (2 * sab + 58.5225)) / ((ma * ma + mb * mb + 6.5025) * (sa + sb + 58.5225))).mean())
psnr = lambda e: float(10 * np.log10(65025 / max(1e-3, float((e * e).mean()))))
def parse(data):
    """frames, delays, distinct colours per palette, disposal and transparency straight from the file"""
    assert data[:6] in (b'GIF89a', b'GIF87a'); w, h, f = struct.unpack('<HHB', data[6:11]); p = 13 + (3 << ((f & 7) + 1) if f & 128 else 0); pals = [len({data[13 + i * 3:16 + i * 3] for i in range((p - 13) // 3)})] if f & 128 else []; fr = []; gce = (0, 0, 0); loop = None
    while data[p] != 0x3B:
        if data[p] == 0x21:
            lab = data[p + 1]; q = p + 2; body = b''
            while data[q]: body += data[q + 1:q + 1 + data[q]]; q += data[q] + 1
            if lab == 0xF9: gce = (body[0] >> 2 & 7, body[1] | body[2] << 8, body[0] & 1)
            if lab == 0xFF and body[:8] == b'NETSCAPE': loop = body[12] | body[13] << 8
            p = q + 1
        elif data[p] == 0x2C:
            x, y, fw, fh, g = struct.unpack('<HHHHB', data[p + 1:p + 10]); q = p + 10
            if g & 128: n = 2 << (g & 7); pals.append(len({data[q + i * 3:q + i * 3 + 3] for i in range(n)})); q += 3 * n
            q += 1; s = q
            while data[q]: q += data[q] + 1
            fr.append({'delay': gce[1], 'disposal': gce[0], 'clear': gce[2], 'box': [x, y, fw, fh], 'bytes': q - s}); p = q + 1; gce = (0, 0, 0)
        else: raise ValueError('bad block %x at %d' % (data[p], p))
    return {'w': w, 'h': h, 'frames': fr, 'palettes': pals, 'loop': loop, 'dur': sum(f['delay'] for f in fr) / 100}
def shown(gif, info, times):                      # what is on screen at each time, whatever the delays are
    b = subprocess.run(['ffmpeg', '-v', 'error', '-i', str(gif), '-fps_mode', 'passthrough', '-pix_fmt', 'rgb24', '-f', 'rawvideo', '-'], capture_output=True, check=True).stdout
    a = np.frombuffer(b, np.uint8).reshape(-1, info['h'], info['w'], 3); ends = np.cumsum([f['delay'] for f in info['frames']]) / 100
    return a, [min(len(a) - 1, int(np.searchsorted(ends, t, 'right'))) for t in times]
def compare(gif, src, fps, seconds, step=1):
    data = open(gif, 'rb').read(); info = parse(data); n = round(seconds * fps); a, at = shown(gif, info, [(i + .5) / fps for i in range(n)])
    # the converter shows the source picture that is on screen at i/fps: the last one that began by then
    pts = sorted(float(x) for x in subprocess.run(['ffprobe', '-v', 'error', '-select_streams', 'v:0', '-show_entries', 'packet=pts_time', '-of', 'csv=p=0', str(src)], capture_output=True, text=True, check=True).stdout.replace(',', ' ').split())
    want = [max(0, int(np.searchsorted(pts, pts[0] + i / fps + 2e-4, 'right')) - 1) for i in range(n)]
    b = subprocess.run(['ffmpeg', '-v', 'error', '-i', str(src), '-vf', f"scale={info['w']}:{info['h']}:flags=area+accurate_rnd+full_chroma_int+full_chroma_inp:in_color_matrix=bt709,format=rgb24", '-fps_mode', 'passthrough', '-f', 'rawvideo', '-'], capture_output=True, check=True).stdout
    s = np.frombuffer(b, np.uint8).reshape(-1, info['h'], info['w'], 3); r = {k: [] for k in ('psnr', 'ssim', 'seen_ssim', 'seen_psnr', 'bands', 'flicker')}; pg = ps = None
    for i in range(0, n, step):
        g, o = a[at[i]].astype(np.float32), s[want[i]].astype(np.float32); g1, o1 = gauss(g, 1.1), gauss(o, 1.1)
        r['psnr'].append(psnr(g - o)); r['ssim'].append(ssim(g, o)); r['seen_ssim'].append(ssim(g1, o1)); r['seen_psnr'].append(psnr(g1 - o1)); r['bands'].append(psnr(gauss(g1 - o1, 3)))
        if pg is not None: r['flicker'].append(float(np.abs((g1 - pg) - (o1 - ps)).mean()))
        pg, ps = g1, o1
    out = {k: round(float(np.mean(v)), 4) for k, v in r.items() if v}; out.update(bytes=len(data), frames=len(info['frames']), dur=info['dur'], colours=info['palettes'], w=info['w'], h=info['h']); return out
if __name__ == '__main__': print(json.dumps(compare(sys.argv[1], sys.argv[2], float(sys.argv[3]), float(sys.argv[4]))))
