#!/bin/bash
# Run one command on the Raspberry Pi, inside ~/reBot_cine with the cine environment.
set -euo pipefail
cd "$(dirname "$0")/.."
source scripts/pi.env
TTY=""; [ -t 0 ] && TTY="-t"
ssh $TTY "$PI_HOST" "cd $PI_DIR && PATH=$PI_ENV/bin:\$PATH $*"
