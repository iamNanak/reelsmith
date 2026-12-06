# @reelsmith/mcp

The MCP server an AI agent talks to. Five tools, in the order an agent uses them:

| Tool         | What it does                                                                                     |
| ------------ | ------------------------------------------------------------------------------------------------ |
| `analyze`    | Clip → analysisId, numbered transcript (`[0.4s] 0:Nobody 1:tells 2:~um`), suggested cuts, stills |
| `plan_edit`  | Checks an edit plan and saves it → planId, or every problem with a path and a hint               |
| `render`     | planId → MP4 in `REELSMITH_HOME`, or a jobId if it takes longer than the wait budget             |
| `job_status` | Long-polls a job (state, stage, %, output or error); `cancel: true` stops it                     |
| `look`       | JPEG frames of a finished reel, labelled with time and the caption word on screen                |

Long calls work as jobs plus long-polling; see `docs/decisions/0002-mcp-long-calls.md`.

## Status

The engine packages (analyze, render, encode) are being built. Until they are wired in, run the
server with **`REELSMITH_FAKE=1`**: a fake analyzer returns `docs/examples/billboard-analysis.json`
for any clip, and a fake renderer writes a short `testsrc` MP4 (or a placeholder file when ffmpeg
is missing). Without `REELSMITH_FAKE=1` every tool answers `ENGINE_NOT_WIRED` with that hint.

## Register in Claude Code

```sh
pnpm install
pnpm --filter @reelsmith/mcp... build     # builds schema and mcp into dist/
claude mcp add reelsmith --env REELSMITH_FAKE=1 -- node "$PWD/packages/mcp/dist/main.js"
```

Then, in Claude Code: "make ~/Desktop/take1.mov into a Billboard short". Check it is connected with
`claude mcp list`; remove it with `claude mcp remove reelsmith`. Codex and OpenCode registration
will be added after the host checks in decision 0002.

## Settings (environment variables)

| Variable                 | Default              | Meaning                                                                            |
| ------------------------ | -------------------- | ---------------------------------------------------------------------------------- |
| `REELSMITH_HOME`         | `~/Movies/Reelsmith` | Finished reels; working files in `.work/` inside it                                |
| `REELSMITH_WAIT_MS`      | `40000`              | How long `analyze`/`render`/`job_status` wait before returning a jobId (max 55000) |
| `REELSMITH_FAKE`         | unset                | `1` = fake engine (see Status)                                                     |
| `REELSMITH_FAKE_STEP_MS` | `100`                | Fake engine speed: pause per progress step (20 steps per fake render)              |

## Files it writes

```
<REELSMITH_HOME>/take1.mp4                         finished reel ("take1 (2).mp4" if taken)
<REELSMITH_HOME>/take1.mp4.part                    while rendering; removed on failure/cancel
<REELSMITH_HOME>/.work/<analysisId>/analysis.json
<REELSMITH_HOME>/.work/<analysisId>/plan-<hash>.json
<REELSMITH_HOME>/.work/jobs/<jobId>.json            job records, shared by every server process
<REELSMITH_HOME>/.work/engine.lock                  one heavy job at a time on this machine
<REELSMITH_HOME>/.work/logs/mcp.log                 JSON lines (also on stderr)
```

stdout is the MCP protocol and nothing else; a test spawns `dist/main.js` and checks every stdout
line is JSON-RPC.

## Layout

- `src/domain/` pure rules: path resolution, config, issue and transcript formatting, job state
  machine, capability checks, look limits.
- `src/ports/` interfaces for the engine (`ClipAnalyzer`, `ReelRenderer`, `SlotValidator`,
  `StyleCatalog`, `FrameGrabber`) and infrastructure (`JobStore`, `EngineLock`, `WorkStore`,
  `FileInspector`, `Clock`, `Logger`).
- `src/application/` use cases: `planEdit`, `submitAnalyze`, `submitRender`, the job queue.
- `src/adapters/` file system, lock, logger, fakes, and `tools/` (one file per MCP tool).
- `src/container.ts` the composition root: the only file that picks adapters.
