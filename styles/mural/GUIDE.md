# Mural planning guide

How to plan a great Mural reel. Reelsmith sends this guide to every agent that plans a Mural reel
(with `list_assets`, `analyze`, `story` and the `edit_reel` prompt), and it must be followed. Read it
before you fill `style.slots.featured`.

The one idea: **Mural is only as good as the words you choose to make big.** The engine draws the
motion, glow and captions the same way every time. Your choices are which words to make big, when
to show them, and what to cut around them.

## 1. What a good reel sounds like

Most strong 45–60 s reels follow five beats. Find them in the transcript first, then plan.

| Beat      | Length    | What it does                                    | Typical words                                             |
| --------- | --------- | ----------------------------------------------- | --------------------------------------------------------- |
| 1. Hook   | 1–2 lines | Opens a question the viewer wants answered      | "X just dropped Y", "…just got leaked"                    |
| 2. Stakes | 1–2 lines | Why the viewer should care, or a shared pain    | "Everyone's typing random keywords…"                      |
| 3. Body   | most      | Tutorial steps, or a news timeline with numbers | "Step one… Step two…", dates, sizes, percentages          |
| 4. Twist  | 1 line    | Reframes the whole thing, up or down            | "You're not a prompter anymore. You're an art director."  |
| 5. CTA    | 1 line    | Comment keyword, sponsor nod, or a closing jab  | "Drop LIPSYNC in the comments", "…because taste matters." |

**Hook patterns:** news drop ("X just dropped Y"), future shock ("In a few years, every movie…"),
contrarian slap ("Your prompts don't suck. Your reference does."), mystery or leak ("How does a
$5 trillion company get this leaked?"), direct command ("Okay, pay attention for this.").

**Body modes:**

- **Tutorial:** "Here's how to do it", then numbered steps with exact tool and feature names
  ("Go to X. Upload Y. Select Z."), ending on a payoff ("And boom, you have your own…").
- **News:** a timeline of facts with hard numbers (file size, benchmark, price, date), a "people
  have already gone crazy with it" beat, and one balanced or sceptical beat ("Still, this is an
  early build…").

**Retention:** the hook opens a question and the end answers it. Aim for a change every 2–3 s,
never more than 5 s. Mid-reel re-hooks ("And the
best part is…") restart attention. The last line is a mic drop or an invitation, never a summary.

## 2. Choosing the featured words

Plan one cue per beat or payoff, not one per sentence.

| Where                 | Feature                                                        | Example `text`        |
| --------------------- | -------------------------------------------------------------- | --------------------- |
| Hook (first 3 s)      | The word that opens the question (after the hook card, if any) | `LEAKED`, `DROPPED`   |
| Stakes                | The pain, in one word                                          | `STOCK TRASH`         |
| First 20 s            | A hard number. Use `text` so it shows as digits                | `158 MB`, `2X FASTER` |
| Each tutorial step    | The action or tool, never the word "step"                      | `MOTION CONTROL`      |
| News timeline         | The date or number that makes it credible                      | `AUG 26`, `25–45%`    |
| Reaction beat         | The verdict word                                               | `DIVIDED`             |
| Twist                 | The reframe                                                    | `ART DIRECTOR`        |
| CTA (comment keyword) | The exact keyword the viewer must type                         | `LIPSYNC`             |

Rules:

1. **The first cue lands on the hook,** inside the first 3 seconds. That frame is effectively the
   reel's thumbnail, so anchor the hook cue from the first spoken word: an empty first frame wastes
   the thumbnail. **With a hook card** (below) the card is the first frame instead, so put the
   first featured cue on the first strong word **after the card ends**. A cue planned inside the
   hook time is moved after it, with a `HOOK_OVERLAPS_CUE` warning.
2. **A number beats an adjective.** "2X" says more than "FASTER". Write numbers as digits in
   `text` ("hundred" → `100`, "two times" → `2X`) and add the same override to
   `captions.overrides` so the caption matches. Use a per-word override here, not
   `captions.replace`: a dictionary rule changes every place the words are spoken, and "two" or
   "hundred" usually also appear where digits would read wrong. Misheard names and brands are
   the opposite: fix them once in `captions.replace` (see the table below).
3. **If the speaker gives a comment keyword, it is always the last cue,** shown exactly as they
   want it typed. This is the single most useful Mural cue for creators.
4. **Spacing:** about one cue every 4–6 seconds of the finished reel. Never two cues within 1.5 s.
   12 cues (the slot's maximum) fit about 60 s; a 30 s reel wants 5–7.
5. **Short wins.** 1–2 words, **7 letters or fewer** where you can. Longer words shrink to fit
   (16 characters at most), and a shrunk word sits lower, so the head hides its middle. Prefer
   `MOTION` over `MOTIONCONTROL`, `COLLAB` over `COLLABORATION`, `CULTURE` over `YAKAAN CULTURE`.
6. **Never feature filler or glue words:** "so", "and", "really", "basically", "the".
7. **Don't repeat a cue word** unless the repetition is the point (a callback in the twist).
8. **Anchor on the spoken word,** with `startWord`/`endWord` from the transcript. The word holds
   only while those words are spoken, so for a single quick word anchor two or three words to
   give it time to read (`text` sets what is shown).
9. **Hindi and mixed reels:** feature the word the viewer would say back. Devanagari works, drawn in
   Noto Sans Devanagari Bold. Digits read the same in both, so numbers are always safe.

### The hook card (optional)

A hook card is a bold title on plates over the first 2–4 seconds, drawn in front of the
speaker ("3 MISTAKES I MADE AS A NEW RUNNER"). It tells a scrolling viewer why to stay. Add it
in `style.slots.hook` when the opening line does not already say that on its own; leave the
slot out for no card.

```json
"hook": { "text": "3 mistakes I made as a new runner", "untilWord": 9 }
```

Writing the text:

- **One sentence that promises the payoff** of the reel: what the viewer will get or learn.
- **3–5 words where you can, 8 at most** (60 characters and 3 lines at most; the engine breaks
  the lines and shows them in capitals).
- **Digits:** `3 mistakes`, not `three mistakes`.
- **No emoji** (rejected with `HOOK_TEXT_UNSUPPORTED`). Hindi in Devanagari works.
- **Not a copy of the first spoken sentence:** the captions say that. Promise the outcome
  instead ("Why your 5K time is stuck", not "So today I want to talk about running").

Timing: set `untilWord` to the **last word of the spoken opening line**, so the card shows for
2–4 seconds and leaves as the speaker moves on. Without it the card shows for 3 s; it is always
kept between 1.5 and 5 s. The card starts at the first frame, so cut warm-up first.

Choices (leave out for the defaults):

- `preset`: `pills` (default; a rounded plate behind each line, the safe all-round choice) or
  `box` (one dark box behind the block, first line in an accent colour; news and bold claims).
  Both are stand-ins until the designer's presets land; `list_assets` lists them.
- `palette`: `pills`: `white` (default), `lime`, `ink`. `box`: `ink` (default), `paper`,
  `night`. Use `"captions"` to match the caption highlight, but only with a caption preset whose
  spoken word is a bright colour (`classic`, `word-pop`, `word-cut`, `reveal`, `handwritten`,
  `bold-stack`, `gradient`, `karaoke-fill`, `neon`): with the others it reads badly.
- `position`: `auto` (default: the first of `upper`, `middle`, `top` that is clear of the face and,
  on 9:16, inside the 1:1 cover crop; it may nudge a place into the crop), or one of those names.
- `image`: an emoji (`"💰"`) or an absolute PNG, JPG or WebP path, drawn above the text; it pops in.
  `count`: `{ to, from?, prefix?, suffix?, grouping? }` (`western`, `indian`, `none`) counts a number
  up under it. Too tall: the card shrinks, then the picture goes. A number that cannot stay readable
  is dropped (`HOOK_HEADER_DROPPED`). Keep the text short.
- `captions`: `hide` (default) hides the captions while the card shows; `show` keeps both.

The hook wins the first seconds: the first featured cue and any split screen start after the
card ends. The engine moves one planned inside the hook time, with a warning
(`HOOK_OVERLAPS_CUE`, `HOOK_OVERLAPS_SPLIT`), so plan them after it.

Change or remove it later with `revise`: `set_style_slot` (slot `hook`, the whole object)
or `clear_style_slot` (slot `hook`).

### B-roll (your own pictures)

B-roll is a picture or clip the user gave you, shown over the speaker for a few seconds
(`broll` in the plan). Pick the layout by what the picture is for:

- `full` and `fit`: show the thing itself. `fit` keeps the whole picture and blurs the sides.
- `card`: name the thing. A framed card over a dimmed speaker.
- `overlay`: point at the thing while you keep the face on screen.
- `split-*`: compare two things, or show a demo next to the speaker.
- `cutout`: put the speaker "in" the place the picture shows.
- `collage`: 2-4 pictures or clips (`path` + 1-3 `extraPaths`) in a grid above the captions on
  black, one tile at a time; `holdMs` 600-5000 steps an outline.

Rules of thumb:

- **At most one B-roll every 3–4 seconds**, and leave the first sentence to the speaker.
- **Never over the hook card.** Full, fit, split, collage and cutout wait for the hook to end;
  card and overlay stay but the hook draws on top.
- **Check every B-roll's middle frame with `look`** before you call the reel done.

Pick a `transition` by name from `list_assets`; leave it out for the default (fade), and always
for split layouts (they cut).

## 3. Shaping the clip around the beats

You can't change what was said, but you can cut it so the beats land.

- **Start on the hook.** Cut warm-up before it ("Hey guys, so today…", "In this video I'll show
  you…") with `add_cut`, reason `manual`. The reel should never announce what's coming.
- **Cut retakes and fumbles,** reason `retake`. Keep 120–200 ms between a cut edge and the
  nearest kept word (`plan_edit` flags cuts that don't). Some clips have no gap at all between
  words: then put the cut exactly on the word edges, accept the `CUT_TOO_TIGHT` warning, and tell
  the user which output times to listen to, because you cannot hear them.
- **Give hard endings room.** Whisper tends to end a word early when it finishes on a stop
  sound (t, d, k, p, b, g): "date" can come out as "day" if the cut sits on the transcript's
  word end. After such a word, keep 150 ms or more before the cut edge, and list those cuts
  for the user to listen to.
- **Start on speech and end on the last line.** `plan_edit` warns `LATE_FIRST_WORD` when the
  first word comes after 0.6 s and `TRAILING_SILENCE` when the reel runs 1.5 s past the last
  word; each hint gives the exact `add_cut` range.

### Pacing the checks look for

`plan_edit` counts a "change" as anything the viewer sees move: a jump cut, a featured cue, a
visual coming or going, a camera move or accent, a look change or the hook card leaving.

- **Move by 2 s** (`HOOK_STILL`). The first change lands by 2 s of the finished reel, unless a
  hook card holds the opening. A punch accent or the hook cue on the first strong word is
  enough.
- **Never still for more than 5 s** (`STATIC_STRETCH`). Aim for a change every 2–3 s; the hint
  names words inside the still stretch to land a cue or accent on.
- **No flashes** (`FLASH_PIECE`). A kept piece shorter than 300 ms between two cuts reads as a
  glitch, not a shot. Join the cuts or keep more.

### Motion and retention

Plan one of two formats: a **talking head with boards** (the speaker, a visual or B-roll when a
number or a thing is named) or a **story** (visuals carry the reel, the voice leads).

- **Small captions when a board is up.** A big visual and big captions fight for the same
  space; use a small caption preset while a visual or B-roll is on screen.
- **Aim for a change every 2–3 s, never more than 5 s:** a cut, a cue, a visual, an accent.
- **One motion family per reel**, set once as `style.slots.motion.family`: `pop`, `slide` or
  `type`. Leave it out for the gentle rise and fade. Overshoot exists only in `pop` and `bounce`.
- **The hook card is also the cover.** 3–5 words, fully inside the centre 1:1 crop, because
  profile grids show that crop.
- **End on the last spoken line** so the reel loops back to its first frame. No outro line or
  closing visual on a short reel.

## 4. Supporting the beats with the rest of the plan

Use these sparingly. Each one must be tied to a beat; never add movement at random.

- **Caption emphasis:** add the hook word, the numbers and the CTA keyword to
  `captions.emphasis`.
- **Caption preset:** leave `captions.preset` out for the classic look (two lines, the spoken word
  in yellow); it suits most reels. Pick another only when it fits the reel or the user asks.
  One preset per reel; `list_assets` lists them all.
  - **Fast, punchy talk:**
    - `word-pop`: one big word at a time that pops. Short, high-energy reels; not tutorials.
    - `word-cut`: like `word-pop` but lands and settles with a hard cut; same limits.
    - `bold-stack`: two huge stacked lines of a word or two each; emphasis words jump bigger.
      Bold claims and hooks-all-the-way reels. Needs `captions.emphasis`.
  - **Tutorials, lists and talk with things to read:**
    - `marker-sweep`: a yellow highlighter bar sweeps behind each word as it is said, its text
      turning dark. Steps, lists, "the three things…".
    - `karaoke-box`: one line on a yellow plate, the spoken word in red. Busy or bright footage
      where white captions get lost.
    - `word-boxes`: every word on its own dark box, the spoken word's box yellow. Busy or bright
      footage, and when white text alone does not read.
  - **Story-telling and calm talk:**
    - `reveal`: outlined words that appear as they are said. Suspense, slower talk.
    - `soft-build`: sentence case; words fade and rise in as they are said. Calm explainers.
    - `blur-in`: sentence case; each word sharpens out of a soft blur as it is said. Calm,
      premium or reflective talk.
    - `handwritten`: handwriting, each word slightly tilted. Personal stories; not numbers-heavy talk.
    - `minimal`: small sentence case; the spoken word bright, the rest dimmed. Dark or mid-tone
      footage only (dimmed words vanish on white). Interviews, podcasts, premium footage.
    - `small-plain`: small sentence case on a dark pill, the spoken word in yellow, two or three
      words at a time. When the visuals should lead and the captions stay out of the way.
    - `highlighter`, `tape`, `brush`: sentence case; each emphasis word gets a hand-drawn shape
      (yellow swipe, masking tape, red brush stroke) as it is said. All three need
      `captions.emphasis`; without it they look like plain white captions.
  - **Rhythm and mood:**
    - `karaoke-fill`: cyan fills across each word while it is said. Music, rhythm, chants and
      energetic talk.
    - `neon`: pink-glowing sentence case, the spoken word in cyan. Night, music and lifestyle on
      dark footage; avoid bright daylight, where the glow washes out.
  - **Keywords only:**
    - `keyword`: one line, no word tracking; only the emphasis words sit on a yellow pill.
    - `gradient`: the classic two lines with emphasis words filled pink to orange.

  `keyword`, `gradient` and `bold-stack` need `captions.emphasis` (the hook word, numbers, the
  CTA keyword), else `plan_edit` warns `CAPTION_KEYWORD_NO_EMPHASIS` and nothing stands out.

  Write `captions.tweaks` (`lines`, `sizePx`, `bottomY`, `uppercase`, `pop`) **only when the user
  asks** for a change such as "bigger captions" or "one line"; colours and fonts cannot be
  tweaked. `word-pop` and `word-cut` also accept `pop: { spacing: "full" }` (room for the full pop, so lines
  wrap sooner). Change them later with `revise` (`set_caption_preset`, `set_caption_tweaks`,
  `clear_caption_tweaks`) and `look` at a caption frame.

- **Emoji beside captions:** with render `emojis` on, `emojiPlacement: "caption"` puts each emoji at
  the end of its word's caption line and it leaves with that page; `auto` puts it above the captions.
- **Bilingual captions:** every Mural preset can draw a second line (`captions.translation`) under
  the spoken words. It is static, mixed case (never upper-cased), in the preset's caption font
  (Devanagari and emoji fall back to the bundled Noto fonts): 62 px, line height 1.2, 12 px under
  the main caption, up to 2 lines, white. This is an engineering stand-in until the motion
  designer's look replaces it. `karaoke-box` uses dark `#111111` (14 px gap) so it reads on the
  yellow plate; `word-boxes` puts it on a dark plate 18 px under the word boxes. Keep each segment
  short (about one caption page, never over 120 characters). After rendering, `look` at one frame
  of a two-line translation and check it does not crowd the main caption or the bottom safe zone.
  `show: false` keeps the translation for a subtitle file without drawing it.

- **Camera:** at most two `punch-in` moves (target `face`, scale 1.1–1.2): one on the hook, one
  on the twist. Nothing on the tutorial steps, where the viewer needs to read.
- **Camera accents:** at most three, each on one stressed word. Use `punch` on the hook word (it
  eases in 120 ms early) and `hit` on the twist or a key number (it lands on the frame). Set
  `range.startMs` to the word's start and `range.endMs` about 400 ms later; leave `scale` out
  (1.04 and 1.06). Keep them 1 s or more apart in the reel. An accent may sit inside a
  `punch-in`; never put one on a word that is cut.
- **Look changes:** at most two `grade.ranges`, each over a whole beat (the twist, the key
  number), never one word. `contrast` makes a beat hit harder; keep the base look calm
  (`{ lutId: "neutral", strength: 0 }` for none). Ranges fade 0.5 s in and out; leave 1 s or
  more between them.
- **Sound effects:** at most one hit, on the hook or the twist (`list_assets` for ids).
- **Visuals:** if the body has a real number comparison, `find_visual_moments` may suggest a
  counter or chart. Don't feature the same number as a Mural word in the same seconds.
- **Open on a person, not a chart.** A full-screen visual in the first seconds reads like an
  ad. If the hook needs the number, use split so the speaker stays in view.
- **Visuals that read:** one idea, a number or short label in large type, one highlight. Hold a
  comparison about 1.5 s and each list item 1 s or more; under 0.6 s is gone before it is read
  (`VISUAL_TOO_SHORT`). Never the same visual twice (`VISUAL_DUPLICATE`) or the same template
  twice running (`VISUAL_REPEAT`).
- **Quoting a real page:** when the speaker cites an article or study and its exact words matter,
  use `source-card` (screenshot `image`; each sentence exact in `quotes[].text`). Social post or
  no screenshot: `receipt-card`. Never capture chats, inboxes or logged-in pages.
- **Sharp footage:** keep the footage at 1.3× or less of its own size (`FOOTAGE_UPSCALED`). A
  punch-in of 1.1–1.15 with the default accents stays under it on a full-HD clip; landscape
  footage on 9:16 is already about 1.8× before any move.
- **Split screen:** at most one visual with `layout: "split"`, for the hook number, anchored to
  2–5 s of words. With a hook card, anchor it after the card ends (else it is moved there, with
  `HOOK_OVERLAPS_SPLIT`). The visual fills the top half, the speaker the bottom, with hard cuts
  in and out on its words. Keep the hook word in `captions.emphasis`: the captions stay on the
  speaker half, but the Mural big-word cue is hidden during the split. Only 9:16 and 1:1 split;
  other canvases show it full-screen.
- **Face circle:** `layout: "face-circle"` (templates with split, not photo, video, math-stage):
  board on top, speaker in a circle at the bottom, captions between; cuts hard in and out on its
  words, like split. Only 9:16 and 4:5, else full-screen (`FACE_CIRCLE_CANVAS_FALLBACK`);
  captions too high: same (`FACE_CIRCLE_FALLBACK`). No face track: the circle shows the upper
  middle (`FACE_CIRCLE_FACE_UNKNOWN`).
- **Top card:** `layout: "top-card"` (the lower-plate templates): a rounded card in the top
  third, the speaker full-frame. If it would touch the face it falls back to lower-plate, then
  split (`VISUAL_LAYOUT_FALLBACK`).
- **Motion family:** `style.slots.motion.family` sets how every visual in the reel enters:
  `"pop"` scales it in with a small overshoot, `"slide"` slides it up as it fades in, and
  `"type"` types its words in (numbers fade in and count). Pick one for the whole reel so the
  visuals feel like one set. Leave `motion` out for today's gentle rise and fade; a split always
  cuts in hard. A visual can override it with `data.entrance` (fade, rise, pop, bounce, slide-up,
  slide-left, draw-on, count-up, type): keep one style per reel. `key-word` takes `glyph`
  (`"icon:<name>"`, call `find_icon`, or `"emoji:<emoji>"`). Details: the `reelsmith-visuals` skill.
- Pictures on `versus`, bar and list items (`image`: a PNG path, `icon:` or `emoji:`) and the `scene`
  diagram template: the `reelsmith-visuals` skill.

**Boards that build up.** `data.actions` `[{ atWord, do, target, text? }]` (≤ 12, word order;
`target` for reveal/focus/win/lose): one per spoken value, every 3-5 s.

- `reveal`: "?" to value (`text` swaps). `focus` dims the rest. `win`, `lose`: a toned item
  drops its accent colour. `pill`: verdict. `title`: new scenario, clears all.
- Targets: versus `"left"`/`"right"`; bars the label; lists `"1"`; table `"row.col"`.
- Long boards: versus a split ≤ 20 s; bars, steps `behind-speaker`; short-list, table
  `lower-plate`. Actions land on a music beat when one is close.

## 5. Check the render before you hand it over

Look at the real output, not your memory of the plan.

1. Read the `plan_edit` and render warnings and fix each (section 8 lists the fixes).
2. Call `look` with the output time of the middle of each cue **and of every caption change**
   (up to 8 per call; times are after cuts; call it several times). A cue can look fine in its
   middle and still clash with a caption as it enters or leaves. For each frame, check:
   - **Hidden:** the head covers most of the word. A short word behind a wide head is the usual
     case; use a longer word or another word.
   - **Low contrast:** lime on a bright green or yellow background. Pick another moment for that
     cue.
   - **Wrong moment:** every cue, punch and visual lands within ±0.1 s of its spoken word.
   - **"What is this?":** cover the captions in your head. Does each visual and big word read on its
     own? If it only makes sense with a label, the choice is wrong, not the label.
3. Check the first frame: would a stranger scrolling past know what this reel is about?
   **With a hook card**, also `look` at 0 ms, 400 ms, the middle of the card and 200 ms after it
   ends. Check that the text is inside its plates, not over the face (`HOOK_COVERS_FACE`), the
   captions are back after it, and the first featured cue comes after it.
4. Fix with `revise` (`set_style_slot` for `featured`, `add_cut` for pacing) and render again. Don't
   tell the user it's done until the frames pass.

When done, tell the user what you checked and didn't, and the three changes you'd make next.

## 6. Story mode (no footage): writing the script

When `story` asks you to write the script, write it for this structure:

- **130–180 words** (about 50–68 s at the default 160 wpm). One idea; no side topics.
- **Research first.** Look up exact dates, numbers, benchmarks, prices and reactions. Never write
  from vague memory.
- **Pick the mode** (tutorial or news) and the hook pattern from section 1.
- **Voice:** conversational ("So,", "Here's the thing,", "And boom,", "Now, to be fair,"), "you"
  throughout, first-person proof only when true, short sentences, mild hype with one grounded
  beat. End on identity, taste or the debate. Cut any summary after the CTA. No em dashes;
  commas and full stops set the pauses.
- **Self-check:** hook opens a question, a number in the first 20 seconds, a twist or balanced beat,
  a CTA of one of the three types, under 180 words.

Then plan the featured words as in section 2. With no speaker there is no face, so
`CUE_PLACEMENT_NO_FACE` is fine here. If the user asks what to say on camera, write the same
script and tell them to say the hook word, the main number and the CTA keyword clearly.

## 7. Example scripts

Study the beats, not the exact phrasing; match the user's own voice.

**Tutorial, comment-keyword CTA.** "So, this is me testing Imagine Art's new lip sync studio.
Here's what it can do. You can now lip sync onto any character with your own voice, by uploading a
photo of the character and an audio sample of your voice or simple text. And when you combine that
with Imagine Art's Nano Banana Pro image model, you can use the same character from multiple angles
to tell an entire story. You can also select from the top lip sync AI models in the industry like
VO 3.1 and test them all in one platform. So, if you want access to this tool, drop lip sync in the
comments and I'll send you the link."
Cues: `LIP SYNC` (hook) · `YOUR VOICE` · `ANY ANGLE` · `VO 3.1` · `LIPSYNC` (CTA keyword).

**Contrarian hook, identity ending.** "This is how you shoot content in 2026. And yes, that's AI.
… Here's the thing. Your prompts don't suck. Your reference does. Everyone's out here typing random
keywords, wondering why their AI looks like stock photo trash. … First option, Midjourney mood
boards. You upload 5 to 10 images that match your vibe, and it gives you a unique code. … Or you
can use style references. One image controls the soul of the shot, the lighting, the texture, the
colour grade. … This isn't about making images anymore. It's about building a visual language
people recognize before they even see your name. You're not a prompter anymore. You're an art
director. And that's how you dominate in 2026 with AI, because taste matters."
Cues: `2026` · `REFERENCE` · `STOCK TRASH` · `MOOD BOARDS` · `5–10 IMAGES` · `STYLE REF` ·
`ART DIRECTOR` · `TASTE`.

**News, leak hook, divided-internet beat.** "Nvidia's DLSS5 just got leaked and it looks
absolutely insane. But how does a $5 trillion company even get this leaked? Well, it started on
August 26th when gamers found a file buried inside NBA 2K27's early access build. Within hours,
modders had it working in Control, Cyberpunk, GTA V and Wukong. The file itself is just 158
megabytes, but it apparently contains an entire AI model that … recreates the game in real time.
It runs only on Blackwell GPUs and the frame rates drop a lot. Still, this is an early unoptimized
build. What we can be sure of is that the internet is completely divided about it."
Cues: `LEAKED` · `$5T` · `AUG 26` · `HOURS` · `158 MB` · `BLACKWELL` · `EARLY BUILD` · `DIVIDED`.

**News, deflation twist.** "Apple just launched the iPhone Duo, their first foldable. … It also
supports Apple Pencil now. … But here's the thing, none of this is actually new. Samsung had
already shipped a foldable with all these features back in 2019, and it took Apple over 7 years
just to catch up."
Cues: `FOLDABLE` · `PENCIL` · `NOT NEW` · `2019` · `7 YEARS`.

**Tutorial, three steps, sponsor CTA.** "Higgsfield just dropped Genjutsu and you can now create CGI
infotainment videos like this. So here's how to do it. Step one, plan the CGI shots. … Step two,
generate the assets, a location sheet for the environment plus any other element. … Step three, run
it through Genjutsu, upload the shot, the location sheet and the extra elements. … A big shout out to
our friends over at Higgsfield for partnering with us on today's video."
Cues: `GENJUTSU` · `PLAN SHOTS` · `ASSETS` · `RUN IT` · `HIGGSFIELD`.

## 8. Pitfalls and fixes

| What you see                                     | Fix                                                                                      |
| ------------------------------------------------ | ---------------------------------------------------------------------------------------- |
| The head hides the middle of the big word        | Use a shorter word (7 letters or fewer); never a long phrase                             |
| The first frame has no big word                  | Anchor the hook cue from the first spoken word, or add a hook card                       |
| Lime word on a bright green or yellow background | Move that cue to another moment or another word                                          |
| `CUE_TEXT_OVERFLOW`                              | Shorten `text`                                                                           |
| `CUE_PLACEMENT_NO_FACE`                          | Analyse again with face tracking, or check every cue frame closely                       |
| A name or brand is misheard ("Wicked Club")      | Add `captions.replace: [{ from: "Wicked Club", to: "Wiki Club" }]` (fixes cues too)      |
| `CUT_SPLITS_WORD`                                | Move the cut edge to the word's start or end                                             |
| `CUT_TOO_TIGHT` with no gaps between words       | Keep the cut on the word edges and ask the user to listen there                          |
| The reel ends on "So that's all, thank you"      | Cut it; end on the last line that lands                                                  |
| `CAMERA_ACCENT_CUT` or `CAMERA_ACCENTS_CLOSE`    | Move the accent to the start of a kept word, or drop one; three at most                  |
| `GRADE_RANGE_CUT` or `GRADE_RANGES_CLOSE`        | Anchor the range to kept words; leave 1 s between ranges or join them                    |
| `CAPTION_KEYWORD_NO_EMPHASIS`                    | Add the key words to `captions.emphasis`, or use another caption preset                  |
| `CAPTION_PRESET_UNKNOWN`                         | Use a preset id `list_assets` lists for Mural (section 4 has all 15)                     |
| `CAPTION_TWEAK_INVALID`                          | Keep the tweak inside the range the message names, or drop it                            |
| `HOOK_TEXT_TOO_LONG` or `HOOK_TEXT_OVERFLOW`     | Shorten the hook text: 3–5 words where you can, 8 at most                                |
| `HOOK_TEXT_UNSUPPORTED`                          | Remove the emoji or symbol from the hook text                                            |
| `HOOK_COVERS_FACE` or `HOOK_CAPTION_COLLISION`   | Use `position: "auto"` (already? fewer hook lines), or `captions: "hide"`                |
| `HOOK_HEADER_DROPPED`                            | Shorten the hook or the number, or drop the `image`; the picture or number was left out  |
| `HOOK_IMAGE_MISSING`                             | Fix the `image` path, or use an emoji (and install the emoji pack, `list_assets`)        |
| `HOOK_OVERLAPS_CUE` or `HOOK_OVERLAPS_SPLIT`     | Move the featured cue or split after the hook card, or end the card sooner (`untilWord`) |
| `HOOK_PRESET_UNKNOWN` or `HOOK_PALETTE_UNKNOWN`  | Use a preset and palette `list_assets` lists for Mural (`pills`, `box`)                  |
| `EMPHASIS_GLUE_WORD` or `FEATURED_GLUE_WORD`     | Drop "the", "its", "on", "gets"; use the words the hint names (numbers, names)           |
| `FEATURED_SPARSE`                                | One cue per beat, about one every 4–6 s; `analyze` lists candidates per beat             |
| `MUSIC_MISSING` or `CAMERA_MISSING` (30 s+)      | Add ducked CC0 music; a punch-in on the hook and the twist, up to 3 accents (section 4)  |
| `LIKELY_MISHEARD`                                | Look up the real spelling, then `captions.replace`; leave it if the words are right      |
| `SPLIT_TOO_SHORT` or `CUE_IN_SPLIT`              | Anchor the split to 2–5 s of words; move the big-word cue out, or rely on the caption    |
| `HOOK_STILL`                                     | Put a featured cue or a punch accent on a word inside the first 2 s, or add a hook card  |
| `STATIC_STRETCH` (after 5 s of nothing changing) | Land a cue, an accent or a jump cut on one of the words the hint names                   |
| `FLASH_PIECE`                                    | Join the two cuts around the piece, or keep 300 ms or more between them                  |
| `LATE_FIRST_WORD` or `TRAILING_SILENCE`          | Add the `add_cut` the hint gives (reason `dead-air`)                                     |
| `VISUAL_TOO_SHORT`                               | Anchor the visual to more words; 0.6 s at least, 1.5 s for a comparison                  |
| `VISUAL_DUPLICATE` or `VISUAL_REPEAT`            | Drop the repeat, or show it with another template or another number                      |
| `FOOTAGE_UPSCALED`                               | Lower the camera scales the message names; for a small clip, add 16:9 or a sharper file  |
| `NO_HOOK`                                        | Nothing grabs at first: add a hook card, or a cue or accent on the first strong word     |
| `COVER_TEXT_WORDS`                               | Cut the hook card to 5 words or fewer                                                    |
| `COVER_OUTSIDE_CROP`                             | Use `position: "auto"` (keeps the card in the 1:1 crop), or a shorter hook               |
| `LOOP_BREAKER`                                   | Cut the outro line or closing visual; end the short reel on its last spoken line         |
| `LOOP_MISMATCH`                                  | Last frame differs from the first: end on a calm frame, or accept it (no hook card)      |
| `CUT_OFF_BEAT`                                   | Most cuts miss the beat: move the cut onto the beat if the words allow, or leave it      |
| `GRADE_STRONG_ON_SKIN`                           | Lower the LUT to 0.6 or less while the face fills the frame                              |
| `VISUAL_UNDER_APP_UI`                            | Shorten the content (fewer rows or items), or use lower-plate                            |
