# Scholar Analytics for Android

A small Android app that opens the live Scholar Analytics site, and looks addresses up with secure DNS (DNS-over-HTTPS)
so it still works on mobile providers whose DNS cannot find the site.

- Opens `APP_URL` (see `app/build.gradle.kts`), fixes in the website reach the app at once.
- Uploads (marks import) and downloads (PDF, Word, Excel) work inside the app; files are saved to Downloads.
- Built automatically by GitHub (Actions → "Build Android app"). Download link:
  https://github.com/KijanaWaAmerix/scholar-analytics-frontend/releases/download/android-latest/ScholarAnalytics.apk

To change the address: edit `appUrl` in `app/build.gradle.kts` and push.

Signing: `signing/scholar-analytics.keystore` signs every build the same way so phones can update over the old install.
The repository is public, so before publishing on the Google Play Store create a private key and keep it as a GitHub secret.
