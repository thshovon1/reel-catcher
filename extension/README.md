# Reel Catcher 5.0.0 — Velocity

Save videos and GIFs from the page, keep every format of a clip together, edit, and paste them into chats. Everything runs in your browser. No accounts, no uploads, no new permissions compared with 4.0.0.

## Formats

- Hover over a video: **Video** saves the MP4, **GIF** saves an animated GIF. On short silent loops the first button says the same, and on a real GIF the second button converts to MP4. **•••** has Capture both, frame, Studio, save and quality.
- An explicit choice counts for that one action. The default (Settings → Capture) is used by Alt+C and by the single button.
- "MP4 loop" is a normal MP4 that our preview repeats. Whether a site repeats it is up to its player. GIFs never have sound, and sound or resolution lost in a GIF cannot come back.
- In the library, click **MP4** or **GIF** on a card to choose the file to paste, or **+ GIF** / **+ MP4** to make the other one. **▾** lists all files, sizes and presets.

## Keys

| Key | Action |
|---|---|
| Alt+C | Save the video under the mouse in the default format |
| Alt+V | Paste the selected clip |
| Alt+G | Clip picker (Shift+Enter in the picker pastes as GIF) |
| Alt+Shift+V | Explicit drop, for sites that ignore paste |
| Alt+Shift+C | Save and paste in the last chat |
| Alt+Shift+Delete | Wipe everything |
| Ctrl+K · Ctrl+Shift+P | Search · command list (popup and panel) |
| Space, arrows, Home, End, Esc | Focus preview and moving through clips |
| I, O, ← →, Enter, Shift+Enter | Studio: start, end, one frame, export GIF, export MP4 |

Capture as MP4, GIF or both and paste as MP4 or GIF have no key at first. Set them in Settings → Shortcuts or on the browser's own shortcuts page. A key that is already used is only taken over after you confirm.

## Install or upgrade

1. Back up first: Library manager → Backup for settings, Clip packs for favourites. Keep a copy of the old extension folder. Do not remove the old extension: that deletes its library.
2. Extract this archive into the **same folder** as the installed copy, replacing its contents, then press **Reload** on the extensions page (chrome://extensions, edge://extensions or opera://extensions). A different folder is a separate installation with an empty library.
3. If you only restart the browser, it can keep running the previous background script. Reel Catcher 5 notices this when you open it and reloads once.
4. New installation: turn on Developer mode, choose Load unpacked and select the folder with manifest.json.
5. Reload pages that were already open.

The first start links versions of the same post that 4.0.0 kept as separate clips. Files, names, tags and expiry are not touched. Library manager → Backup shows what was linked and can undo it.

**Back to 4.0.0:** put the old folder contents back and press Reload. 4.0.0 opens the same library and shows each version as its own clip. Studio presets, history and other 5.0 settings are ignored, not deleted.

## Library

Match system follows Velocity (dark) or Porcelain (light). Obsidian, Midnight, Graphite, Aurora, OLED Black and Original are still there. Your existing colour preferences carry over. In the popup, click a row to select, the thumbnail to preview, the clipboard icon to paste immediately, or the three dots to download the original. The main button and Enter follow visible search results. Alt+V in a chat uses your saved selection. Saved contains your favourites.

## First run

- Hover over a clip and choose Copy or press Alt+C. Click inside the intended chat composer and press Alt+V. Review the attachment before sending. Alt+G opens the picker.
- Smart Paste is on for facebook.com and messenger.com and their subdomains, including composers outside Messenger. The cap is 24,990,000 bytes per attachment. Smaller custom limits win. Existing custom rules now use decimal MB. Switch Smart Paste off to use only your explicit rules. Browser drag and drop and normal clipboard paste are separate paths.
- A fitted copy may be smaller than the limit. The original follows your regular expiry and after-paste settings. For long clips or unsupported encoders, shorten the clip in Clip Studio or export the original. Never assume a successful paste means the site accepted an upload.
- Optional advance preparation is off initially. It stores up to 12 destination domains locally. Private browsing and the no-metadata setting disable it.
- Open Downloads to save captured clips individually, as a ZIP, or to a folder where supported. Choose original quality or a per-file cap. The speed shown measures local export work. The browser handles the final download. Keep the tab open until preparation finishes. Cancelling a folder export may leave completed files or an empty file.
- Filename templates support {title}, {site}, {seq}, {date}, {format}, {resolution} and {quality}. Filenames are flattened and sanitized. Use a new, empty folder for batch work.
- In Downloads, select clips and enter a collection name. Each clip can belong to one collection. Clear the name to remove membership. Collections do not prevent expiry. Use Favourites for permanent storage.
- Use Settings for themes, privacy, shortcuts and site exceptions. Worker capture stays off by default. The extension retains all-sites access for its on-page features. No new manifest permissions were added.

## Compatibility

Browser codecs and site upload support vary. If AAC encoding is unavailable, the fitted MP4 may keep the original audio codec. Check playback before sharing. Avoid switching conversations during preparation. A site that reuses both the URL and the composer can conceal a conversation change. For sensitive clips, use an individual chat tab, verify the recipient, and avoid the last-chat shortcut. Test with a non-sensitive clip first. Encrypted streams are unsupported. The existing capture ceiling is 200 MiB.

## More features

- Choose Capture on a web page to find up to 50 distinct visible players in the main document. Select sources, then download one file or a ZIP. Keep the tab open. Retry handles failed items during this session. A page reload ends the queue. Adaptive streams use Auto. For embedded players, try the controls over the video.
- Turn on the floating dock in Settings to preview, paste or prepare clips for dragging. The destination decides whether it accepts dropped files.
- Smart Paste checks capped videos for compatibility. Choose a quality profile in Settings. Browser codec support determines which repairs are possible. Compatible clips under the cap can pass through unchanged.
- In Downloads, review exact matches and visually similar thumbnails separately. Similarity uses differences in pixel brightness and can give false matches. Nothing is deleted automatically by the scan. WAV export is for short decodable audio tracks.
- Clip Studio edits never change the original: exports are kept with the clip. Before shows the original, Edit the crop frame and text, After the exact result. Frame PNG saves the current original frame. Use Montage for ordered ranges, local video files, colour, fixed masks, titles, watermark and music. Render in a visible tab and review the resulting file. A fixed mask cannot follow a moving object.
- No AI models or inference services are used. Conversions and similarity checks run in the browser.
