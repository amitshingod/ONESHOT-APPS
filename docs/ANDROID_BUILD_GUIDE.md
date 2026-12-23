# Android APK Build Guide — AI Audio Studio

AI Audio Studio packages the React + TypeScript + Web Audio application into a native Android WebView APK using **Capacitor 7**.

## Prerequisites

- **Node.js 22+** and **npm 10+**
- **Java 21** (OpenJDK 21)
- **Android SDK** (`ANDROID_HOME=/opt/android-sdk` or Android Studio SDK) with:
  - Build Tools 34 / 35
  - Android Platform SDK 34 / 35
- Running **FastAPI AI Backend** reachable from the Android device (local LAN IP, reverse proxy HTTPS domain, or `http://10.0.2.2:8000` from Android Emulator)

## 1. Initialize & Sync Android Project

From `frontend/`:

```bash
npm install
npm run build
npx cap sync android
```

## 2. Permissions & Fullscreen Safe Areas

`frontend/android/app/src/main/AndroidManifest.xml` includes:
- `android.permission.INTERNET` (communicate with FastAPI AI & Export server)
- `android.permission.READ_MEDIA_AUDIO` (Android 13+ audio file picker & media import)
- `android.permission.READ_EXTERNAL_STORAGE` (Android <= 12 compatibility, `maxSdkVersion="32"`)
- `android.permission.WRITE_EXTERNAL_STORAGE` (Android <= 9 compatibility, `maxSdkVersion="28"`)
- `android:usesCleartextTraffic="true"` (allows connecting to local LAN FastAPI servers such as `http://192.168.1.x:8000`)

`MainActivity` / Capacitor `StatusBar` + `index.html` `viewport-fit=cover` handle edge-to-edge safe areas (`env(safe-area-inset-top)` and `env(safe-area-inset-bottom)`).

## 3. Build Debug APK

```bash
cd frontend/android
./gradlew assembleDebug
```

Generated APK location:
```
frontend/android/app/build/outputs/apk/debug/app-debug.apk
```

## 4. Install & Test on Real Android Device or Emulator

```bash
adb devices
adb install -r frontend/android/app/build/outputs/apk/debug/app-debug.apk
```

If testing with an Android Emulator against a backend running on your computer (`localhost:8000`), open **Settings → AI Backend Connection** inside the app and set:
```
http://10.0.2.2:8000
```

For a physical phone on the same Wi-Fi network, set your machine's LAN IP (for example `http://192.168.1.50:8000`).

## 5. Build Signed Release APK / AAB (Production)

1. Generate a release keystore (one-time):
   ```bash
   keytool -genkey -v -keystore ai-audio-studio.keystore -alias studio -keyalg RSA -keysize 2048 -validity 10000
   ```
2. Configure `signingConfigs` in `frontend/android/app/build.gradle` (never commit `.keystore` or passwords to git).
3. Run:
   ```bash
   cd frontend/android
   ./gradlew assembleRelease bundleRelease
   ```
