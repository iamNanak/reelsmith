#!/usr/bin/env bash
# Runs `swift test`. With only the Command Line Tools installed (no Xcode), SwiftPM does not pass
# the Swift Testing macro plugin to the compiler, so we add its path when that folder exists.
set -euo pipefail
cd "$(dirname "$0")/.."

plugin_dir="$(xcode-select -p)/usr/lib/swift/host/plugins/testing"
extra=()
if [[ -d "$plugin_dir" ]]; then
  extra=(-Xswiftc -plugin-path -Xswiftc "$plugin_dir")
fi

swift test --scratch-path bin/.build ${extra[@]+"${extra[@]}"} "$@"
