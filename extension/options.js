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
  const SCHEMA = {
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
  }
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
    try { for (const c of await chrome.commands.getAll()) if (c.name !== '_execute_action') row(c.shortcut || '', c.description || c.name, c.shortcut ? false : c.name === 'open-panel' ? 'optional' : true); } catch (_) {}
    row('Alt+G', 'Open the clip picker in the page you are on');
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
    const blob = new Blob([JSON.stringify({ app: 'reel-catcher', settings: 1, version: chrome.runtime.getManifest().version, saved: day, values }, null, 1)], { type: 'application/json' });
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
      if (!j || j.app !== 'reel-catcher' || !j.values || typeof j.values !== 'object') throw new Error('this is not a Reel Catcher settings file');
      if ((j.values.workerCap === true || j.values.updateUrl || j.values.smartPrep === true || j.values.dockEnabled === true) &&
          !confirm('This file can enable page worker capture, destination history, the floating dock or automatic network checks. Apply these settings only if you trust its source. Continue?')) return;
      const n = await saveAll(j.values, true);
      snack(n ? '✓ Settings loaded (' + n + ')' : 'Nothing in that file could be used');
    } catch (e) { snack('Could not load: ' + (e instanceof SyntaxError ? 'the file is damaged' : e.message)); }
  };
  $('reset').onclick = async () => {
    if (!confirm('Put every setting back to how it was when Reel Catcher was installed? Your clips are not touched.')) return;
    const vals = {};
    for (const k of Object.keys(SCHEMA)) vals[k] = DEF[k];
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
    S = await chrome.storage.local.get(DEF);
    paint();
    await keys();
    if (search.value) filter();
  })();
})();
