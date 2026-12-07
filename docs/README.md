# Docs

- [`brief.md`](brief.md) — engineering brief: goal, architecture, build plan, quality bar, risks.
  This is the plan of record; read it before starting any workstream.
- [`progress.md`](progress.md) — where the project stands today; updated after every merge.
- [`phase2-early-work.md`](phase2-early-work.md) — Phase 2 tasks that can start before the Phase 1 gate, and what they must not touch.

The brief lives as a Claude Doc (https://claude.ai/artifact/HLZtNmtsNVU3dHGSvQpERZ), which is
the source of truth. `brief.md` is re-pulled from it by the lead; don't edit `brief.md` by hand.

Agents start a workstream with the `start-workstream` skill and merge with `merge-to-main` (both
in `.claude/skills/`).

## Decisions

- [`decisions/0001-edit-plan-v1.md`](decisions/0001-edit-plan-v1.md) — why the edit plan v1 looks
  the way it does: source time, captions by word reference, style slots, what was left out.
- [`decisions/0002-mcp-long-calls.md`](decisions/0002-mcp-long-calls.md) — long MCP calls: jobs
  plus long-poll instead of one call that may time out.
- [`decisions/0003-package-apis.md`](decisions/0003-package-apis.md) — the signatures every
  package implements, so packages can be built in parallel.
- [`decisions/0004-whisper-timing.md`](decisions/0004-whisper-timing.md) — spike D2: whisper
  models, word timing and fillers.
- [`decisions/0005-person-masks.md`](decisions/0005-person-masks.md) — spike D1: Apple Vision
  person masks.
- [`decisions/0006-renderer.md`](decisions/0006-renderer.md) — spike D3: the hybrid renderer.
- [`decisions/0007-phase-2-contracts.md`](decisions/0007-phase-2-contracts.md) — Phase 2
  contracts: optional schema fields, package handoffs (viz → render, camera, canvases, encode,
  clone, edit) and wiring order.

## Examples

- [`examples/billboard-analysis.json`](examples/billboard-analysis.json) and
  [`examples/billboard-plan.json`](examples/billboard-plan.json) — a 9 s talking-head analysis and
  a valid Billboard plan for it. Checked by `packages/schema/test/examples.test.ts`.

## Styles

- [`styles/slot-contract.md`](styles/slot-contract.md) — how to build a style template: folder
  layout, canvas, layer naming, slot schemas, safe zones, definition of done.
