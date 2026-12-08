# Motion design patterns for short-form reels

A research note for the motion designer (Lottie templates) and the engine engineers (render,
encode, edit). It turns the patterns top short-form editors use into numbers we can build to, says
where each one lives in Reelsmith, and lists the open-source code and CC0 assets behind them. It
does not change the plan of record (`docs/brief.md`) or the schema; fields marked **lead field**
are suggestions for the Phase 2 lead.

- Read on 2026-12-08. Licences were checked against the repo's LICENSE file (GitHub API or raw
  file), the npm `package.json`, or the asset page itself; where that was not possible it says so.
- Source code was read where noted ("read:"), and the numbers below come from it. Numbers marked
  **(ours)** are our design proposals where no source gives a value; the designer may change them.
- Creator styles (Hormozi, MrBeast, Ali Abdaal) have no official spec. Their numbers are the
  overlap of several third-party teardowns and open-source presets, so treat them as approximate.
- Inputs: `docs/research/style-catalogue.md` (F1–F21, our names), the slot contract, the schema.

## 0. Shared vocabulary

### Easing tokens

Designers key these in Lottie; engineers use the same curve in code. A Lottie keyframe's out
tangent `o` and the next keyframe's in tangent `i` map to CSS `cubic-bezier(o.x, o.y, i.x, i.y)`.
Values are Penner's equations as published on easings.net (read: `src/easings.yml`).

| Token       | Curve          | cubic-bezier           | Use                                           |
| ----------- | -------------- | ---------------------- | --------------------------------------------- |
| `out`       | easeOutCubic   | `0.33, 1, 0.68, 1`     | default entrance, fades, slides               |
| `out-quint` | easeOutQuint   | `0.22, 1, 0.36, 1`     | bars and plates wiping in, lower thirds       |
| `snap`      | easeOutExpo    | `0.16, 1, 0.3, 1`      | smooth punch-ins, slams, zoom-outs            |
| `back`      | easeOutBack    | `0.34, 1.56, 0.64, 1`  | word pop (about 10% overshoot of the change)  |
| `in`        | easeInCubic    | `0.32, 0, 0.67, 0`     | exits (things leave faster than they arrive)  |
| `in-out`    | easeInOutCubic | `0.65, 0, 0.35, 1`     | camera returns, card moves                    |
| `whip`      | easeInOutExpo  | `0.87, 0, 0.13, 1`     | whip and zoom transitions                     |
| `sine`      | easeInOutSine  | `0.37, 0, 0.63, 1`     | slow drift, sway, breathing loops             |
| `smooth`    | smoothstep     | (≈ `0.42, 0, 0.58, 1`) | what `zoom` uses today (`camera-schedule.ts`) |

Springs seen in the sources, for engineers porting them: Remotion `spring({damping: 10,
stiffness: 180, mass: 1})` is damping ratio ≈ 0.37, about 28% overshoot, settled in ≈ 0.8 s;
Motion Canvas presets are `makeSpring(mass, stiffness, damping, v0)`, e.g. `PlopSpring =
(0.2, 20, 0.68, 0)`, `StrikeSpring = (0.03, 20, 0.9, 4.8)`, `SmoothSpring = (0.16, 15.35, 1.88, 0)`
(read: `packages/core/src/tweening/spring.ts`). Lottie has no springs: the designer bakes a spring
as 3–4 keyframes (see C1).

### Time and frames

At 30 fps one frame is 33.3 ms. Durations here are in ms because the engine keeps the source frame
rate (slot contract). "2 frames" means 67 ms at 30 fps and 33 ms at 60 fps; the engine converts.

### Safe zones on 1080 × 1920

| Platform (third-party estimates, not official) | Top    | Bottom | Right  | Left  |
| ---------------------------------------------- | ------ | ------ | ------ | ----- |
| TikTok                                         | 108 px | 320 px | 120 px | 60 px |
| Instagram Reels                                | 210 px | 310 px | 84 px  | –     |
| YouTube Shorts                                 | 120 px | 300 px | 96 px  | –     |
| **Reelsmith slot contract (all)**              | –      | 384 px | 130 px | –     |

Our contract already covers the bottom and right for all three. It has no top keep-out; we
suggest **(ours)** no text above y 210 except a deliberate thin progress bar (G4). Sources:
adaptlypost.com safe-zone guide 2026, reap.video (which warns these are ad-spec numbers).

## 1. Pattern cards

Format per card: **Looks** · **Numbers** · **Reelsmith** (where it lives; _have_, _style_ or
_missing_ as in the style catalogue) · **Reference** (URL, licence).

### A. Captions and type

#### C1 Word-by-word pop

- **Looks:** each word appears on its spoken start with a quick scale-up that overshoots a little
  and settles; the page of 2–4 words builds up and is replaced as a whole.
- **Numbers:** word in 120–180 ms, `back`; scale 40→100% (slam) or 70→100% (single word), opacity
  0→1 over the first half. Page in (when a whole page enters): 167 ms (5 frames), scale 80→100%,
  y +50 px→0, critically damped. Lottie bake of a pop **(ours)**: 70% @0 ms → 108% @100 ms →
  98% @167 ms → 100% @233 ms. New page after a pause ≥ 400 ms (have) or ≤ 1200 ms of speech.
  Unstressed words do not bounce (Punch spec: 80 ms to 104%).
- **Reelsmith:** render captions, F2. Style-level: optional `captions.json` keys such as
  `wordIn: { kind: 'pop', durationMs, fromScale, ease }`. No plan field needed.
- **Reference:** remotion-dev/template-tiktok `SubtitlePage.tsx`, `Page.tsx` (page spring 5
  frames, 0.8→1, +50 px, `SWITCH_CAPTIONS_EVERY_MS = 1200`; Remotion licence, reference only);
  Fats403/remotion-captions-kit `presets/kinetic-slam.tsx` (`SLAM_MS = 180`, scale 0.4+0.6·back),
  `one-word.tsx` (`POP_MS = 150`, 0.7→1) (MIT).

#### C2 Karaoke highlight (swap and wipe)

- **Looks:** the whole line shows; the spoken word changes colour. Wipe variant: colour sweeps
  through the word left to right while it is said, spoken words stay filled.
- **Numbers:** swap is instant at the word start (no fade; a fade blurs the 80 ms timing target).
  Wipe is linear across the word's own duration, clipped by a rectangle, right to left for RTL.
  Typical highlight colours: green `#39E508`, yellow `#FFD600`, cyan `#00FFFF`.
- **Reelsmith:** swap _have_ (`highlightColor`). Wipe _missing_: `captions.json`
  `highlight: 'swap' | 'wipe'` (F2), using the same word timings.
- **Reference:** template-tiktok `Page.tsx` (`HIGHLIGHT_COLOR = '#39E508'`); remotion-captions-kit
  `karaoke-fill.tsx` (clip-path inset by `(1 − progress)`) (MIT).

#### C3 Hormozi-style captions

- **Looks:** heavy all-caps sans, white with a thick black outline, the spoken word in yellow or
  green, 2–4 words a page, centre-low on the frame; pairs with alternating punch-ins and SFX.
- **Numbers:** Montserrat Black 900 (OFL; Anton as alternative), size 85–120 px on 1080 wide
  (text block about 15–20% of the frame), outline ≈ 5% of size (5–8 px at 105 px), optional
  black shadow offset ≈ 4 px at 50% alpha. Accent yellow in the `#F7C204`–`#FDE047` range or green
  `#02FB23`. ≤ 3–5 words per line. One base colour, one accent.
- **Reelsmith:** _have_ for colour and stroke (`captions.json` stroke, `highlightColor`,
  `uppercase`); pop needs F2. A preset, not a style: our Punch style covers it.
- **Reference:** nicolaigaina/ai-video-captions `backend/caption-styles.config.json` (Hormozi:
  Montserrat 105, outline 5, shadow 4.5 at alpha 128; MIT; renders ASS, which we must not use, so
  numbers only); Kapwing, Submagic, Choppity teardowns (no licence, description only).

#### C4 MrBeast-style captions

- **Looks:** chunky comic display type, very heavy outline, hard offset shadow, one or two words
  a page, words tilted alternately and bouncing in; the spoken word pops in yellow.
- **Numbers:** outline 9–13% of size (12 px at 92 px), hard shadow offset 6–8% of size with no
  blur; word stagger 50 ms, word in 220 ms `back` from y +0.45 em, scale 60→100%; spoken-word pop
  140 ms to +8–15%; tilt ±2–3° alternating; active colour `#FFE600`/`#FFFF00`.
- **Reelsmith:** F2 (pop, tilt, shadow). Font: Komika Axis is freeware with custom terms, so not
  bundleable; use Bangers (OFL) or Luckiest Guy (Apache-2.0), both in google/fonts.
- **Reference:** remotion-captions-kit `presets/bounce.tsx` (`BOUNCE_MS 220`, `STAGGER_MS 50`,
  `POP_MS 140`, stroke 0.09 em, tilt ±3°; MIT); vshukla7/remotion-captions-themes `themes/beast.tsx`
  (92 px, stroke 12, shadow 6, spring 10/180 to +15%, −2°; MIT).

#### C5 Ali Abdaal-style (calm editorial) captions

- **Looks:** sentence case, clean sans or serif, soft rather than loud, words fading in with a
  colour change, warm accent; shorts often in black and white with selective colour; hand-drawn
  notes and underlines.
- **Numbers:** page in 240 ms `out`, rising 0.4× the font size; underline sweep under the key
  word 200 ms; no stroke, soft shadow (0 2 px 10–12 px, black 45–65%); size ≈ 92% of the
  bold presets; one accent word per line.
- **Reelsmith:** F2 (fade-in, underline), F10 (marks on word boxes), F13 (B/W with one colour is
  a grade, not a LUT: needs a per-range look). Golden and Notebook styles.
- **Reference:** remotion-captions-kit `presets/editorial-emphasis.tsx` (`PAGE_IN_MS 240`,
  `UNDERLINE_MS 200`; MIT); Submagic and Choppity teardowns (description only).

#### C6 Boxed and pill captions

- **Looks:** (a) the spoken word sits on a rounded block of the accent colour that jumps from word
  to word; (b) the whole line sits on a dark plate or pill.
- **Numbers:** word box reaches 0.04 em above/below and 0.18 em left/right of the glyphs, corner
  radius 0.2 em, grows 85→100% with opacity over 110 ms `out`; word spacing 0.24 em so boxes never
  touch; line height 1.3. Plate **(ours)**: padding 0.35 em × 0.6 em, radius 0.3 em (pill: half
  the plate height), fill `#000000B3`.
- **Reelsmith:** F2: `captions.json` `plate { color, padEm, radiusEm }`, `activeBox { color,
radiusEm }`. The box must be drawn before the word, after the footage.
- **Reference:** remotion-captions-kit `presets/highlight-box.tsx` (`BOX_MS 110`; MIT).

#### C7 Emphasis word (scale, colour, font)

- **Looks:** one key word per page is bigger, in the accent colour, sometimes in a serif italic or
  script.
- **Numbers:** scale 112–120%, `emphasisColor`; pop on its start 140 ms `back` to +8%; at most one
  per page and about one every 3 s (Wine's keyword pill rhythm); font swap only to one accent face.
- **Reelsmith:** which words: _have_ (`captions.emphasis` word indexes). Colour: _have_
  (`emphasisColor`). Scale and font: F2, `captions.json` `emphasisScale`, `emphasisFont`.
- **Reference:** remotion-captions-kit `emphasis.ts`, `bounce.tsx` (MIT).

#### C8 Documentary lower third (name tag)

- **Looks:** two lines, name and role, on a bar or plate that wipes in beside the speaker.
- **Numbers (ours, sources give no timings):** bar wipes in 300 ms `out-quint`, name follows at
  +80 ms, role at +160 ms, slide 24 px; hold 3–5 s, out 200 ms `in`. On 9:16 place it about
  half-way up (y 960–1150) so platform UI and captions stay clear; left margin ≥ 60 px; never over
  the face or neck; only on a person's first appearance.
- **Reelsmith:** viz template `name-tag` with `lower-plate` layout (F12); `VizSpec` already
  expresses it (template + anchor + layout + data). No schema change.
- **Reference:** frame.io "lower thirds that don't suck", TechSmith guide (placement rules only).

#### C9 Kinetic type cards

- **Looks:** full-screen type, lines arriving one by one, a key word much larger, sometimes masked
  reveals or a word filling the width.
- **Numbers:** line stagger 60–100 ms; each line slides 40–80 px and unmasks in 300–400 ms
  `out-quint`; hold at least 833 ms per card (Netflix minimum event length, 5/6 s) and long enough
  to read at ≈ 17 characters per second; exits 150–200 ms `in` or a hard cut.
- **Reelsmith:** Layercut-style `cards` slot with `card-lines` binder (F3). Style-level.
- **Reference:** Netflix Timed Text Style Guide (5/6 s minimum, 2-frame gap, 42 characters per
  line); motion-canvas examples (MIT).

#### C10 Typing and per-letter reveal

- **Looks:** a search bar or card where letters appear as they are said, with a caret.
- **Numbers:** letter interval = word duration ÷ letters (keeps the 80 ms caption target), caret
  blink 530 ms on/off, caret stops blinking while typing.
- **Reelsmith:** F15. First test Skottie text animators with a range selector (Lottie text
  animators are only partly portable); fall back to engine-side reveal.
- **Reference:** canilottie.com feature matrix; LottieFiles compatibility page.

### B. Camera

#### K1 Hard punch-in

- **Looks:** on a cut or a stressed word the shot jumps tighter, then jumps back at the next cut;
  hides jump cuts.
- **Numbers:** 110–120% (default 1.15 is right); alternate 100/115 across consecutive jump cuts
  so neighbouring shots differ by ≥ 10%; keep the face inside the frame (target `face`); no easing.
- **Reelsmith:** _have_: `camera.moves[]` `kind: 'punch-in'`, `target: 'face'`, `scale`.
- **Reference:** PremiereCopilot and Submagic tutorials (100/120 alternation).

#### K2 Smooth punch (snap zoom)

- **Looks:** a fast push to a tighter shot that lands softly on the word, then holds.
- **Numbers:** 100→112–118% in 150–250 ms `snap`; return 300–500 ms `in-out`, or a cut back.
- **Reelsmith:** _missing_: today `zoom` eases across the whole range with smoothstep. **Lead
  field:** `CameraMove.rampMs?: number` (in and out ramp) and `ease?: 'smooth' | 'snap'`.
- **Reference:** easing values above; Adobe "apply easing to keyframes".

#### K3 Slow push-in and drift

- **Looks:** the camera creeps in through a quote or a whole reel; optional gentle side sway.
- **Numbers:** 100→103–108% over 3–10 s `sine`; sway ±1% of width on an 8 s loop (designed
  curve, never noise); Ken Burns default in editly is 10% over a clip.
- **Reelsmith:** push-in _have_ (`zoom` over a long range). Sway and constant drift: F8, **lead
  field** `kind: 'drift'`.
- **Reference:** mifi/editly README (`zoomAmount` 0.1; MIT).

#### K4 Designed hit (in place of shake)

- **Looks:** the frame jolts on an impact word and settles in a few frames.
- **Numbers (ours):** offset(t) = A·sin(2π f t)·e^(−d t) with A = 1–2% of width, f = 8–12 Hz,
  d = 8–12 /s, cut at 300 ms; plus a 2-frame scale bump of +3–4%. The AE "inertial bounce"
  expression that editors use has amp 0.05–0.1, freq 1–2, decay 2–4 for softer overshoots. Same
  plan gives the same frames: no random input (lead decision 2026-12-07).
- **Reelsmith:** F8, **lead field** `kind: 'hit'` anchored to a word; curve shape owned by the
  style.
- **Reference:** Adobe community and Creative Cow threads on Dan Ebberts' inertial bounce
  (reference only, no licence).

#### K5 Zoom-out reveal

- **Looks:** the reel opens tight and pulls back to reveal the scene or the photos behind.
- **Numbers (ours):** 130%→100% in 400–700 ms `snap`.
- **Reelsmith:** F8 (zoom only eases in today). **Lead field:** `direction?: 'in' | 'out'` on
  `zoom`.

### C. Transitions

All transitions run in render as SkSL (F7). Each needs a short SFX (S1) on its peak.

#### T1 Whip pan

- **Looks:** a fast sideways pan that smears both shots with motion blur; the new one arrives from
  the opposite side.
- **Numbers:** 200–300 ms (6–9 frames at 30 fps), `whip`. WhipPan shader: blur length 0.4 of the
  frame at full speed, 24 samples, position mostly cubic with 10% linear so it moves at once.
- **Reelsmith:** F7 transitions registry. Style-level via a `transitions` slot (`atWord`) as in
  Layercut, or **lead field** `EditPlan.transitions?: [{ id, atCut | atWord, kind, durationMs }]`.
- **Reference:** gl-transitions `WhipPan`, `WhipTilt`, `WhipSpin` (MIT; SkSL translation ships in
  the npm package).

#### T2 Zoom-through (cross zoom)

- **Looks:** the outgoing shot rushes into the centre with radial blur and the new one emerges.
- **Numbers:** 250–400 ms; CrossZoom: blur strength 0.4, 40 samples, blur peaks mid-way (sine in
  and out), dissolve exponential in-out, blur centre moves 0.25→0.75 across x. SimpleZoom spends
  80% of the time zooming, then fades.
- **Reelsmith:** F7.
- **Reference:** gl-transitions `CrossZoom`, `SimpleZoom`, `ZoomInOut`, `DreamyZoom` (MIT).

#### T3 Swipe, push and slide

- **Looks:** the new shot pushes the old one off in one direction, or slides in over it.
- **Numbers:** 250–350 ms `out-quint`; direction follows reading direction or the gesture.
- **Reelsmith:** F7.
- **Reference:** gl-transitions `Directional`, `Slides`, `SplitSlide*`, `ParallaxPush` (MIT).

#### T4 Glitch

- **Looks:** torn strips, colour channels split, a flash, then the new shot.
- **Numbers:** 100–200 ms (3–6 frames); channel split ≈ 3% of width (`chroma 0.032`); 42
  horizontal bars, tear 0.18; burst envelope `pow(sin(π p), 0.42)`. The shaders hash pixel
  position only, so output is deterministic; keep any seed tied to the cut id, never the clock.
- **Reelsmith:** F7. Use for tech or Retro-type styles only.
- **Reference:** gl-transitions `StripDatamoshGlitch`, `GlitchDisplace`, `GlitchMemories` (MIT).

#### T5 Wipes (ink, light, gold)

- **Looks:** a shaped edge (brush, soft light, gradient) crosses the frame.
- **Numbers (ours):** 300–450 ms `in-out`; edge softness 2–4% of width.
- **Reelsmith:** F7; Poster ink wipe, Aurora gold wipe.
- **Reference:** gl-transitions `BrushWipe`, `LightWipe`, `DirectionalWipe` (MIT).

### D. Layouts

#### L1 Text behind the speaker (masked)

- **Looks:** a huge word stands between the speaker and the wall; the head overlaps it.
- **Numbers:** word cap height 25–40% of the frame, 80–95% of safe width; translucent fill at
  70–85% opacity or outline only (4–6 px); baseline 40 px below the head top; mask edge choked,
  no halo; word holds still while spoken (Mural: rises 220 ms `out`, sinks 140 ms `in`).
- **Reelsmith:** _have_: `anchored-text` binder, person mask pass, `placement: { to: 'head' }`.
- **Reference:** RexanWONG/text-behind-image (AGPL-3.0, reference only).

#### L2 Collage and paper cut-out

- **Looks:** photos and objects cut out with a white paper edge, slightly tilted, stamped onto a
  paper or map backdrop, moving in stop-motion steps.
- **Numbers (ours):** paper border 8–14 px; shadow offset 6–10 px, blur 12–20 px, black 25–35%;
  tilt ±2–6°; poses held 2 frames at 24 fps (12 fps cadence); stamp in over 3 frames at
  115→100% with no easing; paper texture multiplied at 15–30%.
- **Reelsmith:** Lottie scenes (style) plus F4 images, F6 scenes, F1 cadence effect.
- **Reference:** ambientCG paper and cardboard textures (CC0).

#### L3 Split-screen hook

- **Looks:** the first seconds show two clips stacked, speaker on top and a second clip below,
  with the hook line on the seam.
- **Numbers (ours):** 50/50 (960 px each) or 60/40; seam line 4–6 px; hook text on a plate at the
  seam; lasts the first 2–5 s, then full frame.
- **Reelsmith:** _missing_: needs a second source (F17/F18). **Lead field:**
  `broll?: [{ id, path, anchor, layout: 'full' | 'split-bottom' | 'card' | 'pip' }]`. The user
  supplies the second clip; we never bundle stock or gameplay footage.

#### L4 Progress bar

- **Looks:** a thin bar fills across the reel; listicle variant has one segment per item.
- **Numbers (ours):** 6–10 px tall at the very top (y 0–10) or just above y 1536; fill is linear
  in output time, no easing; track white 25%, fill the accent at 100%; segments separated by 4–6
  px gaps, each segment filling over its item's anchored range.
- **Reelsmith:** render overlay, style-level (e.g. a `progress` slot with a new binder); output
  duration is known after cuts. Countdown rail.

#### L5 Footage cards

- **Looks:** the speaker's footage or a screenshot inside a rounded card, tilted like a photo.
- **Numbers:** radius 24–40 px, tilt ±3°, settles with 2% overshoot (Notebook), shadow as L2.
- **Reelsmith:** F5 (live footage in a slot), F4 (images).

### E. Sound

#### S1 SFX on cuts, pops and transitions

- **Looks (sounds):** whoosh on whips and slides, pop or click on word pops and cards, impact on
  hits, ding on ticks, riser into a reveal.
- **Numbers:** align the sound's loudest transient, not the file start, to the event: whoosh peak
  at the transition midpoint, pop on the word-in frame (0 to +1 frame), impact 1–2 frames after
  the hit starts; risers end on the reveal frame. Gain −12 to −6 dB under the voice; at most one
  SFX per 1–1.5 s in talking reels; never on every word.
- **Reelsmith:** _have_: `audio.sfx[]` (`trackId`, `atMs` in source time, `gainDb`); dropped if
  cut. _missing_: a `peakMs` per sound in the encode asset manifest (engine subtracts it), and
  **lead field** `SfxSchema.on?: { word } | { cut }` with `align?: 'peak' | 'end'` so the agent
  does not compute milliseconds.
- **Reference:** DaVinci Resolve and CapCut guides (align the attack), FlexClip (impact 1–2
  frames after); Kenney packs (CC0) for the sounds.

#### S2 Music ducking and loudness

- **Numbers:** duck 10–14 dB (brief); today attack 20 ms, release 400 ms, threshold 20 dB under
  speech (`packages/encode/src/domain/music-chain.ts`); FFmpeg `sidechaincompress` defaults are
  20/250 ms; for continuous music beds 500–1500 ms release avoids pumping in pauses. Music fade-in
  300–500 ms **(ours)**, fade-out 1500 ms (have). Final mix −14 LUFS, −1 dBTP; FFmpeg `loudnorm`
  defaults are −24 LUFS / −2 dBTP, so both must be set.
- **Reelsmith:** _have_ (`audio.music.duckDb`, `loudnorm` two-pass). Beat grid F11.
- **Reference:** ffmpeg-filters docs; Vindral sidechain docs (attack 10 ms, release 200 ms).

### F. Finishes

#### F-1 Film grain

- **Looks:** fine moving grain that makes footage and flat graphics sit together.
- **Numbers (ours):** luma-only, 3–6% amplitude (Retro 8–10%), grain size 1–1.5 px at 1080
  wide, stronger in mid-tones than in blacks and whites, overlay or soft-light; new pattern each
  frame from a hash of (frame index, pixel), so it is the same on every render and OS.
- **Reelsmith:** F1 SkSL effect (registry exists, empty). No texture asset needed.
- **Reference:** AV1 film grain synthesis in libaom (BSD-2-Clause plus AOM patent licence).

#### F-2 LUT grade

- **Numbers:** `.cube` 33³ (17³ to 65³ work), strength 0.6–1.0, applied to footage only, before
  graphics and captions; per-range changes (dusk to dawn) cross-fade over 500–1000 ms **(ours)**.
- **Reelsmith:** _have_: `grade { lutId, strength }`, 2 LUTs in `packages/encode/assets/luts`.
  Per-range: F13, **lead field** `grade.ranges?`.
- **Reference:** OpenColorIO `ociobakelut` (BSD-3-Clause) to bake our own LUTs.

#### F-3 Glow, light wrap, vignette

- **Numbers (ours):** bloom threshold 0.7–0.8, radius 2–4% of width, mixed at 20–40%; light
  wrap 1–2% of width from the background onto the mask edge; vignette 10–20% at the corners.
- **Reelsmith:** F1 effects; light wrap needs the person mask (have).
- **Reference:** obs-shaderfilter examples (GPL-2.0, reference only).

#### F-4 Film cadence

- **Numbers:** hold frames to look like 12–16 fps while the output keeps the source rate.
- **Reelsmith:** F1 cadence effect (lead allowed it 2026-12-07); Retro, Docu, collage scenes.

## 2. Recipes per OrionEdits style

Our style name in brackets. Card ids from section 1.

| Their style (ours)   | Recipe                                                                                                                                                                                        |
| -------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Billboard (Mural)    | L1 one translucent word per phrase; C1 thin lead-in lines word by word; C7 one outline word in front; K4 hit after key words; T1 whip between phrases; K5 opening zoom-out over photos; S1.   |
| Layercut (Golden)    | L1 silver word behind; C7 key word in serif italic, small caption line on top; C9 full-screen scenes; T2 heavy zoom-blur between parts; S1, S2; viz counters behind.                          |
| Spiral (Glass)       | L1 ribbon and cream card behind; F3 rows lighting on their words; C10 typing search bar; C7 italic accent; T3 between abstract scenes; F-3 glow.                                              |
| Vox Collage (Docu)   | L2 paper cut-outs on maps and papers; F-4 stop-motion cadence; C9 big serif title word per scene; K3 virtual camera drift along a route; F-2 per-range grade (dusk, dawn); S1 on every event. |
| Eclipse (Mural alt.) | L1 solid cobalt word that slams in with K4, then drifts sideways (K3); C6 dark plate with C1 per-word pop; C7 serif italic on a wiping block; K3 constant push-in and sway; K2 on key words.  |
| Explainer (Notebook) | L5 footage cards on paper; C9 big type slides up word by word (it is the caption); C5 coral italic words; F10 hand-drawn marks and highlighter swipe; K3 glide across one board (F16).        |
| Wine (Studio)        | F9 room replaced, F-3 rim and light wrap; C2 white karaoke, spoken word peach; C7 gold script word per line; C6 gold keyword pill every ~3 s; viz line falling or climbing; S2.               |
| Aurora (Golden)      | L1 cream and gold word behind; C6 dark pill captions with C2 gold keyword; pull quotes over blurred dimmed shot (F13); T5 gold wipes between title scenes; F-3 glow; K2.                      |
| Retro (Poster)       | Speaker cut out in front of posters (F9 + F6); scene every 1–3 s; T5 ink wipe into each; K3 slow push, K4 on impact words; parallax; F-1 strong grain, F-4 16 fps cadence; S1 on every cut.   |

All nine: 120–200 ms cut padding, S1 on transitions and pops, S2 at −14 LUFS, one accent colour.

## 3. Open-source projects

"Usable as code" means permissive (MIT, BSD, Apache-2.0, ISC) and so allowed by CLAUDE.md after
the `dependency-check` skill; everything else is for reading only. Licence column is what the
repo's LICENSE (or package.json) says on 2026-12-08.

| Repo                                                                                          | Licence (verified)                                                           | What to learn                                                                     | Use                         |
| --------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------- | --------------------------------------------------------------------------------- | --------------------------- |
| github.com/gl-transitions/gl-transitions (npm `gl-transitions` 3.7.0)                         | MIT; 480 transitions MIT, 1 BSD-3 (InvertedPageCurl), 1 BSD-2 (StereoViewer) | 482 transitions with SkSL, GLSL, WGSL, Metal; WhipPan, CrossZoom, glitches        | **Code** (F7)               |
| github.com/motion-canvas/motion-canvas                                                        | MIT                                                                          | spring presets, timing functions, text and layout tweens                          | Code (formulas)             |
| github.com/redotvideo/revideo                                                                 | MIT                                                                          | Motion Canvas fork aimed at video rendering; scene timing                         | Code (formulas)             |
| github.com/motion-canvas/examples                                                             | MIT                                                                          | worked kinetic-type and transition scenes                                         | Code (ideas)                |
| github.com/Fats403/remotion-captions-kit                                                      | MIT                                                                          | 11 caption presets with exact ms, ems and easings (C1, C2, C4–C7); paging rules   | Code (numbers; it is React) |
| github.com/vshukla7/remotion-captions-themes                                                  | MIT                                                                          | 13 caption themes incl. beast, hustle, karaoke, podcast; caption collision layout | Code (numbers)              |
| github.com/nicolaigaina/ai-video-captions                                                     | MIT                                                                          | Hormozi, MrBeast, karaoke presets (font, size, outline, shadow)                   | Numbers only (ASS output)   |
| github.com/unconv/captacity                                                                   | MIT                                                                          | simple word-highlight burner; ships OFL fonts (Bangers, Knewave, Poetsen One)     | Reference                   |
| github.com/hosuaby/PupCaps                                                                    | Apache-2.0                                                                   | captions styled with CSS and rendered in a headless browser                       | Reference                   |
| github.com/m1guelpf/auto-subtitle                                                             | MIT                                                                          | Whisper plus FFmpeg subtitles (plain, segment level)                              | Reference                   |
| github.com/SamurAIGPT/AI-Youtube-Shorts-Generator                                             | MIT                                                                          | highlight picking, face crop for shorts                                           | Reference                   |
| github.com/ColinGPT9/clips-studio                                                             | Apache-2.0                                                                   | local Opus Clip alternative: clip picking, reframing, captions                    | Reference                   |
| github.com/harry0703/MoneyPrinterTurbo                                                        | MIT                                                                          | script-to-short pipeline, subtitle placement                                      | Reference                   |
| github.com/RayVentura/ShortGPT                                                                | MIT                                                                          | automated shorts editing framework                                                | Reference                   |
| github.com/ClipsAI/clipsai                                                                    | MIT                                                                          | transcript-based clip finding, resizing                                           | Reference                   |
| github.com/mifi/editly                                                                        | MIT                                                                          | declarative FFmpeg editor; gl-transitions use; transition 0.5 s, Ken Burns 0.1    | Reference                   |
| github.com/scriptituk/xfade-easing                                                            | MIT                                                                          | CSS easings and ported gl-transitions as FFmpeg `xfade` expressions               | Code (encode fallback)      |
| github.com/transitive-bullshit/ffmpeg-gl-transition                                           | MIT (README; no LICENSE file)                                                | GL transitions inside FFmpeg; needs a patched FFmpeg build                        | Reference only              |
| github.com/Zulko/moviepy                                                                      | MIT                                                                          | compositing model, text clips                                                     | Reference                   |
| github.com/OpenCut-app/OpenCut                                                                | MIT                                                                          | open CapCut alternative: timeline, text and effect presets                        | Reference                   |
| github.com/airbnb/lottie-web                                                                  | MIT                                                                          | reference Lottie player; text animator behaviour                                  | Reference                   |
| github.com/google/skia (Skottie)                                                              | BSD-3-Clause                                                                 | our Lottie player; SkSL runtime effects                                           | In use                      |
| github.com/lottie/lottie-spec                                                                 | Community Specification Licence 1.0; sample code MIT                         | the Lottie format spec (keyframe tangents, text animators, mattes)                | Spec                        |
| github.com/LottieFiles/lottie-docs                                                            | CC-BY-4.0                                                                    | readable format docs                                                              | Docs only                   |
| github.com/Samsung/rlottie                                                                    | GitHub reports NOASSERTION; read its LICENSE files first                     | alternative player                                                                | Reference                   |
| invent.kde.org/graphics/glaxnimate                                                            | GPL-3.0-or-later                                                             | the designer's Lottie authoring tool (we use it, never bundle it)                 | Tool only                   |
| github.com/mattdesl/eases, github.com/d3/d3-ease                                              | MIT; BSD-3-Clause                                                            | easing functions as code                                                          | Code                        |
| github.com/tweenjs/tween.js, github.com/juliangarnier/anime, github.com/motiondivision/motion | MIT (tween.js file says MIT; GitHub shows "Other")                           | easing and spring implementations                                                 | Code (formulas)             |
| github.com/ai/easings.net                                                                     | GPL-3.0 (site code)                                                          | the cubic-bezier table in section 0 (the curves are Penner's maths)               | Numbers only                |
| github.com/greensock/GSAP                                                                     | GreenSock "Standard no charge" licence (custom)                              | CustomEase, motion-path ideas                                                     | Reference only              |
| github.com/remotion-dev/remotion                                                              | Remotion licence (custom; company licence for some)                          | captions API (`createTikTokStyleCaptions`)                                        | Reference only (banned)     |
| github.com/remotion-dev/template-tiktok                                                       | no LICENSE file; README defers to Remotion licence                           | page spring, sizes, highlight colour, 1200 ms pages (C1, C2)                      | Reference only              |
| github.com/RexanWONG/text-behind-image                                                        | AGPL-3.0                                                                     | text-behind-subject layering in the browser                                       | Reference only              |
| github.com/RxLaboratory/Duik                                                                  | GPL-3.0                                                                      | After Effects rigging and automation (bounce, follow-through)                     | Reference only              |
| github.com/NatronGitHub/Natron, …/openfx-misc                                                 | GPL-2.0                                                                      | compositing nodes: glow, grain, lens blur                                         | Reference only              |
| github.com/mltframework/shotcut, github.com/KDE/kdenlive                                      | GPL-3.0                                                                      | effect and transition presets used by editors                                     | Reference only              |
| github.com/mltframework/mlt                                                                   | LGPL-2.1                                                                     | the engine under Shotcut and Kdenlive; filter parameters                          | Reference                   |
| github.com/OpenShot/libopenshot                                                               | LGPL-3.0                                                                     | keyframe curves, effects                                                          | Reference                   |
| github.com/olive-editor/olive                                                                 | GPL-3.0                                                                      | node-based effects                                                                | Reference only              |
| github.com/exeldro/obs-shaderfilter                                                           | GPL-2.0                                                                      | many small glow, glitch, grain shaders                                            | Reference only              |
| github.com/mifi/lossless-cut                                                                  | GPL-2.0                                                                      | cut-point handling                                                                | Reference only              |
| github.com/AcademySoftwareFoundation/OpenColorIO                                              | BSD-3-Clause                                                                 | bake our own `.cube` LUTs (`ociobakelut`)                                         | Tool / code                 |
| aomedia.googlesource.com/aom (film grain synthesis)                                           | BSD-2-Clause (+ AOM patent licence)                                          | a grain model with real parameters                                                | Reference / code            |
| github.com/ggml-org/whisper.cpp                                                               | MIT                                                                          | word timings (in use)                                                             | In use                      |
| github.com/m-bain/whisperX; github.com/jianfch/stable-ts                                      | BSD-2-Clause; MIT (archived)                                                 | forced alignment for tighter word starts                                          | Reference                   |
| github.com/linto-ai/whisper-timestamped                                                       | AGPL-3.0                                                                     | word timestamps from attention                                                    | Reference only              |

Best finds: gl-transitions (SkSL per transition) for F7; remotion-captions-kit timings for F2.

## 4. CC0 sound, LUT and texture sources

| Source                                                               | Licence (verified where stated)                                                                         | What                                        | Bundle?                     |
| -------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------- | ------------------------------------------- | --------------------------- |
| kenney.nl/assets/interface-sounds                                    | "CC0 License" on the pack page; 100 assets                                                              | clicks, pops, toggles, confirmations        | Yes                         |
| kenney.nl/assets/impact-sounds                                       | CC0 on the pack page; 130 assets                                                                        | impacts for hits and stamps                 | Yes                         |
| kenney.nl/assets/ui-audio                                            | CC0 on the pack page; 50 assets                                                                         | UI clicks and switches                      | Yes                         |
| kenney.nl/assets/music-jingles                                       | CC0 on the pack page; 85 assets                                                                         | short stings for openers and reveals        | Yes                         |
| freesound.org (licence filter "Creative Commons 0")                  | Freesound mixes CC0, CC-BY and CC-BY-NC (FAQ); use CC0 items only, check each sound page                | whooshes, risers, loops                     | Per file, CC0 only          |
| Sonniss GDC Game Audio Bundle                                        | royalty-free, not CC0; FAQ forbids redistributing the files as sound effects or packs; bans ML training | large SFX library                           | No (user's own use only)    |
| ambientcg.com                                                        | CC0 1.0 (docs.ambientcg.com/license): copy, modify, distribute, commercial                              | paper, cardboard, fabric, concrete textures | Yes                         |
| polyhaven.com                                                        | assets CC0 (polyhaven.com/license); site content and scraping excluded                                  | textures, HDRIs                             | Yes (download by hand)      |
| Q-DDL "800+ free LUTs"                                               | CC-BY-4.0 (not on our allowed list)                                                                     | film-simulation LUTs                        | No (optional user download) |
| RawTherapee film simulation HaldCLUTs                                | licence not found                                                                                       | film-emulation CLUTs                        | No                          |
| FreeVisuals LUTs                                                     | custom "free for commercial use" terms, no named licence                                                | film LUTs                                   | No                          |
| freepd.com                                                           | public domain, but the site says it is permanently closed                                               | music                                       | No (unavailable)            |
| google/fonts: Montserrat, Anton, Bangers, Bebas Neue, League Spartan | OFL (`OFL.txt` in each folder); Luckiest Guy Apache-2.0                                                 | caption display faces                       | Yes                         |

No CC0 LUT pack or CC0 film-grain overlay was found. Recommendation: bake our own LUTs from
parametric grades with OpenColorIO (owned, so allowed) and generate grain procedurally (F-1), so
neither needs a third-party asset. For music (F11), only CC0 tracks from Freesound or Kenney
jingles qualify today; a proper bed library is still an open search.

## 5. Schema gaps in one place (for the lead)

Everything in section 1 that the plan cannot express today. All would be optional fields within
v1; style-level items need no schema change.

| Need                                                   | Suggested optional field                                                | Cards      |
| ------------------------------------------------------ | ----------------------------------------------------------------------- | ---------- |
| Ramp length and curve for camera moves                 | `CameraMove.rampMs?`, `CameraMove.ease?: 'smooth' \| 'snap'`            | K2         |
| New camera kinds                                       | `kind` adds `'hit'`, `'drift'`; `zoom` adds `direction?: 'in' \| 'out'` | K3, K4, K5 |
| Transitions at cuts across styles                      | `EditPlan.transitions?: [{ id, atCut \| atWord, kind, durationMs }]`    | T1–T5      |
| SFX tied to words or cuts, peak-aligned                | `SfxSchema.on?: { word } \| { cut }`, `align?: 'peak' \| 'end'`         | S1         |
| Second clips (split screen, b-roll)                    | `EditPlan.broll?: [{ id, path, anchor, layout }]`                       | L3, L5     |
| Grade over time                                        | `GradeSchema.ranges?: [{ anchor, lutId, strength }]`                    | F-2        |
| Caption look v2 (pop, plate, box, wipe, emphasis font) | none: `captions.json` keys in the style folder                          | C1–C7      |
| Progress bar, kinetic cards, lower thirds              | none: style slots and binders, or viz templates                         | C8, C9, L4 |
