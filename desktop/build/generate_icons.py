import os
from PIL import Image, ImageDraw, ImageFont

OUT_DIR = os.path.dirname(os.path.abspath(__file__))


def draw_pdfforwork_icon(size: int) -> Image.Image:
    ss = size * 4
    img = Image.new("RGBA", (ss, ss), (0, 0, 0, 0))

    margin = int(ss * 0.04)
    radius = int(ss * 0.22)
    box = [margin, margin, ss - margin, ss - margin]

    grad = Image.new("RGBA", (ss, ss), (0, 0, 0, 0))
    gdraw = ImageDraw.Draw(grad)
    for y in range(ss):
        t = y / max(ss - 1, 1)
        r = int(228 - 54 * t)
        g = int(38 - 20 * t)
        b = int(38 - 20 * t)
        gdraw.line([(0, y), (ss, y)], fill=(r, g, b, 255))

    mask = Image.new("L", (ss, ss), 0)
    ImageDraw.Draw(mask).rounded_rectangle(box, radius=radius, fill=255)
    img.paste(grad, (0, 0), mask)

    overlay = Image.new("RGBA", (ss, ss), (0, 0, 0, 0))
    odraw = ImageDraw.Draw(overlay)

    # Folded document silhouette using transparent overlay
    doc_l, doc_r = int(ss * 0.24), int(ss * 0.76)
    doc_t, doc_b = int(ss * 0.16), int(ss * 0.84)
    fold = int(ss * 0.17)
    stroke = max(4, int(ss * 0.055))

    doc_poly = [(doc_l, doc_t), (doc_r - fold, doc_t), (doc_r, doc_t + fold), (doc_r, doc_b), (doc_l, doc_b)]
    odraw.polygon(doc_poly, fill=(255, 255, 255, 36))
    odraw.polygon(doc_poly, outline=(255, 255, 255, 245), width=stroke)
    odraw.polygon([(doc_r - fold, doc_t), (doc_r, doc_t + fold), (doc_r - fold, doc_t + fold)], fill=(255, 255, 255, 190))

    # Crisp white horizontal PDF banner
    bar_l, bar_r = int(ss * 0.16), int(ss * 0.84)
    bar_t, bar_b = int(ss * 0.48), int(ss * 0.73)
    odraw.rounded_rectangle([bar_l, bar_t, bar_r, bar_b], radius=max(6, int(ss * 0.055)), fill=(255, 255, 255, 252))

    font = None
    for fpath in [
        r"C:\Windows\Fonts\segoeuib.ttf",
        r"C:\Windows\Fonts\arialbd.ttf",
        r"C:\Windows\Fonts\calibrib.ttf",
    ]:
        if os.path.exists(fpath):
            font = ImageFont.truetype(fpath, int(ss * 0.17))
            break
    if font is None:
        font = ImageFont.load_default()

    text = "PDF"
    bbox = odraw.textbbox((0, 0), text, font=font)
    tw, th = bbox[2] - bbox[0], bbox[3] - bbox[1]
    tx = (ss - tw) // 2 - bbox[0]
    ty = bar_t + ((bar_b - bar_t - th) // 2) - bbox[1]
    odraw.text((tx, ty), text, font=font, fill=(185, 22, 22, 255))

    img = Image.alpha_composite(img, overlay)
    return img.resize((size, size), Image.Resampling.LANCZOS)


if __name__ == "__main__":
    sizes = [16, 24, 32, 48, 64, 128, 256]
    png_256 = draw_pdfforwork_icon(256)
    png_path = os.path.join(OUT_DIR, "icon.png")
    ico_path = os.path.join(OUT_DIR, "icon.ico")
    png_256.save(png_path, format="PNG")
    png_256.save(ico_path, format="ICO", sizes=[(s, s) for s in sizes])
    print(f"Generated {png_path} and {ico_path}")
