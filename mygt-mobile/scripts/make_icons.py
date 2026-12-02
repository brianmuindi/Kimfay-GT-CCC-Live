"""Draws the MyGTApp icons and splash screens (Kim-Fay logo on a white card, on Kim-Fay blue, "MyGT" under it)
into every existing image slot of the Android and iOS projects, at each slot's own size, and the web app icons.

    python scripts/make_icons.py [path/to/ccc-web/public ...]

Needs Pillow. Run after `npx cap add` or when the logo changes."""
import glob
import os
import sys

from PIL import Image, ImageDraw, ImageFont

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
LOGO = Image.open(os.path.join(ROOT, "www", "kimfay-logo.png")).convert("RGBA")
BLUE = (0, 88, 184, 255)
FONT = next((f for f in ["C:/Windows/Fonts/segoeuib.ttf", "C:/Windows/Fonts/arialbd.ttf",
                         "/System/Library/Fonts/Supplemental/Arial Bold.ttf", "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf"] if os.path.exists(f)), None)


def font(px):
    return ImageFont.truetype(FONT, px) if FONT else ImageFont.load_default()


def mark(width, text="MyGT", text_color=(255, 255, 255, 255)):
    """The logo on a rounded white card, with the label under it, on a transparent canvas `width` wide."""
    pad = round(width * 0.07)
    logo_w = width - 2 * pad
    logo = LOGO.resize((logo_w, round(LOGO.height * logo_w / LOGO.width)), Image.LANCZOS)
    card_h = logo.height + 2 * pad
    fpx = round(width * 0.30)
    gap = round(width * 0.07)
    probe = ImageDraw.Draw(Image.new("RGBA", (1, 1)))
    while True:  # largest size up to 30% of the width that fits across
        f = font(fpx)
        tb = probe.textbbox((0, 0), text, font=f)
        if tb[2] - tb[0] <= width * 0.96 or fpx <= 8:
            break
        fpx -= 2
    h = card_h + (gap + (tb[3] - tb[1]) if text else 0)
    out = Image.new("RGBA", (width, h), (0, 0, 0, 0))
    d = ImageDraw.Draw(out)
    d.rounded_rectangle([0, 0, width - 1, card_h - 1], radius=round(width * 0.12), fill=(255, 255, 255, 255))
    out.alpha_composite(logo, (pad, pad))
    if text:
        d.text(((width - (tb[2] - tb[0])) / 2 - tb[0], card_h + gap - tb[1]), text, font=f, fill=text_color)
    return out


def icon(size, content=0.78, bg=BLUE):
    img = Image.new("RGBA", (size, size), bg)
    m = mark(round(size * content))
    img.alpha_composite(m, ((size - m.width) // 2, (size - m.height) // 2))
    return img


def round_mask(img):
    mask = Image.new("L", img.size, 0)
    ImageDraw.Draw(mask).ellipse([0, 0, img.width - 1, img.height - 1], fill=255)
    out = Image.new("RGBA", img.size, (0, 0, 0, 0))
    out.paste(img, (0, 0), mask)
    return out


def splash(w, h):
    img = Image.new("RGBA", (w, h), BLUE)
    m = mark(round(min(w, h) * 0.42), text="MyGTApp")
    img.alpha_composite(m, ((w - m.width) // 2, (h - m.height) // 2))
    return img


def save(img, path, opaque=False):
    (img.convert("RGB") if opaque else img).save(path, optimize=True)


def main():
    n = 0
    res = os.path.join(ROOT, "android", "app", "src", "main", "res")
    for p in glob.glob(os.path.join(res, "mipmap-*", "*.png")):
        s = Image.open(p).size[0]
        name = os.path.basename(p)
        if name == "ic_launcher_foreground.png":
            # adaptive icon: transparent, content inside the middle 66/108 safe zone
            save(icon(s, content=0.50, bg=(0, 0, 0, 0)), p)
        elif name == "ic_launcher_round.png":
            save(round_mask(icon(s, content=0.66)), p)
        else:
            save(icon(s), p)
        n += 1
    for p in glob.glob(os.path.join(res, "drawable*", "splash.png")):
        w, h = Image.open(p).size
        save(splash(w, h), p, opaque=True)
        n += 1
    bg = os.path.join(res, "values", "ic_launcher_background.xml")
    if os.path.exists(bg):
        with open(bg, "w", encoding="utf-8") as fh:
            fh.write('<?xml version="1.0" encoding="utf-8"?>\n<resources>\n    <color name="ic_launcher_background">#0058B8</color>\n</resources>\n')
    ios = os.path.join(ROOT, "ios", "App", "App", "Assets.xcassets")
    for p in glob.glob(os.path.join(ios, "AppIcon.appiconset", "*.png")):
        save(icon(Image.open(p).size[0]), p, opaque=True)  # iOS icons must not have transparency
        n += 1
    for p in glob.glob(os.path.join(ios, "Splash.imageset", "*.png")):
        w, h = Image.open(p).size
        save(splash(w, h), p, opaque=True)
        n += 1
    # the installable web app (PWA) icons, for each ccc-web/public folder given
    for pub in sys.argv[1:]:
        for name, s, content in [("mygt-192.png", 192, 0.78), ("mygt-512.png", 512, 0.78), ("mygt-maskable-512.png", 512, 0.62)]:
            save(icon(s, content=content), os.path.join(pub, name), opaque=True)
            n += 1
        save(icon(180), os.path.join(pub, "mygt-apple-touch-icon.png"), opaque=True)
        n += 1
    print(f"{n} images written")


if __name__ == "__main__":
    main()
