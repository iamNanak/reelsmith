# Proposal: B-roll research tools (real footage, found the proven way)

Status: built on `claude/broll-research`; three decisions need a lead OK. No schema change.

## What was built

Seven MCP tools in `packages/mcp` that port a hand-run method for finding real B-roll:

| Tool                  | Does                                                                                                                                                                                                                                                                                               |
| --------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `research_broll`      | Transcript → beats (hook / claim / context) with what must be on screen (thing, verb, numbers needing a source) and the searches in order: X this week, official channels and demos, creators and comparisons, news and receipts. The agent runs the searches with its own web tools; no API keys. |
| `log_broll_candidate` | Records candidates (url or a file in the B-roll folder, creator, title, beat, why it proves it, date, characters). Footage that does not show the claim is scene-only; repeats, old, undated and non-trending hook footage are flagged.                                                            |
| `check_broll_window`  | QC on a proxy or local file: frames 0 / mid / last plus both edges. Letterbox, burned text and banners, still corner logos and HUDs (trimmed), shot changes at the edges or inside, crop scale (> 1.3x rejected), repeats; the agent's own look (`eyes`) is required to pass.                      |
| `plan_broll_download` | The list to approve: file names, sources, estimated sizes and an approval token. Proxies (360p) or only the passed sections, padded and joined.                                                                                                                                                    |
| `download_broll`      | Refuses without the token of the last list shown; `dryRun` prints the commands. Runs the user's own yt-dlp.                                                                                                                                                                                        |
| `place_broll_windows` | Passed, downloaded windows → `video` visuals (`startMs` into the section) as `add_visual` commands, plus each window's crop.                                                                                                                                                                       |
| `write_broll_credits` | Credits next to the render: handle, URL, moments used, and "permission still needed".                                                                                                                                                                                                              |

Records live in `<REELSMITH_HOME>/.work/broll-research/<rr-id>.json`, downloads in
`.work/broll-research/<rr-id>/`.

## Decisions for the lead

1. **Downloads use the user's own yt-dlp, never bundled.** yt-dlp's source is Unlicense, but its
   release builds carry GPL parts, so it is not a dependency and not shipped. The tool looks for
   `yt-dlp` on PATH and runs it as an external program; without it, `BROLL_DOWNLOADER_MISSING`
   tells the agent to ask the user to install it or to drop the clips in their B-roll folder
   (logged as platform `file`, which works the same way). Nothing downloads without the approval
   token, and no download happens during tests (fakes only).
2. **Wiring without touching `container.ts`.** `createBrollKit` (container-assets.ts) returns
   `brollResearch` next to `broll`/`receipts`/`generator`; it reaches `Services` through the
   existing `...kit` spread, and `Services.brollResearch` is optional (tools answer
   `BROLL_RESEARCH_OFF` without it). Please add `brollResearch` to `Adapters` in `container.ts` so
   it is typed and overridable in tests like the others.
3. **No job for downloads.** `download_broll` works inside a ~40 s deadline, keeps what it fetched
   and reports what is left; the agent calls again with the same token. If long 4K sections turn
   out to need more, a `download` job kind is the next step (container.ts).

## Hand-off to the white stage (claude/doc-stage)

`place_broll_windows` returns, beside each visual, `crop: { region: {x0,x1,y0,y1}, cx, size }`:
the clean part of the source frame and the box it fills (`[1080, 810]` for wide footage, the
~4:3 house crop on white; `[1080, 1920]` for tall). Until the stage lands, wide footage uses the
existing `split` layout and the `video` template's centred cover crop. Proposed follow-up for the
`video` template's slots (viz, not schema): an optional `crop` with that shape so the stage can
cut exactly the QC'd region. Nothing here adds a layout.

## Known gaps

- Burned-text and logo checks are pixel heuristics; cursors, HUD details and whether the subject
  is centred rely on the agent's `eyes`. Dark footage can read as letterbox (same rule as before:
  rows darker than 16 on all three frames).
- Beat roles and must-show come from word rules (names, numbers, a small verb list); the agent
  corrects them with `fixes`.
- Size estimates use typical bitrates, not the source's real formats.
- `downloadHeight` is the pixel height: a vertical 1080p clip is 1920 tall.
- Sourced numbers become receipts through `source_broll`; the credits file lists footage only.

## In the Studio

A **Research** tab (after B-roll) runs the seven tools as six buttons, in the method's order:
research (beats, must-show, searches with Copy and Open on X / YouTube links; the Studio never
searches), log clips per beat (a link or a B-roll folder file, with the tool's flags and
coverage), check moments (player, in/out, the three stills, and an "I looked at all three stills"
confirm before a pass), approve downloads (the list, a dry run, then Approve, which passes the
token to `download_broll` call after call with progress), place (one revise, one Undo), and
credits after a render (with a link to the file). Bridge routes live in
`apps/studio/server/routes-research.ts` under `/api/broll/research`. The record stays on disk;
the Studio reopens the one last started on the clip (kept in the browser), else the clip's
newest. No schema, `container.ts` or `progress.md` change.
