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

## Status

Early development: the engine parts are built and tested, but a reel cannot be made end to end
yet. See [`docs/progress.md`](docs/progress.md).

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
