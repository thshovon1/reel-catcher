"""Deliberate faults: each is put into a copy of the extension, and one of the named tests must notice it. Written by the independent
reviewer of 5.0.1 (review 5), who found 14 that no test noticed; review_release_test.py was added for those.
usage: mutation_test.py check|all|name [name …]   check: every fault still fits the source"""
import os, shutil, subprocess, sys, tempfile, time
from pathlib import Path
W = Path(__file__).resolve().parents[2]; SRC = W / 'extension'; PY = sys.executable
C = 'clip-engine.js'
AT = "return a + Math.max(0, Math.min(b - a - .001, u * speed)); };"
M = {
 'trim-wrong-part': ([(C, AT, "return Math.max(0, Math.min(b - a - .001, u * speed)); };"), (C, "opts.trim = { start: src.zero + p.a, end: src.zero + p.b };", "opts.trim = { start: src.zero + 0, end: src.zero + p.b - p.a };")], ['review_release_test.py pictures']),
 'reverse-sound-silent': ([(C, "if (p.fx.reverse) ch = ch.map(c => c.slice().reverse());", "if (p.fx.reverse || p.fx.boomerang) ch = ch.map(c => new Float32Array(c.length));")], ['review_release_test.py pictures']),
 'crop-other-side': ([(C, "ctx.translate(W / 2 - c.x * W, H / 2 - c.y * H);", "ctx.translate(W / 2 - (1 - c.w - c.x) * W, H / 2 - (1 - c.h - c.y) * H);")], ['review_release_test.py pictures']),
 'mp4-reverse-forward': ([(C, "if (fx.reverse) u = one - u;", "if (fx.reverse && m.to === 'gif') u = one - u;")], ['review_release_test.py pictures']),
 'gif-video-shifted-half-second': ([(C, "times: Array.from({ length: count }, (_, i) => i / fps), count, fps };", "times: Array.from({ length: count }, (_, i) => Math.min(p.dur - .01, i / fps + .5)), count, fps };")], ['review_release_test.py pictures']),
 'gif-half-the-pictures': ([(C, "times: Array.from({ length: count }, (_, i) => i / fps), count, fps };", "times: Array.from({ length: count }, (_, i) => Math.floor(i / 3) * 3 / fps), count, fps };")], ['engine_test.py', 'studio_test.py', 'formats_test.py a', 'capture_test.py']),
 'rebuilt-mp4-8fps': ([(C, "fps = await rateOf(src), count", "fps = 8, count")], ['review_release_test.py pictures']),
 'fit-limit-ignored': ([('fit-engine.js', "if (blob.size <= maxBytes) {", "if (true) {"), ('fitting.js', "!blob.size || blob.size > maxBytes ||", "!blob.size ||")], ['paste_test.py sizes', 'compat_test.py b', '../fit']),
 'fit-limit-ignored+tight-budget': ([('fit-engine.js', "if (blob.size <= maxBytes) {", "if (true) {"), ('fitting.js', "!blob.size || blob.size > maxBytes ||", "!blob.size ||"), ('fit-engine.js', "const budget = maxBytes * 8 * .93 / source.dur;", "const budget = maxBytes * 8 * 1.06 / source.dur;")], ['paste_test.py sizes', 'compat_test.py b', '../fit']),
 'gif-paste-limit-ignored': ([('fitting.js', "own: { mb: Math.max(0.1, Math.floor(max * 0.98) / 1e6) }", "own: { mb: Math.max(0.1, max * 1.3 / 1e6) }")], ['paste_test.py sizes', 'capture_test.py', 'flows_test.py app - chat']),
 'capture-incomplete-not-marked': ([('background.js', "got.partial && {", "false && {")], ['download_test.py', 'capture_test.py']),
 'download-cut-accepted': ([('transfers.js', "if (t.len && t.got < t.len) throw new Error('the connection was cut');", "")], ['download_test.py']),
 'private-in-history': ([('variants.js', "if (x.incog || S.convHistory === false) return;", "if (S.convHistory === false) return;")], ['review_release_test.py private']),
 'private-key-in-normal-pages': ([('library.js', "clipKeys: all.filter(c => !c.incog).map", "clipKeys: all.map"), ('library.js', "clipForms: formsByKey(all.filter(c => !c.incog))", "clipForms: formsByKey(all)")], ['review_release_test.py private']),
 'private-in-favourites-pack': ([('pack.js', "active(c) && c.fav && !c.incog)", "active(c) && c.fav)")], ['review_release_test.py private']),
 'private-survives-purge-key-list': ([('library.js', "const set = { clipKeysPriv: [], clipFormsPriv: {} };", "const set = {};")], ['review_release_test.py private']),
 'cancel-does-not-stop': ([('variants.js', "if (!t.watchers.size) { making.delete(full); cancelJob(t.job); }", "if (!t.watchers.size) { making.delete(full); }")], ['library_test.py', 'capture_test.py', 'formats_test.py b', 'flows_test.py - work', 'stress_test.py cancel']),
 'cancelled-download-still-saves': ([('transfers.js', "mine.signal.addEventListener('abort', leave, { once: true });", "")], ['download_test.py', 'capture_test.py', 'formats_test.py b']),
 'migration-drops-thumb-source-sent': ([('library-ops.js', "for (const c of kids) { c.parent = root.id; edit.add(c); }", "for (const c of kids) { c.parent = root.id; for (const k of ['thumb', 'src', 'info', 'sent', 'sentN', 'sentLast', 'dur']) delete c[k]; edit.add(c); }")], ['review_release_test.py records']),
 'update-empties-history-basket-presets': ([('background.js', "chrome.storage.local.get(['rcMigration', 'healed']).then(r => {", "chrome.storage.local.set({ convHist: [], basket: [], pasteHosts: {}, gifQ: 'low', recMax: 5 }); chrome.storage.local.get(['rcMigration', 'healed']).then(r => {")], ['review_release_test.py records']),
 'heal-without-hourly-guard': ([('theme.js', "if (h && (n >= 3 || Date.now() - (h.last || h.at) < 3000)) return;", "")], ['../heal.cjs']),
 'two-tabs-no-turn': ([('variants.js', "port.postMessage(line[0] === port ? { go: true } : { wait: true });", "port.postMessage({ go: true });")], ['formats_test.py b', 'capture_test.py', 'flows_test.py - page']),
 'batch-gives-mp4-for-gif-history-label': ([('variants.js', "const r = await variantNow({ id: i.id, form: b.form,", "const r = await variantNow({ id: i.id, form: i === b.items[0] ? 'mp4' : b.form,")], ['review_release_test.py private']),
 'loop-sent-with-sound': ([('fitting.js', "const silent = want === 'muted' || want === 'loop';", "const silent = want === 'muted';")], ['review_release_test.py private']),
 'fit-drops-sound': ([('fit-engine.js', "const audio = reencodeAudio ?", "const audio = source.dur > 10 ? { discard: true } : reencodeAudio ?")], ['paste_test.py sizes', 'compat_test.py b', '../fit']),
 'facebook-cap-gone': ([('fitting.js', "return best ? Math.min(cap, best) : cap;", "return best;")], ['security_check.cjs', '../fit', 'paste_test.py sizes', 'pages_test.py - settings', 'flows_test.py - chat']),
 'first-of-several-fields': ([('content.js', "if (inputs.length !== 1) return null;", "if (!inputs.length) return null;")], ['paste_test.py fields', 'flows_test.py - chat']),
 'private-window-wipe-broken': ([('library.js', "if (await anyPrivateWindow()) return 0;\n    if (typeof dropPrivateBatch", "return 0;\n    if (typeof dropPrivateBatch")], ['lifecycle_test.py', 'flows_test.py - work', 'formats_test.py c']),
 'private-findable-from-normal-window': ([('library.js', "const canSee =", "const canSee = () => true, canSeeOld =")], ['formats_test.py c', 'lifecycle_test.py']),
 'capture-answers-with-other-format': ([('variants.js', "hit = form ? fam.filter(c => F.satisfies(c, form)).sort(", "hit = form ? fam.sort(")], ['formats_test.py a', 'capture_test.py', 'library_test.py']),
}
def run(name):
    """True when a test noticed the fault"""
    with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as tmp:
        app = Path(tmp) / 'extension'; shutil.copytree(SRC, app); shutil.copytree(W / 'tests', Path(tmp) / 'tests', ignore=shutil.ignore_patterns('__pycache__', 'velocity'))
        for f, a, b in M[name][0]:
            t = (app / f).read_text(encoding='utf8'); assert t.count(a) == 1, (name, f, t.count(a)); (app / f).write_text(t.replace(a, b), encoding='utf8')
        for t in M[name][1]:
            a = t.split(); s = time.time(); cwd = W
            if a[0] == '../fit': cmds = [['node', '../tests/' + c.name] for c in sorted((W / 'tests').glob('fit*.cjs')) if c.name != 'fit-worker.cjs']; cwd = app
            elif a[0].endswith('.cjs'): cmds = [['node', '../tests/' + Path(a[0]).name]]; cwd = app
            else: cmds = [[PY, str(Path('tests/velocity') / a[0]), str(app), *[q for q in a[1:] if q != 'app']]]
            for c in cmds:
                r = subprocess.run(c, cwd=cwd, env=dict(os.environ, PYTHONDONTWRITEBYTECODE='1', PYTHONPATH='tests/velocity'), capture_output=True, text=True, timeout=420); o = r.stdout + r.stderr
                if r.returncode:
                    why = [l for l in o.splitlines() if l.startswith('FAIL')] or [l for l in o.splitlines() if 'Error' in l]
                    print('PASS noticed  %-40s %-34s %3ds  %s' % (name, t, time.time() - s, (why or ['?'])[0][:200]), flush=True); return True
    print('FAIL unnoticed %-40s %s' % (name, M[name][1]), flush=True); return False
if __name__ == '__main__':
    if sys.argv[1] == 'check': bad = [(n, f, c) for n, (ed, _) in M.items() for f, a, b in ed for c in [(SRC / f).read_text(encoding='utf8').count(a)] if c != 1]; print('FAIL' if bad else 'PASS', len(M), 'faults', bad)
    else: bad = [n for n in (list(M) if sys.argv[1] == 'all' else sys.argv[1:]) if not run(n)]; print('FAIL %d unnoticed: %s' % (len(bad), bad) if bad else 'PASS every fault was noticed')
    sys.exit(bool(bad))
