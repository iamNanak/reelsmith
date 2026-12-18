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

## The reelsmith skill

[`skills/reelsmith`](skills/reelsmith/SKILL.md) is a skill for your agent that runs the whole job
around these tools: finding a topic worth posting, researching it, writing the script, mapping
words to visuals, checking the frames and writing the post for each platform. To use it with
Claude Code, copy or link the folder into `~/.claude/skills/`; other agents that read `SKILL.md`
folders take it the same way. The router sends the agent to five smaller skills when a job needs
them, so install all six folders:
[`reelsmith`](skills/reelsmith/SKILL.md), [`reelsmith-captions`](skills/reelsmith-captions/SKILL.md),
[`reelsmith-visuals`](skills/reelsmith-visuals/SKILL.md),
[`reelsmith-broll`](skills/reelsmith-broll/SKILL.md),
[`reelsmith-story`](skills/reelsmith-story/SKILL.md) and
[`reelsmith-launch`](skills/reelsmith-launch/SKILL.md).
In Studio, the **Skills** tab adds it (and the other skills in `skill-store/`) to Claude Code,
Codex or OpenCode in one click.

## Use it

Requires Node 22+ and pnpm. Build the server once, then register it with Claude Code:

```sh
pnpm install
pnpm --filter @reelsmith/mcp... build
claude mcp add reelsmith \
  --env REELSMITH_STYLES_DIR="$PWD/styles" \
  --env REELSMITH_MODELS_DIR="$PWD/models" \
  -- node "$PWD/packages/mcp/dist/main.js"
```

Then ask: "make ~/Desktop/take1.mov into a Mural reel". Rebuild after pulling new code. Other
agents (Claude Desktop, Codex, OpenCode) are in [`packages/mcp/README.md`](packages/mcp/README.md).

## Status

Early, but a reel can be made end to end: a 30 s talking-head clip becomes a finished Mural reel
in under 30 s on an M5. The one bundled style, Mural, is an engineering stand-in until a
designer's template replaces it. See [`docs/progress.md`](docs/progress.md).

## Sample videos

Ten openly licensed sample clips (talking heads, pauses and fillers, Hinglish, noisy rooms, two
speakers) are published as assets of the GitHub release `golden-clips-v1`. Fetch them with:

```sh
pnpm golden:fetch   # saves into tests/golden/clips/ and checks each sha256
```

They are third-party works under their own licences (CC BY, CC BY-SA, public domain); see
[`tests/golden/ATTRIBUTION.md`](tests/golden/ATTRIBUTION.md). Three more clips used in our tests
cannot be re-shared; the script prints where to download them.

> **Use your own videos for real results.** The samples are web clips, mostly horizontal and
> low resolution, chosen to exercise edge cases. Reelsmith is tuned for vertical phone footage
> of you talking to the camera. [`tests/golden/CLIPS.md`](tests/golden/CLIPS.md) lists the kinds of
> clips worth recording.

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
