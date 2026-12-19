"""Cuts the team photos to circles. Usage: photos.py images_dir media_dir"""
import sys
from PIL import Image, ImageDraw, ImageEnhance, ImageFilter, ImageOps
SRC, OUT = sys.argv[1:3]
# file, (centre x, centre y, square side) around the face
CUTS = {"emre": ("1.png", (598, 545, 640)), "ecem": ("2.png", (178, 205, 345)), "cem": ("3.jpg", (146, 138, 262)),
        "gizem": ("5.png", (590, 560, 1000))}
# A photo of a printed photo: a little softer and flatter than the others, so it gets a light lift.
LIFT = {"gizem"}
for name, (f, (cx, cy, side)) in CUTS.items():
    im = Image.open(f"{SRC}/{f}").convert("RGB")
    print(name, im.size)
    box = (cx - side // 2, cy - side // 2, cx + side // 2, cy + side // 2)
    im = im.crop(box).resize((900, 900), Image.LANCZOS)
    if name in LIFT:
        im = ImageOps.autocontrast(im, cutoff=0.5)
        im = ImageEnhance.Contrast(im).enhance(1.06)
        im = im.filter(ImageFilter.UnsharpMask(radius=2.2, percent=70, threshold=2))
    mask = Image.new("L", (2700, 2700), 0)
    ImageDraw.Draw(mask).ellipse([0, 0, 2699, 2699], fill=255)
    im.putalpha(mask.resize((900, 900), Image.LANCZOS))
    im.save(f"{OUT}/ph_{name}.png")
