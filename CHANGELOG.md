# Changelog

Every version of Reel Catcher, newest first. The source is [`extension/CHANGELOG.txt`](extension/CHANGELOG.txt) —
the extension shows it on its **What's new** page. Regenerate this file with `npm run changelog`.

## [5.0.1] — Faster GIFs, safer files

### GIFs

- The GIF maker is new inside: quicker, with far less memory on long clips and smaller files for most clips at the same size and frame rate.
- It looks at a few pictures of the clip first and adapts to drawings, screen recordings, gradients, noise and small movements. Your own choices always win.
- Animated GIFs keep their see-through background and their exact timing when they are edited.
- Target size takes short samples first, then checks the finished file.

### MP4

- Downloads shows what is in a video and what other programs may have trouble with. Compatible MP4 changes only what is needed, or rebuilds the file if you ask.
- Resized, cropped and captioned videos keep their colours in every player. Muting no longer touches the picture.
- Edits keep 24, 50 or 60 pictures per second, work at every picture size and mix 5.1 sound properly.
- Silent loops are labelled MP4, ordinary videos Video. On small players the one button names its format too.

### Paste

- The clip goes to the chat you are typing in, also when it is a frame inside the page.
- Disabled, profile picture, document and folder fields are never used. If a form is unclear, or a file is already chosen there, you are asked.
- If the conversation changes while a file is being prepared, nothing is attached and your clip is kept.

### Downloads

- An incomplete file is noticed when the file or the site shows it, and fetched again. Wrong or short pieces are refused.
- The same file asked for twice travels once. Busy sites are given the time they ask for, and expired links say so.
- Settings scroll while the Download button stays in reach.

### Library and upgrade

- Clips joined by the upgrade keep the tags, collection and name of every file. An undo gives each its own back.
- Deleting a video you did not save no longer takes its saved GIF along.
- Settings backups include the file name template and your collections.

### Speed and memory

- The first cards of a very large library appear at once, also after many changes. An open side panel lets the background rest.
- Preview strips need a small part of the memory they used before.

### Privacy

- A web page cannot use Reel Catcher's private channel during a copy. RedGifs clips of a private window stay out of normal windows.

### Interface

- The first hover and the first shortcut on a page follow your settings.
- After you press Enter on a card, the keyboard stays on that card.
- A recorded WebM is called WebM instead of MP4, and can be pasted as a real MP4.
- The buttons of a clip no longer cover each other in a narrow side panel.
- Narrow windows and 125 or 150 % scaling, larger targets, visible keyboard focus and roomier messages.

## [5.0.0] — Velocity

### Formats

- Choose MP4 or GIF on the video itself. The file is always what the button says, and the choice never changes your settings.
- One clip holds all its versions. Switch, paste, save or remove each one on its own. Capture both saves MP4 and GIF from one download.
- A native GIF can become an MP4, and an MP4 a GIF, without reloading the page or downloading again.
- Dual, Compact, Adaptive or the 4.0 buttons, with their own position on every site. They stay clickable in full screen.

### Library

- Only the cards near the screen are built, so thousands of clips open, search and scroll quickly.
- Filter by format, collection and several tags. Press Ctrl+Shift+P for the command list.
- Convert or label many clips at once, with progress, cancel and retry.
- The new Library manager has collections, duplicates with undo, Recently Deleted, storage, history and backup.

### Clip Studio 2.0

- Trim by frame, crop, turn, mirror, change speed, reverse, boomerang, volume and up to 8 text layers with their own times.
- After shows exactly what the export will show, and Hear it plays the exported sound. Both sizes are measured before you export.
- Sound keeps its pitch when the speed changes. It is never dropped without asking you.
- Export as GIF or MP4, and save your own presets.

### GIFs and conversion

- New GIF maker with Lightning, Balanced, High quality, Ultra, Target size and Custom.
- Eco, Balanced and Performance modes set how much work runs at once.

### Paste

- Paste as original, GIF, MP4, silent loop, compressed or muted MP4, with a rule for each site. An optional question shows sizes and sound first.

### Downloads

- Cut downloads continue where they stopped when the server can prove the file is the same. Pause, resume, speed and limits per site.
- Export one format or every version, with a rule for missing ones. Files saved to a folder are read back and compared.

### Safety

- Settings backups have a version, a preview and an undo. Packs keep the versions of a clip together and check every file.
- The upgrade only adds links between versions of the same post. It can be undone, and 4.0.0 can still open the library.
- If the browser keeps running the previous background script after you replace the folder, opening Reel Catcher reloads it once.

## [4.0.0] — Adaptive interface

### Library and Gallery

- Large libraries show the first results while remaining cards load.
- Choose a layout beside Search. Change themes in Quick settings, including the new Midnight palette.

### Focus

- Open a thumbnail, browse nearby clips and paste directly from the preview. Escape returns to your results.

### Smart Paste

- Check the editor form and each file type before assigning attachments. Use explicit drop for sites that ignore paste.
- Reduce resolution on oversized retries and retain original audio when AAC encoding is unavailable.
- Check the active site's configured size limit above Paste.

## [3.1.1] — Performance

### Browsing and exports

- Ordinary pages defer capture tools until you point at media or invoke an extension action.
- Reduced work while hovering over stationary video, searching the library and packing downloads.

## [3.1.0] — Capture and Studio

### Capture

- Scan this page with Capture, choose available sources and retry failed downloads. Use Save over a player for a single file.
- Enable the floating dock in Settings for recent clips, previews and drag preparation.

### Paste and library

- Choose a compression profile, check MP4 compatibility and compare file sizes.
- Review exact duplicates and similar thumbnails, or save audio as WAV in Downloads.

### Studio

- Save a frame as PNG or assemble ranges in Montage. Add music, text, colour and a fixed mask before export.

## [3.0.1] — Hybrid

### Interface

- Obsidian and Porcelain share a new layout and follow your system appearance by default.
- The Paste button shows which visible clip Enter will use. Search to narrow the list or use the clipboard icon on a row.
- Find Download original under the three dots. Saved contains your favourites.
- The side panel, clip picker, capture controls, settings, downloads and studio use the updated styling.
- Reduced motion disables automatic hover playback.

## [3.0.0] — Smart Paste and a redesigned library

### Library

- Switch between list and grid, search across clip types, and use the side panel while browsing.
- Choose a theme and accent in Settings. Open Downloads for collections, filename templates, ZIP and folder export.

### Smart Paste

- Facebook and Messenger pastes default to 24.99 MB per file. A smaller site rule takes priority.
- A failed conversion stops the paste. Enable advance preparation only if you want recent destination domains kept locally.

### Studio

- Zoom the timeline, undo and redo edits, and apply GIF presets.

### Privacy and compatibility

- Recheck the destination before attaching files, clean up fitted copies on expiry and restrict private clip visibility.
- Preserve Facebook worker compatibility and recognize HotPlot episode pages. Stop instant copy on encrypted playlists.

## [2.12.4] — Sending pictures in Facebook chat was slow

### Fixed

- The worker helper (hookw.js) replaced every background worker a site started with its own copy. Facebook's chat prepares and uploads pictures in workers started from a temporary blob address that it deletes right away; the replacement loaded that address a moment later, found it gone, and the site's worker never started — so sending pictures hung until Facebook recovered. Module workers (a newer kind) also failed or lost their first messages.
  - "Capture inside page workers" is now OFF by default (Settings → Copying, marked advanced). It only helps with a few rare video players — not Instagram, Facebook, X or Reddit — and changing how every site starts its workers is too risky to have on for everyone. (New setting name, so it is off after updating even if the old switch was on; a settings file saved by an older version leaves it off.)
  - When switched on: deleting a blob address that a replacement worker still has to load waits up to 30 s, and module workers are never touched.
- Hovering a video on Facebook / Instagram could freeze the page for ~0.1 s (in a chat, the post link was searched for in the whole message list — and since 2.12.0 that runs again whenever a player's stream changes). It now looks only in the small block around the video.

### Checked

- In Chromium with the default page helper, a page behaves exactly as without the extension: workers started in every usual way (incl. a blob address revoked at once, module workers, nested), uploads with progress, XHR/fetch response types, pictures, parsers. A 40 000-element chat page shows no long tasks while the mouse moves. The packed extension, loaded into Chromium: the helper registered without hookw.js, Facebook's worker pattern works.
- Unit tests: all pass.

## [2.12.3] — Instagram: reels that could only be recorded

### Fixed

- Instagram (and other feeds): some reels couldn't be copied even after watching them to the end — only recording worked ("not fully loaded yet", "cannot tell which manifest is this player's"). A feed loads the reel you watch early, then keeps preloading the next ones; the page helper keeps the 6 players fed most recently, so the reel on screen was dropped — and with it its setup bytes, which the reel's later parts never repeat. Now the reel playing on screen (and the one being fed) is never dropped, and a dropped player keeps its setup bytes: its later parts still count, and the direct (DASH) download can still find its file.

## [2.12.2] — Safer saved links

### Fixed

- A page could make a clip's saved "original post" link a javascript: address (with a fake Reddit post), which "paste the link" (Alt+Enter) would then have pasted into a chat. Only web links (http / https) are kept now.

## [2.12.1] — Tidier To send bar

### Fixed

- Popup and side panel: in a narrow panel the "To send" bar's buttons broke over two lines ("Paste all here", and the arrow of "→ chat" above its name). The buttons now stay on one line, move to a second row when there is no room, and a long chat name is cut short with "…" (the full name shows when you point at it).

## [2.12.0] — Sturdier feed copying, tests you can run

### Fixed

- A player that hands over its sound (or picture) as one long piece was taken for "not fully loaded yet": the check guessed every piece to be about 2 s long. It now reads how long each piece really plays, so such a clip is copied at once instead of being recorded in real time — and a real gap is still found.
- Instagram / Facebook: for up to a second after a player was reused for the next reel, it could still be taken for the old one ("✓ Copied" on a new reel; clicking it selected the old reel). The post a player belongs to is now looked up again whenever its stream changes, and always when a copy starts.

### Tests

- End-to-end tests (build-src/tests/e2e, see its README): Chromium with Reel Catcher loaded drives real pages for everything added in 2.7–2.11 and for the 2.6.x feed bugs — an Instagram-style feed (served as www.instagram.com, locally) with same-length reels whose setup bytes are identical, players reused for the next reel, invisible preloaded players stacked on the visible one, and Alt+C with nothing under the mouse; the same on an ordinary site. make-fixtures.sh makes the test clips; run-all.js runs everything.
- Unit tests: 2 new (pieces that say how long they play: complete, gap, early end) — 28 in all.

## [2.11.0] — Clip studio in the GIF maker

### New

- The GIF maker has a Studio row of tools, for GIFs and for "Save part as video":
  - Crop: 1:1, 4:5, 9:16 or 16:9 — a frame appears on the video; drag it to choose what stays. (A 9:16 reel cropped to 1:1 or 4:5 shows much bigger in chats.)
  - Speed: 0.5×, 1×, 1.5×, 2×. The preview plays at that speed.
  - ⇄ Boomerang: plays forward, then backward — a seamless loop (twice as long). The preview does it too.
  - Caption: text on the picture, top or bottom, S / M / L — white with a black outline, wrapped to the width (up to 3 lines). Shown live on the video while you type.
  - 🔇 Mute: the video part without its sound.

  The length shows how long the result will play ("6.0 s → plays 8.0 s"), and the size estimate includes the effects. A video part keeps its sound with crop and caption; with a speed change or a boomerang it has none (the button says so).
- A GIF made with effects is its own clip: "Shift+Enter: paste as GIF" keeps using the plain GIF of a clip.

### Fixed

- GIF maker: a part that runs to the very end of the clip stopped at the end instead of looping (most often at 2×).

## [2.10.0] — The clip panel, drag clips out

### New

- The clip panel: Reel Catcher's list can stay open at the side of the window while you browse ("⇥ Panel" at the top of the popup, right-click the toolbar button → "Open the clip panel", or give it a key in Settings → Keyboard shortcuts). It follows the tab you're on — Paste and "Capture videos on this site" always mean the page beside it. Settings → Library → "The toolbar button opens" can make the button open the panel instead of the popup.
- Drag a clip out: drag a clip's picture from the panel (or the popup) into a chat in a tab (Discord, Telegram, WhatsApp Web… take it like a file from your computer), into a folder or onto the desktop (the file is saved there), or into an app that takes dropped files. In select mode, dragging one of the selected clips drags them all (into a page; a folder gets the first one).

## [2.9.0] — Copy and send, several at once, "already sent here"

### New

- Copy and send in one go: Reel Catcher remembers the chat you pasted into last. After a copy, "→ Telegram" (or whichever chat) in the message switches to that chat and pastes the clip there. Alt+Shift+C copies the video you point at and sends it straight away. In the popup, the ➤ button on a clip does the same.
- Several clips in one paste: Telegram makes an album, Discord attaches them all.
  - "To send" basket: put clips aside while you scroll (＋ To send after a copy, the tray button on a clip, or select several → 📤). In a chat: Alt+G → Tab to 📤 → Enter pastes them all and empties the basket; or use "Paste all here" / "→ chat" in the popup.
  - Alt+G picker: Ctrl+click tiles (or Ctrl+Space) to mark several, Enter pastes the marked ones together.
- "Already sent here": Reel Catcher asks before pasting a clip into a chat it already went to ("You already sent this here 2 h ago — Paste anyway / Cancel"). The Alt+G picker marks those clips "✓ sent here"; the popup shows "sent 2×". Chats are told apart by a code made from their address (the address itself is not kept); sites whose address is the same for every chat (WhatsApp Web) are never warned about. Off in Settings → Sending; never in private windows or with "Don't keep names, thumbnails or links".
- While a copy runs, the toolbar icon shows its progress (blue "42%").
- When a copy finishes — or fails — in a tab you're not looking at, a notification tells you, with a button to send it to your last chat. Off in Settings → Sending. (Needs the "notifications" permission, which the browser grants without asking.)

### Changed

- Popup: "open the original post", "paste its link" and "move to the other list" are behind ⋯ on each clip, to make room for ➤ (send) and the To send tray.

## [2.8.0] — See your clips move, handle many at once, settings page

### New

- Popup: point at a clip's picture and it plays (muted); click the picture to watch it bigger, with sound — and paste it from there.
- Alt+G picker: the chosen clip (and the one under the mouse) moves, so reels with similar covers are easy to tell apart. Clicking a tile with Shift pastes it as a GIF, with Alt its link (like Shift+Enter / Alt+Enter).
- Select several clips: ☑ next to the tabs, or Ctrl+click a clip (Shift+click: a range · Ctrl+A: all · Space: the highlighted one · Esc: stop). Then favourite, keep, delete (with undo), save them all as one .zip, or make a clip pack of just those.
- Site filters: when a list holds clips from more than one site, chips (Instagram, X, Reddit, RedGifs…) filter it. Searching for a site's name finds its clips too, here and in the Alt+G picker.
- A full Settings page (popup → Quick settings → All settings, or the browser's extension options): every setting with a short explanation, a search box, your keyboard shortcuts, "Save settings to a file" / "Load settings from a file", and "Reset to defaults". The popup keeps the four you change most: auto-delete time, after pasting, capture on this site and blur.

## [2.7.0] — Private windows, clip lengths, smoother pasting

### New

- Private windows: a clip you copy in a private (Incognito) window is shown only in private windows (🕶 on its picture) and is deleted when you close the last private window — also after a crash, at the next start. Its copy attempts keep no page address and don't count in Diagnostics. (Only matters if you allowed Reel Catcher in Incognito.)
- Every clip shows its length on its picture (popup and Alt+G picker) and its quality (e.g. 720p) next to its size. Clips you already have are measured the first time you open the popup.
- "After pasting a clip" (Settings → Library) replaces "Delete a clip after one paste": keep it, delete it right away, or delete it 10 minutes / 1 hour later — time to paste it again if sending failed. Favourites and kept (📌) clips always stay.
- Alt+G picker: Shift+Enter pastes the clip as a GIF (a video is made into one first and joins your GIFs; a GIF made from it before is reused), Alt+Enter pastes the original post's link.
- "Show the copy button" (Settings → Copy button): when you point at a video, only while holding Alt, or never. With Alt, hold it over a video and the buttons appear; they stay until the mouse leaves the video, so you can let go and click.
- "What's new" — this page — opens from the popup once after each update, and any time from the popup's footer.

## [2.6.3] — Instagram: the wrong reel was copied

### Fixed

- "Already copied" matched a different reel: on Instagram's feed every reel was fingerprinted as "this page + rounded length + position among the page's players". The address is the same for the whole feed and Instagram reuses its players while you scroll, so a new reel of the same length was taken for an old one, and the OLD reel was selected for pasting. Reels/posts (Instagram, Facebook) are now told apart by their own post link (and cover picture, for posts holding several videos); any other clip by its player's own stream.
- Direct download (DASH) chose by length when it could not confirm which reel the player had loaded — the feed carries the manifests of many reels, often of about the same length, including preloaded ones. It now only ever downloads a manifest whose setup bytes match what this player was fed, and checks up to 48 (sound tracks first), so the right one is found even on a long feed. Otherwise it moves on to the next method instead of guessing.
- With several players under the mouse (feeds stack preloaded reels, sometimes invisibly), the visible, playing one is used — also for Alt+C (the clip in the middle of the screen).
- The link saved with a clip is the reel / post itself instead of the feed page.

## [2.6.2] — X and Reddit: wrong or partial copies

### Fixed

- Stream copies (X, Reddit, any site playing HLS) took "the newest playlist of the right length". A player loads the master playlist, then one quality, then a separate AUDIO playlist — so the copy was often sound only, picture without sound, the low quality, or another clip of the feed. Now quality/audio playlists are only used through their master (best quality + its sound), the clip this player was fed is recognised by its setup bytes, two clips of the same length are never guessed between, and the result must have a picture and the video's exact length.
- Reddit: newer posts name their files CMAF_720.mp4 / CMAF_AUDIO_128.mp4 (not DASH_…): the quality order was random and the sound file was guessed wrong (no sound). Both names are understood now; Reddit's ready-made files with picture and sound are tried first; the search stops at the post (it could pick up the next post's links); every result is checked against the length of the video on screen.
- Recording started before the player was back at 0 (first moment showed the old frame) and stopped early when the player jumped back a little mid-clip (quality switch). Both fixed.
- Copies made by older versions (possibly broken) are no longer offered as "Already copied", and what older versions learned about "this site only works by recording" is forgotten, so the fixed instant copy is used again.

## [2.6.1] — Reels and 1–3 minute videos

### Fixed

- The reel you were watching could lose what it had loaded: when a feed preloaded the next reels and memory got full, the helper threw away the OLDEST-MADE player (often the one still playing) instead of the one fed longest ago — and then never counted it again. Now the players fed longest ago go first, a playing video goes last, and for one long video the quality levels the player switched away from are dropped before anything is cut.
- Instagram / Facebook full-file download: it downloaded up to 12 whole files from the feed at once, which for a 1–3 min reel took longer than the 60 s the copy waits ("timed out"). Now 3 at a time, newest first, stopping as soon as the right file turns up; the wait is kept alive while it works.
- A second "still working" signal from the page helper started another 60 s timer without stopping the first.
- "Loading the rest" played the video at normal speed with at most 150 s per missing part, so a 2–3 min clip could never finish. It now plays at 4× (muted, under the cover) with a larger time budget.
- Recording stopped at "length + 5 s" no matter what, cutting longer clips short after any buffering stall. It now waits out stalls (and a site pausing the video) and only gives up after 30 s without progress.
- "Record short videos" now means up to 3 minutes by default (new 3-minute choice in Settings → Copying).

## [2.6.0] — What changed since 2.5.0

### Copying works more often

- Players that run inside a Web Worker are now captured (hookw.js). Turn off in Settings → Copying if a site misbehaves.
- Tabs already open when the extension is installed/updated/reloaded get the helper at once (no refresh needed).
- "Reload & retry" button when a player started before the helper was there: reloads, waits for playback, copies.
- Players that send video and sound through one buffer can now be copied (merge.js read only one track per piece).
- If instant copy fails: Ask me / Record short videos (default, ≤ 1 min) / Always record — new setting.
- Sites where only recording works are remembered: after two recordings in a row it records at once (instant copy is tried again every 5th time).

### Copying is faster and doesn't play the video in front of you

- New copy order: complete copy already in the player → direct download (Instagram/Facebook full files, DASH, HLS) → only then the player is made to load what's missing ("player-fill").
- DASH support (mpd.js): manifests are caught as the page loads them (also ones inside page data); the right one is found by the setup bytes the player was fed, and the best quality is downloaded (H.264 preferred).
- Player-fill: each missing part has its own time budget; waits while the tab is hidden; notices a site that keeps pausing the video; a cover (frozen frame + progress + Cancel) hides the jumping around.
- "Prefer speed over best quality": take any complete copy instead of reloading parts in HD.
- H.264 encoding uses the GPU when available (falls back automatically).
- Telegram / site size-limit versions are made in the background right after a copy, for sites you pasted into lately.

### Lighter on every site

- Captured pieces are kept as Blobs (off the page's memory, can go to disk), one copy instead of two.
- Only the 6 most recently fed players are kept (feeds preload many).
- WebM (YouTube) is processed piece by piece, without full-size copies.

### See what will happen, and what happened

- Dot on the Copy button: 🟢 instant · 🔵 direct download · 🟡 part loaded (%) · 🔴 will be recorded.
- Diagnostics page (popup → Diagnostics): success rate, average time and winning method per site, failing steps, last 20 attempts.

### Safer

- The page helper and the extension talk over a private channel (key.js takes it before any page script runs): a page can't read what was captured or answer in the extension's place.

### Fixed

- A server that ignores range requests no longer breaks downloads of parts of a file.
- Test suite: memory test no longer depends on garbage-collection timing; 21 tests (11 new).

