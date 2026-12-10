# Checking the video before anyone sees it

Check the real render, never your memory of the plan. Every problem a viewer would notice in the
first watch should be caught here.

## Frames to pull with `look`

- 6 frames spread over the video (call `look` with no times).
- The first frame and the last second.
- The middle of every featured word, visual and cut, **and every caption change**. A visual can
  look fine in its middle and still clash with a caption as it enters or leaves.
- Every canvas the plan renders (9:16, 16:9…), not just the first.

`look` takes up to 8 times per call; call it as often as you need. Times are output times, after
cuts.

## The checklist

- [ ] **First frame:** a stranger knows what this is about.
- [ ] **Hook:** the question is asked inside 3 seconds.
- [ ] **Reads without captions:** every featured word and visual makes sense on its own.
- [ ] **Nothing hidden:** no featured word behind the speaker's head, nothing important under the
      captions or cut off at the frame edges.
- [ ] **Contrast:** every word readable on its background, at phone size.
- [ ] **On the word:** every featured word, visual and cut lands within 0.1 s of its spoken word.
- [ ] **Spelling:** brand, product and people's names, numbers and currency signs. No empty boxes
      where a glyph is missing.
- [ ] **Facts on screen match the script and its sources,** digit for digit.
- [ ] **Cuts:** no clipped words, no flash frames, no jump that loses the thread.
- [ ] **Sound:** speech clear over any music; nothing clipped at the start or end.
- [ ] **Small-size test:** shrink a frame to thumbnail size. Can you still read the key word?
- [ ] **The first 2 seconds move:** a cut, a big word or an accent lands by 2 s; nothing on
      screen holds still for more than about 6 s anywhere.
- [ ] **No flash frames:** every kept piece between two cuts is long enough to be a shot.
- [ ] **Word endings intact:** listen at every cut after a word ending in t, d, k or p; the
      transcript often ends those words early, so the cut can clip the last sound.
- [ ] **The source is clean:** look at the first, middle and last frame of the clip for burned-in
      captions, watermarks, a platform logo or letterbox bars from an earlier export. Our
      captions on top of old ones read as a mess; ask for the original file.
- [ ] **Cut edges are clean:** the frame right after each cut has no flash, fade or wipe left
      over from the source.
- [ ] **Sharp:** no part of the reel looks soft from being blown up (`FOOTAGE_UPSCALED`).
- [ ] **Facts are current:** dates and words like "just launched" or "leaked" are still true
      today. If a fact is stale, tell the user rather than shipping it.
- [ ] **The file:** plays, the length is what you planned, the size suits the platform.

Read `plan_edit` and `render` warnings too; each comes with a hint.

## Fix, render, look again

Fix with `revise` (it's one undoable step per change), render again, and pull the same frames.
`render`'s reply lists the exact `look` times (the first frame and the middle of every featured
cue). Do at most two review rounds; if boxes are still open after that, hand over and name them.

For a video that matters (a launch, a client, a sponsor), ask a fresh agent that didn't make it to
run this checklist on the frames. You'll have stopped seeing your own mistakes.

## Reporting

Tell the user:

- what you checked, and how (which frames, which times);
- what you couldn't check (sound on their speakers, how it looks in the app's own player);
- the three changes you'd make next, most valuable first.
