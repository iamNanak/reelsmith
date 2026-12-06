# Reelsmith

Open-source, local-first AI reels editor. Hand a raw phone clip to your own AI agent (Claude Code,
Claude Desktop, Codex, OpenCode) and get back a finished, hand-edited-looking vertical video.
Footage never leaves your machine.

Every edit has five layers: cuts, word-by-word captions, motion graphics, sound, camera moves.

## How it works

```
agent ──analyze──▶ transcript + stills
agent ──plan_edit─▶ JSON edit plan (validated by @reelsmith/schema)
agent ──render────▶ local engine: Skia + Lottie templates + FFmpeg ──▶ MP4
agent ──look──────▶ stills of the result, revise until right
```

## Development

Requires Node 22+ and pnpm.

```sh
pnpm install
pnpm check      # format, lint, typecheck, layer rules, tests
pnpm --filter @reelsmith/viewer dev   # live dev viewer at http://localhost:5173
```

See `CLAUDE.md` for layout and rules.

## License

Apache-2.0
