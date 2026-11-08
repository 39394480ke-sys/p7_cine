#!/bin/bash
# One-way copy of the code to the Raspberry Pi. Never touches data/ on the Pi.
set -euo pipefail
cd "$(dirname "$0")/.."
source scripts/pi.env
rsync -az --delete \
  --exclude /data/ --exclude .git/ --exclude node_modules/ --exclude __pycache__/ \
  --exclude '*.egg-info/' --exclude build/ --exclude .DS_Store \
  ./ "$PI_HOST:$PI_DIR/"
echo "synced to $PI_HOST:$PI_DIR"
