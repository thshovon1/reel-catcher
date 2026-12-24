lib.js and proc.js are generated from these sources (Mediabunny 1.62.0 + gifenc 1.0.3, vendored in gifenc/ with frame offsets added).
  lib-content.js -> lib.js   (page side: muxing only, loaded when copying)
  fit-hook.mjs      after bundling, connects proc.js to extension/fit-engine.js (Smart Paste's size fitting)
  engine-hook.mjs   after that, hands parts of the bundle to extension/clip-engine.js and gif-engine.js
  proc-worker.js -> proc.js  (worker used by the offscreen page and the editor: MP4 conversion, GIF making + size estimates,
                              Telegram fitting, fitting to a site's size limit, cutting a part as video, thumbnails,
                              clip studio effects)
To rebuild (from the repository's root folder; versions are pinned in package.json):
  npm install
  npm run build              -> extension/lib.js and extension/proc.js
  npm run check:bundles      (CI: the shipped bundles must be exactly what these sources make)

Tests (plain Node 20+) — playlist and DASH manifest parsing, MP4 merging, the capture helper's memory cap, clip packs:
  npm test
End-to-end tests (Chromium + the extension, real pages, an Instagram-style feed): see tests/e2e/README.txt
  npm run fixtures && npm run test:e2e     (needs ffmpeg, openssl and: npx playwright install chromium)

Coverage (2.12.0): merge.js __vcpSpans gives each fragment's real [start, end] (trun sample durations, else the default
  duration from tfhd / trex); hook.js uses it to decide what is still missing, and merge() to check the pieces join up.
  Only when a stream doesn't say how long its pieces are is the length guessed from the start times (as before).

How the pieces fit (2.6.0):
  boot.js      tiny starter in every frame; loads content.js (+ m3u8.js, mpd.js) the first time the frame is used
  mpd.js       DASH manifests: picks the one belonging to the player (by its setup bytes) and downloads all segments
  hook.js      capture helper (page world); registered by background.js so it can be switched off per site
  hookw.js     runs hook.js's capture core inside the page's Web Workers (players that feed video from a worker)
  key.js       runs first in every frame: takes hook.js's private message port (page can't listen in)
  diag.html    diagnostics page (totals kept by background.js addDiag in storage "diag")
  bridge.html  hidden frame of the extension's origin: clip files move page <-> library as Blobs (one-time pass per use)
  zipstore.js  store-only ZIP reader/writer for clip packs (pack.html)
  offscreen.js hosts proc.js; also measures stored clips (length, picture size) and makes the 8-frame preview strip of the
               Alt+G picker (background.js probeClip, meta.strip; PROBE_V bumps re-measure older clips)
  options.html the full settings page (options.js: one SCHEMA of allowed values, used by the page and by settings import);
               the popup keeps only quick settings
  news.html    "What's new": renders CHANGELOG.txt (news.js); the popup offers it once after each update (storage "newsFor")

Clip studio (2.11.0): core.js cleanFx / fxSource / drawCaption / cutFx. Effects wrap the frame source used by toGif
  and estimateGif (crop = read larger and cut out, speed/boomerang = remapped frame times; backward stretches are
  read forward in 24-frame chunks and handed out reversed). cutFx: at 1× a normal Conversion with crop + a `process`
  hook drawing the caption (sound kept unless muted); with speed/boomerang frames are drawn into a CanvasSource at
  30 fps (no sound). editor.js builds fx (crop as parts of the picture) and sends it with makeGif / cutVideo.

Panel (2.10.0): the side panel is popup.html?panel=1 (manifest side_panel). popup.js PANEL: closeUi() never closes it,
  it follows chrome.tabs.onActivated for "capture on this site". Opened by "⇥ Panel", the toolbar button's right-click
  menu, the "open-panel" command (no default key), or Settings → "The toolbar button opens" (background applyActionOpens).
  Drag-out: thumbnails are draggable; the file is read on pointerover (blobs map) because dragstart can't wait — the drag
  carries the File(s) and a DownloadURL (folders/desktop save it).

Sending (2.9.0): background.js 'pasted' notes per clip sentN / sentLast and sent[] = { k: chatKey(page address), at }
  (an FNV hash of host + path + #part, from the page's own location.href — no chat addresses are stored). The last
  chat pasted into is storage.session lastChat / lastChatPriv ({ tabId, frameId, host }); sendToChatNow() focuses that tab
  and sends it a 'paste' with ids. storage.local basket = ids for "To send". Pages report running copies with 'jobTick'
  (toolbar shows %); 'copyDone' from a page you aren't looking at → chrome.notifications (Settings → Sending).

Private windows (2.7.0): clips copied from an incognito tab carry incog: true. background.js canSee()/isPriv() hide them
  from normal tabs and the popup of a normal window; purgePrivate() deletes them (and their debug entries) when no
  private window is left (windows.onRemoved, browser start, install/update).

Copy order (2.5.2): complete copy already in the player → direct downloads (Instagram/Facebook full files, DASH, HLS)
  → only then the player is made to load the parts it is missing (shown as "player-fill" in the debug report).

Memory and speed (2.5.3): the capture helper keeps pieces as Blobs (off the page's memory; the browser may move them
  to disk) for at most 6 players, and turns them back into bytes only for a copy. WebM is scanned piece by piece.
  H.264 encodes prefer the GPU (core.js hwMode) and fall back to the normal encoder. After a copy, the Telegram /
  size-limit versions for sites you pasted into during the last 7 days are made in the background.

UX (2.5.4): the copy button shows a dot — 🟢 the player holds the whole clip · 🔵 a direct download exists (file, DASH,
  HLS, RedGifs, Reddit) · 🟡 part loaded (with %) · 🔴 nothing captured, it will be recorded. The hook keeps, per
  buffer, the time ranges it has ever held ("seen") for this. While the player is made to load missing parts a cover
  (frozen frame + progress + Cancel) sits over the video. Per site, the method that worked is remembered
  (storage "siteWins"); a site where recording won twice in a row records at once (instant copy retried every 5th time).
