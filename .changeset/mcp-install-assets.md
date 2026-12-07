---
'@reelsmith/mcp': minor
---

`install_assets {ids | kind + all}` downloads optional fonts and models as a job (`ij-…`) with
progress, from each asset's upstream source, sha256-checked. `list_assets` lists them as
bundled, installed or available with size and licence. `plan_edit` warns (`ASSET_NOT_INSTALLED`,
with the exact `install_assets` call and size) when a plan names an asset that is not installed,
and `render` refuses it with the same hint instead of downloading behind the user's back. A
missing analyze model now hints `install_assets {"ids":["model:<id>"]}`.
