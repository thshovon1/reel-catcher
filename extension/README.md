# Reel Catcher 3.0.1 Hybrid beta

## Install or upgrade

1. Back up favourites with Clip packs and export settings before changing an existing installation. Keep a copy of the old extension folder.
2. Extract this archive. For an existing unpacked installation, replace the contents of the same extension folder, then press Reload on its extensions page. Do not uninstall first. A different folder can create a separate installation with an empty library.
3. For a separate trial, disable the previous copy, open opera://extensions or chrome://extensions, enable Developer mode and choose Load unpacked. Select the folder containing manifest.json. Side panel and media codec support depend on your browser.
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

## Beta limitations

Browser rendering, real WebCodecs conversion, site uploads and folder permissions need live validation. Avoid switching conversations during preparation. A site that reuses both the URL and the composer can conceal a conversation change. For sensitive clips, use an individual chat tab, verify the recipient, and avoid the last-chat shortcut. Test with a non-sensitive clip first. Encrypted streams are unsupported. The existing capture ceiling is 200 MiB.

This release exports captured items. Automatic page-wide batch discovery, a resumable network download queue, a source quality picker, a full codec diagnostic suite and AI tools are outside this build.
