# Memory profile · Reel Catcher 5.0.1

Two different things are measured, and they must not be mixed up:
- **JavaScript memory**: what one page or worker holds (Chromium's own counter). A page can look tiny here while the browser uses a lot.
- **Process memory**: private memory plus the share of shared memory (PSS on Linux). The endurance tests count the processes of all pages and of the extension. The benchmark counts every helper process of the browser as well (graphics, network). The browser's own main process is left out of both.

All figures are megabytes of process memory unless a table says otherwise. Each part starts a fresh browser. Machine: Linux container, 4 cores, 15 GB, Chromium 159.

## Endurance tests, 5.0.0 against 5.0.1

Conversions, cancelling and popup: median of three runs per version. The others: one run, so differences below about 40 MB mean nothing. The runs followed each other; an earlier set in which both versions ran at the same time was discarded, because shared memory was then counted for the wrong browser. The helper that converts lets go of its memory 90 seconds after its last job in 5.0.0 and 30 seconds after in 5.0.1, so memory is read a few seconds after the last action, and again after 40 and 100 quiet seconds.

| What | Version | Runs | Before | During | A few seconds after | After 40 s | After 100 s |
|---|---|---|---|---|---|---|---|
| 50 conversions of mixed kinds | 5.0.0 | 3 | 518 (517–547) | 786 (778–808) | 767 (728–778) | 614 (614–615) | 608 (608–609) |
|  | 5.0.1 | 3 | 255 (255–256) | 345 (342–347) | 348 (343–349) | 190 (187–196) | 189 (185–190) |
| 80 cancelled conversions | 5.0.0 | 3 | 446 (430–459) | 887 (863–902) | 891 (845–896) | 737 (732–752) | 713 (711–713) |
|  | 5.0.1 | 3 | 495 (397–499) | 295 (282–296) | 279 (276–281) | 261 (258–272) | 260 (256–268) |
| Popup opened 100 times | 5.0.0 | 3 | 168 (168–169) | 179 (170–194) | 179 (169–194) | – | – |
|  | 5.0.1 | 3 | 169 (168–170) | 171 (169–188) | 171 (168–188) | – | – |
| A batch of five | 5.0.0 | 1 | 124 | 388 | 384 | – | – |
|  | 5.0.1 | 1 | 124 | 268 | 262 | – | – |
| 100 previews of a clip | 5.0.0 | 1 | 167 | 264 | 226 | – | – |
|  | 5.0.1 | 1 | 166 | 227 | 225 | – | – |
| 300 searches, jumps and tab changes, 100 selections | 5.0.0 | 1 | 175 | 206 | 177 | – | – |
|  | 5.0.1 | 1 | 177 | 208 | 176 | – | – |
| Eight tabs with videos, then closed | 5.0.0 | 1 | – | 342 | 131 | – | – |
|  | 5.0.1 | 1 | – | 344 | 131 | – | – |

What it says:
- **After 50 conversions 5.0.1 holds 189 MB, 5.0.0 608 MB.** In 5.0.0 that memory stays even after the helper has gone.
- After 80 cancelled conversions of a 43 MB clip: 260 MB against 713 MB. "Before" is high in both versions because the clip had just been stored.
- A batch of five needs about 120 MB less at its highest point.
- **Not better:** opening the popup, previews, searching and closing tabs. Both versions are equal there within what one run can show. After 500 previews both stand at about 370 MB; the browser keeps finished players until it clears them itself.
- An open side panel with nothing new: 10 messages and 16 ms of work in 15 seconds in 5.0.0, no message and 2 ms in 5.0.1.

## Pages: is anything left behind?

| Page after the test, against before | Version | JavaScript memory, MB | Nodes | Listeners |
|---|---|---|---|---|
| 100 previews | 5.0.0 | 2.74 → 2.75 | 1857 → 1857 | 126 → 126 |
|  | 5.0.1 | 2.77 → 2.77 | 1965 → 1965 | 126 → 126 |
| 300 searches | 5.0.0 | 2.33 → 2.39 | 4565 → 4565 | 100 → 100 |
|  | 5.0.1 | 2.37 → 2.42 | 4673 → 4673 | 100 → 100 |
| A web page, 20 hovers | 5.0.0 | 1.3 → 1.37 | 183 → 183 | 58 → 58 |
|  | 5.0.1 | 1.35 → 1.42 | 183 → 183 | 58 → 58 |

Nodes and listeners return to the same number, so no card, listener or preview is left behind in either version.

## Peak while one GIF is made

Median of five runs, MB, only the process that converts (`tests/gif/memory.py`):

| | 4.0.0 | 5.0.0 | 5.0.1 |
|---|---|---|---|
| 20 s at 480 px, growth at the highest point | 548 | 560 | 144 |
| 20 s at 480 px, level 2 s after | 611 | 615 | 206 |
| 4 s at 960 px, growth at the highest point | 341 | 368 | 172 |
| 4 s at 960 px, level 2 s after | 385 | 405 | 227 |

**20 GIFs one after the other**, all helper processes of the browser, median of five runs, MB:

| | 4.0.0 | 5.0.0 | 5.0.1 |
|---|---|---|---|
| before | 260 | 260 | 260 |
| highest | 949 | 977 | 462 |
| 8 s after the last one | 891 | 870 | 393 |
| 100 s after | 774 | 774 | 272 |

After 100 seconds 5.0.1 is within about 11 MB of its starting level. 4.0.0 and 5.0.0 keep about 515 MB.

## Library

JavaScript memory of the open side panel, MB, median:

| | 4.0.0 | 5.0.0 | 5.0.1 |
|---|---|---|---|
| 0 clips | 1.0 | 1.0 | 1.1 |
| 1 clips | 1.0 | 1.1 | 1.1 |
| 48 clips | 1.4 | 1.6 | 1.6 |
| 1,000 clips | 8.7 | 2.8 | 2.9 |
| 5,000 clips | 38.9 | 5.0 | 5.2 |
| 10,000 clips | – | 7.6 | 7.6 |
| 25,000 clips | – | 15.2 | 15.4 |
| 50,000 clips | – | 29.8 | 30.1 |

With few clips 5.0.1 needs up to 0.2 MB more than 4.0.0, with thousands far less. It is 0.01 to 0.2 MB more than in 5.0.0. About nine cards are built at any time in 5.0.0 and 5.0.1, whatever the size of the library.

## What was changed

| Finding in 5.0.0 | Change in 5.0.1 |
|---|---|
| The GIF maker read and decoded the clip twice and held many full pictures | One pass. The pictures of a colour table wait in reused memory, so a long clip needs no more than a short one |
| Every decoded picture that was drawn stayed in the browser's picture cache. The browser empties it only when the computer runs short | Pictures are copied out and released. After ten cancelled GIFs of a 720p clip the cache held 259 MB in 5.0.0 and 16 MB in 5.0.1 (`stress/picture-cache.txt`). With a graphics card the pictures arrive in another form; there the converter tries both ways and may still use the cache |
| The helper that converts stayed for 90 seconds after its last job | 30 seconds, and it goes at once after a cancelled job when none is waiting |
| The preview strip in Clip Studio and Focus kept full-size pictures | Small pictures only. Shared memory of the strips 184–471 MB → 2–11 MB in the clips tried |
| An open side panel asked the background for news every 1.5 seconds, so it never slept | It asks only when something is being downloaded or made. Messages in 15 idle seconds: 10 → 0 |
| At browser start the background read the whole library four times in a row | At most twice, in portions, so the saved first screen can be read in between |
| Finished or cancelled conversions could leave a temporary file | Cleaned up at the end of each job and at start. The test finds none left |

## Not measured
- Windows. Its memory counters differ; the Windows kit records what the browser there reports.
- Graphics memory with a hardware decoder or encoder. This machine has none.
- Days of real use.

## When this was measured
Before the last change to the extension, which concerns only how the list of clips is read (`background.js`, `library.js`, `popup.js`). The converter files are identical. Repeated afterwards on the extension taken out of the delivery ZIP: one endurance run with all parts, every limit kept, 50 conversions 236 → 374 → 200 MB after 100 seconds (`final-package/stress.txt`), and the library, idle and start-up benchmarks.
