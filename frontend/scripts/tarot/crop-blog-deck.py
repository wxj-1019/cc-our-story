"""从博客项目（my-awesome-blog）的 AI 塔罗牌面图生成心与君的牌面：只取插画，裁掉金框和底部标题条，输出 7:12 的 webp。

这是一次性的导入工具（2027-01-01 用过一次，产物就是 src/features/tarot/cards/ 里的 78 张图），
需要 Python 3 + Pillow。博客的原图不在本仓库里，要先从那个仓库的 git 历史取出来（提交 73c88caf）：
    git show 73c88caf:frontend/public/tarot/<id>.webp > <原图目录>/<id>.webp
    git show 73c88caf:frontend/tarot-deck-export.json > <某处>/tarot-deck-export.json

用法（在 frontend/ 下）：
    python scripts/tarot/crop-blog-deck.py sheet  <原图目录> <tarot-deck-export.json> <输出目录>   # 带裁切框的预览图，逐张核对用
    python scripts/tarot/crop-blog-deck.py final  <原图目录> <tarot-deck-export.json> <输出目录>   # 输出 final/<our-key>.webp
    最后把输出目录里 final/ 下的 webp 拷到 src/features/tarot/cards/，运行 npm run tarot:cards。

裁切框用图片宽高的比例表示 (left, top, right, bottom)。自动检测的框要靠 sheet 预览逐张核对，
不对的牌写进 OVERRIDES（下面那些就是这样来的）。换一批原图时 OVERRIDES 要重新核对。
"""
import json
import os
import sys

from PIL import Image, ImageDraw, ImageFont

if len(sys.argv) < 5:
    sys.exit(__doc__)
SRC, DECK_JSON, OUT_ROOT = sys.argv[2:5]
SHEET_DIR = os.path.join(OUT_ROOT, "sheet")
FINAL_DIR = os.path.join(OUT_ROOT, "final")

MAJOR_KEYS = [
    "major-00", "major-01", "major-02", "major-03", "major-04", "major-05", "major-06",
    "major-07", "major-08", "major-09", "major-10", "major-11", "major-12", "major-13",
    "major-14", "major-15", "major-16", "major-17", "major-18", "major-19", "major-20",
    "major-21",
]
# 大阿卡纳按顺序；小牌 -01 是王牌（ace），其余同名。
def our_key(blog_id: str, major_index: int) -> str:
    if major_index >= 0:
        return MAJOR_KEYS[major_index]
    suit, _, rank = blog_id.partition("-")
    return f"{suit}-ace" if rank == "01" else blog_id


def load_deck():
    cards = json.load(open(DECK_JSON, encoding="utf-8"))
    major_seen = -1
    out = []
    for card in cards:
        if card["arcana"] == "major":
            major_seen += 1
            index = major_seen
        else:
            index = -1
        out.append((card["id"], our_key(card["id"], index), card["name"]))
    return out


# 自动检测的兜底框（检测失败时用；也是人工核对前的起点）。
DEFAULT_BOX = (0.185, 0.12, 0.815, 0.83)
# 按张覆盖：值是 (left, top, right, bottom) 的比例。人工核对预览图后填。
# 原因分三类：检测把浅色天空当成边框（切掉顶部）；检测左右过窄；AI 把文字压进了画面底部，要裁到文字之上。
OVERRIDES = {
    # 画面底部有文字
    "moon": (0.165, 0.165, 0.835, 0.775),
    "strength": (0.194, 0.127, 0.82, 0.815),
    "wands-07": (0.17, 0.12, 0.81, 0.815),
    "wands-10": (0.18, 0.12, 0.82, 0.805),
    "wands-knight": (0.18, 0.12, 0.81, 0.795),
    "cups-08": (0.19, 0.105, 0.82, 0.825),
    "cups-09": (0.185, 0.105, 0.82, 0.83),
    "swords-08": (0.18, 0.19, 0.81, 0.835),
    "pentacles-03": (0.18, 0.13, 0.81, 0.82),
    "pentacles-04": (0.18, 0.13, 0.81, 0.81),
    "pentacles-07": (0.18, 0.12, 0.825, 0.845),
    # 顶部被切掉（浅色天空像米色边框）
    "cups-01": (0.19, 0.19, 0.805, 0.835),
    "swords-02": (0.18, 0.115, 0.81, 0.815),
    "swords-03": (0.18, 0.19, 0.81, 0.81),
    # 左右过窄
    "cups-page": (0.09, 0.18, 0.865, 0.845),
    "cups-knight": (0.155, 0.175, 0.865, 0.865),
    "swords-knight": (0.135, 0.12, 0.855, 0.815),
    # 自动检测把人物切头 / 带进了内侧金边（按 10% 网格人工读数）
    "cups-queen": (0.08, 0.09, 0.92, 0.865),
    "pentacles-06": (0.115, 0.12, 0.915, 0.855),
    "pentacles-page": (0.15, 0.098, 0.85, 0.855),
    "pentacles-queen": (0.135, 0.095, 0.865, 0.87),
    "pentacles-king": (0.178, 0.122, 0.835, 0.86),
    "cups-05": (0.20, 0.12, 0.79, 0.86),
    "swords-05": (0.19, 0.13, 0.805, 0.82),
}
# 自动检测明显不可信（窄于 45% 或矮于 55%）时也退回默认框。


def detect_box(im: Image.Image, require_frame: bool = True):
    """估算插画窗口。

    - 左右边：窗口在卡片上是左右对称的，所以取「关于中线对称的一对梯度峰」里离中心最近的一对；
      画面里的长直线（权杖、剑）不对称，自然被排除。
    - 上边：离中心最近的强水平峰。
    - 下边：标题条（大片浅色 + 少量深色文字的横带）的上沿；找不到标题条就取离中心最近的强水平峰。
    返回 (left, top, right, bottom) 像素，或 None（检测失败，调用方退回默认框）。结果仍需人工核对。
    """
    import numpy as np

    a = np.asarray(im).astype(int)
    h, w = a.shape[:2]
    mx, mn = a.max(axis=2), a.min(axis=2)
    gx = np.abs(np.diff(a, axis=1)).sum(axis=2)          # (h, w-1)：竖直边界
    gy = np.abs(np.diff(a, axis=0)).sum(axis=2)          # (h-1, w)：水平边界

    def peaks(profile, lo, hi, ratio=0.2):
        seg = profile[lo:hi]
        peak = float(seg.max())
        if peak <= 0:
            return []
        idx = np.where(seg >= ratio * peak)[0]
        groups, cur = [], [idx[0]]
        for i in idx[1:]:
            if i - cur[-1] <= 3:
                cur.append(i)
            else:
                groups.append(cur)
                cur = [i]
        groups.append(cur)
        return [lo + int(max(g, key=lambda i: seg[i])) for g in groups]

    cx, cy = w // 2, h // 2
    mid_rows = slice(int(h * 0.25), int(h * 0.75))
    col_peaks = peaks(gx[mid_rows, :].sum(axis=0), int(w * 0.02), int(w * 0.98))
    lefts = [x for x in col_peaks if x < cx - w * 0.1]
    rights = [x for x in col_peaks if x > cx + w * 0.1]
    best = None
    for l in sorted(lefts, reverse=True):            # 左边由靠中心到靠外
        for r in rights:                              # 找与它对称的右边
            if abs((cx - l) - (r - cx)) <= w * 0.02 and r - l >= 0.3 * w:
                dist = (cx - l) + (r - cx)
                if best is None or dist < best[0]:
                    best = (dist, l, r)
    if best is None:
        return None
    _, left, right = best
    left += 1

    cols = slice(left + int(w * 0.05), right - int(w * 0.05))
    row_peaks = peaks(gy[:, cols].sum(axis=1), int(h * 0.02), int(h * 0.98))
    tops = [y for y in row_peaks if y < cy - h * 0.1]
    if not tops:
        return None
    top = max(tops) + 1                               # 靠中心最近的那个

    # 标题条：浅色为主、带深色文字的横带；从最下面往上找第一段。
    light = ((mn > 175) & (mx - mn < 70))[:, cols].mean(axis=1)
    dark = (mx < 90)[:, cols].mean(axis=1)
    caption = (light >= 0.72) & (dark >= 0.015) & (dark <= 0.4)
    bottoms = [y for y in row_peaks if y > cy + h * 0.1]
    bottom = None
    run, run_top = 0, None
    for y in range(int(h * 0.98), cy, -1):
        if caption[y]:
            run += 1
            run_top = y
        elif run:
            if run >= 25:
                bottom = run_top - 1
                break
            run, run_top = 0, None
    if run >= 25 and bottom is None:
        bottom = run_top - 1
    if bottom is None:
        if not bottoms:
            return None
        bottom = min(bottoms)                         # 靠中心最近的那个
    if bottom - top < 0.4 * h:
        return None
    return (left, top, right, bottom)


def box_for(blog_id: str, im: Image.Image):
    """返回 (像素框, 来源)：人工覆盖 > 自动检测 > 默认框（检测失败）。"""
    if blog_id in OVERRIDES:
        return crop_px(im, OVERRIDES[blog_id]), "override"
    detected = detect_box(im)
    if detected is not None:
        return detected, "auto"
    return crop_px(im, DEFAULT_BOX), "default"


def crop_px(im: Image.Image, box):
    w, h = im.size
    return (round(box[0] * w), round(box[1] * h), round(box[2] * w), round(box[3] * h))


def make_sheets(deck, per_sheet=20, cols=5, cell=(288, 432)):
    os.makedirs(SHEET_DIR, exist_ok=True)
    font = ImageFont.truetype("msyh.ttc", 16) if os.path.exists(r"C:\Windows\Fonts\msyh.ttc") else ImageFont.load_default()
    sheets = []
    for start in range(0, len(deck), per_sheet):
        chunk = deck[start:start + per_sheet]
        rows = (len(chunk) + cols - 1) // cols
        sheet = Image.new("RGB", (cols * cell[0], rows * (cell[1] + 28)), "white")
        draw = ImageDraw.Draw(sheet)
        for i, (blog_id, key, name) in enumerate(chunk):
            im = Image.open(os.path.join(SRC, blog_id + ".webp")).convert("RGB")
            (l, t, r, b), source = box_for(blog_id, im)
            ImageDraw.Draw(im).rectangle((l, t, r - 1, b - 1), outline=(255, 0, 0), width=4)
            # 再画一个内缩 1.5% 的绿框：最终裁切会在这之内，看它是否还碰边框/文字
            dx, dy = int((r - l) * 0.015), int((b - t) * 0.015)
            ImageDraw.Draw(im).rectangle((l + dx, t + dy, r - dx - 1, b - dy - 1), outline=(0, 200, 0), width=3)
            thumb = im.resize(cell, Image.LANCZOS)
            x = (i % cols) * cell[0]
            y = (i // cols) * (cell[1] + 28)
            sheet.paste(thumb, (x, y))
            draw.text((x + 6, y + cell[1] + 4), f"{blog_id} → {key} {name} [{source}]", fill="black", font=font)
        path = os.path.join(SHEET_DIR, f"sheet-{start // per_sheet + 1}.png")
        sheet.save(path)
        sheets.append(path)
    return sheets


def to_7_12(im: Image.Image) -> Image.Image:
    w, h = im.size
    target = 7 / 12
    if w / h > target:          # 太宽：左右各裁一点
        new_w = round(h * target)
        x0 = (w - new_w) // 2
        im = im.crop((x0, 0, x0 + new_w, h))
    else:                        # 太高：上下各裁一点
        new_h = round(w / target)
        y0 = (h - new_h) // 2
        im = im.crop((0, y0, w, y0 + new_h))
    return im.resize((420, 720), Image.LANCZOS)


def inset_px(im: Image.Image, box, fraction=0.015):
    """向内收缩一点，避免把边框的一丝金线/米色带带进来。"""
    l, t, r, b = box
    dx = int((r - l) * fraction)
    dy = int((b - t) * fraction)
    return (l + dx, t + dy, r - dx, b - dy)


def make_final(deck):
    os.makedirs(FINAL_DIR, exist_ok=True)
    total = 0
    for blog_id, key, name in deck:
        im = Image.open(os.path.join(SRC, blog_id + ".webp")).convert("RGB")
        box, source = box_for(blog_id, im)
        if source == "default":
            print("DEFAULT (detection failed):", blog_id)
        elif source == "auto-weak":
            print("auto-weak (frame colour check skipped):", blog_id)
        im = im.crop(inset_px(im, box))
        im = to_7_12(im)
        path = os.path.join(FINAL_DIR, key + ".webp")
        im.save(path, "WEBP", quality=84, method=6)
        total += os.path.getsize(path)
    print(f"wrote {len(deck)} files, {total / 1024:.0f} KB total")


if __name__ == "__main__":
    deck = load_deck()
    assert len({key for _, key, _ in deck}) == 78, "keys must be unique"
    mode = sys.argv[1] if len(sys.argv) > 1 else "sheet"
    if mode == "sheet":
        only_overrides = len(sys.argv) > 2 and sys.argv[2] == "overrides"
        subset = [c for c in deck if c[0] in OVERRIDES] if only_overrides else deck
        for p in make_sheets(subset, per_sheet=10 if only_overrides else 20, cols=5 if only_overrides else 5,
                             cell=(360, 540) if only_overrides else (288, 432)):
            print(p)
    elif mode == "finalsheet":
        make_final(deck)
        cols, cw, ch = 10, 168, 288
        rows = (len(deck) + cols - 1) // cols
        sheet = Image.new("RGB", (cols * cw, rows * (ch + 4)), "white")
        for i, (blog_id, key, name) in enumerate(deck):
            im = Image.open(os.path.join(FINAL_DIR, key + ".webp")).convert("RGB").resize((cw, ch), Image.LANCZOS)
            sheet.paste(im, ((i % cols) * cw, (i // cols) * (ch + 4)))
        out = os.path.join(SHEET_DIR, "final-sheet.png")
        sheet.save(out)
        print(out)
    else:
        make_final(deck)
