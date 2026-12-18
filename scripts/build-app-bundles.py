import os
import shutil
import zipfile

ROOT_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
MOBILE_DIST = os.path.join(ROOT_DIR, "mobile", "dist")
WEB_DOWNLOADS = os.path.join(ROOT_DIR, "web", "public", "downloads")


def write_zip_from_entries(zip_path: str, entries: list[tuple[str, str]], extra_text_files: dict[str, tuple[str, int]] | None = None) -> int:
    os.makedirs(os.path.dirname(zip_path), exist_ok=True)
    with zipfile.ZipFile(zip_path, "w", compression=zipfile.ZIP_DEFLATED, compresslevel=6) as zf:
        for abs_src, arc_name in entries:
            if os.path.isfile(abs_src):
                zf.write(abs_src, arcname=arc_name)
        if extra_text_files:
            for arc_name, (content, mode) in extra_text_files.items():
                zi = zipfile.ZipInfo(arc_name)
                zi.external_attr = (mode & 0xFFFF) << 16
                zf.writestr(zi, content.encode("utf-8"))
    return os.path.getsize(zip_path)


def collect_dir_files(abs_dir: str, arc_prefix: str, exclude_dirs: set[str] | None = None) -> list[tuple[str, str]]:
    out: list[tuple[str, str]] = []
    exclude_dirs = exclude_dirs or set()
    for root, dirs, files in os.walk(abs_dir):
        dirs[:] = [d for d in dirs if d not in exclude_dirs]
        for fname in files:
            full = os.path.join(root, fname)
            rel = os.path.relpath(full, abs_dir).replace("\\", "/")
            out.append((full, f"{arc_prefix}/{rel}"))
    return out


def build_mac_kit() -> int:
    entries: list[tuple[str, str]] = [
        (os.path.join(ROOT_DIR, "package.json"), "PDFsphere-Mac-App/package.json"),
    ]
    entries.extend(
        collect_dir_files(
            os.path.join(ROOT_DIR, "desktop"),
            "PDFsphere-Mac-App/desktop",
            exclude_dirs={"node_modules", "dist"},
        )
    )
    entries.extend(
        collect_dir_files(
            os.path.join(ROOT_DIR, "packages", "pdf-engine"),
            "PDFsphere-Mac-App/packages/pdf-engine",
            exclude_dirs={"node_modules"},
        )
    )

    command_script = """#!/bin/bash
set -e
cd "$(dirname "$0")"
echo "=== PDFsphere Mac App Builder ==="
if ! command -v node >/dev/null 2>&1; then
  echo "Please install Node.js 20+ from https://nodejs.org and re-run."
  exit 1
fi
npm install
npm --workspace=desktop run build:mac
open desktop/dist
"""
    mac_readme = """# PDFsphere for macOS (.app / .dmg Build Kit)

Includes the complete Electron Desktop app configured with Apple's native `desktop/build/icon.icns` (`mac-AppIcon.iconset`), `dmg` & `zip` universal (`x64` / `arm64`) targets, and Admin App offline unlock support.

## Quick Build & Launch on macOS

1. Double-click `Build-and-Launch-PDFsphere-Mac.command` (or run in Terminal: `npm install && npm --workspace=desktop run build:mac`).
2. Or run directly in development mode: `npm install && npm --workspace=desktop start`.
"""
    extra = {
        "PDFsphere-Mac-App/Build-and-Launch-PDFsphere-Mac.command": (command_script, 0o100755),
        "PDFsphere-Mac-App/README.md": (mac_readme, 0o100644),
    }
    out_zip = os.path.join(MOBILE_DIST, "PDFsphere-Mac-App-Kit.zip")
    return write_zip_from_entries(out_zip, entries, extra)


def build_iphone_kit() -> int:
    entries = collect_dir_files(
        os.path.join(ROOT_DIR, "mobile", "ios"),
        "PDFsphere-iPhone-Xcode-Kit/ios",
        exclude_dirs={"build", "DerivedData"},
    )
    entries.append(
        (
            os.path.join(ROOT_DIR, "desktop", "build", "master-app-logo.png"),
            "PDFsphere-iPhone-Xcode-Kit/PDFSphere-Icon-1024.png",
        )
    )
    ios_readme = """# PDFsphere iPhone App Kit (Xcode SwiftUI + AppIcon Catalog)

Apple requires Xcode on macOS to sign and archive `.ipa` binaries for iPhone. This kit includes:

- `ios/App/PDFsphereApp.swift` & `ContentView.swift`: SwiftUI + WKWebView wrapper supporting online free tools and Admin Offline access.
- `ios/App/Info.plist`: Configured for `PDFsphere` (`com.pdfsphere.iphone`).
- `ios/App/Assets.xcassets/AppIcon.appiconset/`: All 9 opaque 24-bit RGB PDFSphere iPhone & App Store icon assets (`Contents.json` + PNGs).

## Quick Install via Xcode
1. Open macOS Xcode -> Create a new iOS App project named `PDFsphere`.
2. Replace `PDFsphereApp.swift`, `ContentView.swift`, `Info.plist`, and `Assets.xcassets` with the files inside `ios/App/`.
3. Select your iPhone target and press Run (Cmd+R).
"""
    extra = {
        "PDFsphere-iPhone-Xcode-Kit/README.md": (ios_readme, 0o100644),
    }
    out_zip = os.path.join(MOBILE_DIST, "PDFsphere-iPhone-App-Kit.zip")
    return write_zip_from_entries(out_zip, entries, extra)


def sync_public_downloads() -> None:
    os.makedirs(WEB_DOWNLOADS, exist_ok=True)
    mappings = [
        (os.path.join(ROOT_DIR, "desktop", "dist", "PDFsphere-Windows-Setup.exe"), "PDFsphere-Windows-Setup.exe"),
        (os.path.join(ROOT_DIR, "mobile", "android", "app", "build", "outputs", "apk", "debug", "PDFsphere-Android-debug.apk"), "PDFsphere-Android.apk"),
        (os.path.join(MOBILE_DIST, "PDFsphere-Mac-App-Kit.zip"), "PDFsphere-Mac-App-Kit.zip"),
        (os.path.join(MOBILE_DIST, "PDFsphere-iPhone-App-Kit.zip"), "PDFsphere-iPhone-App-Kit.zip"),
    ]
    for src, name in mappings:
        if os.path.isfile(src):
            shutil.copy2(src, os.path.join(WEB_DOWNLOADS, name))


if __name__ == "__main__":
    mac_size = build_mac_kit()
    ios_size = build_iphone_kit()
    sync_public_downloads()
    print(f"PDFsphere-Mac-App-Kit.zip: {mac_size} bytes")
    print(f"PDFsphere-iPhone-App-Kit.zip: {ios_size} bytes")
