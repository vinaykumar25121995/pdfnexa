import base64
import io
import json
import os
import shutil
import struct
from PIL import Image, ImageDraw, ImageFilter

BUILD_DIR = os.path.dirname(os.path.abspath(__file__))
DESKTOP_DIR = os.path.dirname(BUILD_DIR)
ROOT_DIR = os.path.dirname(DESKTOP_DIR)

MASTER_LOGO_PATH = os.path.join(BUILD_DIR, "master-app-logo.png")
RENDERER_ASSETS_DIR = os.path.join(DESKTOP_DIR, "renderer", "assets")
MAC_ICONSET_DIR = os.path.join(BUILD_DIR, "mac-AppIcon.iconset")

MOBILE_DIR = os.path.join(ROOT_DIR, "mobile")
MOBILE_ASSETS_DIR = os.path.join(MOBILE_DIR, "assets")
ANDROID_DIR = os.path.join(MOBILE_DIR, "android")
ANDROID_RES_DIR = os.path.join(ANDROID_DIR, "app", "src", "main", "res")
IOS_XCASSETS_DIR = os.path.join(MOBILE_DIR, "ios", "App", "Assets.xcassets")
IOS_APPICON_DIR = os.path.join(IOS_XCASSETS_DIR, "AppIcon.appiconset")


def load_cropped_emblem(master_path: str) -> Image.Image:
    """Load the master RGBA app logo and trim outer transparent whitespace."""
    if not os.path.exists(master_path):
        raise FileNotFoundError(f"Master logo not found at {master_path}")
    raw = Image.open(master_path).convert("RGBA")
    alpha_mask = raw.getchannel("A").point(lambda p: 255 if p > 16 else 0)
    bbox = alpha_mask.getbbox()
    if bbox:
        raw = raw.crop(bbox)
    return raw


def fit_centered_rgba(emblem: Image.Image, canvas_size: int, fill_ratio: float, with_shadow: bool = False) -> Image.Image:
    """Fit the cropped emblem proportionally centered onto a square RGBA canvas."""
    canvas = Image.new("RGBA", (canvas_size, canvas_size), (0, 0, 0, 0))
    target_max = max(1, int(round(canvas_size * fill_ratio)))
    ew, eh = emblem.size
    scale = target_max / float(max(ew, eh))
    nw = max(1, int(round(ew * scale)))
    nh = max(1, int(round(eh * scale)))
    resized = emblem.resize((nw, nh), Image.Resampling.LANCZOS)
    ox = (canvas_size - nw) // 2
    oy = (canvas_size - nh) // 2

    if with_shadow and canvas_size >= 64:
        shadow_alpha = resized.getchannel("A").point(lambda p: int(p * 0.22))
        shadow = Image.new("RGBA", (canvas_size, canvas_size), (0, 0, 0, 0))
        shadow_layer = Image.new("RGBA", (nw, nh), (15, 23, 42, 255))
        shadow_layer.putalpha(shadow_alpha)
        offset_y = max(1, int(round(canvas_size * 0.012)))
        shadow.paste(shadow_layer, (ox, min(canvas_size - nh, oy + offset_y)))
        shadow = shadow.filter(ImageFilter.GaussianBlur(radius=max(1.5, canvas_size * 0.018)))
        canvas = Image.alpha_composite(canvas, shadow)

    fg = Image.new("RGBA", (canvas_size, canvas_size), (0, 0, 0, 0))
    fg.paste(resized, (ox, oy), resized)
    return Image.alpha_composite(canvas, fg)


def fit_centered_rgb(emblem: Image.Image, canvas_size: int, fill_ratio: float) -> Image.Image:
    """Composite the emblem onto a solid opaque white RGB canvas (required by iOS/App Store)."""
    rgba = fit_centered_rgba(emblem, canvas_size, fill_ratio=fill_ratio, with_shadow=False)
    bg = Image.new("RGB", (canvas_size, canvas_size), (255, 255, 255))
    bg.paste(rgba, (0, 0), rgba)
    return bg


def make_android_round_icon(emblem: Image.Image, size: int) -> Image.Image:
    """Create a circular Android launcher icon cleanly framing the full PDFSphere mark."""
    ss = max(512, size * 4)
    circle_bg = Image.new("RGBA", (ss, ss), (0, 0, 0, 0))
    draw = ImageDraw.Draw(circle_bg)
    pad = max(2, int(round(ss * 0.02)))
    draw.ellipse([pad, pad, ss - pad, ss - pad], fill=(255, 255, 255, 255))

    inner = fit_centered_rgba(emblem, ss, fill_ratio=0.72, with_shadow=False)
    composed = Image.alpha_composite(circle_bg, inner)

    # Clip strictly to circular mask with subtle neutral 1px hairline for light wallpapers
    mask = Image.new("L", (ss, ss), 0)
    ImageDraw.Draw(mask).ellipse([pad, pad, ss - pad, ss - pad], fill=255)
    out = Image.new("RGBA", (ss, ss), (0, 0, 0, 0))
    out.paste(composed, (0, 0), mask)
    border_w = max(2, int(round(ss * 0.008)))
    ImageDraw.Draw(out).ellipse(
        [pad + border_w // 2, pad + border_w // 2, ss - pad - border_w // 2, ss - pad - border_w // 2],
        outline=(226, 232, 240, 255),
        width=border_w,
    )
    return out.resize((size, size), Image.Resampling.LANCZOS)


def write_svg_wrapper(png_path: str, svg_path: str, size: int = 512) -> None:
    """Write a crisp standalone SVG referencing the embedded PNG logo."""
    with open(png_path, "rb") as f:
        b64 = base64.b64encode(f.read()).decode("ascii")
    svg = (
        f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {size} {size}" width="{size}" height="{size}">\n'
        f'  <image href="data:image/png;base64,{b64}" width="{size}" height="{size}" preserveAspectRatio="xMidYMid meet" />\n'
        f'</svg>\n'
    )
    with open(svg_path, "w", encoding="utf-8") as f:
        f.write(svg)


def write_icns(mac_base_1024: Image.Image, icns_path: str, iconset_dir: str) -> None:
    """Export Apple iconset PNGs and pack a valid multi-resolution Apple ICNS file."""
    os.makedirs(iconset_dir, exist_ok=True)
    iconset_specs = [
        ("icon_16x16.png", 16),
        ("icon_16x16@2x.png", 32),
        ("icon_32x32.png", 32),
        ("icon_32x32@2x.png", 64),
        ("icon_128x128.png", 128),
        ("icon_128x128@2x.png", 256),
        ("icon_256x256.png", 256),
        ("icon_256x256@2x.png", 512),
        ("icon_512x512.png", 512),
        ("icon_512x512@2x.png", 1024),
    ]
    sized_cache = {}
    for filename, sz in iconset_specs:
        if sz not in sized_cache:
            sized_cache[sz] = (
                mac_base_1024
                if sz == 1024
                else mac_base_1024.resize((sz, sz), Image.Resampling.LANCZOS)
            )
        sized_cache[sz].save(os.path.join(iconset_dir, filename), format="PNG")

    # Apple modern PNG-based ICNS OSType chunks
    icns_entries = [
        (b"icp4", 16),
        (b"icp5", 32),
        (b"icp6", 64),
        (b"ic07", 128),
        (b"ic08", 256),
        (b"ic09", 512),
        (b"ic10", 1024),
        (b"ic11", 32),
        (b"ic12", 64),
        (b"ic13", 256),
        (b"ic14", 512),
    ]
    chunks = bytearray()
    for tag, sz in icns_entries:
        img_sz = sized_cache.get(sz) or mac_base_1024.resize((sz, sz), Image.Resampling.LANCZOS)
        buf = io.BytesIO()
        img_sz.save(buf, format="PNG")
        png_bytes = buf.getvalue()
        chunks += tag + struct.pack(">I", 8 + len(png_bytes)) + png_bytes

    total_len = 8 + len(chunks)
    with open(icns_path, "wb") as f:
        f.write(b"icns" + struct.pack(">I", total_len) + chunks)


def generate_all() -> dict:
    emblem = load_cropped_emblem(MASTER_LOGO_PATH)
    os.makedirs(RENDERER_ASSETS_DIR, exist_ok=True)
    os.makedirs(MOBILE_ASSETS_DIR, exist_ok=True)
    os.makedirs(ANDROID_DIR, exist_ok=True)
    os.makedirs(IOS_APPICON_DIR, exist_ok=True)

    # 1. Windows Desktop App + Electron UI Logos
    desktop_512 = fit_centered_rgba(emblem, 512, fill_ratio=0.94, with_shadow=False)
    desktop_png = os.path.join(BUILD_DIR, "icon.png")
    desktop_512.save(desktop_png, format="PNG")

    renderer_png = os.path.join(RENDERER_ASSETS_DIR, "icon.png")
    shutil.copyfile(desktop_png, renderer_png)

    ico_path = os.path.join(BUILD_DIR, "icon.ico")
    ico_master = fit_centered_rgba(emblem, 256, fill_ratio=0.94, with_shadow=False)
    ico_sizes = [16, 24, 32, 48, 64, 128, 256]
    ico_master.save(ico_path, format="ICO", sizes=[(s, s) for s in ico_sizes])

    desktop_svg = os.path.join(BUILD_DIR, "icon.svg")
    renderer_svg = os.path.join(RENDERER_ASSETS_DIR, "icon.svg")
    write_svg_wrapper(desktop_png, desktop_svg, size=512)
    shutil.copyfile(desktop_svg, renderer_svg)

    # 2. Mac App Logo (.icns + AppIcon.iconset using macOS Big Sur+ 824/1024 squircle grid)
    mac_1024 = fit_centered_rgba(emblem, 1024, fill_ratio=0.815, with_shadow=True)
    icns_path = os.path.join(BUILD_DIR, "icon.icns")
    write_icns(mac_1024, icns_path, MAC_ICONSET_DIR)

    # 3. Mobile Shared Master Asset (Capacitor / React Native / Expo standard)
    mobile_master = os.path.join(MOBILE_ASSETS_DIR, "icon.png")
    fit_centered_rgba(emblem, 1024, fill_ratio=0.92, with_shadow=False).save(mobile_master, format="PNG")

    # 4. Android App Logos (mipmap densities + round + adaptive foreground + Play Store)
    android_playstore = os.path.join(ANDROID_DIR, "ic_launcher-playstore.png")
    fit_centered_rgb(emblem, 512, fill_ratio=0.92).save(android_playstore, format="PNG")

    densities = {
        "mipmap-mdpi": 48,
        "mipmap-hdpi": 72,
        "mipmap-xhdpi": 96,
        "mipmap-xxhdpi": 144,
        "mipmap-xxxhdpi": 192,
    }
    for folder, px in densities.items():
        d_dir = os.path.join(ANDROID_RES_DIR, folder)
        os.makedirs(d_dir, exist_ok=True)
        fit_centered_rgba(emblem, px, fill_ratio=0.92, with_shadow=False).save(
            os.path.join(d_dir, "ic_launcher.png"), format="PNG"
        )
        make_android_round_icon(emblem, px).save(
            os.path.join(d_dir, "ic_launcher_round.png"), format="PNG"
        )

    drawable_dir = os.path.join(ANDROID_RES_DIR, "drawable-nodpi")
    anydpi_dir = os.path.join(ANDROID_RES_DIR, "mipmap-anydpi-v26")
    values_dir = os.path.join(ANDROID_RES_DIR, "values")
    os.makedirs(drawable_dir, exist_ok=True)
    os.makedirs(anydpi_dir, exist_ok=True)
    os.makedirs(values_dir, exist_ok=True)

    # Adaptive foreground places artwork cleanly inside 66% Android safe zone (288/432 = 0.667)
    fit_centered_rgba(emblem, 432, fill_ratio=0.64, with_shadow=False).save(
        os.path.join(drawable_dir, "ic_launcher_foreground.png"), format="PNG"
    )
    adaptive_xml = (
        '<?xml version="1.0" encoding="utf-8"?>\n'
        '<adaptive-icon xmlns:android="http://schemas.android.com/apk/res/android">\n'
        '    <background android:drawable="@color/ic_launcher_background" />\n'
        '    <foreground android:drawable="@drawable/ic_launcher_foreground" />\n'
        '</adaptive-icon>\n'
    )
    for xml_name in ("ic_launcher.xml", "ic_launcher_round.xml"):
        with open(os.path.join(anydpi_dir, xml_name), "w", encoding="utf-8") as f:
            f.write(adaptive_xml)
    with open(os.path.join(values_dir, "ic_launcher_background.xml"), "w", encoding="utf-8") as f:
        f.write(
            '<?xml version="1.0" encoding="utf-8"?>\n'
            '<resources>\n'
            '    <color name="ic_launcher_background">#FFFFFF</color>\n'
            '</resources>\n'
        )

    # 5. iPhone App Logos (Xcode Assets.xcassets AppIcon.appiconset, opaque 24-bit RGB)
    with open(os.path.join(IOS_XCASSETS_DIR, "Contents.json"), "w", encoding="utf-8") as f:
        json.dump({"info": {"author": "xcode", "version": 1}}, f, indent=2)

    ios_specs = [
        {"idiom": "iphone", "size": "20x20", "scale": "2x", "px": 40, "filename": "Icon-App-20x20@2x.png"},
        {"idiom": "iphone", "size": "20x20", "scale": "3x", "px": 60, "filename": "Icon-App-20x20@3x.png"},
        {"idiom": "iphone", "size": "29x29", "scale": "2x", "px": 58, "filename": "Icon-App-29x29@2x.png"},
        {"idiom": "iphone", "size": "29x29", "scale": "3x", "px": 87, "filename": "Icon-App-29x29@3x.png"},
        {"idiom": "iphone", "size": "40x40", "scale": "2x", "px": 80, "filename": "Icon-App-40x40@2x.png"},
        {"idiom": "iphone", "size": "40x40", "scale": "3x", "px": 120, "filename": "Icon-App-40x40@3x.png"},
        {"idiom": "iphone", "size": "60x60", "scale": "2x", "px": 120, "filename": "Icon-App-60x60@2x.png"},
        {"idiom": "iphone", "size": "60x60", "scale": "3x", "px": 180, "filename": "Icon-App-60x60@3x.png"},
        {"idiom": "ios-marketing", "size": "1024x1024", "scale": "1x", "px": 1024, "filename": "Icon-App-1024x1024@1x.png"},
    ]
    ios_contents = {
        "images": [
            {
                "filename": s["filename"],
                "idiom": s["idiom"],
                "scale": s["scale"],
                "size": s["size"],
            }
            for s in ios_specs
        ],
        "info": {"author": "xcode", "version": 1},
    }
    with open(os.path.join(IOS_APPICON_DIR, "Contents.json"), "w", encoding="utf-8") as f:
        json.dump(ios_contents, f, indent=2)

    for spec in ios_specs:
        # Opaque RGB onto pure white; 92% scale keeps folded corner & emblem crisp inside iOS squircle mask
        rgb_img = fit_centered_rgb(emblem, spec["px"], fill_ratio=0.92)
        rgb_img.save(os.path.join(IOS_APPICON_DIR, spec["filename"]), format="PNG")

    return {
        "desktop_png": desktop_png,
        "desktop_ico": ico_path,
        "desktop_icns": icns_path,
        "android_playstore": android_playstore,
        "ios_appstore": os.path.join(IOS_APPICON_DIR, "Icon-App-1024x1024@1x.png"),
    }


if __name__ == "__main__":
    summary = generate_all()
    print(json.dumps(summary, indent=2))
