# HDR → SDR check (D5)

iPhones record HDR video (HLG, sometimes PQ; 10-bit; BT.2020 colours). Reels go out as SDR
BT.709, so encode has to convert. D5 asks: does our conversion look like Apple's own? Apple's
conversion is the reference, because it is what people see when they share the same clip from
Photos.

`compare.sh` makes three SDR versions of one HDR clip and scores two of them against the third:

| Version     | How it is made                                                                                                                                                                                                                           |
| ----------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Reference   | `avconvert --preset PresetHighestQuality`. It is an H.264 preset, and H.264 cannot carry HDR, so AVFoundation tone-maps to SDR BT.709. HEVC and ProRes presets keep HDR, so they are not used.                                           |
| Candidate A | Encode today: `format=yuv420p10le,colorspace=all=bt709:iall=bt2020:format=yuv420p:dither=fsb`, from `HDR_STRATEGIES['colour-approximate']` in `packages/encode/src/domain/colour-steps.ts`. It does no tone mapping (`HDR_APPROXIMATE`). |
| Candidate B | VideoToolbox tone mapping: `hwupload,scale_vt=color_matrix=bt709:color_primaries=bt709:color_transfer=bt709,hwdownload`. If ffmpeg has no `scale_vt`, it uses `zscale` + `tonemap` (hable) instead, when both exist.                     |

The candidates are written losslessly (FFV1), so the score measures the colour conversion and
not encoder loss. Each candidate gets SSIM and PSNR against the reference over the same frames.
**Pass: SSIM (All) ≥ 0.95.** The script also saves three side-by-side stills (reference | A | B)
taken at 25 %, 50 % and 75 % of the clip.

## Run it

macOS only (it needs `avconvert` and VideoToolbox), with `ffmpeg` and `ffprobe` on `PATH`.

```sh
tests/golden/hdr/compare.sh path/to/gate-01.mov            # output in $TMPDIR/reelsmith-hdr-gate-01
tests/golden/hdr/compare.sh path/to/gate-01.mov out/hdr    # or choose the output folder
```

The output folder holds `report.md`, `still-1.png` … `still-3.png`, `reference.mov`,
`candidate-a.mkv`, `candidate-b.mkv` and the logs. Exit codes: `0` the check ran (read the
verdict), `1` usage error or missing tool, `2` the clip is not HDR, `3` no reference could be
made.

If `avconvert` fails, make the reference by hand. In QuickTime Player, use File → Export As →
1080p, and choose H.264 rather than HEVC. Then run again with
`HDR_REFERENCE=path/to/sdr.mov tests/golden/hdr/compare.sh path/to/gate-01.mov`.

## What the owner must supply

`gate-01`: a 10–20 s iPhone clip shot with HDR Video on (Settings → Camera → Record Video).
Include **both indoor and outdoor** light: bright sky, skin tones and a dark corner, in one clip
or as two clips (run the script on each). AirDrop or export it **unmodified**, so it stays HDR.
Check it before running: `ffprobe` should show `color_transfer=arib-std-b67` (HLG) or
`smpte2084` (PQ). Do not commit the clip. It goes wherever `tests/golden` keeps clips, and that
is the golden owner's decision.

## What to do with the result

- **A passes:** colour-approximate is good enough. Keep it, and decide whether to soften the
  `HDR_APPROXIMATE` warning.
- **A fails, B passes:** encode should switch to B. That is a separate change in
  `packages/encode`: a new `HdrStrategy` (for example `'scale-vt'`) in `colour-steps.ts`, made
  the default on macOS, with `scale_vt` and `hwupload` added to `REQUIRED_FILTERS`. Windows still
  needs its own answer, because `scale_vt` is macOS only.
- **Both fail:** look at the stills before deciding. The next options from `colour-steps.ts` are
  the Swift Vision helper (AVAssetReader) or zimg.

## Notes

- Candidate A copies encode's filter text by hand. The script warns if
  `colour-steps.test.ts` no longer contains that exact text, so the copy cannot drift silently.
- The synthetic test pattern (testsrc2 tagged as HLG) proves that the script works end to end. Its
  scores say nothing about real footage: a test pattern is not graded HDR, so only `gate-01`
  counts.
- Rotation: ffmpeg rotates on decode and avconvert keeps the rotation tag, so all three versions
  are compared upright. This was checked on a pattern tagged with a 90° rotation.
