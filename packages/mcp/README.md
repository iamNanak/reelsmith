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

The server runs the real engine by default: @reelsmith/analyze (ffprobe, whisper, Apple Vision
person masks), render (captions and style cues) and encode (ffmpeg, VideoToolbox). It needs:

| Needs                                                                      | When it is missing                                                       |
| -------------------------------------------------------------------------- | ------------------------------------------------------------------------ |
| `ffmpeg` + `ffprobe` with VideoToolbox (`brew install ffmpeg`)             | The server still starts; every tool answers `TOOL_MISSING` with the hint |
| `whisper-cli` + `whisper-vad-speech-segments` (`brew install whisper-cpp`) | `analyze` answers `TOOL_MISSING` with the hint                           |
| A whisper model and a Silero VAD model                                     | `analyze` answers `MODEL_MISSING` with the download command              |
| The Vision helper (`native/vision/scripts/build-release.sh`)               | Only a logged warning: the clip gets `person mask: unavailable`          |
| A style folder (see `REELSMITH_STYLES_DIR`)                                | `plan_edit` lists no styles and reports `STYLE_NOT_FOUND`                |

Billboard v0 is not designed yet, so for now point `REELSMITH_STYLES_DIR` at render's test style
(`packages/render/test/fixtures/static-style`, style id `billboard-fixture`). The repo's
`styles/` folder is the default; the server never falls back to test fixtures on its own.

`REELSMITH_FAKE=1` runs fake engines instead (no binaries or models needed): a fake analyzer
returns `docs/examples/billboard-analysis.json` for any clip, and a fake renderer writes a short
`testsrc` MP4. The tool tests always use it.

## Try it: `pnpm mcp:smoke`

```sh
REELSMITH_STYLES_DIR=packages/render/test/fixtures/static-style \
  pnpm mcp:smoke tests/golden/clips/talking-head-01/clip.webm --style billboard-fixture --language en
```

It builds the server, starts `dist/main.js` over stdio, and calls the five tools as an agent would
(analyze → plan_edit with suggested cuts and the longest kept word featured → render → job_status →
look). It prints the time per stage, the output path and the golden checks, and exits 1 on a
failure. `--still out.jpg` saves one `look` frame.

## Register the server

```sh
pnpm install
pnpm --filter @reelsmith/mcp... build     # builds mcp and the engine packages into dist/
```

Claude Code:

```sh
claude mcp add reelsmith --env REELSMITH_STYLES_DIR="$PWD/packages/render/test/fixtures/static-style" \
  -- node "$PWD/packages/mcp/dist/main.js"
```

Then: "make ~/Desktop/take1.mov into a short". Check it with `claude mcp list`; remove it with
`claude mcp remove reelsmith`.

Codex (`~/.codex/config.toml`) and OpenCode (`opencode.json`), not yet tried by hand (the host
checks in decision 0002 are still open):

```toml
[mcp_servers.reelsmith]
command = "node"
args = ["/path/to/reelsmith/packages/mcp/dist/main.js"]
env = { REELSMITH_STYLES_DIR = "/path/to/reelsmith/packages/render/test/fixtures/static-style" }
```

```json
{
  "mcp": {
    "reelsmith": {
      "type": "local",
      "command": ["node", "/path/to/reelsmith/packages/mcp/dist/main.js"],
      "environment": {
        "REELSMITH_STYLES_DIR": "/path/to/reelsmith/packages/render/test/fixtures/static-style"
      },
      "enabled": true
    }
  }
}
```

## Settings (environment variables)

| Variable                 | Default               | Meaning                                                                              |
| ------------------------ | --------------------- | ------------------------------------------------------------------------------------ |
| `REELSMITH_HOME`         | `~/Movies/Reelsmith`  | Finished reels; working files in `.work/` inside it                                  |
| `REELSMITH_WAIT_MS`      | `40000`               | How long `analyze`/`render`/`job_status` wait before returning a jobId (max 55000)   |
| `REELSMITH_FAKE`         | unset                 | `1` = fake engine (see Status)                                                       |
| `REELSMITH_STYLES_DIR`   | repo `styles/`        | Folder of style folders (`<id>/template.json`, `slots.schema.json`)                  |
| `REELSMITH_MODELS_DIR`   | unset                 | Whisper/VAD models, searched before `~/Library/Application Support/Reelsmith/models` |
| `REELSMITH_VISION_BIN`   | repo build, then PATH | The Apple Vision helper                                                              |
| `REELSMITH_FAKE_STEP_MS` | `100`                 | Fake engine speed: pause per progress step (20 steps per fake render)                |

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
- `src/container.ts` and `src/container-real.ts`: the composition root, the only files that pick
  adapters. `src/adapters/real/` has one adapter per engine port.
- `test/contract/`: one contract suite per engine port, run on the fakes (`fakes.test.ts`) and on
  the real engine (`test/integration/real-contracts.int.test.ts`).
