---
'@reelsmith/render': minor
---

Fonts on demand. Only Inter, Montserrat, Poppins, Bebas Neue and Anton ship in the library
(3.1 MiB, was 13.4 MiB); the other 31 families stay in `library/index.json` with each file's
pinned URL, size and sha256 and are installed into the asset store's `fonts/` folder.
`loadFontAssetManifest()` exposes the library as the store's `font` kind, `RendererDeps` and
`createFontLibrary` take `installedFontsDir`, `families()` reports `installed`, `assetId` and
`downloadBytes`, and a family that is not installed is `ASSET_NOT_INSTALLED` with the
`install_assets` call, never a fallback font.
