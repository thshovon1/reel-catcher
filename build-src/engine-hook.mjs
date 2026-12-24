// The GIF, Studio and fitting engines are plain files in extension/ (gif-engine.js, clip-engine.js, fit-engine.js).
// They need parts of the bundle, so after bundling this step hands those out and makes a few small changes to the bundled code.
// The names are the minifier's, as in fit-hook.mjs: they stay the same while esbuild and Mediabunny are pinned in
// package.json. Every text must be found exactly once, or the build stops here.
const EDITS = {
  'proc.js': [
    // self.RCCore: demuxer, muxer, encoders and helpers for the engines
    ['importScripts("fit-engine.js");', 'self.RCCore={Input:dr,BlobSource:Gn,formats:xc,Output:Qt,Mp4:Kt,Buffer:Et,Conversion:fn,CanvasSource:us,AudioSink:as,AudioSource:ds,' +
      'AudioSample:Ve,canVideo:rs,canAudio:is,repair:mo,analyze:wl,encode:gl,open:wo,thumb:yo,isGif:r=>gi(r),codec:mn,even:Nr};importScripts("fit-engine.js");']
  ]
};

export function useEngines(file, code) {
  for (const [find, put] of EDITS[file] || []) {
    const parts = code.split(find);
    if (parts.length !== 2) throw new Error('build-src/engine-hook.mjs: found ' + (parts.length - 1) + ' times in ' + file + ' instead of once: ' + find.slice(0, 60));
    code = parts.join(put);
  }
  return code;
}
