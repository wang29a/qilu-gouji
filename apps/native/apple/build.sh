#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/.."
test -s build/assets/game.js || { echo '请先执行 pnpm prepare-assets'; exit 1; }
mkdir -p dist
case "${1:-mac}" in
mac)
  bundle='dist/齐鲁够级.app'
  contents="$bundle/Contents"
  mkdir -p "$contents/MacOS" "$contents/Resources/assets" build/Qilu.iconset
  cp -R build/assets/ "$contents/Resources/assets/"
  for n in 16 32 128 256 512; do
    sips -z "$n" "$n" build/assets/logo.png --out "build/Qilu.iconset/icon_${n}x${n}.png" >/dev/null
    sips -z "$((2*n))" "$((2*n))" build/assets/logo.png --out "build/Qilu.iconset/icon_${n}x${n}@2x.png" >/dev/null
  done
  iconutil -c icns build/Qilu.iconset -o "$contents/Resources/Qilu.icns"
  cat > "$contents/Info.plist" <<'PLIST'
<?xml version="1.0" encoding="UTF-8"?>
<plist version="1.0"><dict>
<key>CFBundleIdentifier</key><string>com.qilugouji.local</string>
<key>CFBundleName</key><string>齐鲁够级</string>
<key>CFBundleDisplayName</key><string>齐鲁够级</string>
<key>CFBundleExecutable</key><string>QiluGouji</string>
<key>CFBundleIconFile</key><string>Qilu.icns</string>
<key>CFBundleShortVersionString</key><string>1.0</string>
<key>CFBundleVersion</key><string>1</string>
<key>CFBundlePackageType</key><string>APPL</string>
<key>NSHighResolutionCapable</key><true/>
<key>LSMinimumSystemVersion</key><string>13.0</string>
</dict></plist>
PLIST
  for arch in arm64 x86_64; do
    swiftc -swift-version 5 -O -target "$arch-apple-macos13.0" -parse-as-library apple/{App,Game}.swift -o "build/Qilu-$arch"
  done
  lipo -create build/Qilu-arm64 build/Qilu-x86_64 -o "$contents/MacOS/QiluGouji"
  codesign --force --sign - "$bundle"
  codesign --verify --strict "$bundle"
  ditto -c -k --keepParent "$bundle" dist/Qilu-macOS.zip
  ;;
ios)
  export DEVELOPER_DIR="${DEVELOPER_DIR:-/Applications/Xcode.app/Contents/Developer}"
  mkdir -p dist/iOS/assets
  cp -R build/assets/ dist/iOS/assets/
  cp apple/{App,Game}.swift apple/project.yml dist/iOS/
  cp build/assets/icon120.png dist/iOS/Icon60@2x.png
  cp build/assets/icon180.png dist/iOS/Icon60@3x.png
  (cd dist/iOS && xcodegen generate)
  xcodebuild -project dist/iOS/QiluGouji.xcodeproj -scheme QiluGouji -configuration Release \
    -destination 'generic/platform=iOS' -derivedDataPath build/DerivedData CODE_SIGNING_ALLOWED=NO build
  ditto -c -k --keepParent dist/iOS dist/Qilu-iPhone-Xcode.zip
  ;;
*) exit 2 ;;
esac
