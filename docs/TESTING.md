# Testing

CI runs everything on this page for each push to `main` and each pull request.

| Layer | Command | Covers |
|---|---|---|
| Unit | `npm test` | 30 tests: HLS and DASH stream picking, MP4 fragment merging, the capture helper's limits, the private channel, clip packs |
| Regression checks | `npm run test:checks` | 23 Node scripts in [`tests/`](../tests) that drive the shipped files with stand-in browser APIs: Smart Paste limits and cancellation, exports, expiry, privacy, Focus, large libraries |
| Bundles | `npm run check:bundles` | `lib.js` and `proc.js` are exactly what `build-src/` makes |
| Interface | `python tests/browser_ui.py` | The real extension in Chromium: list, gallery, Focus, themes, privacy mode, panel widths, settings, Downloads, page capture |
| Montage | `python tests/montage_ui.py` | Preview, waveform, merging and the exported video |
| Video fitting | `python tests/test_fit.py extension --browser <chrome>` | A 42.8 MB clip through FFmpeg, then through the browser's own encoders. Checks size, length, cancellation and that the original is unchanged |
| End to end | `npm run test:e2e` | 26 Studio checks on the exported files and 18 feed checks for the "wrong reel" cases, on a local Instagram-style page and an ordinary site |

## The full suite

CI does not run these, because they take about half an hour. Run them before a release:

```bash
npm run previous                    # 4.0.0 and 5.0.0, for the upgrade tests and benchmarks
python tests/run_all.py             # every suite in its own browser profile
python tests/velocity/mutation_test.py    # deliberate faults that the tests must notice
python tests/velocity/stress_test.py      # endurance
python tests/velocity/bench_all.py  # three versions side by side, about two hours
```

They also need `pip install numpy pillow`. [`docs/benchmarks/`](benchmarks/README.md) has the results of 5.0.1.

## On Windows

[`windows/`](../windows) builds a kit that checks the extension in Chrome, Edge or Opera with an empty profile. Each release
has it as a ready ZIP file.

## Setting up

```bash
npm install
npx playwright install chromium
pip install playwright==1.63.0 && python -m playwright install chromium
npm run fixtures
```

`npm run fixtures` needs `ffmpeg` and `openssl`. It makes the test clips and a throwaway certificate. Nothing goes online.
Run the commands from the repository's root folder.

The controls that Reel Catcher draws over a page sit in a closed shadow root. The end-to-end harness loads a temporary copy
of the extension with that one flag changed, so the tests can press the buttons. The files that ship are not modified.

## What the tests can't reach

Live chat services and video sites, Windows and hardware encoders, real private windows, the browser's own side panel
frame, the folder picker, and drops onto the desktop. [`tests/README.md`](../tests/README.md) has a list to go through by
hand with disposable clips before a release.
