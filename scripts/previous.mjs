// Puts the earlier versions that the upgrade tests and the benchmarks compare with into previous/4.0.0 and previous/5.0.0.
// They come from this repository's own history: 4.0.0 from the commit that brought it, 5.0.0 from its tag.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'), git = (...a) => execFileSync('git', a, { cwd: root, maxBuffer: 1 << 28 });
for (const [version, ref] of [['4.0.0', '2c92dcda16dbf9ec3d2cc998151df68cb8b6c6c5'], ['5.0.0', 'v5.0.0']]) {
  const out = path.join(root, 'previous', version), tmp = out + '.tmp';
  if (existsSync(out)) { console.log('✓ previous/' + version + ' is there'); continue; }
  try { git('cat-file', '-e', ref + '^{commit}'); } catch (_) { try { git('fetch', '--depth=1', 'origin', ref.startsWith('v') ? `refs/tags/${ref}:refs/tags/${ref}` : ref); } catch (e) { console.error('✗ ' + version + ': ' + ref + ' is not in this clone'); process.exit(1); } }
  rmSync(tmp, { recursive: true, force: true }); mkdirSync(tmp, { recursive: true });
  execFileSync('tar', ['-x', '-C', tmp], { input: git('archive', ref, 'extension') });
  const got = JSON.parse(readFileSync(path.join(tmp, 'extension/manifest.json'), 'utf8')).version;
  if (got !== version) { console.error('✗ ' + ref + ' holds ' + got + ', not ' + version); process.exit(1); }
  renameSync(path.join(tmp, 'extension'), out); rmSync(tmp, { recursive: true, force: true });
  console.log('✓ previous/' + version);
}
