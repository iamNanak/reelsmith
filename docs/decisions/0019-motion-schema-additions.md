# 0019: Motion schema additions

**Status:** Accepted (2026-12-18, Nanak).

## Context

The motion upgrade (Phases 0–7) needs a few changes where `packages/schema` is involved. Only the
project lead approves them, and they stay inside v1: optional behaviour only, old plans parse and
check the same.

## Stepped split boards (Phase 2)

A split board that steps through `data.actions` keeps changing on screen, so it does not hide the
speaker the way a still card does. `SPLIT_TOO_LONG` now fires at 20 s (`SPLIT_STEPPED_MAX_MS`)
for a split whose visual `data` is an object with a non-empty `actions` array. Every other split
keeps the 6 s limit and today's hint text.

- **No field was added.** The check reads `data` structurally, so the schema package does not
  import `@reelsmith/viz`.
- **Old plans parse and check the same:** none of them has `actions` on a split, and a split with
  actions was only warned about before, never blocked.

## Later additions

Phase 7 will add its optional layouts (face-circle, top-card, B-roll collage) to this ADR.
