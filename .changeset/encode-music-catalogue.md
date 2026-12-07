---
'@reelsmith/encode': minor
---

A CC0 music catalogue fetched on demand. `assets/music/index.json` lists 20 tracks from
OpenGameArt (each with its page, licence proof, direct URL, a pinned Wayback mirror, the
original's sha256 and size, mood, bpm with half/double alternatives and a cut recipe); no audio is
committed. `pnpm --filter @reelsmith/encode music:fetch [ids…|--all]` downloads the originals
into `REELSMITH_ASSETS_DIR` (else the repo's gitignored `assets-cache/`), checks each sha256, cuts
the section with fades, brings it to −18 LUFS (true peak ≤ −1.5 dBTP) as 48 kHz 16-bit FLAC, and
checks the result by length and loudness, not bytes. New exports: `createFolderMusicLibrary`
(`list`, `trackPath` → `MUSIC_TRACK_NOT_FOUND` with did-you-mean or `ASSET_NOT_INSTALLED` with
the fetch command), `assetsDirFrom`, `musicFetchCommand`. The download is one swappable
`OriginalFetcher` function.
