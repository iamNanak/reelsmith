# 0014: B-roll

**Status:** accepted on 2026-12-10 by Nanak (Phase 1 lead). Part A (pictures) is built first on
`feat/broll-a`; Part B (video clips) follows.

## Context

B-roll means showing the user's own photos or video clips over chosen spoken moments while the
speaker keeps talking. It is gap #1 in the Jupitrr audit and catalogue items F4 and F18
(`docs/research/style-catalogue.md`). It also unlocks a dim behind a card, a slow zoom on stills
and part of two other gaps.

Nothing exists today: no plan field, no image decoding (`ImageSource` falls back to `NO_IMAGES`
in `render-scene.ts`), no blur or dim effects.

The rule "the agent decides, the engine draws" means the agent may only **choose**: which file,
which spoken words, which layout, and the name of a transition and a sound. It never writes
pixels, colours or motion. The designer's numbers for motion live in the style folder.

The full design is in the B-roll plan (`~/reelsmith-paused/plans/broll-plan.md`); the Part A
build plan is `~/reelsmith-paused/plans/broll-part-a-plan.md`.

## Decision

**A new optional top-level `broll` list in the edit plan, and a new render layer that draws it,
with designer transitions in `styles/<id>/broll.json`.** The list is a lead change to
`packages/schema`, optional within v1. A plan without `broll` renders byte-identical, with the
same plan id.

### Approved answers (lead, 2026-12-10)

| Question                    | Decision                                                                                                                                                                                        |
| --------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Media source                | User's **local files only**. No stock search (Pexels can come later).                                                                                                                           |
| Media type                  | **Pictures and video clips**. Pictures built and merged first, then video. Clip sound is **muted**.                                                                                             |
| Layouts                     | **All six**: `full`, `fit` (picture over a blurred copy), `card` (framed, footage dimmed), `overlay` (small box), `split-top`/`split-bottom`, `cutout` (behind the speaker).                    |
| Plan shape                  | New optional top-level **`broll` list** in `packages/schema` (lead change, v1-additive).                                                                                                        |
| Clip shorter than its words | **Hold the last frame**, warning `BROLL_CLIP_SHORT` (Part B).                                                                                                                                   |
| Motion and sound            | **All transitions and sound now**: none, fade, slide, appear, zoom-out, plus a style sound at entry. The motion is designer data in the style, never agent-written.                             |
| Overlaps                    | **Hook beats B-roll.** Full-type layouts wait until the hook ends; card and overlay only warn. B-roll overlapping a data visual or another B-roll is an **error**. Captions always draw on top. |
| HEIC                        | **Mac converts** once with the built-in `sips`. Windows and Linux get the error `BROLL_HEIC_UNSUPPORTED` with a "save as JPEG/PNG" hint.                                                        |
| Engine approach             | **New render layer.** Pictures are decoded once and cached. Each video clip gets its own FFmpeg frame reader. Transitions are curves from `broll.json`.                                         |

### The plan field

`packages/schema/src/domain/broll.ts`, added to `edit-plan.ts` as `broll?: BrollItem[]` (at most
40):

```jsonc
"broll": [{
  "id": "b1",
  "path": "/Users/me/Pictures/office.jpg",   // absolute; `~` expanded by MCP like source.path
  "anchor": { "startWord": 12, "endWord": 19 },
  "layout": "full",          // full | fit | card | overlay | split-top | split-bottom | cutout
  "trimStartMs": 1500,       // optional, video only: where in the clip to start
  "focus": { "x": 0.5, "y": 0.35 }, // optional 0..1 crop centre for cropping layouts
  "position": "upper",       // optional, overlay only: auto | upper | lower (absent = auto)
  "transition": "slide",     // optional: a transition id of the style (absent = style default)
  "sound": "whoosh"          // optional: SFX id or "none" (absent = style default)
}]
```

- Picture or video is **detected by probing**; the agent never states it.
- Defaults are never written into the plan (that would change every `planId`), so
  `BrollItemSchema` has no zod `.default()`.
- `broll` ids are registered in `plan-id-owners.ts` (`DUPLICATE_ID`).
- Analysis-dependent checks go in `checkPlanAgainstAnalysis`.

### How the engine draws it

1. **Timing** (`render/src/domain/broll-schedule.ts`):
   - The window comes from `resolveAnchor`, so it is in output time and **plays smoothly across
     any cut inside it**, which hides jump cuts.
   - **Hook:** full, fit, split and cutout start after `hookEndMs` (`BROLL_HOOK_DELAYED`), or are
     dropped if nothing is left. Card and overlay stay and warn `BROLL_HOOK_OVERLAP`; the hook
     draws on top.
   - **Entry and exit** take the transition's designer durations. If the window is shorter than
     entry plus exit, both are scaled down proportionally, to no less than the designer minimum.
   - **Back-to-back B-rolls**: no exit for the first; the second enters over it.
2. **Geometry per canvas** (`render/src/domain/broll-layout.ts`):
   - **Cover-fit with `focus`** for full, split and cutout.
   - **Contain-fit over a blurred, darkened copy** for `fit`.
   - **Card:** a designer box, frame and radius, and a dim of the footage.
   - **Overlay:** a designer box size, placed clear of the face and the caption box; `position`
     picks upper or lower.
   - **Split:** B-roll in one band, footage in the other. A canvas that cannot split falls back
     to `card` with `BROLL_SPLIT_FALLBACK`.
3. **Layer order:**
   - **`cutout`** draws behind the speaker.
   - **Other layouts** draw just before the hook:
     `footage → back cues → behind visuals → speaker → in-front → visuals → B-roll → hook → captions`.
   - Back cues are hidden while full, fit, split or cutout B-roll is on.
   - When an opaque full or fit B-roll is fully on screen, the footage and speaker passes are
     skipped.
4. **Transitions** (`broll-motion.ts`): the style's `broll.json` gives each transition as numbers
   (duration, a cubic-bezier easing, from/to for opacity, offset and scale). The engine only
   interpolates them; there is no animation code per style. The exit mirrors the entry.
5. **Sound:** at each B-roll's entry, the plan's `sound`, or else the style default for that
   transition, goes into the existing SFX mix. `"none"` silences it. A plan `audio.sfx` entry
   within 300 ms warns `BROLL_SOUND_STACKED`.
6. **Pictures:** decoded once per canvas and layout box, then cached. EXIF orientation applied;
   converted to sRGB 8-bit; alpha kept; huge photos scaled down at decode time. HEIC on Mac goes
   through `sips` to a cached PNG.
7. **Video clips** (Part B): one FFmpeg frame reader per clip, muted, on the reel's frame grid,
   last frame held at the end.

### Style contract (designer data)

- `styles/<id>/broll.json` holds: `defaultTransition` and its transitions
  (`{label, durationMs, minMs, easing, from, to, sound, leadMs, gainDb}`); the card look (box
  sizes per canvas in design pixels, radius, frame colour and width, dim opacity); the overlay box
  size and margins; the `fit` blur radius and darken amount; the default layout guidance text.
- A style **without** `broll.json` still renders B-roll with built-in neutral defaults (fade, no
  sound) and gives the warning `BROLL_STYLE_DEFAULTS`.
- **Mural** gets a `broll.json` marked as an engineering stand-in (like 0009).
- `GUIDE.md` gets a B-roll section: which layout for what, at most one B-roll every few seconds,
  leave the first sentence to the speaker, check with `look`.

### Issue codes

Checked in the shared validators, so `plan_edit` and `render` agree.

| Code                                          | Severity | When                                                                             |
| --------------------------------------------- | -------- | -------------------------------------------------------------------------------- |
| `BROLL_FILE_NOT_FOUND` / `BROLL_NOT_READABLE` | error    | path missing, or a folder, or no permission (macOS privacy hint as for clips)    |
| `BROLL_UNSUPPORTED`                           | error    | not a decodable picture or video (e.g. an audio file, PDF, corrupt file)         |
| `BROLL_HEIC_UNSUPPORTED`                      | error    | HEIC on Windows or Linux                                                         |
| `BROLL_WORD_CUT`                              | error    | every word in the anchor is cut (matches `FEATURED_WORD_CUT`)                    |
| `BROLL_OVERLAP`                               | error    | two B-rolls overlap in output time                                               |
| `BROLL_OVERLAPS_VISUAL`                       | error    | a B-roll overlaps a data visual in output time                                   |
| `BROLL_TOO_SHORT`                             | error    | window under 600 ms after cuts                                                   |
| `BROLL_CUTOUT_NO_PERSON`                      | error    | `cutout` on a story-mode reel or an analysis without person masks                |
| `BROLL_TRIM_PAST_END`                         | error    | `trimStartMs` is at or past the clip length (Part B)                             |
| `BROLL_CLIP_SHORT`                            | warning  | clip (after trim) is shorter than the window: last frame held (Part B)           |
| `BROLL_HOOK_DELAYED` / `BROLL_HOOK_OVERLAP`   | warning  | see the hook rule above                                                          |
| `BROLL_LOW_RES`                               | warning  | picture or clip too small for its box: it will look soft                         |
| `BROLL_SPLIT_FALLBACK`                        | warning  | the canvas can't split, so a card is drawn instead                               |
| `BROLL_IGNORED_FIELD`                         | warning  | `trimStartMs` on a picture, `position` on a non-overlay, `transition` on a split |
| `BROLL_TRANSITION_UNKNOWN` / `SFX_UNKNOWN`    | warning  | unknown name: style default used, with a did-you-mean suggestion                 |
| `BROLL_SOUND_STACKED`                         | warning  | the B-roll sound lands within 300 ms of a plan SFX                               |
| `BROLL_HDR_APPROXIMATE`                       | warning  | HDR clip (e.g. iPhone HLG) converted approximately (Part B)                      |

### Part A and Part B

- **Part A: pictures** (mergeable on its own): docs, schema field and checks, a decoder spike,
  probe plus HEIC, the style contract, render domain and passes, sound, MCP, edit commands,
  golden fixtures and the picture-only golden case.
- **Part B: video clips**: encode frame reader (trim, frame grid, colour, rotation, scale per box,
  blurred copy for `fit`, no audio, hold last frame), render wiring (readers opened and closed by
  window, flat memory with three clips), video checks, golden video case, speed measurement.

## Decisions taken in this plan

Taken while drafting the Part A plan (2026-12-10). Later tasks quote this list.

- **Video in Part A.** Video files, and animated GIF (which counts as video), are refused with
  the error `BROLL_VIDEO_NOT_YET` until Part B.
- **`transition` and `sound` are id strings, not enums.** The valid ids belong to the style and
  the SFX library. An unknown id is a warning with a fallback (`BROLL_TRANSITION_UNKNOWN`,
  `SFX_UNKNOWN`), not a schema error.
- **Split layouts.** Both halves cut in and out hard, like split visuals; the entry sound still
  plays. (Changed in the final review, I4: a picture fading in over the split's empty half showed
  black.) A named transition other than `none` on a split warns `BROLL_IGNORED_FIELD` when some
  plan canvas splits; where a split falls back to `card`, the card keeps the transition.
- **Back-to-back** means a gap of 250 ms or less. The first B-roll then skips its exit.
- **Hook delay.** If waiting for the hook leaves less than 600 ms, the B-roll is dropped.
- **Transparent pictures.** `full` and split sit over black; `fit` over its blurred backdrop;
  `card` over the frame colour; `overlay` and `cutout` keep the alpha.
- **HEIC** is detected by the `ftyp` brand in the file header, not by the file extension.
- **Upright size** (final review I1). FFmpeg keeps a JPEG's EXIF orientation off the stream, so
  the probe reads the Orientation tag from the file head and reports the upright size (5–8 swap
  width and height), the size the decoder returns. `sips` keeps a HEIC's orientation as PNG
  metadata, which the decoder ignores, so the HEIC cache PNG is turned upright with further
  `sips` runs before it is kept (cache names carry a `v2` key for this). PNG and WebP orientation
  tags are not applied (the decoder ignores them too), so probe and decoder still agree.
- **Overlay `auto`** tries the upper position, then the lower, and takes the one with the least
  overlap; with no face track it uses the upper.
- **Card placement.** The card is centred in the safe area above the captions, with a per-canvas
  design box. A 9:16 box is required in every style's `broll.json`.
- **Low resolution** means the picture needs more than 2x enlargement to fill its box.
- **Memory.** Each picture is decoded 1.5 s before its window (`BrollArtStore`, called before
  every frame) and let go after its last draw, back-to-back hold included; two items on one file
  and box share one decode until the later one ends. The first picture is decoded before frame 0,
  so a broken first file still fails before anything is written; a later broken file stops the
  render at its window (sink aborted). Decoding all 40 pictures up front grew RSS by about 1.2 GB
  (final review I2). Crop-at-decode for cover layouts would save more but changes pixels, so it is
  left for later.
- **`BROLL_STYLE_DEFAULTS` is a warning.** `PlanIssue` has no info severity, and this change adds
  none.
- **Two new codes:** `BROLL_MEDIA_MISSING` (a wiring bug: a plan item has no probed media) and
  `BROLL_STYLE_INVALID` (a broken `broll.json`, with the field path).
- **Entry sounds** are computed in output time (after cuts and any hook delay) and then mapped
  back to source time. Their SFX id is `broll-<id>`. The B-roll entry sound lands at the start
  word's source time minus the designer `leadMs`, shifted if the hook delayed the B-roll.
- **`Surface.drawImage` is the one new compositor call.**
- **No `RenderReport` change.** Stills and look times come from the plan.
- **Render has its own safe box and speaker boxes.** Render cannot import `viz`, so it does not
  reuse viz's placement code; it keeps small copies (`safeBox`, `speakerBoxes`).
- **Picture decoder: A** (`@napi-rs/canvas` `loadImage` + canvas `filter: blur()`), decided by
  the Task 3 spike on 2026-12-10. The adapter is `napi-image-decoder.adapter.ts`. A passed every
  must-pass (★) check; B (single-frame FFmpeg `rawvideo rgba` decode + `gblur`) failed the
  cross-platform ★ and the P3 and CMYK checks. A applies EXIF orientation and the embedded ICC
  profile itself, so the adapter needs no EXIF reader. Numbers (Mac: Apple M5, not the M1 Air
  the target names; CI: GitHub `ubuntu-24.04` and `windows-latest`, run 48523313326; each
  picture decoded into a box of at most 1080×1920, backdrop 1080×1920 at `blurPx` 48):

  | Check                                          | A: napi-rs/canvas                     | B: FFmpeg                                 |
  | ---------------------------------------------- | ------------------------------------- | ----------------------------------------- |
  | ★ 8 EXIF orientations upright                  | pass on Mac, Linux, Windows           | pass on Mac, Linux, Windows               |
  | ★ 50 % alpha round-trip (want 200,100,50,128)  | 199,100,50,128 (±1): pass             | 200,100,50,128 (±0): pass                 |
  | ★ 48 MP decode time (Mac M5 / Linux / Windows) | 58 ms / 347 ms / 292 ms: pass         | 77 ms / 177 ms / 170 ms incl. spawn: pass |
  | ★ 48 MP peak RSS growth (Mac)                  | 267 MB (Windows 260 MB): pass         | 105 MB (FFmpeg child): pass               |
  | ★ Linux and Windows bytes vs Mac (sRGB, ±2)    | byte-identical (max diff 0): pass     | testsrc JPEG max diff 13: **fail**        |
  | P3 patch vs its sRGB conversion (±4)           | 215,42,50 vs 217,42,52 (±2): pass     | 198,60,58 (ICC ignored, ±19): fail        |
  | 16-bit PNG (±12)                               | ±2: pass                              | ±2: pass                                  |
  | CMYK JPEG vs ColorSync's sRGB (±12)            | ±3: pass                              | ±55: fail                                 |
  | Backdrop per image (≤ 150 ms)                  | 48 ms Mac, 49 ms Linux, 35 ms Windows | 50 ms Mac, 87 ms Linux, 81 ms Windows     |

  B's cross-platform difference likely comes partly from FFmpeg versions (Mac 9.1, CI 8.1); it
  fails either way, since users' FFmpeg versions vary too. One follow-up for the adapter: the
  canvas blur fades to transparent where the cover rectangle meets the canvas edge (corner
  alpha 129), so the backdrop must overscan or be drawn over an opaque fill.

## Part A results (verification, 2026-12-10)

Machine: Apple Silicon Mac (not the M1 Air), other sessions active, 1-minute load 1.7 to 7.9.
Branch `feat/broll-a` against `main` (`fdf601b`, code identical to `origin/main`).

- **Checks:** `pnpm check` (5805 unit and golden tests), `pnpm knip`, `pnpm test:integration`
  (238 passed, real-engine default-look pin included) and `pnpm style:check mural` all pass. The
  golden smoke set passes except the known `hinglish-hindi-01.billboard-fixture` frame-250 SSIM
  (0.955); `talking-head-01.mural.broll` renders in 29 to 34 s, its baseline still needs the
  lead's approval.
- **Byte identity:** Mural reels without `broll` (`talking-head-01.mural` and `.mural.hook`) have
  identical `framemd5` and identical `planId` on `main` and on the branch.
- **End to end over MCP:** a plan with six B-rolls (one per layout, one HEIC) on 9:16 and 16:9
  has 0 errors and 3 warnings (`BROLL_SPLIT_FALLBACK` on 16:9, `BROLL_HOOK_OVERLAP`,
  `BROLL_LOW_RES`). Stills and samples: `~/reelsmith-paused/broll-stills/`.
- **Speed**, 30 s clip, Mural 9:16, render seconds over 3 runs: `main` without B-roll
  8.2 to 10.6; branch without B-roll 7.7 to 10.5 (same `planId`, same frames); branch with 5
  pictures 11.2 to 11.6. All far under the 3 minute target.
- **Memory**, 73 s clip: peak server RSS 640 to 660 MB without B-roll, 1.86 to 1.87 GB with 40
  distinct 12 MP photos (render 39 to 48 s against 28 to 29 s) when every picture was decoded up
  front. After the decode-on-demand fix (final review I2): 846 MB server peak (887 MB for the
  whole run by `/usr/bin/time -l`), render 40.6 s against 40.5 s before, same frames
  (framemd5); 700 MB without B-roll on the same machine and load.

| Edge case                       | Where it is tested                                                                                              |
| ------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| Same file twice                 | T9, T13                                                                                                         |
| Spaces, Unicode, backslashes    | T4, T13, T14                                                                                                    |
| Transparent PNG                 | T9, T11, T15                                                                                                    |
| P3, 16-bit, CMYK                | T3, T9                                                                                                          |
| Animated GIF (handled as video) | T4, then `BROLL_VIDEO_NOT_YET`                                                                                  |
| More than one canvas            | T7, T11                                                                                                         |
| Cutout on Windows and Linux     | masks are OS-agnostic; T11 runs on all three CI OSes with fake masked frames; the real ONNX check is T16 on CI  |
| Story mode                      | T2 (cutout error); B-roll over the gradient backdrop is checked in T16's end-to-end run with a `story` analysis |
| File changed after plan_edit    | T13                                                                                                             |
| Window across a cut             | T2, T6, T15                                                                                                     |
| Back-to-back                    | T6                                                                                                              |
| Hook                            | T6, T10, T15                                                                                                    |
| Captions on top                 | T10, T11                                                                                                        |
| Footage skip                    | T10                                                                                                             |
| Byte identity                   | T10, T11, T16                                                                                                   |

Not run in T16: the real ONNX cutout check on Windows and Linux (CI), the story-mode gradient
backdrop run, and the M1 Air timing.

## Alternatives considered

1. **Draw B-roll as a `viz` visual** (`visuals[]`). Rejected: viz has no image decoding, its
   display lists are for data graphics, and render must not import viz.
2. **A style cue (Lottie) with a picture slot.** Rejected: pictures are the user's files, not
   designer art, and the layouts (cover-fit, blur, split) need engine geometry.
3. **A new render layer plus designer numbers** (chosen). The look is data; the engine only
   interpolates it.

## Consequences

- Old plans, old styles and old renders are unchanged; a plan without `broll` is byte-identical
  with the same plan id.
- `packages/schema` grows by one optional field and its checks (lead-approved, v1-additive).
  Nothing else in the schema changes.
- The style contract grows by `broll.json`. Mural ships a labelled stand-in; it must not ship in
  a public release (as 0009).
- Render gains an image decoder port and one compositor call, `Surface.drawImage`. Encode gains
  `probeBroll`; MCP joins the two by shape.
- Revise gets `add_broll`, `update_broll` and `remove_broll`, with undo.
- Test media is generated by FFmpeg (`lavfi`), so there is no licence problem. The Google Drive
  asset pack is never committed, bundled or used in golden fixtures, CI or samples.
- The video reader is specified in Part B below.

## Part B: video clips

This section supersedes the Part A text that says video and GIF are refused with
`BROLL_VIDEO_NOT_YET`.

Decided on 2026-12-11 by Nanak (Phase 1 lead). Part B makes the user's own clips work in all six
layouts, with the same transitions, sounds, hook rule and overlap checks as pictures. The plan
field `trimStartMs` already exists, so there is **no schema change**. `BROLL_VIDEO_NOT_YET` is
removed.

| Topic                        | Decision                                                                                                             |
| ---------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| Clip sound                   | **Muted**, never decoded (`-an`).                                                                                    |
| Clip shorter than its window | A video **holds its last frame**, with the warning `BROLL_CLIP_SHORT`.                                               |
| Animated GIF and WebP        | **Loops** until the window ends. No warning.                                                                         |
| Start point                  | `trimStartMs` (default 0). At or past the clip length is the error `BROLL_TRIM_PAST_END`.                            |
| HDR (iPhone HLG or PQ)       | Converted **approximately** to BT.709, with the warning `BROLL_HDR_APPROXIMATE`. Same as the main footage path.      |
| `contain` and `fit` clips    | Scaled to fit **inside** the box with the aspect kept. No padding is added.                                          |
| Parked fixes taken in        | MP3 with cover art; animated WebP detection; WebP and AVIF rotation; HEIC cache cleanup (all four are listed below). |

### Clip time

At output time `t`, the frame shown comes from this point in the clip:

```
clipTimeMs = trimStartMs + (t - startMs)
```

`startMs` is where the B-roll window starts in output time. The window is in output time, so a clip
keeps playing smoothly across a cut inside it. Frames sit on the reel's own frame grid.

### Hold or loop

| Media                | When the clip runs out before the window ends       |
| -------------------- | --------------------------------------------------- |
| Video                | Hold the last frame (`tpad stop_mode=clone`), warn. |
| Animated GIF or WebP | Loop (`-stream_loop -1` on the input), no warning.  |

A `trimStartMs` on a GIF or WebP is ignored, with `BROLL_IGNORED_FIELD`.

### Issue codes

| Code                    | Severity | When                                                               |
| ----------------------- | -------- | ------------------------------------------------------------------ |
| `BROLL_CLIP_SHORT`      | warning  | video (after the trim) is shorter than the window: last frame held |
| `BROLL_TRIM_PAST_END`   | error    | `trimStartMs` is at or past the clip length                        |
| `BROLL_HDR_APPROXIMATE` | warning  | HDR clip converted approximately to BT.709                         |
| `BROLL_IGNORED_FIELD`   | warning  | changed: now also covers `trimStartMs` on an animated GIF or WebP  |

### Parked fixes taken in

- **MP3 with cover art.** An audio file with an `attached_pic` stream is refused as
  `BROLL_UNSUPPORTED` ("is an audio file"), not treated as a picture.
- **Animated WebP.** Detected even when the file gives no frame count (the packets are counted).
  It then counts as a clip that loops.
- **WebP and AVIF rotation.** The probe reads the orientation and reports the upright size, as it
  already does for JPEG.
- **HEIC cache cleanup.** The cached PNGs made from HEIC files are cleaned up, so the cache does
  not grow without limit.

### How clips are read

One FFmpeg process per clip window, with frames already at the box size, so a 4K clip in a small
overlay uses little memory. The reader is opened shortly before its window and closed after it. A
back-to-back clip opens during the previous window. The same file used twice gets two readers.
Cancelling a render kills every reader. If a file ends early or breaks half way, the last good frame
is held; only a file with no frame at all fails (`BROLL_UNSUPPORTED`). Paths always go as separate
FFmpeg arguments, never inside filter strings. A plan without `broll`, or with pictures only,
renders byte-identical to before.
