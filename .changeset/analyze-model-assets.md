---
'@reelsmith/analyze': minor
---

Models are an asset kind: `modelAssetManifest()` turns `MODEL_CATALOG` into the asset store's
`model` manifest (ids `model:<catalog id>`). `models:fetch` is now a thin wrapper over the shared
store (resume, sha256, lock), and `defaultModelDirs` also looks in `<assets>/models`, where
`install_assets` saves them.
