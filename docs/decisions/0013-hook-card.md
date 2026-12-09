# 0013: Hook card

**Status:** accepted on 2026-12-09 by Nanak (Phase 1 lead). Number 0012 is reserved for
bilingual captions (another branch).

## Context

A hook card is a bold title ("3 MISTAKES I MADE AS A NEW RUNNER") over the first 2–4 seconds of
a reel. It tells a scrolling viewer why they should stay. Other editors offer it; Reelsmith does
not.

The rule "the agent decides, the engine draws" means the agent may only **choose**: the words,
a designer hook preset, a designer colour set, roughly where on screen, and when the card ends
(at a spoken word). A designer-made Lottie template draws it.

What the engine has today (verified in `packages/render`), and why it is not enough:

- `style.slots` is a free record checked against each style's `slots.schema.json`, so a new slot
  needs no schema change. But the only binder, `anchored-text`, ties every cue to a spoken word,
  so nothing can start at 0 ms, and a missing slot is an error (`SLOT_INVALID`).
- Every style cue is drawn **behind** the speaker cut-out.
- `color:<name>` layers can be filled, but `prepare-render` always passes no colours.
- A style has one template, probed once for its bounding box; a full-frame card would make every
  cue repaint the full frame.
- The Lottie player (Skottie) has no font fallback: mixed Latin and emoji text draws empty boxes.

The full design, research and test list are in the hook-card plan (section numbers below refer
to it).

## Decision

**Option B: a hook binder plus one Lottie file per hook preset in the style folder, described by
`hooks.json`.** The same pattern as caption presets (0011): designer presets picked by name, the
agent never writes colours, pixels or motion.

**No change to `packages/schema`.** The hook lives in `style.slots.hook`, an **object** (one hook
per reel), whose shape each style owns in its `slots.schema.json`
(`"x-reelsmith": { "binder": "hook" }`). No defaults are written into the plan, so old plan ids
do not change.

```json
"hook": {
  "text": "3 mistakes I made as a new runner",
  "preset": "pills",
  "palette": "lime",
  "position": "auto",
  "untilWord": 9,
  "captions": "hide"
}
```

| Field       | Required | Meaning                                                                                                                                  | When absent                       |
| ----------- | -------- | ---------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------- |
| `text`      | yes      | The words on the card as they should read, 1–60 characters. The engine breaks lines; `\n` forces a break. `captions.replace` not applied | —                                 |
| `preset`    | no       | A hook preset id of the plan's style                                                                                                     | the style's `defaultPreset`       |
| `palette`   | no       | A colour set of that preset, or `"captions"` (match the caption preset's highlight colour)                                               | the preset's `defaultPalette`     |
| `position`  | no       | A designer-named position (`top`, `upper`, `middle`, …) or `"auto"` (first named position clear of the face and the captions)            | `"auto"`                          |
| `untilWord` | no       | Transcript word index; the hold ends when this word ends, then the exit plays                                                            | the preset's `defaultMs`          |
| `captions`  | no       | `"hide"` captions while the hook is on, or `"show"` both                                                                                 | the preset's `captionsDuringHook` |

A plan without `hook` renders exactly as before, with the same plan id. On a style whose schema
has a `hook` slot, leaving it out is not an error (the hook binder treats an absent slot as "no
hook"; other binders are unchanged).

### Approved answers (lead, 2026-12-09)

| Question                    | Decision                                                                                                                   |
| --------------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| Who designs the presets     | Engineering ships **labelled stand-in presets** first (as 0009 did for Mural); the designer's presets replace them         |
| Per style or shared library | **Per style**: `hooks.json` in each style folder, like `captions.json`                                                     |
| Style swap                  | An unknown preset falls back to the new style's **default hook preset, with a warning** (not an error)                     |
| `box:` layers               | **Yes**: the engine resizes designer `box:` rectangles to fit the text. Spike it first (Skottie re-centring risk)          |
| Captions during the hook    | **Hidden** by default; a plan may keep them (`captions: "show"`) per reel                                                  |
| Length                      | Default **3000 ms**, minimum **1500 ms**, maximum **5000 ms**                                                              |
| Frame 0                     | Shows the **settled card** (end of the entrance), so the first frame is a good thumbnail                                   |
| Text limits                 | **60 characters, 3 lines**                                                                                                 |
| Emoji                       | **Not allowed in v1** (the Lottie player has no font fallback)                                                             |
| What wins the first seconds | **The hook.** A split screen or featured cue that would overlap it starts after the hook ends, with a warning to the agent |
| Story mode                  | The `story` starter plan **pre-fills `hook.text` from `title`** when the style has hook presets                            |
| Sound                       | **Later**, built once with "sound effects tied to visuals". The agent may add a CC0 `audio.sfx` itself meanwhile           |

### How the engine draws it

1. **Read** `hooks.json` and each preset's Lottie with the style (styles without `hooks.json`
   load exactly as before).
2. **Bind** one cue `hook`, from 0 ms to the end of `untilWord` (or `defaultMs`), clamped to
   `minMs`–`maxMs` and to the reel's length.
3. **Time:** the card is already settled at frame 0 (playback starts at the end of `hook.in`),
   holds, then plays `hook.out`.
4. **Break lines:** the fewest lines (at most 3) that fit at the designed size, balanced; then
   one shared shrink down to the floor; measured with the exact font file. Pure and
   deterministic.
5. **Fill:** `slot:line-N` get the lines (unused ones empty), `box:` rectangles are sized to the
   text, `color:` layers get the palette colours. Motion never changes.
6. **Place:** a named position, or `auto` (avoids the face, stays above the captions when they
   show), with 1- and 2-line blocks centred on the position; always inside the safe box.
7. **Draw in front:** a new front cue layer after the speaker cut-out and other visuals, under
   the captions:
   `footage → back cues → behind visuals → speaker → in-front fix-ups → other visuals → front cues (hook) → captions`.
8. **Captions** are hidden while the hook shows (when `hide`) and come back on the next frame.
9. **Report:** the hook is a normal `cueEvents` entry (`slot: "hook"`).

### New pieces of the style contract

Described for designers in `docs/styles/slot-contract.md` ("Hook card").

- **`hooks.json`** per style: `defaultPreset` and `presets`, each with `label`, `description`,
  `file` (`hooks/<preset>.json`), `maxLines`, `maxChars`, `lineStepPx`, `defaultMs`, `minMs`,
  `maxMs`, `captionsDuringHook`, `positions` (block-centre y, in order of preference),
  `defaultPalette` and `palettes` (`#RRGGBB` per `color:` name).
- **`hooks/<preset>.json`**: one Lottie per preset, with markers `hook.in`, `hook.hold`,
  `hook.out`. One file per preset also gives each preset its own probe box.
- **`box:<name>` layers** (`box:line-1..3`, `box:block`): a rectangle the engine resizes to the
  text. Only the rectangle's size changes.
- **`color:<name>` filling** becomes real: palette colours are written into `color:` layers.
  Other styles' cues get no colours, so Mural renders byte-identically.
- **Front layer:** hook cues draw in front of the speaker. Other style cues stay behind.

### Issue codes

Checked in `createValidateStyleSlots`, so `plan_edit` and `render` agree, plus render-only
warnings.

| Code                                                                         | Severity      | When                                                                                                                                              |
| ---------------------------------------------------------------------------- | ------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| `SLOT_INVALID` (existing)                                                    | error         | `hook` has the wrong shape, or the style has no `hook` slot                                                                                       |
| `HOOK_PRESET_UNKNOWN`                                                        | error         | unknown preset (did-you-mean + list); after a style swap it falls back instead (warning)                                                          |
| `HOOK_PRESET_FALLBACK`                                                       | warning       | after a style swap, an unknown preset, palette or position falls back to the new style's default (preset, then its `defaultPalette`, then `auto`) |
| `HOOK_PALETTE_UNKNOWN`                                                       | error         | unknown palette; `"captions"` on a preset that cannot take it                                                                                     |
| `HOOK_POSITION_UNKNOWN`                                                      | error         | unknown position name                                                                                                                             |
| `HOOK_TEXT_TOO_LONG`                                                         | error         | over `maxChars`, or more forced lines than `maxLines`                                                                                             |
| `HOOK_TEXT_UNSUPPORTED`                                                      | error         | any emoji (v1), or characters missing from every font for the hook                                                                                |
| `HOOK_RTL_UNSUPPORTED`                                                       | error         | right-to-left text (Arabic, Hebrew)                                                                                                               |
| `SLOT_ANCHOR_UNKNOWN_WORD` (reuse)                                           | error         | `untilWord` does not exist                                                                                                                        |
| `HOOK_END_WORD_CUT`                                                          | error         | `untilWord` is inside a cut                                                                                                                       |
| `HOOK_TOO_LONG`, `HOOK_TOO_SHORT`                                            | warning       | end clamped to `maxMs` / `minMs`                                                                                                                  |
| `HOOK_LONGER_THAN_REEL`                                                      | warning       | the reel is shorter than the hook                                                                                                                 |
| `HOOK_TEXT_OVERFLOW`                                                         | warning       | still too wide at the floor (an error in `plan_edit` once it can measure fonts)                                                                   |
| `HOOK_CAPTION_COLLISION`, `HOOK_COVERS_FACE`                                 | warning       | no position clears the captions; a named position covers the face                                                                                 |
| `HOOK_OVERLAPS_SPLIT`, `HOOK_OVERLAPS_VISUAL`, `HOOK_OVERLAPS_CUE`           | warning       | a split screen, visual or featured cue falls in the hook time (split and cue are moved after it)                                                  |
| `CUE_PLACEMENT_NO_FACE` (reuse)                                              | warning       | `auto` without a face track                                                                                                                       |
| `HOOKS_INVALID`, `TEMPLATE_INVALID`, `TEMPLATE_SLOT_MISSING`, `FONT_MISSING` | error (style) | designer file mistakes, reported at `style.id`                                                                                                    |

## Alternatives considered

1. **A. Reuse the featured binder** (a second `anchored-text` slot in the style's one template).
   Smallest, but one look per style, tied to a spoken word (cannot start at 0 ms), no multi-line
   plates. It would still need the front layer and colour filling. Rejected: it does not meet the
   requirement.
2. **B. Hook binder + preset files** (chosen). Many designer looks per style, starts at 0 ms,
   plates hug the text. It also closes four engine gaps other styles need: front layer, colour
   slots, an optional slot, a probe box per file.
3. **C. A `hook-card` template in `packages/viz`** (`visuals[]`). Works technically, but the look
   and motion would be engine code, which breaks "styles are designer Lottie templates; never
   write animation code for styles". Rejected.

## Consequences

- Old plans, old styles and old renders are unchanged; Mural and the billboard fixture golden
  stay byte-identical.
- The style contract grows (`hooks.json`, `hooks/`, `box:`, real `color:` filling, a front cue
  layer). Designers follow the "Hook card" section of the slot contract.
- Stand-in presets must be labelled as stand-ins everywhere and must not ship in a public release
  (as 0009).
- Mural's guide changes: with a hook, the first featured cue no longer lands in the first seconds,
  and a split screen no longer opens the reel.
- Revise needs no new commands: `set_style_slot` / `clear_style_slot` on `hook`, with undo.
- Still open: the top margin for hook positions (our safe box has none; Meta's ~14% figure is
  unverified and for ads only), and the exact `box:` padding rule (settled in the spike with the
  designer). Holds freeze until the looping-hold fix; 16:9 hooks look small (the 9:16 design is
  scaled into the safe box).
