#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")"
mkdir -p build dist
version=$(awk -F'"' '/^version = /{print $2;exit}' Cargo.toml)
archive="dist/Qilu-Metal-$(uname -m).zip"
app="dist/齐鲁够级 Metal.app"
bundle_id=com.qilugouji.metal
display_name=齐鲁够级
unset QILU_PREVIEW
if [[ ${1:-} == --preview ]]; then
  export QILU_PREVIEW=1
  version=1.2.0
  bundle_id+=.preview
  display_name="齐鲁够级 · 棋逢对手"
  app="dist/$display_name.app"
  archive="dist/QiluGouji-$version-preview-macOS-$(uname -m).zip"
fi
if [[ ${1:-} != --frozen-assets ]]; then
  tmp=$(mktemp -d build/snapshot.XXXXXX)
  trap 'rm -rf "$tmp"' EXIT
  node prepare.mjs "$tmp/assets"
  node menus.mjs "$tmp/assets/game.js"
  node --import tsx --input-type=module -e "import { fixtureSave } from './tests/fixture.ts'; process.stdout.write(fixtureSave(true))" > "$tmp/six.json"
  if [[ -d build/assets ]]; then mv build/assets "$tmp/previous"; fi
  mv "$tmp/assets" build/assets
  mv "$tmp/six.json" build/six.json
fi
test -s build/assets/game.js
# Keep the default deployment target for compiler plugins. The app requires macOS 13 via Info.plist and the Swift bridge.
cargo build --release --locked
c="$app/Contents"
mkdir -p "$c/MacOS" "$c/Resources" "$c/Frameworks" build/Qilu.iconset
if [[ ${1:-} == --universal ]]; then
  other=x86_64-apple-darwin
  if [[ $(uname -m) == x86_64 ]]; then other=aarch64-apple-darwin; fi
  MACOSX_DEPLOYMENT_TARGET=13.0 cargo build --release --locked --target "$other"
  lipo -create target/{release,"$other"/release}/qilu-metal -output "$c/MacOS/qilu-metal"
  lipo -create target/{release,"$other"/release}/libQiluHost.dylib -output "$c/Frameworks/libQiluHost.dylib"
  archive="dist/QiluGouji-$version-macOS-Universal.zip"
else
  cp target/release/qilu-metal "$c/MacOS/"
  cp target/release/libQiluHost.dylib "$c/Frameworks/"
fi
if [[ -d "$c/Resources/assets" ]]; then rm -rf "$c/Resources/assets"; fi
cp -R build/assets "$c/Resources/"
for n in 16 32 128 256 512; do
  sips -z "$n" "$n" build/assets/logo.png --out "build/Qilu.iconset/icon_${n}x${n}.png" >/dev/null
  sips -z "$((2*n))" "$((2*n))" build/assets/logo.png --out "build/Qilu.iconset/icon_${n}x${n}@2x.png" >/dev/null
done
iconutil -c icns build/Qilu.iconset -o "$c/Resources/Qilu.icns"
cat > "$c/Info.plist" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
<key>CFBundleIdentifier</key><string>$bundle_id</string>
<key>CFBundleName</key><string>$display_name</string>
<key>CFBundleDisplayName</key><string>$display_name</string>
<key>CFBundleExecutable</key><string>qilu-metal</string>
<key>CFBundlePackageType</key><string>APPL</string>
<key>CFBundleIconFile</key><string>Qilu.icns</string>
<key>CFBundleShortVersionString</key><string>$version</string>
<key>CFBundleVersion</key><string>1</string>
<key>NSLocalNetworkUsageDescription</key><string>开房或加入好友的够级牌桌时连接局域网设备。</string>
<key>NSHighResolutionCapable</key><true/>
<key>LSMinimumSystemVersion</key><string>13.0</string>
</dict></plist>
PLIST
codesign --force -s - "$c/Frameworks/libQiluHost.dylib"
codesign --force -s - "$app"
codesign --verify --strict --deep "$app"
ditto -c -k --keepParent "$app" "$archive"
