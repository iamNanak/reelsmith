# Docs

- [`brief.md`](brief.md) — engineering brief: goal, architecture, build plan, quality bar, risks.
  This is the plan of record; read it before starting any workstream.

The brief was first written as a Claude Doc (https://claude.ai/artifact/HLZtNmtsNVU3dHGSvQpERZ).
The copy in this repo is now the source of truth.

## Decisions

- [`decisions/0001-edit-plan-v1.md`](decisions/0001-edit-plan-v1.md) — why the edit plan v1 looks
  the way it does: source time, captions by word reference, style slots, what was left out.

## Examples

- [`examples/billboard-analysis.json`](examples/billboard-analysis.json) and
  [`examples/billboard-plan.json`](examples/billboard-plan.json) — a 9 s talking-head analysis and
  a valid Billboard plan for it. Checked by `packages/schema/test/examples.test.ts`.

## Styles

- [`styles/slot-contract.md`](styles/slot-contract.md) — how to build a style template: folder
  layout, canvas, layer naming, slot schemas, safe zones, definition of done.
