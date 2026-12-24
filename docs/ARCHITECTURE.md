# Architecture

Reel Catcher is a Manifest V3 extension written in plain JavaScript. Two files are bundles built from `build-src/`
(`lib.js`, `proc.js`); everything else in `extension/` is loaded as it is.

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
      UI["popup / side panel · settings<br/>GIF maker · packs · diagnostics"]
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
    classDef page fill:#fde7f0,stroke:#e1306c,color:#16161a
    classDef ext fill:#fff1e3,stroke:#fd8a1e,color:#16161a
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
    classDef step fill:#fff1e3,stroke:#fd8a1e,color:#16161a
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

## Files

| File | Role |
|---|---|
| `manifest.json` | MV3 manifest |
| `background.js` | Service worker: the clip library (slots, auto-delete, favourites, undo, private clips), downloads, conversions (via the offscreen page), RedGifs, sending to the last chat, the To send basket, notifications, the toolbar badge |
| `boot.js` | Starter in every frame; loads `content.js` the first time a frame is actually used |
| `content.js` (+ `m3u8.js`, `mpd.js`) | The page side: Copy button, copy pipeline, paste (one or several clips), Alt+G picker, toasts |
| `hook.js`, `hookw.js`, `merge.js` | Page-world capture helper (also inside page workers) and the MP4 fragment merger; registered by the background so it can be switched off per site |
| `key.js` | Runs first in every frame; takes the helper's private port |
| `bridge.html/js` | Hidden extension frame that moves clip files page ↔ library with a one-time pass |
| `offscreen.html/js` | Hosts the `proc.js` worker; measures clips (length, size, preview strip) |
| `proc.js` (bundle) | Conversion worker: MP4, GIF, Telegram / size-limit fitting, cutting, clip-studio effects, thumbnails |
| `lib.js` (bundle) | Page-side muxing, loaded only while copying |
| `popup.html/js` | Popup **and** side panel (`?panel=1`) |
| `options.html/js` | Settings page (one table of allowed values, also used for settings import) |
| `editor.html/js` | GIF maker + clip studio |
| `pack.html/js`, `zipstore.js` | Clip packs (export / import) |
| `diag.html/js` | Diagnostics |
| `news.html/js` | What's new (renders `CHANGELOG.txt`) |
| `idb.js` | Clip storage and default settings, shared by all pages |

## Storage

- **IndexedDB `vcp`** — `meta` (one record per clip), `data` (the file, a Blob), `work` (files being converted, fitted copies).
- **`chrome.storage.local`** — settings, selected clip, "already copied" fingerprints, To send basket, debug report, diagnostics.
- **`chrome.storage.session`** — running jobs, the last chat pasted into, open notifications.
