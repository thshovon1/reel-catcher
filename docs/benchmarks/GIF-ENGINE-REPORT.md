# GIF engine report · Reel Catcher 5.0.1

**Result, Balanced, 14 clips, same size, frame rate and length:** 27 % less time than 4.0.0 and 39 % less than 5.0.0; files 5 % smaller than 4.0.0 and 24 % smaller than 5.0.0 (geometric means). The gradient clip that had doubled in 5.0.0 is 0.72 MB: 0.65 in 4.0.0, 1.34 in 5.0.0. Extra memory for a 20-second clip: 145 MB instead of 548 and 560 MB.

All tables with ranges and trial counts: [Benchmarks](README.md). Side-by-side pictures: at the end of this page.

## 1. Where 5.0.0 lost its time
Measured before anything was changed: a CPU profile inside the browser, and a run in which each stage was switched on one by one (`tests/gif/stages.py`).

**A photo-like clip, 60 pictures, 480×270, CPU profile of 5.0.0:** 1,474 ms, of which the encoder **waited 48 %** for pictures. The rest: choosing colours for pixels 14 %, drawing pictures 9 %, LZW 8 %, reading pixels back 2 %, looking up colours 5 %, garbage collection 0.6 %, building the palette 1 %.

**Stages of 5.0.0 in ms** (each column includes the ones before it):

| Clip | Sampling pass | Decode | + resize | + copies | + read back |
|---|---|---|---|---|---|
| motion | 106 | 186 | 182 | 191 | 207 |
| gradient | 73 | 155 | 143 | 153 | 163 |
| noisy | 948 | 1,087 | 1,082 | 1,108 | 1,114 |
| photo | 411 | 483 | 468 | 482 | 499 |
| long, 20 s | 1,002 | 1,662 | 1,458 | 1,527 | 1,566 |

**What followed from that**
- 5.0.0 read the clip twice: once to sample colours, then again to convert. The first pass cost almost as much as the second on noisy and photo clips. **This was the largest single waste.**
- Resizing, copies and reading back are cheap. Work there would not have paid off.
- Garbage collection and palette building were not the problem.

**Where the bytes went:** at 5.0.0's settings, dithering and very fine colour steps made slow gradients twice as large. The steps were finer than anyone can see.

## 2. What was tried
Candidates ran on 13 clips against 4.0.0. "Seen" is the distance to the source after a slight blur, in dB: higher is better.

| Candidate | Size, 4.0.0 = 1 | Seen, dB | Decision |
|---|---|---|---|
| 5.0.0 as delivered | 1.304 | +1.13 | Starting point |
| No dithering at all | 1.235 | +1.15 | Only for drawings and noise. Gradients show steps without it |
| Coarser dither pattern (2×2) | 1.246 | +1.00 | Rejected: visible pattern |
| Decide late whether a pixel changed | 1.314 | +1.13 | Rejected: larger |
| Stop splitting colours that are too close | 1.133 | +1.15 | **Taken.** More than half of the excess gone, same quality |
| The same, much coarser | 1.095 | +0.78 | Rejected: bands |
| Let a pixel take a near colour that continues a known LZW run | 1.194 | +1.16 | **Taken** |
| Both, plus ignoring small changes measured against the source | 0.94–0.97 | +0.8–0.9 | **Taken**, tuned per kind of clip |
| Rebuilding the colours every 15 pictures | about 1.0 | | Rejected: 3.1 s instead of 1.4 s for palettes on the long clip, no gain |
| New colours only when a picture no longer fits | about 1.0 | | **Taken.** Needed for scene changes, keeps colours steady |
| More decoding ahead (message turns per picture 1 → 8) | same | same | **Taken:** long clip 22 % faster, same picture |

**Quantiser.** 5.0.1 uses variance-based splitting (a form of median cut) on colours counted at 6 bits, then four rounds that move each colour to the middle of its pixels. Octree was not built: palette building was 1 % of the time of 5.0.0, so a faster quantiser could not have helped, and octree is usually less exact. **That is a judgement, not a measurement.**

**WebAssembly** was not used. After the changes the waiting time for the decoder is the largest part, which WebAssembly cannot shorten. It would also need a build chain and a looser security policy.

**More parallel work inside one GIF** was not used: LZW and the screen comparison need the previous picture. Several GIFs do run in parallel, limited by the performance mode.

**From 4.0.0** no code was taken over. Its smaller sizes came from a coarser palette, and the "stop splitting" rule gives the same effect where it cannot be seen.

## 3. What 5.0.1 does
1. **One pass.** Pictures wait in a queue of at most 30 pictures or 32 MB. Colours come from the start of the queue and a few pictures from later in the clip.
2. **Look first.** Five pairs of pictures are measured: flat areas, slopes, detail, noise, movement, number of colours. The result picks the settings below. It is plain counting, always the same for the same clip.
3. **Colours** only as many as show. In the dark, steps are kept finer.
4. **Changed pixels only,** compared with the screen and with the source each pixel was drawn for, so slow changes cannot creep in unseen. Smallest rectangle, see-through pixels, equal pictures joined.
5. **Ordered dithering on smooth areas only.** The pattern stands still, so still areas do not flicker.
6. **LZW** with one table used for the whole clip, and the near-colour rule. The limit per pixel is small and smaller on smooth areas.
7. **Memory.** The browser kept a copy of every decoded picture that was drawn. Pictures are now copied out and released (`frame-reader.js`).
8. **Timing** is counted from the start in hundredths, so rounding never adds up. An edited GIF keeps its own uneven timing and its see-through parts.

## 4. Presets

| Preset | Size at most | Pictures per second | Exactness | For |
|---|---|---|---|---|
| Lightning | 360 px | 10 | Coarse | Quick replies |
| Balanced | 480 px | 15 | Normal | Everyday |
| High Quality | 640 px | 20 | Fine | Posts |
| Ultra | 960 px | 25 | Finest | Archive |
| Target Size | 640 px, less if needed | 20, less if needed | Normal | A limit you name |
| Custom | yours | yours | Yours | |

"Exactness" is new: before, presets differed mainly in size and frame rate. Target Size tries short samples first and checks the finished file.

## 5. Where 5.0.1 is not better
**Targets that were not fully met**
- *Size close to or below 4.0.0:* reached on average and on 11 of 14 clips. Three clips stay larger than in 4.0.0: gradient +11 %, skin tones +8 %, the 20-second clip +9 %.

**Closeness to the source.** 5.0.1 is smaller than 5.0.0 because it is a little less exact:

| Average of 14 clips | 4.0.0 | 5.0.0 | 5.0.1 |
|---|---|---|---|
| PSNR, dB (higher is better) | 35.13 | 36.28 | **36.93** |
| SSIM | 0.9561 | **0.9634** | 0.9579 |
| SSIM as seen from normal distance | 0.9909 | **0.9948** | 0.9939 |
| Flicker the source does not have (lower is better) | 0.947 | **0.803** | 0.812 |

- On smooth colour slopes (sky, night, skin) the steps between colours are easier to see than in 5.0.0. They are clean and still, where 4.0.0 shows streaks (`pictures/gradient.png`, `night.png`, `skin.png`).
- Against 4.0.0 the SSIM is lower on three clips: skin tones −.011, night −.014, the 20-second clip −.010. PSNR and flicker are better on all three.
- PSNR gains come from drawings, screen recordings and test patterns. On photo-like clips 5.0.1 is 0.5 to 1.3 dB below 5.0.0.
- If exactness matters more than size, "High Quality" and "Ultra" use finer settings.
- In one title over a gradient, 5.0.0 is slightly smoother even at "High Quality".

## 6. How it is tested
- `gif/engine_random.cjs`: 1,500 random clips, every picture decoded by FFmpeg and compared.
- `gif/engine_check.cjs`: 13 rules, among them timing, see-through parts, one pixel, scene change.
- `gif/size_test.py`: forecast against real size, target size, see-through GIFs.
- `gif/lab.py` with `metrics.py`: quality from FFmpeg's decoding, not from our own.

## Side by side

Each picture shows the part of the frame where the versions differ most from the source, twice as large.

**Gradient**

![Gradient: the source, then 4.0.0, 5.0.0 and 5.0.1 side by side](pictures/gradient.png)

**Night sky**

![Night sky: the source, then 4.0.0, 5.0.0 and 5.0.1 side by side](pictures/night.png)

**Skin tones**

![Skin tones: the source, then 4.0.0, 5.0.0 and 5.0.1 side by side](pictures/skin.png)

**Portrait**

![Portrait: the source, then 4.0.0, 5.0.0 and 5.0.1 side by side](pictures/portrait.png)

**Photo**

![Photo: the source, then 4.0.0, 5.0.0 and 5.0.1 side by side](pictures/photo.png)

**Noisy footage**

![Noisy footage: the source, then 4.0.0, 5.0.0 and 5.0.1 side by side](pictures/noisy.png)

**Drawing**

![Drawing: the source, then 4.0.0, 5.0.0 and 5.0.1 side by side](pictures/cartoon.png)

**Screen recording**

![Screen recording: the source, then 4.0.0, 5.0.0 and 5.0.1 side by side](pictures/screen.png)
