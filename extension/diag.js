// Reel Catcher — diagnostics page: totals per site (background.js addDiag) and the last 20 attempts (debug log)
const $ = id => document.getElementById(id);
const METHODS = {
  player: ['Player (instant)', '#16a34a'], grab: ['File download', '#2563eb'], file: ['File download (page)', '#3b82f6'],
  dash: ['DASH download', '#0891b2'], playlist: ['HLS download', '#7c3aed'], reddit: ['Reddit files', '#ea580c'],
  'redgifs-api': ['RedGifs', '#db2777'], 'redgifs-site-api': ['RedGifs', '#db2777'], 'player-fill': ['Player-fill (loaded the rest)', '#ca8a04'],
  record: ['Recording', '#dc2626'], picture: ['Picture / GIF', '#64748b'], other: ['Other', '#94a3b8']
};
const label = m => (METHODS[m] || [m])[0], color = m => (METHODS[m] || [0, '#94a3b8'])[1];
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; };
const ago = t => { const s = (Date.now() - t) / 1000; return s < 90 ? 'just now' : s < 5400 ? Math.round(s / 60) + ' min ago' : s < 129600 ? Math.round(s / 3600) + ' h ago' : Math.round(s / 86400) + ' d ago'; };
const secs = ms => (ms / 1000).toFixed(ms < 10000 ? 1 : 0) + ' s';

async function render() {
  const { diag = {}, dbg = [] } = await chrome.storage.local.get({ diag: {}, dbg: [] });
  const rows = Object.entries(diag).sort((a, b) => b[1].n - a[1].n);
  // tiles
  const T = rows.reduce((a, [, d]) => { a.n += d.n; a.ok += d.ok; a.ms += d.ms; for (const k in d.wins) a.w[k] = (a.w[k] || 0) + d.wins[k]; return a; }, { n: 0, ok: 0, ms: 0, w: {} });
  const fast = ['player', 'grab', 'file', 'dash', 'playlist', 'reddit', 'redgifs-api', 'redgifs-site-api', 'picture'].reduce((a, k) => a + (T.w[k] || 0), 0);
  $('tiles').replaceChildren(...[
    [T.n, 'copies'], [T.n ? Math.round(T.ok / T.n * 100) + '%' : '–', 'succeeded'],
    [T.ok ? Math.round(fast / T.ok * 100) + '%' : '–', 'instant or direct download'],
    [T.w.record || 0, 'needed recording'], [T.ok ? secs(T.ms / T.ok) : '–', 'average time']
  ].map(([v, l]) => { const t = el('div', 'tile'); t.append(el('b', '', String(v)), el('span', '', l)); return t; }));
  // sites
  if (!rows.length) $('sites').replaceChildren(el('div', 'empty', 'No copies yet — totals appear here after your first copy.'));
  else {
    const tb = el('table'), hd = el('tr');
    ['Site', 'Copies', 'Success', 'Avg time', 'What did the work', 'Errors', 'Last'].forEach(h => hd.append(el('th', '', h)));
    tb.append(hd);
    for (const [host, d] of rows) {
      const tr = el('tr'), pct = d.n ? Math.round(d.ok / d.n * 100) : 0;
      tr.append(el('td', '', host), el('td', 'num', String(d.n)));
      tr.append(el('td', 'num ' + (pct >= 90 ? 'good' : pct >= 60 ? 'mid' : 'bad'), pct + '%'));
      tr.append(el('td', 'num', d.ok ? secs(d.ms / d.ok) : '–'));
      const wc = el('td'), bar = el('div', 'bar'), tot = Object.values(d.wins).reduce((a, b) => a + b, 0) || 1;
      const ws = Object.entries(d.wins).sort((a, b) => b[1] - a[1]);
      ws.forEach(([m, n]) => { const i = el('i'); i.style.width = (n / tot * 100) + '%'; i.style.background = color(m); i.title = label(m) + ': ' + n; bar.append(i); });
      wc.append(el('div', '', ws.map(([m, n]) => label(m) + ' ' + n).join(' · ') || '–'), bar);
      const fc = el('td'), ch = el('div', 'chips');
      Object.entries(d.fails).sort((a, b) => b[1] - a[1]).slice(0, 5).forEach(([m, n]) => ch.append(el('span', 'chip', label(m) + ' ×' + n)));
      fc.append(ch); if (d.lastErr) fc.append(el('div', 'err', 'Last error: ' + d.lastErr));
      if (!ch.children.length && !d.lastErr) fc.textContent = '–';
      tr.append(wc, fc, el('td', '', ago(d.last)));
      tb.append(tr);
    }
    $('sites').replaceChildren(tb);
    const used = new Set(rows.flatMap(([, d]) => Object.keys(d.wins)));
    $('legend').replaceChildren(...[...used].map(m => { const s = el('span'); const i = el('i'); i.style.background = color(m); s.append(i, document.createTextNode(label(m))); return s; }));
  }
  // recent
  if (!dbg.length) $('recent').replaceChildren(el('div', 'empty', 'Nothing yet.'));
  else {
    const tb = el('table'), hd = el('tr');
    ['When', 'Site', 'Steps', 'Result', 'Time'].forEach(h => hd.append(el('th', '', h)));
    tb.append(hd);
    for (const e of dbg) {
      const tr = el('tr');
      tr.append(el('td', '', ago(new Date(e.at).getTime())), el('td', '', e.host || ''));
      const st = el('td', 'step'); st.textContent = (e.steps || []).map(s => (s.ok ? '✓' : '✗') + s.name).join('  ') || '–';
      tr.append(st);
      const ok = !!e.result;
      tr.append(el('td', ok ? 'good' : 'bad', ok ? (e.result.info || 'ok') : (e.fallback ? 'failed → recorded instead' : (e.error || 'failed'))));
      tr.append(el('td', 'num', e.ms ? secs(e.ms) : ''));
      tb.append(tr);
    }
    $('recent').replaceChildren(tb);
  }
}
$('reset').onclick = async () => { if (confirm('Reset the totals? (The last 20 attempts stay.)')) { await chrome.storage.local.set({ diag: {} }); render(); } };
chrome.storage.onChanged.addListener((ch, area) => { if (area === 'local' && (ch.diag || ch.dbg)) render(); });
render();
