# Benchmarks: 4.0.0, 5.0.0 and 5.0.1

Written by `tests/velocity/bench_report.py` from the raw samples in [`data/`](data).

**Machine:** cloud Linux container, 4 virtual processors, 15 GB memory, no graphics card, headless Chromium 159.0.8154.112. All conversions run in software. Your computer will show other numbers.

**Method:** same clips, sizes, frame rates and durations for every version. The versions take turns inside every round, and the order is reversed every other round. The conversion benchmarks have one warm-up round that is not counted. Nothing else ran at the same time. The GIF, MP4 and memory parts ran before the last change to the extension, which only concerns how the list of clips is read; the converter files are the same. The clips were made for these tests: drawn by a program, or slow moves over free sample photos ([sources](../../tests/gif/assets/SOURCES.txt)).

**With 10 trials or fewer the 95th percentile is the largest value.**

The [engineering report](engineering-report.html) has charts and pictures: download it and open it in a browser.

The other reports: [GIF maker](GIF-ENGINE-REPORT.md) · [memory](MEMORY-PROFILE.md) · [media files](MEDIA-COMPATIBILITY.md) · [known limitations](KNOWN-LIMITATIONS.md) · [**where 5.0.1 is worse**](#where-501-is-worse)

## GIF

### 1. Time to make a GIF

480 px, 15 pictures per second, 4 seconds (the long clip: 20), Balanced, from the click to the finished clip in the library.

Median · 95th percentile · smallest–largest, seconds. Lower is better.

| | 4.0.0 | 5.0.0 | 5.0.1 | 5.0.1 vs 4.0.0 | vs 5.0.0 | Trials |
|---|---|---|---|---|---|---|
| motion | **1.03** · 1.08 · 0.93–1.08 | **1.20** · 1.34 · 1.08–1.34 | **0.82** · 1.01 · 0.72–1.01 | -21 % | -32 % | 10 |
| gradient | **0.89** · 0.98 · 0.79–0.98 | **1.14** · 1.37 · 0.99–1.37 | **0.79** · 0.87 · 0.68–0.87 | -10 % | -30 % | 10 |
| skin tones | **0.86** · 0.91 · 0.82–0.91 | **1.01** · 1.18 · 0.92–1.18 | **0.68** · 0.75 · 0.56–0.75 | -21 % | -33 % | 10 |
| noisy | **4.06** · 4.24 · 3.71–4.24 | **4.54** · 4.89 · 3.93–4.89 | **2.46** · 2.86 · 2.36–2.86 | -39 % | -46 % | 10 |
| still, small move | **0.59** · 0.64 · 0.54–0.64 | **0.64** · 0.70 · 0.54–0.70 | **0.43** · 0.54 · 0.39–0.54 | -28 % | -34 % | 10 |
| long, 20 s | **6.38** · 6.79 · 6.00–6.79 | **8.16** · 8.79 · 7.04–8.79 | **5.31** · 5.91 · 4.65–5.91 | -17 % | -35 % | 10 |
| changing frame rate | **0.80** · 0.85 · 0.75–0.85 | **1.10** · 1.18 · 0.95–1.18 | **0.64** · 0.73 · 0.56–0.73 | -20 % | -42 % | 10 |

### 2. Size of the GIF

Median · 95th percentile · smallest–largest, MB. Lower is better.

| | 4.0.0 | 5.0.0 | 5.0.1 | 5.0.1 vs 4.0.0 | vs 5.0.0 | Trials |
|---|---|---|---|---|---|---|
| motion | 0.477 | 0.523 | 0.476 | -0 % | -9 % | 10 |
| gradient | 0.648 | 1.341 | 0.718 | +11 % | -46 % | 10 |
| skin tones | 0.417 | 0.743 | 0.450 | +8 % | -39 % | 10 |
| noisy | 5.553 | 6.489 | 4.915 | -11 % | -24 % | 10 |
| still, small move | 0.011 | 0.009 | 0.007 | -31 % | -16 % | 10 |
| long, 20 s | 10.465 | 11.556 | 11.442 | +9 % | -1 % | 10 |
| changing frame rate | 0.397 | 0.422 | 0.392 | -1 % | -7 % | 10 |

Failed conversions: 0 of 210.

### 4a. Timing

| Clip | Version | Pictures in the file | Length, s |
|---|---|---|---|
| motion | 4.0.0 | 60 | 4.0 |
| motion | 5.0.0 | 60 | 4.0 |
| motion | 5.0.1 | 60 | 4.0 |
| gradient | 4.0.0 | 60 | 4.0 |
| gradient | 5.0.0 | 60 | 4.0 |
| gradient | 5.0.1 | 60 | 4.0 |
| skin tones | 4.0.0 | 60 | 4.0 |
| skin tones | 5.0.0 | 60 | 4.0 |
| skin tones | 5.0.1 | 59 | 4.0 |
| noisy | 4.0.0 | 60 | 4.0 |
| noisy | 5.0.0 | 60 | 4.0 |
| noisy | 5.0.1 | 60 | 4.0 |
| still, small move | 4.0.0 | 60 | 4.0 |
| still, small move | 5.0.0 | 60 | 4.0 |
| still, small move | 5.0.1 | 60 | 4.0 |
| long, 20 s | 4.0.0 | 300 | 20.0 |
| long, 20 s | 5.0.0 | 300 | 20.0 |
| long, 20 s | 5.0.1 | 300 | 20.0 |
| changing frame rate | 4.0.0 | 49 | 3.93 |
| changing frame rate | 5.0.0 | 49 | 3.93 |
| changing frame rate | 5.0.1 | 49 | 3.93 |

Fewer pictures at the same length means equal pictures were joined and shown longer.

### 3. Closeness to the source, 14 clips

FFmpeg decodes GIF and source. PSNR and SSIM compare every picture (every fifth of the long clip). "Seen" means after a slight blur, as at normal viewing distance. Flicker is change between pictures that the source does not have: lower is better. One file per version, because the result is the same every time.

| Clip | PSNR 4.0.0 | 5.0.0 | 5.0.1 | SSIM 4.0.0 | 5.0.0 | 5.0.1 | Seen SSIM 4.0.0 | 5.0.0 | 5.0.1 | Flicker 4.0.0 | 5.0.0 | 5.0.1 |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| motion | 34.33 | 34.31 | 37.48 | 0.9885 | 0.9895 | 0.9927 | 0.9979 | 0.9982 | 0.9990 | 0.458 | 0.436 | 0.345 |
| gradient | 35.21 | 37.15 | 36.81 | 0.9578 | 0.9619 | 0.9611 | 0.9860 | 0.9932 | 0.9899 | 1.695 | 1.189 | 1.554 |
| skin | 35.26 | 37.00 | 36.64 | 0.9642 | 0.9676 | 0.9534 | 0.9880 | 0.9936 | 0.9912 | 0.930 | 0.765 | 0.884 |
| noisy | 29.42 | 29.80 | 30.42 | 0.8677 | 0.8930 | 0.8737 | 0.9866 | 0.9900 | 0.9890 | 2.266 | 2.090 | 2.127 |
| still | 46.48 | 46.36 | 46.55 | 1.0000 | 0.9999 | 1.0000 | 1.0000 | 1.0000 | 1.0000 | 0.010 | 0.012 | 0.011 |
| long | 30.17 | 31.26 | 32.28 | 0.9449 | 0.9357 | 0.9353 | 0.9835 | 0.9899 | 0.9909 | 2.378 | 1.874 | 1.688 |
| vfr | 34.01 | 34.00 | 37.17 | 0.9875 | 0.9886 | 0.9914 | 0.9969 | 0.9971 | 0.9978 | 0.544 | 0.532 | 0.459 |
| photo | 34.53 | 36.04 | 35.18 | 0.9185 | 0.9412 | 0.9296 | 0.9907 | 0.9948 | 0.9927 | 1.301 | 1.114 | 1.211 |
| portrait | 36.03 | 37.79 | 36.74 | 0.9219 | 0.9508 | 0.9361 | 0.9788 | 0.9930 | 0.9878 | 0.682 | 0.625 | 0.660 |
| still_photo | 35.43 | 37.87 | 36.54 | 0.9607 | 0.9733 | 0.9593 | 0.9957 | 0.9978 | 0.9961 | 0.273 | 0.272 | 0.268 |
| screen | 31.29 | 31.38 | 35.32 | 0.9870 | 0.9869 | 0.9925 | 0.9963 | 0.9965 | 0.9982 | 0.741 | 0.743 | 0.525 |
| cartoon | 40.82 | 40.18 | 42.57 | 0.9948 | 0.9822 | 0.9987 | 0.9997 | 0.9996 | 0.9999 | 0.120 | 0.117 | 0.092 |
| cuts | 33.25 | 36.95 | 36.01 | 0.9267 | 0.9480 | 0.9357 | 0.9837 | 0.9899 | 0.9897 | 1.343 | 1.014 | 1.035 |
| night | 35.56 | 37.85 | 37.33 | 0.9652 | 0.9696 | 0.9511 | 0.9891 | 0.9938 | 0.9926 | 0.514 | 0.462 | 0.502 |
| **Average** | **35.13** | **36.28** | **36.93** | **0.9561** | **0.9634** | **0.9579** | **0.9909** | **0.9948** | **0.9939** | **0.947** | **0.803** | **0.812** |

### The GIF maker alone, 14 clips: time

Median · 95th percentile · smallest–largest, seconds. Lower is better.

| | 4.0.0 | 5.0.0 | 5.0.1 | 5.0.1 vs 4.0.0 | vs 5.0.0 | Trials |
|---|---|---|---|---|---|---|
| motion | **0.81** · 0.83 · 0.79–0.83 | **0.97** · 1.09 · 0.95–1.09 | **0.60** · 0.67 · 0.54–0.67 | -26 % | -38 % | 5 |
| gradient | **0.68** · 0.77 · 0.66–0.77 | **0.91** · 1.01 · 0.89–1.01 | **0.59** · 0.66 · 0.55–0.66 | -13 % | -35 % | 5 |
| skin | **0.65** · 0.76 · 0.64–0.76 | **0.83** · 0.87 · 0.79–0.87 | **0.52** · 0.58 · 0.47–0.58 | -20 % | -38 % | 5 |
| noisy | **3.48** · 3.67 · 3.34–3.67 | **3.78** · 3.86 · 3.70–3.86 | **2.01** · 2.14 · 1.99–2.14 | -42 % | -47 % | 5 |
| still | **0.47** · 0.49 · 0.44–0.49 | **0.47** · 0.50 · 0.46–0.50 | **0.35** · 0.38 · 0.32–0.38 | -25 % | -25 % | 5 |
| long | **5.66** · 5.80 · 5.33–5.80 | **6.74** · 6.93 · 6.51–6.93 | **4.31** · 4.45 · 4.29–4.45 | -24 % | -36 % | 5 |
| vfr | **0.70** · 0.75 · 0.68–0.75 | **0.91** · 0.96 · 0.78–0.96 | **0.53** · 0.58 · 0.50–0.58 | -24 % | -41 % | 5 |
| photo | **1.73** · 1.81 · 1.72–1.81 | **2.07** · 2.10 · 1.99–2.10 | **1.13** · 1.18 · 1.09–1.18 | -35 % | -45 % | 5 |
| portrait | **1.36** · 1.38 · 1.29–1.38 | **1.49** · 1.57 · 1.46–1.57 | **0.84** · 0.92 · 0.83–0.92 | -39 % | -44 % | 5 |
| still_photo | **0.85** · 0.86 · 0.79–0.86 | **1.13** · 1.19 · 0.96–1.19 | **0.57** · 0.61 · 0.54–0.61 | -32 % | -49 % | 5 |
| screen | **0.59** · 0.62 · 0.57–0.62 | **0.70** · 0.78 · 0.67–0.78 | **0.48** · 0.50 · 0.46–0.50 | -20 % | -32 % | 5 |
| cartoon | **0.57** · 0.61 · 0.54–0.61 | **0.69** · 0.75 · 0.65–0.75 | **0.43** · 0.48 · 0.40–0.48 | -24 % | -37 % | 5 |
| cuts | **1.19** · 1.25 · 1.13–1.25 | **1.55** · 1.70 · 1.47–1.70 | **0.90** · 0.97 · 0.89–0.97 | -24 % | -42 % | 5 |
| night | **0.87** · 0.89 · 0.85–0.89 | **1.01** · 1.03 · 0.96–1.03 | **0.62** · 0.65 · 0.58–0.65 | -29 % | -39 % | 5 |

### The GIF maker alone, 14 clips: size

Median · 95th percentile · smallest–largest, MB. Lower is better.

| | 4.0.0 | 5.0.0 | 5.0.1 | 5.0.1 vs 4.0.0 | vs 5.0.0 | Trials |
|---|---|---|---|---|---|---|
| motion | 0.477 | 0.523 | 0.476 | -0 % | -9 % | 5 |
| gradient | 0.648 | 1.341 | 0.718 | +11 % | -46 % | 5 |
| skin | 0.417 | 0.743 | 0.450 | +8 % | -39 % | 5 |
| noisy | 5.553 | 6.489 | 4.915 | -11 % | -24 % | 5 |
| still | 0.011 | 0.009 | 0.007 | -31 % | -16 % | 5 |
| long | 10.465 | 11.556 | 11.442 | +9 % | -1 % | 5 |
| vfr | 0.397 | 0.422 | 0.392 | -1 % | -7 % | 5 |
| photo | 2.794 | 3.433 | 2.653 | -5 % | -23 % | 5 |
| portrait | 1.434 | 1.853 | 1.403 | -2 % | -24 % | 5 |
| still_photo | 0.150 | 0.192 | 0.109 | -28 % | -43 % | 5 |
| screen | 0.556 | 0.583 | 0.529 | -5 % | -9 % | 5 |
| cartoon | 0.185 | 0.233 | 0.185 | +0 % | -21 % | 5 |
| cuts | 1.764 | 2.310 | 1.748 | -1 % | -24 % | 5 |
| night | 0.325 | 0.485 | 0.328 | +1 % | -32 % | 5 |

Geometric mean over the 14 clips:

| | 5.0.0 vs 4.0.0 | 5.0.1 vs 4.0.0 | 5.0.1 vs 5.0.0 |
|---|---|---|---|
| Time | +20 % | -27 % | -39 % |
| Size | +25 % | -5 % | -24 % |

### 4b. Timing against the source, 14 clips

| Clip | Asked, s | 4.0.0 | 5.0.0 | 5.0.1 |
|---|---|---|---|---|
| motion | 4 | 4.00 (60 pictures) | 4.00 (60 pictures) | 4.00 (60 pictures) |
| gradient | 4 | 4.00 (60 pictures) | 4.00 (60 pictures) | 4.00 (60 pictures) |
| skin | 4 | 4.00 (60 pictures) | 4.00 (60 pictures) | 4.00 (59 pictures) |
| noisy | 4 | 4.00 (60 pictures) | 4.00 (60 pictures) | 4.00 (60 pictures) |
| still | 4 | 4.00 (60 pictures) | 4.00 (60 pictures) | 4.00 (60 pictures) |
| long | 20 | 20.00 (300 pictures) | 20.00 (300 pictures) | 20.00 (300 pictures) |
| vfr | 4 | 3.93 (49 pictures) | 3.93 (49 pictures) | 3.93 (49 pictures) |
| photo | 4 | 4.00 (60 pictures) | 4.00 (60 pictures) | 4.00 (60 pictures) |
| portrait | 4 | 4.00 (60 pictures) | 4.00 (60 pictures) | 4.00 (60 pictures) |
| still_photo | 4 | 4.00 (60 pictures) | 4.00 (60 pictures) | 4.00 (60 pictures) |
| screen | 4 | 4.00 (60 pictures) | 4.00 (60 pictures) | 4.00 (60 pictures) |
| cartoon | 4 | 4.00 (60 pictures) | 4.00 (60 pictures) | 4.00 (60 pictures) |
| cuts | 4 | 4.00 (60 pictures) | 4.00 (60 pictures) | 4.00 (60 pictures) |
| night | 4 | 4.00 (60 pictures) | 4.00 (60 pictures) | 4.00 (59 pictures) |

## MP4

### 5. Time to make an MP4

4.0.0 cannot make an MP4 from a GIF on request.

Median · 95th percentile · smallest–largest, seconds. Lower is better.

| | 4.0.0 | 5.0.0 | 5.0.1 | 5.0.1 vs 4.0.0 | vs 5.0.0 | Trials |
|---|---|---|---|---|---|---|
| 720p, 10 s, to fit 2 MB | **1.50** · 1.63 · 1.40–1.63 | **1.47** · 1.66 · 1.43–1.66 | **1.52** · 1.66 · 1.37–1.66 | +1 % | +4 % | 10 |
| sound and picture, 8 s, to fit 1 MB | **2.63** · 2.84 · 2.58–2.84 | **2.62** · 5.30 · 2.57–5.30 | **1.86** · 2.00 · 1.70–2.00 | -29 % | -29 % | 10 |
| GIF to MP4 | – | **0.10** · 0.10 · 0.09–0.10 | **0.12** · 0.13 · 0.11–0.13 | – | +25 % | – / 10 / 10 |

### Size of the MP4

Median · 95th percentile · smallest–largest, MB. Lower is better.

| | 4.0.0 | 5.0.0 | 5.0.1 | 5.0.1 vs 4.0.0 | vs 5.0.0 | Trials |
|---|---|---|---|---|---|---|
| 720p, 10 s, to fit 2 MB | **1.862** · 1.865 · 1.861–1.865 | **1.863** · 1.864 · 1.861–1.864 | **1.862** · 1.864 · 1.861–1.864 | -0 % | -0 % | 10 |
| sound and picture, 8 s, to fit 1 MB | **0.987** · 0.997 · 0.977–0.997 | **0.983** · 0.996 · 0.862–0.996 | **0.951** · 0.952 · 0.948–0.952 | -4 % | -3 % | 10 |
| GIF to MP4 | – | 0.068 | 0.064 | – | -5 % | – / 10 / 10 |

### 6. Quality of the MP4, 7. sound and picture

SSIM against the source at 30 pictures per second (FFmpeg). In step: the largest distance between a flash and its beep, in ms; the source itself measures 0.4 ms.

| Test | Version | SSIM | Size in pixels | Pixel format · range | Sound | Length, s | Decodes | In step, ms |
|---|---|---|---|---|---|---|---|---|
| 720p, 10 s, to fit 2 MB | 4.0.0 | 0.92437 | 1280×720 | yuv420p · tv | aac | 10.0 | yes | – |
| sound and picture, 8 s, to fit 1 MB | 4.0.0 | 0.442897 | 854×480 | yuvj420p · pc | aac | 8.0 | yes | 0.4 |
| 720p, 10 s, to fit 2 MB | 5.0.0 | 0.924343 | 1280×720 | yuv420p · tv | aac | 10.0 | yes | – |
| sound and picture, 8 s, to fit 1 MB | 5.0.0 | 0.442875 | 854×480 | yuvj420p · pc | aac | 8.0 | yes | 0.4 |
| GIF to MP4 | 5.0.0 | 0.773232 | 240×136 | yuvj420p · pc | – | 2.0 | yes | – |
| 720p, 10 s, to fit 2 MB | 5.0.1 | 0.924348 | 1280×720 | yuv420p · tv | aac | 10.0 | yes | – |
| sound and picture, 8 s, to fit 1 MB | 5.0.1 | 0.742569 | 854×480 | yuv420p · tv | aac | 8.0 | yes | 0.4 |
| GIF to MP4 | 5.0.1 | 0.772292 | 240×136 | yuv420p · tv | – | 2.0 | yes | – |

## Library

4.0.0 was not measured with 10,000 clips and more: in the 5.0.0 benchmark it gave no result within 7 minutes. The two largest sizes have fewer trials.

### 8. Opening: first card painted

Median · 95th percentile · smallest–largest, ms. Lower is better.

| | 4.0.0 | 5.0.0 | 5.0.1 | 5.0.1 vs 4.0.0 | vs 5.0.0 | Trials |
|---|---|---|---|---|---|---|
| 1 clip | **62** · 68 · 57–68 | **68** · 71 · 58–71 | **63** · 69 · 54–69 | +1 % | -8 % | 10 |
| 48 clips | **84** · 92 · 67–92 | **81** · 96 · 68–96 | **78** · 91 · 68–91 | -8 % | -4 % | 10 |
| 1,000 clips | **487** · 538 · 427–538 | **81** · 90 · 64–90 | **74** · 84 · 61–84 | -85 % | -8 % | 10 |
| 5,000 clips | **927** · 1,187 · 874–1,187 | **77** · 104 · 61–104 | **69** · 76 · 55–76 | -93 % | -10 % | 10 |
| 10,000 clips | – | **63** · 81 · 54–81 | **63** · 70 · 46–70 | – | -0 % | – / 10 / 10 |
| 25,000 clips | – | **67** · 80 · 64–80 | **64** · 79 · 56–79 | – | -4 % | – / 3 / 3 |
| 50,000 clips | – | **71** · 82 · 64–82 | **68** · 75 · 62–75 | – | -4 % | – / 3 / 3 |

### Opening: whole library searchable

Median · 95th percentile · smallest–largest, ms. Lower is better.

| | 4.0.0 | 5.0.0 | 5.0.1 | 5.0.1 vs 4.0.0 | vs 5.0.0 | Trials |
|---|---|---|---|---|---|---|
| 1 clip | **66** · 74 · 61–74 | **73** · 78 · 66–78 | **68** · 74 · 60–74 | +3 % | -7 % | 10 |
| 48 clips | **92** · 102 · 75–102 | **99** · 105 · 81–105 | **94** · 104 · 85–104 | +2 % | -5 % | 10 |
| 1,000 clips | **500** · 569 · 431–569 | **163** · 196 · 148–196 | **162** · 206 · 139–206 | -68 % | -1 % | 10 |
| 5,000 clips | **1,047** · 1,484 · 990–1,484 | **391** · 426 · 368–426 | **362** · 408 · 327–408 | -65 % | -7 % | 10 |
| 10,000 clips | – | **609** · 698 · 546–698 | **608** · 646 · 551–646 | – | -0 % | – / 10 / 10 |
| 25,000 clips | – | **1,417** · 1,438 · 1,266–1,438 | **1,504** · 1,529 · 1,382–1,529 | – | +6 % | – / 3 / 3 |
| 50,000 clips | – | **2,798** · 3,043 · 2,614–3,043 | **2,515** · 2,886 · 2,450–2,886 | – | -10 % | – / 3 / 3 |

### 9. Typing in search

Median · 95th percentile · smallest–largest, ms. Lower is better.

| | 4.0.0 | 5.0.0 | 5.0.1 | 5.0.1 vs 4.0.0 | vs 5.0.0 | Trials |
|---|---|---|---|---|---|---|
| 48 clips | **11.6** · 13.8 · 8.9–13.8 | **11.5** · 14.6 · 9.3–14.6 | **11.8** · 12.1 · 11.4–12.1 | +1 % | +3 % | 10 |
| 1,000 clips | **13.8** · 16.8 · 11.2–16.8 | **12.1** · 13.8 · 10.2–13.8 | **11.6** · 12.8 · 8.1–12.8 | -16 % | -4 % | 10 |
| 5,000 clips | **17.7** · 39.7 · 12.7–39.7 | **11.8** · 14.0 · 9.1–14.0 | **11.8** · 13.4 · 9.4–13.4 | -33 % | +0 % | 10 |
| 10,000 clips | – | **11.2** · 12.8 · 9.3–12.8 | **10.8** · 13.1 · 7.9–13.1 | – | -4 % | – / 10 / 10 |
| 25,000 clips | – | **13.8** · 13.9 · 12.0–13.9 | **11.1** · 13.5 · 9.1–13.5 | – | -20 % | – / 3 / 3 |
| 50,000 clips | – | **10.7** · 12.0 · 9.0–12.0 | **11.7** · 14.5 · 10.1–14.5 | – | +9 % | – / 3 / 3 |

### 10. Clearing the search

Median · 95th percentile · smallest–largest, ms. Lower is better.

| | 4.0.0 | 5.0.0 | 5.0.1 | 5.0.1 vs 4.0.0 | vs 5.0.0 | Trials |
|---|---|---|---|---|---|---|
| 48 clips | **20.3** · 23.3 · 18.0–23.3 | **18.1** · 18.8 · 17.9–18.8 | **18.2** · 19.1 · 17.6–19.1 | -10 % | +1 % | 10 |
| 1,000 clips | **207.8** · 257.1 · 180.9–257.1 | **18.3** · 18.5 · 17.1–18.5 | **18.2** · 19.2 · 17.2–19.2 | -91 % | -0 % | 10 |
| 5,000 clips | **102.9** · 137.9 · 80.3–137.9 | **17.8** · 18.8 · 17.5–18.8 | **18.2** · 18.8 · 17.6–18.8 | -82 % | +2 % | 10 |
| 10,000 clips | – | **17.8** · 18.6 · 17.5–18.6 | **17.9** · 18.6 · 17.7–18.6 | – | +1 % | – / 10 / 10 |
| 25,000 clips | – | **17.8** · 17.9 · 17.5–17.9 | **17.6** · 17.9 · 17.3–17.9 | – | -1 % | – / 3 / 3 |
| 50,000 clips | – | **18.0** · 18.2 · 17.8–18.2 | **17.7** · 17.9 · 17.4–17.9 | – | -2 % | – / 3 / 3 |

### 11. Scrolling

Median · 95th percentile · smallest–largest, pictures per second. Higher is better.

| | 4.0.0 | 5.0.0 | 5.0.1 | 5.0.1 vs 4.0.0 | vs 5.0.0 | Trials |
|---|---|---|---|---|---|---|
| 48 clips | **60.0** · 60.0 · 60.0–60.0 | **60.0** · 60.0 · 60.0–60.0 | **60.0** · 60.0 · 60.0–60.0 | +0 % | +0 % | 10 |
| 1,000 clips | **49.7** · 52.4 · 46.8–52.4 | **60.0** · 60.0 · 60.0–60.0 | **60.0** · 60.0 · 60.0–60.0 | +21 % | +0 % | 10 |
| 5,000 clips | **14.3** · 15.0 · 10.3–15.0 | **60.0** · 60.0 · 60.0–60.0 | **60.0** · 60.0 · 60.0–60.0 | +321 % | +0 % | 10 |
| 10,000 clips | – | **60.0** · 60.0 · 60.0–60.0 | **60.0** · 60.0 · 60.0–60.0 | – | +0 % | – / 10 / 10 |
| 25,000 clips | – | 60.0 | **60.0** · 60.0 · 60.0–60.0 | – | +0 % | – / 3 / 3 |
| 50,000 clips | – | **60.0** · 60.0 · 60.0–60.0 | **60.0** · 60.0 · 60.0–60.0 | – | +0 % | – / 3 / 3 |

### JavaScript memory of the page (not the whole process)

Median · 95th percentile · smallest–largest, MB. Lower is better.

| | 4.0.0 | 5.0.0 | 5.0.1 | 5.0.1 vs 4.0.0 | vs 5.0.0 | Trials |
|---|---|---|---|---|---|---|
| 0 clips | **1.0** · 1.0 · 1.0–1.0 | **1.0** · 1.0 · 1.0–1.0 | **1.1** · 1.1 · 1.1–1.1 | +6 % | +1 % | 10 |
| 1 clip | **1.0** · 1.0 · 1.0–1.0 | **1.1** · 1.1 · 1.1–1.1 | **1.1** · 1.1 · 1.1–1.1 | +8 % | +1 % | 10 |
| 48 clips | **1.4** · 1.4 · 1.4–1.4 | **1.6** · 1.6 · 1.6–1.6 | **1.6** · 1.6 · 1.6–1.6 | +12 % | +1 % | 10 |
| 1,000 clips | **8.7** · 8.7 · 8.7–8.7 | **2.8** · 2.8 · 2.8–2.8 | **2.9** · 2.9 · 2.8–2.9 | -67 % | +1 % | 10 |
| 5,000 clips | **38.9** · 39.0 · 38.9–39.0 | **5.0** · 5.1 · 5.0–5.1 | **5.2** · 5.2 · 4.9–5.2 | -87 % | +3 % | 10 |
| 10,000 clips | – | **7.6** · 7.6 · 7.5–7.6 | **7.6** · 7.7 · 7.6–7.7 | – | +1 % | – / 10 / 10 |
| 25,000 clips | – | **15.2** · 15.2 · 15.2–15.2 | **15.4** · 15.4 · 15.4–15.4 | – | +1 % | – / 3 / 3 |
| 50,000 clips | – | **29.8** · 29.9 · 29.8–29.9 | **30.1** · 30.1 · 30.1–30.1 | – | +1 % | – / 3 / 3 |

### Cards in the page

Median · 95th percentile · smallest–largest, cards. Lower is better.

| | 4.0.0 | 5.0.0 | 5.0.1 | 5.0.1 vs 4.0.0 | vs 5.0.0 | Trials |
|---|---|---|---|---|---|---|
| 0 clips | 0 | 0 | 0 | – | – | 10 |
| 1 clip | 1 | 1 | 1 | +0 % | +0 % | 10 |
| 48 clips | 48 | 9 | 9 | -81 % | +0 % | 10 |
| 1,000 clips | 1,000 | 9 | 9 | -99 % | +0 % | 10 |
| 5,000 clips | **3,620** · 4,120 · 3,120–4,120 | 9 | 9 | -100 % | +0 % | 10 |
| 10,000 clips | – | 9 | 9 | – | +0 % | – / 10 / 10 |
| 25,000 clips | – | 9 | 9 | – | +0 % | – / 3 / 3 |
| 50,000 clips | – | 9 | 9 | – | +0 % | – / 3 / 3 |

### 8b. Opening after a browser start: first card

The browser was closed and started anew before every trial, so nothing was ready in memory. In the first seconds the background reads the library, so it matters how soon the panel is opened.

Median · 95th percentile · smallest–largest, ms. Lower is better.

| | 4.0.0 | 5.0.0 | 5.0.1 | 5.0.1 vs 4.0.0 | vs 5.0.0 | Trials |
|---|---|---|---|---|---|---|
| 5,000 clips, opened at once | – | **144** · 163 · 122–163 | **143** · 174 · 116–174 | – | -1 % | – / 10 / 10 |
| 5,000 clips, opened after 1.5 s | – | **104** · 119 · 93–119 | **102** · 110 · 90–110 | – | -2 % | – / 10 / 10 |
| 10,000 clips, opened at once | – | **270** · 284 · 225–284 | **149** · 167 · 122–167 | – | -45 % | – / 10 / 10 |
| 10,000 clips, opened after 1.5 s | – | **100** · 143 · 87–143 | **100** · 116 · 84–116 | – | +0 % | – / 10 / 10 |

### Opening after a browser start: whole library searchable

The browser was closed and started anew before every trial, so nothing was ready in memory. In the first seconds the background reads the library, so it matters how soon the panel is opened.

Median · 95th percentile · smallest–largest, ms. Lower is better.

| | 4.0.0 | 5.0.0 | 5.0.1 | 5.0.1 vs 4.0.0 | vs 5.0.0 | Trials |
|---|---|---|---|---|---|---|
| 5,000 clips, opened at once | – | **651** · 710 · 584–710 | **528** · 567 · 466–567 | – | -19 % | – / 10 / 10 |
| 5,000 clips, opened after 1.5 s | – | **434** · 461 · 386–461 | **396** · 472 · 375–472 | – | -9 % | – / 10 / 10 |
| 10,000 clips, opened at once | – | **1,224** · 1,439 · 1,124–1,439 | **1,054** · 1,233 · 978–1,233 | – | -14 % | – / 10 / 10 |
| 10,000 clips, opened after 1.5 s | – | **632** · 738 · 575–738 | **666** · 836 · 616–836 | – | +5 % | – / 10 / 10 |

### Opening an empty library

Median · 95th percentile · smallest–largest, ms. Lower is better.

| | 4.0.0 | 5.0.0 | 5.0.1 | 5.0.1 vs 4.0.0 | vs 5.0.0 | Trials |
|---|---|---|---|---|---|---|
| no clips | **59** · 67 · 47–67 | **62** · 72 · 57–72 | **64** · 79 · 53–79 | +8 % | +2 % | 10 |

## Processor and memory

### 12. Side panel open, nothing happening

Median · 95th percentile · smallest–largest, ms of processor time per second. Lower is better.

| | 4.0.0 | 5.0.0 | 5.0.1 | 5.0.1 vs 4.0.0 | vs 5.0.0 | Trials |
|---|---|---|---|---|---|---|
| 12 clips | **7.5** · 8.0 · 6.5–8.0 | **9.0** · 9.5 · 8.5–9.5 | **5.5** · 6.0 · 4.5–6.0 | -27 % | -39 % | 5 |

### 13. and 14. Memory, 20 GIFs one after the other

All browser processes together, shared memory counted once (PSS). This is not the JavaScript memory.

Median · 95th percentile · smallest–largest, MB. Lower is better.

| | 4.0.0 | 5.0.0 | 5.0.1 | 5.0.1 vs 4.0.0 | vs 5.0.0 | Trials |
|---|---|---|---|---|---|---|
| before | **260** · 261 · 259–261 | **260** · 261 · 258–261 | **260** · 262 · 258–262 | +0 % | +0 % | 5 |
| highest | **949** · 960 · 938–960 | **977** · 984 · 975–984 | **462** · 470 · 439–470 | -51 % | -53 % | 5 |
| 8 s after the last one | **891** · 894 · 876–894 | **870** · 945 · 853–945 | **393** · 408 · 386–408 | -56 % | -55 % | 5 |
| 100 s after | **774** · 775 · 773–775 | **774** · 775 · 773–775 | **272** · 272 · 270–272 | -65 % | -65 % | 5 |

### 20. Batch: time for the 20 GIFs

Median · 95th percentile · smallest–largest, seconds. Lower is better.

| | 4.0.0 | 5.0.0 | 5.0.1 | 5.0.1 vs 4.0.0 | vs 5.0.0 | Trials |
|---|---|---|---|---|---|---|
| 20 GIFs | **14.2** · 15.6 · 13.4–15.6 | **20.7** · 22.0 · 19.5–22.0 | **14.3** · 14.6 · 13.6–14.6 | +0 % | -31 % | 5 |

### Memory of the converting process while it makes one GIF

Median · 95th percentile · smallest–largest, MB. Lower is better.

| | 4.0.0 | 5.0.0 | 5.0.1 | 5.0.1 vs 4.0.0 | vs 5.0.0 | Trials |
|---|---|---|---|---|---|---|
| 20 s at 480 px, growth at the highest point | **548** · 571 · 538–571 | **560** · 565 · 547–565 | **144** · 187 · 139–187 | -74 % | -74 % | 5 |
| 20 s at 480 px, level 2 s after | **611** · 618 · 601–618 | **615** · 618 · 603–618 | **206** · 233 · 154–233 | -66 % | -66 % | 5 |
| 4 s at 960 px, growth at the highest point | **341** · 361 · 306–361 | **368** · 379 · 332–379 | **172** · 185 · 159–185 | -50 % | -53 % | 5 |
| 4 s at 960 px, level 2 s after | **385** · 391 · 376–391 | **405** · 412 · 391–412 | **227** · 236 · 221–236 | -41 % | -44 % | 5 |

## Reliability and flow

### 15. From Cancel to the answer

Median · 95th percentile · smallest–largest, ms. Lower is better.

| | 4.0.0 | 5.0.0 | 5.0.1 | 5.0.1 vs 4.0.0 | vs 5.0.0 | Trials |
|---|---|---|---|---|---|---|
| 20 s GIF | **38.8** · 49.4 · 34.7–49.4 | **2.8** · 3.7 · 2.4–3.7 | **2.1** · 3.9 · 1.8–3.9 | -95 % | -24 % | 4 |

Work files left after the cancels: 4.0.0: 0, 5.0.0: 0, 5.0.1: 0.

### 16. The same GIF asked for twice

Median · 95th percentile · smallest–largest, ms. Lower is better.

| | 4.0.0 | 5.0.0 | 5.0.1 | 5.0.1 vs 4.0.0 | vs 5.0.0 | Trials |
|---|---|---|---|---|---|---|
| first time | **464.0** · 487.6 · 441.8–487.6 | **670.7** · 708.8 · 629.6–708.8 | **493.8** · 520.4 · 437.6–520.4 | +6 % | -26 % | 4 |
| second time | **475.9** · 504.5 · 454.3–504.5 | **7.8** · 9.9 · 6.7–9.9 | **8.0** · 11.1 · 4.2–11.1 | -98 % | +1 % | 4 |

GIFs in the library afterwards: 4.0.0: 2, 5.0.0: 1, 5.0.1: 1.

### 20. Batch: five GIFs asked for at once

Median · 95th percentile · smallest–largest, seconds. Lower is better.

| | 4.0.0 | 5.0.0 | 5.0.1 | 5.0.1 vs 4.0.0 | vs 5.0.0 | Trials |
|---|---|---|---|---|---|---|
| 5 GIFs | **1.73** · 1.89 · 1.73–1.89 | **1.87** · 1.96 · 1.83–1.96 | **1.34** · 1.43 · 1.29–1.43 | -23 % | -28 % | 3 / 4 / 4 |

### 17. MP4, GIF, MP4, GIF of one clip on a page: complete copies fetched by the extension

4.0.0 has one button, so its format setting was switched between the clicks.

Median · 95th percentile · smallest–largest, count and thousand bytes. Lower is better.

| | 4.0.0 | 5.0.0 | 5.0.1 | 5.0.1 vs 4.0.0 | vs 5.0.0 | Trials |
|---|---|---|---|---|---|---|
| copies | 1 | 1 | 1 | +0 % | +0 % | 10 |
| bytes, thousand | 159 | 159 | 159 | +0 % | +0 % | 10 |

Stored afterwards: 4.0.0: mp4, 5.0.0: gif + mp4, 5.0.1: gif + mp4.

### 18. Downloads that go wrong

`download_test.py` of 5.0.1 against each version. It was written for 5.0.1, so failures of the older versions include functions they do not have.

| Version | Passed | Failed | Remark |
|---|---|---|---|
| 4.0.0 | 0 | 0 | The test could not continue after that |
| 5.0.0 | 30 | 13 |  |
| 5.0.1 | 42 | 0 |  |

### 19. Smart Paste, from the command to the attached file

Median · 95th percentile · smallest–largest, ms. Lower is better.

| | 4.0.0 | 5.0.0 | 5.0.1 | 5.0.1 vs 4.0.0 | vs 5.0.0 | Trials |
|---|---|---|---|---|---|---|
| fits already (0.4 MB) | **148** · 155 · 138–155 | **155** · 172 · 148–172 | **170** · 187 · 162–187 | +15 % | +10 % | 10 |
| made to fit 2 MB | **1,422** · 1,489 · 1,244–1,489 | **1,426** · 1,455 · 1,357–1,455 | **1,412** · 1,486 · 1,306–1,486 | -1 % | -1 % | 10 |

Attached within the limit: 4.0.0: 20 of 20, 5.0.0: 20 of 20, 5.0.1: 20 of 20.

## Where 5.0.1 is worse

Every row above where the median of 5.0.1 is more than 3 % worse than an older version. "Clear" means that the two ranges do not overlap at all.

| Measure | Case | Compared with | Before | 5.0.1 | Change | Clear |
|---|---|---|---|---|---|---|
| 2. Size of the GIF | gradient | 4.0.0 | 0.648 | 0.718 MB | +11 % | yes |
| 2. Size of the GIF | skin tones | 4.0.0 | 0.417 | 0.450 MB | +8 % | yes |
| 2. Size of the GIF | long, 20 s | 4.0.0 | 10.5 | 11.4 MB | +9 % | yes |
| The GIF maker alone, 14 clips: size | gradient | 4.0.0 | 0.648 | 0.718 MB | +11 % | yes |
| The GIF maker alone, 14 clips: size | skin | 4.0.0 | 0.417 | 0.450 MB | +8 % | yes |
| The GIF maker alone, 14 clips: size | long | 4.0.0 | 10.5 | 11.4 MB | +9 % | yes |
| 5. Time to make an MP4 | 720p, 10 s, to fit 2 MB | 5.0.0 | 1.466 | 1.518 seconds | +4 % | no |
| 5. Time to make an MP4 | GIF to MP4 | 5.0.0 | 0.096 | 0.120 seconds | +25 % | yes |
| Opening: whole library searchable | 25,000 clips | 5.0.0 | 1,416.9 | 1,503.9 ms | +6 % | no |
| 9. Typing in search | 50,000 clips | 5.0.0 | 10.7 | 11.7 ms | +9 % | no |
| JavaScript memory of the page (not the whole process) | 0 clips | 4.0.0 | 0.988 | 1.051 MB | +6 % | yes |
| JavaScript memory of the page (not the whole process) | 1 clip | 4.0.0 | 1.022 | 1.106 MB | +8 % | yes |
| JavaScript memory of the page (not the whole process) | 48 clips | 4.0.0 | 1.445 | 1.612 MB | +12 % | yes |
| Opening after a browser start: whole library searchable | 10,000 clips, opened after 1.5 s | 5.0.0 | 632.1 | 665.5 ms | +5 % | no |
| Opening an empty library | no clips | 4.0.0 | 59.2 | 64.0 ms | +8 % | no |
| 16. The same GIF asked for twice | first time | 4.0.0 | 464.0 | 493.8 ms | +6 % | no |
| 19. Smart Paste, from the command to the attached file | fits already (0.4 MB) | 4.0.0 | 147.5 | 169.9 ms | +15 % | yes |
| 19. Smart Paste, from the command to the attached file | fits already (0.4 MB) | 5.0.0 | 154.7 | 169.9 ms | +10 % | no |

GIF quality below an older version (SSIM by more than .002, PSNR by more than .2 dB, flicker by more than 3 %):

| Clip | Compared with | Measure | Before | 5.0.1 |
|---|---|---|---|---|
| gradient | 5.0.0 | seen_ssim | 0.9932 | 0.9899 |
| gradient | 5.0.0 | psnr | 37.15 | 36.81 |
| skin | 4.0.0 | ssim | 0.9642 | 0.9534 |
| skin | 5.0.0 | ssim | 0.9676 | 0.9534 |
| skin | 5.0.0 | seen_ssim | 0.9936 | 0.9912 |
| skin | 5.0.0 | psnr | 37 | 36.64 |
| noisy | 5.0.0 | ssim | 0.893 | 0.8737 |
| long | 4.0.0 | ssim | 0.9449 | 0.9353 |
| photo | 5.0.0 | ssim | 0.9412 | 0.9296 |
| photo | 5.0.0 | seen_ssim | 0.9948 | 0.9927 |
| photo | 5.0.0 | psnr | 36.04 | 35.18 |
| portrait | 5.0.0 | ssim | 0.9508 | 0.9361 |
| portrait | 5.0.0 | seen_ssim | 0.993 | 0.9878 |
| portrait | 5.0.0 | psnr | 37.79 | 36.74 |
| still_photo | 5.0.0 | ssim | 0.9733 | 0.9593 |
| still_photo | 5.0.0 | psnr | 37.87 | 36.54 |
| cuts | 5.0.0 | ssim | 0.948 | 0.9357 |
| cuts | 5.0.0 | psnr | 36.95 | 36.01 |
| night | 4.0.0 | ssim | 0.9652 | 0.9511 |
| night | 5.0.0 | ssim | 0.9696 | 0.9511 |
| night | 5.0.0 | psnr | 37.85 | 37.33 |
| gradient | 5.0.0 | flicker | 1.189 | 1.554 |
| skin | 5.0.0 | flicker | 0.7647 | 0.8842 |
| photo | 5.0.0 | flicker | 1.114 | 1.211 |
| portrait | 5.0.0 | flicker | 0.6251 | 0.6599 |
| night | 5.0.0 | flicker | 0.462 | 0.5017 |

## Not measured

- Windows, Opera, a graphics card, hardware encoders, power use.
- Real clips and real sites.
- Animations inside pages other than the test pages.

