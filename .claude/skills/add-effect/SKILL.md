---
name: add-effect
description: Use when adding a new SkSL shader effect to packages/render/src/effects/.
---

# add-effect

Status: stub.

1. Create `packages/render/src/effects/<name>/` with `<name>.effect.ts`, `<name>.sksl`, `<name>.test.ts`, `index.ts`.
2. The effect self-registers; no switch cases in the core.
3. Pass the shared effect contract test in `packages/render/test/contract/`.
4. Put a preview still in your report to the engineer monitoring the work.
