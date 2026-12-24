// Reel Catcher — runs first in every frame (before any page script): takes the private message port that the page
// helper (hook.js) offers, and hides that message from the page. From then on the helper and Reel Catcher talk only
// over that port, so a page can't read what the helper captured or answer in its place.
(() => {
  if (globalThis.__rcKey) return;
  globalThis.__rcKey = true;
  const take = ev => {
    const d = ev.data;
    if (ev.source !== window || !d || d.vcp !== 'rc-port' || !ev.ports || !ev.ports[0]) return;
    ev.stopImmediatePropagation();
    if (globalThis.__rcPort) return;
    const port = ev.ports[0];
    port.start();
    port.postMessage({ vcp: 'hello' });            // the helper stops listening on the page's window
    globalThis.__rcPort = port;
  };
  window.addEventListener('message', take, true);
})();
