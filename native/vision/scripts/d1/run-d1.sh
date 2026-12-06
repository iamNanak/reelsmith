#!/usr/bin/env bash
# D1 spike (throwaway): speed, stability and size of Vision person masks on golden clips.
# For each clip × quality: up to 30 s at 1080×1920 (cover-crop, 30 fps) through
#   ffmpeg → reelsmith-vision → ffmpeg FFV1, timed end to end (pipes included).
# Writes CSV rows to stdout; masks and logs go to $D1_WORK (default: a temp dir).
#
# usage: scripts/d1/run-d1.sh [clip-id ...]
set -euo pipefail
here="$(cd "$(dirname "$0")/../.." && pwd)"
repo="$(cd "$here/../.." && pwd)"
work="${D1_WORK:-$(mktemp -d)}"
mkdir -p "$work"

clips=("$@")
[[ ${#clips[@]} -gt 0 ]] || clips=(talking-head-01 backlit-01 low-light-01 hair-hands-face-01 podcast-two-speakers-01)
configs=("fast" "balanced" "accurate" "balanced:0.5")
W=1080 H=1920 SECONDS_MAX=30
VF="fps=30,scale=$W:$H:force_original_aspect_ratio=increase,crop=$W:$H"

"$here/scripts/build-release.sh" >/dev/null
bin="$here/bin/reelsmith-vision"
stats="$work/mask-stats"
swiftc -O "$here/scripts/d1/mask-stats.swift" -o "$stats" 2>/dev/null

now() { perl -MTime::HiRes=time -e 'printf "%.3f", time'; }

echo "clip,config,frames,wall_s,pipeline_fps,decode_only_fps,mask_bytes,mask_mb_per_30s,coverage,iou_mean,iou_p5,iou_min,still_pairs,still_iou_mean,still_iou_p5,still_iou_min"
for clip_id in "${clips[@]}"; do
  clip="$(ls "$repo/tests/golden/clips/$clip_id"/clip.* | head -n 1)"
  dir="$work/$clip_id"
  mkdir -p "$dir"
  # Small grayscale copy of the video, only for finding still frames.
  ffmpeg -v error -nostdin -t $SECONDS_MAX -i "$clip" -map 0:v:0 \
    -vf "$VF,scale=90:160,format=gray" -f rawvideo -y "$dir/motion.gray"
  t0=$(now)
  ffmpeg -v error -nostdin -t $SECONDS_MAX -i "$clip" -map 0:v:0 -vf "$VF" -pix_fmt bgra -f rawvideo - >/dev/null
  t1=$(now)
  decode_frames=$(( $(stat -f%z "$dir/motion.gray") / (90 * 160) ))
  decode_fps=$(echo "scale=1; $decode_frames / ($t1 - $t0)" | bc)

  for config in "${configs[@]}"; do
    quality="${config%%:*}"
    ema=()
    [[ "$config" == *:* ]] && ema=(--ema "${config#*:}")
    name="${config/:/-ema}"
    t0=$(now)
    ffmpeg -v error -nostdin -t $SECONDS_MAX -i "$clip" -map 0:v:0 -vf "$VF" -pix_fmt bgra -f rawvideo - \
      | "$bin" segment --in-size ${W}x$H --out-size ${W}x$H --quality "$quality" ${ema[@]+"${ema[@]}"} 2>"$dir/$name.log" \
      | ffmpeg -v error -f rawvideo -pix_fmt gray -s ${W}x$H -r 30 -i - -c:v ffv1 -y "$dir/$name.mkv"
    t1=$(now)
    bytes=$(stat -f%z "$dir/$name.mkv")
    json=$(ffmpeg -v error -i "$dir/$name.mkv" -f rawvideo -pix_fmt gray - | "$stats" $W $H "$dir/motion.gray" 90 160)
    frames=$(echo "$json" | sed -E 's/.*"frames":([0-9]+).*/\1/')
    field() { echo "$json" | sed -E "s/.*\"$1\":([^,}]+).*/\1/"; }
    fps=$(echo "scale=1; $frames / ($t1 - $t0)" | bc)
    mb30=$(echo "scale=2; $bytes * 900 / $frames / 1000000" | bc)
    echo "$clip_id,$name,$frames,$(echo "$t1 - $t0" | bc),$fps,$decode_fps,$bytes,$mb30,$(field meanCoverage),$(field iouMean),$(field iouP5),$(field iouMin),$(field stillPairs),$(field stillIouMean),$(field stillIouP5),$(field stillIouMin)"
  done
done
