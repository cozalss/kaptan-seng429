"""Cuts the team photos to circles. Usage: photos.py images_dir media_dir"""
import sys
from PIL import Image, ImageDraw
SRC, OUT = sys.argv[1:3]
# file, (centre x, centre y, square side) around the face
CUTS = {"emre": ("1.png", (598, 545, 640)), "ecem": ("2.png", (178, 205, 345)), "cem": ("3.jpg", (146, 138, 262))}
for name, (f, (cx, cy, side)) in CUTS.items():
    im = Image.open(f"{SRC}/{f}").convert("RGB")
    print(name, im.size)
    box = (cx - side // 2, cy - side // 2, cx + side // 2, cy + side // 2)
    im = im.crop(box).resize((900, 900), Image.LANCZOS)
    mask = Image.new("L", (2700, 2700), 0)
    ImageDraw.Draw(mask).ellipse([0, 0, 2699, 2699], fill=255)
    im.putalpha(mask.resize((900, 900), Image.LANCZOS))
    im.save(f"{OUT}/ph_{name}.png")
