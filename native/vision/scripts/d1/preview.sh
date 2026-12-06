#!/usr/bin/env bash
# D1 spike (throwaway): side-by-side still for a human halo review.
# Panels, left to right: original | fast | balanced | accurate. In the mask panels the person is
# cut out with the mask and laid on flat green, so leftover background ("halo") around hair,
# hands and shoulders stands out.
#
# usage: scripts/d1/preview.sh <clip-id> <frame-index> <masks-dir> <out.png> [panel-width]
#   masks-dir holds fast.mkv, balanced.mkv, accurate.mkv from run-d1.sh (1080×1920, 30 fps).
set -euo pipefail
here="$(cd "$(dirname "$0")/../.." && pwd)"
repo="$(cd "$here/../.." && pwd)"
clip="$(ls "$repo/tests/golden/clips/$1"/clip.* | head -n 1)"
n="$2" masks="$3" out="$4" pw="${5:-300}"
ph=$(( pw * 16 / 9 ))
pick="select='eq(n\,$n)',setpts=PTS-STARTPTS"

graph="[0:v]fps=30,scale=1080:1920:force_original_aspect_ratio=increase,crop=1080:1920,$pick,format=rgb24,split=4[o][a][b][c];"
for i in 1 2 3; do
  p=$(echo "a b c" | cut -d' ' -f$i)
  graph+="[$i:v]$pick,format=gray[m$p];[$p][m$p]alphamerge[k$p];"
  graph+="color=c=0x00B140:s=1080x1920:d=0.04,format=rgb24[g$p];[g$p][k$p]overlay=shortest=1,format=rgb24[v$p];"
done
graph+="[o][va][vb][vc]hstack=4,scale=$(( pw * 4 )):$ph:flags=area"

ffmpeg -v error -nostdin -i "$clip" -i "$masks/fast.mkv" -i "$masks/balanced.mkv" -i "$masks/accurate.mkv" \
  -filter_complex "$graph" -frames:v 1 -y "$out"
echo "$out $(stat -f%z "$out") bytes"
