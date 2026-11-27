# Testing

Two layers, both run by CI on every push.

## Unit tests — `npm test`

Plain Node, no browser, ~1 s. 30 tests: HLS playlists and DASH manifests (picking the right stream for a player),
MP4 fragment merging (gaps, early ends, real fragment lengths), the capture helper's memory cap, player limit and coverage,
the private channel, clip packs.

## End-to-end — `npm run test:e2e`

Chromium with the extension loaded, driving real pages. About 150 checks in six suites:

| Suite | Covers |
|---|---|
| `01-foundations` | private windows, length badges, What's new, after-paste timer, picker keys, Alt-only Copy button |
| `02-library` | hover previews and the viewer, moving picker previews, select mode + .zip, site chips, settings page |
| `03-sending` | copy and send to the last chat, Alt+Shift+C, several clips at once, To send basket, "already sent here", progress badge, notifications |
| `04-panel` | the side panel page, drag-out payload (file + DownloadURL), "the toolbar button opens" |
| `05-studio` | crop, speed, boomerang, caption, mute — checked on the files that come out (size, length, pixels, sound) |
| `06-feeds` | a reel watched while 7 more are preloaded behind it, and the 2.6.x "wrong reel" bugs on an Instagram-style feed served as `www.instagram.com` (a local server; nothing goes online) and on an ordinary site |

```bash
npm run fixtures                  # once — makes the test clips (ffmpeg) and a throwaway certificate (openssl)
npx playwright install chromium   # once
npm run test:e2e                  # everything
node build-src/tests/e2e/run-all.js 03 06     # only some suites
```

Each suite prints `PASS` / `FAIL` lines with the values it saw, so a failure says what came out instead.

### What the tests can't reach

Real Incognito windows, opening the real side panel (the browser wants a real click), dropping onto the desktop or
into desktop apps, and live chat services. Those are worth a look by hand before a release.
