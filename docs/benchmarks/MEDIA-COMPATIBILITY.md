# Media compatibility · Reel Catcher 5.0.1

**Not promised:** that Facebook or Messenger accepts a file. No upload to any real site was made. "Compatible" here means: an MP4 with H.264 video (8-bit, 4:2:0), AAC sound or no sound, its index at the front and nothing missing. These are the properties most sites and players ask for.

## What you can export (Downloads → Processing)

| Choice | What it does | Sound |
|---|---|---|
| Original, unchanged | The stored bytes, exactly | Untouched |
| Compatible MP4 · least change | Does only the first step that is enough, see below | Kept, AAC |
| Compatible MP4 · fully rebuilt | Writes the video anew at a steady picture rate, for a file that is still refused | Kept, AAC |
| Fit Messenger, 15 MB, 10 MB | Size optimized. Smaller file, never over the limit | Kept |
| Muted MP4 · no sound | Pictures copied without loss, sound left out | Removed, as named |
| GIF | Animated GIF | GIF has none |

**Order of the steps**
1. Already compatible: the original bytes are handed over.
2. Wrong container, index at the end or stored in pieces: repacked, no quality loss.
3. Only the sound is a problem: sound to AAC, video copied.
4. Only the video is a problem: video to H.264, sound copied.
5. Both, or you asked for a full rebuild: both.

Every result is opened again and checked (codecs, length, sound present, sound in step) before you get it. If a check fails, the copy is thrown away and the original stays.

**Sound is never dropped silently, and Opus is never called AAC.** If the browser cannot write AAC, the page says so and offers the original with its sound or a muted MP4.

**What "original" means.** Since 4.0.0 a captured MP4 is repacked when it is saved. Every picture and sound packet and every time stamp stays as the site sent it (checked with FFmpeg on 75 captures, 25 per version), but the file is a little smaller and its checksum differs from the one on the site. "Original, unchanged" hands over this saved file.

## Results in this test (Chromium 159 on Linux, FFmpeg 6.1.1 as the independent check)

| Input | What the check says | Result |
|---|---|---|
| H.264 + AAC | Nothing to change | Same bytes |
| H.264 without sound | Nothing to change | Same bytes |
| H.264 + AAC, index at the end | Playback and uploads start late | Repacked, pictures and sound identical |
| Fragmented MP4 | Some upload forms refuse it | Repacked, identical |
| MOV with H.264 + AAC | Not MP4 | Repacked, identical |
| Rotated phone video | A note in the file turns it | Same bytes; full rebuild turns the pictures themselves |
| Variable frame rate | Noted, not a fault | Same bytes; full rebuild gives a steady rate |
| VP9 + AAC | Needs H.264 | Video converted, sound untouched |
| H.264 4:4:4 or 10-bit | Needs 8-bit 4:2:0 | Video converted, sound untouched |
| Cut file, cut fragments, missing index | Its end is missing | Refused, with the advice to capture again |
| 12-minute video | | Checked and repacked, length kept |
| **H.264 + Opus** | Needs AAC | **Blocked here:** this browser cannot write AAC. Refused with the message above |
| **VP9 + Opus (WebM and MP4)** | Needs H.264 and AAC | **Blocked here,** same reason |
| **HEVC + AAC** | Needs H.264 | **Blocked here:** this browser cannot read HEVC. Refused, original kept |

The three blocked lines are built but **not tested**. Chrome, Edge and Opera on Windows usually have an AAC encoder. The Windows check tests them on your computer.

## Sound and picture in step
A clip with a flash and a beep every second was edited and measured with FFmpeg. Trim and crop: 0 ms off. Louder: 16 ms. Twice as fast: 27 ms. Half speed: 39 ms. Repacked from pieces: 46 ms. A shift under about 45 ms is hard to notice. Clips whose picture starts later than the sound, or not at 0, stay in step too.

## Defects of 5.0.0 fixed here
- Resized, cropped, captioned and fitted MP4s used the full colour range, which some players show with the wrong contrast. **This may have been one reason for refused or odd-looking uploads. It is not proven.**
- "Compatible MP4" called a file with its index at the end compatible, and never noticed incomplete files.
- Muting wrote the picture anew. Now it is copied.
- Edits changed 24, 50 and 60 pictures per second to 30, failed at many picture sizes, and lost the centre channel of 5.1 sound.

## What can and cannot be recognised as incomplete
Recognised: an MP4, WebM or GIF whose own structure shows that its end is missing, and any download shorter than the site announced. **Not recognisable:** a fragmented MP4 cut exactly between two pieces when it has no index and the site stated no length.

## If a site still refuses a file
1. Downloads → select the clip. The box under Processing says what is unusual about it.
2. Try "Compatible MP4 · least change", then "fully rebuilt".
3. If the page says the browser cannot write AAC, try the same in Chrome or Edge.
