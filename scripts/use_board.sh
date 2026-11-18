#!/bin/bash
# Pick the main controller board: scripts/use_board.sh rdk | pi   (no argument: show the current one)
# Writes data/computer/board for the scripts and points data/computer/settings.json (the web page) at it.
set -euo pipefail
cd "$(dirname "$0")/.."
if [ $# -eq 0 ]; then source scripts/pi.env; echo "$BOARD  $PI_HOST:$PI_PORT"; exit; fi
case "$1" in rdk|pi) ;; *) echo "usage: $0 [rdk|pi]" >&2; exit 1 ;; esac
mkdir -p data/computer
echo "$1" > data/computer/board
source scripts/pi.env
printf '{\n  "pi_host": "%s",\n  "pi_port": %s,\n  "board": "%s"\n}\n' "${PI_HOST#*@}" "$PI_PORT" "$BOARD" > data/computer/settings.json
echo "$BOARD  $PI_HOST:$PI_PORT  (restart the reBot_cine App or the local service to use it)"
