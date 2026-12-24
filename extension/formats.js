// Reel Catcher — format rules shared by the background, pages, page script and converter.
// Pure functions only: no storage, DOM or network. Real bytes (the MIME type) decide a format, never the list a clip is in.
(root => {
  const ENGINE = 2;                                // part of every variant key: raise it when output changes
  const clamp = (v, a, b, d = a) => Number.isFinite(+v) && v !== '' && v !== null ? Math.min(b, Math.max(a, +v)) : d;

  const formOf = c => {
    const m = String((c && c.mime) || c && c.type || '');
    return /^image\/gif/.test(m) ? 'gif' : /^video\/mp4/.test(m) ? 'mp4' : /^video\/webm/.test(m) ? 'webm' : /^image\//.test(m) ? 'image' : /^video\//.test(m) ? 'video' : '';
  };
  const FORM_NAMES = { gif: 'GIF', mp4: 'MP4', webm: 'WebM', image: 'Picture', video: 'Video' };
  const typeName = c => FORM_NAMES[formOf(c)] || 'File';        // what the file really is. A WebM is not an MP4, even where both count as "the video"
  // does a stored file already satisfy an explicit request? A silent MP4 loop is never a GIF.
  const satisfies = (c, form) => form === 'gif' ? formOf(c) === 'gif' : form === 'mp4' ? formOf(c) === 'mp4' : true;

  // Sizes are the width of a 16:9 picture; other shapes get the same picture area. colors is the most a picture may use.
  // grade: how exact the pictures are (0 small file … 3 finest, see gif-engine.js). Dithering is chosen from the clip.
  const PRESETS = {
    lightning: { name: 'Lightning', side: 360, fps: 10, colors: 128, grade: 0, maxSec: 60, maxBytes: 8e6, note: 'Fastest and smallest. For quick reactions.' },
    balanced: { name: 'Balanced', side: 480, fps: 15, colors: 255, grade: 1, maxSec: 60, maxBytes: 15e6, note: 'Good everyday quality for chats.' },
    high: { name: 'High quality', side: 640, fps: 20, colors: 255, grade: 2, maxSec: 90, maxBytes: 30e6, note: 'Larger, smoother and finer colours. Good for skies and faces.' },
    ultra: { name: 'Ultra', side: 960, fps: 25, colors: 255, grade: 3, maxSec: 120, maxBytes: 60e6, note: 'As close to the video as a GIF gets. Large files, many chats refuse them.' },
    target: { name: 'Target size', side: 640, fps: 20, colors: 255, grade: 1, maxSec: 120, maxBytes: 10e6, note: 'The largest and smoothest picture that fits your size.' },
    custom: { name: 'Custom GIF', side: 480, fps: 15, colors: 255, grade: 1, maxSec: 120, maxBytes: 100e6, note: 'Your own width, frame rate and colours.' }
  };
  const LEGACY_Q = { std: 'balanced', high: 'high', max: 'ultra', tg: 'target' };
  // the full recipe for one GIF: preset, then the user's own values
  function gifRecipe(name, own = {}) {
    const id = PRESETS[name] ? name : LEGACY_Q[name] || 'balanced', r = Object.assign({ id }, PRESETS[id]);
    if (id === 'target') r.maxBytes = Math.round(clamp(own.mb, .5, 100, 10) * 1e6);
    if (id === 'custom') {
      r.side = Math.round(clamp(own.side, 80, 1280, 480)); r.fps = Math.round(clamp(own.fps, 1, 50, 15));
      r.colors = Math.round(clamp(own.colors, 8, 255, 255)); r.grade = Math.round(clamp(own.grade, 0, 3, 1));
      if (own.dither === false) r.dither = 0; else if (typeof own.dither === 'number' && Number.isFinite(own.dither) && !(own.grade === undefined && own.dither === .4)) r.dither = clamp(own.dither, 0, 1, 0);   // otherwise chosen from the clip. 5.0.0 stored its own default, .4, without being asked
    }
    r.loop = Math.round(clamp(own.loop, 0, 1000, 0));   // 0 = forever
    if (own.maxBytes) r.maxBytes = Math.min(r.maxBytes, Math.round(clamp(own.maxBytes, 1e5, 2e8, r.maxBytes)));
    delete r.name; delete r.note;
    return r;
  }
  const olderName = S => 'Standard · ' + ({ high: 'high (as High quality)', max: 'max (as Ultra)' }[S.gifQ] || 'chat size (as Balanced)');   // no preset chosen: the setting from before 5.0 decides
  const presetOf = S => PRESETS[S.gifPreset] ? S.gifPreset : LEGACY_Q[S.gifQ] || 'balanced';
  const recipeOf = S => S.tgMode ? gifRecipe('target', { mb: 9.6 * 1.048576, loop: S.gifLoop }) : gifRecipe(presetOf(S), Object.assign({ mb: S.gifTargetMB, loop: S.gifLoop }, S.gifCustom || {}));

  // ---- edits (Clip Studio). Unknown or out-of-range values from a message or an imported preset never reach the encoder.
  function cleanFx(x) {
    if (!x || typeof x !== 'object') return null;
    const o = {}, c = x.crop;
    if (c && typeof c === 'object') {
      const w = clamp(c.w, .05, 1, 1), h = clamp(c.h, .05, 1, 1);
      if (w < .999 || h < .999) o.crop = { x: clamp(c.x, 0, 1 - w, 0), y: clamp(c.y, 0, 1 - h, 0), w, h };
    }
    const rot = ((Math.round((+x.rotate || 0) / 90) * 90) % 360 + 360) % 360;
    if (rot) o.rotate = rot;
    if (x.flipH) o.flipH = true;
    if (x.flipV) o.flipV = true;
    const sp = clamp(x.speed, .25, 4, 1);
    if (Math.abs(sp - 1) > .001) o.speed = sp;
    if (x.reverse) o.reverse = true;
    if (x.boomerang) o.boomerang = true;
    if (x.mute) o.mute = true;
    const vol = clamp(x.volume, 0, 2, 1);
    if (!o.mute && Math.abs(vol - 1) > .001) { if (vol === 0) o.mute = true; else o.volume = vol; }
    const clean = s => String(s || '').replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, '').replace(/\s+/g, ' ').trim().slice(0, 140);
    const texts = [];
    if (x.caption && clean(x.caption.text)) texts.push({ text: clean(x.caption.text), x: .5, y: x.caption.pos === 'top' ? .1 : .9, size: { s: .075, m: .1, l: .13 }[x.caption.size] || .1, color: '#ffffff', look: 'outline' });
    for (const t of Array.isArray(x.texts) ? x.texts.slice(0, 8) : []) {
      if (!t || !clean(t.text)) continue;
      const one = { text: clean(t.text), x: clamp(t.x, 0, 1, .5), y: clamp(t.y, 0, 1, .9), size: clamp(t.size, .03, .4, .1),
        color: /^#[0-9a-f]{6}$/i.test(t.color) ? t.color.toLowerCase() : '#ffffff', look: ['outline', 'box', 'plain'].includes(t.look) ? t.look : 'outline' };
      if (Number.isFinite(+t.from) && +t.from > 0) one.from = +t.from;
      if (Number.isFinite(+t.to) && +t.to > 0) one.to = +t.to;
      texts.push(one);
    }
    if (texts.length) o.texts = texts;
    return Object.keys(o).length ? o : null;
  }
  const retimes = fx => !!fx && !!(fx.speed || fx.reverse || fx.boomerang);
  const fxLabel = fx => {
    const l = [];
    if (!fx) return '';
    if (fx.crop) l.push('cropped'); if (fx.rotate) l.push('rotated ' + fx.rotate + '°'); if (fx.flipH || fx.flipV) l.push('mirrored');
    if (fx.speed) l.push(+fx.speed.toFixed(2) + '×'); if (fx.reverse) l.push('reversed'); if (fx.boomerang) l.push('boomerang');
    if (fx.texts) l.push('text'); if (fx.mute) l.push('muted'); if (fx.volume) l.push('volume ' + Math.round(fx.volume * 100) + '%');
    return l.join(', ');
  };

  // Everything that changes the output bytes is in the key. Private and normal clips never share one (part).
  const stable = v => v && typeof v === 'object' ? Array.isArray(v) ? '[' + v.map(stable) + ']' : '{' + Object.keys(v).sort().filter(k => v[k] !== undefined).map(k => k + ':' + stable(v[k])) + '}' : JSON.stringify(v) ?? 'null';
  function variantKey(o) {
    const fx = cleanFx(o.fx), trim = o.start !== undefined || o.end !== undefined ? (+o.start || 0).toFixed(3) + '-' + (o.end === undefined ? 'end' : (+o.end).toFixed(3)) : 'all';
    return ['e' + ENGINE, o.priv ? 'private' : 'normal', o.form, o.form === 'gif' ? 'gif' : 'avc', o.form === 'gif' || fx && fx.mute ? 'silent' : 'audio', trim,
      stable(fx), stable(o.form === 'gif' ? o.recipe : { side: o.side, maxBytes: o.maxBytes, quality: o.quality })].join('|');
  }

  // ---- per-site rules: one "site value" per line (the 4.0 size-limit syntax) ----
  const hostOf = s => String(s || '').trim().toLowerCase().replace(/^[a-z]+:\/\//, '').replace(/[/:?#].*$/, '').replace(/^\*\./, '').replace(/^www\./, '');
  function siteRule(text, host, ok) {
    host = hostOf(host); let best = '', len = -1;
    for (const line of String(text || '').split(/[\n;]+/)) {
      const m = line.trim().match(/^(\S+)\s+(\S+)/), h = m && hostOf(m[1]), v = m && m[2].toLowerCase();
      if (h && host && (host === h || host.endsWith('.' + h)) && h.length > len && ok.includes(v)) { best = v; len = h.length; }
    }
    return best;
  }
  const CAPTURE_FORMS = ['auto', 'mp4', 'gif', 'both'];
  // explicit choice > site rule > general default. 'auto' is exactly what 4.0 did.
  function captureForm(explicit, S, host) {
    if (explicit) return explicit;
    const f = siteRule(S.siteForms, host, CAPTURE_FORMS) || (CAPTURE_FORMS.includes(S.defForm) ? S.defForm : 'auto');
    return f === 'auto' ? '' : f;
  }
  const PASTE_FORMS = ['original', 'gif', 'loop', 'mp4', 'muted'];
  const pasteForm = (S, host) => siteRule(S.pasteForms, host, PASTE_FORMS) || (PASTE_FORMS.includes(S.pasteForm) ? S.pasteForm : 'original');

  // what the converter saw in a clip, in words, and what helps most at that kind of picture
  const KIND = { graphics: 'Drawing or screen', smooth: 'Smooth colours', noisy: 'Grainy video', natural: 'Video' }, MOVES = { low: 'little movement', normal: '', high: 'a lot of movement' };
  const looksLike = r => r && KIND[r.kind] ? [KIND[r.kind], MOVES[r.motion]].filter(Boolean).join(', ') : '';
  const gifAdvice = (r, grade = 1) => !r || !r.kind ? '' : r.kind === 'smooth' && grade < 2 ? 'Smooth colours can show steps. Detail “Fine” hides them, for a larger file.' : r.kind === 'graphics' ? 'Stays sharp and small as a GIF.' : r.kind === 'noisy' || r.motion === 'high' ? 'To save space, fewer frames per second helps most. An MP4 is far smaller.' : r.motion === 'low' ? 'Little moves, so a finer Detail costs little.' : '';
  const splitTags = s => [...new Set(String(s || '').split(/[,;\n]+/).map(t => t.replace(/^#/, '').replace(/\s+/g, ' ').trim().slice(0, 32)).filter(Boolean))].slice(0, 12);
  const size = n => n >= 1e9 ? (n / 1e9).toFixed(2) + ' GB' : n >= 1e7 ? (n / 1e6).toFixed(0) + ' MB' : n >= 1e5 ? (n / 1e6).toFixed(1) + ' MB' : Math.max(0, Math.round(n / 1e3)) + ' KB';
  root.RCFormats = { ENGINE, clamp, formOf, FORM_NAMES, typeName, satisfies, PRESETS, gifRecipe, presetOf, olderName, recipeOf, cleanFx, retimes, fxLabel, variantKey, hostOf, siteRule, CAPTURE_FORMS, captureForm, PASTE_FORMS, pasteForm, looksLike, gifAdvice, splitTags, size };
})(typeof self !== 'undefined' ? self : globalThis);
