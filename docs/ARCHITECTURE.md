# Architecture

Reel Catcher is a Manifest V3 extension written in plain JavaScript. Two files are bundles built from `build-src/`
(`lib.js`, `proc.js`); everything else in `extension/` is loaded as it is. Pages without media load only `key.js` and the
small `boot.js` starter.

## The big picture

```mermaid
flowchart LR
    subgraph PAGE["🌐 Web page (any site)"]
      direction TB
      KEY["key.js<br/>takes the private port first"]
      HOOK["hook.js + merge.js<br/>keeps what players load"]
      BOOT["boot.js<br/>tiny starter"]
      CONTENT["content.js<br/>Copy button · paste · Alt+G picker"]
    end
    subgraph EXT["🧩 Extension"]
      direction TB
      BG["background.js<br/>library · jobs · sending"]
      OFF["offscreen.js → proc.js<br/>convert · GIF · studio · measure"]
      DB[("IndexedDB<br/>clips + files")]
      UI["popup / side panel · Focus · settings<br/>Reel Studio · Downloads · packs · diagnostics"]
    end
    HOOK -- "private channel" --> KEY
    KEY --> CONTENT
    BOOT -- "loads on first use" --> CONTENT
    CONTENT <--> BG
    BG <--> OFF
    BG <--> DB
    OFF <--> DB
    UI <--> BG
    UI <--> DB
    classDef page fill:#efe9ff,stroke:#7752ed,color:#16161a
    classDef ext fill:#ffe6f1,stroke:#ff6fae,color:#16161a
    class KEY,HOOK,BOOT,CONTENT page
    class BG,OFF,DB,UI ext
```

## How a copy works

The fastest way that gives the **whole** clip wins; each step is noted in the Debug report.

```mermaid
flowchart TD
    A([Copy]) --> B{"Already in<br/>the library?"}
    B -- yes --> Z1([Select it · ✓ Already copied])
    B -- no --> C["1 · Complete copy the player already holds<br/>hook.js kept every piece it was fed"]
    C -- complete --> M
    C -- missing parts --> D["2 · Direct download<br/>the file itself · Instagram / Facebook full files · DASH · HLS · RedGifs · Reddit"]
    D -- found and verified --> M
    D -- nothing --> E["3 · Make the player load the missing parts<br/>under a cover, 4× speed"]
    E -- complete --> M
    E -- still missing --> F["4 · Record it as it plays<br/>Settings → If instant copy fails"]
    F --> M
    M["Merge sound + picture → MP4<br/>or make a GIF (offscreen worker)"] --> S[("Saved · selected for pasting")]
    classDef step fill:#ffe6f1,stroke:#ff6fae,color:#16161a
    classDef done fill:#e6f6ec,stroke:#15803d,color:#16161a
    class C,D,E,F,M step
    class S,Z1 done
```

**Telling reels apart.** A clip's fingerprint is its stream address when it has one; on Instagram / Facebook it is the
**post the player belongs to** (players are reused while you scroll, so the post is looked up again whenever the
stream changes); otherwise the player's own stream. With several players under the mouse, the visible, playing one wins.

**Knowing a copy is complete.** `merge.js` reads each fragment's start (`tfdt`) and real length (`trun` sample
durations, else the default duration from `tfhd` / `trex`); `hook.js` turns that into "what is still missing".
A download found for a player is only used when its setup bytes match what that player was fed.

## Smart Paste

1. The page asks for the selected clip together with the site it is on. `fitting.js` works out the limit: the smaller of
   the Smart Paste cap (Facebook and Messenger) and your own site rules. Limits are decimal megabytes.
2. A clip under the limit goes out unchanged, unless the compatibility check finds that it needs repair.
3. Otherwise `fit-engine.js` makes a smaller copy in the offscreen worker. A retry that is still too big lowers the
   bitrate and the resolution. The original keeps its own timer and is never replaced.
4. Tabs that want the same copy share one conversion. Cancelling in one tab leaves the others running.
5. Before attaching, `content.js` checks the size, the file type and the destination again. A file input is used only when
   it is the single match inside the composer's own form. Everywhere else the editor gets a paste event. If the
   conversation changed in the meantime, nothing is attached.

`proc.js` holds the bundled codecs and loads `fit-engine.js` at run time. `build-src/fit-hook.mjs` makes that connection
during the build, and `build-src/engine-hook.mjs` hands parts of the bundle to the GIF and clip engines.

## Files

| File | Role |
|---|---|
| `manifest.json` | MV3 manifest |
| `background.js` | Service worker: the clip library (slots, auto-delete, favourites, undo, private clips), downloads, conversions (via the offscreen page), RedGifs, sending to the last chat, the To send basket, notifications, the toolbar badge |
| `boot.js` | Starter in every frame; loads `content.js` the first time a frame is actually used |
| `content.js` (+ `m3u8.js`, `mpd.js`) | The page side: Copy button, copy pipeline, paste (one or several clips), Alt+G picker, toasts |
| `capture.js` | Page scan: finds up to 50 visible players, lets you pick sources, downloads one file or a ZIP |
| `dock.js` | Optional floating dock with recent clips |
| `hook.js`, `hookw.js`, `merge.js` | Page-world capture helper (also inside page workers) and the MP4 fragment merger; registered by the background so it can be switched off per site |
| `key.js` | Runs first in every frame; takes the helper's private port |
| `bridge.html/js` | Hidden extension frame that moves clip files page ↔ library with a one-time pass |
| `library.js`, `transfers.js`, `sharing.js` | Parts of the service worker: clip states and expiry, moving bytes in 8 MB pieces, sending to chats |
| `formats.js` | Format rules shared by every part: which file is a GIF or an MP4, GIF presets, edits |
| `variants.js` | One clip, several files: makes, joins, reuses and removes its MP4 and GIF versions |
| `library-ops.js`, `manager.html/js` | Library manager: collections, duplicates, Recently Deleted, storage, history, backup |
| `worker.js` | Converter worker: loads `proc.js` and the engines below |
| `clip-engine.js`, `gif-engine.js` | One path for every GIF and MP4 made from a stored clip, and the GIF encoder |
| `frame-reader.js` | Reads the pictures of a video without filling the browser's picture cache |
| `mp4-check.js` | What is inside a video file, and the least change that makes it a compatible MP4 |
| `place.js` | Which conversation a message box belongs to, and which file fields are for attachments |
| `fitting.js`, `fit-engine.js` | Smart Paste: limits and shared conversions, and the size-fitting engine |
| `offscreen.html/js` | Hosts the converter workers; measures clips (length, size, preview strip) |
| `proc.js` (bundle) | Media library for the converter worker, and the 4.0 operations: Telegram / size-limit fitting, cutting, thumbnails |
| `lib.js` (bundle) | Page-side muxing, loaded only while copying |
| `popup.html/js`, `focus.js` | Popup **and** side panel (`?panel=1`), and the Focus preview |
| `downloads.html/js`, `clip-tools.js`, `filenames.js` | Downloads page: ZIP and folder export, duplicates, WAV, filename templates |
| `options.html/js` | Settings page (one table of allowed values, also used for settings import) |
| `editor.html/js`, `montage.js` | Clip Studio and Montage |
| `theme.js`, `theme.css` | Themes shared by every extension page |
| `pack.html/js`, `zipstore.js` | Clip packs (export / import) |
| `diag.html/js` | Diagnostics |
| `news.html/js` | What's new (renders `CHANGELOG.txt`) |
| `idb.js` | Clip storage and default settings, shared by all pages |

## Storage

- **IndexedDB `vcp`** — `meta` (one record per file; a version of a clip names its `parent`), `data` (the file, a Blob), `work` (files being converted, fitted copies).
- **`chrome.storage.local`** — settings, selected clip, "already copied" fingerprints, To send basket, debug report, diagnostics.
- **`chrome.storage.session`** — running jobs, the last chat pasted into, open notifications.
