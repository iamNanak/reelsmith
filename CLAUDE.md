# Reelsmith

Open-source, local-first AI reels editor. A user hands a raw phone clip to their own AI agent
(Claude Code, Claude Desktop, Codex, OpenCode) over MCP and gets back a finished vertical video.

Core split: the agent only writes a structured edit plan (`packages/schema`); a deterministic
engine we own turns that plan plus designer templates into pixels.

The plan of record (goal, architecture, build plan, quality targets, risks) is `docs/brief.md`.
Current status is `docs/progress.md`: update it in the same change whenever work merges to `main`.

Before starting a task, check `.claude/skills/` and the Superpowers skills, and follow the matching one.

## How we work

- 2–3 engineers hand workstreams to Claude Code cloud agents and monitor them. Each engineer keeps
  their own worktrees off `main` for checks and small fixes.
- No pull requests: when the engineer monitoring the work says it is ready, the engineer, or Claude
  Code on their go-ahead, merges it straight into `main` and pushes.
- Rebase on `origin/main` at least daily. A red `main` is fixed before anything else merges.

## Project rules

- Open source first. Allowed licenses for bundled code and assets: MIT, BSD, Apache-2.0, ISC,
  Unlicense, OFL, CC0. GPL, AGPL, non-commercial or custom licenses only as optional user downloads.
- Before adding any dependency, search the web for its latest version and license and note both in the commit message.
- You own only your package. Never edit packages/schema; ask the lead.
- Never write animation code for styles; styles are designer Lottie templates with slots.
- Every change re-renders tests/golden and attaches before/after stills before it merges into `main`.

## Layout

| Path               | Owns                                                         |
| ------------------ | ------------------------------------------------------------ |
| `packages/schema`  | Edit-plan and timeline types (zod). The contract. Lead only. |
| `packages/mcp`     | MCP server, tools, composition root (`src/container.ts`)     |
| `packages/analyze` | Transcription, VAD, fillers, face and person masks           |
| `packages/render`  | Skia compositor, Lottie playback, captions, effects          |
| `packages/encode`  | FFmpeg graph builder, audio mix                              |
| `packages/clone`   | Creator style extraction                                     |
| `packages/viz`     | Data visuals (counters, charts, maps, timelines)             |
| `native/`          | Swift Vision helper, prebuilt binaries per OS                |
| `styles/`          | One folder per designer template                             |
| `apps/desktop`     | Optional timeline editor (Phase 3)                           |
| `tests/golden`     | Golden clips and expected renders                            |

## Commands

- `pnpm install` (first step in any new worktree)
- `pnpm check`: format, lint, typecheck, layer rules, tests. Run before every commit.
- `pnpm test`, `pnpm test:golden`, `pnpm typecheck`, `pnpm lint`, `pnpm deps:check`, `pnpm knip`
- `pnpm changeset` to record a version bump for a package change

## Code standards (enforced by ESLint and dependency-cruiser)

See `.claude/skills/code-standards/SKILL.md`. Short version: SOLID, ports and adapters, domain
never does I/O, packages import each other only by package name, functions ≤ 40 lines, files ≤ 300
lines, named exports only, TypeScript strict.
