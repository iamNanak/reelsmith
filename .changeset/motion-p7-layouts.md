---
'@reelsmith/schema': minor
'@reelsmith/viz': minor
'@reelsmith/render': minor
'@reelsmith/mcp': minor
---

Schema: `VizLayoutSchema` accepts two new optional layouts, `face-circle` and `top-card`. Old plans
parse, check and keep their planId as before (ADR 0019).

Viz: templates can offer `face-circle` (board on top, speaker in a circle below) and `top-card` (a
card in the top third).

Render: draws the two new layouts and the collage; `face-circle` falls back to full-screen outside
9:16 and 4:5, and `top-card` falls back to lower-plate when it would touch the face.

MCP: the plan_edit and revise tool texts and the planning guides list the new layouts and the B-roll
collage (pictures and clips).
