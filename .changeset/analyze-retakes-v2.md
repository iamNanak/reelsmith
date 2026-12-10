---
'@reelsmith/analyze': minor
---

Retakes v2. Suggested cuts now also drop every take but the best of a sentence said again anywhere
in the clip (fluency scored on fillers, restarts, long pauses, completeness and unclear words; the
later take wins a tie). When the audio can be read (new optional `AnalyzeDeps.pcm`, a WAV reader
wired in `createNodeAnalyzeDeps`), kept pieces are split at pauses of 150 ms or more and each part
is transcribed on its own to find restarts whole-file whisper merged away, and every cut edge is
moved to where the voice crosses -37 dBFS (configurable, raised over a loud noise floor), never
closer than 120 ms to a word. Optional pace cuts (pauses over 0.26 s down to 0.18 s) and the
reasons for every pick are saved as `cut-notes.json` (`AnalysisStore.saveNotes`, `CutNotesSchema`).
`pipelineVersion` is 3, so ids end in `-v3`.
