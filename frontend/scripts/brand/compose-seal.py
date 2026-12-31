"""生成「信珺」印章用的两个字形路径（frontend/src/components/layout/brand-seal-paths.ts）。

为什么要拼字：开源毛笔楷书 Ma Shan Zheng 只覆盖 GB2312，有「信」没有「珺」。
「珺」= 王 + 君，所以用字体自带的「君」，再从「班」字左侧取出「王」（班 = 王 + 刂 + 王，
左边的王是独立的两笔轮廓），按左右结构的比例拼成一个字。

用法（需要 fontTools）：
    pip install fonttools
    curl -L -o MaShanZheng-Regular.ttf https://raw.githubusercontent.com/google/fonts/main/ofl/mashanzheng/MaShanZheng-Regular.ttf
    python scripts/brand/compose-seal.py MaShanZheng-Regular.ttf src/components/layout/brand-seal-paths.ts

字体许可是 SIL OFL 1.1，见同目录 LICENSE-MaShanZheng.txt。产物是字形轮廓的路径数据；
顶栏（brand-seal.tsx）和图标（make-icons.mjs）都用它，改了这里两处会一起变。
"""
import sys

from fontTools.pens.qu2cuPen import Qu2CuPen
from fontTools.pens.recordingPen import RecordingPen
from fontTools.pens.svgPathPen import SVGPathPen
from fontTools.pens.transformPen import TransformPen
from fontTools.pens.boundsPen import BoundsPen
from fontTools.ttLib import TTFont
from fontTools.misc.transform import Transform

SRC, OUT = sys.argv[1], sys.argv[2]

# 印面是 1000 × 1000；下面的数字都是这个坐标系里的单位。
DONOR = "班"          # 从哪个字里取「王」
WANG_HEIGHT = 690     # 拼出来的王有多高
WANG_X = 38           # 王的左缘
WANG_CENTER_Y = 335   # 王的竖向中心：比君略高一点，和字体里其他左右结构的字一致
JUN_BOX = (395, -65, 975, 750)  # 君缩放后落在的方框 (x0, y0, x1, y1)

font = TTFont(SRC)
glyph_set = font.getGlyphSet()
cmap = font.getBestCmap()
UPM = font["head"].unitsPerEm


def contours(name):
    """把一个字形拆成一笔一笔的轮廓：[(外框, 这一笔的绘制指令)]。"""
    rec = RecordingPen()
    glyph_set[name].draw(rec)
    result, current = [], []

    def flush():
        if current:
            points = [point for _, args in current for point in args]
            result.append(
                (
                    (min(p[0] for p in points), min(p[1] for p in points),
                     max(p[0] for p in points), max(p[1] for p in points)),
                    list(current),
                )
            )
            current.clear()

    for op, args in rec.value:
        if op == "moveTo" and current:
            flush()
        current.append((op, args))
    flush()
    return result


def bbox(name):
    pen = BoundsPen(glyph_set)
    glyph_set[name].draw(pen)
    return pen.bounds


wang_strokes = [c for c in contours(cmap[ord(DONOR)]) if c[0][2] < 0.42 * UPM]
assert len(wang_strokes) >= 2, f"在「{DONOR}」里没找到王：{wang_strokes}"
wx0 = min(c[0][0] for c in wang_strokes)
wy0 = min(c[0][1] for c in wang_strokes)
wy1 = max(c[0][3] for c in wang_strokes)
wang_scale = WANG_HEIGHT / (wy1 - wy0)
jx0, jy0, jx1, jy1 = bbox(cmap[ord("君")])
jun_scale = ((JUN_BOX[2] - JUN_BOX[0]) / (jx1 - jx0), (JUN_BOX[3] - JUN_BOX[1]) / (jy1 - jy0))


def draw_jun(pen):
    t = TransformPen(pen, Transform(wang_scale, 0, 0, wang_scale,
                                    WANG_X - wx0 * wang_scale,
                                    WANG_CENTER_Y - (wy0 + wy1) / 2 * wang_scale))
    for _, ops in wang_strokes:
        for op, args in ops:
            getattr(t, op)(*args)
    glyph_set[cmap[ord("君")]].draw(
        TransformPen(pen, Transform(jun_scale[0], 0, 0, jun_scale[1],
                                    JUN_BOX[0] - jx0 * jun_scale[0],
                                    JUN_BOX[1] - jy0 * jun_scale[1])))


def svg_path(draw):
    """字形 → SVG 路径：y 翻到向下、基线挪到 800、取整、二次曲线并成三次曲线（点数减半，肉眼看不出差别）。"""
    pen = SVGPathPen(None, ntos=lambda v: str(int(round(v))))
    draw(TransformPen(Qu2CuPen(pen, max_err=2.5, all_cubic=True, reverse_direction=False),
                      Transform(1, 0, 0, -1, 0, 800)))
    return pen.getCommands()


xin = svg_path(lambda pen: glyph_set[cmap[ord("信")]].draw(pen))
jun = svg_path(draw_jun)

with open(OUT, "w", encoding="utf-8", newline="\n") as handle:
    handle.write(f'''// 「信珺」印章用的两个字形轮廓（贝塞尔路径），由 scripts/brand/compose-seal.py 生成，不要手改。
//
// 坐标：1000 × 800 的字框，y 向下，基线在 800；整数坐标，全部是三次贝塞尔。
// 字形取自开源毛笔楷书 Ma Shan Zheng（SIL OFL 1.1，许可见 scripts/brand/LICENSE-MaShanZheng.txt）。
// 那套字体没有「珺」，它是用字体自带的「王」和「君」拼出来的，见 compose-seal.py。
export const XIN_PATH =
  "{xin}";

export const JUN_PATH =
  "{jun}";
''')
print(f"wrote {OUT}: 信 {len(xin)} chars, 珺 {len(jun)} chars")
