---
name: golden-render
description: Use before claiming any render, caption or cut change works.
---

# golden-render

Status: stub.

1. Run `pnpm test:golden`.
2. Compare SSIM and caption timing (words within 80 ms) against `tests/golden/expected/`.
3. Attach before/after stills to the PR.
