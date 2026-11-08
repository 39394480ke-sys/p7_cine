#!/bin/bash
# Create or update the cine environment on the Raspberry Pi and install the pi package group.
# Downloads go through the Mac's proxy (SSH reverse tunnel), because the Pi has none.
# Run scripts/sync.sh first so the Pi has the current environment.yml and pyproject.toml.
set -euo pipefail
cd "$(dirname "$0")/.."
source scripts/pi.env
GROUP="${1:-pi}"   # pass "base" to install without the pi group
EXTRA='[pi]'; [ "$GROUP" = base ] && EXTRA=''
# If the port is already forwarded (e.g. an open "ssh -R" window), that tunnel is used instead.
ssh -o ExitOnForwardFailure=no -R "$MAC_PROXY_PORT:127.0.0.1:$MAC_PROXY_PORT" "$PI_HOST" bash -s <<REMOTE
set -euo pipefail
export https_proxy=http://127.0.0.1:$MAC_PROXY_PORT http_proxy=http://127.0.0.1:$MAC_PROXY_PORT
cd $PI_DIR
if [ -d $PI_ENV ]; then $PI_MAMBA env update -y -n cine -f environment.yml; else $PI_MAMBA env create -y -f environment.yml; fi
$PI_ENV/bin/pip install -e ".$EXTRA"
$PI_ENV/bin/python -c "import pinocchio, pydantic; print('pinocchio', pinocchio.__version__, 'pydantic', pydantic.VERSION)"
REMOTE
