# Third-party notices

Reel Catcher bundles two open-source libraries. Their licenses apply to their code, wherever it appears.

| Library | Version | License | Where it is | Used for |
|---|---|---|---|---|
| [Mediabunny](https://github.com/Vanilagy/mediabunny) | 1.62.0 | [MPL-2.0](https://mozilla.org/MPL/2.0/) | bundled into `extension/lib.js` and `extension/proc.js` (installed from npm when building) | reading, muxing and encoding MP4 / WebM |
| [gifenc](https://github.com/mattdesl/gifenc) | 1.0.3 | [MIT](build-src/gifenc/LICENSE.md) | `build-src/gifenc/` (with frame offsets added), bundled into `extension/proc.js` | GIF colour palettes and encoding up to 4.0.0. New GIFs come from `extension/gif-engine.js` |

**Mediabunny** — Copyright (c) 2026-present, Vanilagy and contributors. This Source Code Form is subject to the terms of
the Mozilla Public License, v. 2.0. If a copy of the MPL was not distributed with this file, you can obtain one at
https://mozilla.org/MPL/2.0/. Its source is available from the link above and from npm (`mediabunny@1.62.0`).
Reel Catcher changes two small things in it while building: VP9 tracks whose file gives no level get the level their picture
size needs, and a video conversion passes its `onEncoderConfig` option on to the encoder. Both changes are in
[`build-src/engine-hook.mjs`](build-src/engine-hook.mjs), under the same license. Its license notice is kept at the end of both bundles.

**gifenc** — Copyright (c) 2017 Matt DesLauriers, MIT License. Full text: [`build-src/gifenc/LICENSE.md`](build-src/gifenc/LICENSE.md).
The copy in this repository adds frame offsets (only the changed rectangle of each frame is stored).
