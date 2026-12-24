// The GIF, Studio and fitting engines are plain files in extension/ (gif-engine.js, clip-engine.js, fit-engine.js, mp4-check.js).
// They need parts of the bundle, so after bundling this step hands those out and makes a few small changes to the bundled code.
// The names are the minifier's, as in fit-hook.mjs: they stay the same while esbuild and Mediabunny are pinned in
// package.json. Every text must be found exactly once, or the build stops here.
const EDITS = {
  'lib.js': [
    // Change to Mediabunny (MPL-2.0), extractVideoCodecString(): a VP9 track whose file states level 0, as Chromium's own
    // recorder writes, gets the lowest level its picture size needs. Without this the decoder refuses the track.
    ['u=s.level.toString()', 'u=(s.level||(tr.find(q=>r.width*r.height<=q.maxPictureSize)??$(tr)).level).toString()']
  ],
  'proc.js': [
    ['u=a.level.toString()', 'u=(a.level||(Jt.find(q=>r.width*r.height<=q.maxPictureSize)??te(Jt)).level).toString()'],   // the same change

    // Change to Mediabunny, Conversion: the video option onEncoderConfig reaches the encoder, which can then scale the pictures itself
    ['ee={codec:$,quality:H,keyFrameInterval:', 'ee={codec:$,quality:H,onEncoderConfig:t.onEncoderConfig,keyFrameInterval:'],

    // core.js: names of more sound formats
    [',mp3:"MP3"},mn=r=>Ip[r]||r,', ',mp3:"MP3",vorbis:"Vorbis",flac:"FLAC",ac3:"AC-3",eac3:"E-AC-3",alac:"ALAC",ulaw:"\\u00B5-law",alaw:"A-law"},' +
      'mn=r=>Ip[r]||(/^pcm/.test(r)?"PCM":r),'],

    // core.js: a conversion that would lose the picture or the sound fails, so the original is kept
    ['async function mo(r,e,t,{transcode:', 'function lostTrack(h){let d=h.discardedTracks.find(q=>q.reason!=="discarded_by_user");return d?new Error("this browser cannot convert the "+' +
      '(d.track.type==="audio"?"sound":"picture")+" of this clip"+(d.track.codec?" ("+mn(d.track.codec)+")":"")):null}async function mo(r,e,t,{transcode:'],
    ['if(!h.isValid&&!n)return mo(r,e,t,{transcode:!0});', 'let lost=lostTrack(h);if((!h.isValid||lost)&&!n)return mo(r,e,t,{transcode:!0});if(lost)throw lost;'],
    ['showWarnings:!1,tags:{}},e));if(!a.isValid)', 'showWarnings:!1,tags:{}},e));let lost=lostTrack(a);if(lost)throw lost;if(!a.isValid)'],

    // core.js: the sound format is read from the finished file, not assumed
    ['async function Ef(r,e,t,i,n=!0){', 'async function soundIn(b){let t=await gs(b instanceof Blob?b:new Blob([b])).getPrimaryAudioTrack();return t&&(t.codec||"unknown")}async function Ef(r,e,t,i,n=!0){'],
    ['b=l?d.codec||l:null,', 'b=l?d.codec||await soundIn(p.target.buffer):null,'],

    // core.js, frame source: its track, its first moment and its key frames
    ['audio:!!i,fps:60,async*frames(', 'audio:!!i,fps:60,track:t,first:n,async keys(a,o,c){let l=new $e(t),u=[],d=await l.getKeyPacket(a+n,{metadataOnly:!0});' +
      'for(;d&&u.length<240;){let f=d.timestamp-n;if(f>o)break;f>a+.01&&u.push(f),d=await l.getNextKeyPacket(d,{metadataOnly:!0})}' +
      'let f=Math.max(1,u.length/c);return u.filter((h,w)=>Math.floor(w/f)!==Math.floor((w-1)/f)).slice(0,c)},async*frames('],
    // core.js, GIF source: when its pictures begin, and smooth scaling
    ['dur:c,audio:!1,', 'dur:c,starts:n,audio:!1,'],
    ['async*frames(l,u,d){let f=hr(u,d),m=f.getContext("2d"),p=-1;', 'async*frames(l,u,d){let f=hr(u,d),m=f.getContext("2d"),p=-1;m.imageSmoothingQuality="high";'],

    // self.RCCore: demuxer, muxer, encoders and helpers for the engines
    ['importScripts("fit-engine.js");', 'self.RCCore={soundIn,packets:t=>new $e(t).packets(void 0,void 0,{metadataOnly:!0}),SampleSink:si,SampleSource:on,Sample:st,' +
      'Input:dr,BlobSource:Gn,formats:xc,Output:Qt,Mp4:Kt,Buffer:Et,Conversion:fn,CanvasSource:us,AudioSink:as,AudioSource:ds,' +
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
