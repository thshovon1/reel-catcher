End-to-end tests: Chromium with Reel Catcher loaded, driving real pages (copy, paste, picker, popup, panel, GIF maker,
an Instagram-style feed). About 150 checks; each suite prints PASS / FAIL lines.

  01-foundations  private windows, length badges, What's new, after-paste timer, picker keys, Alt-only button
  02-library      previews, moving picker previews, select mode + .zip, site chips, settings page
  03-sending      copy and send to the last chat, Alt+Shift+C, several clips at once, To send basket,
                  "already sent here", progress badge, notifications
  04-panel        side panel page, drag-out payload, "toolbar button opens"
  05-studio       crop, speed, boomerang, caption, mute — checked on the files that come out
  06-feeds        the 2.6.x "wrong reel" bugs: same-length reels with identical setup bytes, players reused for the
                  next reel, invisible preloaded players stacked on the visible one, Alt+C with nothing under the
                  mouse. Served as https://www.instagram.com (mapped to a local server; nothing goes online).

Once, from the repository's root folder (needs ffmpeg and openssl):
  npm install
  npm run fixtures
  npx playwright install chromium
Then:
  npm run test:e2e           (or e.g.  node build-src/tests/e2e/run-all.js 06   for one suite)

Unit tests (no browser):  npm test
