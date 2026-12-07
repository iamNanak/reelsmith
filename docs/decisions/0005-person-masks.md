# 0005: Person masks (spike D1, partial) and the ONNX masker and face track (P2-1)

- Status: proposed (edge accuracy pending reference masks); the ONNX masker and face track are
  merged (P2-1, `7e8844a`) and wired by P2-7 (`2be1695`)
- Date: 2026-12-07
- Code: `native/vision` (`reelsmith-vision segment`), spike scripts in `native/vision/scripts/d1/`;
  ONNX adapters in `packages/analyze/src/adapters/onnx-*.adapter.ts`
- Raw numbers:
  [`native/vision/d1-results/d1-1080x1920.csv`](../../native/vision/d1-results/d1-1080x1920.csv)

## Context

Big text sits _behind_ the speaker, so render needs a person mask for every frame. Spike D1 asks
whether Apple Vision's person segmentation (macOS 12+) is good enough, and at which quality level
(`fast`, `balanced`, `accurate`), mask size and smoothing.

The plan's pass marks: edge-band error ≤ 0.08 against hand-made reference masks; frame-to-frame IoU
≥ 0.97 on still shots; ≥ 30 fps for `balanced`; no halo on 8/10 clips in a phone review.

**What this run could and could not measure.** No reference masks exist yet, so edge-band error is
not measured. Only 5 of the planned 10 clips were used, and MediaPipe was not compared. The halo
check is a set of preview stills for a human to judge, not a phone review.

## Method

- Clips: `talking-head-01`, `backlit-01`, `low-light-01`, `hair-hands-face-01`,
  `podcast-two-speakers-01`. Up to the first 30 s of each (several clips are shorter: 8.5 to 15 s),
  at 30 fps, cover-cropped to 1080×1920.
- Pipeline exactly as production will run it:
  `ffmpeg (BGRA) | reelsmith-vision segment | ffmpeg (gray → FFV1 .mkv)`. "Pipeline fps" is frames
  divided by wall time for the whole chain. "Decode only" is ffmpeg alone, the ceiling.
- Stability: intersection over union (IoU, overlap ÷ union of the "person" areas, mask ≥ 128)
  between each frame and the one before. "Still" pairs are those where the video itself barely
  changed (mean pixel difference < 1.5 of 255 on a 90×160 grey copy). A truly steady mask on a still
  shot gives IoU near 1; flicker pulls it down.
- Size: FFV1 mask file, scaled to 30 s.
- Machine: Apple M5, macOS 27.2.1, release build, ad-hoc signed. Other agents were using the machine
  at the same time; repeated 2 s runs of the same job ranged from 41 to 71 fps, so treat fps as
  ±30%.
- Scripts: `native/vision/scripts/d1/run-d1.sh`, `mask-stats.swift`, `preview.sh`.

## Results

### Speed (pipeline fps, 1080×1920 in and out; pass mark ≥ 30 for balanced)

| Clip                    | Decode only | fast | balanced | accurate | balanced + EMA 0.5 |
| ----------------------- | ----------: | ---: | -------: | -------: | -----------------: |
| talking-head-01         |       454.5 | 83.8 |     43.2 |     16.2 |               30.6 |
| backlit-01              |        83.9 | 58.5 |     40.9 |     20.0 |               28.1 |
| low-light-01            |        58.4 | 43.1 |     34.7 |     15.0 |               27.4 |
| hair-hands-face-01      |        58.0 | 51.7 |     40.1 |     20.0 |               30.7 |
| podcast-two-speakers-01 |        82.7 | 47.0 |     36.4 |     17.3 |               31.6 |

`balanced` passes (34.7 to 43.2 fps). `accurate` runs at about half that and fails.

### Stability on still pairs (IoU mean / 5th percentile; pass mark ≥ 0.97)

| Clip (still pairs)            | fast          | balanced      | accurate      | balanced + EMA 0.5 |
| ----------------------------- | ------------- | ------------- | ------------- | ------------------ |
| talking-head-01 (791)         | 0.998 / 0.996 | 0.998 / 0.996 | 0.998 / 0.996 | 0.998 / 0.996      |
| backlit-01 (349)              | 0.993 / 0.985 | 0.968 / 0.840 | 0.968 / 0.842 | 0.978 / 0.897      |
| low-light-01 (150)            | 0.996 / 0.993 | 0.997 / 0.989 | 0.997 / 0.989 | 0.997 / 0.992      |
| hair-hands-face-01 (431)      | 1.000 / 1.000 | 1.000 / 0.999 | 1.000 / 0.998 | 1.000 / 0.999      |
| podcast-two-speakers-01 (719) | 0.998 / 0.996 | 0.993 / 0.967 | 0.993 / 0.966 | 0.996 / 0.977      |

`balanced` passes on 4 of 5 clips. `backlit-01` fails (mean 0.968, and 1 frame pair in 20 drops
below 0.84): the mask flickers against the bright window. `--ema 0.5` lifts it to 0.978 mean but
costs about a quarter of the speed. `fast` looks steadiest, but see the previews: it is steady
partly because it is coarse.

### Mask file size (FFV1, MB per 30 s)

| Clip                    | fast 1080×1920 | balanced 1080×1920 | accurate 1080×1920 | balanced 540×960 |
| ----------------------- | -------------: | -----------------: | -----------------: | ---------------: |
| talking-head-01         |            9.7 |               17.0 |               10.9 |              6.3 |
| backlit-01              |           16.3 |               94.4 |              116.2 |             35.8 |
| low-light-01            |            9.3 |               33.9 |               45.3 |             13.0 |
| hair-hands-face-01      |            2.4 |               16.1 |               12.4 |              6.7 |
| podcast-two-speakers-01 |            6.5 |               35.6 |               40.0 |             13.7 |

Soft, noisy edges compress badly, so busy clips cost the most. Half-size masks are 2.5 to 3 times
smaller.

### Preview stills for the halo review

Panels left to right: original, `fast`, `balanced`, `accurate`. The person is cut out with the mask
and laid on flat green, so any leftover background shows.

- `native/vision/d1-results/talking-head-01-f300.png`
- `native/vision/d1-results/backlit-01-f180.png`
- `native/vision/d1-results/low-light-01-f120.png`
- `native/vision/d1-results/hair-hands-face-01-f220.png`
- `native/vision/d1-results/podcast-two-speakers-01-f450.png`

First read (one reviewer, desktop screen, not the planned phone review):

- `fast` has blocky, stair-stepped edges (visible on hair and the hijab outline) and on `backlit-01`
  keeps a large piece of the chair as "person". Not usable for text-behind.
- `balanced` and `accurate` look almost the same in every still; `accurate` costs twice the time for
  no visible gain.
- `balanced`/`accurate` have soft, partly see-through areas in dark clothing (`podcast` jacket,
  `low-light` sweater): green shows through. Text behind those areas will show faintly through the
  person. A dark ring of old background also sits around the hair in `low-light-01`.
- `hair-hands-face-01` is a close-up: after the 9:16 crop the face fills the frame (coverage 99.8%),
  so it tests nothing about edges. Replace it in D1 with a clip where hair and hands cross a visible
  background.

## Decision (proposed)

1. **Default quality `balanced`.** It is the only level that meets the speed bar with clean edges.
   `accurate` is not worth twice the time; `fast` is not clean enough.
2. **Masks at 540×960 by default**, scaled up in render. Measured on a 1080×1920 input, Vision's own
   mask is 192×256 (`fast`), 384×512 (`balanced`) and 1512×2016 (`accurate`), always 3:4 and
   stretched over the whole frame. For `balanced`, 1080×1920 stores no extra detail, only 2.5 to 3
   times more bytes. The helper scales with bilinear filtering on purpose: a Lanczos filter left a
   faint ring of non-zero values outside the edge in tests, which would read as a halo.
3. **No EMA by default.** It only matters on one clip and costs ~25% speed. Keep `--ema` for a later
   "flicker" fallback once we can tell flickery clips apart (e.g. low still-pair IoU in analyze).
4. **Render should harden the mask a little** (e.g. a levels/curve step so values above ~200
   become 255) to stop text showing through dark clothing. This belongs to render and needs its own
   check against the same previews.

## Phase 2: ONNX masker and face track (P2-1)

Masks must render the same on Mac, Windows and Linux, and camera moves need to know where the face
is. P2-1 adds two ONNX Runtime adapters (`onnxruntime-node` 1.31.1, MIT) to `packages/analyze`,
returned by `createNodeOnnxAdapters()`:

- **`OnnxMasker`**: MediaPipe selfie segmentation (Apache-2.0; ONNX conversion pinned by commit and
  sha256). It runs in process between the same ffmpeg ends as the Vision helper and writes the same
  `person-mask.mkv` (FFV1 gray, display orientation, longest side ≤ 960, one frame per grid frame,
  checked after writing). The disk check and read-back are shared with the Apple Vision masker.
- **`OnnxFaceTracker`**: MediaPipe BlazeFace short range (Apache-2.0). ffmpeg decodes letterboxed
  128×128 frames, 10 samples a second, weighted non-maximum suppression. It writes `face-track.json`
  (`FaceTrackSchema`: the main face per sample, boxes as fractions of the upright frame) and sets
  `analysis.faces` to `none`, `ready` or `unavailable`.
- **Failures are warnings.** `MODEL_MISSING`, `TOOL_MISSING` (runtime cannot load), `MASK_FAILED`,
  `FACE_TRACK_FAILED` and `DISK_FULL` never fail the analysis; only `ABORTED` does.
- **Models** are in `MODEL_CATALOG` with size, sha256 and a pinned URL.
  `pnpm --filter @reelsmith/analyze models:fetch` downloads them into the gitignored `models/`
  folder.

**Which masker runs (P2-7).** macOS: Apple Vision, as decided above; the ONNX masker only when the
Vision helper is not installed. Windows and Linux: ONNX. Face track: ONNX on every OS.

### Parity: ONNX against Apple Vision

`pnpm --filter @reelsmith/analyze parity` compares the two maskers on golden clips (IoU per frame,
still-pair flicker). Pass marks from [`phase2-early-work.md`](../phase2-early-work.md): mean IoU ≥
0.9 per clip, at least real time.

| Clips                                                    | Mean IoU vs Vision | Meets ≥ 0.9 |
| -------------------------------------------------------- | -----------------: | ----------- |
| `talking-head-01`, `podcast-two-speakers-01`             |          0.97–0.98 | yes         |
| `noisy-room-01`, `walk-and-talk-01`, the `fillers` clips |          0.79–0.87 | no          |

The ONNX masker runs 2–4× faster than Vision. Three clips have a frame where one masker sees no
person (IoU 0); these are not yet inspected. Per-clip numbers come from the `parity` script; only
these ranges were recorded (`docs/progress.md`, P2-1 notes).

**Known limit.** BlazeFace short range merges distant faces; the full-range model is the fix for
wide shots.

## Still open

- Edge-band error (pass mark ≤ 0.08) needs the 30 hand-made reference masks. Pending.
- Phone halo review on 10 clips. Pending; the stills above are a start.
- MediaPipe comparison in D1 was not run; ONNX vs Vision parity is above (P2-1). Clips below 0.9 IoU
  and the IoU-0 frames still need a look.
- `backlit-01` flicker: decide between `--ema`, a render-side mask hardening, or accepting it.
