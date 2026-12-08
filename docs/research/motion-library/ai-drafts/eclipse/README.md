# AI DRAFT — needs motion-designer review

**Eclipse (parity codename), AI draft.** An agent hand-wrote `template.json` as Lottie JSON at the
Phase 2 lead's request, as a starting point for the motion designer. It is not a shipped style
and does not belong in `styles/`. Shipped styles are designer Lottie templates. Redo the slam,
the hit curve and the drift by hand.

## What it looks like

For each phrase, one **huge solid cobalt word** (`#2D5BFF`, Archivo Black, upper case, 210 px)
**slams in** behind the speaker's head. It drops in from 175 %, overshoots below 100 %, and takes
a small **designed vertical hit** (+14 / −8 px) that decays in 267 ms. While the word is said it
**drifts slowly sideways**, like a marquee: 58 px to the left over 3 s, linear. It **cuts out
fast** (167 ms). A soft navy shadow (35 %) keeps it off bright walls. Captions are heavy upper-case
Inter ExtraBold with a thick dark outline, and the spoken word turns light cobalt.

The hit is fixed keyframes in the template, the same on every render. It is not random shake, so
it is allowed by the lead's 2026-12-07 decision on shake.

Catalogue reference: `docs/research/style-catalogue.md` §1 "Eclipse".

## Slots

| Slot       | Binder          | What the agent fills                                         |
| ---------- | --------------- | ------------------------------------------------------------ |
| `featured` | `anchored-text` | 1–12 entries `{ id, anchor: { startWord, endWord }, text? }` |

- **Short punch words.** At most 14 characters, but Archivo Black is very wide: only about 4–5
  capitals fit 820 px at 210 px ("GROW" stays huge). "collaboration" shrinks to about 87 px and
  "transformation" to about 79 px. The floor is the contract minimum, 77 px (`minSizePx: 77`,
  `fitWidthPx: 820`). The slot description tells the agent to prefer 4–6 letters.
- `placement: { to: head, overlapPx: 30 }`. It is kept low because shrunk words are short and a
  big overlap hides them.

## Template layers

| Layer                      | What it is                                          |
| -------------------------- | --------------------------------------------------- |
| `slot:hero` #1             | The solid cobalt word. Fill effect `color:accent`.  |
| `slot:hero` #2 (shadow)    | `#0B1020` copy 12 px lower, Gaussian blur 22, 35 %. |
| `color:accent`             | Cobalt. The engine fills no `color:` slots yet.     |
| `featured-group` (precomp) | Carries the slam, the hit, the drift and the exit.  |

## Markers and motion (30 fps)

| Marker          | Frames             | Motion                                                                                                                                 |
| --------------- | ------------------ | -------------------------------------------------------------------------------------------------------------------------------------- |
| `featured.in`   | 0–8 (267 ms)       | Opacity 0 → 100 in one frame. Scale 175 → 94 % in 100 ms (a fast slam), → 103 % → 100 %. A vertical hit of +14 px, then −8 px, then 0. |
| `featured.hold` | 8, 90 frames (3 s) | A linear drift from x 540 to 482. The engine loops the hold after 3 s; at the loop point the word jumps back 58 px.                    |
| `featured.out`  | 98–103 (167 ms)    | Ease-in: scale 100 → 92 %, fades to 0. It starts from x 540.                                                                           |

**Drift continuity.** `out` always starts from its own first frame, so at the end of the anchored
words the word snaps back by the distance it drifted. That is about 19 px per second held, and
under 10 px for typical 0.3–0.5 s anchors. The 167 ms fade hides most of it. A real marquee "until
the next word" needs the engine to carry the hold's phase into `out`.

## Captions (`captions.json`)

Inter ExtraBold 80 px, line height 1.12, upper case. White text, a `#8FB0FF` highlight on the
spoken word, an 8 px `#0B1020` stroke standing in for the dark plate, and the bottom at y 1480.

## Fonts and licences

| File                             | Source                                                                                          | SHA-256                                                            | Licence                                    |
| -------------------------------- | ----------------------------------------------------------------------------------------------- | ------------------------------------------------------------------ | ------------------------------------------ |
| `fonts/ArchivoBlack-Regular.ttf` | `google/fonts` `ofl/archivoblack` at `4662aa00` (library index URL; checksum matches the index) | `dd9a89a019b4849f66ab75455fe7bdf931311042cbb0f0f97acc061539703180` | SIL OFL 1.1 (`fonts/OFL-ArchivoBlack.txt`) |
| `fonts/Inter-ExtraBold.ttf`      | render's bundled `library/inter`                                                                | `e6756ad5690b77606aa62249a7b420d9902d45cae4b0048a24911fd4324b0a22` | SIL OFL 1.1 (`fonts/OFL-Inter.txt`)        |

## Checked

`pnpm style:check draft-eclipse`: every line `pass`. The report has no issues. Checked by eye on
talking-head-01, 9:16, with "collaboration" (auto recipe) and "grow". The drift shows across the
hold in a contact sheet of the cue.

## Known limits and missing engine features

- **Long words lose the look.** At 77–90 px a cobalt word is no longer "huge", and it still sits
  partly behind the head.
- **Missing for Eclipse parity:**
  - Camera shake with the slam, a constant slow push-in and sway, and a punch-in on every key
    word: punch-in exists in the plan's camera; drift, sway and a designed hit on the camera are
    F8.
  - Captions two or three words at a time on a dark plate, each word popping on its beat: F2.
    The thick stroke is a stand-in.
  - One or two words per phrase in serif italic on a cobalt block that wipes in: this needs a
    second cue group. `anchored-text` raises `SLOT_INVALID` for any annotated slot the plan
    leaves out, so optional second slots need engine work, or a multi-text binder.
  - Small dark sticker chips with a blue icon popping at the top: an icon set (F12) plus a
    second slot.
  - Words drifting "until the next one": a hold phase carried into `out`.
- Only 9:16 was rendered.
