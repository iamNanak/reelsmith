---
'@reelsmith/mcp': minor
---

Music comes from encode's CC0 catalogue instead of an empty library. `list_assets` lists every
track with its moods, bpm, length, whether it is installed and its download size (`musicTracks`
is now a list of objects). `plan_edit` accepts any catalogue track id (unknown ids still fail
with a did-you-mean); a track that is not installed only warns `ASSET_NOT_INSTALLED` with the
exact `music:fetch` command. `render` resolves the track to its processed file and passes it to
encode (gain, fit, fade-out, ducking), or fails with `ASSET_NOT_INSTALLED` and the same command
before ffmpeg starts. `MusicLibrary` is now `listTracks()` + `fetchCommand(ids)`.
