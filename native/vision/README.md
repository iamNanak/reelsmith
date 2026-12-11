# reelsmith-vision

A small macOS command-line helper that turns raw video frames into person masks with Apple
Vision. The render step uses the mask to put big text _behind_ the speaker.

It never opens files. ffmpeg decodes the clip and pipes frames in; another ffmpeg stores the
masks. That keeps this helper tiny and makes the Node side's job a plain pipe.

```
ffmpeg -i clip.mp4 -vf fps=30,scale=1080:1920 -pix_fmt bgra -f rawvideo - \
  | reelsmith-vision segment --in-size 1080x1920 --out-size 1080x1920 --quality balanced \
  | ffmpeg -f rawvideo -pix_fmt gray -s 1080x1920 -r 30 -i - -c:v ffv1 mask.mkv
```

The `text` command reads BGRA frames the same way and writes one JSON line per frame with
the text lines Vision found (`{"boxes":[{"x","y","w","h","text","confidence"}]}`, 0–1 units,
origin top left). Footage mining uses it to keep burned-in subtitles and captions out of B-roll.

```
ffmpeg -ss 12 -i clip.mp4 -frames:v 1 -f rawvideo -pix_fmt bgra - \
  | reelsmith-vision text --in-size 480x848
```

## Contract

The CLI contract lives in `docs/decisions/0003-package-apis.md` ("Native helper").

| Exit | Meaning                                             | stderr `code`     |
| ---- | --------------------------------------------------- | ----------------- |
| 0    | every input frame got a mask                        |                   |
| 1    | stdin/stdout failed (e.g. reader went away)         | `IO_ERROR`        |
| 2    | bad arguments                                       | `BAD_ARGS`        |
| 3    | macOS older than 12                                 | `UNSUPPORTED_OS`  |
| 4    | input ended inside a frame (whole ones kept)        | `TRUNCATED_FRAME` |
| 5    | Vision or CoreVideo failed                          | `VISION_FAILED`   |
| 137  | killed at launch: Gatekeeper quarantine (see below) | (none)            |

stderr carries one JSON object per line: `start`, `progress` (about once a second, plus a final
one with `"done":true`) and `error`.

- Exit 3 is a safety net: the binary is built for macOS 12+, so on older systems the loader
  usually refuses to start it before our check runs. Treat a spawn failure the same way.
- Vision masks everyone it sees as one mask; a frame with nobody gives an all-zero mask.
- `--ema A` (0 < A ≤ 1) blends each mask with the previous output to damp flicker. Lower is
  steadier but trails fast motion. Off by default.

## Build and test

```
scripts/test.sh            # swift test (adds the Swift Testing plugin path on CLT-only Macs)
scripts/roundtrip.sh       # clip → ffmpeg → helper → ffmpeg; frame count in == out
scripts/build-release.sh   # release build → bin/reelsmith-vision, ad-hoc signed, sha256
```

The scripts build into `bin/.build` rather than SwiftPM's default `.build`: Prettier only reads
the root ignore files, and the root `.gitignore` already covers `native/**/bin/`, so the build
cache's JSON files stay out of `pnpm format:check`. If you run plain `swift build` or
`swift test`, delete `native/vision/.build` afterwards (or pass `--scratch-path bin/.build`).

Tests that need a real frame extract it from the golden clips with ffmpeg at test time and skip
if the clips are missing. Only XCTest-free Swift Testing is used, because the Command Line Tools
do not ship XCTest.

## "Killed: 9" after downloading the binary

macOS marks files downloaded by a browser as quarantined. An ad-hoc-signed helper that is
quarantined is killed by Gatekeeper the moment it starts: exit status 137 (signal 9) and no
output at all. Remove the mark once:

```
xattr -d com.apple.quarantine /path/to/reelsmith-vision
```

Binaries built locally with `scripts/build-release.sh` are never quarantined.
