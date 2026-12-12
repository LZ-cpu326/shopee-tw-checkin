# 產生擴充功能圖示：橘色圓角方形＋白色日曆＋橘色打勾。用法：python tools/make-icons.py（需要 Pillow）
# 先畫 1024px 再縮小，邊緣才會平滑。
# 刻意不用蝦皮的購物袋標誌或 S 字樣（那是蝦皮的商標），只用橘色讓人聯想到蝦皮。
from pathlib import Path
from PIL import Image, ImageDraw

BIG = 1024
ORANGE = (238, 77, 45)    # 底色，也是打勾的顏色
WHITE = (255, 255, 255)   # 日曆本體和上方的兩個環
HEADER = (255, 214, 200)  # 日曆上緣


def px(v):
    return v * BIG


def draw():
    img = Image.new('RGBA', (BIG, BIG), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    d.rounded_rectangle([0, 0, BIG - 1, BIG - 1], radius=int(px(0.22)), fill=ORANGE)

    left, top, right, bottom = px(0.20), px(0.24), px(0.80), px(0.82)
    corner = int(px(0.07))
    d.rounded_rectangle([left, top, right, bottom], radius=corner, fill=WHITE)
    d.rounded_rectangle([left, top, right, px(0.38)], radius=corner, fill=HEADER)
    d.rectangle([left, px(0.33), right, px(0.38)], fill=HEADER)  # 上緣下方改成直角
    for cx in (0.35, 0.65):
        d.rounded_rectangle([px(cx - 0.03), px(0.16), px(cx + 0.03), px(0.31)], radius=int(px(0.03)), fill=WHITE)

    pts = [(px(0.36), px(0.60)), (px(0.46), px(0.70)), (px(0.65), px(0.49))]
    width = px(0.075)
    d.line(pts, fill=ORANGE, width=int(width), joint='curve')
    r = width / 2  # 線頭做成圓的
    for x, y in (pts[0], pts[-1]):
        d.ellipse([x - r, y - r, x + r, y + r], fill=ORANGE)
    return img


def main():
    out = Path(__file__).resolve().parent.parent / 'icons'
    big = draw()
    for size in (16, 32, 48, 128):
        big.resize((size, size), Image.LANCZOS).save(out / f'icon{size}.png', optimize=True)
        print(f'icon{size}.png')


if __name__ == '__main__':
    main()
