<div align="center">

<img src="assets/banner.webp" alt="Reel Catcher. Copy the reel, paste it in the chat. The popup shows copied clips with a Paste button." width="100%">

<br><br>

[![Download](https://img.shields.io/badge/Download-latest_release-7752ed?style=for-the-badge&logo=github&logoColor=white)](https://github.com/thshovon1/reel-catcher/releases/latest)
[![Version 5.0.1](https://img.shields.io/badge/version-5.0.1-ff6fae?style=for-the-badge)](CHANGELOG.md)
[![Manifest V3](https://img.shields.io/badge/Manifest-V3-38c6d9?style=for-the-badge&logo=googlechrome&logoColor=white)](extension/manifest.json)
[![MIT License](https://img.shields.io/badge/license-MIT-ffb56b?style=for-the-badge)](LICENSE)

[![CI](https://github.com/thshovon1/reel-catcher/actions/workflows/ci.yml/badge.svg)](https://github.com/thshovon1/reel-catcher/actions/workflows/ci.yml)
[![Downloads](https://img.shields.io/github/downloads/thshovon1/reel-catcher/total?style=flat-square&color=7752ed)](https://github.com/thshovon1/reel-catcher/releases)
[![Stars](https://img.shields.io/github/stars/thshovon1/reel-catcher?style=flat-square&color=ffb56b)](https://github.com/thshovon1/reel-catcher/stargazers)
[![Last commit](https://img.shields.io/github/last-commit/thshovon1/reel-catcher?style=flat-square&color=38c6d9)](https://github.com/thshovon1/reel-catcher/commits)

**Works in Chrome, Edge, Brave, Opera and Vivaldi. No account and no server.**

[Install](#-install) · [Features](#-features) · [Shortcuts](#%EF%B8%8F-shortcuts) · [Privacy](#-privacy) · [How it works](#-how-it-works) · [Development](#%EF%B8%8F-development) · [FAQ](#-faq)

<br>

<img src="assets/demo.webp" alt="Live demo: the Copy video button on a reel is clicked, then the clip picker opens in a chat and the video is pasted as a file." width="92%">

<sub>Recorded with the real extension on two made-up websites.</sub>

</div>

<br>

Sending someone a reel usually means downloading it, finding the file, uploading it to the chat and deleting it again. Reel Catcher turns that into **copy, then paste**. Your friend gets the video itself, so there is no link to open.

<img src="assets/fx/flow.svg" width="100%" alt="Point at a video, copy it with Alt+C, paste it with Alt+V">

## ✨ Features

### Your clips, three ways

<img src="assets/screens/library.webp" alt="The Library list, the Gallery grid and the Focus preview side by side" width="100%">

Browse copied clips as a **list** or a **gallery**, or press <kbd>Space</kbd> to open **Focus**, step through nearby clips and paste from there. Clips delete themselves after a time you choose, from 5 minutes to 72 hours. Favourites stay.

<table>
<tr>
<td width="50%" valign="top">
<img src="assets/screens/paste.webp" alt="The clip picker open above the message box of a chat">
<h3>💬 Paste into almost any chat</h3>
Press <kbd>Alt</kbd>+<kbd>V</kbd> for the selected clip or <kbd>Alt</kbd>+<kbd>G</kbd> for a picker with moving previews. Paste as a video, a GIF or the post's link, and send several clips at once.
</td>
<td width="50%" valign="top">
<img src="assets/screens/smart-paste.webp" alt="Smart Paste settings with a 24.99 MB limit for Facebook and Messenger">
<h3>🎯 Smart Paste fits the limit</h3>
A clip that is too big for the site is shrunk on the way. Facebook and Messenger start at 24.99 MB, Discord at 10 MB, and you can add your own rules. The original stays untouched.
</td>
</tr>
<tr>
<td width="50%" valign="top">
<img src="assets/screens/panel.webp" alt="The side panel open next to a feed">
<h3>🧲 A side panel that stays open</h3>
Keep the library beside the page while you scroll. Drag a thumbnail into a chat, a folder or the desktop. An optional floating dock keeps recent clips within reach.
</td>
<td width="50%" valign="top">
<img src="assets/screens/downloads.webp" alt="The Downloads page with three clips selected and a Download ZIP button">
<h3>📦 Save a whole batch</h3>
Export clips as a ZIP or straight to a folder, with filename templates and collections. Find exact duplicates and similar thumbnails, or save the sound as WAV.
</td>
</tr>
</table>

### 🔁 MP4 or GIF, your choice each time

Every video shows both buttons, and each one saves exactly the format it names. A clip keeps all its versions together, so you can switch between MP4 and GIF without reloading the page, changing a setting or downloading again.

<p align="center"><img src="assets/screens/formats.webp" alt="One clip with its MP4 and its GIF, each with its own size and buttons" width="42%"></p>

### ⚡ Faster GIFs, lighter library

| Median, same computer and clips | 4.0.0 | 5.0.0 | 5.0.1 |
|---|---|---|---|
| GIF of a clip with much motion | 1.03 s | 1.20 s | **0.82 s** |
| GIF of a 20-second clip | 6.38 s | 8.16 s | **5.31 s** |
| Size of a GIF with a slow gradient | **0.65 MB** | 1.34 MB | 0.72 MB |
| Browser memory after 20 GIFs | 774 MB | 774 MB | **272 MB** |
| 5,000 clips: first card | 927 ms | 77 ms | **69 ms** |
| 5,000 clips: scrolling | 14 fps | 60 fps | **60 fps** |

Measured in Chromium on Linux with made-up clips, so your computer will show other numbers. [All results](docs/benchmarks/README.md), including [where 5.0.1 is worse](docs/benchmarks/README.md#where-501-is-worse).

### 🎬 Clip Studio

<img src="assets/screens/studio.webp" alt="Clip Studio with a clip, its timeline, and the adjustments beside it" width="100%">

Trim by frame, crop to 1:1, 4:5, 9:16 or 16:9, turn, mirror, change the speed, reverse, loop with Boomerang and add up to eight texts. Export a GIF or an MP4, both with a measured size. **Montage** joins several ranges with music, titles, colour and a watermark.

### 🎨 Eight themes

<img src="assets/screens/themes.webp" alt="The popup in OLED Black, Graphite, Aurora, Midnight, Original, Obsidian and Porcelain" width="100%">

Velocity, OLED Black, Graphite, Aurora, Midnight, Original, Obsidian and Porcelain. **Match system** switches between Velocity and Porcelain with your device. The picture shows the seven that 4.0.0 already had.

<p align="center"><img src="assets/fx/divider.svg" width="100%" alt=""></p>

## 📦 Install

Reel Catcher isn't in a web store yet, so you load it yourself. It takes about a minute.

1. Download **`reel-catcher-5.0.1.zip`** from the [latest release](https://github.com/thshovon1/reel-catcher/releases/latest) and unzip it into a folder you'll keep.
2. Open your browser's extensions page: `chrome://extensions`, `edge://extensions`, `brave://extensions`, `opera://extensions` or `vivaldi://extensions`.
3. Turn on **Developer mode**.
4. Click **Load unpacked** and choose the folder that contains `manifest.json`.
5. Refresh the tabs you already had open, then point at a video.

<details>
<summary><b>Updating from an earlier version</b></summary>

1. Back up first. Export your settings and save your favourites as a clip pack.
2. Replace the files **in the same folder**, then press **Reload** on Reel Catcher's card. Don't uninstall, because that deletes your clips.
3. Refresh your open tabs.

A different folder counts as a separate installation with an empty library.
</details>

<details>
<summary><b>Checking the download</b></summary>

Each release has a `.sha256` file next to the zip. In PowerShell:

```powershell
Get-FileHash .\reel-catcher-5.0.1.zip -Algorithm SHA256
```
</details>

## ⌨️ Shortcuts

| Keys | Where | What happens |
|---|---|---|
| <kbd>Alt</kbd>+<kbd>C</kbd> | Any page | Copies the video under the mouse, or the one in the middle of the screen |
| <kbd>Alt</kbd>+<kbd>V</kbd> | A chat | Pastes the selected clip |
| <kbd>Alt</kbd>+<kbd>G</kbd> | A chat | Opens the clip picker |
| <kbd>Alt</kbd>+<kbd>Shift</kbd>+<kbd>C</kbd> | Any page | Copies and sends to the last chat you pasted into |
| <kbd>Alt</kbd>+<kbd>Shift</kbd>+<kbd>V</kbd> | A chat | Drops the clip, for sites that ignore a paste |
| <kbd>Alt</kbd>+<kbd>Shift</kbd>+<kbd>Delete</kbd> | Anywhere | Wipes every clip at once |

<details>
<summary><b>In the picker, the popup and on the Copy button</b></summary>

| Place | Keys |
|---|---|
| Clip picker | Arrows choose · <kbd>Enter</kbd> paste · <kbd>Shift</kbd>+<kbd>Enter</kbd> as GIF · <kbd>Alt</kbd>+<kbd>Enter</kbd> link · <kbd>Ctrl</kbd>+<kbd>Space</kbd> mark several |
| Popup and panel | <kbd>↑</kbd> <kbd>↓</kbd> move · <kbd>Space</kbd> Focus · <kbd>Enter</kbd> paste · <kbd>G</kbd> edit GIF · <kbd>F</kbd> favourite · <kbd>Del</kbd> delete · <kbd>Ctrl</kbd>+<kbd>K</kbd> search |
| Copy button | <kbd>Shift</kbd>+click copies as a GIF · <kbd>Ctrl</kbd>+click records in real time |

Change the browser-wide shortcuts at `chrome://extensions/shortcuts`.
</details>

## 🔒 Privacy

Reel Catcher has **no server, no account, no analytics and no tracking**. Clips live in the extension's own storage on your computer. The network is used only for what a copy needs, such as the video itself. Clips copied in a private window disappear when you close the last one.

[PRIVACY.md](PRIVACY.md) lists everything that is stored and explains each permission.

> Please respect creators and each site's terms. Copy and share only what you're allowed to. Encrypted streams aren't supported.

## 🧭 How it works

```mermaid
flowchart LR
    A["Point at a video"] --> B{"Copy"}
    B -->|"what the player already loaded"| C[("Your library")]
    B -->|"direct download"| C
    B -->|"recording, as a last resort"| C
    C --> D["Alt+V or the Alt+G picker"]
    C --> E["Side panel and dock"]
    C --> F["Clip Studio"]
    D --> G{"Over the site's limit?"}
    G -->|"no"| H(["A real file in the chat"])
    G -->|"yes, make a smaller copy"| H
    E --> H
    F -.->|"new clip"| C
    classDef a fill:#efe9ff,stroke:#7752ed,color:#1b1530
    classDef b fill:#ffe6f1,stroke:#ff6fae,color:#1b1530
    classDef c fill:#e2f7fa,stroke:#38c6d9,color:#1b1530
    class A,B a
    class D,E,F,G b
    class C,H c
```

Conversions run in a hidden extension page, away from the website. [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) has the details.

## 🛠️ Development

The `extension/` folder is plain JavaScript. Load it as it is, with no build step.

```bash
npm install             # pinned build and test tools
npm test                # unit tests
npm run test:checks     # Node regression checks
npm run fixtures        # once: test clips (needs ffmpeg and openssl)
npm run test:e2e        # feed and Studio suites in Chromium
npm run package         # dist/reel-catcher-<version>.zip and its SHA-256
```

| Folder | What's inside |
|---|---|
| [`extension/`](extension) | The extension, exactly as it ships |
| [`build-src/`](build-src) | Sources of the two media bundles, unit tests and end-to-end suites |
| [`tests/`](tests) | Regression checks, interface tests and real encoder tests |
| [`docs/`](docs) | [Architecture](docs/ARCHITECTURE.md), [testing](docs/TESTING.md) and [benchmarks](docs/benchmarks/README.md) |
| [`windows/`](windows) | A check to run on a Windows computer |

The automated tests run in Chromium on Linux with made-up pages. Live websites, other browsers and Windows video encoders aren't covered, and sites change often. If one stops working, a [bug report](https://github.com/thshovon1/reel-catcher/issues/new/choose) helps a lot. [CONTRIBUTING.md](CONTRIBUTING.md) explains how to send a change.

## ❓ FAQ

<details>
<summary><b>The Copy button doesn't appear</b></summary>

Refresh the tab first, because tabs opened before the install don't have the helper. Then look in **Settings → Capture**, where the button may be set to *While holding Alt* or *Never*, and in **Settings → Privacy**, where the site may be on the list to leave alone.
</details>

<details>
<summary><b>It recorded the video instead of copying it at once</b></summary>

The player hadn't loaded the whole clip and no direct file was found. Let the clip play through once and copy again. **Settings → Capture** decides whether Reel Catcher asks, records short videos or always records.
</details>

<details>
<summary><b>Pasting does nothing</b></summary>

Click inside the message box, then press <kbd>Alt</kbd>+<kbd>V</kbd>. Some sites only accept dropped files, so try <kbd>Alt</kbd>+<kbd>Shift</kbd>+<kbd>V</kbd>. Always check the attachment before you send it.
</details>

<details>
<summary><b>A shortcut doesn't work</b></summary>

Some browsers don't assign them. Set them at `chrome://extensions/shortcuts`. The popup tells you when one is missing.
</details>

<details>
<summary><b>Something else went wrong</b></summary>

Open **Library tools → Debug report** in the popup. It copies your last attempts with the method, timing and errors. Paste it into a [new issue](https://github.com/thshovon1/reel-catcher/issues/new/choose).
</details>

## 🙏 Credits

[Mediabunny](https://github.com/Vanilagy/mediabunny) (MPL-2.0) reads and encodes the video. [gifenc](https://github.com/mattdesl/gifenc) (MIT) made the GIFs up to 4.0.0 and is still in the bundle. See [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).

Reel Catcher is released under the [MIT License](LICENSE).

<div align="center">
<br>
<a href="https://github.com/thshovon1/reel-catcher/stargazers"><img src="https://img.shields.io/badge/Like_it%3F-Leave_a_star-7752ed?style=for-the-badge&logo=github&logoColor=white" alt="Leave a star"></a>
<br><br>
<a href="https://github.com/thshovon1"><img src="assets/fx/footer.svg" width="100%" alt="Made by thshovon1"></a>
</div>
