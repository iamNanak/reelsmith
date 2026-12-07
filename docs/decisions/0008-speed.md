# 0008: End-to-end speed (D6)

**Status:** measured on an Apple M5. The M1 Air number the brief names is still open.

## Question

Does a 30 s clip go from raw file to finished reel in under 3 minutes (brief, "Numeric
targets")?

## How it was measured

- **Clip:** the first 30 s of `talking-head-01`, re-encoded so audio and video both last
  30.02 s (VP9 + Opus WebM, 1080×1920 source frame size kept by the engine).
- **Path:** the real MCP server through `pnpm mcp:smoke` with `--style billboard-fixture`: analyze
  (whisper words, VAD, fillers, Apple Vision person mask) → plan_edit → render (CanvasKit +
  Lottie, VideoToolbox H.264) → look.
- **Cache:** a fresh `REELSMITH_HOME` for each run, so analyze is never served from cache.
- **Machine:** Apple M5, 24 GB, on mains power. No agents or test suites were running; the load
  average was 3–5.
- **Date:** 2026-12-07, `main` at `1708ae7`.

## Results

| Run | Analyze | Render | Look  | Total  |
| --- | ------- | ------ | ----- | ------ |
| 1   | 11.0 s  | 19.1 s | 0.3 s | 30.4 s |
| 2   | 10.8 s  | 19.8 s | 0.3 s | 30.9 s |
| 3   | 11.0 s  | 21.6 s | 0.4 s | 33.1 s |

The median is 30.9 s, about 6× inside the 3-minute target. The spread is 9%, and no run was
more than 2× the median.

## The 25× slow runs (cause unknown)

It happened twice on Dec 7, and quiet-machine runs before and after were normal:

1. The full 72 s clip took 1486 s (analyze 287 s, render 1198 s) instead of about 62 s. It ran
   on battery while 4–7 agents were building and testing (load 20–130).
2. The 30 s `-c copy` clip spent more than 13 minutes in render instead of about 20 s. It ran
   on mains power with no agents running. It was the first run straight after `pnpm build`;
   load peaked at 24. The slow processes were the render's node server (about 160% CPU) and the
   source-decode ffmpeg (about 140%). The run ended before a sample could be taken.

Three more runs of the same clip took 26.8–27.4 s. So "battery plus CPU contention", the first
guess, does not explain case 2. The real cause is still unknown.

**Next time:** run with a watchdog: start the run, and if render passes 75 s,
take `sample <pid> 3` of the node server and of each ffmpeg. Keep the samples with the run log.

## Found on the way

A 30 s cut made with `-c copy` has audio that ends 36 ms before its video. That render failed its
final check (`OUTPUT_INVALID: audio lasts 29994 ms but video 30030 ms`): encode did not pad the
audio to the timeline. Fixed in P1-G: each speech span is padded with silence to its planned length. The
same clip then failed a hidden older check: true peak −0.7 dBTP after AAC. The encoder target is
now −2 dBTP, and the clip passes at −14.1 LUFS and −1.2 dBTP. The timings above come from a clip
without this mismatch.

## Still open

- **M1 Air run.** The brief's gate names an M1 Air. Someone with one runs the steps above three
  times and adds a row here.
- **Windows and Linux.** The ONNX masker replaces Apple Vision there (P2-1); measure once P2-8's
  Windows path is green.
