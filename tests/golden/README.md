# Golden-clip suite

Real clips that every render, encode or analyze change re-renders. Frame-diff (SSIM) and
caption-timing checks gate the merge.

- `manifest.json` lists each clip: `id`, `file`, `category` (podcast, talking head, walk-and-talk,
  low light, backlit, two speakers, Hinglish/Hindi, noisy room, hair and hands crossing the face).
- `clips/` holds source media and `expected/` holds approved renders. Both are gitignored because
  of size; `pnpm golden:fetch` and `pnpm golden:sync` download them.
- `recipes/<clip>.<style>.recipe.json` is one golden case: which cuts, emphasis and featured words
  to use, written by word text so it survives re-transcription (`harness/recipe.ts`).
  A second case for the same clip and style is named `<clip>.<style>.<variant>.recipe.json`,
  e.g. `talking-head-01.mural.hook` with a `hook` card (`until` is the spoken phrase whose last
  word ends the hold).
- A recipe may have `broll` (decision 0014): pictures over chosen words, each naming a generated
  fixture (`landscape-exif.jpg` with EXIF orientation 6, `alpha.png`, `portrait.png`, `tiny.png`)
  by `asset`, with `from`/`to` phrases and a layout. The run makes the fixtures from FFmpeg
  sources into `output/<run>/broll-fixtures/` (`harness/broll-fixtures.ts`); no picture is committed
  and no third-party image is used. `talking-head-01.mural.broll` shows six layouts. Its still
  times are `broll-<id>`, one at the middle of each window. Part A has pictures only (video is Part B).
- `pnpm test:golden` runs the pure check tests (also in CI). The real renders below run only on a
  Mac with whisper models and the Vision helper; CI has neither.
- Which clips to add, and how: [`CLIPS.md`](CLIPS.md). Hand-made word timings: [`LABELS.md`](LABELS.md).

Targets: caption words within 80 ms, 120–200 ms padding at cuts, −14 LUFS / −1 dBTP, music
ducked 10–14 dB, 30 s clip renders in under 3 minutes on an M1 Air.

## Running the suite

Set up once: `pnpm install`, `native/vision/scripts/build-release.sh`, whisper models in
`REELSMITH_MODELS_DIR` (or Application Support), clips via `pnpm golden:fetch`.

```sh
pnpm golden:run --set smoke            # talking-head-01, fillers-pauses-02, hinglish-hindi-01
pnpm golden:run --set all --fresh      # every recipe, analyze included
pnpm golden:run --clip talking-head-01 --style billboard-fixture
```

- **Pinned** (the default when `expected/<case>/analysis.json` exists, or `--pinned`): the
  approved analysis and person mask are copied into the run's `REELSMITH_HOME`, so only render
  and encode are measured, without whisper noise. **Fresh** (`--fresh`) runs analyze too.
- Each case: loudness, duration, size, no clipped words, caption events, SSIM against
  `expected/<case>/reel.mp4` (worst frame ≥ 0.97, mean ≥ 0.985; different frame counts fail),
  caption drift against the approved report (±1 frame), caption timing when
  `clips/<clip>/labels.txt` exists, cut padding 120–200 ms, and how it was analysed (a missing
  person mask is noted as `masks-unavailable`), the render's stage times (`speed`, never fails) and,
  for a hook recipe, `hook`: a `hook` cue from 0 ms, no caption under it unless the plan keeps
  them, captions back after. Hook recipes also get stills at 0 ms, 400 ms, mid-hook and 200 ms
  after it, and the determinism check (pinned runs).
- **Determinism** (pinned runs, first case and hook cases): a short plan is rendered twice and the decoded
  frames are compared with `ffmpeg -f framemd5`. The MP4 bytes are not compared: two identical
  renders give different file hashes (container metadata) but the same frame hashes.
- No approved reference shows as `skip ssim: no reference`, never as a pass.
- Output: `output/<run>/report.md`, `report.json`, and per case `reel.mp4`, `report.json`,
  `analysis.json`, `person-mask.mkv`, `stills/` and `compare/` (expected | new, side by side).
  Exit code 1 on any failed check. A crash or timeout (`REELSMITH_GOLDEN_TIMEOUT_MS`, default
  20 min) fails that case with the server log and the run moves on. A missing clip is skipped
  with a fetch hint; `REELSMITH_GOLDEN_REQUIRE=1` makes it a failure.

## Approving a new baseline

```sh
pnpm golden:approve                    # dry run: what would change in expected/
pnpm golden:approve --yes              # newest run → expected/, writes expected.lock.json
pnpm golden:approve --clip talking-head-01 --run tests/golden/output/<run> --yes
```

Approve copies each case into a staging folder and swaps it in with a rename, so an interrupted
approve never leaves half a case. `expected/expected.lock.json` holds the sha256 of every file,
the git commit and the date. Cases whose own checks failed are refused; failed SSIM or caption
drift are allowed, since a deliberate look change is exactly when you approve.

## Sharing the baseline

```sh
pnpm golden:sync                       # download golden-expected-v1 and check every sha256
pnpm golden:sync --tag golden-expected-v2
```

Sync stops and names the file when a sha256 does not match the lock, and writes nothing. Only
cases whose clip is `redistributable` in the manifest travel in the release; the others (Mixkit
clips) are made locally with `pnpm golden:run --fresh` and `pnpm golden:approve --yes`.

**Uploading a release is lead-only, and only with Nanak's OK.** It is never scripted:

```sh
pnpm golden:sync --pack /tmp/golden-expected-v2      # re-shareable cases, flattened, plus lock
gh release create golden-expected-v2 --repo iamNanak/reelsmith \
  --title "Golden expected renders v2" --notes "Approved at <commit>" /tmp/golden-expected-v2/*
```

Then bump the default tag in `runner/sync.ts`.
