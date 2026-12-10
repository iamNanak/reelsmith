# Golden planning guide

Golden makes a talking-head clip feel like a short documentary: on each thought, one serif word
stands behind the speaker in warm gold, the reel opens on a serif title card, and captions are
calm sentence-case lines with the spoken word in gold. It suits stories, reflections,
interviews, explainers and anything personal. For loud, fast, list-style talk, Mural reads
better.

## 1. Choosing the featured words

A featured word is the idea of a sentence, not its loudest word. Plan one cue per thought,
about one every 5–8 s (slower than Mural); a 45–60 s reel usually has 6–9.

- Feature nouns and short phrases that carry the thought: "patience", "first job", "Lisbon",
  "2019". Numbers are written as digits with `text` ("2019", "40%").
- Never feature glue words (the, and, really, just) or a word the viewer will not understand
  alone.
- At most 16 characters. The serif is wide: a word over about 10 letters shrinks, so prefer
  short words.
- Anchor the word itself (`startWord` = `endWord` for one word). The cue shows while it is
  spoken, so a fast word gives a short cue; for a phrase, anchor its first to last word.
- Leave 2 s or more between cues so each one lands; never two cues on the same sentence.

## 2. The hook card

Open almost every reel with a hook card (`style.slots.hook`). Write one sentence that promises
the payoff, 8 words or fewer where you can, numbers as digits, no emoji, not a copy of the first
spoken line. Set `untilWord` to the last word of the spoken opening line.

| Preset                  | Use it for                                                            | Text limit        |
| ----------------------- | --------------------------------------------------------------------- | ----------------- |
| `serif-title` (default) | Any topic; calm, editorial openings. The safe choice.                 | 3 lines, 60 chars |
| `halo`                  | One striking claim or question ("Nobody warned me about this")        | 2 lines, 32 chars |
| `ribbon`                | Tips, lists, how-tos: must read in one second ("5 habits that stuck") | 3 lines, 40 chars |
| `card`                  | Stories and personal moments; busy or bright footage                  | 3 lines, 60 chars |
| `underline`             | A bold claim or a number ("I SAVED 40% IN 6 MONTHS")                  | 3 lines, 36 chars |
| `pull-quote`            | When the hook is something someone said; write the quote, no marks    | 3 lines, 60 chars |
| `frame`                 | Titles, chapters, announcements ("PART 2: THE MOVE")                  | 3 lines, 40 chars |

- `ribbon`, `underline` and `frame` draw capitals; the others keep your casing, so write
  sentence case.
- Palettes: the first listed is the default and reads on most footage. On bright footage use
  `serif-title` with `paper`, or `card`. `palette: "captions"` matches the caption gold on
  `ribbon`, `card`, `underline`, `pull-quote` and `frame`; Serif title and Halo refuse it.
- `position: "auto"` keeps the card clear of the face; name `top`, `upper` or `middle` only to
  fix a clash you saw in a still.

## 3. Captions

Pick `captions.preset`:

| Preset           | When                                                                                  |
| ---------------- | ------------------------------------------------------------------------------------- |
| `warm` (default) | Any talk; the spoken word in gold.                                                    |
| `karaoke`        | Stories and steady narration: gold fills each word as it is said.                     |
| `quiet`          | Interviews and reflective talk: no outline, the rest dimmed; needs a calm background. |

Mark 3–6 emphasis words (`captions.emphasis`) on the words the viewer must not miss; `quiet`
shows them in gold. Fix every misheard name with `captions.replace` after checking its spelling.

## 4. Shaping the clip

Golden is unhurried: cut dead air and false starts, but keep natural pauses of up to 0.4 s
after a thought; they give the featured word room. Use `punch-in` on the face for the hook and
the turning point only; skip `hit` and fast punches. Music: a calm CC0 track, ducked.

## 5. Check the render before you hand it over

Call `look` at the middle of each featured cue, at every caption change next to one, and for
the hook at 0 ms, 400 ms, its middle and 200 ms after it ends. For each frame check:

- **Hidden:** the head covers most of the featured word. Pick a longer word, or another moment.
- **Low contrast:** gold on a bright yellow or beige wall. Pick another moment, or skip the cue.
- **Hook:** the text is inside its plate or shade, not over the face (`HOOK_COVERS_FACE`), the
  captions come back after it, and the first featured cue starts after it.
- **First frame:** would a stranger scrolling past know what this reel is about?

Fix with `revise` and render again; stop after 2 review rounds. When you hand over, say what
you checked, what you could not check, and the three changes you would make next.

## 6. Pitfalls and fixes

| Problem                                   | Fix                                                               |
| ----------------------------------------- | ----------------------------------------------------------------- |
| `CUE_TEXT_OVERFLOW` on a featured word    | Use a shorter word or `text` with a shorter form.                 |
| `HOOK_TEXT_OVERFLOW`                      | Shorten the hook, or switch to a preset with more lines or chars. |
| `HOOK_PALETTE_UNKNOWN` with `"captions"`  | Serif title and Halo have no accent or plate; name a palette.     |
| A hook that repeats the first spoken line | Rewrite it as the payoff ("What 40 rejections taught me").        |
| Featured words on every sentence          | Keep one per thought; the gaps are part of the look.              |
