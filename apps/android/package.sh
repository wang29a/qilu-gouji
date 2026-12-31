#!/bin/bash
set -euo pipefail
set +x
cd "$(dirname "$0")"
source toolchain.sh
sdk="$ANDROID_HOME/build-tools/35.0.0"
jar="$ANDROID_HOME/platforms/android-35/android.jar"
key="$HOME/.local/share/qilu-gouji/android/qilu-release.p12"
app_id=com.qilugouji.offline
manifest=AndroidManifest.xml
version=$(awk -F'"' '/^version = /{print $2;exit}' Cargo.toml)
[[ "$version" =~ ^([0-9]+)\.([0-9]{1,2})\.([0-9]{1,2})$ ]]
code=$((BASH_REMATCH[1]*10000+BASH_REMATCH[2]*100+BASH_REMATCH[3]))
name="QiluGouji-$version-arm64.apk"
mkdir -p build dist
tmp=$(mktemp -d "$PWD/build/apk.XXXXXX")
trap 'rm -rf "$tmp"' EXIT
case "${1:-}" in
  --preview)
    version=1.2.0-preview
    code=10200
    app_id+=.preview
    name="QiluGouji-$version-arm64.apk"
    output=dist
    manifest="$tmp/AndroidManifest.xml"
    # Keep the JNI class name while Android allocates a separate data directory.
    sed -e "s/package=\"com.qilugouji.offline\"/package=\"$app_id\"/" \
        -e 's/android:name="\.Main"/android:name="com.qilugouji.offline.Main"/' \
        -e 's/android:label="齐鲁够级"/android:label="齐鲁够级 · 棋逢对手"/' AndroidManifest.xml > "$manifest"
    ;;
  --rehearsal)
    code=$((code-1))
    name=rehearsal.apk
    output=build ;;
  "") output=dist ;;
  *) exit 2 ;;
esac
if [[ "$app_id" == *.preview ]]; then
  # This local development certificate never signs a release or rehearsal.
  key="build/preview.p12"
  if [[ ! -s "$key" ]]; then
    (umask 077; keytool -genkeypair -alias qilu-preview -keyalg RSA -keysize 2048 \
        -dname "CN=Qilu Local Preview" -validity 3650 -storetype PKCS12 \
        -keystore "$key" -storepass android -keypass android)
  fi
else
  [[ -s "$key" && -s release-cert.sha256 ]] || { echo "请先恢复正式签名密钥和证书指纹" >&2; exit 1; }
fi

cargo build --target aarch64-linux-android --locked --release
mkdir -p "$tmp"/{res/drawable-nodpi,bin,lib/arm64-v8a}
node ../rust-mac/prepare.mjs "$tmp/assets"
(cd ../rust-mac && node menus.mjs "$tmp/assets/game.js")
cp QuickJS-LICENSE.txt "$tmp/assets/"
sips -Z 256 "$tmp/assets/logo.png" --out "$tmp/res/drawable-nodpi/icon.png" >/dev/null
"$sdk/aapt2" compile --dir "$tmp/res" -o "$tmp/compiled.zip"
"$sdk/aapt2" link -I "$jar" --manifest "$manifest" -A "$tmp/assets" -0 wav -0 mp3 \
  --version-code "$code" --version-name "$version" -o "$tmp/base.apk" "$tmp/compiled.zip"
javac -encoding UTF-8 --release 11 -classpath "$jar" -d "$tmp/bin" Main.java
"$sdk/d8" --min-api 26 --lib "$jar" --output "$tmp" "$tmp"/bin/com/qilugouji/offline/*.class
cp target/aarch64-linux-android/release/libqilu_android.so "$tmp/lib/arm64-v8a/"
(cd "$tmp" && zip -q base.apk classes.dex && zip -q -0 base.apk lib/arm64-v8a/*.so)
"$sdk/zipalign" -P 16 -f 4 "$tmp/base.apk" "$tmp/aligned.apk"
if [[ "$app_id" == *.preview ]]; then
  "$sdk/apksigner" sign --ks "$key" --ks-key-alias qilu-preview --ks-pass pass:android \
    --v4-signing-enabled false --out "$tmp/$name" "$tmp/aligned.apk"
else
  /usr/bin/security find-generic-password -a qilu -s com.qilugouji.offline.release -w |
    "$sdk/apksigner" sign --ks "$key" --ks-key-alias qilu --ks-pass stdin --v4-signing-enabled false \
      --out "$tmp/$name" "$tmp/aligned.apk"
fi
"$sdk/zipalign" -c -P 16 4 "$tmp/$name"
"$sdk/apksigner" verify --verbose --print-certs "$tmp/$name" | tee "$tmp/certs"
if [[ "$app_id" == *.preview ]]; then
  grep -Fx "Signer #1 certificate DN: CN=Qilu Local Preview" "$tmp/certs"
else
  grep -Fx "Signer #1 certificate SHA-256 digest: $(cat release-cert.sha256)" "$tmp/certs"
fi
"$sdk/aapt" dump badging "$tmp/$name" >"$tmp/info"
grep -F "package: name='$app_id' versionCode='$code' versionName='$version'" "$tmp/info"
grep -Fx "native-code: 'arm64-v8a'" "$tmp/info"
(cd "$tmp" && shasum -a 256 "$name" > "$name.sha256")
mv "$tmp/$name" "$tmp/$name.sha256" "$output/"
(cd "$output" && shasum -a 256 -c "$name.sha256")
