---
'@reelsmith/encode': minor
'@reelsmith/platform': minor
'@reelsmith/mcp': minor
---

Music joins the shared asset store. encode: `musicAssetManifest(catalog)` (ids `music:<trackId>`,
originals under `<assets>/music/originals/` with the pinned mirror as a fallback URL) and
`createMusicFinisher` (cuts and levels the original into `<assets>/music/<id>.flac` with its
receipt); `processMusicTrack` replaces `installMusicTrack`, and the separate HTTP fetcher
(`fetchOriginalOverHttp`, `OriginalFetcher`), `assetsDirFrom` and `musicFetchCommand` are gone.
`createFolderMusicLibrary` takes `musicDir`; a track that is not installed is `ASSET_NOT_INSTALLED`
with its size and `install_assets {"ids":["music:<id>"]}`. `music:fetch` is a thin wrapper over the
store and saves into REELSMITH_ASSETS_DIR or the per-OS assets folder (no repo `assets-cache/`).
platform: `AssetFile.mirrors` (tried in order after `url`) and `AssetFinisher` (a post-download
step run under the asset's lock; a kind with one is installed once finished). mcp: the real store
holds fonts, models and music; `install_assets {"ids":["music:<id>"]}` downloads and processes a
track; `MusicLibrary.installCall` replaces `fetchCommand`.
