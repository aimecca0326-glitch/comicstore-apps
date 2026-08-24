# 코믹스토어 앱 허브 아이콘 생성기 (한 번만 실행하면 됩니다)
from PIL import Image, ImageDraw

BG    = (11, 18, 32)
TILES = [(79, 209, 197), (56, 189, 248), (251, 191, 36), (148, 163, 184)]

SS = 4  # 안티앨리어싱용 확대 배율


def make(size, pad_ratio):
    S = size * SS
    img = Image.new("RGB", (S, S), BG)
    d = ImageDraw.Draw(img)

    pad = S * pad_ratio
    area = S - 2 * pad
    gap = area * 0.10
    t = (area - gap) / 2          # 타일 한 변
    r = t * 0.30                  # 모서리 둥글기

    for i, color in enumerate(TILES):
        cx = pad + (i % 2) * (t + gap)
        cy = pad + (i // 2) * (t + gap)
        d.rounded_rectangle([cx, cy, cx + t, cy + t], radius=r, fill=color)

    return img.resize((size, size), Image.LANCZOS)


make(192, 0.20).save("icon-192.png")
make(512, 0.20).save("icon-512.png")
make(512, 0.28).save("icon-maskable-512.png")   # 안드로이드가 잘라내도 안전하게 여백 넉넉히
print("ok")
