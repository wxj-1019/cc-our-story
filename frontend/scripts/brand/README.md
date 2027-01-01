# 「山水相依」印章标识

站点标识是一枚原创朱文印：两座山守着一弯水，暖日照在峰顶。
取「远与近都成为风景」之意，呼应两个人的城市、天气与共同经历。

顶栏、登录与后台的印章（`src/components/layout/brand-seal.tsx`）、塔罗默认牌背、标签页和应用图标
都来自 `src/components/layout/brand-mark.ts` 中的同一组原创几何。页面不加载字体或外部图片。

| 文件                                      | 作用                                                                          |
| ----------------------------------------- | ----------------------------------------------------------------------------- |
| `brand-mark.ts`                           | 原创山脊、河流、雾气、暖日几何；页面和生成器共用                              |
| `make-icons.mjs`                          | 生成 `public/assets/icons/`、`src/app/favicon.ico`，并同步后端 `wwwroot` 副本 |
| `brand-seal-paths.ts` / `compose-seal.py` | 旧「信珺」字形的历史资料，不再是当前标识的生产来源                            |
| `LICENSE-MaShanZheng.txt`                 | 旧字形所用字体许可（SIL OFL 1.1），仅为历史资料保留                           |

当前图形为项目原创路径，不依赖 Ma Shan Zheng 或其他字体。

## 重新生成

改了印面构图或线宽 → 同步修改 `brand-mark.ts`、`brand-seal.tsx` 与 `make-icons.mjs` 的生成参数，再运行：

```bash
# frontend/ 下；需要 Playwright 的 Chromium（npx playwright install chromium），
# 或者用 CHROME_PATH 指定一个已有的 chrome-headless-shell / Chrome
npm run brand:icons -- --preview <仓库外目录>   # 顺便输出小尺寸放大对照图
```

生成器会同时更新前端 6 张 PNG、`src/app/favicon.ico`，以及后端 `wwwroot` 的 7 份对应资源。
16 / 32px 使用独立线宽，大图标保留标准曲线；`rough` 刻痕只用于 ≥180px 位图，不进入内联 SVG 或小图标。
连续运行两次后，可比较这 14 个文件的 SHA-256，检查生成结果是否一致。
