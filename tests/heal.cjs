// A folder was replaced but the browser keeps the old background script: pages restart the extension. That may be tried again
// (the browser can end before the restart), but never goes round in circles. Review 5, R2 and the unnoticed fault "restart guard removed".
const fs = require('fs'), vm = require('vm'), assert = require('assert');
const src = fs.readFileSync('theme.js', 'utf8'), at = src.indexOf("if (typeof window !== 'undefined' && chrome.runtime?.getManifest");
assert(at > 0);
async function openings(helps, every, hours) {
  let store = {}, now = 1e12, running = 'old'; const t0 = now, reloads = [];
  for (; now < t0 + hours * 3600000; now += every) {
    const chrome = { runtime: { getManifest: () => ({ version: '9.9' }), sendMessage: (m, f) => f({ v: running }), reload: () => { reloads.push((now - t0) / 1000); if (helps(reloads.length)) running = '9.9'; } },
      storage: { local: { get: async d => Object.assign({}, d, store), set: async o => { Object.assign(store, JSON.parse(JSON.stringify(o))); }, remove: k => { delete store[k]; } } } };
    vm.runInNewContext(src.slice(at), { chrome, window: {}, Date: { now: () => now } });
    for (let i = 0; i < 8; i++) await null;
  }
  return { reloads, store, running };
}
(async () => {
  let r = await openings(n => n === 1, 500, 1); assert.deepStrictEqual(r.reloads, [0]); assert(!r.store.healed); console.log('PASS one restart is enough: one restart, and the note is gone');
  r = await openings(n => n === 2, 500, 1); assert.strictEqual(r.reloads.length, 2); assert.strictEqual(r.running, '9.9'); assert(r.reloads[1] >= 3); console.log('PASS the first restart was lost: a later opening tries again, seconds later');
  r = await openings(() => false, 500, 3); assert(r.reloads.length <= 9 && r.reloads.filter(t => t < 3600).length === 3, String(r.reloads)); console.log('PASS a restart that never helps: three tries an hour, never a loop');
})().catch(e => { console.error('FAIL', e.message); process.exit(1); });
