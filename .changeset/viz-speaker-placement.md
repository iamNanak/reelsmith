---
'@reelsmith/viz': minor
---

Behind-speaker visuals stay readable. `VisualFrameRequest.speakerBoxes` (optional, canvas px) says
where the speaker is while the visual shows. When the usual layout would sit behind the speaker,
viz moves it to the largest room left of, right of or above the speaker where its settled frame
fits and passes the readability rules; when no room does, it keeps the usual box and marks the
list `inFront: true` (new optional `DisplayList` field) so render draws it over the speaker.
Without `speakerBoxes` nothing changes.
