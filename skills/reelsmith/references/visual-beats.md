# The beat map: words to pictures

Before any plan, write a beat map. It turns the script into a list of moments, each with one idea,
the word it lands on, and what the viewer sees. The plan then follows it line by line.

## The table

| #   | Time  | Words           | Idea                    | On screen                  | Lands on |
| --- | ----- | --------------- | ----------------------- | -------------------------- | -------- |
| 1   | 0–2.4 | "This tiny…"    | Hook: two colours       | The speaker; featured word | "two"    |
| 2   | 2.4–5 | "Once you see…" | Stakes: it's everywhere | Cut to a closer frame      | "photos" |

Times come from the transcript (`analyze` or `story` gives word timings). Word indexes from the
transcript are what the plan uses as anchors.

## Rules

- **One idea per beat, 2–5 seconds.** Split a long sentence at a comma.
- **Every action lands on a spoken noun or verb, within 0.1 s.** A word appearing before it's said
  feels wrong; late feels slow.
- **The picture reads without its caption.** Cover the captions in your head and ask "what is
  this?". If a visual only makes sense with a label, pick a different visual, not a longer label.
- **Show, don't write.** On screen: a number, a name, one or two words. Never a sentence beyond the
  captions.
- **The first frame sells the video.** A stranger scrolling past should know the topic from frame
  one: the key word or the hero visible at 0 seconds.
- **Change something every 2–3 seconds:** a cut, a featured word, a visual. Don't use the same kind
  of visual twice in a row.
- **Come back to the face** at the twist and the CTA. People trust a face for the conclusion.
- **No logos and no fake app screens.** Show a product through its shape or a plain silhouette.
- **The picture must prove the line it sits under.** A number on screen belongs to the claim
  being spoken, from the same source; a visual about one thing under a sentence about another
  is worse than no visual.
- **Show the verb.** When the speaker names an action ("drops", "doubles", "connects"), the change
  on screen happens on that word, not on the sentence around it.
- **Comparisons sit side by side.** Before and after, two products, two prices: show both in one
  frame (a before-and-after or ranked visual), not one after the other, so the eye compares at
  once.
- **Never show the same thing twice** unless the script calls back to it. Every visual, and every
  featured word, is new.
- **End on a payoff the viewer already knows,** tied to the last line: a familiar comparison, a
  number they can repeat, the face delivering the punchline. Then stop.

## Choosing the featured words

The style's planning guide sets how many and how they look. As a starting set, pick:

1. The hook's key noun, the word the question hangs on.
2. The main number.
3. The twist word.
4. The CTA keyword, if there is one.

Short, concrete words work best. If a word is hidden behind the speaker's head or clashes with the
background, the guide's check will catch it; pick a neighbour word or another moment.

## Data visuals

Run `find_visual_moments` after `analyze` or `story`. It finds steps, years, before-and-after
changes, comparisons, percentages and places in the transcript. Use a suggestion only when:

- the numbers are spoken in the clip (the visual takes them from the words, never from you), and
- it shows something the face can't: a scale, a change, an order.

Two or three strong visuals beat six weak ones.

## Turning an abstract idea into a picture

Pick the closest template `list_assets` offers; if none fits, keep the face and a featured word.

| Idea in the script      | What tends to read                                       |
| ----------------------- | -------------------------------------------------------- |
| "From X to Y", growth   | A before-and-after or a counter rising to the new number |
| "Better than", rankings | A ranked comparison with the winner last                 |
| A price or a cost       | A counter in the creator's currency                      |
| Steps, a process        | Numbered steps, one per beat                             |
| A date, history         | A timeline with "now" marked                             |
| Where something happens | A map with the place lit                                 |
| "Tiny next to huge"     | A size comparison                                        |
| "Works with everything" | A row of plain shapes lighting one by one, never logos   |

## Captions

- 1–3 words per group; the style draws them.
- Product and people's names spelled right everywhere: fix a misheard name once with
  `captions.replace` and it's fixed in every caption and featured word.
- Emphasise the nouns the visuals show, so eyes and ears agree.
