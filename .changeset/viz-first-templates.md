---
'@reelsmith/viz': minor
---

First motion-graphics engine (decision 0007). `visualFrame(request)` turns a plan `Visual`, a
theme, an output `CanvasSize` and an output time into a display list for one frame (rects, SVG
paths with trim, text runs, image refs; theme tokens or `#rrggbbaa`; opacity on every item),
with 400 ms ease-out entries, values that settle on the stressed word and a fade-out before the
next visual. `validateVisual` returns typed issues (`UNKNOWN_TEMPLATE`, `LAYOUT_NOT_SUPPORTED`,
`SLOT_INVALID`, `TOO_MANY_HIGHLIGHTS`, `UNKNOWN_PLACE`, `TEXT_TOO_LONG`, `TOO_DENSE`,
`OUTSIDE_SAFE_AREA`). Eight self-registering templates: stat-counter, comparison-bars,
line-reveal, progress-ring, before-after, steps-list, timeline and map-highlight (d3-geo with the
110m world-atlas). `findVisualMoments(words)` suggests spans and templates from a transcript.
