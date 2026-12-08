# Mirage kit: editing and motion rules mined for Reelsmith

Research note, branch `research/motion-library`. Source folder: `~/Desktop/varun-maya-skills` (an
editor's skill kit, not ours; nothing from it is copied into the repo). Numbers below are the kit's;
the wording is ours.

Source keys used in the tables:

| Key  | File                                                                        |
| ---- | --------------------------------------------------------------------------- |
| SOP  | `MIRAGE_SOP_v3.md` (byte-identical to `mirage_kit_v3/MIRAGE_SOP.md`)        |
| ASM  | `mirage_kit_v3/tools/assemble.py` (post, hook, A-roll, captions compositor) |
| ENC  | `mirage_kit_v3/tools/encode.sh`                                             |
| MJS  | `mirage_kit_v3/engine/main.js` (Three.js engine + MouthPad topic)           |
| RJ   | `mirage_kit_v3/reel.json`                                                   |
| TR   | `mirage_kit_v3/engine/transcribe.py`                                        |
| SWS  | `script-writing-system.md`                                                  |
| COMP | `competence.md`                                                             |
| REF  | `mirage_kit_v3/references/*.jpg` (looked at, not measured by script)        |

## 1. What the kit is

- **Mirage** is a house style for 50–60 s Instagram tech-news reels: a warm, sunlit low-poly
  desert diorama built in Three.js, where each story beat is a place in one continuous world,
  shot by a calm "music video" camera at 30 fps and finished with dark-plate captions (SOP:3, 62).
- The reference build is the "MouthPad" reel: 58.8 s, 16 Mirage beats, a 2.4 s split-screen hook
  and two short A-roll inserts of the presenter (SOP:5, 139–160).
- Pipeline: transcript (faster-whisper word times, TR:9) → beat map → hand-edit `main.js` per
  topic → GPU render in a browser tab → `assemble.py` adds motion blur, bloom, vignette, grain,
  hook, A-roll and captions → libx264 master plus a 2-pass preview under 28 MB (SOP:36–44).
- `step1.mov` / `step2.mov` are screen recordings of the real workflow: an avatar video is made
  from a script in a talking-avatar web app, then dropped into a Claude chat with the SOP, the kit
  zip and the script, with the ask "edit this video based on the mirage style from scratch". That
  is the same shape as Reelsmith (user's agent + a clip), except the agent there writes 3D code.
- `script-writing-system.md` is a 45–60 s VO script system (hooks, 5-part structure, voice,
  retention). `competence.md` is a general "beat the average answer" standing order with QC lists.
  `signal-board-prompt.md` is a topic-research prompt (sources, freshness); it has no editing rules
  and is out of scope here.
- The 3D world itself (hubs, low-poly props, GTAO, depth of field, god rays, time-of-day sun) needs
  a 3D engine and is out of scope for Reelsmith. What transfers is the caption look, the hook and
  beat discipline, the camera hit and transition numbers, the post stack and the QC list.

## 2. Rules table

### Captions

| Rule                                   | Numbers                                                                                                                                              | Source             |
| -------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------ |
| Caption font and size                  | Zimula Bold 50 px on 1080×1920; symbols `. , $ % ' - / + : & ? !` from DejaVu Sans Bold 47 px (Zimula trial lacks them)                              | SOP:102, ASM:17–19 |
| Caption colours                        | plate #1E1D1C, text #F8F1E8 (warm cream), keyword #F0B72C (amber)                                                                                    | SOP:102, ASM:18    |
| Plate geometry                         | rounded rect, radius 7% of plate height; side padding 24 px each side (width = text + 48); vertical pad 14 px; height = max(0.78·ascent + 34, 82) px | ASM:60–62, 118     |
| Position                               | single line, centred x 540, centre y 1415 (plate spans y ≈1374–1456); y 960 in the split hook (on the seam)                                          | SOP:102, 384       |
| Minimum plate over presenter footage   | 420×82 px, so it covers the source's burned-in caption pill                                                                                          | SOP:102, ASM:47–48 |
| Group size                             | 1–3 words per caption                                                                                                                                | SOP:441            |
| Break rules                            | break after 3 words, after `, . ? ! :`, after 2 words if the 2nd is over 7 chars, after any word over 12 chars                                       | ASM:35             |
| Hold rule                              | a group stays until the next starts if the gap is under 0.6 s, else ends 0.15 s after its last word                                                  | ASM:40, SOP:441    |
| Keyword highlight                      | static list of the nouns the visuals show (34 for MouthPad), case-insensitive, punctuation stripped; not karaoke                                     | SOP:443, RJ:69–104 |
| Spelling fixes                         | `merge` joins transcriber splits ("3D" + "-printed"); `replace` fixes brand names; proper nouns always spelled right                                 | SOP:442, RJ:39–68  |
| Caption entrance                       | none: groups swap on a hard cut (REF hook and podium frames)                                                                                         | ASM:43–63, REF     |
| Never move captions to dodge a subject | move the camera/framing instead; a per-time y override exists for emergencies only                                                                   | SOP:385, 567       |

### Hook, structure, pacing

| Rule                                           | Numbers                                                                                                          | Source               |
| ---------------------------------------------- | ---------------------------------------------------------------------------------------------------------------- | -------------------- |
| Split-screen hook                              | top half = B-roll (middle band of the render, y 480–1440 cropped to 0–960); bottom half = presenter's lower half | SOP:107, ASM:114–117 |
| Hook length                                    | runs until the headline noun lands; MouthPad 0–2.40 s                                                            | SOP:107              |
| Hook shot                                      | macro of the hero product that pulls out (dist 9.5 → 17, FOV 40); must read inside the band                      | SOP:137, 341         |
| A-roll inserts                                 | full-frame presenter only at the pivot line and the closer (0.92 s and 2.56 s in MouthPad, ≈6% of runtime)       | SOP:108, RJ:16–25    |
| One idea per beat                              | 2–5 s per beat; long sentences split at a comma. MouthPad: 16 beats, 1.96–5.2 s, mean ≈3.5 s                     | SOP:133, 143–160     |
| Cut on the noun                                | every visual action lands on a spoken noun or verb, within ±0.1 s                                                | SOP:134, 550         |
| Visual variety                                 | no two consecutive beats share a shot family; at least 10 families per reel                                      | SOP:136, 343–361     |
| Models first, text last                        | ideas become objects doing things; allowed text: product plaque, digits, podium numbers; never sentences         | SOP:135, 402         |
| If a beat needs a label, the metaphor is wrong | interiors and props need no text when the action is clear                                                        | SOP:203              |
| Light advances through the reel                | morning → golden → sunset; backlit for the last 2–3 beats; sun elevation 42° → 10° over 58.8 s                   | SOP:138, 287–296     |
| Nothing is ever still                          | every hold has secondary motion (turntables, flags, dust, drift)                                                 | SOP:89, 396          |
| Three depth layers per frame                   | soft foreground, sharp hero, hazed background                                                                    | SOP:386              |

### Camera

| Rule                    | Numbers                                                                                                                      | Source                       |
| ----------------------- | ---------------------------------------------------------------------------------------------------------------------------- | ---------------------------- |
| Keyframe easing         | sineInOut between keys, so the camera stops on every key; a key on a word = a deliberate hold                                | SOP:228, MJS:1437–1441       |
| Default lens            | FOV 30 (range 22–40), global 5% tighten                                                                                      | SOP:338, MJS:1489            |
| 9:16 framing math       | at FOV 30 the frame is 0.536·dist tall, 0.30·dist wide; fill = dist ≈3.3× subject width, air = 4×                            | SOP:339–340                  |
| Hero size               | 45–75% of frame width; nothing important cropped at the sides                                                                | SOP:548                      |
| Caption keep-out        | the hero and anything named sits above y ≈1330 while a caption shows (≈44 px above the plate); check at every caption change | SOP:384, 547                 |
| Handheld drift (calm)   | yaw 0.10°·sin(0.83t+1.1)+0.04°·sin(1.91t+0.3); pitch 0.08°·sin(0.67t+2)+0.035°·sin(2.33t+1.4); roll 0.08°·sin(0.51t+0.2)     | SOP:375–377, MJS:1481–1483   |
| Hit (physical impact)   | 12 per reel; strength 0.2–0.55; kick 0.42·strength degrees, ≈4 Hz, 40 ms ramp, decays exp(−5x) over 1 s                      | SOP:378, MJS:1474, 1484–1485 |
| Punch (spoken accent)   | 27 per reel (≈1 per 2.2 s); a = 0.03–0.05; FOV × (1 − a/2) → 1.5–2.5% zoom; 120 ms anticipation, exp(−4x) recovery           | SOP:379, MJS:1475–1476, 1486 |
| Roll scale              | every dutch and transition roll × 0.3 ("calm")                                                                               | SOP:16, 380                  |
| Dolly zoom              | dist 30 → 46 while FOV 34 → 22, dist·tan(fov/2) constant; used once, on the "winner" beat                                    | SOP:358, MJS:1457            |
| Blur only from the path | motion blur comes from the planned camera path; shakes and punches stay crisp                                                | SOP:381, MJS:1498            |

### Transitions

| Type  | Numbers                                                                                                       | Use                                     | Source                 |
| ----- | ------------------------------------------------------------------------------------------------------------- | --------------------------------------- | ---------------------- |
| Whip  | 0.50–0.55 s centred on the cut, sineInOut, lift 5 m, roll swing −14°×0.3 = −4.2°, directional blur            | neighbouring scenes                     | SOP:367, MJS:1466–1469 |
| Sky   | 0.7–0.8 s, cubicInOut, camera lifts 13 m and target 24 m on a sine arc so mid-frame is sky; roll 10°×0.3 = 3° | far-apart scenes; the sky is the wipe   | SOP:366                |
| Glide | 0.4–0.8 s, lift 1.2 m, no roll                                                                                | inside one scene only                   | SOP:368, 586           |
| Cut   | none                                                                                                          | only into/out of A-roll and at hook end | SOP:369                |
| Rule  | the first frame after a hard cut gets no motion blur; transition paths never pass through a subject           |                                         | SOP:370–371, ASM:82    |

### Motion

| Rule               | Numbers                                                                                                | Source                 |
| ------------------ | ------------------------------------------------------------------------------------------------------ | ---------------------- |
| Entrances          | expoOut or backOut pops, 0.3–0.6 s (default 0.42 s), staggered 50–100 ms; rise from below with a burst | SOP:392, MJS:897–898   |
| backOut overshoot  | c1 = 1.70158 (≈10% overshoot)                                                                          | MJS:881                |
| Signal ring        | emissive ring flies source → target, sineInOut, scale 0.6 → 1.3, glow fades to 40%                     | SOP:393, MJS:1017–1020 |
| Ground ripple      | ring expands cubicOut, glow 1.5 → 0                                                                    | MJS:1022               |
| Tile ripple        | tiles light outward from a centre, 45 ms delay per tile, decay exp(−3x)                                | SOP:393, MJS:1303–1304 |
| Squash on landing  | scale.y = 1 − e^(−4.5j)·sin(18j)·0.14; x and z widen by half                                           | SOP:395                |
| Idle bob           | check mark: y ±0.1·sin(2t), yaw 0.2·sin(1.4t)                                                          | MJS:1403               |
| Pure function of t | every frame renders from t alone, no state, no random                                                  | SOP:228, 397           |

### Look, grade, lens, post

| Rule                  | Numbers                                                                                                                                   | Source                   |
| --------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- | ------------------------ |
| Palette roles         | peach sand canvas #FAD2A4, pink path #F3A898, sage counterpoint #7E9F79, cream info #FFF3DC, ink darks #3A302A, red #E4553F only for "no" | SOP:66–73, 249–267       |
| Bans                  | no purple anywhere (grade and sky included), no logos, no screenshots or real UI, no walls of text, no random shards                      | SOP:51–53, 77–84         |
| Warm shadows          | shadows never grey or blue                                                                                                                | SOP:74, 554              |
| Tone map              | neutral tone mapping, exposure 1.06                                                                                                       | SOP:281                  |
| Glow budget           | emissive ≤ 2.2 so bloom doesn't clip                                                                                                      | SOP:275                  |
| Aerial grade          | far (28→280 m): −14% saturation; near: warm ×(1.025, 1, 0.975), saturation ×1.08, contrast ×1.05 at 60%                                   | SOP:328, MJS:1564–1568   |
| Depth of field        | focus on the shot target, aperture 3.4–5.0 per beat                                                                                       | SOP:326                  |
| Chroma split          | faint red/blue offset growing with r² toward the corners                                                                                  | SOP:329, MJS:1570        |
| Post order            | motion blur → bloom → vignette → grain → ink dip → hook/A-roll/captions                                                                   | SOP:424–430              |
| Motion blur           | length 0.5× screen motion, cap 240 px, skipped under 6 px                                                                                 | SOP:425, ASM:73          |
| Bloom                 | threshold 0.82, quarter-res Gaussian σ 5.5, added ×0.6                                                                                    | SOP:426, ASM:78          |
| Vignette              | 7%, centred at 46% height, exponent 1.3                                                                                                   | SOP:427, ASM:67          |
| Grain                 | 1.2%, 8 seeded Gaussian fields (σ 0.55 px) cycling by frame                                                                               | SOP:428, ASM:68          |
| A-roll treatment      | 4% push-in about the caption line (y 0.734), unsharp radius 1.6, 55%, threshold 2; trim off source flashes before repairing               | SOP:434–438, ASM:105–110 |
| Colour-correct decode | BT.709 limited → full with accurate rounding; a plain decode is ≈1.6/255 darker                                                           | SOP:446–450              |

### Audio, encode, delivery

| Rule    | Numbers                                                                                                               | Source            |
| ------- | --------------------------------------------------------------------------------------------------------------------- | ----------------- |
| Audio   | source VO untouched; no music or SFX rules in the kit                                                                 | SOP:109           |
| Frame   | 1080×1920, 30 fps, every frame unique (no frame holds), yuv420p                                                       | SOP:15, 97–98     |
| Preview | 2-pass, video kbps = 27.5 MB·8000/dur − 168 (≈3,570 kbps at 58.8 s), maxrate 1.6×, buffer 2.6×, AAC 128k; under 28 MB | SOP:100, ENC:7–10 |
| Master  | CRF 19, maxrate 16 M, buffer 32 M, high profile, AAC 256k, faststart (≈118 MB for 58.8 s)                             | SOP:101, ENC:8    |

### QC (director's pass at 1:1)

| Check                                                                                    | Source            |
| ---------------------------------------------------------------------------------------- | ----------------- |
| Every hero reads without its caption ("what is this?")                                   | SOP:546           |
| Sheet frames at every caption change; nothing named under y ≈1330                        | SOP:547           |
| Hero 45–75% of width; nothing key cropped at the sides                                   | SOP:548           |
| No repeated shot family back to back; hook reads inside the band                         | SOP:549           |
| Actions within ±0.1 s of their word                                                      | SOP:550           |
| Transitions: blends show sky, whips smooth, first frame after a cut sharp                | SOP:551           |
| No flash or wipe bar at A-roll edges; no tofu glyphs; brands spelled right               | SOP:552–553       |
| No purple, warm shadows, sunsets keep contrast; secondary motion in every hold           | SOP:554–556       |
| File: size cap, 1080×1920, 30 fps, frame count = dur·30, audio present, duration matches | SOP:557           |
| Check at 1:1 and at thumbnail; side by side with the reference, list the differences     | COMP:131–132      |
| End every pass with the next three upgrades                                              | SOP:559, COMP:197 |

## 3. Mapping to Reelsmith

Homes: **L** = Lottie style template (designer), **E** = Skia effect in `packages/render/src/effects`
(registry is empty today), **C** = caption engine / `captions.json`, **K** = encode/audio,
**P** = edit-plan field the agent writes (existing, or new = lead), **G** = agent guidance (MCP tool
text / per-style prompt), **A** = analyze, **X** = out of scope (needs a 3D engine).
`F#` refers to `docs/research/style-catalogue.md` section 4.

| Rule (group)                                                                                             | Home | Where exactly                                                                                                                                       |
| -------------------------------------------------------------------------------------------------------- | ---- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| Plate captions (colour, radius, padding)                                                                 | C    | Gap: `captions.json` has no plate. Add `plate { color, radiusPct, padXPx, padYPx, minHeightPx }` (F2).                                              |
| 1–3 word single-line groups, break rules                                                                 | C    | Gap: engine fixes 2 lines × 18 chars. Add `layout: "phrase"` with `maxWords 3`, long-word breaks at 7/12 chars (F2).                                |
| Hold rule (0.6 s gap / +0.15 s)                                                                          | C    | Engine pages on a 400 ms pause; add `holdGapMs 600`, `tailMs 150` to the phrase layout.                                                             |
| Keyword = nouns the visuals show                                                                         | P+C  | Existing: `captions.emphasis` (word indexes) + `emphasisColor`. Set `highlightColor` = `color` to turn karaoke off.                                 |
| Spelling `replace`                                                                                       | P    | Existing: `captions.overrides`.                                                                                                                     |
| Spelling `merge` (two words → one)                                                                       | P    | Gap: an override can't blank a word. New optional `toWord` on an override (lead, schema).                                                           |
| Caption y 1415 / y 960 in split hook                                                                     | C    | `bottomY` ≈1456 now; a per-range y (hook seam) needs a split-hook layout first.                                                                     |
| 50 px caption size                                                                                       | C    | Conflicts with our 77 px floor (4% of height). Keep the floor; scale the plate (see section 4).                                                     |
| Zimula / Louize / DejaVu fonts                                                                           | L/C  | Not OFL-verified, never bundled. Use OFL look-alikes (section 4).                                                                                   |
| Hero above caption line                                                                                  | A+C  | New render-report warning when the face box or person mask overlaps the caption plate during a caption (masks exist in analyze).                    |
| Split-screen hook until headline noun                                                                    | P+L  | New layout (lead): `hook { layout: "split", endWord }`; top half = scene insert (F6) or user B-roll (F18), bottom = speaker crop.                   |
| A-roll only at pivot and closer                                                                          | G    | Story-mode guidance: speaker full-frame at pivot + CTA, scenes elsewhere. Needs F6 scene inserts to be real.                                        |
| One idea per 2–5 s beat, cut on the noun                                                                 | G+P  | Planning guide: one visual change (cue, viz, punch, scene) every 2–5 s, anchored to the noun; render-report check on cue gaps over 5 s.             |
| No repeated shot family back to back                                                                     | G    | Guide: alternate cue kinds (viz, style cue, punch, full speaker); a soft plan-shape warning is possible later.                                      |
| Models first / no sentences on screen                                                                    | L+G  | Style cues hold ≤16 chars (Mural already caps); viz templates carry numbers.                                                                        |
| Punch on accent (1.5–2.5%, 120 ms in, exp(−4x))                                                          | P    | Existing `camera.moves` punch-in jumps and holds; add kind `hit` with this fixed curve, anchored to a word (F8, lead).                              |
| Physical hit (decaying 4 Hz shake)                                                                       | P+E  | F8 "designed decaying hit on a word": fixed curve 0.42·s degrees, exp(−5x), 1 s. Deterministic, allowed by the 2026-12-07 decision.                 |
| Calm handheld drift (sum of sines)                                                                       | E    | F8 "drift/sway" as one fixed designer curve; needs a lead ruling because the ban covers procedural noise shake.                                     |
| A-roll 4% push-in about the caption line                                                                 | P    | Existing: `camera.moves` `zoom`, `scale 1.04`, `target {x 0.5, y 0.734}`.                                                                           |
| Whip / sky / cut transitions                                                                             | E    | F7 transitions registry: `whip` (500–550 ms) and `rise` (700–800 ms, vertical) with path-based directional blur; plan field `transitions[]` (lead). |
| First frame after a cut stays sharp                                                                      | E    | Rule for the F7 blur pass; add a golden check.                                                                                                      |
| Pops, rings, ripples, squash, idle bob                                                                   | L    | Designer keyframes inside templates; numbers in section 4.                                                                                          |
| Bloom 0.82 / σ5.5 / ×0.6                                                                                 | E    | F1 glow effect.                                                                                                                                     |
| Vignette 7%, grain 1.2% seeded                                                                           | E    | F1 grain (seeded per frame index, 8-field cycle) and a vignette effect.                                                                             |
| Chroma split at corners                                                                                  | E    | New small effect (lens fringe), off by default.                                                                                                     |
| Warm near grade (×1.025/1/0.975, sat 1.08)                                                               | P+K  | Existing `grade.lutId`: ship a CC0 "mirage-warm" LUT made by us. The far/near split needs depth: X.                                                 |
| No purple, warm shadows                                                                                  | L    | Style README palette rule + designer QC.                                                                                                            |
| Colour-correct BT.709 decode                                                                             | K    | Check our decode path against a still (encode/render), not a new feature.                                                                           |
| 30 fps, every frame unique                                                                               | K    | We keep the source rate; matches our rule.                                                                                                          |
| Preview under a size cap (2-pass)                                                                        | K    | Optional `share` export preset: target bitrate from the size formula, OS encoder or OpenH264 (never libx264).                                       |
| VO untouched                                                                                             | K    | Our −14 LUFS / −1 dBTP mix still applies; the kit has no music rules.                                                                               |
| Hits paired with sound                                                                                   | P    | Not in the kit, but natural: `audio.sfx` on the same words as hits.                                                                                 |
| 3D diorama, hubs, low-poly props, GTAO, DOF, god rays, time-of-day sun, 8–12 M vertex budget, dolly zoom | X    | Needs a 3D engine. Closest 2D path: designer scene inserts in the Mirage palette (F6).                                                              |
| Python, faster-whisper raw word times, libx264, trial fonts                                              | X    | All conflict with CLAUDE.md "never use"; nothing to port.                                                                                           |

## 4. Proposed style: `mirage-captions`

A caption-led style in the Mirage look: a quiet dark plate with cream text and an amber keyword,
plus a few accent cues (check, cross, plaque, ring) that pop on their word. No footage effects
beyond an optional grade. Parity codename: "Zimula captions".

### Folder

```
styles/mirage-captions/
  template.json        # Lottie, 1080×1920, 30 fps
  slots.schema.json    # plaque, yes, no, ring
  captions.json        # plate captions (needs the F2 fields marked "new")
  fonts/               # OFL only, with OFL.txt
  README.md, preview.mp4
```

### Fonts (OFL look-alikes; verify licence and latest version before adding)

| Kit font (not bundled)                      | Use in the kit          | OFL look-alike to try                                   |
| ------------------------------------------- | ----------------------- | ------------------------------------------------------- |
| Zimula Bold (trial build, A–Z a–z 0–9 only) | captions                | Figtree Bold, Plus Jakarta Sans Bold or Outfit SemiBold |
| Zimula Black                                | names, numbers, plaques | Figtree Black or Outfit Black                           |
| Louize (serif)                              | symbols only            | Instrument Serif or Fraunces                            |
| DejaVu Sans Bold                            | punctuation fallback    | not needed: pick a caption font with full punctuation   |

The designer should compare against `references/mouthpad_podium_hero_t43.9.jpg`: single-storey
`g`, round bowls, tight spacing, medium-heavy weight.

### `captions.json`

Existing fields, valid today:

```json
{
  "font": "fonts/Figtree-Bold.ttf",
  "sizePx": 77,
  "lineHeight": 1.1,
  "color": "#F8F1E8",
  "highlightColor": "#F8F1E8",
  "emphasisColor": "#F0B72C",
  "bottomY": 1480,
  "uppercase": false
}
```

New fields (F2 proposal, render package; no schema change since `captions.json` is style-owned):

| Field               | Value      | Why                                                                                                |
| ------------------- | ---------- | -------------------------------------------------------------------------------------------------- |
| `plate.color`       | `#1E1D1C`  | the dark plate (near-black, slightly warm)                                                         |
| `plate.radiusPct`   | 7          | radius = 7% of plate height                                                                        |
| `plate.padXPx`      | 37         | kit's 24 px at 50 px text, scaled to 77 px (×1.54)                                                 |
| `plate.padYPx`      | 22         | kit's 14 px, same scale                                                                            |
| `plate.minHeightPx` | 126        | kit's 82 px, same scale                                                                            |
| `layout`            | `"phrase"` | one line, 1–3 words, whole group shown at once, hard swap, no animation                            |
| `maxWords`          | 3          | break also after `, . ? ! :`, after 2 words if the 2nd is over 7 chars, after a word over 12 chars |
| `holdGapMs`         | 600        | hold to the next group across gaps under 600 ms                                                    |
| `tailMs`            | 150        | otherwise end 150 ms after the last word                                                           |

- Size: the kit uses 50 px; our floor is 77 px. At 77 px a 3-word group of ≈18 characters is about
  760 px of text plus 74 px of padding, so the plate ends near x 958 and touches the right 12% safe
  margin. If that fails on the golden clips, cap groups at 16 characters rather than lowering size.
- Position: plate centre ≈ y 1417 with `bottomY` 1480; that is the kit's 1415 within a few pixels.
- Karaoke is off (`highlightColor` = `color`). The amber is only for `captions.emphasis` words, which
  the agent sets to the nouns the visuals show, about one in four or five words (34 for MouthPad).

### Slots (`slots.schema.json`)

| Slot     | Binder                                                                       | Items                   | Text layer        | Limits                                                |
| -------- | ---------------------------------------------------------------------------- | ----------------------- | ----------------- | ----------------------------------------------------- |
| `plaque` | `anchored-text`                                                              | `{ id, anchor, text? }` | `slot:plaque`     | ≤14 chars, upper-case in the template, max 3 per reel |
| `yes`    | `anchored-text` (text layer hidden) or a new `anchored-cue` binder (no text) | `{ id, anchor }`        | `slot:yes-label`  | max 3 per reel                                        |
| `no`     | same as `yes`                                                                | `{ id, anchor }`        | `slot:no-label`   | max 3 per reel                                        |
| `ring`   | same as `yes`                                                                | `{ id, anchor }`        | `slot:ring-label` | max 6 per reel                                        |

`x-reelsmith` for `plaque`: `fitWidthPx 760`, `minSizePx 77`. No `placement` (plaques sit in the
upper middle, not behind the head). Colour slots: `color:accent` (default #F0B72C), `color:no`
(#E4553F), `color:plaque` (#FFF3DC).

### Layers (top to bottom in the Lottie)

| Layer name                                 | What it draws                                                                                                        |
| ------------------------------------------ | -------------------------------------------------------------------------------------------------------------------- |
| `slot:plaque`                              | product or name plaque: cream rounded slab (#FFF3DC, 10% radius) with ink text (#3A302A), Black weight, tracking +4% |
| `plaque-shadow`                            | soft warm drop shadow under the slab (#D9A57E at 40%, 12 px blur, 8 px down); never grey                             |
| `yes-check`                                | thick check stroke in `color:accent`, flat, no outline, ≈260 px wide                                                 |
| `no-cross`                                 | two crossed bars in `color:no`, ≈240 px                                                                              |
| `ring`                                     | emissive ring in #EC9A3C: one stroke circle that grows 0.6 → 1.3 of its size while fading to 40%                     |
| `confetti` (optional, plaque and yes only) | 20–40 small rectangles in red, cream, ochre, sage, terracotta; seeded, baked keyframes                               |

All cues sit in the upper-middle band: centre y 520–1100, never below y 1330 (the caption
keep-out), and within x 100–950.

### Markers and timings

The contract's `in` ends when the anchored word starts. Mirage lands each pop on the word, so keep
`in` short and put the overshoot settle at the start of `hold`.

| Cue    | `<slot>.in`                                                                        | `<slot>.hold` (loops)                                                           | `<slot>.out`                                                                               |
| ------ | ---------------------------------------------------------------------------------- | ------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------ |
| plaque | 250 ms: rise 60 px + scale 0 → 1, expoOut (no overshoot, so the loop starts clean) | 3,100 ms seamless loop: bob ±6 px and skew ±2°, one sine cycle each             | 200 ms: scale → 0, cubicIn                                                                 |
| yes    | 250 ms: backOut pop (c1 1.70158, ≈10% overshoot) from 0                            | 3,140 ms loop: bob ±8 px and rotate ±3°, one cycle each (the kit's 2 rad/s bob) | 180 ms: scale → 0                                                                          |
| no     | 200 ms: backOut pop                                                                | 0 ms (freeze): a "no" should not wobble                                         | 180 ms: scale → 0                                                                          |
| ring   | 0 ms                                                                               | 0 ms                                                                            | 600 ms: grow 0.6 → 1.3, cubicOut, opacity 100 → 0% (the whole ripple plays after the word) |

- Stagger multi-part cues 50–100 ms (confetti after the plaque, the cross's second bar after the first).
- Every cue must survive a hard cut by the next cue (contract rule): no cue relies on its `out`.
- No motion blur on cues; the engine's camera hit, if any, does the impact.

### What the agent writes for this style

- `captions.emphasis`: the nouns the reel shows, never filler; brand names spelled via `overrides`.
- `plaque` on the first time the product or main name is said (the "reveal" beat).
- `yes` on a winning claim ("got one thing right"), `no` on "doesn't need X" / "no longer".
- `ring` on connect/send/works-with words ("Bluetooth", "Windows", "iOS").
- `camera.moves` punch-ins (1.03–1.05, short) on two or three accents, never on a plaque word.
- Optional `grade.lutId: "mirage-warm"` (to build, CC0, ours) at strength 0.6–0.8.

## 5. Script and hook rules for our MCP prompts

These suit the `story` tool description, the per-style prompts (F19) and the planning text in
`plan_edit`. Paraphrased from SWS and SOP.

**Script shape (for `story`, and for advising users before they record)**

1. 45–60 s spoken ≈ 130–180 words; one idea per video; flowing VO text, no headings or bullets (SWS:10–14).
2. Five parts: hook (1–2 lines), stakes (1–2 lines), body in one mode (tutorial or news), optional
   twist/reframe, CTA (SWS:16–53).
3. Hook patterns: news drop ("X just dropped Y"), future shock, contrarian slap, mystery/leak,
   direct command (SWS:19–24).
4. Tutorial body: signal it, numbered steps with imperative verbs and exact tool names, a payoff
   line (SWS:33–37). News body: dated timeline, hard numbers, a community-reaction beat and one
   skeptical beat (SWS:39–43).
5. Voice: "you" throughout, short sentences, exact numbers and version names, mild hype with one
   balanced beat; no em dashes (SWS:55–64).
6. Retention: open a loop in the hook and close it at the end; a new fact or micro-payoff every
   2–3 lines; mid-script re-hooks; never announce what's coming; end on a mic drop or an
   invitation, not a summary (SWS:66–72).
7. Self-check before returning: hook opens a loop, a specific number inside the first 20 s, a
   reframe or balanced beat, a CTA type, under 180 words (SWS:80).

**Plan rules (for `plan_edit` / per-style prompts)**

1. Hook: the first 1.5–2.5 s ends on the headline noun; put the strongest visual cue on that noun
   (SOP:107, 137).
2. One idea per 2–5 s; something on screen changes on a noun or verb in every such window (SOP:133–134).
3. Anchor every cue to the word that names it; the visible change should land within 100 ms (SOP:550).
4. Don't use the same cue kind twice in a row (SOP:136).
5. Emphasis words = the nouns the visuals show; spell products and names right with overrides (SOP:442–443).
6. Keep the speaker full-frame at the pivot line ("but here's the thing") and the closer; elsewhere
   prefer visuals (SOP:108).
7. Text on screen is a name, a number or a single word, never a sentence; if a cue needs a label to
   make sense, pick another visual (SOP:135, 203).
8. Punch-ins on spoken accents only, small (1.03–1.05), about one every 2–3 s at most (MJS:1475).

## 6. Top 10 to build first (ranked)

| #   | Build                                                                                                                          | Home                                 | Why first                                                            |
| --- | ------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------ | -------------------------------------------------------------------- |
| 1   | Caption look v2: plate + `phrase` layout (1–3 words, 7/12-char breaks, 600 ms hold, 150 ms tail)                               | render captions (F2)                 | Unlocks the whole Mirage caption look with no schema change          |
| 2   | `mirage-captions` style: captions.json + Lottie accents (plaque, yes, no, ring) with OFL fonts                                 | styles/ (designer)                   | First style built on #1; small Lottie scope                          |
| 3   | Planning guide text: hook-to-noun, 2–5 s beats, cue on the noun, emphasis = shown nouns, no repeats                            | mcp (F19)                            | Pure text; raises every plan                                         |
| 4   | Camera `hit` kind: punch 1.5–2.5% with 120 ms anticipation and exp(−4x) recovery; decaying 4 Hz kick                           | schema (lead) + render (F8)          | Deterministic, word-anchored, already allowed by the lead's decision |
| 5   | Caption keep-out check: warn when face/person mask overlaps the caption plate while a caption shows                            | render report + analyze              | Turns the kit's top QC failure into an automatic warning             |
| 6   | Post effects: grain 1.2% (8 seeded fields), vignette 7% at 46% height, bloom 0.82/σ5.5/×0.6                                    | render effects (F1)                  | Cheap, shared by many styles                                         |
| 7   | Transitions `whip` (500–550 ms) and `rise` (700–800 ms) with path blur (0.5× motion, cap 240 px), sharp first frame after cuts | render (F7) + schema (lead)          | The kit's core transition grammar                                    |
| 8   | Script rules in the `story` tool text and a `/reelsmith-script` prompt (section 5)                                             | mcp                                  | Better scripts in, better reels out                                  |
| 9   | Caption override `toWord` (merge split words like "3D-printed")                                                                | schema (lead)                        | Small; fixes a real transcriber failure                              |
| 10  | Split-screen hook layout (scene or B-roll on top, speaker below, caption on the seam until `endWord`)                          | schema (lead) + render, after F6/F18 | Signature Mirage opener; depends on scene inserts                    |

Later: a CC0 "mirage-warm" LUT, a corner chroma-fringe effect, a size-capped share export, and
designer scene inserts in the Mirage palette as the 2D stand-in for the 3D diorama.

Licence notes: the kit's fonts (Zimula trial, Louize, DejaVu) and its code (Three.js engine, Python
tools) were read, not copied. Its encode script uses libx264 and its transcriber uses faster-whisper
word timings, both outside our rules; only the numbers above carry over.
