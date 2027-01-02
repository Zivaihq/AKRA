#!/bin/bash
# Build the native AKRA.app (Swift + WKWebView shell + bundled Node sidecar).
# Output: dist/AKRA.app
set -euo pipefail
cd "$(dirname "$0")/.."
ROOT="$PWD"
APP="$ROOT/dist/AKRA.app"
RES="$APP/Contents/Resources"
VERSION="${AKRA_VERSION:-$(node -p "require('./package.json').version")}"
VERSION="${VERSION#v}"

echo "[build-macos] building Swift shell"
mkdir -p "$ROOT/build"
swiftc -O -swift-version 5 -framework AppKit -framework WebKit "$ROOT/native/macos/main.swift" -o "$ROOT/build/AKRA"

echo "[build-macos] assembling bundle"
rm -rf "$APP"
mkdir -p "$APP/Contents/MacOS" "$RES/app/native" "$RES/resources" "$RES/vendor"

cp "$ROOT/build/AKRA" "$APP/Contents/MacOS/AKRA"
chmod +x "$APP/Contents/MacOS/AKRA"

echo "[build-macos] building local Vision helper"
mkdir -p "$ROOT/build" "$RES/bin"
swiftc -O -swift-version 5 -framework Vision -framework ImageIO -framework CoreGraphics "$ROOT/native/macos/vision-helper.swift" -o "$ROOT/build/akra-vision"
cp "$ROOT/build/akra-vision" "$RES/bin/akra-vision"
chmod +x "$RES/bin/akra-vision"

cat > "$APP/Contents/Info.plist" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>CFBundleDevelopmentRegion</key><string>en</string>
  <key>CFBundleExecutable</key><string>AKRA</string>
  <key>CFBundleIdentifier</key><string>com.argon.app</string>
  <key>CFBundleInfoDictionaryVersion</key><string>6.0</string>
  <key>CFBundleName</key><string>AKRA</string>
  <key>CFBundleDisplayName</key><string>AKRA</string>
  <key>CFBundlePackageType</key><string>APPL</string>
  <key>CFBundleShortVersionString</key><string>${VERSION}</string>
  <key>CFBundleVersion</key><string>${VERSION}</string>
  <key>CFBundleIconFile</key><string>AppIcon</string>
  <key>LSMinimumSystemVersion</key><string>13.0</string>
  <key>NSHighResolutionCapable</key><true/>
  <key>NSPrincipalClass</key><string>NSApplication</string>
  <key>NSMicrophoneUsageDescription</key><string>AKRA uses the microphone for voice input in the typing bar and widgets.</string>
  <key>NSCameraUsageDescription</key><string>AKRA uses the camera for camera widgets.</string>
  <key>NSAppleEventsUsageDescription</key><string>AKRA uses Apple Events for automation features.</string>
  <key>NSAppTransportSecurity</key>
  <dict>
    <key>NSAllowsArbitraryLoads</key><true/>
    <key>NSAllowsLocalNetworking</key><true/>
  </dict>
</dict>
</plist>
PLIST

echo "[build-macos] building AppIcon.icns from assets/akra-app-icon-1024.png"
ICON_SRC="$ROOT/assets/akra-app-icon-1024.png"
ICON_OUT="$ROOT/native/macos/AppIcon.icns"
if [ -f "$ICON_SRC" ]; then
  ICONSET_DIR="$(mktemp -d)/AppIcon.iconset"
  mkdir -p "$ICONSET_DIR"
  for s in 16 32 128 256 512; do
    sips -z "$s" "$s" "$ICON_SRC" --out "$ICONSET_DIR/icon_${s}x${s}.png" >/dev/null
    sips -z "$((s*2))" "$((s*2))" "$ICON_SRC" --out "$ICONSET_DIR/icon_${s}x${s}@2x.png" >/dev/null
  done
  iconutil -c icns "$ICONSET_DIR" -o "$ICON_OUT"
  rm -rf "$(dirname "$ICONSET_DIR")"
fi
cp "$ICON_OUT" "$RES/AppIcon.icns"
cp "$ROOT/assets/trayTemplate.png" "$RES/assets/trayTemplate.png" 2>/dev/null || true
mkdir -p "$RES/assets"
cp "$ROOT/assets/trayTemplate.png" "$RES/assets/" 2>/dev/null || true
cp "$ROOT/assets/trayTemplate@2x.png" "$RES/assets/" 2>/dev/null || true

echo "[build-macos] copying Node app files"
cp "$ROOT/service-host.js" "$RES/app/"
cp "$ROOT/package.json" "$RES/app/"
cp "$ROOT/build-info.json" "$RES/app/" 2>/dev/null || true
cp "$ROOT/mcp-server.js" "$RES/app/"
cp "$ROOT/native/host-main.js" "$ROOT/native/electron-compat.js" "$ROOT/native/omb-parent-port.js" "$ROOT/native/cloud-pool-fs.js" "$ROOT/native/onboarding.js" "$RES/app/native/"
rsync -a "$ROOT/services" "$ROOT/registry" "$ROOT/renderer" "$ROOT/assets" "$RES/app/"
mkdir -p "$RES/app/resources"
rsync -a "$ROOT/resources/typing-bar" "$RES/app/resources/"
mkdir -p "$RES/resources"
rsync -a "$ROOT/resources/typing-bar" "$RES/resources/"
rsync -a --exclude 'electron' --exclude 'electron-*' --exclude 'electron-builder*' --exclude 'app-builder-*' --exclude '@electron' --exclude '@electron-*' --exclude 'builder-util*' --exclude 'dmg-builder' --exclude 'playwright' --exclude 'playwright-core' --exclude '@playwright' --exclude '.bin' "$ROOT/node_modules/" "$RES/app/node_modules/" 2>/dev/null || true

echo "[build-macos] copying sidecar runtimes + bundled Node"
NODE_BIN="$(node -e "console.log(process.execPath)")"
cp "$NODE_BIN" "$RES/node"
chmod +x "$RES/node"
cp "$(dirname "$NODE_BIN")/../lib/"libnode*.dylib "$RES/" 2>/dev/null || true
rsync -a "$ROOT/vendor/freellmapi/" "$RES/app/vendor/freellmapi/"
rsync -a "$ROOT/vendor/freellmapi/client/" "$RES/freellmapi-client/"
if [ -d "$ROOT/vendor/openmausbot/dist-native" ]; then
  mkdir -p "$RES/app/vendor/openmausbot"
  for part in package.json dist dist-server dist-native; do
    [ -e "$ROOT/vendor/openmausbot/$part" ] && rsync -a "$ROOT/vendor/openmausbot/$part" "$RES/app/vendor/openmausbot/"
  done
fi
if [ -d "$ROOT/vendor/openmausbot/dist-native/duckdb/node_modules" ]; then
  rsync -a "$ROOT/vendor/openmausbot/dist-native/duckdb/node_modules/" "$RES/duckdb/node_modules/"
fi

for v in openwhispr voicebox hyperframes comfyui comfyui_frontend; do
  if [ -d "$ROOT/vendor/$v" ]; then
    rsync -a --exclude 'node_modules' --exclude '.git' --exclude '__pycache__' --exclude '*.pyc' "$ROOT/vendor/$v/" "$RES/vendor/$v/"
  fi
done

echo "[build-macos] signing (ad-hoc)"
codesign --force --sign - "$APP"
echo "[build-macos] done: $APP"

if [ "${AKRA_SKIP_INSTALL:-0}" != "1" ] && [ -w /Applications ]; then
  echo "[build-macos] installing /Applications/AKRA.app"
  rm -rf "/Applications/AKRA.app"
  cp -R "$APP" "/Applications/AKRA.app"
  touch "/Applications/AKRA.app"
fi
