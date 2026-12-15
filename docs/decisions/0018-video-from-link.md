# 0018: Reels from a YouTube link

**Status:** proposed on 2026-12-15 (branch `feat/video-link`), for the leads to accept. Not merged yet.

## Context

Reelsmith only read files on the user's computer. People who want shorts from a podcast, a talk or
their own channel's video first have to download it by hand. The user's agent (over MCP) and the
Studio should be able to take a YouTube link instead, then use the flow that already exists: for a
short video `analyze`, plan, render; for a long one `analyze`, `find_clips`, `clip_to_plan`, render
(0016).

Three gaps stood in the way:

1. The B-roll downloader (0014) fetches video only, with no sound, and runs inside one 40 s tool
   call. A talk needs sound and many minutes.
2. There was no place to keep a downloaded source, and no record of where it came from.
3. The Studio always made a whole-video starter plan on open, which `plan_edit` refuses past
   180 s (`SOURCE_TOO_LONG`). Most YouTube videos are longer.

## Decision

1. **YouTube only.** `download_video { url, from?, to? }` takes `youtube.com/watch?v=`, `m.` and
   `music.` hosts, `youtu.be/`, `/shorts/`, `/live/` and `/embed/` links. We read the 11-character
   video ID and rebuild `https://www.youtube.com/watch?v=<id>` ourselves, and hand yt-dlp only that
   URL, after `--`. Extra parts (`&t=`, `&list=`, `&si=`) are dropped, so one video is downloaded.
   What the user typed can never reach yt-dlp as an option or point it at another site.
2. **The user's own yt-dlp, never bundled.** yt-dlp builds contain GPL parts, so (as with B-roll) we
   only run one the user installed. `findBinary` looks for `yt-dlp`; `ffmpeg` and `deno` are
   optional. Without ffmpeg the download is a single file with sound (`LINK_LOW_QUALITY` warning)
   and a part of a video is refused (`LINK_RANGE_NEEDS_FFMPEG`). With deno, it is passed as
   yt-dlp's JavaScript runtime, which YouTube needs for full support. A missing yt-dlp is
   `DOWNLOADER_MISSING`, separate from B-roll's code and with the same install hint.
3. **Never cookies, never sign-in.** We do not use `--cookies-from-browser` or any cookie file.
   Reading a browser's cookie store is a privacy problem, and yt-dlp's own docs warn that the
   YouTube account can be banned. A video that needs sign-in gets a clear error instead.
4. **No ownership check (the product owner's decision, 2026-12-15).** Reelsmith does not ask
   whether the user owns the video and has no confirmation step. Downloading other people's videos
   breaks YouTube's terms of service; that risk is the user's and is recorded here on purpose. One
   courtesy only: when the video's licence is Creative Commons Attribution, the reply adds a
   `LINK_CREDIT` line ("credit: title by channel, link (CC BY)"). It never blocks anything.
5. **Format.** Best video up to 1080 on the shorter side (`-S res:1080`, so vertical videos get
   1080x1920; `height<=1080` picked 202x360), H.264 and the video's original-language audio
   (YouTube has AI-dubbed tracks), merged into mp4. `--max-filesize 8G` is the last guard.
6. **A range.** `from` and `to` (seconds, `mm:ss` or `h:mm:ss`) fetch only a part, through
   yt-dlp's `--download-sections` with ffmpeg. The part must be at least 1 s, end before the
   video's end, and be shorter than 3 h (`MAX_SOURCE_SEC` is 3 h minus 1 s: analyze refuses 3 h
   and more, so a part of exactly 3 h is refused before the download, not after it).

### Files

```
<REELSMITH_HOME>/sources/youtube/<videoId>[ <from>-<to>].mp4
<REELSMITH_HOME>/sources/youtube/<videoId>[ <from>-<to>].mp4.json   sidecar
<REELSMITH_HOME>/.work/downloads/<key>/                              yt-dlp's temp folder
```

- `sources/` is visible to the user (not under `.work`) because it is their source, and `analyze`
  needs a path that does not change (a cached analysis is reused only for the same path).
- The sidecar holds the link, ID, title, channel, licence, range, download time and yt-dlp version.
- yt-dlp writes only into the temp folder (`--encoding utf-8`, and a `%` in the folder is doubled
  in `-o`). The finished file is found by listing that folder for `<videoId>.*`, skipping `.part`,
  `.ytdl` and `.temp` files and preferring `.mp4`; the path yt-dlp prints is only a hint, because
  on Windows it can come back garbled for a non-ASCII home such as `C:\Users\Zoë`.
- The file is moved into `sources/` once it is complete, after its length is checked. The sidecar
  is written first (atomically), then the move, so a crash leaves at most a lone sidecar, which
  `find` ignores. The move retries a briefly locked file (`EPERM`, `EBUSY`, `EACCES`, up to 5
  times) and copies then deletes across disks (`EXDEV`).
- **Never overwrites.** If another file already has the name (checked right before each move try,
  and the cross-disk copy uses `COPYFILE_EXCL`), the job fails with `DOWNLOAD_FAILED`.
- **Orphan adoption.** A video in `sources/` with no sidecar and the same size as the new download
  is our own earlier save that crashed between the two steps. It gets its sidecar and is reused.
- A repeat request whose file and sidecar both exist, and whose sidecar `videoId` is exactly the
  asked ID (a case-insensitive disk also finds `abc.mp4` for `ABC.mp4`), answers at once with the
  saved path and no job.
- **Abandoned temp folders.** At each download submit, temp folders under `.work/downloads/` not
  modified for more than 7 days are removed, best effort.

### The job

- Kind `download` (id prefix `dl`), key `download:<videoId>:<from>-<to>`. The same key returns the
  same job; a failed job runs again. The video ID in the key, the file name and the URL is always
  the one read from the link; if yt-dlp's probe answers for another ID, it is `DOWNLOAD_FAILED`.
- **Downloads share the engine queue and lock** with analyze, render and the other jobs: while a
  download runs, other engine jobs wait, and a download waits for them.
- Before queuing, inside the tool call (so errors come back at once), in this order: check the
  link, probe the video with yt-dlp (metadata only, about 25 s limit) and refuse what cannot work,
  check the range, then look for an already saved file, then check free disk space (estimated size
  x 1.5 plus 1 GB; 3 GB when the size is unknown). The checks and the probe count against the
  tool's wait: the call then waits only for what is left of it. One `yt-dlp --version` check
  serves the whole call (kept 30 s).
- Stages: checking, downloading (percent, 0 to 95), merging, saving. Progress is reported only
  when the whole percent or the stage changes. A part download goes through ffmpeg and gives no
  byte counts, so it shows 0% "Downloading" until it finishes.
- **Cancel** stops yt-dlp and removes the temp folder; nothing reaches `sources/`. yt-dlp's child
  ffmpeg is not killed with it (the process runner stops only the direct child), so it may finish
  its part; on Windows it can hold the temp folder, which is then left behind with a warning in
  the log and removed later as an abandoned folder. A cancel in the few milliseconds between the
  last check and the move into `sources/` can still let the file be saved. A temp folder that
  cannot be removed never fails or un-cancels the job.
- **Failure or server restart** keeps the temp folder. `recoverOrphans` marks a job from a stopped
  server failed (existing behaviour); asking again resumes from yt-dlp's `.part` file.
- **Length check.** The finished file must exist and its probed length must be within 2 s of what
  was asked for (the range, or the whole video), else `DOWNLOAD_INCOMPLETE`.
- **Two reply shapes.** The `download_video` reply (a saved file, or a download that finished
  within the wait) has flat `path`, `videoId`, `title`, `channel`, `durationMs`, `licence`, the
  range and warnings; its text starts with `path:`. `job_status` on a download job nests the same
  facts under `download.*` (`download.path`, `download.title`, ...), and its text says `saved:`.
  Both end with the next step: `analyze {clipPath: "<path>"}` (the path JSON-quoted), and for a
  video over 180 s `find_clips`.

### Error codes

| Code                      | When                                                                                          |
| ------------------------- | --------------------------------------------------------------------------------------------- |
| `LINK_INVALID`            | The text is not a link                                                                        |
| `LINK_UNSUPPORTED`        | Not YouTube, or not http(s)                                                                   |
| `LINK_NOT_A_VIDEO`        | A playlist, channel or search link                                                            |
| `LINK_RANGE_INVALID`      | `from` not before `to`, under 1 s, or past the video's end                                    |
| `LINK_TOO_LONG`           | Over 3 h with no range (or a range over 3 h)                                                  |
| `LINK_RANGE_NEEDS_FFMPEG` | A part was asked for and ffmpeg is not installed                                              |
| `LINK_LIVE`               | Live, upcoming or just-ended stream (try again after the stream is processed)                 |
| `LINK_PRIVATE`            | Private video                                                                                 |
| `LINK_MEMBERS_ONLY`       | Members-only or premium-only                                                                  |
| `LINK_SIGN_IN`            | Needs sign-in or age confirmation (we never use cookies)                                      |
| `LINK_GEO_BLOCKED`        | Not available in the user's country                                                           |
| `LINK_UNAVAILABLE`        | Removed or unavailable                                                                        |
| `LINK_NO_DURATION`        | yt-dlp reports no length, or under 1 s                                                        |
| `LINK_BOT_CHECK`          | "Sign in to confirm you're not a bot" (update yt-dlp, install deno, no VPN)                   |
| `LINK_NETWORK`            | Network or DNS failure                                                                        |
| `DOWNLOADER_MISSING`      | yt-dlp not found                                                                              |
| `DOWNLOADER_OUTDATED`     | HTTP 403 or signature extraction failed (update yt-dlp)                                       |
| `DISK_FULL`               | Not enough free space                                                                         |
| `DOWNLOAD_INCOMPLETE`     | The saved length is not within 2 s of the asked length                                        |
| `DOWNLOAD_FAILED`         | Anything else (last 400 characters of yt-dlp's stderr as the hint), or the file name is taken |
| `ABORTED`                 | Cancelled                                                                                     |

Warnings (never block): `LINK_LOW_QUALITY` (no ffmpeg, so not 1080p), `LINK_CREDIT` (CC BY).

### Studio

- **Start screen:** a "YouTube link" box under "Clip on this computer", an "Only part of it" From
  and To, and a Download and open button. Progress shows in the same bar ("Downloading, 42 %")
  with a Cancel button. When it finishes, the clip opens as a local file does.
- **Reload-safe:** the running download (link, range, jobId) is kept in `localStorage`
  (`link-jobs.ts`, the same pattern as the music install). After a reload the Studio keeps
  following the job, then opens the clip. A lost stream keeps the saved job and shows a Reconnect
  button that follows it again.
- **Errors** get a Studio hint each, for example `DOWNLOADER_MISSING`: "Install yt-dlp:
  brew install yt-dlp".
- **"Pick a moment" for sources over 180 s.** The open flow no longer makes a whole-video starter
  plan for a long source. It shows the clips list (`find_clips`, then `clip_to_plan`) and opens the
  chosen moment in the normal editor. This also fixes long local files.
- The intro text keeps "nothing is uploaded" and adds that links are downloaded with the user's
  own yt-dlp.

## Burned-in captions in the source

**Problem.** Many YouTube videos (most Shorts, many talking heads) already have captions drawn
into the picture. Reelsmith adds its own captions in the same place, so the viewer sees two
sets stacked on top of each other.

**Decision.** Warn and suggest. Reelsmith never changes captions on its own. The warning
`SOURCE_HAS_CAPTIONS` (path `captions.enabled`) comes with two fixes the agent or user can pick:
turn our captions off, or move them to the top.

**How detection works** (`packages/mcp/src/domain/burned-captions.ts`). It is pixel maths only,
with no OCR and no model, so it behaves the same on Mac, Windows and Linux.

1. Read 12 small grey frames (216x384, a fifth of 1080x1920), cropped to 9:16, evenly across the
   source and skipping the first and last 5%.
2. Find text bands in each frame with clone's text-band finder.
3. The captions count as found only when all of these hold:
   - **25% hit rule:** a band shows up in at least 25% of the frames (the same rule clone uses).
   - **Same-height rule:** those bands sit at one height (median centre, plus or minus 0.08).
   - **Edge-row lock:** the band's bottom (or top) row stays on the same pixel row (within 2
     rows) in at least 60% of its frames. Burned captions are drawn on the picture, so they do
     not move. Text on a wall moves with the camera, so this rules it out.
   - **Change score:** the letters change between frames (at least 0.35; real burned captions
     score 0.56 to 0.73, a held caption 0.00 to 0.02). The score counts only columns where both
     frames show text, so a head passing in front of a fixed banner does not look like new
     text. Small shifts of up to 2 px are allowed, so hand-held text still counts as the same.
   - **Quiet-sides rule:** the empty columns to the left plus right of the text must add up to at
     least 8% of the width, in at least 60% of the band's frames. Real captions are a short line
     in the middle; a patterned shirt fills the whole width, so this rejects it.

**Too few frames.** If fewer than 8 of the 12 frames can be read, the result is "unknown", and
that is cached like any other failure.

**Caching.** The result is saved once per analysis in `burned-captions.json` next to the
analysis, and reused. If the frames cannot be read, or the 10 s deadline passes, `{status:
'unknown'}` is saved instead and not retried for that analysis (analysing the clip again makes a
fresh one). No warning is shown, the plan is never blocked, and the failure is logged. The check
runs only when captions are on and the plan has no errors.

**The warning.** `SOURCE_HAS_CAPTIONS` is a warning, shown only when our caption band overlaps the
burned one. The hint always says "Turn captions off: revise set_captions_enabled
{enabled:false}." It adds "Or move them to the top: set_caption_tweaks {tweaks:{bottomY: N}}"
only when the move is offered: the burned captions are in the lower half, a second layout
check confirms that render accepts that `bottomY` and puts the band just under the apps' top bar,
the moved band is clear of the burned band, and the plan has a 9:16 canvas. Overlap is judged on
the plan's own canvases.
That `bottomY: N` text is a fixed contract, because the Studio reads it (no `packages/schema`
change).

**Calibration.** Checked on real clips:

| clip                                | found                |
| ----------------------------------- | -------------------- |
| noisy-room-01/02                    | yes                  |
| fillers-pauses-02 (patterned shirt) | no; quiet sides 0.00 |
| hinglish-hindi-01 (wall banners)    | no                   |
| jupitrr and the other golden clips  | no                   |
| YouTube portrait test video         | yes (round 1)        |

**Known limits.** noisy-room-02 is at the minimum, 3 of 12 frames. Landscape subtitles as wide as
the picture may fill the 9:16 crop and be missed.

**Studio fix buttons.** The problem shows "Turn captions off" and, when the hint has
`bottomY: N`, "Move captions to top". Both go through the normal edit path, so undo works.

**Calibration.** The YouTube test video and noisy-room-01 and -02 are found. The wall banners
in hinglish-hindi-01, jupitrr and the other golden clips are not found.

**Known limits.**

- Captions without an outline on a busy background can be missed (no warning).
- A scrolling ticker can be flagged by mistake.
- Captions in the top half get only the "turn off" fix.
- It looks at the source only at 12 points, so captions that appear in a short part of the
  video can be missed.
- Whether captions exist is a guess, which is why it only warns.

## Alternatives not taken

- **Bundle yt-dlp.** Its builds contain GPL parts (brief: never use GPL in the bundle).
- **Use the browser's cookies** to get past sign-in and bot checks. Privacy and account-ban risk.
- **Other sites** (Vimeo, TikTok, any link yt-dlp knows). YouTube only for now; each site has its
  own rules and failure modes.
- **Check ownership** or ask for confirmation. The product owner chose not to.
- **Store downloads under `.work`.** Users need to see and keep their source, and `analyze` needs a
  stable path.

## Consequences and risks

- **Legal.** Downloading videos the user does not own breaks YouTube's terms of service. There is no
  check and no warning in the flow; the risk sits with the user and is recorded here.
- **YouTube changes often.** When downloads break, the fix is for the user to update yt-dlp, and
  the error hints say so (`DOWNLOADER_OUTDATED`, `LINK_BOT_CHECK`). The real-network test runs only
  with `REELSMITH_TEST_YT_URL` set and is not in CI, so breakage shows up in real use.
- **Slow.** A measured 94 MB download took 1 min 50 s (YouTube's pacing, about 0.85 MB/s). A
  one-hour 1080p talk can take 20 minutes or more, so cancel and resume matter.
- **Disk.** The estimate for formats without a stated size is rough; `--max-filesize 8G` is the
  final guard. `sources/` is never cleaned by Reelsmith; temp folders are, after 7 days.
- **A long download blocks the engine.** It holds the queue and lock, so an analyze or render
  asked for meanwhile waits until the download ends or is cancelled.
- **Windows and Linux.** The yt-dlp lookup goes through `findBinary` and is tested with fakes only;
  no Windows machine was available.
- **Golden renders are unaffected:** no render, encode or analyze change.
