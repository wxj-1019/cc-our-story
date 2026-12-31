# 「信珺」印章标识

站点标识是一枚朱文方印：细框里上下排着毛笔写的「信」「珺」，两个人的名字各取一字。
顶栏里的印章（`src/components/layout/brand-seal.tsx`）和标签页 / 应用图标都来自同一份字形路径，
所以任何设备渲染一致，页面也不需要加载字体。

| 文件                      | 作用                                                                                      |
| ------------------------- | ----------------------------------------------------------------------------------------- |
| `compose-seal.py`         | 从字体生成两个字形路径 → `src/components/layout/brand-seal-paths.ts`                      |
| `make-icons.mjs`          | 从路径生成图标 → `public/assets/icons/`、`src/app/favicon.ico`，并同步后端 `wwwroot` 副本 |
| `LICENSE-MaShanZheng.txt` | 字体许可（SIL OFL 1.1）                                                                   |

## 为什么「珺」要拼

字形取自开源毛笔楷书 [Ma Shan Zheng](https://github.com/googlefonts/mashanzheng)，它只覆盖 GB2312，
有「信」没有「珺」。`compose-seal.py` 用字体自带的「君」，再从「班」字左侧取出「王」（班 = 王 + 刂 + 王），
按左右结构的比例拼成「珺」。

## 重新生成

改了印面构图（字的大小、位置、线宽）→ 改 `brand-seal.tsx` 和 `make-icons.mjs` 里的 `seal()` 两处，再跑图标：

```bash
# frontend/ 下；需要 Playwright 的 Chromium（npx playwright install chromium），
# 或者用 CHROME_PATH 指定一个已有的 chrome-headless-shell / Chrome
npm run brand:icons -- --preview <某个目录>   # 顺便输出一张放大对照图，看小尺寸清不清楚
```

想换字体或调「珺」的拼法 → 改 `compose-seal.py` 顶部的参数：

```bash
pip install fonttools
curl -L -o MaShanZheng-Regular.ttf https://raw.githubusercontent.com/google/fonts/main/ofl/mashanzheng/MaShanZheng-Regular.ttf
python scripts/brand/compose-seal.py MaShanZheng-Regular.ttf src/components/layout/brand-seal-paths.ts
npm run brand:icons
```
