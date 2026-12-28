#!/bin/bash
# Shop Billing APK build (bina Gradle ke: javac + d8 + aapt2 + apksigner)
# Chahiye: JDK 17 (JAVA_HOME), Android SDK (ANDROID_SDK_ROOT ya ANDROID_HOME)
# build-tools 34.0.0 + platforms/android-34 ke saath.
set -e
BASE="$(cd "$(dirname "$0")" && pwd)"
SDK="${ANDROID_SDK_ROOT:-$ANDROID_HOME}"
if [ -z "$SDK" ]; then echo "ANDROID_SDK_ROOT set karo"; exit 1; fi
if [ -n "$JAVA_HOME" ]; then export PATH="$JAVA_HOME/bin:$PATH"; fi
BT="$SDK/build-tools/34.0.0"
ANDROID_JAR="$SDK/platforms/android-34/android.jar"
cd "$BASE"

mkdir -p assets/lib build/classes build/dex
cp libs/JsBarcode.all.min.js libs/qrcode.min.js libs/qrcode_UTF8.js \
   libs/html5-qrcode.min.js libs/xlsx.full.min.js libs/jspdf.umd.min.js assets/lib/

javac --release 8 -classpath "$ANDROID_JAR" -d build/classes \
  src/com/gaurav/shopbilling/MainActivity.java
"$BT/d8" --release --min-api 24 --lib "$ANDROID_JAR" --output build/dex \
  $(find build/classes -name '*.class')

rm -f build/res.zip build/unsigned.apk build/aligned.apk
"$BT/aapt2" compile --dir res -o build/res.zip
"$BT/aapt2" link -o build/unsigned.apk -I "$ANDROID_JAR" \
  --manifest AndroidManifest.xml -A assets build/res.zip
python3 - <<'PY'
import zipfile
with zipfile.ZipFile('build/unsigned.apk','a',zipfile.ZIP_DEFLATED) as z:
    z.write('build/dex/classes.dex','classes.dex')
PY
"$BT/zipalign" -f 4 build/unsigned.apk build/aligned.apk

if [ ! -f shopbilling.keystore ]; then
  keytool -genkeypair -v -keystore shopbilling.keystore -alias shopbilling \
    -keyalg RSA -keysize 2048 -validity 10000 \
    -storepass android -keypass android \
    -dname "CN=Shop Billing, O=Gaurav, C=IN" > /dev/null 2>&1
  echo "naya keystore bana - ise sambhal ke rakho, repo me mat dalo"
fi

"$BT/apksigner" sign --ks shopbilling.keystore --ks-pass pass:android \
  --key-pass pass:android --ks-key-alias shopbilling \
  --out Shop-Billing-App.apk build/aligned.apk
"$BT/apksigner" verify --verbose Shop-Billing-App.apk
ls -la Shop-Billing-App.apk
echo "BUILD_DONE"
