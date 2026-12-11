---
'@reelsmith/mcp': minor
'@reelsmith/encode': minor
'@reelsmith/render': minor
---

`render_draft` (decision 0017): a quick low-resolution preview window (up to 10 s) of a saved plan,
drawn from the reel's own frames (byte-equal before the encoder), plus the reel's whole audio as
one master track, cached in `.work/drafts/`. encode: `FrameSource.frames(only?)` window decode,
`openDraftEncoder` (fragmented MP4, OS encoders), `renderReelAudio` (fragmented m4a with
`primingSamples`), `openClipFrames(signal, { maxSkipFrames })`. render: `RenderRequest.frames`
draws only the given output frames, as the full render draws them. A normal render is unchanged.
`install_assets` describes music installs.
