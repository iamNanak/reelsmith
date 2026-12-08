---
'@reelsmith/schema': minor
---

Grade ranges: `grade.ranges?: [{ anchor: { startWord, endWord }, lutId, strength }]` switch to
another look over a span of words. A range fades in over `GRADE_FADE_MS` (500 ms) before its
first kept word and out after its last; two ranges closer than two fades share the gap.
`gradeRangeTimes(grade, timeline)` gives each range's output times. New checks:
`GRADE_RANGE_OVERLAP` and `WORD_OUT_OF_RANGE` (errors); `GRADE_RANGE_CUT`, `GRADE_RANGES_CLOSE`
and `GRADE_RANGES_MANY` (warnings).
