#!/bin/bash
# Shared by sync.sh and the Mac launcher. Untracked files are not in git diff HEAD.
set -euo pipefail
cd "$(dirname "$0")/.."
rev=$(git rev-parse HEAD)
if [ -n "$(git status --porcelain)" ]; then
  hash=$(git diff HEAD -- | shasum -a 256)
  rev="$rev+${hash:0:8}"
fi
printf '%s\n' "$rev"
