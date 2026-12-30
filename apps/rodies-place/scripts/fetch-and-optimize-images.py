#!/usr/bin/env python3
"""Reproduce the Rodie's Place site images from the restaurant's own site.

Downloads only from rodiesplace.com's SpotHopper CDN assets (the URLs listed
in ../README.md), resizes/compresses them into ../src/, and builds og.png /
favicons. Requires Pillow:  pip install pillow

This documents provenance; the optimized files in src/ are what ships.
Run from apps/rodies-place/:  python3 scripts/fetch-and-optimize-images.py
"""
import pathlib
import urllib.request

from PIL import Image, ImageDraw, ImageFont, ImageOps

ROOT = pathlib.Path(__file__).resolve().parent.parent
SRC = ROOT / "src"
TMP = pathlib.Path("/tmp/rodies-src-images")
TMP.mkdir(parents=True, exist_ok=True)
CDN = "https://static.spotapps.co"
SITE = f"{CDN}/website_images/ab_websites/277720_website_v1"

DOWNLOADS = {
    "video_poster.jpg": f"{SITE}/video_poster.jpg",
    "social.jpg": f"{SITE}/social.jpg",
    "logo.png": f"{SITE}/logo.png",
    "catering_r.jpg": f"{SITE}/catering_r.jpg",
    "pancakes.jpg": f"{CDN}/spots/64/a511d69d364861bd642b8757cede7f/full",
    "french-toast.jpg": f"{CDN}/spots/af/0413da63064613a5d1fe0ab038fd2b/full",
    "biscuits-and-eggs.jpg": f"{CDN}/spots/46/de768d0f754924834defaf7b2f8375/full",
    "shrimp-and-grits.jpg": f"{CDN}/spots/2a/432c1603bd4fc6944c195a089a19c8/full",
    "cuban-sandwich.jpg": f"{CDN}/spots/b6/1fb947278547879cebda07e152a43d/full",
    "corned-beef-hash.jpg": f"{CDN}/spots/da/8339c1d18c40ff9760a15878da27c7/full",
    "quiche.jpg": f"{CDN}/spots/d7/4bd04f84324f1a9f438c02748dd274/full",
    "foil-dog.jpg": f"{CDN}/spots/d0/43280810c7407c99ac2b4cf9453879/full",
}


def fetch(name, url):
    out = TMP / name
    if not out.exists():
        urllib.request.urlretrieve(url, out)
    return out


def save_jpg(src_path, dest, max_w=None, quality=72):
    im = Image.open(src_path).convert("RGB")
    if max_w:
        im.thumbnail((max_w, max_w), Image.LANCZOS)
    dest.parent.mkdir(parents=True, exist_ok=True)
    im.save(dest, quality=quality, optimize=True, progressive=True)
    print(dest, im.size)


def main():
    paths = {name: fetch(name, url) for name, url in DOWNLOADS.items()}

    save_jpg(paths["video_poster.jpg"], SRC / "images/hero-exterior.jpg", 1200, 68)
    save_jpg(paths["catering_r.jpg"], SRC / "images/catering.jpg", 1000, 72)
    for name in ("pancakes.jpg", "french-toast.jpg", "biscuits-and-eggs.jpg",
                 "shrimp-and-grits.jpg", "cuban-sandwich.jpg",
                 "corned-beef-hash.jpg", "quiche.jpg", "foil-dog.jpg"):
        save_jpg(paths[name], SRC / "images/gallery" / name, 800, 70)

    logo = Image.open(paths["logo.png"])
    logo.save(SRC / "images/logo.png", optimize=True)
    for size, name in ((32, "favicon-32.png"), (96, "favicon-96.png"), (180, "apple-touch-icon.png")):
        canvas = Image.new("RGBA", (size, size), (255, 251, 240, 255))
        lg = logo.copy()
        lg.thumbnail((int(size * 0.92), int(size * 0.92)), Image.LANCZOS)
        canvas.paste(lg, ((size - lg.width) // 2, (size - lg.height) // 2), lg)
        canvas.save(SRC / name)

    base = ImageOps.fit(Image.open(paths["social.jpg"]).convert("RGB"), (1200, 630), Image.LANCZOS)
    draw = ImageDraw.Draw(base, "RGBA")
    draw.rectangle([0, 500, 1200, 630], fill=(23, 62, 44, 242))
    f_title = ImageFont.truetype("/usr/share/fonts/truetype/dejavu/DejaVuSerif-Bold.ttf", 52)
    f_sub = ImageFont.truetype("/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf", 30)
    draw.text((40, 518), "Rodie's Place", font=f_title, fill=(255, 251, 240))
    draw.text((40, 578), "Breakfast & Lunch  ·  Palm Coast, FL  ·  (386) 283-4647", font=f_sub, fill=(220, 232, 216))
    quantized = base.quantize(colors=256, method=Image.MEDIANCUT, dither=Image.FLOYDSTEINBERG)
    quantized.save(SRC / "og.png", optimize=True)
    print(SRC / "og.png", base.size)


if __name__ == "__main__":
    main()
