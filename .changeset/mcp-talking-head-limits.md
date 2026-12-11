---
'@reelsmith/mcp': minor
---

Talking-head limits. `plan_edit` warns (field paths, never a change, never a block) when the face is
on screen under 65 % of the reel, full-screen visuals cover over 25 %, there are more than 3 visuals
or more than 3 punch-ins and accents, two cutaways (full-screen or split) sit under 2 s apart, a
visual starts inside the first second, a real look-away (no face over 0.5 s, or the head turned over
12°, from the face track) stays on screen uncovered, or the 9:16 caption band reaches under the
TikTok, Reels or Shorts UI. Render runs the same checks on each canvas as output QA ("Output QA: …"
in the report's issues). `analyze` explains its cuts from `cut-notes.json` (best takes, hidden
restarts, optional pace cuts, voice edges). `WorkStore` gains `loadCutNotes` and `loadFaceTrack`;
the render worker takes the visual catalog for the caption band (one line in `container.ts`).
