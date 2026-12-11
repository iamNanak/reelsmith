---
'@reelsmith/mcp': minor
---

Real-footage B-roll research, ported from a hand-run method. `research_broll` turns the
transcript into beats with what must be on screen and the searches in order (X this week,
official, creators, news and receipts; the agent searches with its own tools, no keys).
`log_broll_candidate` logs and checks candidates (scene-only, stale, reuse). `check_broll_window`
runs pixel QC on proxy frames (letterbox, burned text, corner logos, shot changes, crop scale
over 1.3x) plus the agent's own look. `plan_broll_download` and `download_broll` download only
an approved list, through the user's own yt-dlp (never bundled). `place_broll_windows` turns
passed windows into `video` visuals with their crop, and `write_broll_credits` writes the
credits next to the render.
