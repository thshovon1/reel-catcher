# Reel Catcher 4.0.0

Use the adaptive popup or side panel to capture, browse and paste clips. Direct file attachment requires a single matching upload field in the editor’s form. Other editors receive a paste event. If the site ignores it, check the destination before using Alt+Shift+V for an explicit drop.

- Use the grid/list icon beside Search to switch between Gallery and Library. The toolbar popup and side panel remember their own view.
- Click a thumbnail or press Space to open Focus. Use the arrows or nearby thumbnails to move through the filtered list. Escape returns to the same position. Browsing in Focus keeps your prior selection until you paste.
- Change Appearance in Quick Settings. Match system follows Obsidian and Porcelain. Midnight is the deeper blue theme. Existing colours remain available.
- On sites with a configured paste limit, the bar above Paste shows that limit. Click it to adjust Smart Paste. Fit estimates refer to the selected file. The actual destination and byte count are checked during paste.
- Privacy mode hides titles and nearby thumbnails in Focus. Opening a clip still displays that clip. Switching tabs closes an active preview when the panel is hidden.


## Install or upgrade

1. Back up favourites with Clip packs and export settings before changing an existing installation. Keep a copy of the old extension folder.
2. Extract this archive. For an existing unpacked installation, replace the contents of the same extension folder, then press Reload on its extensions page. Do not uninstall first. A different folder can create a separate installation with an empty library.
3. For a separate trial, disable the previous copy, open opera://extensions, edge://extensions or chrome://extensions, enable Developer mode and choose Load unpacked. Select the folder containing manifest.json. Side panel and media codec support depend on your browser.
4. Refresh previously open pages. Review shortcut assignments if a browser shortcut conflicts. To roll back, restore the saved folder and reload it.

## Hybrid interface

Choose Obsidian or Porcelain in Appearance, or follow the system theme. Your existing colour preferences carry over. In the popup, click a row to select, the thumbnail to preview, the clipboard icon to paste immediately, or the three dots to download the original. The main button and Enter follow visible search results. Alt+V in a chat uses your saved selection. Saved contains your favourites.

## First run

- Hover over a clip and choose Copy or press Alt+C. Click inside the intended chat composer and press Alt+V. Review the attachment before sending. Alt+G opens the picker.
- Smart Paste is on for facebook.com and messenger.com and their subdomains, including composers outside Messenger. The cap is 24,990,000 bytes per attachment. Smaller custom limits win. Existing custom rules now use decimal MB. Switch Smart Paste off to use only your explicit rules. Browser drag and drop and normal clipboard paste are separate paths.
- A fitted copy may be smaller than the limit. The original follows your regular expiry and after-paste settings. For long clips or unsupported encoders, shorten the clip in Reel Studio or export the original. Never assume a successful paste means the site accepted an upload.
- Optional advance preparation is off initially. It stores up to 12 destination domains locally. Private browsing and the no-metadata setting disable it.
- Open Downloads to save captured clips individually, as a ZIP, or to a folder where supported. Choose original quality or a per-file cap. The speed shown measures local export work. The browser handles the final download. Keep the tab open until preparation finishes. Cancelling a folder export may leave completed files or an empty file.
- Filename templates support {title}, {site}, {quality} and {date} (UTC capture date). Quality uses the source height. Filenames are flattened and sanitized. Use a new, empty folder for batch work.
- In Downloads, select clips and enter a collection name. Each clip can belong to one collection. Clear the name to remove membership. Collections do not prevent expiry. Use Favourites for permanent storage.
- Use Settings for themes, privacy, shortcuts and site exceptions. Worker capture stays off by default. The extension retains all-sites access for its on-page features. No new manifest permissions were added.

## Compatibility

Browser codecs and site upload support vary. If AAC encoding is unavailable, the fitted MP4 may keep the original audio codec. Check playback before sharing. Avoid switching conversations during preparation. A site that reuses both the URL and the composer can conceal a conversation change. For sensitive clips, use an individual chat tab, verify the recipient, and avoid the last-chat shortcut. Test with a non-sensitive clip first. Encrypted streams are unsupported. The existing capture ceiling is 200 MiB.

## More features

- Choose Capture on a web page to find up to 50 distinct visible players in the main document. Select sources, then download one file or a ZIP. Keep the tab open. Retry handles failed items during this session. A page reload ends the queue. Adaptive streams use Auto. For embedded players, try the controls over the video.
- Turn on the floating dock in Settings to preview, paste or prepare clips for dragging. The destination decides whether it accepts dropped files.
- Smart Paste checks capped videos for compatibility. Choose a quality profile in Settings. Browser codec support determines which repairs are possible. Compatible clips under the cap can pass through unchanged.
- In Downloads, review exact matches and visually similar thumbnails separately. Similarity uses differences in pixel brightness and can give false matches. Nothing is deleted automatically by the scan. WAV export is for short decodable audio tracks.
- In Studio, Frame PNG saves the current original frame. Use Montage for ordered ranges, local video files, colour, fixed masks, titles, watermark and music. Render in a visible tab and review the resulting file. A fixed mask cannot follow a moving object.
- No AI models or inference services are used. Conversions and similarity checks run in the browser.
