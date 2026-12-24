# Reel Catcher regression checks

Run the following from the repository root with Node 22+, Python 3, FFmpeg with libx264, and ffprobe.

```bash
bash tests/check.sh
python tests/test_fit.py extension
```

The Node checks use controlled storage, browser or DOM substitutes. The worker test runs the bundled sizing logic with FFmpeg replacing browser codecs. Optional live worker test with Python Playwright and a Chromium executable supporting H.264 and AAC encoding follows.

```bash
python tests/test_fit.py extension --browser /path/to/chromium
python tests/browser_ui.py
python tests/montage_ui.py
python tests/stress.py extension
```

## Manual acceptance checks still needed

- Load unpacked in a fresh profile. Check the service worker console and open all extension pages. Try a narrow panel, light and dark mode, keyboard controls and reduced motion.
- Paste a disposable 26–50 MB MP4 into a test chat. Inspect the attachment, audio, duration and size before sending. Repeat below 24.99 MB and verify no re-encode. Test cancellation and switching chats during conversion. Confirm the original is unchanged.
- Verify folder export with duplicate names, a cancelled folder picker, private-window cleanup, and a ZIP round trip.
- Verify Instagram capture and ordinary Facebook photo uploads with advanced worker capture disabled.

`npm run previous` puts 4.0.0 and 5.0.0 into `previous/`. With them, `python tests/stress.py previous/4.0.0 extension` compares two versions with 50 synthetic text pages and 1,000 metadata-only favourite records, each in a separate browser profile.

## The other folders

| Folder | What it has |
|---|---|
| [`velocity/`](velocity) | Suites for 5.0 in the real extension: capture, formats, media check, Smart Paste, downloads, library, Studio, upgrade, interface, endurance, and the three-version benchmarks. `harness.py` has the local server and the made-up clips |
| [`gif/`](gif) | The GIF maker alone: rules, random clips, quality, stages and memory |
| [`regression/`](regression) | Older checks of pasting, size limits and a stopped background script |

`python tests/run_all.py` runs every suite and writes the logs to `evidence/final/`.
