# Contributing

Thanks for helping! Bug reports with a **Debug report** (popup → Debug report) are the most useful thing of all.

## Set up

```bash
npm install          # esbuild and Mediabunny for the bundles, Playwright for the browser tests
```

Load `extension/` in your browser: `chrome://extensions` → **Developer mode** → **Load unpacked**. After changing a file,
press ↻ on the extension's card and refresh the tabs you test in.

## The pieces

| Folder | What |
|---|---|
| `extension/` | The extension exactly as it is loaded and shipped |
| `build-src/` | Sources of the two bundles (`lib.js`, `proc.js`), the unit tests and the end-to-end tests |
| `tests/` | Regression checks, interface tests and encoder tests |
| `scripts/` | Build, package, version check, changelog |
| `docs/` | [Architecture](docs/ARCHITECTURE.md) · [Testing](docs/TESTING.md) |

`extension/lib.js` and `extension/proc.js` are **generated** — change `build-src/` and run `npm run build`.
CI fails if the shipped bundles are not exactly what the sources make (`npm run check:bundles`).
Smart Paste's size fitting is in `extension/fit-engine.js`, which you can edit directly.

## Before a pull request

```bash
npm test                 # unit tests (seconds)
npm run test:checks      # regression checks (seconds)
npm run check:bundles    # bundles up to date
npm run fixtures         # once: test clips (needs ffmpeg + openssl)
npm run test:e2e         # feed and Studio suites (needs: npx playwright install chromium)
```

[docs/TESTING.md](docs/TESTING.md) covers the Python interface and encoder tests, which CI also runs.

## Releasing

1. Bump the version in `extension/manifest.json` **and** `package.json`.
2. Add an entry at the top of `extension/CHANGELOG.txt` (same style as the others), then `npm run changelog`.
3. `npm run check:version`
4. On GitHub: **Releases → Draft a new release** → tag `v<version>` → **Publish**. The Release workflow checks the
   version, runs the Node tests, builds `reel-catcher-<version>.zip` and attaches it with its SHA-256. It fills in empty
   release notes from the changelog. Pre-release tags such as `v4.1.0-beta` work the same way.

## Style

Plain JavaScript, no framework, no build step for the extension itself. Messages shown to people are plain language
(no jargon, say what happened and what to do). Comments explain *why*.
