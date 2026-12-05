<div align="center">

<img src="assets/banner.png" alt="Reel Catcher — copy any video or GIF, paste it straight into any chat" width="100%">

<img src="assets/fx/tagline.svg" width="90%" alt="Copy any reel, video or GIF · Paste it straight into any chat · No downloads. No links. Done.">

[![Version](https://img.shields.io/badge/version-2.12.4-e1306c?style=for-the-badge)](CHANGELOG.md)
[![Manifest V3](https://img.shields.io/badge/Manifest-V3-fd8a1e?style=for-the-badge&logo=googlechrome&logoColor=white)](extension/manifest.json)
[![Browsers](https://img.shields.io/badge/Chrome%20%C2%B7%20Edge%20%C2%B7%20Brave%20%C2%B7%20Opera-ready-22d3ee?style=for-the-badge)](#-install)
[![License: MIT](https://img.shields.io/badge/license-MIT-7c3aed?style=for-the-badge)](LICENSE)

[![CI](../../actions/workflows/ci.yml/badge.svg)](../../actions/workflows/ci.yml)
[![Tests](https://img.shields.io/badge/tests-155%20end--to--end%20%2B%2030%20unit-15803d?style=flat-square)](docs/TESTING.md)
[![Privacy](https://img.shields.io/badge/privacy-100%25%20local%20%C2%B7%20no%20tracking-0ea5e9?style=flat-square)](PRIVACY.md)
[![No build step](https://img.shields.io/badge/extension-plain%20JavaScript-f7df1e?style=flat-square&logo=javascript&logoColor=black)](docs/ARCHITECTURE.md)
[![Stars](https://img.shields.io/github/stars/thshovon1/reel-catcher?style=flat-square&logo=github&color=fbbf24)](https://github.com/thshovon1/reel-catcher/stargazers)
[![Last commit](https://img.shields.io/github/last-commit/thshovon1/reel-catcher?style=flat-square&color=a855f7)](https://github.com/thshovon1/reel-catcher/commits)
[![Made by thshovon1](https://img.shields.io/badge/made%20with%20%F0%9F%92%9C%20by-thshovon1-e1306c?style=flat-square&logo=github)](https://github.com/thshovon1)

### Copy a reel, a video or a GIF from (almost) any site — and paste it into Telegram, Discord, WhatsApp Web or any chat as a real file. No downloads folder, no re-uploading, no links that break.

[**Install**](#-install) · [**Features**](#-features) · [**Shortcuts**](#%EF%B8%8F-keyboard-shortcuts) · [**Privacy**](#-privacy) · [**Develop**](#%EF%B8%8F-development) · [**Changelog**](CHANGELOG.md)

<br>

<img src="assets/screens/hero.png" alt="Copying a video on a feed with the Copy button, and the Reel Catcher popup with the copied clips" width="100%">

<br><br>

<img src="assets/fx/flow.svg" width="100%" alt="Point at a video → Copy (Alt+C) → Paste (Alt+V): a real file in the chat">

<sub>✦ ⭐ <b>If Reel Catcher saves you a few clicks, a star makes the author's day!</b> ⭐ ✦</sub>

</div>

<br>

## 💡 Why

Sharing a clip usually means: download it (if the site lets you), find the file, open the chat, upload it, delete the file.
**Reel Catcher makes it two steps — Copy, then Paste** — and keeps a tidy, self-cleaning library of what you copied.

- ⚡ **Instant:** takes the clip from what the player already loaded — no second download most of the time.
- 🎯 **Right clip, every time:** tells reels of the same length apart, follows players that feeds reuse while you scroll, ignores hidden preloaded players.
- 💬 **Real files in chats:** pastes the actual MP4 / GIF — sized for the site (Telegram GIFs ≤ 10 MB, Discord ≤ 10 MB, your own limits).
- 🧹 **Cleans up after itself:** clips auto-delete after the time you choose. Favourites stay. Private-window clips vanish with the window.
- 🔒 **Yours only:** no server, no account, no analytics. Everything stays in your browser.

<p align="center"><img src="assets/fx/divider.svg" width="100%" alt=""></p>

## ✨ Features

### ⚡ Copy from the page you're on

<img src="assets/screens/copy.png" alt="The Copy button on a video in a feed" width="100%">

- **Copy button** on every video when you point at it — or only while holding <kbd>Alt</kbd>, or never (use the shortcut).
  A coloured dot says how it will go: 🟢 instant · 🔵 direct download · 🟡 part loaded · 🔴 will be recorded.
- <kbd>Alt</kbd>+<kbd>C</kbd> copies the video you point at — or the one in the middle of the screen.
- <kbd>Shift</kbd>+click copies **as a GIF** · 🖼 copies the **frame as a picture** · **✂ GIF** opens the GIF maker on that moment.
- Works on most sites that play video in the page — feeds like **Instagram, Facebook, X, Reddit**, and any site using
  plain video files, **HLS** or **DASH** streams. Players inside page workers too.
- Right-click menu: copy this video / as GIF / this frame.

### 💬 Paste, send, and share several at once

<img src="assets/screens/picker.png" alt="The Alt+G clip picker open in a group chat, with moving previews and a 'sent here' badge" width="100%">

- <kbd>Alt</kbd>+<kbd>V</kbd> pastes the selected clip into the chat box you're in — **Telegram Web, Discord, WhatsApp Web** and other web chats.
- <kbd>Alt</kbd>+<kbd>G</kbd> opens a **clip picker** right in the chat — moving previews, search, favourites.
  <kbd>Shift</kbd>+<kbd>Enter</kbd> pastes as a GIF · <kbd>Alt</kbd>+<kbd>Enter</kbd> pastes the post's link · <kbd>Ctrl</kbd>+click marks several.
- **Copy & send in one go** — after a copy, **→ *your last chat*** switches there and pastes. <kbd>Alt</kbd>+<kbd>Shift</kbd>+<kbd>C</kbd> does it in one key.
- **Several clips in one message** (Telegram makes an album) — mark them in the picker or collect them in the **📤 To send** basket while you scroll.
- **"Already sent here"** — asks before you send the same clip to the same chat twice; tiles say **✓ sent here**.
- Clips too big for a site are **shrunk on the way** (per-site limits you can set); Telegram GIFs are fitted under 10 MB.

### 🗂️ A library that tidies itself

<img src="assets/screens/popup-pair.png" alt="The popup with clips, site filters and the To send basket; and select mode with bulk actions" width="100%">

- **Videos · GIFs · ★ Favourites** with length and quality on every clip, site filter chips and search.
- Point at a picture to **preview it**, click it to **watch with sound**.
- **Select several** (☑, <kbd>Ctrl</kbd>+click, <kbd>Shift</kbd>+click): favourite, keep, delete with undo, **save as one .zip**, or make a **clip pack** to share.
- **Auto-delete** after 5 min – 72 h · **after pasting**: keep it, delete now, or 10 min / 1 h later · **📌 keep** or **★ favourite** to hold on.

### 🧲 The clip panel — and drag clips anywhere

<img src="assets/screens/panel.png" alt="The Reel Catcher side panel open beside a feed" width="100%">

- Keep the library **open beside the page** while you browse (⇥ **Panel**, right-click the toolbar button, or make it the toolbar button's default).
- **Drag a clip's picture** into a chat, onto the desktop or into a folder — it arrives as a file.

### 🎞️ GIF maker with a clip studio

<img src="assets/screens/studio.png" alt="The GIF maker with crop, speed, boomerang and caption" width="100%">

- Pick the exact part on a timeline with frame thumbnails · size, smoothness and a **file-size limit** with a live size estimate.
- **Crop** to 1:1 · 4:5 · 9:16 · 16:9 (drag the frame) · **Speed** 0.5× – 2× · **⇄ Boomerang** · **Caption** (top / bottom, S / M / L) · **Mute**.
- Live preview of every effect; save as a **GIF** or as an **MP4 part with sound**.

### 🔒 Privacy and control

<img src="assets/screens/settings.png" alt="The settings page" width="100%">

- **Private windows**: clips copied there are shown only there and deleted when the last private window closes.
- **Blur** thumbnails and names · keep **no names / thumbnails / links** · **delete when the browser closes** · **Wipe now** (<kbd>Alt</kbd>+<kbd>Shift</kbd>+<kbd>Delete</kbd>).
- A full **settings page** with search, **save / load settings to a file**, and reset · **Diagnostics** and a **Debug report** for when a site misbehaves.

<p align="center"><img src="assets/fx/divider.svg" width="100%" alt=""></p>

## 📦 Install

> Reel Catcher isn't in a web store (yet). Installing it yourself takes about a minute.

### From a release — recommended

1. Open the **[latest release](../../releases/latest)** and download **`reel-catcher-<version>.zip`**.
2. **Unzip** it somewhere you'll keep it (e.g. `Documents/reel-catcher`). Don't delete the folder later — the browser loads it from there.
3. Open your browser's extensions page:

   | Browser | Address |
   |---|---|
   | Chrome | `chrome://extensions` |
   | Edge | `edge://extensions` |
   | Brave | `brave://extensions` |
   | Opera / Opera GX | `opera://extensions` |
   | Vivaldi | `vivaldi://extensions` |

4. Switch on **Developer mode** (top right — in Edge it's on the left).
5. Click **Load unpacked** and choose the unzipped folder (the one with `manifest.json` inside).
6. Pin it: click the puzzle-piece icon in the toolbar → 📌 next to **Reel Catcher**.
7. **Refresh the tabs** you had open, then point at any video ✨

### From the source

```bash
git clone https://github.com/thshovon1/reel-catcher.git
```
Then do steps 3–7 above, choosing the **`extension`** folder.

### Updating

Replace the folder's contents with the new version (same place), then press **↻** on Reel Catcher's card in the extensions page and refresh your tabs.
Your clips and settings stay. After an update the popup offers **What's new**.

### Optional

- **Allow in Incognito** (Details → *Allow in Incognito*) to use it in private windows — private clips are kept apart and deleted with the window.
- **Keyboard shortcuts** can be changed at `chrome://extensions/shortcuts` (Settings → Keyboard shortcuts shows them all).

<p align="center"><img src="assets/fx/divider.svg" width="100%" alt=""></p>

## ⌨️ Keyboard shortcuts

| Keys | Where | What it does |
|---|---|---|
| <kbd>Alt</kbd>+<kbd>C</kbd> | any page | Copy the video under the mouse (or the one in the middle) |
| <kbd>Alt</kbd>+<kbd>Shift</kbd>+<kbd>C</kbd> | any page | Copy it **and send** it to the chat you pasted into last |
| <kbd>Alt</kbd>+<kbd>V</kbd> | a chat | Paste the selected clip |
| <kbd>Alt</kbd>+<kbd>Shift</kbd>+<kbd>V</kbd> | a chat | Paste as a drop (for sites that only take dropped files) |
| <kbd>Alt</kbd>+<kbd>G</kbd> | a chat | Clip picker — <kbd>↑</kbd><kbd>↓</kbd><kbd>←</kbd><kbd>→</kbd> choose · <kbd>Enter</kbd> paste · <kbd>Shift</kbd>+<kbd>Enter</kbd> as GIF · <kbd>Alt</kbd>+<kbd>Enter</kbd> link · <kbd>Ctrl</kbd>+<kbd>Space</kbd> mark several · <kbd>Tab</kbd> lists · <kbd>Esc</kbd> |
| <kbd>Alt</kbd>+<kbd>Shift</kbd>+<kbd>Delete</kbd> | anywhere | **Wipe everything** now |
| <kbd>↑</kbd><kbd>↓</kbd> <kbd>Enter</kbd> <kbd>G</kbd> <kbd>F</kbd> <kbd>Del</kbd> <kbd>Ctrl</kbd>+<kbd>K</kbd> | popup / panel | Choose · paste · GIF maker · favourite · delete · search |
| <kbd>Space</kbd> <kbd>I</kbd> <kbd>O</kbd> <kbd>←</kbd><kbd>→</kbd> <kbd>Enter</kbd> | GIF maker | Play · start · end · step a frame (<kbd>Shift</kbd>: 1 s) · make it (<kbd>Shift</kbd>+<kbd>Enter</kbd>: as video) |

On the Copy button: <kbd>Shift</kbd>+click = as GIF · <kbd>Ctrl</kbd>+click = record in real time · drag it to move it.

<p align="center"><img src="assets/fx/divider.svg" width="100%" alt=""></p>

## 🧭 How it works

```mermaid
flowchart LR
    A["🎬 Point at a video"] --> B{"📋 Copy"}
    B -->|"⚡ what the player loaded"| C[("🗂️ Your library")]
    B -->|"⬇️ direct download"| C
    B -->|"⏺️ record (last resort)"| C
    C --> D["⌨️ Alt+V · Alt+G picker"]
    C --> E["➤ Send to last chat"]
    C --> F["🧲 Drag from the panel"]
    C --> G["🎞️ GIF maker & studio"]
    D --> H(["💬 A real file in the chat"])
    E --> H
    F --> H
    G -.->|"a new GIF / part"| C
    classDef a fill:#fde7f0,stroke:#e1306c,color:#16161a
    classDef b fill:#fff1e3,stroke:#fd8a1e,color:#16161a
    classDef c fill:#e0f7fa,stroke:#0891b2,color:#16161a
    classDef d fill:#e6f6ec,stroke:#15803d,color:#16161a
    class A,B a
    class C c
    class D,E,F,G b
    class H d
```

Conversions (MP4, GIF, effects) run in a hidden extension page — never on the website. The details, with diagrams, are in
**[docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)**.

<p align="center"><img src="assets/fx/divider.svg" width="100%" alt=""></p>

## 🔒 Privacy

**No server, no account, no analytics, no tracking.** Clips live in the extension's own storage on your computer and
leave when you (or the timer) say so. Network requests are only the ones a copy needs (the video itself, or a site's public
API when a link needs one) — plus an optional version check that is off unless you give it an address.
Every permission is explained in **[PRIVACY.md](PRIVACY.md)**.

> Please respect creators and each site's terms — copy and share only what you're allowed to.

<p align="center"><img src="assets/fx/divider.svg" width="100%" alt=""></p>

## 🛠️ Development

```bash
npm install            # esbuild + Mediabunny (bundles) and Playwright (end-to-end tests) — versions pinned
npm test               # 30 unit tests, ~1 s
npm run build          # build-src/ → extension/lib.js + extension/proc.js
npm run check:bundles  # the shipped bundles are exactly what the sources make
npm run fixtures       # once: test clips (ffmpeg) + a throwaway certificate (openssl)
npm run test:e2e       # 155 end-to-end checks in Chromium with the extension loaded
npm run package        # dist/reel-catcher-<version>.zip
```

<details>
<summary><b>📁 Project layout</b></summary>

```text
reel-catcher/
├── extension/            ← the extension itself — load this folder
│   ├── manifest.json
│   ├── background.js     service worker: library, jobs, sending, notifications
│   ├── content.js        page side: Copy button, copy pipeline, paste, Alt+G picker
│   ├── hook.js merge.js  capture helper (keeps what players load) + MP4 fragment merger
│   ├── popup.*           popup and side panel
│   ├── options.*         settings page
│   ├── editor.*          GIF maker + clip studio
│   ├── lib.js proc.js    generated bundles (from build-src/)
│   └── CHANGELOG.txt     shown on the "What's new" page
├── build-src/            sources of the bundles + tests
│   ├── core.js           media core (Mediabunny + gifenc): convert, GIF, studio effects
│   ├── gifenc/           vendored GIF encoder (MIT)
│   └── tests/            run.test.js (unit) · e2e/ (end-to-end)
├── scripts/              build · package · version check · changelog
├── docs/                 architecture · testing
├── assets/               images for this page
└── .github/              CI, release workflow, issue templates
```
</details>

<details>
<summary><b>🧪 What the tests cover</b></summary>

| Suite | Checks |
|---|---|
| Unit (`npm test`) | HLS / DASH stream picking, MP4 fragment merging and coverage, the capture helper's memory cap, the private channel, clip packs |
| 01 · foundations | private windows, length badges, What's new, after-paste timer, picker keys, Alt-only Copy button |
| 02 · library | previews and the viewer, moving picker previews, select mode + .zip, site chips, settings page |
| 03 · sending | copy & send, <kbd>Alt</kbd>+<kbd>Shift</kbd>+<kbd>C</kbd>, several clips at once, To send basket, "already sent here", progress badge, notifications |
| 04 · panel | the side panel, drag-out payload, "the toolbar button opens" |
| 05 · studio | crop, speed, boomerang, caption, mute — checked on the files that come out |
| 06 · feeds | the "wrong reel" cases on an Instagram-style feed (same-length reels, reused players, stacked invisible players) |

More in **[docs/TESTING.md](docs/TESTING.md)**.
</details>

<details>
<summary><b>🚢 Releasing</b></summary>

1. Bump the version in `extension/manifest.json` and `package.json`, add an entry at the top of `extension/CHANGELOG.txt`, run `npm run changelog`.
2. Push. CI checks versions, bundles and runs every test.
3. **Releases → Draft a new release** → tag `v<version>` → **Publish**. The Release workflow builds the zip and attaches it.
</details>

Contributions are welcome — see **[CONTRIBUTING.md](CONTRIBUTING.md)**.

<p align="center"><img src="assets/fx/divider.svg" width="100%" alt=""></p>

## ❓ FAQ

<details>
<summary><b>The Copy button doesn't appear.</b></summary>

Refresh the tab (tabs opened before installing don't have the helper yet). Check **Settings → Copy button** (it may be set
to *only while holding Alt* or *never*) and **Settings → Sites → Never capture on**.
</details>

<details>
<summary><b>It recorded the video instead of copying it instantly.</b></summary>

The player hadn't loaded the whole clip and no direct file was found. Let it play through once, or press **Reload & retry**
in the message. **Settings → Copying → If instant copy fails** chooses between asking, recording short videos, or always recording.
</details>

<details>
<summary><b>Pasting into a chat does nothing.</b></summary>

Click into the chat's message box first, then <kbd>Alt</kbd>+<kbd>V</kbd>. Some sites only accept dropped files — try
<kbd>Alt</kbd>+<kbd>Shift</kbd>+<kbd>V</kbd>. If a site refuses big files, add a limit in **Settings → Sites → Size limits** (e.g. `discord.com 10`).
</details>

<details>
<summary><b>The shortcuts don't work.</b></summary>

Some browsers (Opera GX, some Edge setups) don't assign them — the popup tells you. Set them at `chrome://extensions/shortcuts`.
<kbd>Alt</kbd>+<kbd>G</kbd> and <kbd>Alt</kbd>+<kbd>Shift</kbd>+<kbd>C</kbd> always work inside web pages.
</details>

<details>
<summary><b>Something else went wrong.</b></summary>

Popup → **Debug report** copies the last attempts (site, method, timings, errors — no video addresses or names).
[Open an issue](../../issues/new/choose) and paste it in.
</details>

<p align="center"><img src="assets/fx/divider.svg" width="100%" alt=""></p>

## 🙏 Credits & license

Built on **[Mediabunny](https://github.com/Vanilagy/mediabunny)** (MPL-2.0) for reading, muxing and encoding video, and
**[gifenc](https://github.com/mattdesl/gifenc)** (MIT) for GIF encoding — see [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).

Reel Catcher is created and maintained by **[thshovon1](https://github.com/thshovon1)** and released under the **[MIT License](LICENSE)**.

<div align="center">

### ✨ Author

<a href="https://github.com/thshovon1"><img src="https://github.com/thshovon1.png?size=120" width="96" alt="thshovon1" style="border-radius:50%"></a>

**[@thshovon1](https://github.com/thshovon1)**

[![GitHub](https://img.shields.io/badge/GitHub-thshovon1-181717?style=for-the-badge&logo=github)](https://github.com/thshovon1)
[![Star this repo](https://img.shields.io/badge/%E2%AD%90-Star%20this%20repo-fbbf24?style=for-the-badge)](https://github.com/thshovon1/reel-catcher)

</div>

<div align="center">
<br>
<img src="extension/icons/icon48.png" width="32" alt=""><br>
<sub>Made for people who send each other way too many reels. 💜🧡</sub>
<br><br>
<a href="https://github.com/thshovon1"><img src="assets/fx/footer.svg" width="100%" alt="Made with love by thshovon1"></a>
</div>
