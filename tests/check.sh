#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/../extension"
for file in *.js; do node --check "$file"; done
for test in ../tests/*.cjs; do
  if [[ $test != */fit-worker.cjs ]]; then node "$test"; fi
done
