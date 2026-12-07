---
'@reelsmith/platform': minor
---

On-demand asset store. `createNodeAssetStore({ manifests, root?, dirs? })` implements the
`AssetStore` port (`list(kind?)`, `ensure(ids, { signal, onProgress })`, `path(id)`, `dir(kind)`)
over typed manifests (`AssetManifest`: kind, folder, entries of id `<kind>:<name>`, title,
licence, source page and files with url, sha256, size and an optional zip entry). Downloads go
straight from each file's upstream https URL to `<file>.part`, resume with HTTP ranges, are
checked by size and sha256 (a mismatch deletes the file, `ASSET_CHECKSUM`) and renamed into
place under a per-asset lock file, so two processes never fetch the same asset twice. Offline
or HTTP failures are `ASSET_DOWNLOAD_FAILED` with a hint; a cancel is `ABORTED` and keeps the
partial file. HTTPS_PROXY, HTTP_PROXY and NO_PROXY are honoured; the User-Agent is the generic
`reelsmith-assets/1`. `defaultAssetsDir` gives the per-OS folder (macOS Application Support,
Windows `%LOCALAPPDATA%`, Linux `$XDG_DATA_HOME`; `REELSMITH_ASSETS_DIR` overrides) and
`defaultModelsDir` keeps `REELSMITH_MODELS_DIR`. No new dependencies.
