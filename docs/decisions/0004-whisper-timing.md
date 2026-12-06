# 0004: Whisper word timing and filler source (spike D2, partial)

- Status: accepted for Phase 1 defaults; **±80 ms accuracy check pending human labels**
- Date: 2026-12-07
- Code: `packages/analyze/src/application/analyze-deps.ts` (`DEFAULT_SETTINGS`),
  `packages/analyze/src/adapters/whisper.adapter.ts`
- Tools: whisper-cli 1.9.5 and whisper-vad-speech-segments (Homebrew), Apple M5, Metal on

## Context

Analyze turns a clip into timed words. Cuts and captions are only as good as those times: a word
start 300 ms late clips the first sound after a cut and makes captions lag. We also need fillers
("um", "uh"), and an earlier test showed whisper usually drops them.

The plan's D2 spike asks: which model, whether to use whisper's DTW word timing, and where fillers
come from. The pass marks are: English word starts within 80 ms for at least 95% of words,
real-time factor (RTF, processing time ÷ clip length) at most 0.33, and filler recall and
precision at least 0.8.

No hand-made word labels exist yet, so this record measures what can be measured without them
and says plainly what is still open.

## What was measured

Grid: models `base.en`, `base`, `small` (official ggml files, MIT) × DTW on/off × prompt
(none, `"Umm, uh,"`, and a longer `"Umm, uh, so, like, I mean, hmm."`) on `fillers-pauses-01`,
`fillers-pauses-02` and `talking-head-01`, language forced to `en`. 45 runs.

- **RTF**: wall time of one `whisper-cli` call (model load included) ÷ clip length.
- **Zero-length words**: share of words whose end is not after their start, before
  `normalizeWords` repairs them.
- **Fillers**: words matching the hesitation lexicon (`um`, `uh`, `hmm`, …).
- **Onset proxy** (not a substitute for labels): for each Silero VAD speech segment that starts
  after at least 300 ms of silence, the distance from the VAD start to the nearest word start.
  Phrase starts after a pause are where a timing error is easiest to see. Only 3–11 such points
  per clip, so treat these as rough.

Throwaway scripts stayed outside the repo; the procedure above is enough to repeat them. Golden
labels are made as described in `tests/golden/LABELS.md` (on main).

## Results

### Speed

| Model   | English clips, RTF                                                                    | Hindi clip (`hinglish-hindi-01`, `-l auto`), RTF |
| ------- | ------------------------------------------------------------------------------------- | ------------------------------------------------ |
| base.en | 0.019 – 0.035                                                                         | n/a (English only)                               |
| base    | 0.020 – 0.039 (three outliers, 0.10 – 0.15, all with a prompt on `fillers-pauses-02`) | 0.20                                             |
| small   | 0.036 – 0.066                                                                         | **0.43** (over the 0.33 target)                  |

Every English run passes the 0.33 mark with a wide margin. `small` on Hindi does not.

### Timing: DTW makes it worse on this whisper-cli

|                                                  | Offsets (default)                                                   | DTW (`--dtw <model>`) |
| ------------------------------------------------ | ------------------------------------------------------------------- | --------------------- |
| Zero-length words                                | 0 – 3.6% (one outlier: 34% for base.en + prompt on talking-head-01) | 33 – 82%              |
| Median signed gap, first word − VAD onset        | −70 … +170 ms                                                       | **+350 … +1080 ms**   |
| Median onset distance (all clips/models/prompts) | 30 – 260 ms                                                         | 80 – 210 ms           |

Two findings:

1. **DTW is silently skipped unless flash attention is off.** `--dtw base.en` alone returns
   `t_dtw: -1` for every token. It needs `-nfa`. The adapter adds `-nfa` whenever DTW is on.
2. **DTW times land well after the word starts.** With `-nfa`, `t_dtw` (centiseconds) sits a
   median 310–710 ms after the token's own start offset and 350–1080 ms after the VAD onset. It
   behaves like an end-of-token or mid-word mark, not a start. Using it as the word start produces
   mostly zero-length words.

Per-clip onset proxy, offsets timing, no prompt (median ms / share within 80 ms / points):

| Clip              | base.en       | base          | small         |
| ----------------- | ------------- | ------------- | ------------- |
| fillers-pauses-01 | 70 / 55% / 11 | 50 / 64% / 11 | 80 / 55% / 11 |
| fillers-pauses-02 | 170 / 0% / 3  | 170 / 33% / 3 | 130 / 33% / 3 |
| talking-head-01   | 70 / 75% / 4  | 90 / 50% / 4  | 160 / 0% / 4  |

On this proxy, none of the settings reaches "95% within 80 ms". Whether that is whisper's error or
the VAD's (Silero pads segments by 30 ms and starts on breath noise) cannot be told without
labels.

### Fillers

| Clip              | no prompt (all models) | `"Umm, uh,"` base.en / base / small | long prompt base.en / base / small |
| ----------------- | ---------------------- | ----------------------------------- | ---------------------------------- |
| fillers-pauses-01 | 0                      | 1 / 4 / 10                          | 2 / 3 / 9                          |
| fillers-pauses-02 | 0                      | 1 / 0 / 1                           | 2 / 0 / 1                          |
| talking-head-01   | 0                      | 6 / 8 / 0                           | 0 / 8 / 6                          |

Confirmed: **without a prompt, no model writes a single filler** on these clips. A prompt makes
whisper write "uh"/"um", but inconsistently (the same prompt gives `small` 0 fillers on one clip
and 10 on another). It also changes other words: base.en on `fillers-pauses-02` went from 153 to
186–192 words with a prompt. Without labels we cannot tell real "uh"s from invented ones.

### Language and script

- `hinglish-hindi-01` with `-l auto`: `base` and `small` both detect `hi` and return **Devanagari
  only** (`base`: 88 words, `small`: 144 words, 0 Latin-script words, 0 U+FFFD). Even the English
  loanword "Wikipedia" comes back as "विकिपीटिया". `languageTag` therefore marks the transcript
  **`hi`**, not `hi-Latn`. Golden labels for this clip should be typed in Devanagari.
- `base` on Hindi falls into a decoder loop ("नहीं" about 40 times). `dropHallucinations` collapses
  runs of five or more repeats, but the transcript is still poor. `small` does not loop.
- **Auto-detect can mislabel accented English.** `talking-head-01` (English) is detected as `tl`
  (Tagalog) by both `base` (p = 0.76) and `small` (p = 0.61), although the words come out in
  English. Passing `language: 'en'` avoids it.

## Decision (Phase 1 defaults)

1. **Word times come from whisper's token offsets. DTW is off.** On whisper-cli 1.9.5, DTW gives
   later and mostly zero-length starts. The `dtw` setting and the `-nfa` handling stay in the
   code so the experiment can be repeated on a later whisper.cpp.
2. **Models:** `language: 'en'` uses `base.en` (fastest; onset proxy no worse than the others,
   best on 1 of 3 clips).
   `auto` and other languages use `small`, then `base` if `small` is not downloaded. `small` on
   Hindi misses the RTF target (0.43); accepted for Phase 1 because `base` loops on Hindi.
3. **No filler prompt by default.** It is an `englishPrompt` setting, off until labels show its
   precision. Fillers whisper does write are marked by `markFillers` and cut by `suggestCuts`.
   `findVoicedGaps` (speech between words) is built but **not** used for cuts until labels show it
   finds real fillers.
4. **The agent should pass `language` when it knows it.** Auto-detect labelled English as
   Tagalog. The mcp `analyze` tool should take an optional language (owner: mcp).

## Pending (needs human labels)

- **±80 ms word-start accuracy** (EN ≥ 95%, HI ≥ 90%): not measured. The onset proxy above is not
  a pass/fail result.
- Filler recall and precision ≥ 0.8 for: no prompt, `"Umm, uh,"` prompt, voiced gaps.
- Fallback named in the plan if offsets fail: snap word starts to energy onsets within ±60 ms.
- Re-check DTW on the next whisper.cpp release, and `large-v3-turbo` / `medium` (not downloaded).
