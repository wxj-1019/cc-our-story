# AGENTS.md · 心与君（CC Our Story）项目协作说明

给在本仓库工作的代码代理（以及未来的自己）看的说明。**做任何迭代前先读本文件与 [`docs/TODO.md`](docs/TODO.md)。**

## 项目是什么

- 两个人的私人站点「心与君」（仓库与部署标识仍是 `cc-our-story`）：Next.js 16 前台全站（`frontend/`）+ .NET 10 后端（`src/`）+ SQLite（数据卷）+ 单机 Docker Compose（`web` / `frontend` / `gateway`）。
- 特性主线：全站一套天气系统（晴/多云/雾/雨/雪/雷暴 × 晨昏夜 × 强度 × 风速，落到真实内容上）+ 统一材质与微交互 + 记录/纪念日/照片墙/年度回顾/心意商城/花信如期/塔罗占卜/搜索/留言。
- 线上：`http://49.234.190.85`（`/opt/cc-our-story`，当前基线见 `docs/DONE.md` 最新记录）。

## 必读文档

| 文档 | 内容 |
|---|---|
| [`docs/TODO.md`](docs/TODO.md) | **未完成**的迭代待办（唯一权威清单，带编号、优先级、证据、建议、工作量） |
| [`docs/DONE.md`](docs/DONE.md) | **已完成**记录（只增不删，带日期、提交、验证方式） |
| [`frontend/AGENTS.md`](frontend/AGENTS.md) | Next.js 版本规则（`next dev` 自动生成，勿手改） |
| [`docs/OPTIMIZATION.md`](docs/OPTIMIZATION.md) | 2026-12-24 的历史优化总方案（背景参考） |
| [`docs/DEPLOY.md`](docs/DEPLOY.md) | 部署运维手册：先备份 → 部署 → 核对、回滚、线上核对清单、e2e 隔离副本怎么跑、磁盘与镜像清理 |

## 迭代流程（必须遵守）

1. 从 `docs/TODO.md` 领取条目（记下编号，如 `UX-01`）。
2. 实现 + 跑测试（见下）+ 浏览器/无头验证。
3. **完成一项就同步两处**：
   - 在 `docs/TODO.md` 中**删除**该条目；
   - 在 `docs/DONE.md` 末尾**追加**一行：`- [日期] 编号 · 标题 · 提交/部署 · 验证方式`（以编号开头登记的条目，其编号必须已不在 TODO 中）。
4. 运行 `node scripts/check-docs.mjs --write` 重新生成本文件与 README 的「当前待办速览」（速览块由脚本生成，勿手改）；再运行 `node scripts/check-docs.mjs` 确认全部通过。CI 也会跑这一步。
5. 涉及线上变更：先备份、再部署、最后核对线上（步骤见「生产部署」）。

## 当前待办速览（由 `scripts/check-docs.mjs` 从 `docs/TODO.md` 生成，勿手改）

<!-- TODO-SUMMARY:START -->
<!-- 本块由 scripts/check-docs.mjs 从 docs/TODO.md 生成，勿手改；更新 TODO 后运行 node scripts/check-docs.mjs --write -->
**P0 / P1**（3 项）
- `SEC-02` 生日日期对外公开，生日做密码可以被一次猜中
- `OPS-01` 生产未配置 HTTPS
- `OPS-02` 生产备份是手动的

**P2**（0 项）

**质量与工程**（2 项）
- `QA-01` 偶发不稳定测试
- `QA-03` 阴天动画可否纳入视觉基线

共 5 项未完成，权威清单见 [`docs/TODO.md`](docs/TODO.md)；已完成记录见 [`docs/DONE.md`](docs/DONE.md)。
<!-- TODO-SUMMARY:END -->

## 开发与测试命令

```bash
# 迭代文档校验（仓库根目录；--write 会按 docs/TODO.md 重新生成速览块）
node scripts/check-docs.mjs
node scripts/check-docs.mjs --write

# 前端（frontend/）
npx vitest run src            # 单元/组件测试（基线：120 个文件 / 1635 用例通过、5 跳过）
npx tsc --noEmit -p tsconfig.json
npx eslint src
npx prettier --check src

# 后端（仓库根目录；Windows 上 dotnet watch 锁住输出时用隔离 artifacts 路径）
DOTNET_CLI_HOME=/d/A_project/.dotnet-home NUGET_PACKAGES=/d/A_project/.nuget/packages \
  /d/A_project/.dotnet/dotnet.exe test tests/OurStory.Tests \
  --artifacts-path <系统临时目录>/ourstory-check/artifacts --nologo   # 基线：958 用例通过
```

- 本地开发：后端 `dotnet watch` 监听 5080（不要用 launchSettings 自动开浏览器），前端 `npm --prefix frontend run dev` 监听 3000。
- e2e（Playwright）在 Windows 上需在隔离副本里跑（Next 构建锁、真实依赖、独立端口，脚本在 `frontend/e2e/`）；完整步骤见 `docs/DEPLOY.md` 第 6 节。
- 模拟天气：`frontend/e2e/fake-weather.mjs`（e2e）或本地临时代理（占位 5090）；项目里所有天气状态都可以用 `cond/force/day/hour/month/wind` 构造。

## 生产部署（2026-12-31 实测路径；完整手册见 `docs/DEPLOY.md`）

- 服务器 `root@49.234.190.85`，目录 `/opt/cc-our-story`，`docker compose` 项目名 `cc-our-story`，服务 `web` / `frontend` / `gateway`（宿主机 80 端口对外，8080 不对外），数据卷 `cc-our-story_ourstory_data`（**永不删除**）。
- **先备份**：`bash /root/cc-our-story-tools/server_backup.sh`（核对输出 `INTEGRITY=ok`）。
- 发布：本地提交并推送到 `fork`（`wxj-1019/cc-our-story`，`origin` 只有读权限）→ 服务器
  `git clone --depth 1 --branch main https://github.com/wxj-1019/cc-our-story.git /opt/cc-our-story-next`
  → 复制 `/opt/cc-our-story/.env` → `docker compose build` → 在 `/opt/cc-our-story` `docker compose down` → 旧目录改名为 `/opt/cc-our-story-previous`、新目录改名为 `/opt/cc-our-story` → `docker compose up -d`。
- 回滚：换回 `/opt/cc-our-story-previous` 并 `up -d`。
- 镜像源已在服务器 `.env` 配好：`NODE_IMAGE=dockerproxy.net/library/node:24-bookworm-slim`、`NPM_REGISTRY=https://registry.npmmirror.com`、`NGINX_IMAGE=nginx:alpine`，MCR 直连。
- 线上验证清单：`/`、`/login`、`/moments`、`/anniversaries`、`/healthz` 200；`/api/v1/weather` 200（杭州/昆明）；CSS/DOM 指纹（如 `weather-stratus`、`home-weather-slot`）；真实浏览器 0 console error。
- **凭据不入库、不入文档、不写入本文件**；SSH 密码只在部署时会话内使用。

## 注意

- 不要提交 `.zcode/`（代理工作区）。
- 站点名「心与君」，标识「信珺」采用「山水相依」朱文印（原创内联矢量，不依赖字体）：`frontend/src/components/layout/brand-seal.tsx` 和 `brand-mark.ts`；标签页与应用图标在 `frontend/public/assets/icons/` 和 `frontend/src/app/favicon.ico`，后端 `src/OurStory.Web/wwwroot` 留有同款副本。改印面要同时改组件和 `frontend/scripts/brand/`，再跑 `npm run brand:icons` 重生成图标（说明见该目录 README）。仓库目录、compose 项目名、数据卷、服务器目录和 `OurStory.*` 命名空间**不随站名改**。
- 网关按路径分流：`frontend/public/` 下新增顶层目录时，必须在 `docker/nginx/gateway.conf.template` 里把该前缀分给 Next（`deployment.test.ts` 会校验），否则线上请求落到后端变成 404——本地开发没有网关，发现不了。
- 线上数据改动（设置、纪念日、账号）走 SQLite 前必须先跑备份；设置表有内存缓存，改完 `docker compose restart web`。
- 账号密码重置用官方维护命令：`docker compose exec -T web dotnet OurStory.Web.dll --reset-password <用户名>`。
- 登录相关文案统一用「密码」，不用「口令」（2026-12-31 全站改名，历史文档除外）。
- 「心有灵犀」已于 2027-01-01 整体下线（代码已删，迁移 `RemoveAffinity` 删表）。网关 `NEXT_ROUTES` 里的 `/affinity` 要保留：Next 用它把旧地址重定向到首页，删掉这条旧链接就会落到后端变 404。
- 塔罗占卜（`/tarot`）的牌面是可替换资源位：图片放 `frontend/src/features/tarot/cards/`（命名、尺寸见该目录 `README.md`），放图后在 `frontend/` 跑 `npm run tarot:cards` 重写 `card-art.generated.ts`；没放图的牌用程序画的占位牌面。现在 78 张牌面是博客项目 `my-awesome-blog` AI 插画的裁切版（2027-01-01，`scripts/tarot/crop-blog-deck.py`）；牌面图由站长自己设计或替换，代理不要自绘牌面。模型解读没单独配置时沿用花信小结的配置（后台 `/admin/tarot`）。
- 保持视觉一致、相册的独特性与全站天气氛围；无障碍（对比度、键盘、减少动态、无 JS）是硬约束。
- 首页停靠天气卡的几何在 `globals.css` 末尾「首页天气卡停靠」一段（≥80rem，右缘对齐内容列、宽度固定 20.5rem，改数值先在隔离沙箱量一遍 1280 / 1440 / 1920）；Open-Meteo 署名的 44px 命中区与深色提亮在 `.weather-source`。
- 顶栏与页头（2027-01-01 UI/UX 第二轮）：宽屏顶栏（≥1280）的栏目只放文字、不带图标（`site-shell.tsx`，图标留给抽屉和底栏），导航条约 660px；再加栏目前先在隔离沙箱量 1280 下的宽度，放不下再考虑收进「更多」。`PageHeader` 的 `children` / `actions` 在 ≥40rem 时与左对齐的标题并排（`globals.css` 里 `.page-header-left` 的两列网格），居中页头则并成一行；原生 `<select>` 的下拉箭头是全局统一画的（`select:not([multiple]):not([size])`），组件里不要再画。
- `.gitignore` 的 `publish/` 是给 .NET 发布输出用的；后台「发布心愿」页的源码目录恰好同名，靠 `!frontend/src/app/admin/shop/publish/` 放行——这个页面曾因此从未入库、线上 404。新增与生成物同名的源码目录（`publish/`、`release/`、`dist/` 等）时，先确认 `git status` 能看见它。
- 动效约定（2027-01-02 动效一轮，样式在 `globals.css` 末尾「微交互细节」）：时长 / 缓动用 `@theme` 里的令牌——`--ease-standard` 给按压、悬停这类跟着手指的变化，`--ease-out-soft` 给进场落位，`--ease-out-expo` 给图片放大这类要滑到位的；`transition-*` 工具类默认 200ms 标准缓动。运动一律写在 `prefers-reduced-motion: no-preference` 里（落影、环境影这类纯颜色变化除外）。Tailwind v4 的缩放 / 位移是独立的 `scale` / `translate` 属性，自己写过渡清单时要带上它们，否则按压和抬升是硬切。可点卡片（带 `shadow-card-*` 的链接）的抬升与环境影走全局规则和 `--surface-lift`（天气表面规则把它接在卡片阴影的最后），别再写 `hover:shadow-card-*`——会被天气规则盖掉。软导航落位（`.page-enter`，`site-shell.tsx` 在路径变化时加）只动 transform，不要给内容加不透明度：不透明度小于 1 的祖先会让玻璃卡片的 `backdrop-filter` 失效一瞬。主题切换用 View Transition（`theme-toggle.tsx`），`<details>` 靠 `::details-content` 过渡，照片浮现靠 `Cover` 上的 `data-cover` 状态（服务端渲染不带这个属性）。
- 同一仓库可能有另一个会话在并行迭代（例如天气轮次直接改 `globals.css`）：提交前看 `git status`，只提交自己的改动，不要带上别人未提交的文件；需要改同一个文件时等对方提交，或者先把改动放到别的文件里。
- 同一个文件里双方都有未提交的改动、又必须现在提交时，只提交自己的那部分：`git diff -U0 -- <文件>` 挑出自己的 hunk 后 `git apply --cached --unidiff-zero`（补丁末尾要留换行），或用 `git hash-object -w --path=<文件> <临时文件>` + `git update-index --cacheinfo` 把「HEAD + 自己的改动」直接写进索引；`docs/TODO.md` 这类带速览块的文件，速览要按提交的那一版 TODO 生成（`scripts/check-docs.mjs` 只依赖 Node 内置模块，可以在临时目录里跑 `--write`，把 `frontend/AGENTS.md`、`docs/` 一起拷过去否则链接检查不过），提交后用 `git archive HEAD` 导出的副本跑一遍 `node scripts/check-docs.mjs`，确认提交本身自洽。2027-01-01 的 UI/UX 第二轮就是这样做完四个提交的。
