// Shared by all extension pages. No page scripts or network requests.
(() => {
  const root = document.documentElement;
  const light = matchMedia('(prefers-color-scheme: light)');
  const prefs = {theme:'system', accent:''};
  function paint() {
    root.dataset.theme = prefs.theme === 'system' ? (light.matches ? 'frost' : 'velocity') : prefs.theme;
    const color = prefs.accent;
    if (/^#[\da-f]{6}$/i.test(color)) {
      root.style.setProperty('--accent',color);
      const [r,g,b] = color.slice(1).match(/../g).map(x => {
        const n = parseInt(x,16)/255;
        return n <= .04045 ? n/12.92 : ((n+.055)/1.055)**2.4;
      });
      root.style.setProperty('--ink', .2126*r+.7152*g+.0722*b > .179 ? '#000' : '#fff');
    } else {
      root.style.removeProperty('--accent');
      root.style.removeProperty('--ink');
    }
  }
  paint();
  light.addEventListener('change',paint);
  chrome.storage.local.get(prefs).then(values => {Object.assign(prefs,values);paint()});
  chrome.storage.onChanged.addListener((changes,area) => {
    if (area !== 'local' || !(changes.theme || changes.accent)) return;
    if (changes.theme) prefs.theme = changes.theme.newValue || 'system';
    if (changes.accent) prefs.accent = changes.accent.newValue || '';
    paint();
  });
})();
// When the files were replaced without pressing Reload, the browser can keep running the previous background script.
// Pages are always the new ones, so they notice and reload the extension, at most once an hour if it does not help.
if (typeof window !== 'undefined' && chrome.runtime?.getManifest && chrome.runtime.sendMessage) (() => {
  const now = chrome.runtime.getManifest()?.version; if (!now) return;
  const heal = () => chrome.storage.local.get({healed:null}).then(r => {
    if (r.healed && r.healed.v === now && Date.now() - r.healed.at < 3600000) return;
    chrome.storage.local.set({healed:{v:now,at:Date.now()}}).then(() => chrome.runtime.reload());
  }).catch(() => {});
  try { chrome.runtime.sendMessage({type:'version'}, r => {
    const lost = chrome.runtime.lastError?.message || '';
    if (r ? r.v ? r.v !== now : r.reason === 'unknown request' : /port closed before a response/i.test(lost)) heal();
    else if (r && r.v === now) chrome.storage.local.remove?.('healed');
  }); } catch (_) {}
})();
