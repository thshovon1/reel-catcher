// Zips extension/ into dist/reel-catcher-<version>.zip — the file to load in the browser or upload to a web store —
// and writes its SHA-256 next to it. In the Release workflow the name comes from the tag (reel-catcher-3.0.0-beta.zip).
// Plain Node (zlib), nothing to install.
import { readFileSync, readdirSync, statSync, mkdirSync, writeFileSync } from 'node:fs';
import { deflateRawSync } from 'node:zlib';
import { createHash } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ext = path.join(root, 'extension');
const { version } = JSON.parse(readFileSync(path.join(ext, 'manifest.json'), 'utf8'));
const label = /^v\d[\w.-]*$/.test(process.env.TAG || '') ? process.env.TAG.slice(1) : version;
const files = [];
(function walk(dir) {
  for (const n of readdirSync(dir).sort()) {
    if (n === '.DS_Store' || n === 'Thumbs.db') continue;
    const p = path.join(dir, n);
    if (statSync(p).isDirectory()) walk(p); else files.push(p);
  }
})(ext);

const CRC = new Uint32Array(256).map((_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
const crc32 = b => { let c = 0xFFFFFFFF; for (const x of b) c = CRC[(c ^ x) & 255] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; };
const parts = [], central = [];
let off = 0;
for (const f of files) {
  const data = readFileSync(f), name = Buffer.from(path.relative(ext, f).split(path.sep).join('/'));
  const packed = deflateRawSync(data, { level: 9 }), store = packed.length >= data.length, body = store ? data : packed;
  const crc = crc32(data), method = store ? 0 : 8;
  const local = Buffer.alloc(30);
  local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(20, 4); local.writeUInt16LE(0x0800, 6); local.writeUInt16LE(method, 8);
  local.writeUInt16LE(0, 10); local.writeUInt16LE(0x21, 12); local.writeUInt32LE(crc, 14); local.writeUInt32LE(body.length, 18);
  local.writeUInt32LE(data.length, 22); local.writeUInt16LE(name.length, 26);
  parts.push(local, name, body);
  const c = Buffer.alloc(46);
  c.writeUInt32LE(0x02014b50, 0); c.writeUInt16LE(20, 4); c.writeUInt16LE(20, 6); c.writeUInt16LE(0x0800, 8); c.writeUInt16LE(method, 10);
  c.writeUInt16LE(0, 12); c.writeUInt16LE(0x21, 14); c.writeUInt32LE(crc, 16); c.writeUInt32LE(body.length, 20); c.writeUInt32LE(data.length, 24);
  c.writeUInt16LE(name.length, 28); c.writeUInt32LE(off, 42);
  central.push(c, name);
  off += 30 + name.length + body.length;
}
const cd = Buffer.concat(central), end = Buffer.alloc(22);
end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(files.length, 8); end.writeUInt16LE(files.length, 10);
end.writeUInt32LE(cd.length, 12); end.writeUInt32LE(off, 16);
mkdirSync(path.join(root, 'dist'), { recursive: true });
const out = path.join(root, 'dist', `reel-catcher-${label}.zip`), zip = Buffer.concat([...parts, cd, end]);
writeFileSync(out, zip);
writeFileSync(out + '.sha256', createHash('sha256').update(zip).digest('hex') + `  reel-catcher-${label}.zip\n`);
console.log(`✓ dist/reel-catcher-${label}.zip — ${files.length} files, ${(statSync(out).size / 1048576).toFixed(2)} MB`);
