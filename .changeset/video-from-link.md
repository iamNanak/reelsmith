---
'@reelsmith/mcp': minor
'@reelsmith/studio': minor
---

Make reels from a YouTube link. The new `download_video` tool (link, optional from and to) saves
the video with the user's own yt-dlp into `sources/youtube/`, with a `.json` file beside it, as a
job with progress and cancel; a repeat request reuses the saved file. Errors have clear codes
(`LINK_*`, `DOWNLOADER_MISSING`, `DOWNLOADER_OUTDATED`, `DOWNLOAD_INCOMPLETE`). The Studio gets a
link box with an optional part of the video, reload-safe progress, and a "Pick a moment" screen
for sources over 180 s.
A new `SOURCE_HAS_CAPTIONS` warning tells you when the video already has captions burned into the
picture, with two fixes (captions off, or moved to the top); the Studio shows them as "Turn
captions off" and "Move captions to top" buttons.
