---
'@reelsmith/encode': minor
'@reelsmith/render': minor
'@reelsmith/mcp': patch
---

Auto-reframe: when analyze has a face track, the canvas-size crop follows the main face instead of
always taking the centre, so a 9:16 reel of a landscape podcast keeps the speaker in shot.

- encode: `openSourceFrames` takes an optional `faceTrackPath`. A pure `reframePath` turns the
  face track and the cuts into a crop path: it holds still while the face stays in a dead zone
  (±10 % of the crop), eases over 500 ms (smoothstep) after the face has left it for 250 ms, looks
  ahead to where the face will be, and jumps at a cut or a shot change inside the clip. The footage
  and the person mask are cropped by the same per-frame FFmpeg expression, and every frame carries
  its `crop` (new optional `RgbaFrame.crop`). Without a face track nothing changes. New optional
  `EncodeDeps.faceTracks` (`FaceTrackReader`, default: read from disk).
- render: `RgbaFrame.crop` (`FrameCrop`) is accepted; camera moves aim through the frame's crop, so
  punch-ins, the footage and the speaker cut-out stay on the same face. Captions and graphics stay
  fixed.
- mcp: passes the analysis's face track to encode's source frames as well as to render.
