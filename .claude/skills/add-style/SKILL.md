---
name: add-style
description: Use when adding a new designer reel style under styles/.
---

# add-style

Status: stub, to be written when the first style (Billboard) lands.

1. Create `styles/<name>/` with `template.json` (Lottie), `slots.schema.json`, `fonts/`, `preview.mp4`, `README.md`.
2. Document which words, colours and timings the AI may fill in `slots.schema.json`.
3. Register the style in the style registry. Never edit the render core.
4. Render the golden suite; attach stills.
5. Check Mac/Windows parity on the same clips.
6. Confirm it works in all five canvases: 9:16, 16:9, 1:1, 4:5, 4:3.
