# Cross-Platform App Logo Bundles (Android & iPhone)

Generated from [`desktop/build/master-app-logo.png`](../desktop/build/master-app-logo.png) by [`desktop/build/generate_icons.py`](../desktop/build/generate_icons.py).

## Included Targets

- **Android (`mobile/android/`)**:
  - `ic_launcher-playstore.png` (`512x512` Google Play Store listing icon)
  - `app/src/main/res/mipmap-{mdpi,hdpi,xhdpi,xxhdpi,xxxhdpi}/ic_launcher.png` & `ic_launcher_round.png`
  - `app/src/main/res/mipmap-anydpi-v26/ic_launcher.xml` & `ic_launcher_round.xml`
  - `app/src/main/res/drawable-nodpi/ic_launcher_foreground.png` (`432x432` adaptive safe-zone layer)
  - `app/src/main/res/values/ic_launcher_background.xml` (`#FFFFFF`)
- **iPhone / iOS (`mobile/ios/App/Assets.xcassets/AppIcon.appiconset/`)**:
  - `Contents.json` + all 9 required 24-bit opaque RGB icons (`20pt@2x/3x`, `29pt@2x/3x`, `40pt@2x/3x`, `60pt@2x/3x`, and `1024x1024@1x`)
- **Cross-Platform Mobile Master (`mobile/assets/icon.png`)**: `1024x1024` master icon for Capacitor / React Native / Expo.
- **Desktop Windows & macOS (`desktop/build/`)**:
  - Windows `icon.ico` (`16, 24, 32, 48, 64, 128, 256`), `icon.png`, `icon.svg`, plus renderer `desktop/renderer/assets/icon.png`
  - macOS `icon.icns` (`icp4`..`ic14`) and `mac-AppIcon.iconset/`

Re-run all targets cleanly with:

```bash
npm run generate:icons
```
