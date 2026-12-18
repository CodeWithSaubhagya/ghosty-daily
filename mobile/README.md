# Ghosty for Android

This React Native app uses Ghosty’s hosted daily edition. Bookmarks, completed
readings, settings, and reading positions are stored on the device. A downloaded
edition is available offline until the next midnight IST, and bookmarked books
are available offline whenever you open them.

## Build on GitHub

The **Build Ghosty Android APK** workflow compiles the standalone APK and runs
its smoke test on a GitHub-hosted Android emulator. Run the workflow from the
Actions tab. The workflow artifact is a test build. Use the signed APK from
the repository’s Releases page for installation and future updates.

## Build a signed APK locally

Set `ANDROID_HOME` to the Android SDK and `JAVA_HOME` to JDK 17. Install Android
SDK Platform 36 and Android SDK Build-Tools 36.0.0, then run from this directory:

```sh
npm ci
npm run build:android
```

The APK is written to `dist/ghosty-android.apk`. The first build creates a signing
key under `~/.config/ghosty/android-signing`. Keep that directory private and back
it up. Android requires the same key to install future updates over this version.
Set `GHOSTY_SIGNING_DIR` to reuse a key stored elsewhere.
