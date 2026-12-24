# Privacy

**Reel Catcher has no server, no account, no analytics and no tracking.** Everything it keeps stays in your browser,
on your computer.

## What is kept, and where

| What | Where | How long |
|---|---|---|
| Copied clips (the video / GIF file, its name, thumbnail, preview strip and the post's link) | The extension's own storage (IndexedDB) | Until **Auto-delete** removes it (5 min – 72 h, your choice), you delete it, or it's a ★ favourite |
| Clips copied in a **private window** | Same, marked private | Deleted when the last private window closes (and at the next start after a crash) |
| Smaller copies made for a site's size limit | Same storage, next to the clip | Deleted with the clip. When there are many, the least used go first |
| Deleted clips, under **Recently Deleted** | Same storage | 1 hour, or as long as you choose (none to 7 days) |
| Collections, tags and your Studio presets | With each clip, and in local settings | Until you remove them |
| The last 200 conversions, for the **History** page | Local settings | Until you clear it or turn it off. Never from private windows |
| Settings | The extension's local settings | Until you change or reset them |
| Up to 12 chat sites you pasted into, **only if you turn on** "Prepare smaller copies in advance" | Local settings | Until you turn it off. Never from private windows |
| "Already sent here" notes | With each clip: a **code** made from the chat's address — not the address | With the clip |
| Debug report (last 20 copy / paste attempts) and Diagnostics totals | Local settings | Until you wipe or reset them. Private-window attempts keep no page address and don't count |

**Library tools → Wipe now** (popup) or <kbd>Alt</kbd>+<kbd>Shift</kbd>+<kbd>Delete</kbd> deletes every clip, favourites included, at once.
**Settings → Privacy** can blur thumbnails, keep no names / thumbnails / links at all, and delete clips when the browser closes.

## What goes over the network

Only what a copy needs, sent straight from your browser:

- **The video you copy**, downloaded from the site that serves it (without your cookies), when it can't be taken
  from what the page already loaded.
- **RedGifs**: for RedGifs links and cards, Reel Catcher asks RedGifs' public API for the file (as the RedGifs
  website itself does).
- **Short links** (t.co) are followed once to find where they lead.
- **Version checks** — only if you enter an address in Settings → Updates. Off by default.

Nothing else is sent anywhere. There is no telemetry.

## Permissions, and why

| Permission | Why |
|---|---|
| Read and change data on all websites | Show the Copy button on any site's videos, keep a copy of what players load (for instant copies), and paste into any chat |
| `storage`, `unlimitedStorage` | Keep your clips (videos can be large) |
| `tabs`, `scripting` | Paste into the tab you're on, send a clip to your last chat, set up already-open tabs after installing |
| `contextMenus` | The right-click menu (copy this video, paste here…) |
| `alarms` | Auto-delete on time |
| `offscreen` | Convert clips (GIF, MP4) in a hidden extension page, never on the website |
| `clipboardWrite` | "Copy this frame as a picture" |
| `declarativeNetRequestWithHostAccess` | RedGifs requests made by the extension carry RedGifs' own address, as its API requires |
| `notifications` | "Copy finished" notices for tabs you're not looking at (can be turned off) |
| `sidePanel` | The clip panel beside the page |
