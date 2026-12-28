#!/usr/bin/env bash
# Side-by-side test build: distinct package id.ruangmuse.hub.uji2 so it installs
# next to the private Ruang Muse without touching its accounts. (uji was
# signed with an ephemeral /tmp key that got wiped; uji2 uses the persisted
# test key in ruang-muse-private/testkeys so future test builds update in place.)
set -euo pipefail
umask 077
root="$(cd "$(dirname "$0")/.." && pwd)"
export ANDROID_HOME="${ANDROID_HOME:-$HOME/workspace/android-sdk}"
tools="$ANDROID_HOME/build-tools/35.0.0"
jar="$ANDROID_HOME/platforms/android-35/android.jar"
src="$root/app/src/main"
out="$root/build"
mkdir -p "$out"
work=$(mktemp -d "$out/uji.XXXXXX")
cd "$work"
mkdir classes dex
unzip -p "$out/webkit-1.12.1.aar" classes.jar > webkit.jar
sed -e 's@<manifest @<manifest package="id.ruangmuse.hub.uji2" @' \
    -e 's@android:label="Ruang Muse"@android:label="Ruang Muse Uji"@' \
    -e 's@android:name=".MainActivity"@android:name="id.ruangmuse.hub.MainActivity"@' \
    "$src/AndroidManifest.xml" > AndroidManifest.xml
"$tools/aapt2" compile --dir "$src/res" -o resources.zip
"$tools/aapt2" link -I "$jar" -A "$src/assets" --manifest AndroidManifest.xml --java . \
  --custom-package id.ruangmuse.hub --min-sdk-version 28 --target-sdk-version 35 \
  --version-name 1.3.2-uji --version-code 10 -o base.apk resources.zip
java -m jdk.compiler/com.sun.tools.javac.Main -encoding UTF-8 -nowarn -source 17 -target 17 \
  -cp "$jar:webkit.jar" -d classes id/ruangmuse/hub/R.java "$src/java/id/ruangmuse/hub/"*.java
(cd classes && zip -q -r ../app.jar .)
"$tools/d8" --release --min-api 28 --lib "$jar" --output dex app.jar webkit.jar
(cd dex && zip -q ../base.apk classes.dex)
"$tools/zipalign" -p -f 4 base.apk align.apk
keys="${TEST_KEY_DIR:-$HOME/workspace/ruang-muse-private/testkeys}"
mkdir -p "$keys"
if [[ ! -f "$keys/local.jks" ]]; then
  openssl rand -hex 24 > "$keys/keypass"
  keytool -genkeypair -alias beta -keystore "$keys/local.jks" -keyalg RSA -keysize 3072 \
    -validity 3650 -storepass:file "$keys/keypass" -dname "CN=Ruang Muse Test Build"
fi
"$tools/apksigner" sign --ks "$keys/local.jks" --ks-pass "file:$keys/keypass" \
  --out "$out/Ruang-Muse-1.3.2-Uji.apk" align.apk
"$tools/apksigner" verify --verbose "$out/Ruang-Muse-1.3.2-Uji.apk"
"$tools/aapt2" dump badging "$out/Ruang-Muse-1.3.2-Uji.apk" | head -5
sha256sum "$out/Ruang-Muse-1.3.2-Uji.apk"
