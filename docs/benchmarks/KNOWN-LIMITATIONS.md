# Known limitations · Reel Catcher 5.0.1

## Not verified
- **Windows, Opera, Chrome, Edge.** Everything was tested in Chromium 159 on Linux. Use the [Windows kit](../../windows/README-FIRST.txt).
- **Real sites.** No clip was captured from or uploaded to Facebook, Messenger, Instagram, Telegram, Discord, WhatsApp or any other site. Local pages stood in for them.
- **Making AAC sound, hardware encoding, reading HEVC.** This browser has none of the three. The code is there and refuses clearly when the browser cannot do it.
- **A completely full disk.** Only the browser's error was simulated.
- **The browser's own side bar and keys assigned by the browser.** The same page and commands were tested directly.
- **A library used for months, a working day of use, screen readers.**

## By design
- Browsers without an AAC encoder write Opus sound. Such a file is labelled Opus, and "Compatible MP4" is refused with a reason.
- "Compatible" describes the file. No site's acceptance is promised.
- A fragmented MP4 cut exactly between two pieces, without an index and without a stated length, cannot be recognised as incomplete.
- A GIF turned into an MP4 has no sound and no more detail than the GIF.
- Closing the browser stops running conversions. The original stays.
- Players narrower than 170 pixels show one button and the menu instead of three buttons. GIF is in the menu.
- If a form has several upload fields, or does not look like a message form, Reel Catcher asks or attaches nothing. That can cost an extra click.
- Protected (DRM) video cannot be saved, and this version does not try to.
- With Developer mode off, the browser may switch an unpacked extension off when its files are replaced.
- Whole-process memory falls late, because the browser frees finished players and buffers when it wants to.

## GIF
[GIF-ENGINE-REPORT.md](GIF-ENGINE-REPORT.md) and the [benchmarks](README.md#where-501-is-worse) name every measure where 5.0.1 is not better than 4.0.0 or 5.0.0.
