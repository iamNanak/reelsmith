---
name: golden-render
description: Use before claiming any render, caption or cut change works.
---

# golden-render

Status: stub.

1. Run `pnpm test:golden`.
2. Compare SSIM and caption timing (words within 80 ms) against `tests/golden/expected/`.
3. Put before/after stills in your report to the engineer monitoring the work. It merges into
   `main` only after they say it is ready.
