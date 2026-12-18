# Research: from reels editor to general video production engine

Status: research and gap analysis only. Nothing is built. Written 2026-12-18 on `main` (`084a60d`,
which includes all of motion Phases 0, 1, 2, 4 and 6). It builds on
[`stock-broll-retrieval.md`](stock-broll-retrieval.md) (B-roll, Appendix A moodboards, Appendix B
LaunchXD) and the motion master plan (`~/reelsmith-paused/plans/motion-master-plan.md`).

Evidence labels: **[code]** checked in this repo (path given), **[V]** read on an official page
(link given), **[I]** my inference. Paths are relative to the repo root.

---

## 1. Summary

**Can Reelsmith make every format on the list today?** No. It makes talking-head reels and short
script-driven "story" videos well. Five structural gaps stand between it and launch films, demos,
faceless explainers, brand films, music-only motion graphics and long-form:

1. **No time layer.** Everything on screen is anchored to transcript **words**
   (`packages/schema/src/domain/anchor.ts`). Story mode works around this by turning a script into
   fake words. A video with no words (music-only) cannot place anything [code].
2. **One visual at a time, in a fixed layer order.** Each visual ends when the next starts
   (`packages/render/src/application/visual-setup.ts` `withExits`). Layers are a hard-wired pass
   list (`packages/render/src/application/frame-passes.ts`). There are no groups or nested
   compositions [code].
3. **Motion is presets written as engine code.** Designers can author keyframes only for B-roll
   transitions (`styles/mural/broll.json`, two keyframes) and Lottie cue/hook cards. Every viz
   entrance, stagger and exit is TypeScript. The display list has no groups, no rotation, no blend
   modes and no per-item blur. The SkSL effects registry ships nothing [code].
4. **Audio assumes a speaking voice.** There is one music bed that always starts at 0:00, from the
   catalogue only. Ducking assumes speech at −20 dB. Sound effects are levelled against a voice
   that a faceless film doesn't have. There is no voice generation [code].
5. **No brand or launch pieces.** There are no brand colours, logo reveal, lockup, CTA scene,
   UI region zoom, multi-step pointer, kinetic-line template, or laptop and tablet frames [code].

**What is strong and should be reused, not replaced:**

- The plan → validate → render contract.
- Word-accurate timing and the source/output time split.
- Five canvases.
- Designer Lottie cards with slots.
- 25 viz templates with a contract test.
- The B-roll layer with six layouts.
- Story mode.
- An LGPL-only audio chain with two-pass loudnorm.
- Output QA after render.
- The `look` tool.

**The smallest path** extends what exists:

- Timing without speech through story mode (no new system).
- A `group` item and a style-owned motion file on the existing display list.
- A handful of designer templates (lockup, kinetic line, UI demo, end card).
- Optional music offsets.
- A render-input path policy.

No new services or packages. One optional new dependency at most (later, for voice). A few
optional schema fields, each needing the lead's approval (section 8).

**Corrections to earlier research** found by this audit (details in section 13):

- **Pexels has paused new API keys**, so it can't be the first stock provider.
- **Openverse allows anonymous clients 10 searches a day**, so today's adapter is close to unusable
  in practice.
- **Unsplash discourages "each user brings their own key".**
- **The moodboard design's claim that "there is no path from the moodboard to render" is false.**
  Plan fields accept any absolute path.

**The Skydive brief was not found** in the repo, `~/reelsmith-paused` or session history. Section 12
is a provisional storyboard built on the launch-film structure, to be re-mapped once the brief is
supplied.

---

## 2. Constraints kept (none relaxed)

| Constraint             | How this document respects it                                                                                                         |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| Local-first            | Everything runs in the existing MCP process and render pipeline. Only stock searches leave the machine.                               |
| No Remotion or GSAP    | Ideas are taken from them as **data shapes**, never code (section 7)                                                                  |
| No mandatory Python    | No proposal needs Python. Beat and bar analysis stays in TypeScript (`packages/clone/src/domain/tempo.ts`).                           |
| No Reelsmith-side LLM  | The agent decides; tools return options and checks                                                                                    |
| No AI-written motion   | The agent picks **names** (entrance, transition, template, effect). Designers author motion as data. Engineers write evaluators once. |
| Designer-owned motion  | New motion lives in `styles/<id>/*.json` and Lottie files                                                                             |
| Validated plans        | Every new field is optional, zod-validated, absent = today (master plan safety rule 1)                                                |
| Skia and FFmpeg        | All proposals draw with CanvasKit and mix with LGPL FFmpeg                                                                            |
| Backward compatible    | Absent fields → byte-identical frames and the same `planId`                                                                           |
| Mac, Windows and Linux | No platform-only render path. Voice generation is flagged (section 10).                                                               |

---

## 3. Capability matrix

Status words: **Usable** (implemented and usable), **Limited** (implemented but limited),
**Planned** (in a plan or decision, not built), **Missing**, **Unnecessary**.

### 3.1 Motion primitives

| Capability                          | Status          | Evidence                                                                                                                    | Note                                                    |
| ----------------------------------- | --------------- | --------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------- |
| Translate                           | Usable          | `packages/viz/src/domain/display-list.ts` `ItemTransform.dx/dy`; render `canvaskit-item-effects.adapter.ts` `withTransform` | B-roll uses `xPct/yPct`                                 |
| Scale                               | Limited         | `ItemTransform.scale/originX/originY`                                                                                       | Uniform only                                            |
| Rotate                              | Missing         | Dropped from P0's `ItemTransform` (master plan listed `rotateDeg`)                                                          | Only fixed caption tilts (`canvaskit-caption-draw.ts`)  |
| Opacity                             | Usable          | `ItemBase.opacity`, `fadeItem`                                                                                              |                                                         |
| Blur                                | Limited         | Captions (`blurFilter`), backdrops (`napi-full-path.ts` `drawBlurred`), cut transitions                                     | Not on display items                                    |
| Clip (rounded image)                | Usable          | `DisplayImage.radius` → `roundedClip`                                                                                       |                                                         |
| Clip (path or rect on items)        | Missing         | No `clipPath` in render or viz                                                                                              |                                                         |
| Person mask                         | Usable          | `footage-passes.ts` `SpeakerPass`                                                                                           | Fixed in the pass order                                 |
| Mattes (alpha or luma) for graphics | Missing         | Only inside Lottie (Skottie)                                                                                                |                                                         |
| Blend modes                         | Missing         | No `BlendMode` in render or encode                                                                                          |                                                         |
| Easing                              | Usable          | `viz/src/domain/easing.ts` (linear, quad, cubic, back-out, bezier); `motion-timing.ts` `EASINGS`                            | The camera's smoothstep is hard-coded                   |
| Spring                              | Missing         | No hits                                                                                                                     | `back-out` stands in                                    |
| Stagger                             | Limited         | `motion-timing.ts` `staggerOffset`, called by hand in about 5 templates                                                     |                                                         |
| Sequence or parallel                | Limited         | `viz/src/domain/steps.ts`; per-template code                                                                                | No sequence primitive                                   |
| Groups (parent and child)           | Missing         | `DisplayList.items` is flat                                                                                                 | Only inside Lottie precomps                             |
| Entry, hold, exit                   | Limited         | Lottie markers (`lottie-markers.ts`); viz `motion.ts` `motionAt` (exits fade only); B-roll exit mirrors the entry           |                                                         |
| Designer motion as data             | Limited         | `styles/mural/broll.json` (2 keys: opacity, x, y, scale); caption parameters (`captions.json`)                              | Three separate formats, no shared evaluator             |
| Named entrances                     | Usable (code)   | `viz/src/domain/entrances.ts` (fade, rise, pop, bounce, slide-up, slide-left, draw-on, count-up, type)                      | Per-visual `entrance` planned (master plan Phase 3 #19) |
| Lottie playback                     | Usable          | `canvaskit-cue.adapter.ts` `loadCkCue`; slots by JSON injection (`lottie-inject.ts`)                                        | Cue and hook cards only                                 |
| SkSL effects                        | Limited (empty) | `render/src/effects/builtin-effects.ts` `BUILTIN_EFFECTS = []`; registry not wired into the pipeline                        |                                                         |
| Cut transitions                     | Limited         | `transition-schedule.ts` (flash-white, flash-black, blur, push, zoom-through, glitch)                                       | Hard-coded kinds                                        |
| Visual-to-visual transitions        | Missing         | A visual only enters, fades or cuts                                                                                         |                                                         |

### 3.2 Scene composition and timeline

| Capability                   | Status                   | Evidence                                                                                                                                                                                                                                |
| ---------------------------- | ------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Layer stack                  | Limited (fixed)          | `frame-passes.ts` `passList`: footage → back cues → behind visuals → behind B-roll → speaker → in-front → visuals → front B-roll → front cues → hook header → emoji → captions                                                          |
| Independent element timing   | Usable                   | Each visual, B-roll item, cue and camera move has its own window                                                                                                                                                                        |
| Several visuals at once      | Missing                  | `withExits`; `BROLL_OVERLAPS_VISUAL` is an error                                                                                                                                                                                        |
| Nested compositions          | Missing                  | Lottie precomps only. The `scene` template (3×3 grid) is planned (master plan Phase 3 #21).                                                                                                                                             |
| Scenes and scene transitions | Missing                  | No scenes field in `EditPlanSchema`                                                                                                                                                                                                     |
| Word anchors                 | Usable                   | `anchor.ts` `WordAnchorSchema`                                                                                                                                                                                                          |
| Time anchors                 | Limited                  | Only `cuts`, `camera.moves` and `audio.sfx.atMs` (source ms)                                                                                                                                                                            |
| Beat anchors                 | Limited                  | Snapping within 120 ms (`mcp/src/domain/visual-beats.ts`, `encode/src/domain/music-beats.ts`); `CUT_OFF_BEAT`                                                                                                                           |
| Scene or event anchors       | Missing                  | –                                                                                                                                                                                                                                       |
| Canvases                     | Usable                   | `schema/src/domain/canvas.ts`: 9:16, 16:9, 1:1, 4:5, 4:3; one file per canvas                                                                                                                                                           |
| Responsive layout            | Limited (portrait-first) | `render/src/domain/frame-layout.ts` (9:16 design scaled down); split → full-screen on wide canvases (`viz/src/domain/safe-area.ts` `layoutOn`, `schema/.../split-layout.ts`); `mcp/src/domain/broll-crop.ts` `WIDE_BOX/TALL_BOX` pixels |
| Safe areas                   | Usable                   | `viz/src/domain/safe-area.ts`; app-UI zones                                                                                                                                                                                             |
| Video without a speaker      | Usable (with a script)   | `story` → paced fake transcript on a gradient (`mcp/src/application/story.ts`, `analyze/src/domain/script-pace.ts`)                                                                                                                     |
| Video without any words      | Missing                  | `SCRIPT_EMPTY`; every anchor needs a word                                                                                                                                                                                               |
| Story backdrop               | Limited                  | `encode/src/application/make-backdrop.ts`: gradient, **9:16 only** at the MCP port (`backdrop-maker.port.ts`), 30 fps, palette by a hash of the style id                                                                                |
| Stages in story mode         | Missing                  | `STAGE_NO_PERSON` (story has no person masks)                                                                                                                                                                                           |
| Length                       | Limited                  | 180 s (`analyze/src/domain/media-info.ts` `MAX_CLIP_MS`). Long _input_ is supported (3 h, 0016). Long _output_ is not.                                                                                                                  |
| Draft range render           | Usable                   | `render/src/application/render-range.ts`, `render_draft`                                                                                                                                                                                |
| Graphics-only (alpha) render | Limited                  | `render/src/application/graphics-only.ts`, project export only                                                                                                                                                                          |

### 3.3 Product launch and UI showcase

| Capability                              | Status  | Evidence                                                                                                             |
| --------------------------------------- | ------- | -------------------------------------------------------------------------------------------------------------------- |
| Screenshot or recording in a frame      | Usable  | `viz/src/templates/device-frame` (browser and generic phone; image, or video with `startMs`; slow scroll)            |
| Cursor                                  | Limited | One dot to one `click{x,y}` over 600 ms; no path, no designed pointer                                                |
| Click or touch                          | Limited | One ripple; no touch variant                                                                                         |
| Typing                                  | Limited | `search-bar`; entrance `type` (reel-wide only until Phase 3 #19)                                                     |
| Region zoom, pan or highlight inside UI | Missing | Planned: `ui-demo` (B.3, Q-L4), `source-card` (master plan Phase 5)                                                  |
| Laptop, tablet, desktop or watch frames | Missing | –                                                                                                                    |
| Feature step lists                      | Usable  | `steps-list`, `short-list`, `process-flow`; word-timed `data.actions`                                                |
| Logo reveal, lockup                     | Missing | Planned as `lockup` (B.6, Q-L5)                                                                                      |
| Kinetic typography                      | Limited | `key-word`, `quote-card`, `math-stage`, hook card; `kinetic-line` planned (B.6)                                      |
| CTA scene or end card                   | Missing | Guidance only (Mural GUIDE beat 5)                                                                                   |
| Brand colours                           | Missing | `StyleSchema` = id, slots, profileId; viz themes `style-default`, `paper` (`viz/src/domain/theme.ts`); proposal Q-L1 |
| Icons                                   | Planned | Lucide (master plan Phase 3 #18); Noto emoji exist                                                                   |
| Brand logos (third-party)               | Missing | B.2/B.4; not planned                                                                                                 |

### 3.4 Visual identity

| Capability                  | Status      | Evidence                                                                                                                                     |
| --------------------------- | ----------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| Styles                      | Limited     | One style, `styles/mural`, an engineering stand-in                                                                                           |
| Caption presets             | Usable      | 20+ in `styles/mural/captions.json` (0011)                                                                                                   |
| Colour looks                | Limited     | 3 LUTs (`packages/encode/assets/luts`: neutral, warm, contrast); `grade.ranges`; applied to footage only (`encode/src/domain/frame-mode.ts`) |
| Creator style profile       | Usable      | `clone_style` (cut pace, caption position, tempo)                                                                                            |
| Moodboard and style profile | Planned     | Appendix A.10–A.12 of the B-roll doc; no code                                                                                                |
| Reference-only exclusion    | **Missing** | No render-input path policy (section 4, item 8)                                                                                              |

### 3.5 Audio

| Capability                   | Status  | Evidence                                                                                                                           |
| ---------------------------- | ------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| Voiceover                    | Limited | Story mode only (`story.tool.ts` `voiceoverPath` → backdrop); not over real footage; "not yet run end to end" (`docs/progress.md`) |
| Local voice generation (TTS) | Missing | Open: Q-L8                                                                                                                         |
| Tracks                       | Limited | One music bed, N sound effects, one voice (`schema/src/domain/audio.ts`)                                                           |
| User's own music file        | Missing | `trackId` must be in the catalogue                                                                                                 |
| Beat grid (catalogue)        | Usable  | `encode/src/domain/music-beats.ts`; offline measurement with clone's `measureBeatGrid`                                             |
| Bars or downbeats            | Missing | –                                                                                                                                  |
| Music start offset and entry | Missing | `buildMusicChain` trims from 0; Q-L2                                                                                               |
| SFX timing                   | Usable  | `sfx-chain.ts` (sample-exact, source ms)                                                                                           |
| Ducking                      | Limited | `music-chain.ts` sidechaincompress; `speechLevelDb` never passed, so it assumes −20 dB                                             |
| Loudness                     | Usable  | Two-pass loudnorm, −14 LUFS, **TP −2 dBTP** (`encode/src/domain/loudnorm.ts`)                                                      |
| Peak limiting                | Limited | loudnorm TP only; margin tuned on `aac_at` (Mac) only                                                                              |
| Crossfades                   | Limited | 10 ms fades at cuts; loop dip with `fit: loop`                                                                                     |
| Noise removal                | Usable  | `voice-chain.ts` (`afftdn`, EQ, compressor, de-esser); Studio clean-up                                                             |
| Waveform preview             | Missing | Studio shows beat ticks only (`apps/studio/src/timeline/beat-marks.ts`)                                                            |
| Mood matching                | Limited | 20 mood tags in `music-catalog.ts`; the agent chooses                                                                              |
| Audio QA after render        | Limited | `OUTPUT_SILENCE`, `CUT_IN_SOUND`; **no LUFS or true-peak check** (only in `tests/golden/harness/checks/loudness.ts`)               |
| SFX level without a voice    | Limited | `FALLBACK_VOICE` −20 LUFS (`sfx-levels.ts`)                                                                                        |
| Mute source audio            | Missing | –                                                                                                                                  |

### 3.6 Quality assurance

| Check                                            | Status              | Kind                                  | Evidence                                                                             |
| ------------------------------------------------ | ------------------- | ------------------------------------- | ------------------------------------------------------------------------------------ |
| Text size and safe area                          | Usable              | Deterministic                         | `TEXT_TOO_LONG`, `TOO_DENSE` (4 % floor), `OUTSIDE_SAFE_AREA`, `VISUAL_UNDER_APP_UI` |
| Caption contrast                                 | Usable (auto-fixed) | Deterministic                         | `render/src/application/passes/caption-scrims.ts`                                    |
| Viz and hook contrast                            | Missing             | Deterministic                         | Fixed theme tokens only                                                              |
| Animation smoothness                             | Limited             | Deterministic                         | Contract test only (`viz/test/contract/templates.contract.test.ts`)                  |
| Motion continuity (pops, dead stops, still runs) | Missing             | Deterministic                         | Proposed `OUTPUT_POP`, `OUTPUT_DEAD_STOP`, `OUTPUT_STILL_RUN` (B.7)                  |
| Frozen or black output                           | Usable              | Deterministic                         | `encode/src/domain/output-qa.ts`                                                     |
| Transition quality                               | Limited             | Agent                                 | `look` stills; no strip mode                                                         |
| Visual hierarchy                                 | Limited             | Agent                                 | `TOO_MANY_HIGHLIGHTS`                                                                |
| Overcrowding                                     | Limited             | Both                                  | `TOO_DENSE`, `INSERTS_TOO_MANY`; whole-frame density: agent                          |
| Brand consistency                                | Missing             | Deterministic once brand tokens exist | –                                                                                    |
| Loudness and clipping after render               | Missing             | Deterministic                         | –                                                                                    |
| A/V sync                                         | Limited             | Deterministic                         | `CUT_SPLITS_WORD`, `CUT_IN_SOUND`, beat snapping                                     |
| Asset relevance                                  | Agent only          | Agent                                 | `check_broll` says to look at the sheet                                              |
| Repeated motion                                  | Limited             | Deterministic                         | `VISUAL_REPEAT`, `VISUAL_DUPLICATE`; no entrance-reuse count                         |
| Reference-only exclusion                         | Missing             | Deterministic                         | Section 4, item 8                                                                    |
| Review rubric                                    | Usable (guidance)   | Agent                                 | `skills/reelsmith-launch/SKILL.md` §6 (20 points)                                    |

**Unnecessary for our goals:** 3D layers and cameras (`FloorTilt`, `PlanetPull`). A spike exists
(`canvaskit-3d-spike.test.ts`), but no format needs it. Interactive state machines (Rive). Vector
databases. A general NLE-style track editor in the engine (the Studio timeline is a view, not the
model).

---

## 4. Architectural limitations

1. **Word-only anchoring.** The timeline is the source clip minus cuts
   (`build-timeline.ts`). Content can only start on a word.
2. **Story needs words.** `SCRIPT_EMPTY`; pacing is the only timing control.
3. **One visual at a time.** Visuals exit when the next starts, and overlaps are errors, so
   compositions with several elements need one template that draws them all.
4. **Flat display list.** One transform per item: translate plus uniform scale. No groups,
   rotation, blend or per-item effects.
5. **Motion as code.** New viz motion needs an engineer. There are three motion formats (B-roll
   JSON, caption parameters, Lottie) with no shared evaluator.
6. **Portrait-first geometry.** Styles are designed at 9:16 and shrunk on 16:9 (cues about 56 %).
   Split falls back to full screen on wide canvases. Pixel boxes are hard-coded. The story backdrop
   is 9:16 only.
7. **Talking-head assumptions** in checks (`limit-kit.ts` `TALKING_HEAD_LIMITS`, always run from
   `plan-edit.ts`), audio (ducking, SFX levels) and the B-roll director (fallback = "speaker").
8. **No render-input path policy.** `source.path`, `broll[].path`, `photo.image`,
   `before-after.*.image`, `receipt-card.image/logo`, `social-proof.avatar`, `device-frame.media`,
   `video.video` and `hook.image` accept any absolute path. `isInside`
   (`mcp/src/domain/resolve-user-path.ts`) guards only writes. `device-frame.media` and
   `social-proof.avatar` are not even in `IMAGE_KEYS` (`mcp/src/domain/visual-issues.ts:107`), so a
   missing file isn't reported at `plan_edit`.
9. **Provenance is fragmented.** There is an Openverse record, a research credits file, a yt-dlp
   sidecar (0018) and catalogue hashes, with no single record or re-check at render.
10. **The effects registry is unwired.** The `add-effect` skill exists, but nothing in the render
    pipeline runs effects.
11. **Length caps at 180 s for output.**

---

## 5. Missing requirements

### 5.1 Functional

| ID  | Requirement                                                                                               | Formats it unblocks                            |
| --- | --------------------------------------------------------------------------------------------------------- | ---------------------------------------------- |
| F1  | Place content by time or beat when there are no words                                                     | Music-only, brand film, logo sting, montage    |
| F2  | Story backdrop on any canvas, coloured from the style or brand                                            | All faceless, 16:9 launch films                |
| F3  | Brand colour tokens, contrast-checked                                                                     | Launch, demo, brand film                       |
| F4  | Logo lockup and end card with CTA (designer templates)                                                    | Launch, feature, explainer                     |
| F5  | Kinetic type line with named moves (designer data)                                                        | Launch problem sequences, faceless, music-only |
| F6  | UI demo: step list (pointer path, click or touch, type, region zoom, highlight) on the user's own screens | SaaS demo, feature announcement                |
| F7  | More device frames (laptop, tablet)                                                                       | Demos                                          |
| F8  | Several elements moving together (groups) and designer-authored motion presets                            | Everything with motion graphics                |
| F9  | Transitions between visuals (designer data)                                                               | Launch, brand, explainer                       |
| F10 | Music start offset and late entry; hit on a beat or bar                                                   | Launch, music-led                              |
| F11 | Mute the source sound; SFX levels set against music when there's no voice; measured ducking               | Faceless, music-only                           |
| F12 | Voiceover over any visuals; optional local voice                                                          | Faceless, explainer, educational               |
| F13 | Faceless check profile (no talking-head warnings)                                                         | All faceless                                   |
| F14 | Output longer than 180 s                                                                                  | Long-form education                            |
| F15 | Landscape-native layouts (side-by-side split, scaled boxes)                                               | 16:9 demos and long-form                       |
| F16 | Render-input path policy and unified provenance                                                           | All (safety)                                   |
| F17 | Motion QA: pops, dead stops, still runs; `look` strip mode                                                | All                                            |
| F18 | Loudness and true-peak verified after render                                                              | All                                            |

### 5.2 Non-functional

- **Performance:** a 30 s reel in under 3 min on an M1 Air, held for launch films with 15+
  elements. A 10 min long-form in under 20 min on an M1 Air (a proposed target; the brief sets
  none).
- **Determinism:** the same plan gives the same frames on all three OSes. Golden smoke frame hashes
  are the proof.
- **Backward compatibility:** absent fields give byte-identical output.
- **Memory:** flat with element count (decode on demand, as B-roll does).
- **Licensing:** every external file carries provenance. The bundle stays on the allowlist.
- **Accessibility:** text ≥ 4 % of frame height; contrast 4.5:1 for UI and 7:1 for copy
  (LaunchXD's numbers, B.5).

---

## 6. Proposed architecture

### 6.1 What changes (bold) and what stays

```mermaid
flowchart TB
  subgraph Agent[User's agent]
    BR[brief + beat table<br/>reelsmith-launch skill]
  end
  subgraph MCP[packages/mcp]
    ST["story<br/>**+ timing without words**<br/>**+ canvas, brand backdrop**"]
    PE["plan_edit<br/>**+ faceless profile**<br/>**+ path policy**"]
    LK["look<br/>**+ strip mode**"]
  end
  subgraph Schema[packages/schema]
    EP["EditPlan<br/>**+ style.brand (opt)**<br/>**+ audio.music.startMs/enterMs (opt)**"]
  end
  subgraph Viz[packages/viz]
    DL["display list<br/>**+ group, rotateDeg**"]
    MP["**motion preset evaluator**<br/>reads styles/&lt;id&gt;/motion.json"]
    TP["templates<br/>**+ lockup, kinetic-line,<br/>ui-demo, end-card, scene**"]
  end
  subgraph Render[packages/render]
    PS[passes - unchanged order]
    FX["effects registry<br/>**wired + first effects**"]
  end
  subgraph Encode[packages/encode]
    AU["audio<br/>**+ music offset/entry,<br/>measured duck, mute source**"]
    QA["output QA<br/>**+ LUFS/TP, pop, dead stop**"]
  end
  subgraph Styles[styles/&lt;id&gt; - designer data]
    SJ["captions.json, broll.json,<br/>**motion.json, backdrops**"]
  end
  BR --> ST --> PE --> EP --> Render & Encode
  TP --> DL --> PS
  MP --> TP
  SJ --> MP
  FX --> PS
  Render --> QA --> LK
```

### 6.2 Timing without words: two options

|               | Option A: **cue words in story** (recommended first)                                                                                                                                                                                           | Option B: **time anchors in the schema**                                          |
| ------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------- |
| How           | `story { durationMs, cues: [{ atMs \| beat, label }] }` with no script writes a silent transcript of cue tokens at exact times or music beats. Every existing word anchor keeps working: `startWord` = cue index. Captions are off by default. | `anchor: { startWord, endWord } \| { atMs, endMs }` on visuals, B-roll and stages |
| Schema change | None (mcp and analyze only)                                                                                                                                                                                                                    | Yes (lead, ADR)                                                                   |
| Risk          | Cue indexes are less readable than ms; captions logic must ignore cue tokens                                                                                                                                                                   | Touches every check that reads anchors                                            |
| When          | Now                                                                                                                                                                                                                                            | Only if A proves clumsy in real launch films                                      |

### 6.3 Composable motion (data, not code)

The motion audit's smallest design:

1. **Display list:** add `{ kind: 'group', transform?, opacity?, items }` and `rotateDeg` on
   `ItemTransform`. The render adapter does a recursive `save/concat/restore`.
2. **`styles/<id>/motion.json`** (designer-owned): named presets, each a list of tracks
   `{ prop: opacity|dx|dy|scale|rotateDeg|blur, keys: [{ t, v, easing }] }` plus
   `stagger { ms, order }` and `phase: in|out`. Distances are shares of the box, as in
   `broll.json`.
3. **One pure evaluator** in `packages/viz/src/domain`, reusing `easing.ts`. `applyEntrance` looks
   the name up in the style's presets before its built-in list. `broll.json` transitions become a
   special case of it later.
4. **The agent still only names presets** (`entrance`, `motion.family`, the planned per-visual
   `entrance`). Validation reuses the caption presets' range checks, caps travel at
   `MAX_TRAVEL_SHARE` and caps overshoot at 1.11.

This follows the master plan's rule ("the agent writes data … the engine draws every frame"). It
gives designers After Effects-style parenting and presets without expressions (code).

### 6.4 Render-input path policy (one rule for all paths)

One check in `plan_edit` and in `render` (shared, so they agree). For every rendered local path:

| Path is                              | Result                                                                                      |
| ------------------------------------ | ------------------------------------------------------------------------------------------- |
| Inside the moodboard root            | **Refused or warned (lead decides, section 14 D1).** It's reference-only.                   |
| Inside `<assets>` (downloads)        | Must have a provenance record whose SHA-256 still matches; else `ASSET_PROVENANCE_MISMATCH` |
| Anywhere else (the user's own files) | Allowed, as today                                                                           |

This fixes limitation 8 without a schema change. It also covers B.2's render-time licence
re-check and closes the moodboard gap.

---

## 7. Engine primitives and template strategy

**Ideas taken, and from where:**

| Source          | Idea taken                                                                         | Not taken (constraint)            |
| --------------- | ---------------------------------------------------------------------------------- | --------------------------------- |
| Lottie (in use) | Designer keyframes with slots; in, hold and out markers                            | –                                 |
| After Effects   | Parenting and precomps → `group`; presets → `motion.json`                          | Expressions (code)                |
| Motion Canvas   | `sequence`, `all`, `delay` → `stagger` and `phase` fields                          | Generator code                    |
| Rive            | Designer-owned files; minimal state (in, hold, out)                                | Runtime dependency, interactivity |
| Remotion        | "frame = pure function of time" (already `template.frame`)                         | React, per-film code              |
| LaunchXD        | Names and rules: effects, transitions, kinetic moves, motion QA, rubric (B.6, B.7) | Agent-written Remotion            |

**Three tiers of building block:**

1. **Engine primitives (engineers, once):** display items, `group`, transforms, easing, the preset
   evaluator, effect runner, pass order, audio chain.
2. **Templates (engineers, with slots):** layout and data binding for `lockup`, `kinetic-line`,
   `ui-demo`, `end-card`, `scene`, and laptop and tablet frames. A template asks for motion **by
   preset name**.
3. **Designer data (designers):** `motion.json` presets, `broll.json`, `captions.json`, Lottie
   cards, backdrops, effect parameters, brand-able colour slots.

New effects are composed from tier 3 where possible. Engine code is needed only for a new
_property_ (for example blur on items) or a new shader (SkSL via `add-effect`).

---

## 8. Schema and MCP changes

All optional, absent = today. Schema rows need the lead and an ADR (one ADR can carry several).

| Change                                                                                      | Package                 | Kind                         | Needed for      |
| ------------------------------------------------------------------------------------------- | ----------------------- | ---------------------------- | --------------- |
| `style.brand { accent, ink, ground }` (hex, contrast-checked)                               | schema                  | **Schema** (Q-L1)            | F3              |
| `audio.music.startMs`, `audio.music.enterMs`                                                | schema, encode          | **Schema** (Q-L2)            | F10             |
| `audio.music.path` (user's music file)                                                      | schema, encode          | **Schema** (later)           | F12, music-only |
| Time anchors (Option B)                                                                     | schema                  | **Schema** (only if needed)  | F1              |
| `style.slots.motion` presets read from `motion.json`                                        | styles, viz             | Style data (no plan schema)  | F8              |
| `group` and `rotateDeg` in the display list                                                 | viz, render             | Internal                     | F8              |
| `story { durationMs, cues }`, `canvas`, brand backdrop                                      | mcp, analyze, encode    | MCP tool input               | F1, F2          |
| Render option `sourceAudio: 'mute'`                                                         | mcp, encode             | Render option                | F11             |
| Faceless check profile                                                                      | mcp                     | Internal                     | F13             |
| Path policy, `ASSET_PROVENANCE_MISMATCH`, moodboard code                                    | mcp, schema validators  | Check codes (lead OK)        | F16             |
| `look { atMs, durMs, fps }` strip mode                                                      | mcp                     | MCP tool input               | F17             |
| `OUTPUT_LOUDNESS`, `OUTPUT_TRUE_PEAK`, `OUTPUT_POP`, `OUTPUT_DEAD_STOP`, `OUTPUT_STILL_RUN` | encode                  | QA codes                     | F17, F18        |
| New templates (`lockup`, `kinetic-line`, `ui-demo`, `end-card`, frames)                     | viz, styles             | Templates                    | F4–F7           |
| Effects (`light-sweep`, `bloom`, `rack-focus`, `backdrop-focus`)                            | render                  | SkSL via `add-effect`        | F9, polish      |
| Raise the 180 s cap for story and render                                                    | analyze, mcp            | Limit change                 | F14             |
| `WIDE_BOX/TALL_BOX` from `canvasSize`; 16:9 side-by-side split                              | mcp, schema split rules | Internal plus a check change | F15             |

No new MCP _tools_ are required for the engine gaps, only new inputs to `story` and `look`. The
moodboard and stock tools are specified in the B-roll document.

---

## 9. Roadmap and dependencies

| Milestone                        | Scope                                                                                                                                                                                              | Exit check                                                                                 |
| -------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------ |
| **M0. Decisions and doc fixes**  | Lead answers section 14. Fix `skills/reelsmith-broll` (says "never fetch"), correct B-roll doc claims (section 13).                                                                                | Decisions recorded in an ADR                                                               |
| **M1. Safety and truth**         | Path policy (6.4) + unified provenance v2; `IMAGE_KEYS` gaps; `OUTPUT_LOUDNESS` / `OUTPUT_TRUE_PEAK`; reconcile −1 vs −2 dBTP in the docs                                                          | Moodboard file in a plan → refused or warned; golden smoke unchanged                       |
| **M2. Videos without a speaker** | Story timing without words (6.2 A); backdrop canvas + style colours; faceless check profile; mute source audio; SFX level against music; measured ducking                                          | A 30 s music-only video with 8 cues renders on 9:16 and 16:9 with no talking-head warnings |
| **M3. Composable motion**        | `group`, `rotateDeg`, `motion.json` evaluator; per-visual `entrance` (Phase 3 #19); wire the effects registry + 2 effects; `look` strip mode; `OUTPUT_POP`, `OUTPUT_DEAD_STOP`, `OUTPUT_STILL_RUN` | A designer adds a new entrance with JSON only; no new engine code                          |
| **M4. Launch kit**               | Brand tokens (Q-L1); `lockup`, `end-card`, `kinetic-line`; `ui-demo` (Q-L4); laptop and tablet frames; designer backdrops; visual transitions                                                      | Skydive storyboard (section 12) renders with no "cannot" scenes except voice               |
| **M5. Music fit**                | `startMs` / `enterMs` (Q-L2); fit hint in `plan_edit`; loop without dip                                                                                                                            | The name lands on a beat within 1 frame                                                    |
| **M6. Stock (revised)**          | B-roll doc Phase 1 with the corrected providers (section 13)                                                                                                                                       | B-roll doc section 19                                                                      |
| **M7. Long-form and landscape**  | Over 180 s for story and render after a speed check; landscape layouts                                                                                                                             | A 5 min 16:9 explainer renders within the target                                           |
| **M8. Optional**                 | Local voice (Q-L8); user music file; Pinterest API (after Pinterest answers); SigLIP ranker                                                                                                        | Per item                                                                                   |

```mermaid
flowchart LR
  M0 --> M1 --> M2
  M1 --> M6
  M2 --> M4
  M3 --> M4
  M2 --> M5
  M4 --> M7
  M5 --> M7
  M2 --> M8
  M0 --> M3
```

M3 can run in parallel with M1 and M2, because it touches viz and render, not mcp and encode.
M4 needs both M2 (no-speaker timing, backdrops) and M3 (motion data).

---

## 10. Risks

| Risk                                                             | Kind        | Mitigation                                                                                                         |
| ---------------------------------------------------------------- | ----------- | ------------------------------------------------------------------------------------------------------------------ |
| Moodboard or unlicensed files rendered through direct paths      | Licensing   | Path policy (6.4), M1 first                                                                                        |
| Provider terms change (Pexels paused keys, Tenor shut down)      | Licensing   | Adapters isolated; several providers; fail closed                                                                  |
| Unsplash requires a proxy or dynamic client registration         | Licensing   | Skip Unsplash until Unsplash enables dynamic client registration                                                   |
| Voice generation breaks Mac/Windows parity (different OS voices) | Platform    | Keep it optional and agent-side (`say -o` → `voiceoverPath`), or a bundled permissive model (licence check needed) |
| Many groups and items slow rendering                             | Performance | Measure on M4's storyboard; target 30 s < 3 min on an M1 Air                                                       |
| Long-form decode cost (why the 180 s cap exists, 0016)           | Performance | Range rendering and decode on demand before raising the cap                                                        |
| `afftdn` latency constant measured on FFmpeg 9.1 only            | Platform    | Measure on CI's FFmpeg builds                                                                                      |
| True-peak margin tuned on `aac_at` (Mac) only                    | Platform    | `OUTPUT_TRUE_PEAK` after render (M1)                                                                               |
| Designers needed for backdrops, lockups, motion presets          | Delivery    | The designer work order is a lead decision (Q-L5)                                                                  |
| Agents ignore guidance (e.g., write a moodboard path)            | Behaviour   | Deterministic checks, not prose                                                                                    |
| Supply-chain risk from new dependencies                          | Security    | No new runtime dependency in M1–M5                                                                                 |

---

## 11. Acceptance criteria per format

All formats share these:

- `plan_edit` has 0 errors.
- Renders on 9:16 and 16:9 (and 1:1 where stated).
- Golden smoke unchanged for old plans.
- Output QA has no `OUTPUT_FROZEN`, `OUTPUT_POP` or `OUTPUT_DEAD_STOP`.
- −14 LUFS ±1 and true peak ≤ −1 dBTP, measured after render.
- Text ≥ 4 % of frame height.
- Launch-skill rubric ≥ 17/20.

| Format                            | Specific criteria                                                                                                                                                                                                          |
| --------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Talking-head reel** (today)     | Existing golden suite; captions within 80 ms                                                                                                                                                                               |
| **Product launch film** (30–60 s) | Opens on a moving idea at frame 0; brand colours applied and contrast-checked; the product shown only from user-supplied screens; name lockup at most 2.5 s; the name lands on a beat within 1 frame; no SFX on the ending |
| **SaaS demo** (45–90 s, 16:9)     | `ui-demo` steps on the user's recording: pointer path, click, typing at 15–18 characters a second, region zoom; UI text ≥ 30 px at 1080p; no invented UI                                                                   |
| **Feature announcement** (8–30 s) | End card with the name small and the CTA; one feature per beat                                                                                                                                                             |
| **Faceless explainer**            | No talking-head warnings; voiceover or captions carry it; mean beat 1.4–2.2 s                                                                                                                                              |
| **Educational** (up to 10 min)    | Long output within the time target; chapters as cue groups; readability checks pass throughout                                                                                                                             |
| **Brand film** (25–50 s)          | No transcript needed (cue timing); one look across the film (grade, preset, motion family); quiet end card 3–4 s                                                                                                           |
| **Music-only motion graphics**    | Built with zero words; every element on a cue or beat; music offset chosen so the main hit falls on a bar's first beat                                                                                                     |
| **Long-form** (over 3 min)        | Render under the agreed time per minute; memory flat over time                                                                                                                                                             |

---

## 12. Skydive launch storyboard (provisional)

**The brief text is missing.** The only verified Skydive facts are two lines in the B-roll doc:
the palette is **black, white and electric blue** (B.5), and it has a **problem sequence** that
asked for kinetic type (B.6). The storyboard below uses the launch-film structure of
`skills/reelsmith-launch` (30–45 s, 16:9 and 9:16). **Product content is left as
`[from brief]`, never invented.** It will be re-mapped scene by scene once the brief is supplied.

| #   | Time    | Scene                                                                                                                               | Needs                                                      | Today                                                                                       | Why / what closes it                                                                                        |
| --- | ------- | ----------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------- | ------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| 1   | 0–2 s   | Cold open: first problem line in kinetic type on black, already moving                                                              | Words placed without a speaker; black ground; kinetic move | **Cannot**                                                                                  | Story backdrop is a 9:16 hash-coloured gradient (no black, no brand); no `kinetic-line`. Closed by M2 + M4. |
| 2   | 2–7 s   | Problem sequence: 3–4 short lines, each a different named move, electric-blue accent on one word                                    | Kinetic moves; brand accent; one accent word               | **Partly**: `key-word` visuals one at a time on the gradient with a caption emphasis colour | No brand colour, no named kinetic moves, gradient ground. Closed by M3 + M4.                                |
| 3   | 7–9 s   | Turn: "[product name from brief]" reveal, mark plus name                                                                            | Logo lockup with the user's logo file                      | **Cannot**                                                                                  | No `lockup` template (`hook.image` is a hook pop, not a lockup). M4.                                        |
| 4   | 9–20 s  | Feature 1–3: the user's screen recording in a laptop or browser frame, pointer path to the control, click, type, zoom to the result | `ui-demo` step list; laptop frame; region zoom             | **Partly**: `device-frame` browser with a recording, one click point, slow scroll           | No pointer path, region zoom, typing inside the frame or laptop frame. M4 (Q-L4).                           |
| 5   | 20–26 s | Proof: "[number from brief]" rolls up, blue accent                                                                                  | `stat-counter` in brand colours                            | **Partly**: `stat-counter` works                                                            | Theme colours only, not brand. M4 (Q-L1).                                                                   |
| 6   | 26–32 s | Montage of features on the beat, side-by-side on 16:9                                                                               | Several elements at once, beat timing                      | **Partly**: one visual at a time; beat snapping ±120 ms                                     | `scene` template (Phase 3 #21) or groups (M3); cue or beat timing (M2)                                      |
| 7   | 32–35 s | Name lockup lands on the music's main hit                                                                                           | Music offset so the hit lands on the cue                   | **Cannot**                                                                                  | No `audio.music.startMs` / `enterMs` (M5, Q-L2)                                                             |
| 8   | 35–38 s | End card: name and CTA "[from brief]", quiet, music only                                                                            | `end-card` template, brand colours                         | **Cannot**                                                                                  | No end-card or CTA template (M4)                                                                            |
| –   | All     | Voice-over (if the brief has one)                                                                                                   | User's recording, or a local voice                         | **Partly**: `voiceoverPath` in story (not run end to end); no local voice                   | Q-L8                                                                                                        |
| –   | All     | 16:9 delivery                                                                                                                       | Native wide layouts                                        | **Partly**: the canvas exists; styles shrink to about 56 %; the backdrop is 9:16            | M2 (backdrop canvas), M7 (landscape layouts)                                                                |

**Result:** 4 of 8 scenes cannot be produced today (1, 3, 7, 8). The other 4 can be approximated
with visible compromises. After M2–M5, all scenes are covered. Voice depends on the user's
recording or Q-L8.

---

## 13. Reconciling the existing research

Corrections to `stock-broll-retrieval.md`, verified 2026-12-18 on official pages (Wayback
snapshots or official APIs where pages blocked automated reads):

| Topic                                  | Earlier claim                             | Verified now                                                                                                                                                                                                                                                                                                                                                   | Change                                                                                                                                                                                              |
| -------------------------------------- | ----------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Pexels availability                    | First provider to integrate               | **"New API key issuance is currently paused"**; rate-limit increases also paused [V: help.pexels.com article 900004904026, updated 2026-12-18; pexels.com/api]                                                                                                                                                                                                 | Pexels moves behind Pixabay. Usable only by users who already hold a key.                                                                                                                           |
| Pixabay rules                          | [S] (page was blocked)                    | [V] 100 requests / 60 s per key; **"requests must be cached for 24 hours"**; no permanent hotlinking ("download them to your server first"); attribution when showing results; video sizes large/medium/small/tiny; full-size images need approved full API access [V: pixabay.com/api/docs, Wayback 2026-12-15]                                               | Pixabay becomes the **first** provider. The 24 h request cache moves from Phase 2 into the **MVP** (it is mandatory).                                                                               |
| Openverse quota                        | "suggests 1,000 a day"                    | **`anon_search: 10/day`** in live headers; registered OAuth clients get the standard tier (code defaults 100/min and 10,000/day); `client_secret` must stay confidential; anonymous until the email is verified [V: live api.openverse.org response; WordPress/openverse `rest_framework.py`; OpenAPI schema]                                                  | Today's anonymous adapter is close to unusable. Each user registers their own Openverse client (MVP). Openverse also requires "made using Openverse but … not endorsed" wording [V: Openverse ToS]. |
| Unsplash                               | "Suitable with restrictions, later"       | Guidelines: apps **should not require users to register developer accounts**. Decentralised apps use **dynamic client registration**, which Unsplash enables on request. Hotlinking and download pings are required [V: Unsplash API guidelines 2026-07-27; documentation]                                                                                     | Not integrable as "bring your own key". Ask Unsplash for dynamic client registration, or skip it.                                                                                                   |
| NASA                                   | No key                                    | images-api takes no key and returned no rate-limit headers; whether api.nasa.gov limits apply is unstated [V]                                                                                                                                                                                                                                                  | Unchanged; add a polite gap between requests                                                                                                                                                        |
| AI previews                            | "Q4: likely fine"                         | Pexels' help centre narrows its ban to building datasets or training, fine-tuning or evaluating models "at scale" [V]. No provider addresses a user's agent viewing a few thumbnails. Anthropic and OpenAI terms make the **user** warrant rights to their inputs [V: anthropic.com/legal/consumer-terms, /commercial-terms; openai.com/policies/terms-of-use] | Keep previews opt-out (a `previews: false` flag already exists on `find_broll`); document that previews go to the user's AI provider. Still a question for Pixabay.                                 |
| Licence checks                         | At search and download                    | Render has no re-check; plan paths are unrestricted [code]                                                                                                                                                                                                                                                                                                     | Add the render-time check (6.4)                                                                                                                                                                     |
| Request budget (B-roll doc section 16) | Assumed Pexels at 200/h                   | Pixabay allows 100/min, so a 10 min video (240–360 requests) is fine in about 4 minutes, with the 24 h cache cutting repeats; Openverse needs registration                                                                                                                                                                                                     | Recompute in the B-roll doc                                                                                                                                                                         |
| Portrait-first                         | B-roll doc assumed 9:16                   | Wide canvases shrink styles and lose split; pixel boxes hard-coded [code]                                                                                                                                                                                                                                                                                      | M7                                                                                                                                                                                                  |
| No-speaker fallback                    | Director falls back to "speaker"          | Faceless videos have no speaker [code]                                                                                                                                                                                                                                                                                                                         | Fallback becomes "backdrop + kinetic line" in the faceless profile (M2/M4)                                                                                                                          |
| Cross-platform equivalence             | Assumed                                   | Picture decode byte-identical across OSes (0014 spike); true-peak margin measured on Mac only; `afftdn` latency measured on FFmpeg 9.1 only; Apple Vision text check is Mac-only [code]                                                                                                                                                                        | M1 QA; CI measurements                                                                                                                                                                              |
| Provenance                             | Per-source records                        | Four different formats [code]                                                                                                                                                                                                                                                                                                                                  | One provenance v2 (M1)                                                                                                                                                                              |
| Moodboard safety                       | "No path from moodboard to render" (A.10) | **False**: plan paths are unrestricted [code]                                                                                                                                                                                                                                                                                                                  | Path policy (6.4); decision D1                                                                                                                                                                      |
| True peak                              | −1 dBTP (CLAUDE.md)                       | Code targets −2 dBTP (stricter); nothing measures it after render [code]                                                                                                                                                                                                                                                                                       | Docs say "≤ −1 dBTP, targeted at −2"; `OUTPUT_TRUE_PEAK` (M1)                                                                                                                                       |
| MVP scope after LaunchXD               | One stock MVP                             | Two tracks: **stock MVP** (M6: Pixabay, Openverse with registration, NASA, cache, gate, provenance) and **launch MVP** (M2–M5)                                                                                                                                                                                                                                 | Keep them separate so stock is not blocked on motion work                                                                                                                                           |

---

## 14. Decisions for the lead

| #   | Decision                                                                                                                                   | Recommendation                                                          |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------- |
| D1  | Revisit Q-M1: refuse, or only warn, when a rendered path is inside the moodboard folder? (The earlier "no check" relied on a false claim.) | **Refuse** (error) for the moodboard root. Cheap, no schema change.     |
| D2  | Render-time provenance check for files under `<assets>`                                                                                    | Yes                                                                     |
| D3  | Timing without words: Option A (story cues, no schema) first?                                                                              | Yes; Option B only if A fails in practice                               |
| D4  | `group` and `rotateDeg` in the display list, plus a style-owned `motion.json`                                                              | Yes (M3)                                                                |
| D5  | Q-L1 brand tokens; Q-L2 music `startMs`/`enterMs`; Q-L4 `ui-demo`                                                                          | Yes to all three, optional fields                                       |
| D6  | Faceless check profile: skip talking-head limits when there is no face track and no person mask                                            | Yes                                                                     |
| D7  | Story backdrop on any canvas, coloured by the style or brand (not a hash)                                                                  | Yes                                                                     |
| D8  | Raise the 180 s output cap (and to what), after a render-speed check                                                                       | Decide after M2. Proposal: 10 min for story and render.                 |
| D9  | Provider order: Pixabay → Openverse (per-user registration) → NASA; Pexels only for users with a key; Unsplash parked                      | Yes                                                                     |
| D10 | Designer work order (Q-L5): backdrops, lockup, end card, kinetic moves, visual transitions                                                 | Backdrops and lockup first                                              |
| D11 | Local voice (Q-L8): agent-side OS voice into `voiceoverPath`, or a bundled model                                                           | Agent-side first; no bundled model until parity and licence are checked |
| D12 | True-peak wording: document "≤ −1 dBTP, targeted at −2"                                                                                    | Yes                                                                     |
| D13 | Supply the Skydive brief so section 12 can be completed                                                                                    | Needed                                                                  |
