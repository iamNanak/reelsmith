# 0007: Phase 2 contracts

- Status: accepted (lead)
- Date: 2026-12-07
- Schema change: `feat(schema): Phase 2 optional fields; scaffold packages/edit`

## Context

Phase 2 (parity, see `docs/brief.md`) is built by parallel Claude agents, one per package, while
Phase 1 finishes. Every agent codes against the same contract, so the lead fixes it here first. All
additions are optional within edit-plan v1: every plan written before still parses unchanged.

## Edit-plan additions (`packages/schema`)

| Field             | Shape                                                                                     | Built by           |
| ----------------- | ----------------------------------------------------------------------------------------- | ------------------ |
| `visuals?`        | `Visual[]` = `VizSpec` + `id`; anchored to transcript words                               | viz, render        |
| `camera?`         | `{ moves: CameraMove[] }`; `range` in source ms, `kind` punch-in/zoom/punch/hit, `target` | render (+ analyze) |
| `audio.sfx?`      | `Sfx[]` = `{ id, trackId, atMs, gainDb }`; `atMs` in source ms                            | encode             |
| `grade?`          | `{ lutId, strength, ranges? }`; an owned `.cube` LUT; ranges change the look over words   | encode             |
| `style.profileId` | id of a saved `StyleProfile`                                                              | clone, mcp         |

Also in schema:

- `canvasSize(canvas)`: 9:16 1080×1920, 16:9 1920×1080, 1:1 1080×1080, 4:5 1080×1350, 4:3 1440×1080.
  Render and encode must take sizes only from here.
- `StyleProfileSchema`: what clone learns (cuts per minute, median shot, caption position and case,
  music bpm). Saved on its own, never inside a plan.
- `FaceTrackSchema` and `analysis.faces?`: analyze writes `face-track.json` next to
  `person-mask.mkv`; boxes are fractions of the rotated source frame.
- Checks: `DUPLICATE_ID` across every id, `CAMERA_OVERLAP`, `CAMERA_NOT_SORTED`, out-of-range visual
  words, camera ranges and sound times, and an `SFX_CUT` warning.

Deferred: the story-mode source (`source.kind: 'script'`). Making `source` a union breaks every
reader of `source.path`, and timing without speech needs a decision (text-to-speech or a fixed
reading pace). It lands with P2-8.

## Package handoffs

- **viz → render.** `@reelsmith/viz` exports a pure function that turns a `Visual`, a theme and the
  output time into a display list for one frame: rectangles, SVG paths (with optional trim), text
  runs (font family, weight, size in px, alignment) and image references, all in output canvas
  pixels for a given `canvasSize`. Colours are theme tokens (`accent`, `neutral`, `text`,
  `background`) or `#rrggbbaa`. Render paints display lists; viz never draws pixels. Render depends
  on viz, never the other way round.
- **Camera.** Render applies camera moves to the footage and the person-mask layers only (the
  speaker cut-out moves with the footage); captions and graphics stay fixed. `target: 'face'` uses
  `face-track.json`, smoothed; with no face track it falls back to the frame centre and reports a
  warning.
  The accents `punch` and `hit` (Mirage Step 3) are a second layer on one stressed word:
  `range.startMs` is the moment, `range.endMs` the end of the effect (200–1500 ms). A punch
  eases in over the 120 ms before its moment, a hit peaks on it; both decay exponentially and are
  exactly 1 at the end. They run on output time from the moment, so a cut in the decay does not
  jump. One accent at a time; an accent inside a punch-in or zoom multiplies its scale and uses
  that move's aim; the product stops at 2. Checks: `CAMERA_SCALE_RANGE`, `CAMERA_ACCENT_RANGE`
  (errors), `CAMERA_ACCENT_CUT`, `CAMERA_ACCENTS_CLOSE`, `CAMERA_ACCENTS_MANY` (warnings).
- **Split screen** (Mirage Step 6). A visual with `layout: 'split'` shows in the top half and the
  speaker's footage in the bottom half, only while its words are spoken (schema
  `splitActiveRange`: hard cut in and out, ended early by the next visual). Hard cut remains the
  default; a gated morph is allowed by ADR 0020 C3. Schema `splitRow`
  gives the row both halves meet at: half the height on 9:16 and 1:1; none on other canvases or
  when the captions start in the top half, and then the visual is full-screen (viz `layoutOn`,
  render `SPLIT_CANVAS_FALLBACK`). viz draws an opaque top panel and a `SPLIT_SEAM_PX` accent seam
  and lays the template out in the panel. Render clears the surface and copies an unscaled band of
  footage rows with `Surface.drawFrameBand(frame, { srcY, destY, height })` (fully opaque, exact
  bytes, the rest of the surface untouched), aimed so the median face sits 25% down the band.
  During a split the speaker cut-out, behind-speaker visuals and Lottie cues are not drawn
  (`CUE_IN_SPLIT`); captions stay on top.
- **Canvases.** One template adapts by placing its safe box inside `canvasSize`; the 9:16 safe zones
  scale with the frame. Render and encode drop their hard-coded 1080×1920 constants.
- **Encode.** Grades go through `FilterGraphBuilder` (`lut3d`, blended by `strength`); SFX join
  `buildMix` and stay under the −14 LUFS / −1 dBTP targets; an SFX inside a cut is dropped.
- **Clone.** Works only on files the user supplies; nothing is downloaded. TypeScript and FFmpeg
  only by default; OCR is an optional sidecar.
- **Edit.** `@reelsmith/edit` holds edit commands (`apply`/`undo` on an `EditPlan`, addressed by
  ids) and a history with undo/redo. Commands never bypass `parseEditPlan` and the checks.

## Wiring and order

- No agent edits `packages/mcp/src/container.ts` or adds MCP tools in wave 1. P2-7 wires everything
  after wave 1 merges.
- No Phase 2 agent edits `tests/golden` until W5 (golden runner) has merged.
- Assets (LUTs, SFX, ONNX models) are CC0 or owned. Models download to the gitignored `models/`
  folder with a checksum, never into git.

## What landed

Wave 1 and the wiring are merged on `main`. Public APIs are in [0003](0003-package-apis.md); masks
and the face track in [0005](0005-person-masks.md).

| Id   | Commit               | Package | What landed                                                                                                                              |
| ---- | -------------------- | ------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| P2-1 | `7e8844a`            | analyze | ONNX person masks (MediaPipe selfie segmentation) and face track (BlazeFace short range), `models:fetch`, `parity`                       |
| P2-2 | `3fce26d`            | render  | Five canvases from `canvasSize()`; style, slot-binder and effect registries; camera pass (face target); visual pass for display lists    |
| P2-3 | `aca120b`            | encode  | Five canvases; LUT grades (`lut3d`, blended by strength); SFX in the mix; bundled CC0 LUTs and SFX                                       |
| P2-4 | `63d02cc`, `ffd8a65` | viz     | Display list and `visualFrame`; 8 templates; `validateVisual`; `findVisualMoments`                                                       |
| P2-5 | `55cdbc8`            | clone   | `learnStyle` on 3–5 local reels → `StyleProfile` (cut pace, caption position, tempo); no downloads                                       |
| P2-6 | `058906c`            | edit    | 22 id-addressed edit commands, composite edits, `EditHistory` with undo/redo                                                             |
| P2-9 | `c0805c0`            | render  | Bundled font library: 36 families, 80 static faces, `createFontLibrary()`                                                                |
| P2-7 | `2be1695`            | mcp     | Wiring of all of the above; one file per canvas; new tools `list_assets`, `find_visual_moments`, `clone_style`, `revise`, `undo`, `redo` |

How it matches the contract above:

- **viz → render** as agreed: viz returns display lists, render paints them
  (`RendererDeps.visualFrames`). Render keeps its own copy of the display-list types as a port.
- **Camera** as agreed: footage and the speaker cut-out move together; `target: 'face'` reads
  `face-track.json`, else the frame centre with `FACE_TRACK_MISSING`.
- **Canvases**: render and encode take sizes only from `canvasSize()`; 9:16 output is unchanged from
  Phase 1.
- **Encode**: grades through `lut3d` and SFX in `buildMix`, both under −14 LUFS / −1 dBTP; an SFX
  inside a cut is dropped with `SFX_CUT`.
- **Clone**: local files only (`URL_NOT_SUPPORTED`); FFmpeg and TypeScript only; OCR is an optional
  `CaptionTextReader`.
- **Edit**: every command goes through `parseEditPlan` and the checks; mcp's `revise` uses it.
- **Wiring order** held: P2-7 changed `packages/mcp/src/container.ts` and added the tools after wave
  1 merged.

Not landed yet (see [`../progress.md`](../progress.md)): story mode moved from P2-8 to P2-10 (in
progress; no schema change); Windows CI is P2-8; visuals that never overlap captions are P2-11.

## Later addition: `reframe` (lead-approved)

`reframe?: 'face' | 'center'` on the edit plan, optional within v1. It says how the clip is cropped
when the canvas is narrower or shorter than the clip (P2-12 auto-reframe).

- **Absent or `face`**: the crop follows the face track, exactly as before the field existed (the
  default encode graph is pinned by a test). With no usable face track (none, unreadable,
  invalid, or no face ever seen) encode keeps the centre crop and warns `REFRAME_NO_FACE_TRACK`;
  mcp copies it into the render report. A canvas that shows the whole frame never warns.
- **`center`**: always the fixed centre crop, footage and person mask alike; frames carry no
  `crop`, so render's camera aims through the same centre crop.
- **Source mode** (`encodeSourceReel`, no render pass) re-encodes through the same video chain, so
  it takes `faceTrackPath` and `reframe` and follows the face with the same crop path and FFmpeg
  expression as frame mode. Nothing picks between the modes (mcp always renders frames), so no
  mode switch or extra warning is needed.
- **Edit**: `setReframe` on a new `reframe` slice.

## Later addition: `broll` (lead-approved)

`broll?: BrollItem[]` on the edit plan (at most 40), optional within v1. Each item is `id`, `path`,
`anchor` (start and end word), `layout`, and optional `trimStartMs`, `focus`, `position`,
`transition` and `sound`. Design and decisions: [0014](0014-broll.md).

- **Absent**: the plan renders exactly as before, with the same plan id. No defaults are written
  into the plan (no zod `.default()`), and `transition` and `sound` are plain id strings.
- **Checks sit in three places.**
  - schema (`checkPlanAgainstAnalysis`): `DUPLICATE_ID`, word range, `BROLL_WORD_CUT`,
    `BROLL_OVERLAP`, `BROLL_OVERLAPS_VISUAL`, `BROLL_TOO_SHORT`, `BROLL_CUTOUT_NO_PERSON`,
    `BROLL_IGNORED_FIELD` for `position`.
  - render (`validateBroll`, run by `plan_edit` and `render`): hook delay and overlap, low
    resolution, split fallback, unknown transition, style defaults, stacked sound, and
    `BROLL_VIDEO_NOT_YET` in Part A.
  - mcp (`engineIssues`): file missing, unreadable, unsupported, HEIC on Windows and Linux, and
    `SFX_UNKNOWN`.
- **mcp → render**: mcp probes each unique file once and passes a `BrollMediaMap` (broll id →
  facts such as kind, size, orientation) in `RenderRequest.broll`. Render never opens the plan's
  paths for probing; a missing entry is `BROLL_MEDIA_MISSING`.
- **mcp → encode**: `Encode.probeBroll` (ffprobe, plus `sips` for HEIC on macOS) returns the
  facts mcp turns into the map. Render does not import encode and encode does not import render;
  mcp joins them by shape, like `ReelEngines`.
- **Render** takes the entry sounds as extra `Sfx` entries (`broll-<id>`) for the encode mix.
- **Edit**: `add_broll`, `update_broll`, `remove_broll` on a new `broll` slice.
