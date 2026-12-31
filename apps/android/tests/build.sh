#!/bin/bash
# A separate instrumentation APK, signed only for the disposable preview.
set -euo pipefail
cd "$(dirname "$0")/.."
source toolchain.sh
sdk="$ANDROID_HOME/build-tools/35.0.0"
jar="$ANDROID_HOME/platforms/android-35/android.jar"
dir=$(mktemp -d "$PWD/build/touch.XXXXXX")
trap 'rm -rf "$dir"' EXIT
test -s build/preview.p12
"$sdk/aapt2" link -I "$jar" --manifest tests/AndroidManifest.xml -o "$dir/base.apk"
javac --release 11 -classpath "$jar" -d "$dir" tests/Touch.java
"$sdk/d8" --min-api 26 --lib "$jar" --output "$dir" "$dir"/com/qilugouji/touchtest/*.class
(cd "$dir" && zip -q base.apk classes.dex)
"$sdk/zipalign" -f 4 "$dir/base.apk" "$dir/aligned.apk"
"$sdk/apksigner" sign --ks build/preview.p12 --ks-key-alias qilu-preview --ks-pass pass:android \
  --v4-signing-enabled false --out "$1" "$dir/aligned.apk"
