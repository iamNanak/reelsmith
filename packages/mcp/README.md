# @reelsmith/mcp

The MCP server an AI agent talks to. Its tools, in the order an agent uses them:

| Tool                  | What it does                                                                                                                                                                                                                                                                             |
| --------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `download_video`      | YouTube link (optional from/to) → the video saved in `sources/youtube/` with the user's own yt-dlp; then `analyze` its path (a job: waits ~40 s, else a jobId for `job_status`)                                                                                                          |
| `analyze`             | Clip → analysisId, numbered transcript (`[0.4s] 0:Nobody 1:tells 2:~um`), suggested cuts, stills                                                                                                                                                                                         |
| `story`               | Script (no footage) → analysisId of a moving colour backdrop, timed words, visual moments, starter plan                                                                                                                                                                                  |
| `list_assets`         | Style ids (with caption and hook card presets), visual templates, LUTs, sounds, music, profiles, canvases                                                                                                                                                                                |
| `find_visual_moments` | analysisId → numbers, comparisons and lists in the transcript, with a suggested visual template                                                                                                                                                                                          |
| `find_icon`           | A few plain words ("money", "rocket launch", Hinglish too) → Lucide icons as `icon:<name>` and emoji as `emoji:<char>` for a visual's glyph field                                                                                                                                        |
| `clone_style`         | 3–5 local reels + a name → a saved style profile (plans use it as `style.profileId`)                                                                                                                                                                                                     |
| `plan_edit`           | Checks an edit plan and saves it → planId, or every problem with a path and a hint                                                                                                                                                                                                       |
| `revise`              | planId + edit commands (`add_cut`, `set_grade`, `auto_motion`, …) → new planId, as one undo step                                                                                                                                                                                         |
| `undo` / `redo`       | Steps through a clip's revisions (kept on disk across restarts) → the planId to render                                                                                                                                                                                                   |
| `render`              | planId (+ `enhanceAudio`, `censor`) → one MP4 per canvas in `REELSMITH_HOME`, or a jobId past the wait budget. Social look options, all off by default: `emojis` (`off`/`auto`, `emojiOverrides`), `transitions` (`none`/`auto`/a kind), `autoColour` (`off`/`on`, `colourStrength` 0–1) |
| `render_draft`        | planId + 6–10 s window → a low-res MP4 of the reel's own frames there, plus the reel's audio master (Studio preview)                                                                                                                                                                     |
| `job_status`          | Long-polls a job (state, stage, %, outputs, warnings or error); `cancel: true` stops it                                                                                                                                                                                                  |
| `look`                | JPEG frames of a finished reel (`canvas` picks the shape), labelled with time and caption word                                                                                                                                                                                           |
| `export_subtitles`    | Finished render's jobId → `take1.srt` (and `.vtt` on request) beside the reel, from the spoken words                                                                                                                                                                                     |
| `export_project`      | Finished render's jobId → FCPXML, Premiere XML, a transparent graphics overlay and the SRT beside the reel                                                                                                                                                                               |
| `brand_vocabulary`    | Lists or changes the user's brand terms; `plan_edit` spells them right in every new plan                                                                                                                                                                                                 |
| `find_broll`          | analysisId (+ planId) → lines worth B-roll: your own pictures and clips, CC0/public-domain photos, previews                                                                                                                                                                              |
| `get_broll`           | Picked ids (+ planId) → files on disk (with provenance), `photo` or `video` visuals and the `add_visual` commands                                                                                                                                                                        |
| `plan_broll`          | analysisId (+ planId, cadence) → a director's B-roll table per line (treatment, route, on screen, timing, why)                                                                                                                                                                           |
| `source_broll`        | Approved beats → ready `add_visual` commands, receipt cards from real public posts, picture candidates                                                                                                                                                                                   |
| `find_footage`        | Long videos in the B-roll folder → shots per file (scene cuts; black, fading, still and title stretches left out), thumbnails, in-points                                                                                                                                                 |
| `check_broll`         | planId (+ render jobId) → covers opaque, overlays off the face, rhythm, and a 1 frame/s contact sheet                                                                                                                                                                                    |
| `find_clips`          | analysisId (+ `prompt`, `length`, `maxClips`, `allowOverlap`, `weights`) → ranked, graded clip spans                                                                                                                                                                                     |
| `clip_frames`         | analysisId + clipId → keyframes of the clip's shots, for the agent to describe                                                                                                                                                                                                           |
| `update_clips`        | Saves the agent's titles, descriptions, hashtags, scene notes and rank on found clips                                                                                                                                                                                                    |
| `clip_to_plan`        | analysisId + clipId (+ `canvases`, `styleId`, `title`, `hook`, `trimFillers`, `cover`) → a normal planId                                                                                                                                                                                 |

Long calls work as jobs plus long-polling; see `docs/decisions/0002-mcp-long-calls.md`.

### Clip finder (long video → shorts)

`analyze` → `find_clips` → (`clip_frames` → `update_clips`) → `clip_to_plan` → `render`. Spans start
and end on sentence boundaries (punctuation, or a pause of 0.9 s or more; a clip never opens on a
lowercase word), padded into silence by VAD, never mid-word, non-overlapping unless
`allowOverlap`. `length` is `auto` (12–90 s) or `0-30s`, `30-60s`, `60-90s`, `90s-3m`, `3-5m`. A
`prompt` is matched by keywords against the transcript (no LLM); on-topic clips win and off-topic
ones are dropped when any matches. The virality score is deterministic (`domain/virality.ts`):
Hook (first 3 s), Flow and Value graded A–F with a one-line reason each, weighted 0.4/0.3/0.3
(`weights` overrides); Trend is never scored and shows "—". The first call runs a `shots` job
(FFmpeg scene detection plus keyframes, cached in `shots.json`). Titles, descriptions, hashtags and
scene notes come from the agent (the `clip_copy` prompt gives the rules); the engine calls no
LLM. `clip_to_plan` cuts everything outside the clip, so render, Studio, revise and auto-motion
work unchanged; with `cover` the render also writes `<reel> cover.jpg` (the best-face keyframe
with the title drawn as the hook card). Clip reels are named after the clip: `talk c12-87.mp4`.
A span whose words nearly repeat a picked clip (two-word runs, more than 40 % of the shorter one
shared) is skipped and counted under "repeats skipped", so a talk given twice yields one clip.

**Long videos** (over 3 minutes, up to 3 hours; `docs/decisions/0016-long-sources.md`). `analyze`
runs whisper, VAD and the shot scan in 10-minute windows that overlap by 10 s, one window at a time
(flat memory), saving each window so a stopped job resumes; `job_status` shows `transcribe 4/12`
and `shots 4/12`. Pass `language` when known: English uses `whisper-base.en`. No person mask or
face track is made for the whole video. `plan_edit` refuses it (`SOURCE_TOO_LONG`); `clip_to_plan`
first runs a `cut` job: the clip plus 1 s each side is cut into its own MP4 (stream copy from a
keyframe within 3 s, else re-encoded with the OS encoder), analysed like any clip (masks, face
track), and the plan is made on that file. A clip over 3 minutes cannot become a reel.

### Story mode (`story`)

For a topic or a script with no footage. The agent writes the script; `story` makes a 30 fps
1080×1920 backdrop clip (a three-colour gradient turning slowly at a fixed speed, colours picked
from the style) in `.work/<storyId>/<title>.mp4`, and saves an ordinary analysis for it, so
`plan_edit`, `revise`, `render` and `look` work unchanged. Words are timed at a fixed reading pace
(`pace`, 120–220 words per minute, default 160; 250 ms more at a comma, 450 ms at a sentence end,
numbers timed as spoken), 0.5 s in, with 1 s at the end. A paced story has no suggested cuts, no
person mask and no face track. With `voiceoverPath` (the user's own local recording) the backdrop
carries the voice and the normal analyzer times the words with whisper. A story is at most 3 minutes
(about 430 words at 160 wpm).

### Subtitle files (`export_subtitles`)

Pure text work, no re-render and no change to the plan: it takes a finished render's `jobId`,
loads that render's plan and analysis (a story reel works the same), and writes the spoken words
as `.srt` (default) and, with `formats: ["srt","vtt"]`, `.vtt`, next to the reel's first output
(`take1 (2).mp4` → `take1 (2).srt`; a multi-canvas job gets one file, named after the first).
The text is what the captions show (cuts, overrides, replace rules), never upper-cased, built even
when `captions.enabled` is false. Errors: `JOB_NOT_FOUND` (no such job), `JOB_NOT_RENDER` (the job
is not a render), `JOB_NOT_FINISHED` (still running, failed, cancelled, or no reel report),
`PLAN_NOT_FOUND` (the render's plan is gone), `ANALYSIS_NOT_FOUND` (its analysis is gone),
`PATH_OUTSIDE_HOME` (the reel sits outside `REELSMITH_HOME`; nothing is written),
`SUBTITLES_EMPTY` (no spoken words kept; nothing is written), `SUBTITLES_UNAVAILABLE` (this engine
build has no subtitle maker). Running it again rewrites the same bytes.

With `translation: true` it also writes the plan's `captions.translation` as `take1.<lang>.srt`
(and `.vtt` when asked) beside `take1.srt`, `lang` verbatim (`take1.en.srt`, `take1.pt-BR.vtt`):
one cue per translation segment, lined up with the spoken file, whose cues break at the segment
boundaries whenever the plan has a translation (drawn or `show: false`). `SUBTITLES_NO_TRANSLATION`
when the plan has none (nothing is written); `SUBTITLE_CUE_LONG` warnings (in the reply and in
`structured.warnings`) name a segment over 7 s or two lines of 42 characters, which is written
whole.

### Editor project (`export_project`)

A job (`ej-…`): a finished render's `jobId` (+ `overlay`, default true; `force`) → beside the reel's
first output `take1.fcpxml` (FCPXML 1.10: Final Cut Pro 10.6+, DaVinci Resolve 18+),
`take1 premiere.xml` (xmeml 4: Premiere Pro, Resolve), `take1 overlay.mov` and `take1.srt`. Both
timelines are the reel's canvas size and exact frame rate; track 1 is the original clip cut into
the kept spans with encode's own `frameSpans` (so every cut lands on the frame the reel kept),
filled to the canvas (FCPXML `adjust-conform fill`, Premiere Basic Motion cover scale); track 2
(FCPXML lane 1) is the overlay over the whole sequence; the FCPXML also carries the captions as
switched-off Basic Titles on lane 2 to restyle. The overlay is render's passes drawn graphics-only
(`graphicsOnly`) over transparency (captions, featured words, hook card, visuals; the person mask
still erases what sits behind the speaker), encoded by encode's `openOverlayEncoder` as ProRes 4444
with alpha (`prores_ks`, LGPL, in every FFmpeg build), no sound. Not carried: camera moves,
reframing (bar crop, blurred fill, face-follow crop), colour grade, music, sound effects and the
loudness pass. The timelines point at the clip where it was analysed. Errors: those of
`export_subtitles` for the jobId, `EXPORT_UNAVAILABLE` (no exporter or no export worker), and the
overlay's encode errors (`ENCODE_FAILED`, `OUTPUT_INVALID`, `DISK_FULL`, `ABORTED`). Re-running with
`force` rewrites the same files.

Manual follow-up (not yet done): upload the golden clip's SRT to YouTube (unlisted) and to
LinkedIn, and confirm the timing and the Devanagari text display correctly.

## Status

The server runs the real engine by default: @reelsmith/analyze (ffprobe, whisper, person masks:
Apple Vision on macOS and ONNX elsewhere, ONNX face track everywhere), render (captions, style
cues, camera moves, data visuals from @reelsmith/viz) and encode (ffmpeg, the OS's H.264 encoder,
LUT grades and sound effects from encode's bundled assets), plus @reelsmith/clone for
`clone_style` and @reelsmith/edit for `revise`. Every canvas in `plan.canvases` gets its own file;
9:16 output is the same as Phase 1's. It needs:

| Needs                                                                      | When it is missing                                                       |
| -------------------------------------------------------------------------- | ------------------------------------------------------------------------ |
| `ffmpeg` + `ffprobe` with VideoToolbox (`brew install ffmpeg`)             | The server still starts; every tool answers `TOOL_MISSING` with the hint |
| `whisper-cli` + `whisper-vad-speech-segments` (`brew install whisper-cpp`) | `analyze` answers `TOOL_MISSING` with the hint                           |
| A whisper model and a Silero VAD model                                     | `analyze` answers `MODEL_MISSING` with the download command              |
| The Vision helper (`native/vision/scripts/build-release.sh`), macOS        | The ONNX person masker is used instead                                   |
| ONNX models (`pnpm --filter @reelsmith/analyze models:fetch`, about 1 MB)  | `analyze` warns with that command; no face track (or no person mask)     |
| encode's assets (`assets:generate`, `sfx:import` in `@reelsmith/encode`)   | `render` answers `LUT_MISSING` / `SFX_MISSING` with that command         |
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

It builds the server, starts `dist/main.js` over stdio, and calls the five core tools as an agent would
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
claude mcp add reelsmith --env REELSMITH_STYLES_DIR="$PWD/styles" \
  --env REELSMITH_MODELS_DIR="$PWD/models" \
  -- node "$PWD/packages/mcp/dist/main.js"
```

Then: "make ~/Desktop/take1.mov into a Mural reel". (`packages/render/test/fixtures/static-style`
holds the test-only `billboard-fixture` style.) Check it with `claude mcp list`; remove it with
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

| Variable                        | Default               | Meaning                                                                              |
| ------------------------------- | --------------------- | ------------------------------------------------------------------------------------ |
| `REELSMITH_HOME`                | `~/Movies/Reelsmith`¹ | Finished reels; working files in `.work/` inside it                                  |
| `REELSMITH_WAIT_MS`             | `40000`               | How long `analyze`/`render`/`job_status` wait before returning a jobId (max 55000)   |
| `REELSMITH_FAKE`                | unset                 | `1` = fake engine (see Status)                                                       |
| `REELSMITH_STYLES_DIR`          | repo `styles/`        | Folder of style folders (`<id>/template.json`, `slots.schema.json`)                  |
| `REELSMITH_MODELS_DIR`          | unset                 | Whisper/VAD/ONNX models, searched before the per-user models folder                  |
| `REELSMITH_VISION_BIN`          | repo build, then PATH | The Apple Vision helper                                                              |
| `REELSMITH_FAKE_STEP_MS`        | `100`                 | Fake engine speed: pause per progress step (20 steps per fake render)                |
| `REELSMITH_BROLL_DIR`           | `<home>/B-roll`       | Your own B-roll (JPEG/PNG/WebP, MP4/MOV clips; a `name.txt` next to one adds words)  |
| `REELSMITH_BROLL_WEB`           | on                    | `0` = no web picture search; `find_broll` uses only your folder                      |
| `REELSMITH_FOOTAGE_MAX_UPSCALE` | `1.3`                 | How far a footage shot may be blown up before it is marked soft and never used (1–4) |
| `REELSMITH_META_TOKEN`          | unset                 | A Meta app token: turns on Instagram receipts (oEmbed); without it they are refused  |

¹ `~/Videos/Reelsmith` on Windows and Linux. Paths may be POSIX (`/…`, `~/…`) or Windows
(`C:\…`, `C:/…`, `\\server\share\…`, `~\…`) on any OS.

## Files it writes

```
<REELSMITH_HOME>/take1.mp4                         finished 9:16 reel ("take1 (2).mp4" if taken)
<REELSMITH_HOME>/take1 16x9.mp4                    other canvases (one copy number for the set)
<REELSMITH_HOME>/take1.mp4.part                    while rendering; removed on failure/cancel
<REELSMITH_HOME>/take1.srt, take1.vtt              from export_subtitles; named after the job's first output
<REELSMITH_HOME>/take1.<lang>.srt                   from export_subtitles with translation: true
<REELSMITH_HOME>/take1.fcpxml, take1 premiere.xml   from export_project (Final Cut / Resolve, Premiere)
<REELSMITH_HOME>/take1 overlay.mov                  from export_project: graphics only, ProRes 4444 + alpha
<REELSMITH_HOME>/sources/youtube/<id>[ from-to].mp4  download_video: a YouTube video (or part), never overwritten
<REELSMITH_HOME>/sources/youtube/<id>[ from-to].mp4.json  its link, title, channel, licence, range, yt-dlp version
<REELSMITH_HOME>/.work/downloads/<key>/             yt-dlp's partial files while downloading (kept to resume, removed on cancel)
<REELSMITH_HOME>/.work/<analysisId>/analysis.json
<REELSMITH_HOME>/.work/<analysisId>/plan-<hash>.json
<REELSMITH_HOME>/.work/<analysisId>/revisions.json   revise/undo/redo history (plan ids)
<REELSMITH_HOME>/.work/<analysisId>/face-track.json  written by analyze; render aims moves with it
<REELSMITH_HOME>/.work/<analysisId>/shots.json       scene cuts and keyframes (keyframes/*.jpg)
<REELSMITH_HOME>/.work/<analysisId>/clips.json       find_clips results plus the agent's notes
<REELSMITH_HOME>/.work/<analysisId>/chunks/          a long video's per-window words (resume)
<REELSMITH_HOME>/.work/<analysisId>/shot-chunks/     a long video's per-window scene cuts (resume)
<REELSMITH_HOME>/.work/<analysisId>/cuts/<clipId>/   a long video's clip, cut out for clip_to_plan
<REELSMITH_HOME>/.work/<analysisId>/clip-plans.json  planId → clip and cover, for clip_to_plan plans
<REELSMITH_HOME>/talk c12-87.mp4, talk c12-87 cover.jpg   a clip's reel and its cover
<REELSMITH_HOME>/.work/styles/<profileId>.json       style profiles from clone_style
<REELSMITH_HOME>/.work/brand-vocabulary.json        brand terms from brand_vocabulary
<REELSMITH_HOME>/.work/drafts/                      render_draft windows (.mp4), audio masters (.m4a), .json meta;
                                                    LRU 512 MB / 300 files, older than 24 h removed at start
<REELSMITH_HOME>/.work/jobs/<jobId>.json            job records, shared by every server process
<REELSMITH_HOME>/.work/engine.lock                  one heavy job at a time on this machine
<REELSMITH_HOME>/.work/logs/mcp.log                 JSON lines (also on stderr)
<assets>/emoji/noto/emoji_u<code>.png               Noto Emoji pack (Apache-2.0), install_assets emoji:noto
<assets>/broll/openverse/<uuid>.jpg                 a CC0/public-domain picture from get_broll (15 MB max)
<assets>/broll/openverse/<uuid>.json                its provenance: licence, creator, source page, URL, date
<REELSMITH_HOME>/.work/broll-plans/<bp-id>.json     plan_broll's director plan, read by source_broll
<assets>/footage/<key>/index.json                   shots of one B-roll folder video; key = size, mtime, first/last MiB
<assets>/footage/<key>/shot-<ms>.jpg                its thumbnail per shot (320 px wide)
<assets>/receipts/<platform>-<sha12>.json           a receipt's provenance: URL, platform, fetch time, method, fields
<REELSMITH_HOME>/.work/broll-research/<rr-id>.json  research_broll's beats, searches, candidates, windows, approvals
<REELSMITH_HOME>/.work/broll-research/<rr-id>/      approved proxies and sections (the user's own yt-dlp)
<REELSMITH_HOME>/take1 credits.txt                  write_broll_credits: creators, URLs, moments, permission note
```

### B-roll director (`plan_broll` → `source_broll` → `check_broll`)

The flow is plan → approve → source → place → check. `plan_broll` splits the transcript into
lines and gives each a treatment and a source route by meaning: numbers and lists become our own
graphics from the speaker's words, a named claim or announcement becomes a receipt, a name an
entity picture, a concrete thing a CC0 photo, personal opinions stay on the speaker. Missing data
is never guessed: such a beat says what it needs. The cadence (`calm`, `reel`, `dense`, or
numbers) keeps the speaker first and last, covers 2.5–7 s and never back to back, and no
speaker-only stretch past 7 s; the rhythm rules are ported from iart.ai's talking-head-b-roll
(MIT, see `THIRD_PARTY_NOTICES.md`). Full-screen cards use the opaque `cover` theme.

Receipts come only from public data, through the `ReceiptSource` port (one reader per platform):
X and YouTube oEmbed, Reddit's `.json`, OpenGraph / Twitter card / JSON-LD metadata for news,
blogs, Threads and LinkedIn (robots.txt first), Instagram oEmbed only with `REELSMITH_META_TOKEN`,
Discord never (only a chat the user pastes, other names hidden). No logins or cookies, a generic
user agent, calls to one host 1 s apart, one retry. The text is quoted, cut only with an
ellipsis; a failed fetch means the text is unknown. AI-generated B-roll is off
(`docs/proposals/broll-generation.md`); page screenshots are a proposal
(`docs/proposals/broll-page-capture.md`).

Long videos in the user's B-roll folder (a trailer, news footage) are mined for shots: one
`scdet` pass (LGPL ffmpeg, analyze's `sceneDetectArgs`) for the cuts and one pass of 96×54 grey
frames for brightness, motion and text-on-dark; black and fading edges are trimmed, near-still
stretches and shots under 1.75 s left out, title cards kept but used only on a line that names the
file, long takes split at 6 s. The index runs in the background, one video at a time, cached by
file key; `source_broll` and `find_footage` wait for it a while and list the rest as pending.
Sudden picture jumps scdet misses count as cuts too. On each shot's first, middle and last
samples, letterbox bars, burned-in subtitles or banners along the bottom and still, detailed
corners (logos, while the shot moves) are measured and cropped off (`crop` on the visual); a shot
left with under 55% of its height is dropped. Wide footage stays wide: a 4:3 window across a white
frame (`onWhite`); a shot whose kept band would be blown up more than 1.3x
(`REELSMITH_FOOTAGE_MAX_UPSCALE`, 1–4) is marked soft and never used.
When the folder has shots, `source_broll` cuts each picture beat into 1.5–3 s pieces (sized to
what most shots hold) and gives each a shot (tags from the file and folder names and notes first;
no shot used twice in a reel, pieces with none left stay on the speaker), started mid-shot clear
of its cuts, as a muted `video` visual. The first link in a video's notes file is its original
URL; a render that uses footage writes `<reel> credits.txt` beside the reel (source file, moment
used, link or "original URL unknown"). Before a window is used, Apple Vision
(`reelsmith-vision text`, macOS) reads its first, middle and last frames at full size: text
inside the picture moves or tightens the crop (55% height and the upscale limit kept), or the
window is dropped and the next shot tried; a title card keeps its text. Off macOS or without the
helper the text is not checked, and `source_broll` says so. Shots carry no content tags and the subject is not tracked:
no on-device image tagger ships, so centring is the crop's job only.

Web pictures come only from Openverse (`api.openverse.org`, anonymous, at most one call every
0.7 s, `license=cc0,pdm`), and the licence is checked again before each download. Nothing about
the user or the clip is sent; the search words are the transcript words find_broll lists.

stdout is the MCP protocol and nothing else; a test spawns `dist/main.js` and checks every stdout
line is JSON-RPC.

## Layout

- `src/domain/` pure rules: path resolution, config, issue and transcript formatting, job state
  machine, capability checks, look limits.
- `src/ports/` interfaces for the engine (`ClipAnalyzer`, `ReelRenderer`, `SlotValidator`,
  `StyleCatalog`, `FrameGrabber`, `AssetCatalog`, `VisualCatalog`, `StyleLearner`, `BrollProbe`, `DraftRenderer`) and infrastructure (`JobStore`, `EngineLock`, `WorkStore`, `DraftStore`, `DraftInputs`,
  `FileInspector`, `Clock`, `Logger`).
- `src/application/` use cases: `planEdit`, `revisePlan`/`stepRevision`, `submitAnalyze`,
  `submitRender`, `submitClone`, the job queue.
- `src/adapters/` file system, lock, logger, fakes, and `tools/` (one file per MCP tool).
- `src/container.ts` and `src/container-real.ts`: the composition root, the only files that pick
  adapters. `src/adapters/real/` has one adapter per engine port.
- `test/contract/`: one contract suite per engine port, run on the fakes (`fakes.test.ts`) and on
  the real engine (`test/integration/real-contracts.int.test.ts`).
