# Reel Catcher 3.0 beta regression checks

Run the following with Node 22+, Python 3, FFmpeg with libx264, and ffprobe.

```bash
cd app
node ../tests/exports.cjs
node ../tests/pastetest.cjs
node ../tests/popup.cjs
node ../tests/security_check.cjs
node ../tests/settings-test.cjs
node ../tests/studio-test.cjs
cd ..
python tests/test_fit.py extension
```

The Node checks use controlled storage, browser or DOM substitutes. The worker test runs the bundled sizing logic with FFmpeg replacing browser codecs. Optional live worker test with Python Playwright and a Chromium executable supporting H.264 and AAC encoding follows.

```bash
python tests/test_fit.py extension --browser /path/to/chromium
```

## Manual acceptance checks still needed

- Load unpacked in a fresh profile. Check the service worker console and open all extension pages. Try a narrow panel, light and dark mode, keyboard controls and reduced motion.
- Paste a disposable 26–50 MB MP4 into a test chat. Inspect the attachment, audio, duration and size before sending. Repeat below 24.99 MB and verify no re-encode. Test cancellation and switching chats during conversion. Confirm the original is unchanged.
- Verify folder export with duplicate names, a cancelled folder picker, private-window cleanup, and a ZIP round trip.
- Verify Instagram capture and ordinary Facebook photo uploads with advanced worker capture disabled.
