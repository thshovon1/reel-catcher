// Runs every end-to-end suite one after the other and sums up. node run-all.js [01 03 …] to run only some.
const { spawnSync } = require('child_process'), fs = require('fs'), path = require('path');
const want = process.argv.slice(2);
const files = fs.readdirSync(__dirname).filter(f => /\.e2e\.js$/.test(f)).sort().filter(f => !want.length || want.some(w => f.startsWith(w)));
if (!fs.existsSync(path.join(__dirname, 'fixtures', 'feed', 'cert.pem'))) { console.error('Run make-fixtures.sh first.'); process.exit(2); }
let bad = 0;
for (const f of files) {
  const t0 = Date.now();
  const r = spawnSync(process.execPath, [path.join(__dirname, f)], { encoding: 'utf8', timeout: 15 * 60000, env: process.env });
  const out = (r.stdout || '') + (r.stderr || '');
  const pass = (out.match(/^PASS /gm) || []).length, fail = (out.match(/^FAIL /gm) || []).length;
  const ok = r.status === 0;
  if (!ok) bad++;
  console.log((ok ? '✓ ' : '✗ ') + f.padEnd(22) + String(pass).padStart(3) + ' passed' + (fail ? ', ' + fail + ' failed' : '') + '  (' + Math.round((Date.now() - t0) / 1000) + ' s)');
  if (!ok) console.log(out.split('\n').filter(l => /^FAIL |Error|ERR/.test(l)).slice(0, 12).map(l => '    ' + l).join('\n'));
}
console.log(bad ? '\n' + bad + ' suite(s) failed' : '\nall suites passed');
process.exit(bad ? 1 : 0);
