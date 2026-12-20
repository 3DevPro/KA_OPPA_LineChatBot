"""Draws assets/logo.png (1024x1024), the KepTok mark from the web demo: a navy rounded square
with a yellow "sun" at its top-right corner, plus the KepTok wordmark. Used as the LINE profile image."""
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont

S = 1024
INK, YELLOW, WHITE = "#14205a", "#ffd43b", "#ffffff"
img = Image.new("RGB", (S, S), WHITE)
d = ImageDraw.Draw(img)
# Web mark in a 32-unit box: rect x2 y7 22x22 r6, circle (23.5, 8.5) r6.5. Scale and centre it.
u = 17
ox, oy = (S - 30 * u) // 2 + 10, 120
d.rounded_rectangle([ox + 2 * u, oy + 7 * u, ox + 24 * u, oy + 29 * u], radius=6 * u, fill=INK)
cx, cy, r = ox + 23.5 * u, oy + 8.5 * u, 6.5 * u
d.ellipse([cx - r, cy - r, cx + r, cy + r], fill=YELLOW)
font = ImageFont.truetype("/System/Library/Fonts/SukhumvitSet.ttc", 150, index=5)
d.text((S // 2, 820), "KepTok", font=font, fill=INK, anchor="mm")
out = Path(__file__).resolve().parent.parent / "assets" / "logo.png"
img.save(out, optimize=True)
print(out)
