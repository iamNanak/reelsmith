---
'@reelsmith/mcp': minor
---

New tool `story` (script, title?, pace?, voiceoverPath?, styleId?, transcriptPage?): runs a
`story` job (`sj-…`) that makes the backdrop in `.work/<storyId>/<title>.mp4` and saves an
analysis for it (paced words, or whisper timings from the voiceover), then returns the analysisId,
the numbered words, viz visual moments and a starter plan. plan_edit, revise, render and look work
on it unchanged. New `BackdropMaker` engine port (`backdrops`), real (encode) and fake.
