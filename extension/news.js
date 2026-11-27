// Renders CHANGELOG.txt: "Reel Catcher X.Y.Z — title" starts a version, unindented lines are headings,
// "  • " starts a point, deeper-indented lines continue it.
(async () => {
  const mine = chrome.runtime.getManifest().version;
  document.getElementById('you').textContent = 'You have version ' + mine + '.';
  const list = document.getElementById('list');
  let text = '';
  try { text = await (await fetch(chrome.runtime.getURL('CHANGELOG.txt'))).text(); }
  catch (_) { list.innerHTML = '<div class="err">Could not read the list of changes.</div>'; return; }
  const vers = [];
  let v = null, li = null;
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.replace(/\s+$/, '');
    const m = line.match(/^Reel Catcher (\d+(?:\.\d+)+)\s*[—-]\s*(.*)$/);
    if (m) { v = { ver: m[1], title: m[2], parts: [] }; vers.push(v); li = null; continue; }
    if (!v || !line.trim()) { li = null; continue; }
    if (/^\S/.test(line)) { v.parts.push({ h: line.trim(), items: [] }); li = null; continue; }
    const b = line.match(/^\s+•\s*(.*)$/);
    if (!v.parts.length) v.parts.push({ h: '', items: [] });
    const part = v.parts[v.parts.length - 1];
    if (b) { li = b[1]; part.items.push(li); }
    else if (li !== null) part.items[part.items.length - 1] += ' ' + line.trim();
    else part.items.push(line.trim());
  }
  list.textContent = '';
  vers.forEach((x, i) => {
    const d = document.createElement('details');
    if (i < 2 || x.ver === mine) d.open = true;
    const s = document.createElement('summary');
    const a = document.createElement('span'); a.className = 'v'; a.textContent = x.ver;
    const t = document.createElement('span'); t.className = 't'; t.textContent = x.title;
    s.append(a, t);
    if (x.ver === mine) { const p = document.createElement('span'); p.className = 'pill'; p.textContent = 'your version'; s.appendChild(p); }
    const body = document.createElement('div'); body.className = 'body';
    for (const part of x.parts) {
      if (part.h) { const h = document.createElement('h3'); h.textContent = part.h; body.appendChild(h); }
      if (part.items.length) {
        const ul = document.createElement('ul');
        for (const it of part.items) { const l = document.createElement('li'); l.textContent = it; ul.appendChild(l); }
        body.appendChild(ul);
      }
    }
    d.append(s, body);
    list.appendChild(d);
  });
  if (!vers.length) list.innerHTML = '<div class="err">No changes listed.</div>';
})();
