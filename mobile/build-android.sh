#!/bin/sh
set -eu

cd "$(dirname "$0")"
: "${ANDROID_HOME:?Set ANDROID_HOME to an installed Android SDK}"
: "${JAVA_HOME:?Set JAVA_HOME to an installed JDK, such as JDK 17}"

signing_dir="${GHOSTY_SIGNING_DIR:-$HOME/.config/ghosty/android-signing}"
keystore="$signing_dir/ghosty.p12"
password_file="$signing_dir/password"
tools_dir="$ANDROID_HOME/build-tools/${GHOSTY_ANDROID_BUILD_TOOLS:-36.0.0}"
apk="dist/ghosty-android.apk"

if [ ! -x "$tools_dir/apksigner" ]; then
  printf '%s\n' "apksigner is missing from $tools_dir" >&2
  exit 1
fi

if [ ! -e "$keystore" ] && [ ! -e "$password_file" ]; then
  (umask 077
   mkdir -p "$signing_dir"
   openssl rand -hex 32 > "$password_file"
   "$JAVA_HOME/bin/keytool" -genkeypair -keystore "$keystore" -storetype PKCS12 \
     -storepass:file "$password_file" -keypass:file "$password_file" -alias ghosty \
     -keyalg RSA -keysize 3072 -validity 10000 -dname "CN=Ghosty Android")
fi

if [ ! -f "$keystore" ] || [ ! -f "$password_file" ]; then
  printf '%s\n' "The Ghosty signing key or password file is missing from $signing_dir" >&2
  exit 1
fi

npm run prebuild:android -- --no-install
(cd android && ./gradlew :app:assembleRelease \
  -PreactNativeArchitectures=arm64-v8a,armeabi-v7a --max-workers=3 --console=plain)
mkdir -p dist
"$tools_dir/apksigner" sign --ks "$keystore" --ks-key-alias ghosty \
  --ks-pass "file:$password_file" --key-pass "file:$password_file" \
  --out "$apk" android/app/build/outputs/apk/release/app-release.apk
"$tools_dir/apksigner" verify "$apk"
printf 'Signed APK: %s\n' "$apk"
