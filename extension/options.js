// Reel Catcher — the full settings page (the popup keeps only a few quick ones)
(() => {
  const $ = id => document.getElementById(id);
  const DEF = self.VCP_DEFAULTS;
  const send = m => chrome.runtime.sendMessage(m).catch(() => null);
  let S = Object.assign({}, DEF), snackT = 0;
  const snack = t => { $('snack').textContent = t; $('snack').style.display = 'block'; clearTimeout(snackT); snackT = setTimeout(() => { $('snack').style.display = 'none'; }, 3500); };

  // ---- what each setting may hold (used by the page and by "Load settings from a file") ----
  const cleanHost = h => String(h || '').trim().toLowerCase().replace(/^[a-z]+:\/\//, '').replace(/[/:?#].*$/, '').replace(/^\*\./, '').replace(/^www\./, '');
  const HOST = /^[a-z0-9-]+(\.[a-z0-9-]+)+$/;
  const hostList = v => [...new Set(String(v || '').split(/[\s,]+/).map(cleanHost).filter(h => HOST.test(h)))].slice(0, 300).join('\n');
  function fitList(v) {
    const good = [], bad = [];
    for (const l of String(v || '').split(/[\n;]+/).map(x => x.trim()).filter(Boolean)) {
      const m = l.match(/^(\S+)\s+(\d+(?:[.,]\d+)?)\s*(?:mb)?$/i), h = m && cleanHost(m[1]);
      if (m && HOST.test(h) && parseFloat(m[2].replace(',', '.')) >= 1) good.push(h + ' ' + m[2].replace(',', '.')); else bad.push(l);
    }
    return { text: good.slice(0, 100).join('\n'), bad };
  }
  const oneOf = list => v => list.includes(v) ? v : undefined;
  const numOf = list => v => list.includes(+v) ? +v : undefined;
  const bool = v => typeof v === 'boolean' ? v : undefined;
  const F = self.RCFormats;
  const range = (a, b, step = 1) => v => v !== '' && v !== null && typeof v !== 'boolean' && isFinite(+v) && +v >= a && +v <= b ? Math.round(+v / step) * step : undefined;
  const ruleList = ok => v => typeof v !== 'string' ? undefined : [...new Map(v.split(/[\n;]+/).map(l => l.trim().match(/^(\S+)\s+(\S+)$/)).filter(m => m && HOST.test(cleanHost(m[1])) && ok.includes(m[2].toLowerCase())).map(m => [cleanHost(m[1]), m[2].toLowerCase()]))].slice(0, 200).map(x => x.join(' ')).join('\n');
  const ACTIONS = { 'capture-gif': 'Save as GIF', 'capture-mp4': 'Save as MP4', 'capture-both': 'Save both formats', 'paste-gif': 'Paste as GIF', 'paste-mp4': 'Paste as MP4', menu: 'Open the format menu', picker: 'Open the clip picker' };
  const KEY = /^Alt\+(Shift\+)?([A-Z0-9]|F\d{1,2}|Comma|Period|Slash|Semicolon|Quote|BracketLeft|BracketRight|Backquote|Minus|Equal)$/;
  const keyMap = v => { if (!v || typeof v !== 'object' || Array.isArray(v)) return; const o = {}, used = new Set(); for (const a in ACTIONS) if (typeof v[a] === 'string' && KEY.test(v[a]) && !used.has(v[a])) { o[a] = v[a]; used.add(v[a]); } return o; };
  const SCHEMA = {
    ctrlStyle: { el: 'ctrlStyle', fix: oneOf(['dual', 'compact', 'adaptive', 'classic']) },
    btnOpacity: { el: 'btnOpacity', fix: range(30, 100) },
    btnAvoid: { el: 'btnAvoid', fix: bool },
    btnSites: { fix: v => { if (!v || typeof v !== 'object' || Array.isArray(v)) return; const o = {}; for (const h of Object.keys(v).slice(0, 300)) { const p = v[h]; if (HOST.test(h) && p && isFinite(p.fx) && isFinite(p.fy)) o[h] = { fx: Math.min(.98, Math.max(0, +p.fx)), fy: Math.min(.98, Math.max(0, +p.fy)) }; } return o; } },
    hoverPreview: { el: 'hoverPreview', fix: bool },
    defForm: { el: 'defForm', fix: oneOf(F.CAPTURE_FORMS) },
    siteForms: { el: 'siteForms', fix: ruleList(F.CAPTURE_FORMS) },
    keepSource: { el: 'keepSource', fix: bool },
    keepSourceMB: { el: 'keepSourceMB', fix: range(5, 500) },
    gifPreset: { el: 'gifPreset', fix: oneOf(['', ...Object.keys(F.PRESETS)]) },
    gifTargetMB: { el: 'gifTargetMB', fix: range(.5, 100, .1) },
    gifLoop: { el: 'gifLoop', fix: range(0, 1000) },
    gifCustom: { fix: v => { if (!v || typeof v !== 'object') return; const r = F.gifRecipe('custom', v); return { side: r.side, fps: r.fps, colors: r.colors, grade: r.grade, dither: r.dither === undefined ? true : r.dither }; } },   // true = chosen from the clip
    pasteForm: { el: 'pasteForm', fix: oneOf(F.PASTE_FORMS) },
    pasteForms: { fix: ruleList(F.PASTE_FORMS) },
    pasteConfirm: { el: 'pasteConfirm', fix: bool },
    trashKeep: { el: 'trashKeep', fix: numOf([0, 60, 1440, 4320, 10080]) },
    convHistory: { el: 'convHistory', fix: bool },
    workMode: { el: 'workMode', fix: oneOf(['eco', 'balanced', 'performance']) },
    dlGlobal: { el: 'dlGlobal', fix: range(1, 8) },
    dlHost: { el: 'dlHost', fix: range(1, 6) },
    dlRetries: { el: 'dlRetries', fix: range(0, 8) },
    formKeys: { fix: keyMap },
    dockEnabled: { el: 'dockEnabled', fix: bool },
    smartQuality: { el: 'smartQuality', fix: oneOf(['balanced', 'detail', 'compact']) },
    smartRepair: { el: 'smartRepair', fix: bool },
    smartPaste: { el: 'smartPaste', fix: bool },
    smartPrep: { el: 'smartPrep', fix: bool },
    smartMB: { el: 'smartMB', fix: v => /^\d{1,2}(?:\.\d{1,2})?$/.test(String(v)) && +v >= 1 && +v <= 24.99 ? +v : undefined },
    theme: { el: 'theme', fix: oneOf([...$('theme').options].map(o => o.value)) },
    accent: { el: 'accent', fix: v => typeof v === 'string' && (!v || /^#[\da-f]{6}$/i.test(v)) ? v : undefined },
    ttlMin: { el: 'ttl', fix: numOf([5, 15, 30, 60, 120, 360, 720, 1440, 2880, 4320]), bg: true },
    slots: { el: 'slots', fix: numOf([5, 10, 15, 20]), bg: true },
    actionOpens: { el: 'actionOpens', fix: oneOf(['popup', 'panel']), bg: true },
    afterPaste: { el: 'afterPaste', fix: oneOf(['keep', '10', '60', 'now']), also: v => ({ oneShot: v === 'now' }) },
    onFail: { el: 'onFail', fix: oneOf(['ask', 'short', 'record']) },
    recMax: { el: 'recMax', fix: numOf([30, 60, 120, 180, 300]) },
    preferSpeed: { el: 'preferSpeed', fix: bool },
    workerCap: { el: 'workerHook', fix: bool, bg: true },            // (2.12.4: new name, off by default — was workerHook)
    gifFmt: { el: 'gifFmt', fix: oneOf(['gif', 'mp4']) },
    gifQ: { el: 'gifQ', fix: oneOf(['std', 'high', 'max']) },
    tgMode: { el: 'tgMode', fix: bool },
    tgFit: { el: 'tgFit', fix: bool },
    rgLinkQ: { el: 'rgLinkQ', fix: oneOf(['sd', 'hd']) },
    hookOff: { el: 'hookOff', fix: v => typeof v === 'string' ? hostList(v) : undefined, bg: true },
    fitRules: { el: 'fitRules', fix: v => typeof v === 'string' ? fitList(v).text : undefined },
    btnPos: { el: 'btnPos', fix: oneOf(['tl', 'tr', 'tc', 'bl', 'br', 'c', 'custom']) },
    downloadPattern: { fix: v => typeof v === 'string' && v.trim() && v.length <= 200 ? v.trim() : undefined },
    collections: { own: true, fix: v => Array.isArray(v) ? [...new Set(v.filter(x => typeof x === 'string').map(x => x.trim().slice(0, 48)).filter(Boolean))].slice(0, 200) : undefined },
    btnCustom: { fix: v => v === null ? null : v && isFinite(v.fx) && isFinite(v.fy) ? { fx: Math.min(.98, Math.max(0, +v.fx)), fy: Math.min(.98, Math.max(0, +v.fy)) } : undefined },
    btnShow: { el: 'btnShow', fix: oneOf(['hover', 'alt', 'never']), also: v => ({ btnHide: v === 'never' }) },
    warnResend: { el: 'warnResend', fix: bool },
    notifyDone: { el: 'notifyDone', fix: bool },
    privacy: { el: 'privacy', fix: bool },
    noMeta: { el: 'noMeta', fix: bool },
    wipeOnClose: { el: 'wipeClose', fix: bool },
    updateUrl: { el: 'updateUrl', fix: v => typeof v === 'string' && (!v || /^https:\/\/\S+$/i.test(v)) ? v.slice(0, 500) : undefined, bg: true }
  };
  // older versions kept two of these as switches
  const shown = k => k === 'afterPaste' ? (['keep', 'now', '10', '60'].includes(S.afterPaste) ? S.afterPaste : (S.oneShot ? 'now' : 'keep'))
    : k === 'btnShow' ? (['hover', 'alt', 'never'].includes(S.btnShow) ? S.btnShow : (S.btnHide ? 'never' : 'hover'))
    : k === 'tgFit' ? S.tgFit !== false : k === 'workerCap' ? S.workerCap === true
    : k === 'warnResend' ? S.warnResend !== false : k === 'notifyDone' ? S.notifyDone !== false : S[k];

  function paint() {
    for (const [k, d] of Object.entries(SCHEMA)) {
      if (!d.el) continue;
      const el = $(d.el), v = shown(k);
      if (el.type === 'checkbox') el.checked = !!v;
      else if (k === 'accent') el.value = v || getComputedStyle(document.documentElement).getPropertyValue('--accent').trim() || '#8b7cff';
      else el.value = v ?? '';
    }
    $('smartMB').disabled = !S.smartPaste;
    $('smartPrep').disabled = !!S.noMeta;
    $('clearAccent').disabled = !S.accent;
    $('gifFmt').disabled = !!S.tgMode;
    $('gifQ').disabled = !!S.tgMode || S.gifFmt === 'mp4';
    $('recMax').disabled = shown('onFail') !== 'short';
    const preset = F.PRESETS[S.gifPreset], r = F.recipeOf(S);
    const older = $('gifPreset').options?.[0]; if (older) older.textContent = F.olderName(S); $('gifPreset').disabled = !!S.tgMode; $('gifQ').disabled = $('gifQ').disabled || !!S.gifPreset;
    $('gifTargetMB').disabled = S.gifPreset !== 'target' || !!S.tgMode; for (const id of ['cgSide','cgFps','cgColors','cgDither','cgGrade']) $(id).disabled = S.gifPreset !== 'custom' || !!S.tgMode; $('keepSourceMB').disabled = !S.keepSource;
    $('presetInfo').textContent = (S.tgMode ? '“Optimize for Telegram” is on. ' : preset ? preset.note + ' ' : '') + 'Up to ' + r.side + ' wide · ' + r.fps + ' fps · up to ' + r.colors + ' colours · under ' + F.size(r.maxBytes) + '. Never enlarged or made smoother than the source.';
    const g = F.gifRecipe('custom', S.gifCustom || {}); $('cgSide').value = g.side; $('cgFps').value = g.fps; $('cgColors').value = g.colors; $('cgDither').value = g.dither === undefined ? '' : Math.round(g.dither * 100); $('cgGrade').value = g.grade;
    const n = Object.keys(S.btnSites || {}).length; $('siteCount').textContent = n ? 'Remembered for ' + n + (n === 1 ? ' site.' : ' sites.') : 'Each site remembers its own place.'; $('resetSites').disabled = !n;
    paintSites(); paintKeys();
  }
  // ---- paste rules per site: the format and the size limit on one line ----
  const KNOWN = { 'facebook.com': 'Facebook', 'messenger.com': 'Messenger', 'telegram.org': 'Telegram', 'discord.com': 'Discord', 'whatsapp.com': 'WhatsApp' };
  const rules = (text, num) => new Map(String(text || '').split(/[\n;]+/).map(l => l.trim().match(/^(\S+)\s+(\S+)/)).filter(Boolean).map(m => [cleanHost(m[1]), num ? parseFloat(m[2].replace(',', '.')) : m[2].toLowerCase()]));
  const added = new Set();
  function paintSites() {
    const forms = rules(S.pasteForms), limits = rules(S.fitRules, true), hosts = [...new Set([...Object.keys(KNOWN), ...forms.keys(), ...limits.keys(), ...added])];
    const at = document.activeElement?.dataset?.at;
    $('sites').textContent = '';
    for (const h of hosts) {
      const row = document.createElement('div'), name = document.createElement('span'), pick = document.createElement('select'), mb = document.createElement('input'), unit = document.createElement('span');
      name.textContent = KNOWN[h] ? KNOWN[h] + ' · ' + h : h; name.title = h; unit.textContent = 'MB';
      for (const [v, n] of [['', 'As above'], ['original', 'The chosen file'], ['mp4', 'MP4'], ['muted', 'MP4 without sound'], ['loop', 'Silent MP4 loop'], ['gif', 'Animated GIF']]) { const o = document.createElement('option'); o.value = v; o.textContent = n; pick.append(o); }
      pick.value = forms.get(h) || ''; pick.ariaLabel = 'Format for ' + h; pick.dataset.at = h + '/f'; mb.type = 'number'; mb.min = 1; mb.step = .1; mb.placeholder = 'no limit'; mb.value = limits.get(h) || ''; mb.ariaLabel = 'Size limit for ' + h + ' in MB'; mb.dataset.at = h + '/m';
      pick.onchange = () => { const m = rules(S.pasteForms); pick.value ? m.set(h, pick.value) : m.delete(h); saveAll({ pasteForms: [...m].map(x => x.join(' ')).join('\n') }); };
      mb.onchange = () => { if (mb.value !== '' && !(+mb.value >= 1)) { snack('Use 1 MB or more, or leave it empty.'); return paint(); } const m = rules(S.fitRules, true); mb.value ? m.set(h, +mb.value) : m.delete(h); saveAll({ fitRules: [...m].map(x => x.join(' ')).join('\n') }); };
      row.append(name, pick, mb, unit); $('sites').append(row);
    }
    if (at) $('sites').querySelector('[data-at="' + CSS.escape(at) + '"]')?.focus();
  }
  $('siteAdd').onclick = () => { const h = cleanHost($('siteNew').value); if (!HOST.test(h)) return snack('Write a site like chat.example.com'); added.add(h); $('siteNew').value = ''; paintSites(); };

  // ---- keys inside pages ----
  let waiting = '';
  const taken = async (combo, action) => {          // what this key does now
    for (const c of await chrome.commands.getAll().catch(() => [])) if (c.shortcut && c.shortcut.replace(/\s/g, '') === combo) return { by: c.description || c.name, browser: true };
    for (const a in S.formKeys || {}) if (a !== action && S.formKeys[a] === combo) return { by: ACTIONS[a], own: a };
    const fixed = { 'Alt+G': 'Open the clip picker', 'Alt+Shift+C': 'Copy and send to the last chat', 'Alt+C': 'Copy the video you point at', 'Alt+V': 'Paste', 'Alt+Shift+V': 'Drop into the page' }[combo];
    return fixed ? { by: fixed } : null;
  };
  async function setKey(action, combo) {
    const next = Object.assign({}, S.formKeys);
    if (!combo) delete next[action];
    else {
      if (!KEY.test(combo)) return snack('Use Alt, or Alt+Shift, with a letter, number or sign.');
      const t = await taken(combo, action);
      if (t?.browser) return snack(combo + ' is handled by your browser for “' + t.by + '”. Free it on the browser shortcuts page first.');
      if (t && !confirm(combo + ' now does this: “' + t.by + '”. Use it for “' + ACTIONS[action] + '” instead?' + (combo === 'Alt+G' ? ' You can give the clip picker another key below.' : ''))) return;
      if (t?.own) delete next[t.own];
      next[action] = combo;
    }
    await saveAll({ formKeys: next }, true); snack(combo ? combo + ': ' + ACTIONS[action] : 'Key removed');
  }
  function paintKeys() {
    const box = $('formKeys'); box.textContent = '';
    for (const a in ACTIONS) {
      const name = document.createElement('span'), b = document.createElement('button'), own = (S.formKeys || {})[a];
      name.textContent = ACTIONS[a]; b.textContent = waiting === a ? 'Press a key…' : own || (a === 'picker' ? 'Alt+G' : 'Set a key'); b.className = waiting === a ? 'wait' : ''; b.ariaLabel = ACTIONS[a] + ': ' + b.textContent;
      b.onclick = () => { waiting = waiting === a ? '' : a; paintKeys(); box.querySelector('.wait')?.focus(); };
      b.onkeydown = e => {
        if (waiting !== a || e.key === 'Tab') return; if (['Alt', 'Shift', 'Control', 'Meta'].includes(e.key)) { e.preventDefault(); return; }
        e.preventDefault(); e.stopPropagation(); waiting = '';
        const combo = e.key === 'Escape' ? null : e.key === 'Backspace' || e.key === 'Delete' ? '' : (e.ctrlKey || e.metaKey ? 'Ctrl+' : '') + (e.altKey ? 'Alt+' : '') + (e.shiftKey ? 'Shift+' : '') + e.code.replace(/^(Key|Digit)/, '');
        paintKeys(); if (combo !== null) setKey(a, combo);
      };
      box.append(name, b);
    }
    if (!(S.formKeys || {})['capture-gif']) {
      const b = document.createElement('button'); b.textContent = 'Use Alt+M for Save as GIF'; b.onclick = () => setKey('capture-gif', 'Alt+M'); box.append(document.createElement('span'), b);
    }
  }
  for (const id of ['cgSide', 'cgFps', 'cgColors', 'cgDither', 'cgGrade']) $(id).addEventListener('change', () => saveAll({ gifCustom: { side: $('cgSide').value, fps: $('cgFps').value, colors: $('cgColors').value, dither: $('cgDither').value === '' ? true : $('cgDither').value / 100, grade: $('cgGrade').value } }));
  $('resetSites').onclick = () => saveAll({ btnSites: {} });
  $('openManager').onclick = () => chrome.tabs.create({ url: chrome.runtime.getURL('manager.html') });
  const cores = (globalThis.navigator || {}).hardwareConcurrency || 0; $('lanes').textContent = cores ? 'This device has ' + cores + ' processor threads.' : '';

  // save some settings; the background is told about the ones it acts on (timers, slots, page helper, version checks)
  async function saveAll(vals, quiet) {
    const out = {}, bg = {};
    for (const [k, v] of Object.entries(vals)) {
      if (!Object.hasOwn(SCHEMA, k)) continue;
      const d = SCHEMA[k];
      const f = d.fix(v); if (f === undefined) continue;
      out[k] = f; if (d.also) Object.assign(out, d.also(f));
      if (d.bg) bg[k] = f;
    }
    if (!Object.keys(out).length) return 0;
    const clearDomains = out.smartPrep === false || out.noMeta === true;
    await chrome.storage.local.set(clearDomains ? { ...out, pasteHosts: {} } : out);
    Object.assign(S, out);
    if (Object.keys(bg).length) await send(Object.assign({ type: 'settingsChanged' }, bg));
    paint();
    if (!quiet) snack('Saved');
    return Object.keys(out).length;
  }

  for (const [k, d] of Object.entries(SCHEMA)) {
    if (!d.el) continue;
    const el = $(d.el);
    el.addEventListener('change', async () => {
      let v = el.type === 'checkbox' ? el.checked : el.value;
      if (k === 'smartMB' && d.fix(v) === undefined) {
        snack('Choose 1–24.99 MB with up to two decimal places.');
        paint();
        return;
      }
      if (el.type === 'number' && d.fix(v) === undefined) { snack('Choose a number from ' + el.min + ' to ' + el.max + '.'); paint(); return; }
      if (k === 'siteForms') {
        const good = d.fix(v), bad = v.split(/[\n;]+/).filter(l => l.trim() && !d.fix(l)); await saveAll({ siteForms: good }, true);
        return snack(bad.length ? 'Not understood (write it like "x.com gif"): ' + bad.join(' · ') : 'Saved');
      }
      if (k === 'updateUrl') {
        v = v.trim();
        if (v && !/^https:\/\/\S+$/i.test(v)) { snack('The address must start with https://'); paint(); return; }
      }
      if (k === 'fitRules') {
        const f = fitList(v);
        await saveAll({ fitRules: f.text }, true);
        return snack(f.bad.length ? 'Not understood (write it like "discord.com 10"): ' + f.bad.join(' · ') : 'Size limits saved');
      }
      await saveAll({ [k]: v }, true);
      snack(k === 'hookOff' || k === 'workerCap' ? 'Saved — reload open tabs of those sites' : k === 'updateUrl' && !v ? 'Version checks are off' : 'Saved');
      if (k === 'updateUrl' && v) $('updNow').click();
    });
  }

  async function showEncoderSupport() {
    let supported = false;
    try {
      const result = await VideoEncoder.isConfigSupported({
        codec: 'avc1.42001f', width: 1280, height: 720, bitrate: 2000000,
        framerate: 30, hardwareAcceleration: 'prefer-hardware'
      });
      supported = result.supported;
    } catch {} // WebCodecs is optional.
    $('hardware').textContent = supported ? 'Hardware preference supported' : 'Hardware unconfirmed';
  }
  showEncoderSupport();

  $('clearAccent').onclick = () => saveAll({ accent: '' });
  $('version').textContent = 'Version ' + chrome.runtime.getManifest().version;
  const links = [...document.querySelectorAll('nav a')];
  const sections = [...document.querySelectorAll('[data-sec]')];
  const search = $('q');
  function filter() {
    const terms = search.value.toLowerCase().trim().split(/\s+/).filter(Boolean);
    const active = links.find(a => a.hash === location.hash) || links[0];
    links.forEach(a => {
      if (!terms.length && a === active) a.setAttribute('aria-current', 'page');
      else a.removeAttribute('aria-current');
    });
    $('heading').textContent = terms.length ? 'Search results' : active.textContent;
    for (const section of sections) {
      const category = links.find(a => a.hash === '#' + section.dataset.sec);
      const prefix = (category.textContent + ' ' + section.querySelector('h2').textContent).toLowerCase();
      for (const row of section.querySelectorAll('.set')) {
        const hay = prefix + ' ' + row.textContent.toLowerCase();
        row.hidden = !terms.every(t => hay.includes(t));
      }
      section.hidden = terms.length ? !section.querySelector('.set:not([hidden])') : category !== active;
    }
    $('none').hidden = sections.some(s => !s.hidden);
    window.scrollTo(0, 0);
  }
  search.addEventListener('input', filter);
  addEventListener('hashchange', () => { search.value = ''; filter(); });
  for (const link of links) link.onclick = () => {
    if (link.hash === location.hash) { search.value = ''; filter(); }
  };
  addEventListener('keydown', e => {
    if ((e.ctrlKey || e.metaKey) && ['k','f'].includes(e.key.toLowerCase())) {
      e.preventDefault(); search.focus(); search.select();
    }
  });
  search.value = new URLSearchParams(location.search).get('q') || '';
  filter();

  // ---- keyboard shortcuts ----
  async function keys() {
    const box = $('keys'); box.textContent = '';
    const row = (k, d, missing) => {
      const a = document.createElement('div'), b = document.createElement('div');
      if (missing === 'optional') { a.textContent = 'no key yet'; a.style.color = 'var(--muted)'; }
      else if (missing) { a.className = 'missing'; a.textContent = 'not set'; } else k.split('+').forEach((p, i) => { if (i) a.append('+'); const kb = document.createElement('kbd'); kb.textContent = p; a.appendChild(kb); });
      b.textContent = d; box.append(a, b);
    };
    try { for (const c of await chrome.commands.getAll()) if (c.name !== '_execute_action') row(c.shortcut || '', c.description || c.name, c.shortcut ? false : /^(open-panel|capture-|paste-gif|paste-mp4)/.test(c.name) ? 'optional' : true); } catch (_) {}
    row((S.formKeys || {}).picker || 'Alt+G', 'Open the clip picker in the page you are on');
    row('Alt+Shift+C', 'Copy the video you point at and send it to the chat you pasted into last');
  }
  $('kbBtn').onclick = () => chrome.tabs.create({ url: 'chrome://extensions/shortcuts' }).catch(() => snack('Open your browser\'s Extensions page → Keyboard shortcuts'));

  // ---- updates ----
  $('updNow').onclick = async () => {
    if (!S.updateUrl) return snack('Enter an address first');
    $('updNow').disabled = true;
    const r = await send({ type: 'checkUpdate' });
    $('updNow').disabled = false;
    snack(!r || !r.ok ? 'Could not check: ' + ((r && r.reason) || 'no answer') : r.newer ? 'Version ' + r.version + ' is out' : 'You have the newest version (' + chrome.runtime.getManifest().version + ')');
  };

  // ---- backup / reset ----
  $('exp').onclick = () => {
    const values = {};
    for (const k of Object.keys(SCHEMA)) values[k] = ['afterPaste', 'btnShow', 'tgFit', 'workerCap', 'warnResend', 'notifyDone'].includes(k) ? shown(k) : S[k];
    const day = new Date().toISOString().slice(0, 10);
    const blob = new Blob([JSON.stringify({ app: 'reel-catcher', settings: 2, version: chrome.runtime.getManifest().version, saved: day, values }, null, 1)], { type: 'application/json' });
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'reel-catcher-settings-' + day + '.json'; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 60000);
    snack('Settings saved to a file');
  };
  $('imp').onclick = () => $('file').click();
  $('file').onchange = async () => {
    const f = $('file').files[0]; $('file').value = '';
    if (!f) return;
    try {
      if (f.size > 200000) throw new Error('that file is too big to be a settings file');
      const j = JSON.parse(await f.text());
      if (!j || j.app !== 'reel-catcher' || !j.values || typeof j.values !== 'object' || Array.isArray(j.values)) throw new Error('this is not a Reel Catcher settings file');
      if (!(j.settings === undefined || j.settings >= 1)) throw new Error('its version number is damaged');
      const vals = {}, changes = [], bad = [], unknown = Object.keys(j.values).filter(k => !Object.hasOwn(SCHEMA, k)).length;
      for (const k of Object.keys(SCHEMA)) {
        if (!Object.hasOwn(j.values, k)) continue;
        let v = SCHEMA[k].fix(j.values[k]); if (v === undefined) { bad.push(k); continue; }
        if (SCHEMA[k].own) v = SCHEMA[k].fix((S[k] || []).concat(v)).sort((a, b) => a.localeCompare(b));       // your collections: restoring adds, it never removes one
        const now = SCHEMA[k].fix(shown(k) ?? DEF[k]);
        if (JSON.stringify(v) !== JSON.stringify(now)) { vals[k] = v; changes.push(k); }
      }
      pending = vals;
      $('impInfo').textContent = (changes.length ? changes.length + (changes.length === 1 ? ' setting' : ' settings') + ' will change. ' : 'Nothing would change. ') +
        'Saved by version ' + String(j.version || '?').slice(0, 20) + (j.saved ? ' on ' + String(j.saved).slice(0, 10) : '') + '.' + (j.settings > 2 ? ' The file is from a newer version, so some of it may be left out.' : '') +
        (bad.length ? ' ' + bad.length + ' not valid and left as they are.' : '') + (unknown ? ' ' + unknown + ' unknown and ignored.' : '');
      $('impList').textContent = '';
      const RISK = { workerCap: v => v === true, updateUrl: v => !!v, smartPrep: v => v === true, dockEnabled: v => v === true }, say = v => typeof v === 'boolean' ? v ? 'on' : 'off' : v === '' || v == null ? 'empty' : typeof v === 'object' ? JSON.stringify(v).slice(0, 160) : String(v).slice(0, 160);
      for (const k of changes) { const d = document.createElement('div'), b = document.createElement('b'); b.textContent = nameOf(k); if (RISK[k]?.(vals[k])) d.className = 'risk'; d.append(b, ' ' + say(shown(k)) + ' → ' + say(vals[k])); $('impList').append(d); }
      $('impGo').disabled = !changes.length; $('impBox').showModal();
    } catch (e) { snack('Could not load: ' + (e instanceof SyntaxError ? 'the file is damaged' : e.message)); }
  };
  let pending = null;
  const nameOf = k => { const id = SCHEMA[k].el, l = id && document.querySelector('label[for="' + id + '"].lab'); return l ? l.textContent : { btnCustom: 'Button position', btnSites: 'Button positions per site', gifCustom: 'Custom GIF', pasteForms: 'Paste format per site', formKeys: 'Keys inside web pages', downloadPattern: 'File name template', collections: 'Collections' }[k] || k; };
  $('impNo').onclick = () => { pending = null; $('impBox').close(); };
  $('impGo').onclick = async () => {
    const vals = pending; pending = null; $('impBox').close(); if (!vals) return;
    const before = {}; for (const k in vals) before[k] = shown(k) ?? DEF[k];
    await chrome.storage.local.set({ settingsUndo: { at: Date.now(), values: before } });   // kept until the next restore
    const n = await saveAll(vals, true); $('undoImp').hidden = false; snack('✓ Settings restored (' + n + ')');
  };
  $('undoImp').onclick = async () => {
    const { settingsUndo } = await chrome.storage.local.get('settingsUndo'); if (!settingsUndo) return;
    await saveAll(settingsUndo.values, true); await chrome.storage.local.remove('settingsUndo'); $('undoImp').hidden = true; snack('Settings are back as they were');
  };
  $('reset').onclick = async () => {
    if (!confirm('Put every setting back to how it was when Reel Catcher was installed? Your clips are not touched.')) return;
    const vals = {};
    for (const k of Object.keys(SCHEMA)) if (!SCHEMA[k].own) vals[k] = k === 'downloadPattern' ? '{title}' : DEF[k];
    vals.afterPaste = 'keep'; vals.btnShow = 'hover';
    await saveAll(vals, true);
    snack('Settings reset');
  };

  chrome.storage.onChanged.addListener((ch, area) => {
    if (area !== 'local') return;
    let hit = false;
    for (const k in ch) if (k in SCHEMA || k === 'oneShot' || k === 'btnHide') { S[k] = ch[k].newValue; hit = true; }
    if (hit && !document.activeElement.matches('textarea,input.txt')) paint();
  });
  (async () => {
    S = await chrome.storage.local.get(Object.assign({}, DEF, { downloadPattern: '{title}', collections: [] }));
    $('undoImp').hidden = !(await chrome.storage.local.get({ settingsUndo: null })).settingsUndo;
    paint();
    await keys();
    if (search.value) filter();
  })();
})();
