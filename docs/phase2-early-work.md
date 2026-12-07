# Phase 2 work that can start before the Phase 1 gate

Phase 1 (Mac v0.1) is still being finished. Its packages are changing:
`packages/render`, `packages/mcp`, `packages/encode` and `tests/golden`. The Phase 2 work below
does not touch them, so it can run in parallel without merge conflicts.

Owner: `rishabh21g`. Rows P2-M1, P2-V1 and P2-C1 on the work board in
[`progress.md`](progress.md).

## Before you start

1. `pnpm install`, then `pnpm check`. It must be green before you change anything.
2. Read, in this order:
   - [`../CLAUDE.md`](../CLAUDE.md): project rules, licences, layout.
   - [`progress.md`](progress.md): the work board. If a task has someone else's row, don't
     start it.
   - [`decisions/0003-package-apis.md`](decisions/0003-package-apis.md): the contracts between
     packages.
   - [`brief.md`](brief.md), "Phase 2" and "Motion graphics and data visualization".
   - `.claude/skills/code-standards/SKILL.md` and `.claude/skills/dependency-check/SKILL.md`.
3. Follow "How we work" in `CLAUDE.md`: work in your own worktree or branch off `main`
   (`p2/<task>`), run `pnpm check` and `pnpm test:integration` before merging, and merge into
   `main` only when the engineer monitoring the work says it is ready. Rebase on `origin/main`
   at least daily.
4. Tell the lead when you start and finish a row, so the work board stays true.

## Don't touch until the Phase 1 gate passes

- `packages/schema`: the contract is frozen and only the lead changes it. If you need a new
  field (for example a `VizSpec`), write the proposal down (a short note in `docs/`) and ask the lead.
- `packages/render`, `packages/mcp`, `packages/encode`, `tests/golden`, `native/vision`.

## P2-M1: person masks on Windows and Linux (ONNX)

**Goal:** the same person masks that Apple Vision gives on Mac, on Windows and Linux, through
ONNX Runtime.

**Where it plugs in:**

- The port is `Masker` in `packages/analyze/src/ports/support.port.ts`.
- The Mac adapter is `packages/analyze/src/adapters/apple-vision-masker.adapter.ts`, with
  `mask-pipeline.ts`. It is wired in `node-deps.adapter.ts`.
- A new `onnx-masker.adapter.ts` goes next to them, and `node-deps` picks it when the system is
  not macOS.

**The output must match the Mac output exactly** (see "Person mask file" in 0003):

- `person-mask.mkv`, FFV1, `gray`;
- one frame per video frame on `media.frameRate`;
- not cropped, longest side ≤ 960;
- a failure becomes `masks.person: 'unavailable'` plus a warning, never a failed analysis.

**Steps:**

1. Pick the model: MediaPipe selfie segmentation or an equivalent. Check its licence with the
   dependency-check skill; it must be Apache-2.0, MIT, BSD or similar. The model is a user
   download, not bundled; add it to `MODEL_CATALOG` with a sha256.
2. Pick the runtime: `onnxruntime-node`. Check its version and licence first.
3. **Parity test:** on `talking-head-01` and `podcast-two-speakers-01`, compare against the Apple
   Vision masks. Mean IoU (how much the two masks overlap) should be ≥ 0.9 per clip. The Mac side
   has `native/vision/scripts/build-release.sh`.
4. Speed: at least real time (1×) on a normal laptop CPU.

## P2-V1: motion-graphics engine, domain and layout only (`packages/viz`)

**Goal:** the pure part of the data-visual engine, with no drawing yet.

- `domain/`: VizSpec types, slot schemas, design rules (brief: "Design rules built into every
  template").
- `layout/`: D3 scales, shapes and map projections that give positions and sizes for each
  frame.
- The first 2 templates (for example counter and comparison bars).

The package skeleton (empty folders) already exists. Drawing goes through `packages/render`
after the Phase 1 gate. Until then, test the layout as numbers (positions per frame), not as
pixels. The VizSpec type stays local to `packages/viz` until the lead adds it to schema.

## P2-C1: creator cloning (`packages/clone`), design first

**Goal:** from a creator's own reels, measure cut rate, caption style and music tempo, and save
them as a style profile.

Start with a short design note (`docs/decisions/`, next free number): what is measured, from which analyze output
(`Analysis` in schema), and what the profile file looks like. The lead approves the profile
format before the code is written, because plan_edit will read it later.
