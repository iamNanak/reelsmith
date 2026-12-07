---
'@reelsmith/render': minor
---

Behind-speaker visuals no longer hide behind the speaker. Render reads the face track
(`faceTrackPath`) and passes viz `speakerBoxes` for each behind-speaker visual: a head box around
the faces seen while it shows and a body box below. A list viz marks `inFront` is drawn over the
speaker, with a `VISUAL_OVER_SPEAKER` warning. Without a face track the visual keeps its place and
the render warns `VISUAL_SPEAKER_UNKNOWN`.
