# billing-free — Shop Billing App (Free)

Ek free, offline Android shop billing app chhoti dukaanon ke liye.
Saara data phone me hi rehta hai — koi account nahi, koi internet nahi
(app ke paas INTERNET permission hi nahi hai).

## Features
- Saman/stock add karo, barcode number auto-generate
- Har saman ke liye barcode + QR label print karo
- Camera se barcode scan karke, number type karke, ya naam search karke bill banao
- Payment: Cash / Online (UPI QR) / Udhar / Half Cash + Half Online
- Bill PDF download + print, safed page par digital signature
- Bill par dukaan ka naam aur neeche Terms & Policy (Settings me badal sakte ho)
- Grahak profile: mobile number dalte hi naam, kitni baar kharida,
  udhar baki aur pehle kharida saman apne aap aa jata hai
- Udhar khata, weekly/monthly Excel (.xlsx) report, JSON backup/restore

## Build (bina Gradle)
Chahiye: JDK 17, Android SDK build-tools 34.0.0 + platform android-34.

```bash
export JAVA_HOME=/path/to/jdk17
export ANDROID_SDK_ROOT=/path/to/android-sdk
bash build-apk.sh
```

APK repo folder me `Shop-Billing-App.apk` naam se banega.
Pehli build par apna signing keystore khud ban jayega
(`shopbilling.keystore`) — use sambhal ke rakho, repo me kabhi mat dalo.

Logic tests: `node test-logic.js`

## Structure
- `src/com/gaurav/shopbilling/MainActivity.java` — WebView wrapper,
  assets secure local origin par serve hote hain, JS bridge:
  saveFile / shareText / printPage / requestCamera
- `assets/` — pura app (index.html, style.css, app.js, lib/)
- Data phone ke localStorage me, sirf phone par

## Bundled libraries (offline, assets/lib/)
- JsBarcode 3.12.1 (MIT)
- qrcode-generator 1.4.4 (MIT) + UTF8 addon
- html5-qrcode 2.3.8 (Apache-2.0)
- SheetJS xlsx 0.18.5 (Apache-2.0)
- jsPDF 2.5.1 (MIT)

## License
MIT — free hai, sabke liye. Apni dukaan ke liye use karo, badlo, baanto.
