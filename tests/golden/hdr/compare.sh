#!/usr/bin/env bash
# D5: compare our HDR -> SDR conversion with Apple's own (avconvert) on one iPhone HDR clip.
#
#   tests/golden/hdr/compare.sh <clip> [outdir]
#
# reference  avconvert --preset PresetHighestQuality (H.264, so AVFoundation tone-maps to SDR BT.709)
# candidate A  the filters encode uses today (packages/encode/src/domain/colour-steps.ts)
# candidate B  VideoToolbox tone mapping (scale_vt), or zscale+tonemap if this ffmpeg has them
#
# Each candidate is scored with SSIM and PSNR against the reference over the same frames.
# Pass: SSIM (All) >= 0.95. Writes report.md and side-by-side stills (reference | A | B).
# Set HDR_REFERENCE=<file> to skip avconvert and use an SDR reference you exported by hand.
#
# Exit codes: 0 ran (read the verdict), 1 usage or missing tool, 2 clip is not HDR,
# 3 the reference could not be made.
set -euo pipefail

PASS_SSIM=0.95
# Candidate A, copied from colour-steps.ts: HDR_STRATEGIES['colour-approximate'] =
# toBt709('bt2020', true). The exact text is asserted in colour-steps.test.ts ("HDR ... ").
ENCODE_HDR_FILTERS='format=yuv420p10le,colorspace=all=bt709:iall=bt2020:format=yuv420p:dither=fsb'
SDR_TAGS='setparams=color_primaries=bt709:color_trc=bt709:colorspace=bt709'
LOSSLESS=(-c:v ffv1 -level 3 -an)

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "$SCRIPT_DIR/../../.." && pwd)"

die() { echo "compare.sh: $2" >&2; exit "$1"; }
log() { echo "==> $*"; }

need_tools() {
  local tool
  for tool in ffmpeg ffprobe; do
    command -v "$tool" >/dev/null || die 1 "$tool is not on PATH."
  done
}

has_filter() { ffmpeg -hide_banner -filters 2>/dev/null | awk '{print $2}' | grep -qx "$1"; }

probe() { # probe <file> <entries> -> key=value lines for the first video stream
  ffprobe -v error -select_streams v:0 -show_entries "stream=$2" -of default=nw=1 "$1"
}

field() { sed -n "s/^$1=//p" <<<"$2" | head -n 1; }

check_drift() { # warn when encode's HDR filters no longer match what this script copies
  local test_file="$REPO_ROOT/packages/encode/src/domain/colour-steps.test.ts"
  if [[ -f "$test_file" ]] && ! grep -qF "colorspace=all=bt709:iall=bt2020:format=yuv420p:dither=fsb" "$test_file"; then
    echo "WARNING: colour-steps.test.ts no longer has the filters candidate A copies; update ENCODE_HDR_FILTERS." >&2
  fi
}

probe_clip() {
  local facts pix
  facts="$(probe "$CLIP" codec_name,width,height,pix_fmt,bits_per_raw_sample,color_transfer,color_primaries,color_space,r_frame_rate,nb_frames)" \
    || die 1 "ffprobe could not read $CLIP."
  TRANSFER="$(field color_transfer "$facts")"
  PRIMARIES="$(field color_primaries "$facts")"
  MATRIX="$(field color_space "$facts")"
  pix="$(field pix_fmt "$facts")"
  DEPTH="$(field bits_per_raw_sample "$facts")"
  [[ "$DEPTH" =~ ^[0-9]+$ ]] || DEPTH="$(sed -nE 's/.*p([0-9]{2})(le|be)$/\1/p' <<<"$pix")"
  DEPTH="${DEPTH:-8}"
  CLIP_FACTS="codec $(field codec_name "$facts"), $(field width "$facts")x$(field height "$facts"), $pix, ${DEPTH}-bit, rate $(field r_frame_rate "$facts"), frames $(field nb_frames "$facts")"
  case "$TRANSFER" in
    arib-std-b67) KIND=HLG ;;
    smpte2084) KIND=PQ ;;
    *) die 2 "$CLIP is not HDR (transfer '${TRANSFER:-untagged}', primaries '${PRIMARIES:-untagged}', ${DEPTH}-bit). D5 needs an HLG or PQ clip, e.g. an iPhone clip shot with HDR Video on." ;;
  esac
  log "clip: $KIND, primaries ${PRIMARIES:-untagged}, matrix ${MATRIX:-untagged}; $CLIP_FACTS"
  [[ "$PRIMARIES" == bt2020 && "$DEPTH" -ge 10 ]] \
    || echo "WARNING: expected BT.2020 primaries and 10-bit; got '${PRIMARIES:-untagged}', ${DEPTH}-bit." >&2
}

make_reference() {
  REF="$OUT/reference.mov"
  if [[ -n "${HDR_REFERENCE:-}" ]]; then
    [[ -f "$HDR_REFERENCE" ]] || die 3 "HDR_REFERENCE=$HDR_REFERENCE does not exist."
    REF="$HDR_REFERENCE"; REF_HOW="supplied by hand (HDR_REFERENCE)"
  else
    command -v avconvert >/dev/null \
      || die 3 "avconvert not found (it ships with macOS). Export an SDR H.264 copy by hand (see README) and rerun with HDR_REFERENCE=<file>."
    log "reference: avconvert --preset PresetHighestQuality"
    if ! avconvert --source "$CLIP" --preset PresetHighestQuality --output "$REF" --replace >"$OUT/avconvert.log" 2>&1; then
      die 3 "avconvert failed on $CLIP (log: $OUT/avconvert.log). Export an SDR H.264 copy by hand (see README) and rerun with HDR_REFERENCE=<file>."
    fi
    REF_HOW="avconvert --preset PresetHighestQuality (H.264; AVFoundation converts HDR to SDR)"
  fi
  local facts transfer
  facts="$(probe "$REF" width,height,color_transfer,color_primaries,nb_frames)" || die 3 "cannot read reference $REF."
  transfer="$(field color_transfer "$facts")"
  [[ "$transfer" == arib-std-b67 || "$transfer" == smpte2084 ]] \
    && die 3 "the reference $REF is still HDR (transfer $transfer); it is not an SDR reference."
  REF_W="$(field width "$facts")"; REF_H="$(field height "$facts")"
  REF_FACTS="${REF_W}x${REF_H}, transfer ${transfer:-untagged}, primaries $(field color_primaries "$facts"), frames $(field nb_frames "$facts")"
  log "reference: $REF_FACTS"
}

make_candidate_a() {
  log "candidate A: encode's current filters"
  A_FILTERS="$ENCODE_HDR_FILTERS,$SDR_TAGS"
  ffmpeg -hide_banner -loglevel error -y -i "$CLIP" -vf "$A_FILTERS" "${LOSSLESS[@]}" "$OUT/candidate-a.mkv"
}

make_candidate_b() {
  B_FILE=""
  if has_filter scale_vt && has_filter hwupload; then
    B_NAME="VideoToolbox scale_vt"
    B_FILTERS="format=p010le,hwupload,scale_vt=color_matrix=bt709:color_primaries=bt709:color_transfer=bt709,hwdownload,format=p010le,format=yuv420p,$SDR_TAGS"
    B_ARGS=(-init_hw_device videotoolbox=vt -filter_hw_device vt)
  elif has_filter zscale && has_filter tonemap; then
    B_NAME="zscale + tonemap (hable)"
    B_FILTERS="zscale=t=linear:npl=100,format=gbrpf32le,zscale=p=bt709,tonemap=hable:desat=0,zscale=t=bt709:m=bt709:r=tv,format=yuv420p,$SDR_TAGS"
    B_ARGS=()
  else
    B_NAME="none"; B_FILTERS="(no scale_vt, no zscale+tonemap in this ffmpeg)"
    log "candidate B: skipped, this ffmpeg has neither scale_vt nor zscale+tonemap"
    return 0
  fi
  log "candidate B: $B_NAME"
  if ffmpeg -hide_banner -loglevel error -y "${B_ARGS[@]+"${B_ARGS[@]}"}" -i "$CLIP" -vf "$B_FILTERS" \
    "${LOSSLESS[@]}" "$OUT/candidate-b.mkv" 2>"$OUT/candidate-b.log"; then
    B_FILE="$OUT/candidate-b.mkv"
  else
    log "candidate B: ffmpeg failed (log: $OUT/candidate-b.log)"
    B_NAME="$B_NAME (failed)"
  fi
}

# score <candidate> -> "ssim_all ssim_y psnr_avg frames"
score() {
  local text fit="scale=${REF_W}:${REF_H},format=yuv420p,setpts=PTS-STARTPTS"
  local ref="format=yuv420p,setpts=PTS-STARTPTS"
  text="$(ffmpeg -hide_banner -i "$1" -i "$REF" -filter_complex \
    "[0:v]$fit,split[a0][a1];[1:v]$ref,split[r0][r1];[a0][r0]ssim=shortest=1;[a1][r1]psnr=shortest=1" \
    -f null - 2>&1)" || { echo "$text" >&2; die 1 "scoring $1 failed."; }
  local all y psnr frames
  all="$(sed -nE 's/.*SSIM .* All:([0-9.]+).*/\1/p' <<<"$text" | tail -n 1)"
  y="$(sed -nE 's/.*SSIM Y:([0-9.]+).*/\1/p' <<<"$text" | tail -n 1)"
  psnr="$(sed -nE 's/.*PSNR .* average:([0-9.a-z]+).*/\1/p' <<<"$text" | tail -n 1)"
  frames="$(sed -nE 's/.*frame= *([0-9]+).*/\1/p' <<<"$text" | tail -n 1)"
  echo "${all:-?} ${y:-?} ${psnr:-?} ${frames:-?}"
}

verdict() { awk -v s="$1" -v p="$PASS_SSIM" 'BEGIN { print (s + 0 >= p) ? "PASS" : "FAIL" }'; }

make_stills() {
  local duration t i inputs=() chain="" n=0 file
  duration="$(ffprobe -v error -show_entries format=duration -of csv=p=0 "$REF")"
  STILLS=()
  for i in 1 2 3; do
    t="$(awk -v d="$duration" -v i="$i" 'BEGIN { printf "%.3f", d * (i * 0.25) }')"
    inputs=(); chain=""; n=0
    for file in "$REF" "$OUT/candidate-a.mkv" ${B_FILE:+"$B_FILE"}; do
      inputs+=(-ss "$t" -i "$file")
      chain+="[$n:v]scale=-2:960,format=rgb24[s$n];"; n=$((n + 1))
    done
    chain+="$(for ((k = 0; k < n; k++)); do printf '[s%d]' "$k"; done)hstack=inputs=$n"
    ffmpeg -hide_banner -loglevel error -y "${inputs[@]}" -filter_complex "$chain" -frames:v 1 "$OUT/still-$i.png"
    STILLS+=("still-$i.png (t=${t}s)")
  done
}

write_report() {
  local b_row="| B | $B_NAME | — | — | — | — | not run |"
  [[ -n "$B_FILE" ]] && b_row="| B | $B_NAME | $B_SSIM | $B_Y | $B_PSNR | $B_FRAMES | $(verdict "$B_SSIM") |"
  cat >"$OUT/report.md" <<EOF
# D5 HDR -> SDR comparison

- Clip: \`$CLIP\` ($KIND, primaries ${PRIMARIES:-untagged}, matrix ${MATRIX:-untagged}; $CLIP_FACTS)
- Reference: $REF_HOW; $REF_FACTS
- ffmpeg: $(ffmpeg -hide_banner -version | head -n 1)
- macOS: $(sw_vers -productVersion 2>/dev/null || echo unknown)
- Pass when SSIM (All) >= $PASS_SSIM against the reference.

| Candidate | Path | SSIM All | SSIM Y | PSNR avg (dB) | Frames | Verdict |
| --------- | ---- | -------- | ------ | ------------- | ------ | ------- |
| A | encode today (colour-approximate) | $A_SSIM | $A_Y | $A_PSNR | $A_FRAMES | $(verdict "$A_SSIM") |
$b_row

## Filters

- A: \`$A_FILTERS\` (from \`packages/encode/src/domain/colour-steps.ts\`)
- B: \`$B_FILTERS\`

## Stills (left to right: reference | A | B)

$(printf -- '- %s\n' "${STILLS[@]}")

## Next step

If A fails and B passes, encode should add B as an \`HdrStrategy\` and make it the default
(a separate change in \`packages/encode\`). If both fail, look at the stills before deciding.
EOF
}

main() {
  [[ $# -ge 1 && $# -le 2 ]] || die 1 "usage: compare.sh <clip> [outdir]"
  CLIP="$1"
  [[ -f "$CLIP" ]] || die 1 "no such file: $CLIP"
  OUT="${2:-${TMPDIR:-/tmp}/reelsmith-hdr-$(basename "${CLIP%.*}")}"
  need_tools
  check_drift
  probe_clip
  mkdir -p "$OUT"
  make_reference
  make_candidate_a
  make_candidate_b
  log "scoring (this decodes every frame of each file)"
  read -r A_SSIM A_Y A_PSNR A_FRAMES <<<"$(score "$OUT/candidate-a.mkv")"
  B_SSIM=""; B_Y=""; B_PSNR=""; B_FRAMES=""
  [[ -n "$B_FILE" ]] && read -r B_SSIM B_Y B_PSNR B_FRAMES <<<"$(score "$B_FILE")"
  make_stills
  write_report
  echo
  echo "A  encode today        SSIM $A_SSIM  PSNR $A_PSNR dB  -> $(verdict "$A_SSIM")"
  if [[ -n "$B_FILE" ]]; then
    echo "B  $B_NAME  SSIM $B_SSIM  PSNR $B_PSNR dB  -> $(verdict "$B_SSIM")"
  else
    echo "B  $B_NAME  -> not run"
  fi
  echo "report: $OUT/report.md"
}

main "$@"
