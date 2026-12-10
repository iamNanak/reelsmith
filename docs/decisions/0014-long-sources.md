# 0014: Long sources for the clip finder

**Status:** proposed on 2026-12-11 (branch `claude/long-video`), for the leads to accept.

## Context

The clip finder (`find_clips`, `clip_to_plan`) exists to turn a long video (podcast, webinar,
stream) into 10–20 shorts. Analyze refused anything over 180 s (`MAX_CLIP_MS`, 0003:
`CLIP_TOO_LONG`). The limit came with the product's first input, a 10–60 s phone clip (brief,
"Input"), and with how render works: the encode graph selects kept frames on the source's frame
grid, decoding from frame 0, so a plan on a 2-hour source would decode up to 2 hours to render a
40 s reel. A person mask (one FFV1 frame per source frame) and a face track over hours of
footage would also cost minutes and gigabytes for frames no reel shows.

## Decision

1. **Two limits.** `MAX_SOURCE_MS` = 3 h is what analyze accepts. `MAX_CLIP_MS` = 180 s stays the
   reel limit: `plan_edit` refuses a source longer than that with `SOURCE_TOO_LONG` (hint: use
   `find_clips` then `clip_to_plan`), and `clip_to_plan` refuses a clip longer than that
   (`CLIP_TOO_LONG`). A reel is short; the render path is unchanged.
2. **Chunked analysis past 180 s.** Whisper and VAD run on 10-minute windows that overlap by 10 s
   (`planChunks`; with 2 s the first proof lost words, because whisper and VAD drop up to about 5 s
   at a chunk's end, so each side now keeps only words at least 5 s from its own edge), one chunk
   WAV at a time (about 19 MB of 16 kHz audio; whisper holds about 40 MB of samples), so memory does
   not grow with the source. Each chunk's words and speech are saved to
   `<analysis>/chunks/chunk-NN.json` as soon as it finishes, so a cancelled or crashed job resumes
   at the next chunk. Words are joined across a seam by the word pair both chunks heard (same
   letters, starts within 400 ms) nearest the middle of the overlap; with none, the left chunk
   speaks before the seam and the right one after it, and a right word covering the same sound as
   the last left word is dropped. VAD ranges are cut to each chunk's seam-to-seam part and joined.
   The language whisper detects in the first chunk is pinned for the rest. Chunks run whisper with
   `-mc 0` (no text carried between 30 s windows): with context on, one `[NON-ENGLISH SPEECH]` after
   a Hindi stretch repeated for the last 340 s of a chunk, and the chunk also ran 1.8 times slower.
   A chunk's audio is extracted with gaps in its timestamps filled with silence
   (`aresample=async=1`): a joined or frame-dropping recording otherwise loses seconds and every
   later word in the chunk lands early (measured: 5 s within one chunk). A 5–20 word phrase whisper
   writes verbatim three times running is collapsed as a decoder loop (seen: one sentence seven
   times over a non-English stretch). For a long source `longWhisperModels` puts the fastest good
   model first (`whisper-base.en` for English).
3. **Shots** use the same windows (input seeking, `-ss`/`-t`), each saved to
   `<analysis>/shot-chunks/`, each window counting only cuts in its own seam-to-seam part.
4. **No masks or face track for a long source.** It gets stills only (`masks.person: 'unavailable'`,
   no `faces`).
5. **Clips are cut out before planning.** For a long source `clip_to_plan` runs a `cut` job: the
   clip plus 1 s each side goes into `<analysis>/cuts/<clipId>/<source name>.mp4` with encode's
   `cutSpan` (LGPL FFmpeg: stream copy from the keyframe at or before the span when it is within 3 s
   and the copy keeps an even frame grid, else a frame-exact re-encode with the OS encoder on a
   constant grid, never x264; a copy across a joined stretch had an odd average rate and render ran
   out of frames), the cut is analysed as any clip (full whisper pass, person mask, face track), and
   the plan is made on it: the clip is moved into the cut's time and fitted to the cut's own words,
   and everything outside it is cut as before. Reels are still named `<source> <clipId>.mp4`.
6. **Repeats.** `find_clips` skips a span whose two-word runs are more than 40 % shared with a
   picked clip's (containment over the shorter one) and reports how many it skipped.

## Measured (Apple M3 Pro, 11 cores, 18 GB; other builders running, load average 17–26)

A 29.9 min source (ten clips joined, three times over), fresh work folder, driven over MCP stdio:

| Step                                                              | Wall clock | Per source minute |
| ----------------------------------------------------------------- | ---------- | ----------------- |
| analyze: whisper `base.en` + VAD in 3 chunks, stills              | 34–43 s    | 1.1–1.4 s         |
| first `find_clips`: shot scan in 3 windows                        | 65–80 s    | 2.2–2.7 s         |
| `find_clips` again (cached)                                       | 0.2 s      |                   |
| `clip_to_plan` on one clip: cut + full analysis of the cut + plan | 18 s       |                   |
| render of a 33–41 s reel (with share copy)                        | 40–74 s    |                   |

A 2-hour source would take about 2.5 min of analysis and 5 min of shot scan before the first
`find_clips` answers. One whisper chunk holds 19 MB of audio whatever the source length.

## Schema proposals (lead only, not applied)

None is needed for this to work. Two optional fields would make long sources clearer:

```diff
 // packages/schema/src/domain/analysis.ts
 export const AnalysisSchema = z.strictObject({
   ...
-  masks: z.strictObject({ person: z.enum(['none', 'ready', 'unavailable']) }),
+  masks: z.strictObject({ person: z.enum(['none', 'ready', 'unavailable', 'skipped']) }),
   faces: z.enum(['none', 'ready', 'unavailable']).optional(),
+  /** Set on the analysis of a clip cut out of a long source (clip_to_plan). */
+  cutFrom: z
+    .strictObject({
+      analysisId: z.string().min(1),
+      clipId: z.string().min(1),
+      offsetMs: MillisecondsSchema,
+    })
+    .optional(),
 });
```

Adding an enum member is not an optional field, so `'skipped'` would need the leads to accept a
v1 change (every reader of `masks.person` must handle it); `cutFrom` is an optional addition.

`'skipped'` would say "not made on purpose" instead of "could not be made" for a long source;
`cutFrom` would let Studio and `look` show source times for a cut clip.
