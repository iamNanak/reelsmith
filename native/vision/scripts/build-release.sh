#!/usr/bin/env bash
# Builds an optimised reelsmith-vision for this Mac's architecture, copies it to
# native/vision/bin/ (gitignored), signs it ad hoc, checks the signature and writes a sha256.
#
# Intel (x86_64) builds: the macOS 27 SDK no longer links x86_64 with the Command Line Tools,
# so an Intel binary has to be built on a machine or SDK that still supports it.
set -euo pipefail
here="$(cd "$(dirname "$0")/.." && pwd)"
cd "$here"

log="$(mktemp)"
trap 'rm -f "$log"' EXIT
swift build -c release --scratch-path bin/.build >"$log" 2>&1 || { cat "$log"; exit 1; }
built="$(swift build -c release --scratch-path bin/.build --show-bin-path)/reelsmith-vision"

mkdir -p bin
cp -f "$built" bin/reelsmith-vision
# Ad-hoc signature ("-"): no Apple developer identity, but Apple silicon refuses to run
# unsigned arm64 code, and a stable signature keeps the binary's identity across copies.
codesign --force --sign - --timestamp=none bin/reelsmith-vision
codesign --verify --strict bin/reelsmith-vision
(cd bin && shasum -a 256 reelsmith-vision >reelsmith-vision.sha256)

echo "built: $here/bin/reelsmith-vision ($(lipo -archs bin/reelsmith-vision))"
echo "sha256: $(cut -d' ' -f1 bin/reelsmith-vision.sha256)"
bin/reelsmith-vision version
