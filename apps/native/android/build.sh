#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/.."
test -s build/assets/game.js || { echo '请先执行 pnpm prepare-assets'; exit 1; }
sdk=${ANDROID_HOME:-$HOME/Library/Android/sdk}
tools="${BUILD_TOOLS:-$sdk/build-tools/35.0.0}"
jar="${ANDROID_JAR:-$sdk/platforms/android-35/android.jar}"
tmp="$(mktemp -d "$PWD/build/android.XXXXXX")"
trap 'rm -rf "$tmp"' EXIT
mkdir -p dist "$tmp"/{res/drawable-nodpi,bin}
aar=build/quickjs-android-0.9.2.aar
if ! test -s "$aar"; then
  curl --fail --silent --show-error --location https://repo.maven.apache.org/maven2/app/cash/quickjs/quickjs-android/0.9.2/quickjs-android-0.9.2.aar -o "$aar"
fi
echo "b20a0addc8dd091b22f16c730000204030734231678d2b88538be0ac579510e2  $aar" | shasum -a 256 -c -
unzip -q "$aar" 'jni/*' classes.jar -d "$tmp"
mv "$tmp/jni" "$tmp/lib"
cp build/assets/icon256.png "$tmp/res/drawable-nodpi/icon.png"
"$tools/aapt2" compile --dir "$tmp/res" -o "$tmp/compiled.zip"
"$tools/aapt2" link -I "$jar" --manifest android/AndroidManifest.xml -A build/assets -0 wav -0 mp3 -o "$tmp/base.apk" "$tmp/compiled.zip"
javac -encoding UTF-8 --release 11 -classpath "$jar:$tmp/classes.jar" -d "$tmp/bin" android/Main.java
"$tools/d8" --min-api 26 --lib "$jar" --output "$tmp" "$tmp/classes.jar" "$tmp"/bin/com/qilugouji/local/*.class
(cd "$tmp" && zip -q -r base.apk classes.dex lib)
"$tools/zipalign" -p -f 4 "$tmp/base.apk" "$tmp/aligned.apk"
# A dedicated local test key is never copied to the APK or source tree.
key=build/local-test.jks
if [[ ! -e $key ]]; then
  (umask 077; keytool -genkeypair -keystore "$key" -alias androiddebugkey -keyalg RSA -keysize 3072 \
    -validity 10000 -storepass android -keypass android -dname 'CN=Qilu Local Test')
fi
"$tools/apksigner" sign --ks "$key" --ks-pass pass:android --out dist/Qilu-Android.apk "$tmp/aligned.apk"
"$tools/apksigner" verify --verbose dist/Qilu-Android.apk
