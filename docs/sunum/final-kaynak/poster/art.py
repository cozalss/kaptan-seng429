"""Draws the poster's two generated pictures: the header's compass horizon and the 1.279-dot field."""
import math
import sys
from PIL import Image, ImageDraw

OUT = sys.argv[1]
NAVY, NAVY2, BRASS, CREAM, RED, DIM = (11, 21, 48), (22, 35, 74), (226, 180, 90), (246, 241, 231), (232, 69, 44), (36, 52, 95)
mix = lambda a, b, t: tuple(round(a[i] + (b[i] - a[i]) * t) for i in range(3))


def header(path, w_in=31.52, h_in=5.69, ppi=150, ss=2):
    s = ppi * ss
    im = Image.new("RGB", (int(w_in * s), int(h_in * s)), NAVY)
    d = ImageDraw.Draw(im)
    cx, cy = 23.5 * s, 3.3 * s
    for k in range(-30, 60):                      # faint depth contours
        y0 = k * 0.42 * s
        pts = [(x * s * 0.25, y0 + math.sin(x * 0.11 + k * 0.5) * 0.35 * s + x * 0.012 * s) for x in range(0, int(w_in * 4) + 2)]
        d.line(pts, fill=mix(NAVY, NAVY2, 0.55), width=ss * 2)
    for r, t, wd in [(6.4, 0.18, 3), (5.2, 0.26, 4), (5.0, 0.13, 2), (3.4, 0.18, 3), (1.5, 0.2, 3)]:
        d.ellipse([cx - r * s, cy - r * s, cx + r * s, cy + r * s], outline=mix(NAVY, BRASS, t), width=wd * ss)
    for i in range(72):
        a = math.radians(i * 5)
        r0, r1 = (5.2, 5.75) if i % 9 == 0 else (5.2, 5.45)
        d.line([(cx + math.cos(a) * r0 * s, cy + math.sin(a) * r0 * s), (cx + math.cos(a) * r1 * s, cy + math.sin(a) * r1 * s)], fill=mix(NAVY, BRASS, 0.3), width=3 * ss)
    for i in range(8):                             # eight-point star
        a = math.radians(i * 45 - 90)
        L = 4.9 if i % 2 == 0 else 3.2
        tip = (cx + math.cos(a) * L * s, cy + math.sin(a) * L * s)
        for sgn, col in ((-1, mix(NAVY, BRASS, 0.12)), (1, mix(NAVY, NAVY2, 0.7))):
            b = a + sgn * math.radians(22.5)
            d.polygon([(cx, cy), tip, (cx + math.cos(b) * 0.9 * s, cy + math.sin(b) * 0.9 * s)], fill=col)
    im.resize((int(w_in * ppi), int(h_in * ppi)), Image.LANCZOS).save(path)


def dots(path, rows=16, full_cols=82, pitch=14.0 / 83.6, dot=0.118, ppi=150, ss=3):
    """1.325 disclosures, column by column: 760 stopped at the pre-filter, 522 no trade, 30 on hold (82 full columns),
    then one last column a little apart: the 13 that met every rule, 11 rings and 2 solid."""
    s = ppi * ss
    w_in, h_in = 83.6 * pitch, rows * pitch
    im = Image.new("RGB", (int(w_in * s), int(h_in * s)), NAVY)
    d = ImageDraw.Draw(im)
    n = 0
    for c in range(full_cols):
        for r in range(rows):
            n += 1
            col = (44, 62, 112) if n <= 760 else CREAM if n <= 1282 else BRASS
            x, y = (c + 0.5) * pitch * s, (r + 0.5) * pitch * s
            d.ellipse([x - dot / 2 * s, y - dot / 2 * s, x + dot / 2 * s, y + dot / 2 * s], fill=col)
    x = (full_cols + 1.1) * pitch * s
    for k in range(13):
        y = (rows - 13 + k + 0.5) * pitch * s
        rad = dot * 0.62 * s
        if k >= 11:
            d.ellipse([x - rad, y - rad, x + rad, y + rad], fill=RED)
        else:
            d.ellipse([x - rad, y - rad, x + rad, y + rad], fill=NAVY, outline=RED, width=int(0.026 * s))
    im.resize((int(w_in * ppi), int(h_in * ppi)), Image.LANCZOS).save(path)


header(OUT + "/p_header.png")
dots(OUT + "/p_dots.png")
print("art ok")
