# Style catalogue: OrionEdits research and our own line-up

Research note for the Phase 2 lead. It feeds two things: agent workstreams for the missing engine
features (section 4) and the motion designer's brief (section 3). It does not change the plan of
record; `docs/brief.md` still names the nine styles by the OrionEdits names. The lead's decisions on
naming and the open questions are in section 5.

- Sources: the public OrionEdits docs (`orionedits.com/docs`, the nine skill pages, the clone
  guide), the home page and the per-style marketing pages (`orionedits.com/<style>/`). Read on
  2026-12-07 in Chrome. No sign-up, no log-in, no forms.
- Descriptions below are our own words, from their text and from watching the example frames.
- Screenshots (kept out of git, for review only):
  `/private/tmp/claude-501/-Users-rishabh23g-Desktop-thesparselabs-reelsmith/579e1c9a-d9f5-4739-a10a-1a6dd1fe836e/scratchpad/orionedits-screenshots/`
  (12 files: one per skill where a frame loaded, plus the clone guide and home page).
- "On main" means `origin/main` at `478f5df`.

## 1. What OrionEdits ships

### Product shape

- An MCP server (about 320 MB) plus nine "skills", each a slash command (`/orionedits-<name>`). A
  clip with no style named gets Layercut. Works in Claude Code, Claude Desktop, Codex, OpenCode and
  Antigravity, on macOS and Windows.
- Every skill builds the same five layers: **cut** (dead air, fillers, retakes), **type**, **motion
  graphics**, **sound** (SFX on events, a music bed under the voice) and **camera** (zooms and
  shakes).
- The flow per skill is the same: the agent asks at most one question (usually "cut pauses and
  retakes first?"), proposes the key words or scenes as a table and waits for changes, cuts the
  speaker out, builds the edit, then looks at stills of its own work (text on the face, text on
  text, outside the safe area) and fixes them before export. Changes are asked for in plain words on
  the same project.
- Every skill has colour variants (Billboard has about eight) and claims "any colour, font, word or
  size" on request.
- The home page also shows a desktop timeline (captions, graphics, video and music tracks) where the
  agent places the user's own b-roll on named moments, adds labels and a name tag, and puts music
  under the voice.
- Note on the names the user gave: "wax collage" is **Vox Collage**, "clips explainer" is
  **Explainer**. There is a ninth skill the user did not name: **Eclipse**.

### The nine skills and the clone feature

Layer key: **C** cuts, **Cap** captions, **MG** motion graphics, **S** sound, **Cam** camera.
"Behind" means text or graphics sit between the speaker and the wall (person mask).

#### Billboard

- **Look:** one huge word per phrase behind the speaker's head, in a bright translucent colour (neon
  lemon by default; gold, red, lime, blue, sage, orange) so the room shows through the letters. It
  flies in from the side and blinks while the word is said. Smaller lines in a thin type slide in
  word by word; one key word is set in outline in front of the speaker, at chest or waist height.
  Optional opening: a quick zoom-out with the user's own photos behind the head.
- **Extras:** glass checklist rows ticked or crossed out as they are said; a white glass chat
  message with an avatar and a reply pill for the call to action; for podcasts, a phone mock-up
  whose avatar is the speaker's head, with reply bubbles popping in.
- **Layers:** C (keeps whole phrases, picks the best ~10 s), Cap (thin slide-in lines, not classic
  captions), MG, S, Cam (camera locked on the head, shake after key words, whip cuts between
  phrases). Phrases are sped up slightly with pitch kept.
- **Behind:** yes, the core of the look.
- **Inputs:** a raw talking-head clip; two framings (podcast at a mic, or full-figure realtor in a
  house); optional three photos for the opening.
- **Control:** asks podcast or real estate, which 10 seconds, the photos and the colour; then
  proposes a table of one big word per phrase (with what goes behind and in front) and waits.
- Screenshot: `01-billboard-docs-before-after.jpg`.

#### Layercut (their default)

- **Look:** a big silver word behind the head on each thought. Captions are a small line on top with
  the key word large in serif italic, kept off the face. Glass plates, notification cards and a
  search bar that types, placed next to the head on their words.
- **Extras:** charts, radar, a turning globe and glowing waves in the room behind the speaker;
  full-screen scenes between talking parts (dashboards, step lists, a 3D fly-over of a page built
  from the clip's own frames); numbers that roll up, titles that land on the beat, options struck
  through one by one.
- **Layers:** C, Cap, MG, S (SFX and music), Cam.
- **Behind:** yes (words and graphics).
- **Inputs:** a raw talking-head clip, any length; podcast clips work.
- **Control:** silver by default, gold or blue or a brand colour on request.
- Screenshot: `02-layercut-docs-before-after.jpg`.

#### Spiral

- **Look:** a glossy violet glass ribbon wraps around behind the speaker. A cream card with a title
  and rows that light up as they are said sits behind the head; small glass tiles pop on key words.
  A white headline with one italic accent word.
- **Extras:** short abstract scenes with no person (violet gradient, orbs, cards joined by a beam of
  light); a search bar typing the next words letter by letter in time with the voice; a big cream
  button clicked by a cursor with rings rippling out.
- **Layers:** C, Cap, MG, S, Cam.
- **Behind:** yes (ribbon and cards).
- **Inputs:** a raw talking-head clip. Colour can be the user's own (blue, lime shown).
- Screenshot: `03-spiral-examples-violet-lime.png`.

#### Vox Collage (no footage)

- **Look:** a paper cut-out documentary. A paper city builds itself (skyline, street, clouds, plane,
  car) with the story's main object rising in the middle; vintage maps with the camera flying along
  a dashed arc, pins dropping, a train along a route; cut-out charts growing on a ruler while
  numbers count, a winner circled, a price line, a filling ring, a grid of people; calendar pages
  flying off; a newspaper landing, a camera flash, a stamp. The light turns to dusk for the twist
  and ends at dawn on a timeline. Big serif title word per scene.
- **Layers:** no camera footage. MG and S (SFX on every scene event), virtual camera moves, captions
  as scene titles. Optional user voice-over; each scene then starts on its line.
- **Inputs:** a topic or a script. Pictures it lacks are made by the user's own image model (they
  name Gemini) or from prompts it hands the user.
- **Control:** splits the story into 8–12 facts, one scene and one big word each, shows the table
  and stills of every scene, renders on approval. Renders vertical, then horizontal from the same
  script.
- Screenshots: `04-vox-collage-docs.jpg`, `05-vox-collage-after-map-scene.png` (a big serif place
  name over a vintage street map with a pin and a route line).

#### Eclipse

- **Look:** huge solid cobalt words slam in behind the head with a camera shake, then drift sideways
  like a marquee until the next. Captions two or three words at a time on a dark plate, each word
  popping on its beat. One or two words per phrase in serif italic on a cobalt block that wipes in.
  Small dark sticker chips with a blue icon pop at the top on their words.
- **Layers:** C, Cap, MG, S, Cam (constant slow push-in and sway, punch-in on every key word).
- **Behind:** yes.
- **Inputs:** a vertical talking-head clip with room above the head; podcast or multi-speaker
  interview; for long clips, which 10 seconds.
- Screenshot: `06-eclipse-after-frame.png` (the frame caught between graphics).

#### Explainer

- **Look:** a warm cream paper board. The user's footage and stills sit in rounded cards, tilted
  like photos on a desk. Big type slides up word by word as it is spoken, with one or two coral
  italic words per line. Hand-drawn marks (circle, underline, arrow, sketch line) draw on as the
  word is said; a highlighter swipes across the key word.
- **Layers:** C, Cap (the big type is the caption), MG, S, Cam (the camera glides between parts of
  one tall board instead of cutting).
- **Behind:** no; the speaker lives inside cards.
- **Inputs:** a talking clip, or only a voice-over or script; footage optional; screenshots and own
  images make the best cards; interview clips sit side by side, each next to its words.
- **Control:** square (1:1) by default, 9:16 on request.
- Screenshot: `07-explainer-after-paper-card.png` (a tilted footage card on cream paper).

#### Wine

- **Look:** the room is replaced by a wine-red seamless studio with a velvet grade, a light wrap and
  a thin wine rim light on the speaker. A frosted phone card behind the speaker holds the hook word.
  A red trend line falls, or climbs in gold on growth words. A gold orb assembles the line, sets the
  key word in script and fans out up to six glass cards with other strong words. The punch word
  lands huge above the head near the end; a big word is never reused.
- **Captions:** white karaoke captions where the spoken word turns peach, one key word per line in
  gold script, a gold keyword pill about every 3 seconds.
- **Layers:** C, Cap, MG, S, Cam; background replacement and grade.
- **Behind:** yes (phone card), plus background replacement.
- **Inputs:** one person on camera, vertical or horizontal, any length, room above the head; not for
  screen recordings.
- Screenshot: `08-wine-after-phone-card.png`.

#### Aurora

- **Look:** a big word between speaker and wall on every thought, in warm cream and gold. Captions
  in a dark pill with one gold keyword per phrase lighting up as it is said. Pull quotes: the
  strongest line set large over a blurred, dimmed copy of the shot.
- **Extras:** a landing-page scene (hero line, timeline, cards) where the camera dives into a card
  that plays the user's footage; a gauge, rings and a glowing globe behind the speaker; short title
  scenes on an amber glow joined by gold wipes.
- **Layers:** C, Cap, MG, S, Cam.
- **Behind:** yes.
- Screenshot: `09-aurora-after-cards-karaoke.png` (a two-card "A → B" flow above the head, a gold
  rim on the speaker, an uppercase caption with the keyword in gold).

#### Retro

- **Look:** a 1980s poster collage, a new scene every 1–3 seconds. Tall condensed headlines in red
  or cream with a 3D drop shadow and print grain. Printed backdrops: stripes, checks, sunbursts,
  paper and felt in deep colours (maroon, navy, charcoal, forest with red, royal blue, mustard,
  kelly green, cream; no neon, no purple). Cream subtitles with a dark outline, stamps slammed down,
  flip counters.
- **Layers:** MG (parallax on every layer), Cam (slow push-in, shake on impact words), a transition
  into every scene, S (SFX on every cut, music bed), grade (warm, deep blacks, glow, moving grain,
  16 fps film cadence).
- **Behind:** faceless by default; in speaker mode the speaker is cut out and stands in front of
  each poster.
- **Inputs:** a clip or only a voice-over; plans a storyboard first.
- Screenshot: `10-retro-after-poster-sunburst.png` (the speaker cut out in front of a red and cream
  sunburst, a condensed headline with a deep shadow).

#### Clone your influencer

- **Input:** an Instagram profile, a YouTube channel, reel links or local files; 3 latest reels by
  default, up to 5. For Instagram it opens Instagram's own sign-in once. About a minute per reel.
- **What it learns:** every cut to the frame, every caption measured, one frame per shot; the agent
  then writes the style down (pace, framing, captions, text cards, motion, colour, sound) and saves
  it by name. "Captions in the cloned style" copies font, size, colours and position.
- **Use:** every later edit follows the active clone; clones are kept by name and switched by asking
  ("in @name's style").
- Screenshot: `11-clone-docs.jpg`.

## 2. Mapping to Reelsmith on main

What we have today: designer styles with slots (`anchored-text` binder only; `card-lines` is
planned), per-style `captions.json` (font, size, colour, `highlightColor`, `emphasisColor`, stroke,
position, uppercase), a 36-family OFL font library, 8 viz templates (stat counter, comparison bars,
line reveal, progress ring, before/after, steps list, timeline, map highlight) with `full-screen`,
`lower-plate` and `behind-speaker` layouts, person masks (Apple Vision and ONNX), face track, camera
`punch-in` and `zoom` with `target: 'face'`, LUT grades (2 bundled), SFX (4 bundled: whoosh, click,
pop, ding), music ducking in the schema (no bundled tracks), the 5 canvases, `look` stills,
`revise`/`undo`/`redo` with 22 edit commands, clone on local reels (cut pace, caption position and
case, tempo). Story mode (P2-10) and caption/visual collision avoidance (P2-11) are in progress, not
on main. The effect registry exists but ships no effects.

Legend: **Have** = works on main today. **Style** = the engine can do it; it needs a designer
template or asset. **Missing** = needs engine work (feature ids refer to section 4).

| OrionEdits feature                                           | Status  | Notes / feature id                                                    |
| ------------------------------------------------------------ | ------- | --------------------------------------------------------------------- |
| Cut dead air, fillers, retakes                               | Have    | analyze suggested cuts                                                |
| Word anchoring, captions timed to words                      | Have    | whisper word timings, anchors                                         |
| Big word behind the speaker, one per phrase                  | Style   | `anchored-text` + mask pass; S1 Billboard v0 is this                  |
| Translucent or outlined big word                             | Style   | Lottie opacity and stroke; check blend modes in Skottie               |
| Key word in front of the speaker                             | Style   | graphics pass draws after the cut-out                                 |
| Several lines or rows lighting up as said                    | Missing | F3 list binder (`card-lines`)                                         |
| Karaoke highlight of the spoken word                         | Have    | `highlightColor`                                                      |
| Accent word in a different font (serif italic, script)       | Missing | F2 caption emphasis font                                              |
| Captions on a dark plate or pill, per-word pop               | Missing | F2 caption plate and word animation                                   |
| Glass / frosted cards, glow, light wrap, rim light, grain    | Missing | F1 effects (registry empty)                                           |
| Charts, counters, rings, step lists, maps, timelines         | Have    | 8 viz templates, `behind-speaker` layout                              |
| Radar, globe, people grid, pie, bar race, name tag           | Missing | F12 viz templates                                                     |
| Notification, search bar, chat card, button click, stamps    | Style   | Lottie scenes with text slots; typing needs F15                       |
| Avatar or user photos in a card                              | Missing | F4 image slots                                                        |
| Speaker's live footage inside a card or phone                | Missing | F5 footage in a slot                                                  |
| Full-screen scenes between talking parts                     | Missing | F6 scene inserts (audio continues, footage hidden)                    |
| Whip cuts, wipes, gold wipes between scenes                  | Missing | F7 transitions                                                        |
| Punch-in on key words, zoom on face                          | Have    | camera `punch-in` / `zoom`, `target: 'face'`                          |
| Head-locked camera, slow drift and sway, shake on a word     | Missing | F8 camera kinds (designed curves, never random)                       |
| Zoom-out opening                                             | Missing | F8 (zoom only eases in today)                                         |
| Room replaced by a studio backdrop                           | Missing | F9 background replacement (masks exist)                               |
| Speaker cut out in front of a poster scene                   | Missing | F9 + F6                                                               |
| LUT grade                                                    | Have    | 2 LUTs; style LUTs are assets                                         |
| Grade change over time (dusk, dawn), blur and dim for quotes | Missing | F13 per-range grade and footage blur                                  |
| SFX on events                                                | Have    | 4 sounds; more are CC0 assets                                         |
| Music bed under the voice                                    | Style   | schema and ducking exist; no CC0 tracks bundled (F11)                 |
| Titles landing on the beat                                   | Missing | F11 beat grid                                                         |
| Phrases sped up with pitch kept                              | Missing | F14 speed ramp                                                        |
| Hand-drawn marks and highlighter on the spoken word          | Missing | F10 overlays anchored to caption word boxes (viz has trim paths)      |
| Camera gliding over a tall board, flying along a map route   | Missing | F16 virtual board camera                                              |
| 3D fly-over of a page of the clip's frames                   | Missing | F20 (low value, defer)                                                |
| Several speakers side by side, interview clips               | Missing | F17 multi-source and speakers                                         |
| User's b-roll placed on named moments                        | Missing | F18 b-roll overlays                                                   |
| No-footage story from a topic or script                      | Missing | P2-10 in progress (fixed 160 wpm, optional own voice-over)            |
| Images for story scenes                                      | Missing | F4; generation stays on the user's side (their agent or their files)  |
| Same story in 9:16 and 16:9                                  | Have    | 5 canvases                                                            |
| 16 fps film cadence                                          | Missing | F1 effect (frame hold), output keeps the source frame rate            |
| Self-check of stills before export                           | Have    | `look`; collisions in P2-11                                           |
| Edits in plain words, undo                                   | Have    | `revise`, `undo`, `redo`                                              |
| One slash command per style                                  | Missing | F19 MCP prompts per style                                             |
| Clone: cut pace, caption position and case, tempo            | Have    | `learnStyle` on local reels                                           |
| Clone: caption font, size, colours copied exactly            | Missing | F21 clone caption look → `captions.json`                              |
| Clone: colour look, framing, text cards                      | Missing | F21                                                                   |
| Clone from a profile URL (download, Instagram sign-in)       | No      | by design: local files only (`URL_NOT_SUPPORTED`); see open questions |
| Real timeline editor                                         | Missing | Phase 3 `apps/desktop`                                                |

Per skill, in short:

| Their skill | Have today                                    | Biggest gaps                                         |
| ----------- | --------------------------------------------- | ---------------------------------------------------- |
| Billboard   | big word behind, punch-ins, colours via slots | F3 lines, F8 head-lock and shake, F7 whip, F14 speed |
| Layercut    | big word behind, charts behind, counters      | F2 emphasis font, F6 scenes, F1 glass, F12 globe     |
| Spiral      | cards behind via Lottie                       | F1 glass, F3 rows, F6 scenes, F15 typing             |
| Vox Collage | maps, charts, counters, timeline, canvases    | P2-10, F4 images, F16 board camera, F13 dusk         |
| Eclipse     | big word behind, punch-ins                    | F2 plate and pop, F8 drift and shake, icons          |
| Explainer   | 1:1 canvas, trim paths in viz                 | F5 footage in cards, F10 marks on words, F16         |
| Wine        | line reveal, LUT, highlight captions          | F9 background, F1 glass and rim, F2 script accent    |
| Aurora      | big word behind, ring, highlight captions     | F2 pill, F13 blur and dim, F5, F7                    |
| Retro       | LUT (warm), SFX                               | F6 scenes, F9 cut-out, F1 grain and cadence, F7      |

## 3. Our style catalogue (proposal)

Sixteen styles. Each name says what the finished reel looks like or is for, so a user can pick by
name alone; the id is the `styles/<id>/` folder and the `/reelsmith-<id>` command. Original names
and our own design direction; where a style covers the same need as an OrionEdits skill the table
says so, but the look is deliberately different. Every style: designed at 1080×1920, adapts to all 5
canvases by its safe box, colours as `color:<token>` slots, fonts from the bundled library, captions
from its `captions.json`. Motion rules are for the designer; the agent only fills slots.

Priority: **P0** first wave (proves the engine, needs little new engine work), **P1** second wave
(needs one or two features from section 4), **P2** later.

### Overview

| #   | Name      | Id (folder, `/reelsmith-<id>`) | Pitch                                                   | Covers their         | Behind | Priority |
| --- | --------- | ------------------------------ | ------------------------------------------------------- | -------------------- | ------ | -------- |
| 1   | Mural     | `mural`                        | One carved word stands behind you on every idea         | Billboard, Eclipse   | yes    | P0       |
| 2   | Punch     | `punch`                        | Word-by-word kinetic captions that hit on every stress  | (captions-first)     | no     | P0       |
| 3   | Golden    | `golden`                       | Editorial serif, warm light, pull quotes                | Aurora, Layercut     | yes    | P0       |
| 4   | Countdown | `countdown`                    | Numbered listicle with a progress rail                  | (new)                | opt.   | P0       |
| 5   | Quote     | `quote`                        | One line, set like a book cover, over a softened shot   | (new: quotes)        | opt.   | P1       |
| 6   | Glass     | `glass`                        | Frosted glass panels and a light ribbon behind you      | Spiral               | yes    | P1       |
| 7   | Studio    | `studio`                       | Your room swapped for a coloured studio sweep           | Wine                 | yes    | P1       |
| 8   | Notebook  | `notebook`                     | Notebook board: footage cards, ink marks on your words  | Explainer            | no     | P1       |
| 9   | Docu      | `docu`                         | Two-ink risograph story film, no camera needed          | Vox Collage          | n/a    | P1       |
| 10  | Newsroom  | `newsroom`                     | News desk: headline, source, ticker, map                | (new: news)          | opt.   | P1       |
| 11  | Podcast   | `podcast`                      | Podcast clips: active speaker, names, waveform          | (new: podcasts)      | no     | P1       |
| 12  | Desi      | `desi`                         | Hinglish and regional: bilingual captions, festive type | (new: regional)      | opt.   | P1       |
| 13  | Poster    | `poster`                       | One printed poster per phrase, you cut out in front     | Retro                | front  | P2       |
| 14  | Tutorial  | `tutorial`                     | Tutorials: screen, face bubble, step badges, key caps   | (new: tutorials)     | no     | P2       |
| 15  | Showcase  | `showcase`                     | Product demos: callouts with leader lines, specs, price | (new: product demos) | opt.   | P2       |
| 16  | Glow-Up   | `glow-up`                      | Before/after transformations with a wipe reveal         | (new: before/after)  | opt.   | P2       |

The brief's nine must include text behind the speaker (1, 3, 6, 7, 13) and a no-footage story mode
(9). A nine-style first release could be 1–9 plus 13 swapped for 4 if Retro-type parity matters more
than listicles.

### Style specs for the designer

#### 1. Mural (P0)

- **Pitch:** one carved word stands behind you on every idea.
- **Type:** Anton or Bebas Neue for the big word, all caps, tight tracking (−2%), fills 80–95% of
  the safe width; Inter Medium for small lead-in lines.
- **Colour tokens:** `accent` (default signal orange `#ff5a1f`; variants bone `#efe9dc`, cobalt
  `#2d5bff`, acid `#d4ff3a`), `ink` `#0d0d0d`, `paper` `#f5f2ea`. Alternate solid and outline-only
  big words so consecutive ideas read differently.
- **Motion rules:** the word rises from below the shoulders (masked reveal, 220 ms ease-out), holds
  dead still while spoken, then sinks 140 ms. No fly-ins from the side, no blinking. One designed
  hit (a 2-frame scale bump, not a shake) on the stressed syllable. A lead-in line fades up above it
  one word at a time.
- **Slots:** `featured[]` (anchored word, `slot:hero`), `leadin[]` (anchored short line),
  `color:accent`, `color:outline`.
- **Canvases:** all 5; on 16:9 the word sits left or right of the face, not centred.
- **Engine needs:** have today (anchored-text, masks, punch-ins). Better with F8 (head-lock).
- **Note:** this is the natural shape of S1 Billboard v0 if the lead wants the Phase 1 style under
  an original name.

#### 2. Punch (P0)

- **Pitch:** word-by-word kinetic captions that hit on every stressed word; works with no mask, so
  it is the safest style on every OS.
- **Type:** Montserrat ExtraBold or League Spartan, 2–3 words per page, centred at 62% height;
  stressed word swaps to `accent` and scales 112%.
- **Colour tokens:** `text` `#ffffff`, `accent` `#ffd60a`, `plate` `#000000b3`, `stroke` `#000000`.
- **Motion rules:** each word pops in on its start (80 ms overshoot to 104%, settle), no bounce on
  unstressed words; page changes are cuts, not fades. Emoji from Noto Emoji only on agent request.
- **Slots:** captions only (`captions.json`), `emphasis[]` (anchored words), `color:accent`.
- **Canvases:** all 5.
- **Engine needs:** F2 (plate, per-word pop, emphasis scale). Without F2 it ships as plain highlight
  captions.

#### 3. Golden (P0)

- **Pitch:** editorial and warm: a serif word behind you on each thought, karaoke captions and pull
  quotes.
- **Type:** Instrument Serif italic for the big word and accents; DM Sans for captions.
- **Colour tokens:** `accent` warm gold `#e8b45a`, `glow` `#ffcf8a66`, `text` `#fbf6ee`, `shade`
  `#120d08cc`. Variants: rose `#e89a8a`, sage `#a8c3a0`.
- **Motion rules:** big word fades and drifts down 24 px over 400 ms with a soft glow bloom; pull
  quote scenes cross-dissolve 300 ms; nothing moves faster than 200 ms.
- **Slots:** `featured[]`, `quote[]` (anchored line, full-screen), `color:accent`, `color:glow`; viz
  templates themed (ring, stat counter, timeline).
- **Canvases:** all 5.
- **Engine needs:** have for the big word and viz; F13 (blur and dim) for pull quotes, F1 (glow).

#### 4. Countdown (P0)

- **Pitch:** numbered listicles ("5 tools that…"): a big numeral per item and a progress rail.
- **Type:** Archivo Black numerals (huge, 40% of height), Plus Jakarta Sans item titles.
- **Colour tokens:** `accent` `#00d18f`, `rail` `#ffffff40`, `text` `#ffffff`, `card` `#0f1115e6`.
- **Motion rules:** numeral slides up behind the speaker as the item starts; the side rail fills one
  segment per item; item title types on in 3 beats; a `pop` SFX on each new item.
- **Slots:** `items[]` (anchored range, `number`, `title`, optional `subtitle`), `color:accent`.
  Steps-list viz for the recap at the end.
- **Canvases:** all 5 (rail moves to the bottom on 16:9 and 4:3).
- **Engine needs:** have (anchored text, steps list, SFX). F3 makes item cards richer.

#### 5. Quote (P1)

- **Pitch:** one line from the clip, set like a book cover over a softened shot; made for quotes,
  wisdom clips and audiograms.
- **Type:** Playfair Display for the quote, Lora small caps for attribution.
- **Colour tokens:** `text` `#f7f3ea`, `accent` `#c9a86a`, `veil` `#0b0b0bb3`.
- **Motion rules:** the footage blurs and dims over 500 ms, the quote reveals line by line on the
  spoken words, attribution last; one slow 3% zoom across the whole quote.
- **Slots:** `quote` (anchored range), `attribution`, `color:accent`.
- **Canvases:** all 5.
- **Engine needs:** F13 (blur and dim per range), F8 (slow zoom is available as `zoom`).

#### 6. Glass (P1)

- **Pitch:** frosted glass panels and a soft light ribbon float behind you; calm, premium, techy.
- **Type:** Outfit SemiBold headlines, Space Grotesk for card rows.
- **Colour tokens:** `tint` `#9fd8ff`, `glass` `#ffffff26`, `edge` `#ffffff66`, `text` `#0b1320`,
  `accent` `#4de1c1`. Variants: dusk `#ff9fb2`, mint `#9fffd0`. Deliberately not violet.
- **Motion rules:** panels slide 40 px and unblur into place; card rows light one by one on their
  words; the ribbon is a slow looping shape (8 s loop) behind the speaker, never fast.
- **Slots:** `card` (title + `rows[]`, each anchored), `tiles[]` (anchored word + icon id),
  `color:tint`, `color:accent`.
- **Canvases:** all 5.
- **Engine needs:** F1 (backdrop blur), F3 (rows), icon set (F12 assets).

#### 7. Studio (P1)

- **Pitch:** your room is replaced by a coloured studio sweep; clean product-shoot look for any
  bedroom recording.
- **Type:** Poppins Bold for hook words, Pacifico for one script accent per minute at most.
- **Colour tokens:** `sweep` (default deep teal `#0e4d4f`; variants terracotta `#a4472c`, ink blue
  `#1b2a4a`), `rim` `#ffffffaa`, `text` `#ffffff`, `accent` `#ffcf5c`.
- **Motion rules:** sweep has a gentle floor shadow under the speaker; hook card rises behind the
  head; closing punch word lands above the head once; no reuse of big words (agent rule, plan
  check).
- **Slots:** `hook`, `cards[]` (up to 4 anchored words), `closer`, `color:sweep`, `color:accent`.
- **Canvases:** all 5.
- **Engine needs:** F9 (background replacement with light wrap), F1 (rim light), F3.

#### 8. Notebook (P1)

- **Pitch:** a notebook board: your footage in cards, ink marks drawn on the words you say.
- **Type:** DM Serif Display for big words, Caveat for handwritten notes, Inter for body.
- **Colour tokens:** `paper` `#f4efe4` (CC0 paper texture), `ink` `#1d1a16`, `marker` `#ff6b4a`,
  `highlight` `#ffe36e99`.
- **Motion rules:** marks draw on with trim paths in 300–500 ms, slightly uneven stroke; cards sit
  at ±3° and settle with a 2% overshoot; camera glides between board sections, no hard cuts.
- **Slots:** `cards[]` (footage range or image id), `marks[]` (anchored word + kind:
  circle/underline/arrow/highlight), `notes[]`, `color:marker`.
- **Canvases:** 1:1 default, all 5.
- **Engine needs:** F5 (footage in cards), F10 (marks on caption word boxes), F16 (board camera), F4
  (images).

#### 9. Docu (P1, story mode)

- **Pitch:** a two-ink risograph story film from a topic or script; no camera needed.
- **Type:** Space Grotesk Bold headlines, Space Mono captions and labels.
- **Colour tokens:** two inks per film from a fixed set: `ink1` fluorescent pink `#ff48b0`, `ink2`
  teal `#00838a`; alternates: yellow `#ffe800` + blue `#0078bf`. `paper` `#f2ede4`. Halftone and
  misregistration (2 px offset) as part of the look.
- **Motion rules:** scenes are 3–5 s; elements stamp in with a 1-frame misregistration jitter that
  is designed and fixed, not random; maps and charts use our viz templates themed in two inks; a
  page-turn transition between chapters.
- **Slots:** `scenes[]` (title word, scene kind: map / chart / object / timeline / quote, data),
  `color:ink1`, `color:ink2`.
- **Canvases:** all 5 (render 9:16 and 16:9 from one plan).
- **Engine needs:** P2-10 story mode, F6 (scene sequencing), F4 (images), F12 (pie, people grid).

#### 10. Newsroom (P1)

- **Pitch:** news-desk reels: a headline card with source, a ticker, a date stamp and maps.
- **Type:** Oswald for headlines, Roboto for ticker and source.
- **Colour tokens:** `alert` `#e10600`, `desk` `#101418`, `text` `#ffffff`, `muted` `#9aa3ad`.
- **Motion rules:** headline bar wipes in left to right 250 ms; ticker crawls at a fixed speed;
  "breaking" tag pulses twice and stops; map highlight for places.
- **Slots:** `headline` (anchored), `source`, `ticker[]`, `date`, `color:alert`.
- **Canvases:** all 5.
- **Engine needs:** F12 (quote/headline card, lower third), map highlight (have).

#### 11. Podcast (P1)

- **Pitch:** podcast clips done right: the active speaker framed, names, a live waveform, chapter
  titles.
- **Type:** Manrope Bold names, Work Sans captions.
- **Colour tokens:** `brand` `#7c5cff` (podcast brand colour slot), `text` `#ffffff`, `bar`
  `#00000099`.
- **Motion rules:** split screen when both talk, cut to the speaker when one talks; name tag on
  first appearance only; waveform follows the audio level.
- **Slots:** `speakers[]` (name, role), `chapter[]` (anchored title), `color:brand`.
- **Canvases:** 9:16 and 1:1 first.
- **Engine needs:** F17 (multi-speaker, active-speaker reframe), F12 (name tag), waveform (F12).

#### 12. Desi (P1)

- **Pitch:** Hinglish and regional reels: bilingual captions, bold festive type, stickers.
- **Type:** Baloo 2 and Mukta for Devanagari and Latin; Lilita One for hooks.
- **Colour tokens:** `marigold` `#ffb000`, `rani` `#e4007c`, `leaf` `#0f9d58`, `text` `#ffffff`.
- **Motion rules:** captions show the spoken script on top and the Latin transliteration or
  translation below; stickers (Noto Emoji) pop on anchored words; one hook word stamps in.
- **Slots:** captions (two lines), `hook`, `stickers[]`, `color:*`.
- **Canvases:** all 5.
- **Engine needs:** F2 plus bilingual caption lines (F2b); the agent writes transliterations. Owner
  check of Hindi shaping is still open in Phase 1.

#### 13. Poster (P2)

- **Pitch:** a new printed poster for every phrase, with you cut out in front of it.
- **Type:** League Spartan and Bebas Neue stacked, with a hard offset shadow; Lora for subtitles.
- **Colour tokens:** two-colour print: `ink` `#1e2b5a`, `paper` `#efe3c8`, `spot` `#d9472b`.
  Patterns from CC0 textures (halftone, rays, grid).
- **Motion rules:** scenes 1.5–3 s; parallax in three planes; cut into each scene with a short ink
  wipe; designed hit on impact words.
- **Slots:** `posters[]` (anchored phrase, headline, pattern id), `color:*`.
- **Canvases:** all 5.
- **Engine needs:** F6, F9, F7, F1 (grain, cadence).

#### 14. Tutorial (P2)

- **Pitch:** tutorials and app walkthroughs: screen recording, face bubble, step badges, key caps.
- **Type:** Inter for UI labels, JetBrains Mono for key caps and code.
- **Colour tokens:** `accent` `#2f80ff`, `cap` `#f2f4f7`, `text` `#101828`.
- **Motion rules:** zoom to the agent-given region on each step; step badge counts up; key caps
  press down on their words.
- **Slots:** `steps[]` (anchored, title, zoom box), `keys[]`, `color:accent`.
- **Engine needs:** F17 (second source: screen + face), F5 (face bubble), camera `zoom` with a box
  target (have as point target).

#### 15. Showcase (P2)

- **Pitch:** product demos: callouts with leader lines, spec chips, a price tag.
- **Type:** Plus Jakarta Sans; Space Mono for specs.
- **Colour tokens:** `accent` brand slot, `line` `#ffffff`, `chip` `#000000b3`.
- **Motion rules:** leader lines draw from a point to a label (trim path); price tag swings in once.
- **Slots:** `callouts[]` (anchored, point x/y, label), `price`, `specs[]`.
- **Engine needs:** viz trim paths (have), F12 (callout template), F18 (product b-roll).

#### 16. Glow-Up (P2)

- **Pitch:** before/after transformations (fitness, renovation, design) with a wipe reveal.
- **Type:** Rubik Bold labels.
- **Colour tokens:** `before` `#9aa3ad`, `after` `#00d18f`.
- **Motion rules:** split wipe on the reveal word, labels flip from "before" to "after".
- **Slots:** `reveal` (anchored), `labels`, `media` (two clips or images).
- **Engine needs:** before/after viz (have, values or images), F4, F18.

## 4. Missing engine features, ranked

Ranked by value (how many styles and parity gaps it unlocks) against effort (S under a week of agent
time, M one workstream, L several). Packages follow the CLAUDE.md layout; anything that adds or
changes a plan field needs the lead (`packages/schema`), and new MCP tools wait for the lead's
go-ahead.

| #   | Feature                                                                                                                                               | Package(s)                             | Value    | Effort | Unlocks                                               |
| --- | ----------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------- | -------- | ------ | ----------------------------------------------------- |
| F1  | First SkSL effects: backdrop blur (glass), glow, rim light, light wrap, grain, frame-cadence hold                                                     | render (`effects/`)                    | High     | M      | Glass, Studio, Golden, Poster; 6 of 9 parity skills   |
| F2  | Caption look v2: plate/pill, emphasis font and scale, per-word pop; F2b two-line bilingual                                                            | render (`captions.json`)               | High     | S–M    | Punch, Desi, Golden; Eclipse, Wine, Aurora parity     |
| F3  | List binder (`card-lines`): rows or cards that light up on their words                                                                                | render (binders)                       | High     | M      | Countdown, Glass, Studio; Billboard, Spiral, Wine     |
| F19 | One MCP prompt per style (`/reelsmith-<style>`) with its planning guide                                                                               | mcp (lead go-ahead)                    | High     | S      | the one-command UX for every style                    |
| F6  | Scene inserts: a designer scene replaces the footage for a word range, audio continues                                                                | schema (lead), render                  | High     | M      | Docu, Poster, Golden; Layercut, Spiral, Aurora, Retro |
| F4  | Image slots: user photos, logos, avatars, story images from the project folder                                                                        | schema (lead), render, mcp             | High     | M      | Docu, Notebook, Glow-Up; Billboard, Vox Collage       |
| F7  | Transitions registry at cuts and scene changes: whip, wipe, zoom blur, ink wipe                                                                       | render                                 | High     | M      | Poster, Golden, Notebook; Billboard, Retro, Aurora    |
| F9  | Background replacement from the person mask (plate, gradient, texture) with light wrap                                                                | render                                 | Med–High | M      | Studio, Poster; Wine, Retro                           |
| F8  | Camera kinds: follow (head-lock), drift/sway, designed decaying hit on a word, zoom-out                                                               | schema (lead), render                  | Med      | S–M    | Mural, Quote; Billboard, Eclipse, Retro               |
| F12 | Viz templates: quote/headline card, name tag/lower third, pie/donut, people grid, bar race, callout, waveform, radar, globe; plus an MIT/ISC icon set | viz                                    | Med      | S each | Newsroom, Podcast, Docu, Showcase, Glass              |
| F13 | Per-range look: footage blur and dim, grade keyframes (dusk to dawn)                                                                                  | render, encode                         | Med      | M      | Quote, Golden, Docu; Aurora, Vox Collage              |
| F11 | CC0 music library and a beat grid (titles land on the beat)                                                                                           | encode (assets), analyze               | Med      | S–M    | every style's music bed                               |
| F10 | Overlays anchored to caption word boxes (circle, underline, highlighter on the said word)                                                             | render, viz                            | Med      | M      | Notebook; Explainer                                   |
| F5  | Live footage inside a slot (card, phone, bubble)                                                                                                      | render                                 | Med      | L      | Notebook, Tutorial; Explainer, Aurora, Billboard      |
| F14 | Speed ramp: speed up a range with pitch kept                                                                                                          | schema (lead), encode, render timeline | Med      | M      | Billboard parity                                      |
| F17 | Multiple sources and speakers: diarization, active-speaker reframe, screen + face                                                                     | schema (lead), analyze, render, encode | Med–High | L      | Podcast, Tutorial; Explainer, Eclipse interviews      |
| F18 | B-roll overlays: user clips placed on anchored moments                                                                                                | schema (lead), encode, render          | High     | L      | Showcase, Glow-Up; their home-page demo               |
| F16 | Virtual board camera: pan and zoom across a large designer canvas or along a map path                                                                 | render                                 | Med      | L      | Notebook, Docu; Explainer, Vox Collage                |
| F21 | Clone v2: caption look → `captions.json` (font class, size, colours, plate), colour look → LUT, shot framing, text-card detection                     | clone                                  | Med      | M      | clone parity ("captions exactly like theirs")         |
| F15 | Per-character text reveal timed to the voice (typing search bar); check Skottie text animators first                                                  | render                                 | Low–Med  | S      | Glass; Spiral, Layercut                               |
| F20 | 3D fly-over of a wall of the clip's own frames                                                                                                        | render                                 | Low      | L      | Layercut parity only; defer                           |

Suggested order: F2, F3, F1 and F19 first (they lift every P0 style and need no schema change), then
F6, F4 and F7 with one schema change from the lead covering scenes, image slots and transitions
together, then F9 and F8. F17 and F18 are the large ones and the biggest new value beyond parity
(podcasts, product and b-roll edits).

## 5. Decisions (lead, rishabh21g, 2026-12-07)

The lead accepted the recommendations below. They apply to Phase 2 work from now on; the brief (the
Claude Doc of record) still uses the OrionEdits names until it is re-pulled with the rename.

- **Names.** We ship under our own names: the section 3 list, picked to say what each reel looks
  like or is for (the lead left the choice to us). The OrionEdits names stay only as parity
  codenames in research and review notes. S1 "Billboard v0" lands as `styles/mural/`; the Phase 1
  gate counts a Mural short as "the Billboard short".
- **Clone from URLs.** Clone stays local files only (`URL_NOT_SUPPORTED`). Our docs tell the user to
  save the reels themselves and pass the file paths. Nothing is downloaded and nobody signs in to a
  platform for the user.
- **Story images.** The user supplies the images, or their own agent makes them and hands back file
  paths. The engine never generates or downloads images.
- **Shake.** A designer-authored, fixed hit curve keyed to a word is allowed (F8): the same plan
  always renders the same frames. Random or procedural noise shake stays banned.
- **Film cadence.** A cadence effect (for example a 16 fps frame hold) is allowed as a style effect
  (F1). The output keeps the source frame rate, and the golden checks still assert it.
- **Calm drift (2026-12-08).** A slow, constant camera drift (the Mirage look: under 0.15° and a
  fraction of a percent of scale, see `motion-library/varun-maya-mirage.md`) is allowed as a style
  effect. It must be a fixed, designer-authored curve, so the same plan renders the same frames;
  random or procedural noise stays banned, as for shake.
