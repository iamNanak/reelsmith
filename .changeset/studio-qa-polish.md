---
'@reelsmith/mcp': patch
'@reelsmith/studio': patch
---

Studio QA polish (Medium and Low items from the 2026-12-11 Studio QA). Undo and redo now return
the same problems plan_edit gives the plan they move to (they always sent an empty list). The
Studio runs plan changes one at a time so fast undo/redo never sends a stale planId; K stops at
normal speed with a speed badge; Final with no render shows the render hint; zoom keeps the
playhead in place; Try again repeats a forced render; the draft reaches "ended"; a new plan drafts
after 50 ms instead of 800 ms; inspector forms (music, subtitles, add a visual) keep their input;
bad visual data, empty submits and missing renders explain themselves; versions default to
"Version N"; one neutral look; narrow windows stay usable down to about 600 px; Studio wording
for clip errors; the last clip reopens after a reload; a favicon.
