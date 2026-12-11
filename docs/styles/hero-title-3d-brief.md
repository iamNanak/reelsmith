# Hero title brief: one 3D title for peak moments

**For:** the motion designer. **Sign-off:** the Phase 2 lead. **Status:** not started. The
engine path is checked (see "What Skottie draws" below); no style ships a hero title yet.

A hero title is one big word or number ("3×", "FREE", "₹15L") that swings out of the frame in
3D on the reel's strongest beat and lands flat, facing the viewer. It is a designer Lottie like
every other style animation: the engine only fills its text and colours and times it to the
spoken words. Nobody hand-codes its motion.

Read first: "Timing: words, not seconds", "Binder annotation" and "Safe zones" in
[`slot-contract.md`](slot-contract.md), Mural's `featured` cue (`styles/mural/template.json`) as
a working example of an anchored cue, and the shared motion table
(`packages/viz/src/domain/motion-timing.ts`), whose `cue-card` row is the timing this brief uses.

## Deliverable

| Topic    | Rule                                                                                                                                                                                                                                                        |
| -------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Where    | A cue group `hero` in the style's `template.json`: one precomp layer `hero-group` holding its own camera layer and the 3D layers. 1080 × 1920, 30 fps, Bodymovin. No images, no expressions.                                                                |
| Slots    | `slot:hero-title`: point text, centre-justified, one line, at most 12 characters, designed at 220–360 px in one of the style's own `fonts/` (OFL). Colours as `color:<name>` fills (`color:title`, `color:face`, `color:edge`) so palettes can recolour it. |
| Markers  | `hero.in`, `hero.hold`, `hero.out`, in order, not overlapping (same rules as `featured`).                                                                                                                                                                   |
| Binder   | The style's `slots.schema.json` gets an optional `hero` array with `x-reelsmith: { binder: "anchored-text", textLayer: "hero-title", fitWidthPx: 820, minSizePx: 160 }` and `maxItems` 3. Engineering writes this part with you.                            |
| Fallback | The title must still read if the 3D swing is cut at any frame (a later cue or a cut can end it early).                                                                                                                                                      |

## Timing (the shared motion table, `cue-card` row)

| Phase  | Length                                                                                 | Curve                                                                    |
| ------ | -------------------------------------------------------------------------------------- | ------------------------------------------------------------------------ |
| `in`   | 400 ms at normal (320 punchy, 500 subtle). Ends exactly when the anchored word starts. | Ease-out, `cubic-bezier(0.16, 1, 0.3, 1)`: a fast start, a soft landing. |
| `hold` | 0 frames: a clean, flat, readable still for as long as the words are spoken.           | None. A hold longer than 0 loops, so a camera drift on the hold jumps.   |
| `out`  | 250 ms (200 punchy, 300 subtle); always shorter than `in`.                             | Ease-in, `cubic-bezier(0.7, 0, 0.84, 0)`.                                |

- **The move.** In: the title starts tilted back 30–45° about X (or swung 40–60° about Y),
  pushed back in depth, at 0 opacity for its first 80 ms, and lands flat at z 0 facing the
  camera. Out: it tilts away the other way and fades. A thin darker copy 6–12 px behind the face
  layer (z) reads as thickness while it turns; it disappears when flat.
- **The 1/3 rule.** Nothing travels more than a third of the frame, and the title's size never
  changes more than 30 % from depth alone. Keep the turning layer count small (title, its edge
  copy, at most one plate): at most a third of the parts move at once, the rest follow 40–80 ms
  later.
- **Camera.** One camera layer inside `hero-group`, zoom (`pe`) about 1500 px, positioned
  `zoom` px in front of the comp centre so a flat layer at z 0 draws at its designed size. Two-node
  (with a point of interest) and one-node both work. Keep the camera still: move the layers.

## Safe areas

- Every frame, turning included, stays inside x 130–950 and above y 1536 (the bottom 20 %), and
  at least 4 % of the height below the top edge. The engine measures the cue's bounds over every
  frame, so a corner that swings out of the safe box widens the cue's box.
- At rest the title text is at least 160 px tall (twice the 77 px floor); the engine shrinks it
  to `fitWidthPx` and never below `minSizePx`.
- Design it to sit in the upper half (block centre y 520–860), clear of the captions. Engineering
  can add `placement: { to: "head" }` if it should sit behind the head like Mural's word.

## When it plays (how it is triggered)

- **The agent picks the moment** by anchoring the stressed word (a number, the payoff word) in
  `style.slots.hero`, exactly like `featured`. The engine turns the anchor into output time after
  cuts, ends `in` on the word's start and starts `out` when the word ends.
- **At most one hero beat per 5–10 s**, never in the first 2 s (the hook card's time), never
  while the hook card, a full-screen visual or full-frame B-roll is on screen, and at most three
  in a reel. The schema description tells the agent this; an engine plan check that warns when
  two hero cues sit closer than 5 s is an engineering follow-up.
- **By intensity:** punchy and personal-brand reels may use it; normal reels once at most;
  subtle, finance, health and corporate reels never. The more trust the message needs, the less
  decoration.

## What Skottie draws (spike, 2026-12-11)

Checked in our render path (`MakeManagedAnimation` in canvaskit-wasm 0.42, the hook and cue
player) with a self-made fixture, `packages/render/test/fixtures/skottie-3d-fixture.ts`, and
`packages/render/src/adapters/canvaskit-3d-spike.test.ts`:

| Feature                                                      | Result                                                                                                                                                       |
| ------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 3D shape layer (`ddd: 1`) with X/Y/Z rotation and z depth    | Works. A 600 px card swung 60° about Y draws about 300 px wide with a taller near edge.                                                                      |
| Camera layer (`ty: 13`, two-node, zoom `pe`)                 | Works. At its zoom distance a flat layer draws at its designed size (600 ± 4 px).                                                                            |
| 3D text layer                                                | Works, and `injectSlots` fills `slot:` text in it.                                                                                                           |
| Camera and 3D layers inside a precomp (cue-template shape)   | Works.                                                                                                                                                       |
| No camera layer                                              | 3D layers still turn (Skottie's default camera); use an explicit camera for a known lens.                                                                    |
| Lights, shadows, material options, depth of field, extrusion | Not tested and not part of Lottie's 3D model in Skottie: do not use them. Fake a shadow with a blurred 2D shape and thickness with a layer copy behind in z. |

The ideas (a flat card that tilts in on a peak beat, 3D only at peaks, less decoration where the
message needs trust) are restated in our own words from the research notes
(`video-repos-15.md`); no third-party motion file or code is used.
