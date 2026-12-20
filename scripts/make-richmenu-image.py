"""Draws assets/richmenu.png: a 2500x843 compact LINE rich menu with 4 equal tiles.

Run: python3 scripts/make-richmenu-image.py   (needs Pillow; uses the macOS Sukhumvit Set font)
Tile order must match the areas in scripts/richmenu.ts.
"""
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont

W, H = 2500, 843
INK, YELLOW, MIST, WHITE = "#14205a", "#ffd43b", "#f3f4f7", "#ffffff"
FONT = "/System/Library/Fonts/SukhumvitSet.ttc"
TILES = [("ใกล้ฉัน", "หาขนมลดราคา", "pin"), ("การจองของฉัน", "รหัสรับของ", "ticket"),
         ("ร้านโปรด", "ของใหม่จากร้านที่ติดตาม", "heart"), ("ช่วยเหลือ", "วิธีใช้และ SDGs", "help")]

img = Image.new("RGB", (W, H), INK)
d = ImageDraw.Draw(img)
big = ImageFont.truetype(FONT, 84, index=4)
small = ImageFont.truetype(FONT, 50, index=0)
tw = W // 4

def icon(kind, cx, cy, r=95):
    d.ellipse([cx - r, cy - r, cx + r, cy + r], fill=YELLOW)
    s = r * 0.5
    if kind == "pin":
        d.ellipse([cx - s * .8, cy - s * 1.1, cx + s * .8, cy + s * .5], outline=INK, width=14)
        d.polygon([(cx - s * .55, cy + s * .2), (cx + s * .55, cy + s * .2), (cx, cy + s * 1.15)], fill=INK)
        d.ellipse([cx - s * .8 + 14, cy - s * 1.1 + 14, cx + s * .8 - 14, cy + s * .5 - 14], fill=YELLOW)
        d.ellipse([cx - s * .28, cy - s * .58, cx + s * .28, cy - s * .02], fill=INK)
    elif kind == "ticket":
        d.rounded_rectangle([cx - s * 1.1, cy - s * .7, cx + s * 1.1, cy + s * .7], radius=14, outline=INK, width=14)
        for y in range(int(cy - s * .45), int(cy + s * .5), 26):
            d.rectangle([cx + s * .3 - 4, y, cx + s * .3 + 4, y + 12], fill=INK)
    elif kind == "heart":
        d.ellipse([cx - s * 1.05, cy - s * .85, cx + s * .05, cy + s * .25], fill=INK)
        d.ellipse([cx - s * .05, cy - s * .85, cx + s * 1.05, cy + s * .25], fill=INK)
        d.polygon([(cx - s * 1.0, cy - s * .15), (cx + s * 1.0, cy - s * .15), (cx, cy + s * 1.05)], fill=INK)
    else:
        f = ImageFont.truetype(FONT, 130, index=4)
        d.text((cx, cy + 4), "?", font=f, fill=INK, anchor="mm")

for i, (title, sub, kind) in enumerate(TILES):
    x0 = i * tw
    if i:
        d.line([x0, 120, x0, H - 120], fill="#2c3a7a", width=4)
    cx = x0 + tw // 2
    icon(kind, cx, 250)
    d.text((cx, 470), title, font=big, fill=WHITE, anchor="mm")
    d.text((cx, 580), sub, font=small, fill="#c9cfea", anchor="mm")

d.rectangle([0, H - 14, W, H], fill=YELLOW)
out = Path(__file__).resolve().parent.parent / "assets" / "richmenu.png"
img.save(out, optimize=True)
print(out, out.stat().st_size, "bytes")
