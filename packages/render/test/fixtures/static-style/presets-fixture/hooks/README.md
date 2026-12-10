# Hook presets (stand-in)

`pills.json` is an **engineering stand-in**, not a designer template. It exists so engine code
and tests have one hook preset to load (hook card plan, answer 1: stand-ins first, the motion
designer replaces them later). Do not copy it into a real style.

What it has, matching the hook preset contract:

- Canvas 1080 × 1920, 30 fps, font `Anton-Regular` (the fixture's `fonts/Anton-Regular.ttf`).
- Text layers `slot:line-1`, `slot:line-2`, `slot:line-3`: point text, centre-justified, x 540,
  96 px, line centres at y 828 / 960 / 1092 (line step 132 px, as in `hooks.json`).
- Shape layers `box:line-1..3`: one 300 × 124 rectangle (radius 24; about 40–50 px padding a side around the placeholder) behind each line, with a
  `color:plate` fill.
- A `color:text` Fill effect on each text layer.
- Markers `hook.in` (0, 12 frames), `hook.hold` (12, 0 frames = still), `hook.out` (60, 9 frames);
  every layer fades in over `in` and out over `out`.

It is hand-made JSON (no animation tool): edit it directly if the contract changes.
