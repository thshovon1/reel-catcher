// A local real-time video compositor. Sources stay in this editor's memory.
globalThis.ReelMontage = (() => {
  const $ = id => document.getElementById(id);
  const seconds = items => items.reduce((sum, r) => sum + r.end - r.start, 0);
  const looks = {
    original: '', vivid: 'saturate(1.5) contrast(1.08)', warm: 'sepia(.35) saturate(1.2)',
    mono: 'grayscale(1)', cool: 'hue-rotate(18deg) saturate(1.15)'
  };
  function dimensions(width, height, edge) {
    const scale = Math.min(1, edge / Math.max(width, height));
    return [width, height].map(x => Math.max(2, 2 * Math.round(x * scale / 2)));
  }
  function region(w, h, {mx, my, mw, mh}) {
    const width = Math.ceil(w * mw / 100), height = Math.ceil(h * mh / 100);
    return [Math.min(w - width, Math.floor(w * mx / 100)), Math.min(h - height, Math.floor(h * my / 100)), width, height];
  }
  function peaks(audio, count) {
    const bins = new Float32Array(count);
    for (let c = 0; c < audio.numberOfChannels; c++) {
      const channel = audio.getChannelData(c);
      for (let i = 0; i < channel.length; i++) {
        const b = Math.floor(i * count / channel.length);
        bins[b] = Math.max(bins[b], Math.abs(channel[i]));
      }
    }
    return bins;
  }
  function waveform({blob, dur}) {
    const btn = $('waveBtn'), canvas = $('wave');
    btn.disabled = false;
    btn.onclick = async () => {
      if (!canvas.dataset.ready) {
        if (dur > 600 || blob.size > 128 * 1048576) {
          $('waveMsg').textContent = 'Waveform limited to 10 min and 128 MB.'; return;
        }
        btn.disabled = true; $('waveMsg').textContent = 'Reading audio…';
        try {
          const offline = new OfflineAudioContext(1, 1, 12000);
          const data = await offline.decodeAudioData(await blob.arrayBuffer());
          canvas.width = 2048; canvas.height = 80;
          const g = canvas.getContext('2d');
          g.fillStyle = '#a7e6ff';
          peaks(data, canvas.width).forEach((p, i) => {
            const a = Math.max(.6, Math.min(40, 40*p));
            g.fillRect(i, 40-a, 1, 2*a);
          });
          canvas.dataset.ready = '1'; $('waveMsg').textContent = '';
        } catch {
          $('waveMsg').textContent = 'No decodable audio track.'; return;
        } finally { btn.disabled = false; }
      }
      canvas.hidden = !canvas.hidden;
      btn.textContent = canvas.hidden ? 'Show waveform' : 'Hide waveform';
    };
  }

  function compositor(canvas) {
    const g = canvas.getContext('2d', {alpha:false});
    const scratch = document.createElement('canvas');
    const temp = scratch.getContext('2d');
    return (video, opt) => {
      const {width:w, height:h} = canvas;
      const scale = Math.min(w / video.videoWidth, h / video.videoHeight);
      const vw = video.videoWidth * scale, vh = video.videoHeight * scale;
      g.fillStyle = '#000'; g.fillRect(0,0,w,h);
      g.filter = 'brightness('+opt.light+'%) contrast('+opt.contrast+'%) '+looks[opt.look];
      g.drawImage(video, (w-vw)/2, (h-vh)/2, vw, vh);
      g.filter = 'none';
      if (opt.mask !== 'off') {
        const [x,y,rw,rh] = region(w,h,opt);
        if (opt.mask === 'solid') g.fillRect(x,y,rw,rh);
        else {
          const block = opt.mask === 'pixel' ? Math.max(8, w/52) : 2;
          const sw = Math.max(1,Math.round(rw/block)), sh = Math.max(1,Math.round(rh/block));
          if (scratch.width !== sw || scratch.height !== sh) { scratch.width = sw; scratch.height = sh; }
          temp.drawImage(canvas,x,y,rw,rh,0,0,sw,sh);
          g.save();
          g.beginPath(); g.rect(x,y,rw,rh); g.clip();
          g.fillRect(x,y,rw,rh);
          g.imageSmoothingEnabled = opt.mask !== 'pixel';
          if (opt.mask === 'blur') g.filter = 'blur('+Math.max(5,w/80)+'px)';
          g.drawImage(scratch,x,y,rw,rh); g.restore();
        }
      }
      function text(value,x,y,size,align) {
        if (!value) return;
        g.font = 'bold '+size+'px system-ui';
        g.textAlign = align; g.textBaseline = 'middle';
        g.lineWidth = Math.max(1,size*.12); g.lineJoin = 'round'; g.strokeStyle = '#000d'; g.fillStyle = opt.ink;
        g.strokeText(value, x, y, w*.9); g.fillText(value, x, y, w*.9);
      }
      const unit = Math.min(w,h);
      text(opt.headline,w/2,h*.14,unit*.075,'center');
      text(opt.subtitle,w/2,h*.9,unit*.065,'center');
      text(opt.stamp,w*.96,h*.05,unit*.034,'right');
    };
  }

  function until(media, event, signal) {
    return new Promise((resolve,reject) => {
      const timer = setTimeout(() => finish(new Error('Media timed out.')),15000);
      const ready = () => finish();
      const error = () => finish(new Error('Cannot decode this file.'));
      const stop = () => finish(signal.reason);
      function finish(reason) {
        clearTimeout(timer);
        media.removeEventListener(event,ready); media.removeEventListener('error',error);
        signal.removeEventListener('abort',stop);
        if (reason) reject(reason); else resolve();
      }
      media.addEventListener(event,ready); media.addEventListener('error',error);
      signal.addEventListener('abort',stop);
      if (signal.aborted) stop();
    });
  }
  async function cue(video, item, signal) {
    if (video.src !== item.url) {
      video.src = item.url;
      await until(video, 'loadeddata', signal);
    }
    if (video.currentTime !== item.start || video.seeking) {
      video.currentTime = item.start;
      await until(video, 'seeked', signal);
    }
  }
  function format() {
    if (!globalThis.MediaRecorder || !HTMLCanvasElement.prototype.captureStream) return '';
    return ['video/mp4;codecs=avc1.42E028,mp4a.40.2','video/webm;codecs=vp8,opus','video/webm']
      .find(type => MediaRecorder.isTypeSupported(type));
  }
  async function record(items, canvas, draw, settings, music, controller, report) {
    const {signal} = controller;
    const audio = new AudioContext(), video = document.createElement('video'), song = new Audio();
    const stream = canvas.captureStream(30);
    const mix = audio.createMediaStreamDestination();
    const chunks = [];
    let rec, songURL, bytes = 0;
    function attach(media, level) {
      const gain = audio.createGain();
      gain.gain.value = level / 100;
      audio.createMediaElementSource(media).connect(gain).connect(mix);
    }
    try {
      await audio.resume();
      attach(video, settings.sourceGain);
      if (music) {
        if (!music.type.startsWith('audio/') || /mpegurl/i.test(music.type)) throw new Error('Choose a local audio file.');
        attach(song, settings.musicGain);
        song.loop = true;
        song.src = songURL = URL.createObjectURL(music);
        await until(song,'canplay',signal);
      }
      stream.addTrack(mix.stream.getAudioTracks()[0]);
      rec = new MediaRecorder(stream,{mimeType:format(),videoBitsPerSecond:settings.qualityMix >= 1920 ? 8000000 : 4000000});
      rec.ondataavailable = e => {
        if (!e.data.size) return;
        bytes += e.data.size;
        if (bytes > 350 * 1048576) controller.abort(new Error('Output exceeds 350 MB. Try a shorter sequence.'));
        else chunks.push(e.data);
      };
      rec.onerror = e => controller.abort(e.error || new Error('Recording failed.'));
      const end = new Promise(resolve => { rec.onstop = resolve; });
      let elapsed = 0;
      let wake;
      signal.addEventListener('abort', () => wake?.(), {once:true});
      for (const item of items) {
        signal.throwIfAborted();
        await cue(video,item,signal);
        draw(video,settings);
        if (rec.state === 'inactive') rec.start(1000); else rec.resume();
        await Promise.all([video.play(),music && song.play()]);
        let last = -1, changed = performance.now();
        while (video.currentTime < item.end && !video.ended) {
          signal.throwIfAborted();
          if (video.error || video.paused) throw new Error('Playback stopped. Try a different source.');
          if (video.currentTime !== last) {
            draw(video,settings); last = video.currentTime; changed = performance.now();
            report(elapsed + last - item.start);
          }
          if (performance.now() - changed > 15000) throw new Error('Playback stalled.');
          await new Promise(resolve => { wake = resolve; requestAnimationFrame(resolve); });
        }
        rec.pause(); song.pause(); video.pause();
        elapsed += item.end - item.start;
      }
      rec.stop(); await end;
      signal.throwIfAborted();
      if (!bytes) throw new Error('Encoder returned an empty file.');
      return new Blob(chunks, {type:chunks[0].type || rec.mimeType});
    } finally {
      if (rec && rec.state !== 'inactive') rec.stop();
      for (const media of [video,song]) { media.pause(); media.removeAttribute('src'); media.load(); }
      if (songURL) URL.revokeObjectURL(songURL);
      stream.getTracks().forEach(t => t.stop());
      await audio.close();
    }
  }
  function init(source) {
    waveform(source);
    const dialog = $('montage'), canvas = $('mixPreview'), save = $('saveMix');
    const video = document.createElement('video'), draw = compositor(canvas);
    const review = $('reviewMix');
    function hideReview() {
      review.pause(); review.hidden = true; canvas.hidden = false;
    }
    const items = [], status = text => $('mixStatus').textContent = text;
    let index = 0, preview, rendering;
    const options = () => Object.fromEntries(Array.from($('mixSettings').querySelectorAll('input:not([type=file]), select'),
      el => [el.id, el.value]));
    function invalidate() {
      if (save.href) {
        hideReview(); review.removeAttribute('src'); review.load();
        URL.revokeObjectURL(save.href);
      }
      save.removeAttribute('href'); save.hidden = true; status('');
    }
    function resize(settings) {
      const [width,height] = dimensions(source.width, source.height, +settings.qualityMix);
      if (canvas.width !== width || canvas.height !== height) { canvas.width = width; canvas.height = height; }
    }
    async function show() {
      preview?.abort();
      if (!dialog.open || rendering) return;
      const item = items[index];
      if (!item) { canvas.width = canvas.width; return; }
      preview = new AbortController();
      const {signal} = preview;
      try {
        await cue(video,item,signal);
        signal.throwIfAborted();
        const settings = options(); resize(settings); draw(video,settings);
      } catch (err) { if (!signal.aborted) status(err.message); }
    }
    function list() {
      const rows = $('mixList');
      rows.replaceChildren();
      items.forEach((item,i) => {
        const li = document.createElement('li');
        li.classList.toggle('active',index === i);
        function button(title, action, disabled = false) {
          const b = document.createElement('button');
          b.className = 'btn'; b.textContent = title; b.disabled = disabled;
          b.onclick = action; li.append(b);
        }
        button((i+1)+'. '+item.label+' · '+item.start.toFixed(1)+'–'+item.end.toFixed(1)+' s',
          () => { hideReview(); index = i; list(); });
        function move(to) {
          items.splice(to,0,items.splice(i,1)[0]); index = to; invalidate(); list();
        }
        button('↑', () => move(i-1), i===0);
        button('↓', () => move(i+1), i===items.length-1);
        button('Remove', () => {
          if (item.url !== source.url) URL.revokeObjectURL(item.url);
          items.splice(i,1); index = Math.max(0,Math.min(index,items.length-1)); invalidate(); list();
        });
        rows.append(li);
      });
      $('montageBtn').textContent = items.length ? 'Montage · '+items.length : 'Montage';
      const length = seconds(items);
      $('mixTime').textContent = length.toFixed(1)+' s';
      $('renderMix').disabled = !items.length || !format() || length > 600;
      if (length > 600) status('Limit 10 minutes per render.');
      if (!format()) status('This browser has no compatible video recorder.');
      show();
    }
    function add(item) {
      index = items.push(item)-1; invalidate(); list();
    }
    function addCurrent() { add({url:source.url, label:'Range', ...source.selection()}); }
    $('addRange').disabled = $('montageBtn').disabled = false;
    $('addRange').onclick = $('addMix').onclick = addCurrent;
    $('montageBtn').onclick = () => {
      source.pause(); dialog.showModal();
      if (!items.length) addCurrent(); else list();
    };
    $('closeMix').onclick = () => dialog.close();
    dialog.addEventListener('cancel',e => { if (rendering) { e.preventDefault(); rendering.abort(); } });
    dialog.onclose = () => { review.pause(); preview?.abort(); video.removeAttribute('src'); video.load(); };
    $('importMix').onclick = () => $('localMix').click();
    $('localMix').onchange = async e => {
      const file = e.target.files[0]; e.target.value = '';
      if (!file) return;
      if (!['video/mp4','video/webm'].includes(file.type)) return status('Choose an MP4 or WebM file.');
      const probe = document.createElement('video'), url = URL.createObjectURL(file);
      try {
        probe.src = url;
        await until(probe, 'loadeddata', new AbortController().signal);
        if (!probe.videoWidth || !Number.isFinite(probe.duration) || probe.duration <= 0) throw new Error('Cannot read video duration.');
        if (rendering) throw new Error('Wait for rendering to finish.');
        add({url,label:'Local video',start:0,end:probe.duration});
      } catch (err) { URL.revokeObjectURL(url); status(err.message); }
      finally { probe.removeAttribute('src'); probe.load(); }
    };
    $('mixSettings').oninput = () => {
      $('region').hidden = $('mask').value === 'off';
      invalidate(); show();
    };
    $('clearMusic').onclick = () => { $('music').value = ''; invalidate(); };
    $('stopMix').onclick = () => rendering?.abort();
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) rendering?.abort(new Error('Render interrupted. Keep this tab visible and retry.'));
    });
    $('renderMix').onclick = async () => {
      if (rendering || !items.length) return;
      invalidate(); preview?.abort();
      rendering = new AbortController();
      function lock(on) {
        for (const key of ['mixSettings','mixList']) $(key).inert = on;
        for (const key of ['renderMix','addMix','importMix','closeMix']) $(key).disabled = on;
        $('stopMix').hidden = !on;
      }
      lock(true); status('Preparing…');
      try {
        const settings = options(); resize(settings);
        const duration = seconds(items);
        let percent = -1;
        const result = await record(items,canvas,draw,settings,$('music').files[0],rendering,elapsed => {
          const p = Math.min(99, Math.floor(100*elapsed/duration));
          if (p !== percent) { percent = p; status('Rendering '+p+'%'); }
        });
        const ext = result.type.startsWith('video/mp4') ? 'mp4' : 'webm';
        save.href = URL.createObjectURL(result);
        review.src = save.href;
        canvas.hidden = true; review.hidden = false;
        save.download = 'Reel-Montage.'+ext;
        save.textContent = 'Download '+ext.toUpperCase();
        save.hidden = false; status((result.size/1e6).toFixed(2)+' MB · Ready');
      } catch (err) { status(err.name === 'AbortError' ? 'Cancelled' : err.message); }
      finally { lock(false); rendering = null; show(); }
    };
  }
  return {init,dimensions,region,peaks,seconds,compositor};
})();
