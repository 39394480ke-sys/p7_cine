#!/bin/bash
set -euo pipefail
ROOT=$(cd "$(dirname "$0")/.." && pwd)
APP="${1:-$HOME/Applications}/reBot_cine.app"
mkdir -p "$APP/Contents/MacOS"
cat > "$APP/Contents/Info.plist" <<'PLIST'
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
<key>CFBundleExecutable</key><string>reBot_cine</string>
<key>CFBundleIdentifier</key><string>local.rebot.cine.launcher</string>
<key>CFBundleName</key><string>reBot_cine</string>
<key>CFBundlePackageType</key><string>APPL</string>
<key>NSHighResolutionCapable</key><true/>
</dict></plist>
PLIST
{
  printf '#!/bin/bash\n'
  printf 'cd %q || exit 1\n' "$ROOT"
  printf 'exec %q -m computer.launcher\n' "$HOME/mamba/envs/cine/bin/python"
} > "$APP/Contents/MacOS/reBot_cine"
chmod +x "$APP/Contents/MacOS/reBot_cine"
printf '已生成 %s\n' "$APP"
