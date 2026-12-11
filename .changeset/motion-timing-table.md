---
'@reelsmith/viz': minor
'@reelsmith/render': minor
---

One shared motion-timing table (`motionTiming`, `MOTION_TIMING` in `@reelsmith/viz`): named
easings, entrance and exit lengths, stagger and overshoot per intensity (subtle, normal, punchy)
for caption words, emoji pops, data visuals, the built-in B-roll fade, and the cue and hook card
targets designers time their Lottie to. Caption pops, builds and markers, emoji pops, visual
entrances and staggers and the built-in B-roll fade now read from it; normal renders captions
exactly as before. Emoji pops fade out in 200 ms (was 260, so exits are faster than entrances)
and map markers stagger 90 ms (was 150, the shared list stagger). Caption `build` gains an
optional `blurPx` (a per-word blur-in) and an optional `ms` (the shared caption-word length);
Mural gets a `blur-in` preset.
