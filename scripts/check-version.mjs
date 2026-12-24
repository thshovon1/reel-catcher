// The version must agree everywhere: manifest.json, package.json, the newest CHANGELOG entry (and the git tag, in CI).
// Pre-release tags (v3.0.0-beta, v4.0.0-alpha1) carry the plain version in the manifest: browsers accept only numbers there.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = p => readFileSync(path.join(root, p), 'utf8');
const manifest = JSON.parse(read('extension/manifest.json')).version;
const pkg = JSON.parse(read('package.json')).version;
const log = (read('extension/CHANGELOG.txt').match(/^Reel Catcher (\d+(?:\.\d+)+)/m) || [])[1];
const tag = (process.env.GITHUB_REF_TYPE === 'tag' ? process.env.GITHUB_REF_NAME : process.env.TAG || '').replace(/^v/, '').replace(/-.*$/, '');
const rows = [['extension/manifest.json', manifest], ['package.json', pkg], ['newest CHANGELOG entry', log]].concat(tag ? [['git tag', tag]] : []);
const ok = rows.every(([, v]) => v === manifest);
for (const [k, v] of rows) console.log((v === manifest ? '✓ ' : '✗ ') + k.padEnd(26) + (v || '(none)'));
if (!ok) { console.error('\nVersions disagree — make them all ' + manifest + ' (or bump them together).'); process.exit(1); }
