---
name: reelsmith-captions
description: Get captions right in a Reelsmith reel: group size, spelling of names and brands, and which words to emphasise. Use when captions look wrong, a name is misheard, or the user asks about caption style.
---

# reelsmith-captions

Part of the `reelsmith` skill (step 7, plan and render). The style's planning guide sets the presets.

## Habits

- 1–3 words per group; the style draws them.
- Product and people's names spelled right everywhere: fix a misheard name once with
  `captions.replace` and it's fixed in every caption and featured word.
- Emphasise the nouns the visuals show, so eyes and ears agree.
- A quiet look: `small-plain` keeps captions small when the visuals lead.
- The shape presets `highlighter`, `tape` and `brush` draw a shape only behind `captions.emphasis`
  words, so set `emphasis` or they look like plain captions.
- Emojis: render option `emojis: "auto"`; `emojiPlacement: "caption"` puts the emoji at the end of
  its caption line instead of above the captions.
