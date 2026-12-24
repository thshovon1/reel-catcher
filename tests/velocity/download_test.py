"""Download engine against a hostile local server: cut connections, changed files, busy answers, pause, limits, cancel. usage: download_test.py [app]"""
import sys, hashlib, socket
from harness import *
from http.server import BaseHTTPRequestHandler
from email.utils import formatdate
app = sys.argv[1] if len(sys.argv) > 1 else 'extension'; out = []
def ok(n, c, i=''): out.append((n, bool(c))); print('PASS' if c else 'FAIL', n, i, flush=True)
DATA = os.urandom(3_000_000); OTHER = os.urandom(3_000_000); MP4 = media('video.mp4').read_bytes(); log = {}; live = {'n': 0, 'max': 0}
from threading import Lock; lock = Lock()
class H(BaseHTTPRequestHandler):
    def log_message(self, *a): pass
    def do_GET(self):
        name = self.path.split('?')[0].strip('/'); rng = re.match(r'bytes=(\d+)-(\d*)', self.headers.get('Range') or '')
        with lock: log.setdefault(name, []).append((self.headers.get('Range'), self.headers.get('If-Range'))); n = len(log[name]); live['n'] += 1; live['max'] = max(live['max'], live['n'])
        try: self.serve(name, n, rng)
        except OSError: pass
        finally:
            with lock: live['n'] -= 1
    def serve(self, name, n, rng):
        body, tag, cut, slow = DATA, '"v1"', None, 0
        if name == 'busy' and n < 3: self.send_response(503); self.send_header('Retry-After', '1'); self.send_header('Content-Length', '0'); self.end_headers(); return
        if name == 'gone': self.send_response(404); self.send_header('Content-Length', '0'); self.end_headers(); return
        if name == 'always503': self.send_response(503); self.send_header('Content-Length', '0'); self.end_headers(); return
        if name in ('cut', 'cutweak', 'cutchanged', 'cutliar', 'cutnorange') and n == 1: cut = 1_200_000
        if name == 'cutweak': tag = 'W/"v1"'
        if name == 'cutchanged' and n > 1: body, tag = OTHER, '"v2"'
        if name.startswith('slow'): slow = .05
        if name.startswith('nolength'):           # no Content-Length: the end of the connection is the end of the file
            self.send_response(200); self.send_header('Content-Type', 'video/mp4'); self.end_headers(); self.wfile.write(MP4 if name == 'nolength' or name == 'nolengthcut' and n > 1 else MP4[:len(MP4) * 2 // 3]); return
        if name == 'unasked206' and not rng: self.send_response(206); self.send_header('Content-Range', 'bytes 0-999999/3000000'); self.send_header('Content-Length', '1000000'); self.send_header('ETag', tag); self.end_headers(); self.wfile.write(DATA[:1_000_000]); return
        if name in ('wrongpart', 'shortpart') and rng: o, k = (400_000, 200_000) if name == 'wrongpart' else (500_000, 150_000); self.send_response(206); self.send_header('Content-Range', 'bytes %d-%d/3000000' % (o, o + k - 1)); self.send_header('Content-Length', str(k)); self.end_headers(); self.wfile.write(DATA[o:o + k]); return
        if name == 'later429' and n < 2: self.send_response(429); self.send_header('Retry-After', formatdate(time.time() + 2.5, usegmt=True)); self.send_header('Content-Length', '0'); self.end_headers(); return
        if name.startswith('expired'): self.send_response(int(name[-3:])); self.send_header('Content-Length', '0'); self.end_headers(); return
        if name == 'ignores': rng = None
        if name == 'x2' and rng: o, e = int(rng[1]), int(rng[2]); self.send_response(206); self.send_header('Content-Range', 'bytes %d-%d/3000000' % (o, e)); self.send_header('Content-Length', str(e - o + 1)); self.end_headers(); self.wfile.write(DATA[o:e + 1]); return
        a = int(rng[1]) if rng and name != 'cutnorange' and (self.headers.get('If-Range') in (None, tag)) else 0
        part = bool(rng) and a > 0
        if name == 'cutliar' and part: a -= 1000                          # wrong position: must not be joined
        self.send_response(206 if part else 200); self.send_header('Content-Type', 'video/mp4'); self.send_header('Content-Length', str(len(body) - a)); self.send_header('ETag', tag)
        if part: self.send_header('Content-Range', 'bytes %d-%d/%d' % (a, len(body) - 1, len(body)))
        self.end_headers(); self.wfile.flush()
        end = cut or len(body)
        for i in range(a, end, 100_000):
            self.wfile.write(body[i:min(end, i + 100_000)])
            if slow and i + 100_000 < end: time.sleep(slow)
        if cut: self.wfile.flush(); time.sleep(.3); self.connection.shutdown(socket.SHUT_RDWR)
srv = ThreadingHTTPServer(('127.0.0.1', 0), H); srv.daemon_threads = True; Thread(target=srv.serve_forever, daemon=True).start(); url = 'http://127.0.0.1:%d/' % srv.server_port; url2 = 'http://localhost:%d/' % srv.server_port
sha = lambda b: hashlib.sha256(b).hexdigest()
GET = "async ([u, o]) => { const t = Date.now(), r = await download(u, o || {}); if (!r.ok) return Object.assign(r, {ms: Date.now() - t}); const h = await crypto.subtle.digest('SHA-256', await r.blob.arrayBuffer()); return { ok: true, sha: [...new Uint8Array(h)].map(x => x.toString(16).padStart(2, '0')).join(''), tries: r.tries, resumed: r.resumed, partial: r.partial, ms: Date.now() - t } }"
with browser(app) as x:
    get = lambda n, o=None: x.sw.evaluate(GET, [url + n, o])
    r = get('cut'); ok('cut connection resumes with proof', r['ok'] and r['sha'] == sha(DATA) and r['resumed'] == 1 and log['cut'][1][1] == '"v1"' and log['cut'][1][0].startswith('bytes='), [r['resumed'], log['cut'][1]])
    r = get('cutchanged'); ok('file changed while cut: started again, never mixed', r['ok'] and r['sha'] == sha(OTHER) and r['resumed'] == 0)
    r = get('cutliar'); ok('server answering from a wrong position is not trusted', r['ok'] and r['sha'] == sha(DATA) and r['resumed'] == 0, len(log['cutliar']))
    r = get('cutnorange'); ok('server without ranges: whole file again', r['ok'] and r['sha'] == sha(DATA) and r['resumed'] == 0)
    r = get('busy'); ok('busy server retried after the asked wait', r['ok'] and r['tries'] == 2 and r['ms'] >= 2000, r['ms'])
    r = get('gone'); ok('404 is final: one request', not r['ok'] and len(log['gone']) == 1 and '404' in r['reason'])
    x.sw.evaluate("chrome.storage.local.set({dlRetries: 1})"); r = get('always503'); ok('retry setting respected', not r['ok'] and len(log['always503']) == 2, r['reason']); x.sw.evaluate("chrome.storage.local.set({dlRetries: 3})")
    r = get('x', {'limit': 1000000}); ok('too large is refused before reading', not r['ok'] and 'too large' in r['reason'])
    # 5.0.1: files without a stated length, parts nobody asked for, wrong parts, other ways to say "later", the same file twice
    r = get('nolength'); ok('no length stated: complete file accepted', r['ok'] and r['sha'] == sha(MP4), r)
    r = get('nolengthcut'); ok('no length stated and cut: noticed from the file itself, fetched again', r['ok'] and r['sha'] == sha(MP4) and len(log['nolengthcut']) == 2, [r, len(log['nolengthcut'])])
    r = get('nolengthbad'); ok('no length stated, always the same incomplete file: kept, and marked as incomplete', r['ok'] and r.get('partial') and 2 <= len(log['nolengthbad']) <= 4, [r, len(log['nolengthbad'])])
    p = x.page('downloads.html'); r = p.evaluate("async u => await chrome.runtime.sendMessage({type:'grab', job:'gx1', urls:[u], opts:{}, meta:{name:'Half'}})", url + 'nolengthbad'); time.sleep(3); c = [c for c in x.clips() if c['name'] == 'Half']; p.close()
    ok('… and the clip says so', r['ok'] and c and 'incomplete' in (c[0].get('info') or ''), [r, c and c[0].get('info')])
    r = get('unasked206'); ok('a part nobody asked for is never taken for the file', not r['ok'] or r['sha'] == sha(DATA), r)
    R = {'range': {'off': 500_000, 'len': 200_000}}; want = sha(DATA[500_000:700_000])
    r = get('x2', R); ok('asked part: exactly that part', r['ok'] and r['sha'] == want, r)
    r = get('ignores', R); ok('200 instead of 206: the asked part is cut out of the whole file', r['ok'] and r['sha'] == want, r)
    r = get('wrongpart', R); ok('206 for another place is refused', not r['ok'], r)
    r = get('shortpart', R); ok('206 with too few bytes is refused', not r['ok'], r)
    r = get('later429'); ok('429 with a date to come back: waited, then fetched', r['ok'] and r['tries'] == 1 and r['ms'] >= 1000, r['ms'])
    for n, c in (('expired403', 403), ('expired410', 410)): r = get(n); ok('expired link (%d): one request, clear reason' % c, not r['ok'] and len(log[n]) == 1 and str(c) in r['reason'] and 'expired' in r['reason'], r)
    r = x.sw.evaluate("async u => { const p = [1, 2, 3].map(i => download(u + 'slowT', {job: 't' + i, onProgress: () => 0})); await new Promise(r => setTimeout(r, 400)); const n = transferList(false).length; abortJob('t1'); const a = await Promise.all(p); return { n, ok: a.map(r => r.ok), size: a.map(r => r.size || 0), left: transfers.size, lanes: lanes.all } }", url)
    ok('the same file three times at once: fetched once; one of them cancelled, the others get it', len(log['slowT']) == 1 and r['ok'] == [False, True, True] and r['size'][1:] == [3_000_000] * 2 and r['left'] == r['lanes'] == 0, [r, len(log['slowT'])])
    r = x.sw.evaluate("async u => { const p = [1, 2].map(i => download(u + 'slowU', {job: 'u' + i})); await new Promise(r => setTimeout(r, 400)); abortJob('u1'); abortJob('u2'); const t = Date.now(), a = await Promise.all(p); return { ok: a.map(r => r.reason), ms: Date.now() - t, left: transfers.size } }", url); ok('… all cancelled: the transfer stops', r['ok'] == ['Cancelled'] * 2 and r['ms'] < 500 and r['left'] == 0, r)
    r = x.sw.evaluate("async u => { const a = await Promise.all([download(u + 'slowV', {incog: true}), download(u + 'slowV', {})]); return a.map(r => r.ok) }", url); ok('private and normal never share a transfer', r == [True, True] and len(log['slowV']) == 2, len(log['slowV']))
    # names
    q = x.page('downloads.html'); nm = lambda c, t='{title}', u=None: q.evaluate("([c, t, u]) => clipFilename(c, {type: 'video/mp4'}, t, new Set(u || []))", [c, t, u]); W = re.compile(r'[\\\\/:*?"<>|\x00-\x1f]')
    for title, good in (('a/b\\c:d*e?f"g<h>i|j', 'a b c d e f g h i j.mp4'), ('CON', '_CON.mp4'), ('nul.txt', '_nul.txt.mp4'), ('LPT\u00b9', '_LPT\u00b9.mp4'), ('  ..dots.. ', 'dots.mp4'), ('', 'Clip.mp4'), ('???', 'Clip.mp4'), ('\u09ac\u09be\u0982\u09b2\u09be \u09ad\u09bf\u09a1\u09bf\u0993', '\u09ac\u09be\u0982\u09b2\u09be \u09ad\u09bf\u09a1\u09bf\u0993.mp4'), ('invoice\u202egpj.exe', 'invoice gpj.exe.mp4'), ('line\nbreak\ttab', 'line break tab.mp4')): n = nm({'name': title}); ok('name %r' % title[:24], n == good, n)
    for title in ('x' * 5000, '\U0001f468\u200d\U0001f469\u200d\U0001f467' * 90, '\u09ac' * 400): n = nm({'name': title}); ok('very long name (%s…): short enough for Windows' % title[:1], n.endswith('.mp4') and len(n) <= 130 and len(n.encode()) <= 255 and not W.search(n) and '\ufffd' not in n, [len(n), len(n.encode())])
    n = nm({'name': 'Same'}, u=['same.mp4', 'same (2).mp4']); ok('a name in use gets a number, whatever its capitals', n == 'Same (3).mp4', n); q.close()
    # limits: per site 2, all 3
    live['max'] = 0; x.sw.evaluate("chrome.storage.local.set({dlGlobal: 3, dlHost: 2})")
    r = x.sw.evaluate("async ([a, b]) => { const p = [0,1,2,3].map(i => download(a + 'slowA' + i)).concat([0,1,2].map(i => download(b + 'slowB' + i))); await new Promise(r => setTimeout(r, 500)); const s = transferList(false); const all = await Promise.all(p); return { s, ok: all.every(r => r.ok) } }", [url, url2])
    by = {}; [by.__setitem__(t['host'], by.get(t['host'], 0) + 1) for t in r['s'] if t['state'] == 'running']
    ok('site and total limits hold, everything finishes', r['ok'] and live['max'] == 3 and max(by.values()) == 2 and len(r['s']) == 7, [live['max'], by])
    ok('list has speed and time left, no address', any(t['speed'] > 0 and t['eta'] > 0 for t in r['s']) and 'slowA' not in json.dumps(r['s']))
    # pause, resume, cancel
    r = x.sw.evaluate("""async u => { const p = download(u + 'slowP', {job: 'jp'}), z = ms => new Promise(r => setTimeout(r, ms)); await z(500); const id = transferList(false)[0].id; transferOp(id, 'pause', true); const other = transferList(false)[0].state; transferOp(id, 'pause', false); await z(200); const a = transferList(false)[0]; await z(500); const b = transferList(false)[0]; const free = lanes.all;
      transferOp(id, 'resume', false); const d = await p; const h = await crypto.subtle.digest('SHA-256', await d.blob.arrayBuffer()); return { other, a, b, free, resumed: d.resumed, sha: [...new Uint8Array(h)].map(x => x.toString(16).padStart(2, '0')).join('') } }""", url)
    ok('pause keeps what arrived, frees the place; resume finishes the same file', r['a']['state'] == 'paused' and r['a']['got'] == r['b']['got'] > 0 and r['free'] == 0 and r['resumed'] == 1 and r['sha'] == sha(DATA), r['a'])
    ok('a normal window cannot control a private download and the reverse', r['other'] == 'running')
    r = x.sw.evaluate("async u => { const z = ms => new Promise(r => setTimeout(r, ms)), t = Date.now(), p = [download(u + 'slowC', {job: 'jc'}), download(u + 'slowD', {job: 'jd'}), download(u + 'slowE', {job: 'je'})]; await z(300); transferOp(transferList(false).find(t => t.state === 'waiting').id, 'cancel', false); abortJob('jc'); abortJob('jd'); const r = await Promise.all(p); return { r: r.map(x => x.reason), ms: Date.now() - t, left: transfers.size, lanes: lanes.all, q: lanes.queue.length } }", url)
    ok('cancel stops running and waiting downloads, nothing left behind', r['r'] == ['Cancelled'] * 3 and r['ms'] < 1000 and [r['left'], r['lanes'], r['q']] == [0, 0, 0], r)
bad = [n for n, k in out if not k]; print(('FAIL ' + str(bad)) if bad else 'PASS %d checks' % len(out)); srv.shutdown(); sys.exit(bool(bad))
