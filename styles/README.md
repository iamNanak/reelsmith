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
  broll.json          # optional B-roll transitions and looks (decision 0014)
  viz/                # per-style frames, colours, icons for data-visual templates
  preview.mp4
  README.md
  GUIDE.md            # optional planning guide; the MCP server sends it to agents as a must-follow
```

A half-made style (waiting for the designer's files) lives in `styles/_drafts/<name>/`; the
engine ignores that folder, and the style moves up to `styles/<name>/` once `pnpm style:check` passes.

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

### Adding a second-line (translation) design

A bilingual reel draws the translated text as a second line under the spoken words. The engine
only draws it when `captions.json` has a `translation` block, either at the top level (every
preset uses it) or inside a preset (that block replaces the top-level one whole). Without a block,
a plan that draws a translation fails with `CAPTION_TRANSLATION_UNSUPPORTED`, and `list_assets`
says "no second line" for that preset.

1. Add `"translation": { "sizePx": 62, "lineHeight": 1.2, "gapPx": 12, "maxLines": 2, "color": "#FFFFFF", "uppercase": false }`
   to the base look. `sizePx` is at least 60 on the 1920-pixel design height.
2. For a preset whose plate or pill would hide that colour (a yellow box, say), give the preset its
   own `translation` block with a readable colour, and a `gapPx` of at least twice the plate's `padY`.
3. Run `pnpm style:check <id>` (contrast on plates) and look at one frame with a two-line
   translation. Mural's block is the working example.

Field rules are in "Translation block" in `docs/styles/slot-contract.md`.
