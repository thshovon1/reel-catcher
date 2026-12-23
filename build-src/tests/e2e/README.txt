End-to-end tests: Chromium with Reel Catcher loaded, driving real pages. 44 checks; each suite prints PASS / FAIL lines.
The suites load a temporary copy of the extension with its page overlay open to inspection (paths.js).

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
Interface and encoder tests: see docs/TESTING.md. Suites 01 to 04 drove the 2.x popup; they are at the v2.12.4 tag.
