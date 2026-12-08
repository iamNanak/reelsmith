# 0006: Renderer engine (spike D3)

- Status: proposed (the lead decides after review)
- Date: 2026-12-07
- Spike code: [`spikes/d3/`](../../spikes/d3/) (throwaway; not a workspace package)
- Evidence: [`spikes/d3/results/`](../../spikes/d3/results/) (JSON per test, two PNGs)

## Context

`packages/render` draws every output frame: the footage, a designer Lottie cue (the big
Billboard word), the speaker cut-out on top of it, and word-by-word captions. It must:

- play designer Lottie files with **our** text and colours injected (we edit the Lottie JSON
  ourselves, so this works with any player);
- shape Devanagari, Hinglish and emoji correctly, using **only bundled fonts** (Mac and Windows
  must look the same);
- composite the speaker with the person mask to exact pixel values;
- keep up with the encoder (30 s of 30 fps video = 900 frames) without growing memory;
- give the same bytes for the same input every time (golden tests hash frames).

Two Skia-based candidates were tested, plus a hybrid of both.

| Candidate         | Version | Licence      | What it is                                                         |
| ----------------- | ------- | ------------ | ------------------------------------------------------------------ |
| `canvaskit-wasm`  | 0.42.0  | BSD-3-Clause | Skia compiled to WebAssembly; Skottie (Lottie) and Paragraph       |
| `@napi-rs/canvas` | 1.2.1   | MIT          | Native Skia for Node (prebuilt binary per OS); has a Lottie player |
| Hybrid            | both    | both         | napi composites; CanvasKit draws Lottie cues and captions          |

Versions and licences were checked in the npm registry (`npm view`) on 2026-12-07; both are on
the allowed list. CanvasKit needs its `bin/full` build: the default build has no Skottie.

Fonts used (all OFL, downloaded into the spike, not committed): Noto Sans Bold, Noto Sans
Devanagari Bold, Noto Color Emoji (COLRv1, 25 MB).

## How the tests were run

A hand-written Lottie fixture ([`spikes/d3/fixture.js`](../../spikes/d3/fixture.js)):
1080×1920, 30 fps, a text layer `slot:hero` (no embedded glyphs), a card whose fill is named
`color:accent`, and markers `in` / `hold` / `out`. Injection is a plain JSON edit by layer name.

Every engine implements the same small interface, and `run.js` runs the same tests on it. The
T4 pipeline per frame: footage background → Lottie cue → masked speaker → captions (10 words,
one highlighted, one Devanagari, one emoji) → read the RGBA bytes back. Source frames are
synthetic 1080×1920 RGBA with a soft ellipse as the person mask; the Lottie cue is seeked at
fractional frames (29.97 fps output against a 30 fps cue).

Machine: Apple M5, 10 cores, 24 GB, macOS 27.2.1, Node 24.22.3. **Other agents were running at
the same time (load average 6–9.5)**, so the speed numbers are pessimistic and noisy: the same
engine varied by up to 2× between runs. Each row gives the last run; ranges are noted.

## Results

| Test                                        | canvaskit                                | @napi-rs/canvas                                    | hybrid (tuned)                |
| ------------------------------------------- | ---------------------------------------- | -------------------------------------------------- | ----------------------------- |
| T1 inject text + colour, markers            | pass                                     | **fail**: text injected but drawn in a system font | pass                          |
| T1 fractional seek (2 < 2.5 < 3)            | pass                                     | pass                                               | pass                          |
| T2 Devanagari in captions                   | pass (17 code points → 12 glyphs)        | pass                                               | pass (CanvasKit text)         |
| T2 Devanagari in a Lottie text layer        | pass                                     | **fail**: tofu boxes, no shaping                   | pass                          |
| T2 emoji ZWJ sequences (🏳️‍🌈 ❤️‍🔥 👨‍👩‍👧)           | pass                                     | **fail**: 🏳️‍🌈 → 🏳️ 🌈, ❤️‍🔥 → ❤️ 🔥                   | pass                          |
| T3 masked composite, exact pixels           | pass (after fix, below)                  | pass                                               | pass                          |
| T4 900 frames, mean / p95 ms per frame      | 112.9 / 192.3 (best run 74 / 109)        | 15.7 / 23.0 (best run 10.6 / 19.2)                 | **21.4 / 37.4** (46.8 fps)    |
| T4 slowest pass                             | masked speaker 104 ms                    | background 5.6 ms                                  | background 6.1 ms             |
| T5 RSS over 1,800 frames (start → end)      | 130 → 136 MB, flat                       | 95 → 174 MB, flat from frame 150 (peak 208)        | 160 → 293 MB, flat (peak 444) |
| T6 workers (only CanvasKit failed T4)       | 4 workers: 34.8 fps, p95 134 ms          | not needed                                         | not needed                    |
| T7 same sha256 twice + across 2 processes   | pass                                     | pass                                               | pass                          |
| T8 init (load + fonts + Lottie) / 1st frame | 95 ms / 163 ms                           | 318 ms / 24 ms                                     | 322 ms / 60 ms                |
| T8 install size on disk                     | 24.8 MB (all builds; `full` wasm 8.2 MB) | 28.1 MB (macOS arm64 binary)                       | 52.9 MB                       |

Pass marks from the plan: T1, T2, T3, T5, T7 are hard gates; speed needs ≥ 20 fps mean and
p95 ≤ 60 ms per frame with at most 4 workers.

- T1 evidence: [`t1-lottie-text.png`](../../spikes/d3/results/t1-lottie-text.png).
- T2 contact sheet for a Hindi reader: [`t2-contact-sheet.png`](../../spikes/d3/results/t2-contact-sheet.png).
  The shaping counts and the pictures look right to us, but **T2 is not passed until a Hindi
  reader signs off** the CanvasKit column (conjuncts in क्षत्रिय, the reph in र्क, the
  ि matra in किसी).
- The untuned hybrid (whole-frame layers, captions redrawn every frame) measured 23.0 / 30.3,
  39.0 / 56.4 and 44.3 / 90.6 ms in three runs as load rose. The tuned hybrid moves only each
  layer's bounding box between the engines and redraws captions only when the highlighted word
  changes. It produced the **same frame hash** as the untuned one, so the tuning loses nothing.

## What we learned (worth knowing before building on it)

1. **napi's Lottie player ignores our fonts.** `GlobalFonts.registerFromPath` (under the Lottie
   font name, the family name, or as `fPath`) did not change the Lottie text font. Text falls
   back to a system font, and Devanagari shows as tofu boxes. Plain `fillText` does use the
   registered fonts. That breaks "bundled fonts only" and Mac/Windows parity.
2. **CanvasKit is slow at blending big images.** Copying a full frame takes ~0.2 ms, but a
   full-frame alpha blend takes ~45–55 ms in WebAssembly (about 25 ns a pixel), and the masked
   speaker pass is exactly that. Workers raise throughput but not the time per frame.
3. **"Opaque" images still copy their alpha in CanvasKit.** Drawing the footage with
   `AlphaType.Opaque` left the mask in the canvas alpha (0 / 128). A colour-matrix fix cost
   ~70 ms a frame; setting alpha to 255 in JS first costs ~3 ms. napi has the reverse problem:
   `putImageData` stores premultiplied pixels, so the colour under alpha 0 is lost unless
   alpha is forced to 255 first. Either way the background pass must force alpha to 255.
4. **napi frees pixel buffers only when the event loop turns.** In a tight synchronous loop,
   `getImageData` (and `canvas.data()`) grew RSS by 8 MB a frame, to 14.4 GB at frame 1,800.
   With one `await` per frame, which the real loop has anyway (`await sink.write(frame)`),
   memory stays flat. The render loop must never render frames back to back without yielding.
5. **CanvasKit draws a Skottie animation into the wrong place without an explicit
   destination rectangle.** Always pass `XYWHRect(0, 0, w, h)` to `render`.
6. Noto Color Emoji is 25 MB. Bundling it versus downloading it on first use is a packaging
   decision for the lead.
7. **Band compositing (render speed step 3, added 2026-12-09).** Most frames change only a strip
   of rows (the caption, sometimes a cue), and on napi the first read after a draw costs a pass
   over the whole canvas however few rows changed, so a dirty-rect put saves almost nothing.
   The napi surface therefore records each frame's steps and decides at `read()`
   (`planComposite`, a pure domain function): footage with nothing over it is copied in JS with
   alpha 255 and never touches Skia; unscaled footage plus layers and its own speaker cut-out
   within **70 % of the rows** goes through a canvas only as tall as that band, and every
   other row is the footage copied through; anything else (a camera view, a split, a speaker of
   another frame or through a view, more than 70 % of the rows) keeps the whole-frame path.
   The 70 % is the measured break-even (between 60 % and 75 % of the rows). The bytes are the
   same because opaque footage reads back exactly and layers arrive rasterised at whole-pixel
   boxes, drawn 1:1. **Camera restore:** a scaled camera draw picks up 1-unit rounding from
   what the canvas held before, so the whole canvas catches up on the previous frame's steps
   before a camera frame that follows band frames is drawn. `bands: false` in `createRenderer`
   switches back to whole frames. Measured on an Apple M5 (compositing only, null sink, median
   of 3 interleaved runs, each started at 1-minute load under 3): talking-head-01 × mural
   21.0 s → 10.8 s (−48 %; 6 footage, 2,186 band, 0 whole frames); the same clip with camera
   moves and behind, lower-plate, split and full-screen visuals 39.1 s → 31.2 s (−20 %; 6 / 1,377
   / 809, 4 restores). Per-frame MD5s and the golden smoke framemd5 are unchanged.
   **Platform fallback (added 2026-12-09):** leaving the speaker out of the rows outside the
   band, like the speaker pass skipping its redraw when nothing is under it, assumes that
   blending a frame's own pixels over its opaque copy changes no byte. Arm64 Skia builds of
   @napi-rs/canvas do that (macOS, and linux/arm64 in Docker); the x64 builds round some
   blends one step off (CI on ubuntu and Windows; linux/amd64 in Docker: 252 of 256 alpha
   values, at most 1). `createRenderer` therefore probes the blend once per process
   (`napi-blend-probe.ts`: every value at every alpha, about 15 ms) and turns both speed paths
   on only where it is exact; elsewhere every frame takes the whole-frame path with the
   speaker drawn, byte-identical to before the speed steps. No tolerance was added to the
   byte tests; `napi-blend-probe.test.ts` pins the probe's answer per platform, so arm64
   losing the property fails a test instead of silently slowing down. The band path keeps
   one canvas pair per band height (up to four) rather than making a pair at every height
   change (36 pairs in the 1,800-frame soak, 5 now). Locally this changed neither speed nor
   RSS measurably: the soak's RSS growth is noise of ±70 MB with bands on or off, and a
   5,400-frame run levels off by frame 900 either way (no leak found). macOS CI's soak grew
   +24 to +148 MB before band compositing and +94 and +167 MB after it, so the 150 MB bar is
   close to CI's noise.

## Decision (proposed)

Use the **hybrid**:

- `@napi-rs/canvas` is the compositor: the footage background, the masked speaker, blending
  the layers, and reading the frame back for the encoder.
- `canvaskit-wasm` (`bin/full`) renders the Lottie cues (Skottie) and the captions (Paragraph)
  onto transparent layers, with only bundled fonts, and hands each layer's bounding-box pixels
  to napi.

Why: it is the only option that passes every hard gate (T1, T2, T3, T5, T7) and the speed bar.
napi alone is fast but fails T1 and T2. CanvasKit alone passes the gates but misses the speed
bar even with 4 workers (p95 134 ms against 60 ms). The hybrid ran at 46.8 fps on one thread on
a busy machine, so T6 workers are not needed.

How it maps to the planned ports: `Surface` and the frame read-back are napi; `LottiePlayer`,
`TextMeasurer` and `FontProvider` are CanvasKit. `RenderBackend` builds both. Domain code is
unaffected.

The plan's fallback (pre-render Lottie cues to an RGBA cache) is not needed. It is also easy to
add inside the hybrid later: a cue's `hold` section can reuse one cached layer.

## Risks and unknowns

- **Two Skia builds.** Text is rasterised only by CanvasKit, and pixels are blended only by
  napi, so each job has one owner. Determinism was checked on one Mac only; Mac vs Windows
  parity is not yet tested (napi ships a separate native binary per OS).
- Region sizes in the spike are fixed for the fixture. The real engine must take them from the
  Lottie layer bounds and the caption layout.
- Speed was measured under heavy load from other agents. Re-measure in spike D6 on a quiet M1
  (the gate machine), with real frames from `encode`.
- napi's native binary adds a per-OS download at install time; CanvasKit is one portable file.

## How to rerun

```sh
cd spikes/d3 && npm install   # standalone; not part of the pnpm workspace
# fonts/ (git-ignored): NotoSans-Bold.ttf, NotoSansDevanagari-Bold.ttf (notofonts, hinted ttf)
# and NotoColorEmoji.ttf (google/fonts ofl/notocoloremoji/NotoColorEmoji-Regular.ttf)
node run.js <canvaskit|napi|hybrid|hybrid-region> <t1|t2|t3|t4|t5|t7|t8>
node t6-workers.js 4
node contact-sheet.js
```
