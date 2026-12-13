# 0017: Draft range render for the Studio preview

**Status:** proposed on 2026-12-11 (branch `feat/studio-preview`), for the leads to accept.

## Context

Testing the Studio on a real clip showed three weak spots:

1. **No live preview.** The player showed the raw clip until a full render (about 2 minutes for a
   66 s reel), so a caption, motion or B-roll edit was invisible until the user rendered. The
   engine could only render a whole reel, and it cannot run in the browser.
2. **Music could not really be installed.** Every track said "(not installed)"; the Install button
   toasted "Installed" at once without following the download job.
3. **Re-render was not honest.** Rendering an unchanged plan after a reload silently returned the
   old finished job, while the Export tab said "A new render is written beside the last one".

## Decision

1. **Draft = the engine's own frames for a short window.** A new MCP tool, `render_draft
{planId, startMs, endMs (≤ 10 s), canvas?, scale 0.25|0.5|1 (0.5), stride 1|2|auto, look,
sound}`, draws only the output frames of one window, numbered exactly as the full render
   numbers them, and writes them as a small fragmented MP4. Frames are drawn at full canvas size
   and downscaled by the encoder (`scale=…:flags=area`), so captions break and round exactly as
   in the reel. Integration tests prove every drawn RGBA frame is byte-equal to the same frame of
   a full render (`packages/render/test/render-range-equal.test.ts`,
   `packages/mcp/test/integration/draft-range.int.test.ts`: windows at 0, mid caption page,
   across a cut, mid B-roll clip, inside the hook card, at the end, stride 1 and 2; the encoded
   draft against the full frame downscaled with the same filter is PSNR ≥ 38 dB).
2. **Window decode in encode.** `FrameSource.frames(only?)` (encode and render, same shape):
   each input is seeked to 0.5 s before the window (`-ss … -copyts -start_at_zero`), grid frames
   are kept by `pts` (which survives a seek, unlike `n`) and renumbered from the window's first
   frame; crop path, fill path and LUT ranges shift by the window start; a final `select` drops
   the frames between the chosen ones; the reader stops ffmpeg after the last chosen frame. A
   grade fade under way at the window start pulls the start back. With no window the ffmpeg
   arguments are exactly today's (snapshots unchanged). Probe and colour sampling are memoised
   per `Encode` (path, size, mtime, strength).
3. **Order-safe render.** `RenderRequest.frames?: {indices}` runs `renderRange`: it first warms
   what a sequential render would have seen (the first scrim frame of every caption page that
   overlaps the window, the earliest B-roll group image, the first frame of each video visual),
   then draws only the asked frames. B-roll fit backdrops blur the image at `floor(k/4)·4` (same
   result in order), and draft video-visual readers decode forward (`openClipFrames({
maxSkipFrames: Infinity })`).
4. **Audio master.** `renderReelAudio` writes the final reel's whole audio (voice levelling,
   music fit, SFX, ducking, −14 LUFS) once per audio key as a fragmented m4a. The Studio appends
   it once and plays every video window over it, so window joins have no click. The reply carries
   `audioPrimingSec` (the AAC encoder delay: 2112 samples for `aac_at`, 1024 for `aac`); the Studio
   sets the audio SourceBuffer's `timestampOffset = −audioPrimingSec` and `appendWindowStart = 0`.
5. **Cache and scheduling in mcp.** `DraftService` (outside the render job queue): one draft at
   a time, the latest call supersedes a running one, the same key joins it. Video key: plan,
   canvas, look, sound options, window, stride, scale, analysis shots and B-roll file identity,
   and an engine version over render, encode and the styles. Audio key: segments, music, SFX,
   voice, B-roll sounds and the stamps of the music, voiceover and sound files. Files go to
   `<REELSMITH_HOME>/.work/drafts/` as `.part` then renamed; LRU at 512 MB / 300 files, drafts
   older than 24 h removed at start. The audio master runs under the service's lifetime signal,
   so a superseded or aborted video request never kills it; `stop()` ends both on server close.
6. **Studio player on Media Source Extensions** (`ManagedMediaSource` where present): one
   `MediaSource`, an audio SourceBuffer and a video SourceBuffer in `segments` mode with each
   window at its output time, so `currentTime` stays output time and the timeline, J/K/L and frame
   step work unchanged. A controller waits 800 ms after option and canvas changes and 50 ms after a new plan from the engine (a revise, undo or redo answer), asks for the playhead's 6 s window
   and the ones ahead, keeps a 96 MB in-memory cache of the last three plans (undo is instant),
   evicts outside −30 s…+60 s, and shows the states off, blocked, stale ("Updating preview…"),
   drafting, ready, starved, failed (raw clip + error + Retry) and suspended ("Paused while
   rendering", hidden page). Draft / Final / Raw switch in the controls.
7. **Music install** follows the `install_assets` job with progress, Cancel and Retry, survives
   a reload, and refreshes the asset list when done.
8. **Honest re-render.** A render of an already rendered plan shows that reel with "Already
   rendered — this edit's reel is shown"; "Render again (new copy)" sends `force` and writes a
   "(2)" file; Export lists "Earlier copy: …".

No `packages/schema` change. LGPL FFmpeg and OS encoders only (VideoToolbox, Media Foundation,
OpenH264 for drafts).

## Measured (Apple M-series Mac, `jupitrr-person.mp4`, MCP stdio, 6 s windows at scale 0.5)

Apple M5, 10 cores, 24 GB, machine otherwise idle (load average 4–6); 66 s reel at 29.97 fps
(stride 2, 90 frames drawn per window, 540×960 out); two runs of each, `render_draft` timed at
the MCP client (the Studio bridge adds its own small overhead; the in-browser timing is the
controller's Chrome check).

| Window                                                | Run 1              | Run 2              | Target |
| ----------------------------------------------------- | ------------------ | ------------------ | ------ |
| First window of a fresh server (video + audio master) | 6.26 s             | 6.13 s             | –      |
| Next windows, same plan (warm)                        | 4.78, 4.47, 4.06 s | 4.72, 4.66, 4.70 s | ≤ 3 s  |
| First window after a caption preset edit              | 4.02, 4.66, 4.53 s | 4.40, 5.08, 5.30 s | ≤ 4 s  |
| Repeat of a drawn window (cache)                      | 3–8 ms             | 0–10 ms            | –      |

**Both speed targets are missed on this machine** (warm about 4.1–4.8 s against 3 s; after an
edit 4.0–5.3 s against 4 s). The preview still works (the controller drafts ahead while playing
and shows "Drafting…" when playback catches up), but finding where the 4–5 s goes (source seek
and decode, warm frames, Skia draw, encode) is an open item.

**A normal render is unchanged.** The same analysis and plan (`mcp:smoke`, style mural) rendered
on `main` twice and on this branch once: the decoded video framemd5 (1988 frames) and the audio
packet framemd5 (3112 packets) are identical across all three, and so is the decoded share copy.
The files themselves differ in one or two bytes, all inside Apple's private SEI message
(user data unregistered) in the first video packet; that differs between two `main` runs too, so
VideoToolbox output is not byte-deterministic at the file level but is at the picture level.

## Consequences

- Drafts play at 15 fps for 25 fps and up sources (stride 2); the final reel keeps the source
  rate.
- Drafts pause while a full render runs (both would slow down), and when the page is hidden.
- The draft MIME strings are pinned per encoder: `avc1.64002A` (VideoToolbox, pinned to High
  4.2), `avc1.42E02A` for Media Foundation (FFmpeg's `h264_mf` never sets a level and writes
  Baseline unless asked; declared as Baseline 4.2), `avc1.42E01F` for OpenH264. Only macOS was
  played in a real browser; Windows and Linux playback is covered by unit tests only.
- A cut edit re-creates the `MediaSource` (the player learns new segments only through
  `setSource`); other edits keep the media and freeze the frame until the new window lands.

## Deviations from the plan (recorded during the build)

- **Re-render "reused" detection (T1):** job replies carry no `finishedAt`, so the Studio treats
  "succeeded without `force` on the first answer" as reused. A genuinely new render that finishes
  before the first reply (under about 1.5 s) would be labelled "reused"; no real reel is that fast.
- **Window plan (T4):** `seekSec` is kept exact in the data and printed with 6 decimals in the
  command; the fill crop path is shifted too (the plan named only the reframe path);
  `FrameWindow.spans` carries only frame fields, not audio sample fields.
- **Source window (T5):** found and fixed a duplicate-frame bug for constant-frame-rate output
  (`setpts` in the deliver chain); the offset memo key includes the analysis sha256; ffmpeg is
  stopped after the last delivered frame instead of `-to`. A window's short tail trusts the
  estimated frame count (covered by the 0.5 s pre-roll up to about 15 frames). A memoised run is
  shared by concurrent callers, but a caller's abort no longer fails the others (fix round).
- **B-roll backdrop (T6):** the first group's image is computed from the first frame the full
  render visits (`firstImageOf`), not from frame 0, so an off-grid clip start keeps its blur.
- **Render range (T7):** types moved to `frame-pass-types.ts` and `loadClips` to `frame-warm.ts`
  to avoid an import cycle.
- **Draft encoder (T8):** `-bf 0` for every encoder; VideoToolbox pinned to `-level 4.2` so the
  stream matches the declared `avc1.64002A`.
- **Audio master (T9):** a fragmented file has no edit list, so the encoder priming is returned
  as `primingSamples` and the player offsets it (above).
- **Draft video reply (T11):** `startMs` is the exact time of the first drawn frame (at 29.97 fps
  a 12 000 ms ask starts at 12 012 ms), not the asked start; the Studio places the window there.
  `fps` is the unrounded num/den. Negative or non-finite starts are refused with
  `DRAFT_OUT_OF_RANGE`.
- **Reply meanings (QA fix, 2026-12-13):** `firstFrame` counts FULL-RATE output frames; `fps` is
  the window FILE's rate (reel rate ÷ stride, 14.985 at 29.97 fps); `startMs` is where the
  file's timestamp 0 goes. The Studio had placed windows at `firstFrame / fps`, which is twice
  the time at stride 2 (window 1 at 12.012 s), and then re-appended the misplaced window in a
  loop. Real replies now live in `tests/contracts/render-draft-replies.json`: an mcp test keeps
  the engine answering them and the Studio's tests play them. The Studio checks each reply fits
  its 6 s grid window (start up to one draft frame late, end within one draft frame), checks the
  video buffer after each append, and holds back a window that does not fit until Retry. A
  tail shorter than two reel frames joins the last window (the engine has no frame to draw in
  it).
- **Memory (QA fix, 2026-12-13):** CanvasKit's `Surface.delete()` does not free a surface's
  pixels; only `dispose()` does. Every render leaked its full-size stage into a WASM heap that
  never shrinks, until `MakeSurface` failed for drafts and renders alike. All surfaces now go
  through `makeRasterSurface`/`freeSurface`; a heap test and a real-engine draft soak test guard it.
- **Draft service (T12, T13):** an audio failure no longer fails a drawn window (`audioError` in
  the reply); `DraftStore.ready()` creates the folder before the first write; the engine version
  covers render, encode and the styles; when the host closes the connection the server stops
  its drafts but does not exit, so a render job in flight finishes; SIGINT and SIGTERM stop
  drafts and exit within 5 s.
- **Controller (T18):** engine refusals are not retried (network errors get one retry); one
  failed window shows the failed state for the whole preview until an edit, a mode switch or
  Retry.

## Alternatives rejected

- **Render in the browser.** The engine (Skia, FFmpeg, Lottie, fonts) runs in Node; a second
  renderer would drift from the final reel, and the rule is that our engine draws every pixel.
- **A smaller render canvas for drafts.** Text layout, line breaks and rounding change with the
  canvas size, so the draft would not show the reel's captions. Full-size draw plus an encoder
  downscale keeps them identical.
- **Audio per window.** Every join would click and each window would re-run the loudness pass;
  one master per audio key is built once and survives caption and style edits.

## Open items

- **Golden smoke and before/after stills** (`pnpm golden:run --set smoke`) need `talking-head-01`,
  which is not run on this machine; the main-vs-branch framemd5 above is the local proof. The
  lead decides who runs it before merge.
- **Speed:** both targets missed (see Measured); profile a warm window before tuning.
- **Studio end to end in Chrome** (draft after an edit, window joins, undo, music install,
  render twice, render while drafting) is checked separately before merge.
- **Codec strings on Windows and Linux:** not yet played in a real browser there.
- **Final ↔ Draft switching:** a finished render switches the player to Final (today's
  behaviour); whether an edit should switch back to Draft is a product call.
- **Colour tags:** the draft stream (and probably the reel) is tagged only matrix bt709 and tv
  range; primaries and transfer read "unknown" with VideoToolbox on FFmpeg 9.1.
- **Deferred minors** from the reviews are listed in the build ledger
  (`.superpowers/sdd/studio-preview-plan/progress.md`), among them: `cancelInstall` ignores an
  `{ok:false}` answer; the Player API listeners cannot be removed; the scrim-only warm frames open
  video decoders they do not need.
