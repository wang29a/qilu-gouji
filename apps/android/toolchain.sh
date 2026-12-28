# Source from the Android package directory.
export ANDROID_HOME="${ANDROID_HOME:-$HOME/Library/Android/sdk}"
export JAVA_HOME="${JAVA_HOME:-/opt/homebrew/opt/openjdk@17/libexec/openjdk.jdk/Contents/Home}"
export PATH="$JAVA_HOME/bin:$ANDROID_HOME/platform-tools:$PATH"
export LIBCLANG_PATH="${LIBCLANG_PATH:-$(xcode-select -p)/Toolchains/XcodeDefault.xctoolchain/usr/lib}"
export CARGO_TARGET_AARCH64_LINUX_ANDROID_RUSTFLAGS="-C link-arg=-Wl,-z,max-page-size=16384"
if [[ -n "${ANDROID_NDK_HOME:-}" ]]; then
  tools="$ANDROID_NDK_HOME/toolchains/llvm/prebuilt/darwin-x86_64"
else
  tools="$HOME/Library/Android/qilu-r29"
fi
export CC_aarch64_linux_android="$tools/bin/aarch64-linux-android26-clang"
export AR_aarch64_linux_android="$tools/bin/llvm-ar"
export CARGO_TARGET_AARCH64_LINUX_ANDROID_LINKER="$CC_aarch64_linux_android"
export BINDGEN_EXTRA_CLANG_ARGS_aarch64_linux_android="--sysroot=$tools/sysroot -I$tools/sysroot/usr/include/aarch64-linux-android -D__ANDROID_API__=26"
