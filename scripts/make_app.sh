#!/bin/bash
set -euo pipefail
ROOT=$(cd "$(dirname "$0")/.." && pwd)
APP="${1:-$HOME/Applications}/reBot_cine.app"
mkdir -p "$APP/Contents/MacOS" "$APP/Contents/Resources"
ICON_WORK=$(mktemp -d "${TMPDIR:-/tmp}/rebot-icon.XXXXXX")
trap 'rm -rf "$ICON_WORK"' EXIT
mkdir "$ICON_WORK/reBot_cine.iconset"
for SIZE in 16 32 128 256 512; do
  sips -z "$SIZE" "$SIZE" "$ROOT/computer/launcher/icon.png" --out "$ICON_WORK/reBot_cine.iconset/icon_${SIZE}x${SIZE}.png" >/dev/null
  DOUBLE=$((SIZE * 2))
  sips -z "$DOUBLE" "$DOUBLE" "$ROOT/computer/launcher/icon.png" --out "$ICON_WORK/reBot_cine.iconset/icon_${SIZE}x${SIZE}@2x.png" >/dev/null
done
iconutil -c icns "$ICON_WORK/reBot_cine.iconset" -o "$APP/Contents/Resources/reBot_cine.icns"
cat > "$APP/Contents/Info.plist" <<'PLIST'
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
<key>CFBundleExecutable</key><string>reBot_cine</string>
<key>CFBundleIdentifier</key><string>local.rebot.cine.launcher</string>
<key>CFBundleName</key><string>reBot_cine</string>
<key>CFBundleDisplayName</key><string>reBot_cine</string>
<key>CFBundleIconFile</key><string>reBot_cine.icns</string>
<key>NSCameraUsageDescription</key><string>在控制台显示相机监视器画面。</string>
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
