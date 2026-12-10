# Progress

Where Reelsmith stands today. Updated after every merge to `main`. The plan of record is
[`brief.md`](brief.md); package contracts are in [`decisions/0003-package-apis.md`](decisions/0003-package-apis.md).

Last updated: 2026-12-10.

## Work board

**Before you start anything, read this table.** If your task already has a row, don't start
it; talk to the owner. Only the lead edits this table, on `main`, when work is handed out and
when it merges. Workers report status to the lead, not by editing this file.

| Id     | Work                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     | Owner                                                                                                                            | Branch              | Status      | Blocked on                                                                                                                                |
| ------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- | ------------------- | ----------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| L1–L4  | CI, this board, API doc 0003 rewrite, mask and font decisions                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            | lead                                                                                                                             | `phase1/part2-lead` | merged      | —                                                                                                                                         |
| W1     | `packages/render`: hybrid drawing engine, render loop, `createRenderer`, `listStyles`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    | agent `render-engine`                                                                                                            | merged Dec 7        | merged      | —                                                                                                                                         |
| W2     | `packages/analyze`: Apple Vision person masks, switch to `@reelsmith/platform`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           | agent `analyze-masks`                                                                                                            | merged Dec 7        | merged      | —                                                                                                                                         |
| W3     | `packages/encode`: `grabFrames`, switch to platform, mask alignment                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      | agent `encode-grab`                                                                                                              | merged Dec 7        | merged      | —                                                                                                                                         |
| W4     | `packages/mcp`: real engine wiring, `pnpm mcp:smoke`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     | agent `mcp-wiring`                                                                                                               | merged Dec 7        | merged      | —                                                                                                                                         |
| P1-F   | Phase 1 follow-ups: no false `MASK_SHORT` (mask compared with the video's own frames), last video frame held when audio outlasts video (no-mask renders no longer stop early or report ABORTED), deleted cached mask re-made, knip, docs                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 | lead + agent `p1-followups`                                                                                                      | merged Dec 7        | merged      | —                                                                                                                                         |
| P1-A1  | Per-style caption look (`captions.json`, design pixels, scaled per canvas) and Lottie slot text that shrinks to fit (`fitWidthPx`, `minSizePx`, `CUE_TEXT_OVERFLOW`); default look byte-identical                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        | agent `p1-captions`                                                                                                              | merged Dec 7        | merged      | —                                                                                                                                         |
| P1-A2  | W5 golden runner: `golden:run`, `golden:approve`, `golden:sync`, `style:check`, recipes for the smoke set, cut-padding and determinism checks                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            | agent `p1-golden`                                                                                                                | merged Dec 7        | merged      | baseline approve (lead)                                                                                                                   |
| P1-C   | Caption pages split by measured width (Devanagari no longer orphans words), `CAPTION_WORD_SPLIT` only on real splits, captions kept off the face on 16:9                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 | agent `p1-caption-wrap`                                                                                                          | merged Dec 7        | merged      | —                                                                                                                                         |
| P1-G   | Audio shorter than video: speech spans padded with silence (was `OUTPUT_INVALID`); encoder true-peak target −2 dBTP so AAC stays ≤ −1 dBTP                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               | agent `p1-audio-tail` + lead                                                                                                     | merged Dec 7        | merged      | —                                                                                                                                         |
| P1-S1  | Mural v0 (codename Billboard) as an engineering stand-in (`styles/mural/`); a designer's template replaces it before release ([0009](decisions/0009-billboard-standin.md))                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               | agent `p1-billboard`                                                                                                             | merged Dec 7        | merged      | —                                                                                                                                         |
| P1-E   | Featured cue placed from the speaker's head (`x-reelsmith.placement: {to: head, overlapPx}`, head top = face top − 0.42 × face height, median per cue, clamped to safe box and caption block); Mural opts in with overlapPx 40                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           | agent `p1-face-anchor`                                                                                                           | merged Dec 7        | merged      | —                                                                                                                                         |
| P1-H   | Style planning guides: `styles/<id>/GUIDE.md` read by render (`StyleSummary.guide`); MCP makes guides mandatory (server instructions, `plan_edit`), sends them with `list_assets`, `analyze` page 1 and `story`, and adds the `edit_reel` prompt. Mural ships the first guide                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            | lead                                                                                                                             | merged Dec 8        | merged      | —                                                                                                                                         |
| P1-M   | Mirage ideas ([0010](decisions/0010-mirage-ideas.md)): Mural guide lessons, true-colour stills, `captions.replace` caption dictionary, camera accents `punch`/`hit`, share copy under 28 MB, grade ranges (Step 5), split-screen visual layout (Step 6). Chunk cache (Step 7) stopped at its speed gate; faster compositing is next                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      | lead                                                                                                                             | merged Dec 8        | merged      | —                                                                                                                                         |
| P1-CP  | Caption presets ([0011](decisions/0011-caption-presets.md)): `captions.json` v2 named presets, `captions.preset` and `captions.tweaks` in the plan, treatments (none, soft, strong, outline, box plates), highlights (none, colour, box, karaoke, pop, reveal, keyword), `list_assets` and `revise` ops; Mural stand-in presets (`classic` default = old look, byte-identical; `karaoke-box`, `word-pop`, `reveal`, `keyword`); pop spacing `keep`/`full`; `style:check` contrast and caption font height rules                                                                                                                                                                                                                                                                                                                          | lead + agents                                                                                                                    | merged Dec 9        | merged      | —                                                                                                                                         |
| P1-SUB | Subtitle export: `export_subtitles` writes `take1.srt`/`take1.vtt` next to the reel (≤ 2 × 42 characters, 0.8–7 s cues, starts on the burned-in caption frames, never upper-cased; `captions.replace` applied); `subtitlesFor` in render, `SubtitleMaker` port in mcp. Manual YouTube/LinkedIn upload check still open                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   | lead + agents                                                                                                                    | merged Dec 9        | merged      | manual upload check                                                                                                                       |
| P1-HK  | Hook card ([0013](decisions/0013-hook-card.md)): `style.slots.hook` (text, preset, palette, position, untilWord, captions), no schema change; per-style `hooks.json` + `hooks/<preset>.json`; balanced line breaking with one shared size; `box:` plates sized to the text (and `box:block` trimmed per unused line); real `color:` palette filling; opening cue settled at frame 0, 1.5–5 s; drawn in front of the speaker; captions hidden during it by default; named/auto placement clear of face and captions; featured cues and split screens start after the hook (warnings); `list_assets` hook presets, swap fallback `HOOK_PRESET_FALLBACK`, story pre-fills hook from title; Mural stand-in presets `pills` and `box`; golden cases `talking-head-01.mural.hook` and `hinglish-hindi-01.mural.hook` with a `hook` check (T12) | lead + agents                                                                                                                    | merged Dec 10       | merged      | approve `*.mural.hook` baselines (lead); mixed Devanagari + Latin hook draws Latin as boxes (font or error, lead); designer presets (T13) |
| P1-BIL | Bilingual captions ([0012](decisions/0012-bilingual-captions.md)): `captions.translation` (lang, segments, show), a translated second line under each caption page (never highlighted, ≥ 60 px at 1920, own block per preset), edit commands and revise ops, `export_subtitles translation: true` writes `take1.<lang>.srt`; Mural stand-in second line; golden case `hinglish-hindi-01.mural.bilingual` (no approved baseline yet)                                                                                                                                                                                                                                                                                                                                                                                                      | lead + agents                                                                                                                    | merged Dec 10       | merged      | baseline approve                                                                                                                          |
| P1-BR  | B-roll Part A (pictures), decision 0014: the agent picks spoken words, the engine shows the user's own picture there in one of six layouts (full, fit, card, overlay, split-top/bottom, cutout) with a designer transition and entry sound. All 15 build tasks done and reviewed; final verification (Task 16) running. Part B (video clips) not started                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 | lead + agents                                                                                                                    | feat/broll-a        | in progress | final verification, lead's merge go-ahead                                                                                                 |
| P1-B   | Golden baseline approved locally for the smoke set (talking-head-01, fillers-pauses-02, hinglish-hindi-01) × `billboard-fixture` and, on Dec 8, × `mural` (fresh run all green, approved, pinned run SSIM + drift + determinism pass)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    | lead                                                                                                                             | local `expected/`   | done        | release upload needs Nanak's OK                                                                                                           |
| P1-R   | Gate rehearsal (Dec 8): 30 s talking-head-01 trim → Mural reel via `pnpm mcp:smoke`, 3 runs on a quiet M5: 26.9 / 26.9 / 28.5 s (analyze 11 s, render 15 s); 1080×1920 H.264 High, −14.1 LUFS, −1.2 dBTP, every check green                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              | lead                                                                                                                             | —                   | done        | M1 Air run (D6)                                                                                                                           |
| D4     | MCP host limits (Claude Desktop, Codex, OpenCode)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        | owner                                                                                                                            | —                   | open        | owner time                                                                                                                                |
| D5     | HDR → SDR: `tests/golden/hdr/compare.sh` ready (avconvert reference vs today's filters vs VideoToolbox `scale_vt`)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       | lead                                                                                                                             | merged Dec 7        | waiting     | `gate-01` clip                                                                                                                            |
| D6     | End-to-end speed on M1                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   | 30 s clip in 30.9 s median on an M5 (3 runs), 6× inside the 3 min target; M1 Air run still open. [0008](decisions/0008-speed.md) |
| S1     | Designer Mural Lottie template replacing the engineering stand-in (0009)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 | owner                                                                                                                            | —                   | open        | template source (decision due)                                                                                                            |
| P2-M1  | Phase 2 early: person masks on Windows/Linux (ONNX), new adapter in `packages/analyze`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   | `rishabh21g`                                                                                                                     | `p2/onnx-masks`     | now P2-1    | —                                                                                                                                         |
| P2-V1  | Phase 2 early: `packages/viz` domain and layout (no drawing yet)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         | `rishabh21g`                                                                                                                     | `p2/viz-layout`     | now P2-4    | —                                                                                                                                         |
| P2-C1  | Phase 2 early: `packages/clone` design note, then code                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   | `rishabh21g`                                                                                                                     | —                   | now P2-5    | —                                                                                                                                         |

Phase 2 work that can start now, and what it must not touch: [`phase2-early-work.md`](phase2-early-work.md).

## Next session: start here (Dec 8)

All engineering for Phase 1 and Phase 2 is merged; P2-16…P2-18 and the Windows CI fix landed
Dec 8. Since then the hook card and bilingual captions merged (Dec 10).

**In progress (Dec 10):** B-roll Part A, pictures (P1-BR, branch `feat/broll-a`, decision 0014,
not on `main` yet). Build and per-task reviews are done; the final verification is running, then a
whole-branch review and the lead's go-ahead to merge. Part B (video clips) gets its own plan after
that. Later ideas, not scheduled: long video to several shorts, video from a link, an on-device AI
voice and matching pictures for story mode, stock B-roll search.

The Mural baseline is approved and the gate rehearsal passes on an M5. What is left is people and assets:

1. **Templates (both gates).** A designer-made Mural template replaces the stand-in (S1), then
   Golden, Punch, Countdown, Quote, Glass, Studio, Notebook and Docu
   ([`research/style-catalogue.md`](research/style-catalogue.md)). Starting points (P2-19):
   nine AI-draft templates, one per OrionEdits look, in
   [`research/motion-library/ai-drafts/`](research/motion-library/ai-drafts/) for the designer
   to review (they stay out of `styles/` until approved; each README lists the engine gaps it
   hit: one slot per binder, nothing drawn in front of the speaker, `color:` slots unfilled);
   permissive Lottie sources in `lottie-sources.md`; timings in `design-patterns.md`; Mirage
   rules not yet covered by 0010 in `varun-maya-mirage.md`. Lead ruling Dec 8: a fixed,
   designed calm drift is allowed. Where they come from is the
   next decision. Bundled templates must be MIT/BSD/Apache-2.0/ISC/Unlicense/CC0 or owned
   (`CLAUDE.md`); OrionEdits' own templates are a look reference only.
2. **Nanak:** `gate-01` HDR clip (D5); `labels.txt` for three clips (D2 ±80 ms); D4 host tests in
   Claude Desktop, Codex, OpenCode; Hindi shaping check (also: Devanagari caption words in the
   Mural stills sit a few px off a shared headline, check whether that is the word-pop or a
   baseline bug); M1 Air speed run (D6); OK to upload `golden-expected-v1`; Hindi whisper U+FFFD
   test fails with real models (skips in CI).
3. **Anyone:** listen to the 20 music tracks (`packages/encode/assets/music/index.json`);
   `trepidation` is 5.5 LU quieter than the rest.
4. **Golden baselines:** no `golden-expected-v1` release yet, so `golden:sync` 404s; the lead's
   local `tests/golden/expected/` (billboard-fixture and mural, Dec 8) is the reference.
5. **Render speed (after the Step 7 gate):** compositing 32 % faster on talking-head-01 × mural
   (26.1 → 17.8 s, framemd5 unchanged): the speaker redraw is skipped when nothing sits under it,
   and the readback buffer goes to the sink uncopied. Step 3 (Dec 9): band compositing, only the
   rows layers touch go through Skia (mural compositing 21.0 → 10.8 s, −48 %; visual-heavy scene
   −20 %; framemd5 unchanged on 4 canvases; decision 0006 point 7). Step 4 (Dec 9): source frames are
   read on a worker thread (`ProcessRunner.spawnFrames`), so ffmpeg no longer stalls while we
   composite: main-thread source wait 6.6 → 0.16 s, full render 37.8 → 27.2 s on its own; steps 3+4
   together keep framemd5 equal on the smoke set. Peak memory rose ~175–190 MB (not a leak: a
   20-run abort soak stays flat); check it on the 8 GB M1 Air. Next: the encoder side still waits
   5–10 s per render (step 5).
6. **Small engineering follow-ups:** none open. Dec 8: captions, cues and speaker boxes follow the
   reframe crop; `plan_edit` warns `VISUAL_CAPTIONS_MAY_MOVE` off 9:16. Possible next: a render
   warning when a visual is dropped beside moved captions.
7. **Phase 3 early (lead decision, Dec 9).** Phase 3 is gated on Phase 2 (all 9 styles on Mac
   and Windows), which waits on templates. Like Phase 2 before it, Phase 3 work that needs no
   money and no styles may start early, each in its own session and branch: contributor guide
   for adding styles; docs site; nightly CI smoke tests against each host agent; desktop timeline
   app design (Electron vs Tauri first). Still blocked: installers with Apple notarization and
   Windows code signing (paid accounts, owner's call) and the Phase 3 gate itself.
8. **Next features (plans approved Dec 9):** subtitle export and bilingual captions
   (`~/reelsmith-paused/plans/bilingual-captions-and-srt-plan.md`), hook card
   (`~/reelsmith-paused/plans/hook-card-plan.md`). Each plan's "Approved answers" section
   settles its open questions. Subtitles merged Dec 9; hook card and bilingual captions merged
   Dec 10. Manual check still open: upload `take1.srt` and `take1.en.srt` to YouTube (unlisted)
   and LinkedIn and confirm timing and Devanagari. The bilingual golden case's English line was
   written by an agent; check it against the speech before approving its baseline.
9. **Caption presets follow-ups (Dec 9):** Hinglish golden recipe gets a `replace` field
   (विकिपीडिया), then its baseline is re-recorded; `talking-head-01.presets-fixture` has no
   approved baseline yet; golden pinned mode renders slightly brighter than a fresh run on
   `main` too (golden-runner issue, separate); a popped word's outline at a line end can pass
   the safe box by 2–5 px at scale 1.2 / stroke 5 (inside the caption box).

## Phase 2 board

**P2-2 and P2-3:** Phase 1 rows P1-F and P1-A1 change the render and encode files named in the
work board above. They merge into `main` first; rebase on top of them.

Phase 2 started alongside the end of Phase 1 by the lead's decision; the schema additions are
already merged ([0007](decisions/0007-phase-2-contracts.md)). Same rules as the work board above.
The early rows P2-M1, P2-V1 and P2-C1 are folded into P2-1, P2-4 and P2-5; the format checks in
[`phase2-early-work.md`](phase2-early-work.md) (IoU ≥ 0.9, real-time speed) still apply.
P2-2 and P2-3 were merged before the Phase 1 gate on rishabh21g's call; Phase 1 rows that touch
render or encode (P1-F, P1-A1) rebase on them.

| Id    | Work                                                                                                                                                                                                        | Owner                      | Branch       | Status | Blocked on      |
| ----- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------- | ------------ | ------ | --------------- |
| P2-1  | `packages/analyze`: ONNX person masks, face track                                                                                                                                                           | agent `p2-analyze`         | merged Dec 7 | merged | —               |
| P2-2  | `packages/render`: canvases, registries, camera, visual pass                                                                                                                                                | agent `p2-render`          | merged Dec 7 | merged | —               |
| P2-3  | `packages/encode`: canvases, LUT grades, SFX                                                                                                                                                                | agent `p2-encode`          | merged Dec 7 | merged | —               |
| P2-4  | `packages/viz`: engine and 8 templates                                                                                                                                                                      | agent `p2-viz`             | merged Dec 7 | merged | —               |
| P2-5  | `packages/clone`: style profiles                                                                                                                                                                            | agent `p2-clone`           | merged Dec 7 | merged | —               |
| P2-6  | `packages/edit`: edit commands and undo                                                                                                                                                                     | agent `p2-edit`            | merged Dec 7 | merged | —               |
| P2-7  | `packages/mcp`: wiring and new tools                                                                                                                                                                        | agent `p2-mcp`             | merged Dec 7 | merged | —               |
| P2-8  | Windows CI (+ Linux ONNX coverage) and Windows fixes                                                                                                                                                        | agent `p2-windows`         | merged Dec 7 | merged | —               |
| P2-9  | `packages/render`: font library (~30 popular OFL families)                                                                                                                                                  | agent `p2-fonts`           | merged Dec 7 | merged | —               |
| P2-10 | Story mode: script in, video out (fixed 160 wpm pace, optional own voiceover; no schema change)                                                                                                             | agent `p2-story`           | merged Dec 7 | merged | —               |
| P2-11 | Visuals never overlap captions or hide behind the speaker (render + viz)                                                                                                                                    | agent `p2-layout`          | merged Dec 7 | merged | —               |
| P2-12 | Face-aware reframe for narrow canvases; pad/trim audio to video length (encode + render)                                                                                                                    | agent `p2-reframe`         | merged Dec 7 | merged | —               |
| P2-14 | CC0 music catalogue (20 tracks, fetched on demand)                                                                                                                                                          | agent `p2-music`           | merged Dec 7 | merged | —               |
| P2-13 | analyze: dim-frame mask retry, long-range face model, halo check                                                                                                                                            | session `reelsmith-06`     | merged Dec 7 | merged | —               |
| P2-15 | On-demand asset store (fonts, models, music) and `install_assets`                                                                                                                                           | agent `p2-assets`          | merged Dec 7 | merged | —               |
| P2-16 | Small fixes: `plan_edit` checks visuals against the style's caption band (`Renderer.captionBox`), render-canvases test timeout, knip clean (24 → 0), CLAUDE.md freeze line removed                          | agent `p2-small-fixes`     | merged Dec 8 | merged | —               |
| P2-17 | Optional plan `reframe: 'face' \| 'center'` (lead schema call), `REFRAME_NO_FACE_TRACK` instead of a silent centre crop, source mode follows the face, `set-reframe` edit command; default output unchanged | agent `p2-reframe-field`   | merged Dec 8 | merged | —               |
| P2-18 | ONNX mask edge choke (`lut` 80→176 after upscale): see-through tail 0.76→0.26 px (talking-head-01), 2.31→1.05 (backlit-02); IoU vs Vision unchanged (±0.002)                                                | agent `p2-onnx-edge-choke` | merged Dec 8 | merged | —               |
| P2-F  | `main` was red on Windows since P2-15 (`container-assets.test.ts` hard-coded `/`); fixed                                                                                                                    | lead                       | merged Dec 8 | merged | —               |
| P2-19 | Motion library research (`research/motion-library/`): Mirage rules, 60 Lottie sources (27 permissive files vendored), design patterns, nine AI-draft styles (all pass `style:check`, not in `styles/`)      | lead + 5 agents            | merged Dec 8 | merged | designer review |

## Phase 1 goal

In Claude Code: "make ~/Desktop/take1.mov into a Billboard short" → analyze → plan_edit →
render → look → a postable 9:16 MP4 in `~/Movies/Reelsmith/`, on an M1, in under 3 minutes,
with no manual steps.

**Status: rehearsal passes.** `pnpm mcp:smoke <clip>` (default style `mural`) turns a 30 s clip
into a 9:16 Mural reel in 27–29 s on an M5 with every check green (P1-R). The gate still needs
the M1 Air run (D6) and a designer-made Mural template instead of the stand-in (S1).

## Packages

| Part                | What it does                                                                                               | State                                                                |
| ------------------- | ---------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------- |
| `packages/schema`   | Edit-plan and analysis contract (v1 + Phase 2 optional fields), plan checks, timeline, frame rate          | Done (v1 frozen; Phase 2 fields per 0007)                            |
| `packages/platform` | Runs external programs safely (abort, no shell), atomic file writes                                        | Done                                                                 |
| `packages/analyze`  | ffprobe facts, whisper word timings, dead air, fillers, suggested cuts, person masks (Apple Vision)        | Done                                                                 |
| `native/vision`     | Swift helper: Apple Vision person masks from raw frames                                                    | Done (macOS, arm64)                                                  |
| `packages/encode`   | FFmpeg graph: cuts, 1080×1920 fit, −14 LUFS mix, VideoToolbox H.264, stills (`grabFrames`), mask alignment | Done (HDR path pending D5)                                           |
| `packages/edit`     | Edit commands on a plan (apply/undo by id), undo/redo history                                              | Done: 22 commands, composite edits, undo/redo history, contract test |
| `packages/render`   | Caption layout, Lottie slot filling, cue timing, slot validation, drawing engine                           | Done; caption look per style in P1-A1                                |
| `packages/mcp`      | The five MCP tools, job queue, long-poll, crash recovery, real engine wiring                               | Done                                                                 |
| `tests/golden`      | Golden clips, quality checks, recipe → plan, runner (`golden:run/approve/sync`)                            | Done; Mural baseline approved locally                                |
| `styles/mural`      | Mural v0 Lottie template (engineering stand-in, 0009)                                                      | Works; designer template still needed                                |

## Spike decisions

| Spike | Question                            | Result                                                                                                                                                        |
| ----- | ----------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| D1    | Are Apple Vision masks good enough? | Yes at `balanced` (30+ fps), masks stored at 540×960. Flickers on backlit footage. [0005](decisions/0005-person-masks.md)                                     |
| D2    | Whisper word timing and fillers     | Default timing (DTW off), filler prompt off; Hindi comes back in Devanagari. ±80 ms check waits for hand labels. [0004](decisions/0004-whisper-timing.md)     |
| D3    | Which renderer?                     | Hybrid: CanvasKit draws Lottie and captions, @napi-rs/canvas composites. 46.8 fps. [0006](decisions/0006-renderer.md)                                         |
| D4    | MCP host time limits                | Design done (job + long-poll); host measurements pending. [0002](decisions/0002-mcp-long-calls.md)                                                            |
| D5    | HDR → SDR without zscale            | Script ready (`tests/golden/hdr/compare.sh`); on a synthetic clip today's filters fail (SSIM 0.84) and `scale_vt` passes (0.97). Real verdict needs `gate-01` |
| D6    | End-to-end speed on M1              | M5, quiet machine, 3 runs: 30 s clip in 26.9–28.5 s (P1-R). M1 Air run still open. [0008](decisions/0008-speed.md)                                            |

## Phase 1 gate status (Dec 8)

Engineering is done; the Mural baseline is approved and the rehearsal passes on an M5 (P1-R).
To pass the gate: the M1 Air run (D6) and a designer-made Mural template (S1). Nanak's inputs
(D2 labels, D4 hosts, D5 `gate-01`, Hindi check) close the spikes. Known limits: placement
ignores camera punch-ins; one head-top factor for hair and hijab (the hijab hides the middle of
"COLLABORATION" on talking-head-01); the rare 25× slow render (0008, cause unknown).

## Known follow-ups

- analyze never reports `masks.person: 'none'`; an empty mask is `'ready'`. Not fixed in Phase 1
  on purpose: render draws the full frame first, so an empty mask puts the text in front, which
  is right when nobody is in the frame.
- One smoke run on Dec 7 took 25× longer (analyze 287 s, render 1198 s) right after a full
  integration run; the next run was 62 s. Cause not found. D6 must time 3 runs on a quiet machine.
- `docs/examples/billboard-analysis.json` lacks `media.frameRate`.
- Codex and OpenCode registration (mcp README) not tried by hand yet (D4).
- platform `WorkFs` has no `rename`; encode keeps a small adapter until it does.
- clone (P2-5) is tuned on generated clips only: re-check its cut, caption-band and tempo thresholds
  on real reels; tempo can halve fast songs (180 → 90 bpm); ducked music may read as none; a static
  watermark can win over captions.
- analyze (P2-1): ONNX masks agree with Apple Vision at mean IoU 0.97–0.98 on `talking-head-01`
  and `podcast-two-speakers-01` (≥ 0.9 target met) and run 2–4× faster; lower on noisy-room-01,
  walk-and-talk-01 and the fillers clips (0.79–0.87). Three clips have a frame where one masker
  sees no person (IoU 0): not yet inspected. BlazeFace short range merges distant faces; the
  full-range model is the fix for wide shots. 0003 and 0005 don't describe the new APIs yet.
- P1-F: the cached-analysis check is now `isReusable()` in `analyze-clip.ts` (P2-1 re-analyses
  when a face tracker is wired); put the deleted-mask fix there.
- viz (P2-4): 8 templates, `findVisualMoments`, `validateVisual`; proof frames only so far (not
  drawn by render until P2-2 merges and P2-7 wires them). The highlighted country on
  `map-highlight` gets no label. Default font Inter is not bundled (render falls back to Noto
  Sans): bundle Inter (OFL) or use style fonts. Map knows about 75 cities; others need lon/lat.
- encode (P2-3): `canvas`, `onWarning` and `assets` are new optional inputs; P2-7 must pass
  `plan.canvases` and surface `SFX_*` / `LUT_*` warnings. Assets are generated by
  `pnpm --filter @reelsmith/encode assets:generate`.
- render (P2-2): P1-A1 rebases on it; overlap in `caption-paint.ts`, `canvaskit-text.adapter.ts`,
  `fs-style-source.adapter.ts`, `create-renderer.ts`, `render-job.ts`. P2-7 must pass
  `RenderRequest.canvas`, `faceTrackPath` and `RendererDeps.visualFrames` (viz). 9:16 output is
  byte-identical to before.
- fonts (P2-9): 36 families, 80 static faces (OFL, 3 Apache-2.0), 13.4 MiB in
  `packages/render/assets/fonts/library/`; `createFontLibrary().resolve()` gives the nearest
  weight or `FONT_UNKNOWN` with a did-you-mean. Static files only: CanvasKit fakes bold on
  variable fonts unless `fontVariations` is passed, and Lottie can't pass it. Captions still use
  Noto until P1-A1 reads the family from `captions.json` (see the P2-9 commit); Lottie cue text
  still needs a style's `fonts/`. An unknown visual font falls back to Noto without a warning.
- mcp (P2-7): all Phase 2 features reach a reel; new tools `list_assets`, `find_visual_moments`,
  `clone_style`, `revise`, `undo`, `redo`; one file per canvas (`take1 16x9.mp4`). Linux default
  home moved from `~/Movies/Reelsmith` to `~/Videos/Reelsmith`. Open: a lower-plate visual draws
  over the captions (P2-11); `VISUAL_THEME_UNKNOWN` only at render; before-after images not
  passed to render; music library empty; face track not yet seen end to end on a real face; the
  real-engine integration tests still need macOS (`say`).
- First real-footage run (Dec 7, MCP server, ONNX masks, billboard-fixture style):
  talking-head-01 30 s trim took 63 s end to end for 9:16 + 16:9 (target < 3 min); face
  track ready, punch-in lands on the face; −14.0 LUFS, −1.1 to −1.4 dBTP; SFX in the mix.
  Found: audio shorter than video fails `OUTPUT_INVALID` (P2-12); landscape → 9:16 crops the
  centre and can cut a face in half (P2-12); behind-speaker visuals hidden by the speaker
  (P2-11). **For Nanak (captions):** `CAPTION_WORD_SPLIT` is a false positive on
  talking-head-01 words 27–28 ("Midnight Samwanga?"), which never wrap mid-word; and on a
  portrait source in 16:9 the captions sit over the speaker's mouth.
- story (P2-10): `story` tool, script in and video out, 160 wpm default with punctuation pauses,
  optional own voiceover (whisper timings). No schema change; marker if ever needed:
  `analysis.source?: 'clip' | 'story'`. Backdrop is a turning gradient, palette hashed from the
  style id until styles declare colours. Voiceover path not yet run end to end. Golden smoke
  passed against local baselines from main (SSIM, drift, determinism).
- Golden baselines: no `golden-expected-v1` release exists yet (`golden:sync` 404s). Local
  baselines were approved from main on the lead's Mac; Hindi needs `ggml-small.bin`.
- Style research: `docs/research/style-catalogue.md` (16 original styles, 21 engine features
  F1–F21, decisions in section 5).
- layout (P2-11): visuals stay clear of the real caption box on every canvas; captions draw
  last; behind-speaker visuals move beside the speaker (face track) or draw in front with
  `VISUAL_OVER_SPEAKER`. Placement ignores mask coverage and punch-ins; face track is read three times per render.
- Style names: the brief now uses our own names (Mural, Golden; Punch, Countdown, Quote, Glass,
  Studio, Notebook, Docu). S1 Billboard v0 lands as `styles/mural/`.
- reframe (P2-12): narrower canvases follow the face (±10 % dead zone, 250 ms confirm, 500 ms
  ease, jump at cuts and shot changes); centre crop when there is no face track. Golden SSIM
  changes on purpose on wide sources; local baselines re-approved. A/V padding moved to P1-G;
  **for Nanak:** branch `p2-12-dropped-av-pad` (e11bb64) on the lead's Mac has a working
  `apad` + source-mode hold with the real `-t 30 -c copy` regression test, and that trim's
  reel peaks at −0.7 dBTP (over −1) because it needs +8 dB. The on/off plan field,
  source-mode reframe and the warning instead of a silent fallback landed in P2-17.
- Windows (P2-8): CI on ubuntu, macOS and windows; OS encoders (VideoToolbox, Media Foundation
  `h264_mf`, OpenH264; never x264); Windows path fixes in platform, analyze, encode, mcp tests.
  Docs-only pushes skip CI; Windows push job is lean (2m20s), full Windows integration nightly.
  On main, CI no longer cancels a running job. **For Nanak:** `tests/golden/runner/lock.ts` keys
  now always use '/', so Mac and Windows locks match. `render-soak` RSS test flaked once on CI.
- music (P2-14): 20 CC0 tracks from OpenGameArt in `packages/encode/assets/music/index.json`;
  no audio in git, `music:fetch` downloads, checks and processes on the user's machine. Ducking
  measured at 11.8 dB under speech. **Nobody has listened to the tracks yet**: a quick listening
  pass is needed. `trepidation` sits 5.5 LU quieter than the rest.
- analyze (P2-13): empty ONNX masks on fades from black fixed (retry on a brightened copy);
  long-range BlazeFace (Apache-2.0, optional model) fills missed faces and splits merged boxes
  on wide shots; Hinglish reframe now keeps the speaker in frame. Halo: ONNX leaves a 1–2 px
  dark fringe on the hijab edge (talking-head-01) and a bright rim on backlit-02; Vision is
  cleaner. ONNX edge choke landed in P2-18.
- **For Nanak:** with real models, `whisper.int.test.ts` "decodes Hindi to words without
  U+FFFD" fails on main too (whisper-cli from Homebrew, ggml-small). It skips without models,
  so CI never sees it.
- assets (P2-15): one on-demand store in `@reelsmith/platform` for fonts, models and music
  (sha256-checked, resumable, per-asset lock, proxy-aware). Per-OS folder, `REELSMITH_ASSETS_DIR`
  overrides. Bundled fonts: Inter, Montserrat, Poppins, Bebas Neue, Anton (6.2 MB, was 17 MB);
  31 families on demand. New MCP tool `install_assets`; render refuses a missing asset with the
  exact install call and size, never a silent download.
- encode: source mode (stream copy) now holds the last frame when the audio outlasts the video,
  like frame mode; the real `-t 30 -c copy` trim failed `OUTPUT_INVALID` before. **For Nanak:**
  this finishes P1-G for source mode; test in `av-length.int.test.ts`.

## Rules that keep `main` working

- CI (`.github/workflows/check.yml`) runs `pnpm check` on ubuntu, and integration plus Swift
  tests on macOS, for every push and pull request.
- mcp tool tests always run on the fake engine; the real engine is a second mode in
  `packages/mcp/src/container.ts` only.
- Each mcp port has one contract test suite that runs against both the fake and the real
  adapter.
- Schema v1 is frozen; only the lead adds optional fields.
- Integration tests can time out when several heavy jobs run at once on one machine; rerun
  on a quiet machine before calling a failure real.

## Help wanted

- Phone-recorded vertical clips (see [`tests/golden/CLIPS.md`](../tests/golden/CLIPS.md)).
- Word-timing labels for three clips (see [`tests/golden/LABELS.md`](../tests/golden/LABELS.md)).
- A Hindi reader to check the Devanagari shaping in
  [`spikes/d3/results/t2-contact-sheet.png`](../spikes/d3/results/t2-contact-sheet.png).
