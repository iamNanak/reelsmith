# Styles

One folder per designer-made reel style. The AI fills slots; it never authors motion.

```
styles/<name>/
  template.json       # Lottie export (Bodymovin or Glaxnimate)
  slots.schema.json   # which words, colours, timings the AI may fill
  fonts/              # OFL fonts only
  captions.json       # optional caption look, and optional named caption presets
  hooks.json          # optional hook card presets (decision 0013)
  hooks/<preset>.json # one Lottie per hook preset
  viz/                # per-style frames, colours, icons for data-visual templates
  preview.mp4
  README.md
  GUIDE.md            # optional planning guide; the MCP server sends it to agents as a must-follow
```

Planned for v1.0 (first three proposed: Billboard, Layercut, Aurora). See `.claude/skills/add-style`.

Captions are drawn by the engine, not the template. `captions.json` sets the caption look and may
ship named **caption presets** (`defaultPreset` + `presets`) that agents pick by name with
`captions.preset`; see "Caption look" in `docs/styles/slot-contract.md` for every field and limit.
Run `pnpm style:check <id>` before merging a style: among other checks, it fails text on a plate or
pill below 4.5 : 1 contrast and a caption font taller than 1.8 em.

A style may also ship **hook card presets** (`hooks.json` + `hooks/<preset>.json`): a bold title
over the first seconds, picked by name with `style.slots.hook`; see "Hook card" in
`docs/styles/slot-contract.md`. Mural's two hook presets (`pills`, `box`) are **engineering
stand-ins**, labelled "(stand-in)", made under decision 0013 the way decision 0009 allowed for
Mural's template. They are the project's own work and use only Mural's OFL font. The designer's
presets must replace them before any public release.
