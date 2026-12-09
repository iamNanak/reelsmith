# 0011: Caption presets and tweaks

**Status:** accepted on 2026-12-09 by Nanak (Phase 1 lead).

## Context

Each style has exactly one caption look today (`styles/<id>/captions.json`): 2 lines of up to 18
characters, one colour highlight, a soft shadow. Reels from other editors feel varied mainly
because captions come in many looks. The agent can only pick emphasis words, and the rule "the
agent decides, the engine draws" says it must not write colours or motion. So the looks have to
be designed by us and chosen by name.

Two optional plan fields are needed, so this record covers the schema change (only a lead may
make it, and only by adding optional fields within v1). The full design is in
`docs/superpowers/specs/2026-12-09-caption-presets-design.md`.

## Decision

| Question           | Decision                                                                                                               |
| ------------------ | ---------------------------------------------------------------------------------------------------------------------- |
| Who picks the look | Designer presets. A style ships named presets in `captions.json`; the agent picks one by name and never writes colours |
| Scope              | One preset per reel, no switching mid-reel                                                                             |
| Pop                | `pop` (scale bump) and `reveal` (words appear as spoken) are separate highlight kinds                                  |
| Outline, Keyword   | Kept as their own options (`treatment: outline`, `highlight: keyword`)                                                 |
| Mural              | Stand-in presets now, labelled as stand-ins (as in 0009); the team's own designs replace them                          |
| Limits             | Pop 1.05–1.20×, chars 8–28, max 2 lines; the user can tweak within them                                                |
| Bilingual line     | Next step, built on top of presets; out of scope here                                                                  |

Schema (`packages/schema/src/domain/caption.ts`), both optional:

- `captions.preset`: an `Id` (1–40 lowercase letters, digits or dashes), the name of a preset of
  the plan's style.
- `captions.tweaks`: `lines` (`"word"` or `{ max: 1 | 2, chars: 8–28 }`), `sizePx` (1–160),
  `bottomY` (0 or more), `uppercase`, `pop` (`scale` 1.05–1.2, `ms` 120–300). Unknown keys are
  rejected. Colours and fonts are never tweakable.

The schema checks shapes and these fixed ranges only. Everything that depends on the style or
canvas (unknown preset id, minimum text size per canvas, room above `bottomY`, `pop` on a preset
that does not pop) is checked in `packages/render` and reported by `plan_edit` and `render`.

Approaches considered:

1. Designer presets picked by name (chosen). Every look is designed and checked, and the agent
   surface stays small.
2. Free mixing of axes in the plan. Most flexible, but agents would assemble ugly or unreadable
   combinations, and every style would have to support every combination.
3. Per-segment switching. More variety, but more layout, band and cache complexity. Rejected for v1.

## Added Dec 9: pop spacing

Lead decision (Nanak). Whether a popped word keeps the word gap or gets its full pop is a
choice: `captions.tweaks.pop.spacing`, optional, `"keep"` or `"full"`, no default. A pop preset in
`captions.json` may set the same `spacing` as the designer's default; the plan's tweak wins.

- `keep` (also when absent): today's output, byte for byte. A popped word's growth is capped so a
  quarter of the word gap stays clear of its neighbour.
- `full`: layout gives every word room for the full peak (outline included), so the cap never
  bites; lines wrap sooner.
- On a preset that does not pop, the tweak is `CAPTION_TWEAK_IGNORED`.

No default, so a plan without the field keeps its plan id (pinned in
`caption-plan-id.test.ts`).

## Why no defaults

Both fields use `.optional()` with no `.default()`. A plan id is a hash of the plan's canonical
JSON, so a default (for example `preset: "default"`) would add a key to every parsed plan and
change every existing plan id. With no default, an old plan parses to exactly the same object and
keeps its id. A test in `packages/schema/test/caption-plan-id.test.ts` pins this with a recorded plan id.

## Why "preset" and not "look"

"Look" already means the colour grade here (`look` edit command, LUTs in `list_assets`, the
`look` frame-check tool). Reusing it would confuse agents and people. "Preset" is free.

## Consequences

- Old plans, old styles and old renders are unchanged.
- Render, edit commands, MCP tools and `list_assets` follow in later tasks of the same plan.
- Clone (matching a creator's captions to a preset) is a non-goal for now.
