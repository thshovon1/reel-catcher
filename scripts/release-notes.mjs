// extension/CHANGELOG.txt → Markdown (CHANGELOG.txt stays the source: the extension's "What's new" page reads it).
//   node scripts/release-notes.mjs          the newest version only (GitHub release notes)
//   node scripts/release-notes.mjs --all    every version → write it to CHANGELOG.md (npm run changelog)
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const all = process.argv.includes('--all');
const lines = readFileSync(path.join(root, 'extension', 'CHANGELOG.txt'), 'utf8').split(/\r?\n/);
const out = [];
let n = 0, item = null;
const flush = () => { if (item !== null) { out.push('- ' + item); item = null; } };
const cap = s => s.charAt(0).toUpperCase() + s.slice(1);
for (const raw of lines) {
  const line = raw.replace(/\s+$/, '');
  const head = line.match(/^Reel Catcher (\d+(?:\.\d+)+)\s*[—-]\s*(.*)$/);
  if (head) {
    flush();
    if (n++ && !all) break;
    out.push('', all ? `## [${head[1]}] — ${cap(head[2])}` : `## ${cap(head[2])}`, '');
    continue;
  }
  if (!n) continue;
  if (!line.trim()) { flush(); continue; }
  if (/^\S/.test(line)) { flush(); out.push('', `### ${line.trim()}`, ''); continue; }
  const bullet = line.match(/^\s+•\s*(.*)$/), sub = line.match(/^\s{4,}–\s*(.*)$/), indent = line.match(/^\s*/)[0].length;
  const last = out.length ? out[out.length - 1] : '';
  if (bullet) { flush(); item = bullet[1]; }
  else if (sub) { flush(); out.push('  - ' + sub[1]); }
  else if (item !== null) item += ' ' + line.trim();
  else if (last.startsWith('  - ') && indent > 6) out[out.length - 1] += ' ' + line.trim();   // more of a sub-point
  else if (last.startsWith('  - ')) out.push('', '  ' + line.trim());                         // a paragraph of the point above
  else if (/^ {2}\S/.test(last)) out[out.length - 1] += ' ' + line.trim();
}
flush();
if (all) {
  out.unshift('# Changelog', '', 'Every version of Reel Catcher, newest first. The source is [`extension/CHANGELOG.txt`](extension/CHANGELOG.txt) —',
    'the extension shows it on its **What\'s new** page. Regenerate this file with `npm run changelog`.');
} else {
  const repo = process.env.GITHUB_REPOSITORY;        // set by GitHub Actions: owner/name
  const guide = repo ? `[README](https://github.com/${repo}#-install)` : 'README';
  out.push('', '---', '', '**Install:** download `reel-catcher-*.zip` below, unzip it, then load the folder at `chrome://extensions` (Developer mode → Load unpacked). Full guide in the ' + guide + '.');
}
console.log(out.join('\n').replace(/\n{3,}/g, '\n\n').trim() + '\n');
