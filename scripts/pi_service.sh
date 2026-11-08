#!/bin/bash
# Start, stop or watch the Raspberry Pi service.
#   scripts/pi_service.sh start [sim|real]   start in the background (default sim)
#   scripts/pi_service.sh stop
#   scripts/pi_service.sh status
#   scripts/pi_service.sh log                follow the log (Ctrl-C to stop watching)
set -euo pipefail
cd "$(dirname "$0")/.."
source scripts/pi.env
LOG="data/pi/logs/service.log"
case "${1:-}" in
  start)
    DRIVER="${2:-sim}"
    ssh "$PI_HOST" "cd $PI_DIR && mkdir -p data/pi/logs && pkill -f '^python -m pi[.]service' || true; \
      sleep 0.5; PATH=$PI_ENV/bin:\$PATH nohup python -m pi.service --driver $DRIVER --port $PI_PORT \
      > $LOG 2>&1 < /dev/null & sleep 4; tail -5 $LOG"
    ;;
  stop)   ssh "$PI_HOST" "pkill -f '^python -m pi[.]service' && echo stopped || echo 'not running'" ;;
  status) ssh "$PI_HOST" "pgrep -af '^python -m pi[.]service' || echo 'not running'" ;;
  log)    ssh -t "$PI_HOST" "tail -n 50 -f $PI_DIR/$LOG" ;;
  *) echo "usage: $0 start [sim|real] | stop | status | log"; exit 1 ;;
esac
