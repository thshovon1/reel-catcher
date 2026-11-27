# Security

## Reporting a problem

Please **don't open a public issue** for a security problem. Use GitHub's private reporting instead:
**Security** tab → **Report a vulnerability**. You'll get an answer as soon as possible.

## How Reel Catcher protects what it captures

- The page helper that keeps a copy of what players load runs in the page, but talks to the extension over a
  **private channel** taken before any page script runs (`key.js`): a page can't read what was captured or answer in
  the extension's place.
- Clip files move between a page and the library through a hidden extension frame with a **one-time pass**
  (`bridge.html`), never as something a page can request.
- Conversions run in an offscreen extension page and a worker — never on the website.
- Settings loaded from a file are checked value by value; anything unexpected is ignored.
