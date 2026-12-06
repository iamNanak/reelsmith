# Golden-clip suite

Real clips that every PR re-renders. Frame-diff (SSIM) and caption-timing checks gate the merge.

- `manifest.json` lists each clip: `id`, `file`, `category` (podcast, talking head, walk-and-talk,
  low light, backlit, two speakers, Hinglish/Hindi, noisy room, hair and hands crossing the face).
- `clips/` holds source media and `expected/` holds reference renders. Both are gitignored because
  of size; sync them separately.
- Run with `pnpm test:golden`.
- Which clips to add, and how: [`CLIPS.md`](CLIPS.md).

Targets: caption words within 80 ms, 120–200 ms padding at cuts, −14 LUFS / −1 dBTP, music
ducked 10–14 dB, 30 s clip renders in under 3 minutes on an M1 Air.
