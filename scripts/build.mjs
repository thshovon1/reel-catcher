// Builds extension/lib.js and extension/proc.js from build-src (Mediabunny + gifenc + Reel Catcher's media core).
//   node scripts/build.mjs           build into extension/
//   node scripts/build.mjs --check   build into a temp folder and fail if extension/ holds anything else
//                                    (CI uses this: the shipped bundles must be exactly what the sources make)
import * as esbuild from 'esbuild';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { useFitEngine } from '../build-src/fit-hook.mjs';
import { useEngines } from '../build-src/engine-hook.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const src = path.join(root, 'build-src'), ext = path.join(root, 'extension');
const check = process.argv.includes('--check');
const out = check ? mkdtempSync(path.join(tmpdir(), 'rc-build-')) : ext;
const BUNDLES = [['lib-content.js', 'lib.js'], ['proc-worker.js', 'proc.js']];

for (const [entry, file] of BUNDLES) {
  await esbuild.build({
    entryPoints: [path.join(src, entry)], bundle: true, minify: true, format: 'iife', target: 'chrome110',
    legalComments: 'eof', outfile: path.join(out, file), logLevel: 'warning'
  });
}
const proc = path.join(out, 'proc.js');
writeFileSync(proc, useFitEngine(readFileSync(proc, 'utf8')));       // Smart Paste: extension/fit-engine.js does the fitting
for (const [, file] of BUNDLES) { const p = path.join(out, file); writeFileSync(p, useEngines(file, readFileSync(p, 'utf8'))); }   // what the other engines use
if (!check) { console.log('✓ built ' + BUNDLES.map(b => 'extension/' + b[1]).join(', ')); process.exit(0); }
let bad = 0;
for (const [, file] of BUNDLES) {
  const same = readFileSync(path.join(out, file)).equals(readFileSync(path.join(ext, file)));
  console.log((same ? '✓ ' : '✗ ') + 'extension/' + file + (same ? ' matches build-src' : ' is NOT what build-src makes — run: npm run build'));
  if (!same) bad++;
}
rmSync(out, { recursive: true, force: true });
process.exit(bad ? 1 : 0);
