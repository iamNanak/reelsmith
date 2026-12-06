#!/usr/bin/env bash
# Integration test: clip → ffmpeg (BGRA) → reelsmith-vision → ffmpeg (FFV1 gray mask).
# Passes when the number of frames ffmpeg decoded equals the number of mask frames in the file.
#
# usage: scripts/roundtrip.sh [clip-id] [quality] [WxH] [seconds]
#   defaults: talking-head-01 balanced 540x960 5
# env: REELSMITH_VISION=<binary> to test a prebuilt binary instead of `swift build -c release`.
set -euo pipefail
here="$(cd "$(dirname "$0")/.." && pwd)"
repo="$(cd "$here/../.." && pwd)"

clip_id="${1:-talking-head-01}"
quality="${2:-balanced}"
size="${3:-540x960}"
seconds="${4:-5}"
w="${size%x*}"
h="${size#*x}"

clip="$(ls "$repo/tests/golden/clips/$clip_id"/clip.* 2>/dev/null | head -n 1 || true)"
[[ -n "$clip" ]] || { echo "SKIP: clip $clip_id not found (golden clips are not in git)"; exit 0; }
command -v ffmpeg >/dev/null || { echo "SKIP: ffmpeg not on PATH"; exit 0; }

work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT

bin="${REELSMITH_VISION:-}"
if [[ -z "$bin" ]]; then
  (cd "$here" && swift build -c release --scratch-path "$here/bin/.build" >"$work/build.log" 2>&1) || { cat "$work/build.log"; exit 1; }
  bin="$(cd "$here" && swift build -c release --scratch-path "$here/bin/.build" --show-bin-path)/reelsmith-vision"
fi

ffmpeg -v error -nostdin -t "$seconds" -i "$clip" -map 0:v:0 \
  -vf "fps=30,scale=$w:$h:force_original_aspect_ratio=increase,crop=$w:$h" \
  -pix_fmt bgra -f rawvideo -progress "$work/in.progress" - \
  | "$bin" segment --in-size "$size" --out-size "$size" --quality "$quality" 2>"$work/helper.log" \
  | ffmpeg -v error -f rawvideo -pix_fmt gray -s "$size" -r 30 -i - -c:v ffv1 -y "$work/mask.mkv"

frames_in="$(grep '^frame=' "$work/in.progress" | tail -n 1 | cut -d= -f2)"
frames_out="$(ffprobe -v error -count_frames -select_streams v:0 \
  -show_entries stream=nb_read_frames -of csv=p=0 "$work/mask.mkv")"

echo "clip=$clip_id quality=$quality size=$size frames_in=$frames_in frames_out=$frames_out"
tail -n 1 "$work/helper.log"
if [[ "$frames_in" -gt 0 && "$frames_in" == "$frames_out" ]]; then
  echo "PASS"
else
  echo "FAIL: frame counts differ"
  exit 1
fi
