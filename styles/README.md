# Styles

One folder per designer-made reel style. The AI fills slots; it never authors motion.

```
styles/<name>/
  template.json       # Lottie export (Bodymovin or Glaxnimate)
  slots.schema.json   # which words, colours, timings the AI may fill
  fonts/              # OFL fonts only
  viz/                # per-style frames, colours, icons for data-visual templates
  preview.mp4
  README.md
  GUIDE.md            # optional planning guide; the MCP server sends it to agents as a must-follow
```

Planned for v1.0 (first three proposed: Billboard, Layercut, Aurora). See `.claude/skills/add-style`.
