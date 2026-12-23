// Smart Paste keeps its size-fitting logic in extension/fit-engine.js, where it can be read, changed and tested
// without a build. After bundling, this step swaps core.js's older shrink() for that engine and hands it the bundle's
// own demuxer and encoder helpers. The names are the minifier's. They stay the same while esbuild and Mediabunny are
// pinned in package.json, and the build stops here if they ever move.
const EDITS = [
  [/async function Mf\(r,e,t,i\)\{let n=await wl\(r\)[\s\S]*?"could not get it under "\+s\+" MB"\)\}/, 'importScripts("fit-engine.js");'],
  ['()=>Mf(c,e.maxBytes,d=>n(l,d),t.signal));o={blob:u.blob,info:u.info,kind:"video"}',
    '()=>self.fitVideo(c,e,n,t.signal,{open:gs,repair:mo,analyze:wl,encode:gl,even:Nr,codec:mn}));' +
    'if(u.unchanged){postMessage({type:"done",job:e.job,ok:true,unchanged:true});return}o={...u,kind:"video"}']
];

export function useFitEngine(code) {
  for (const [find, put] of EDITS) {
    const next = code.replace(find, () => put);
    if (next === code) throw new Error('build-src/fit-hook.mjs no longer matches the bundle: ' + String(find).slice(0, 60));
    code = next;
  }
  return code;
}
