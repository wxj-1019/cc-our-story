# cc-our-story → Next.js＋Tailwind 渐进式重构计划

> 2026-12-24 获用户批准。保留 .NET API；Next.js 重做前台和后台。无 JavaScript 仍可阅读，写操作允许依赖 JavaScript。

## 目标与边界

- Next.js 16.5.x、React 19.3.x、Tailwind CSS 4.3.x，以 lockfile 锁定。
- 保留 Core、Data、Services、SQLite、uploads、Data Protection 密钥、7 个后台任务、Push、SMTP、LLM、备份和命令行。
- 不改现有 URL，不迁移数据库，不更换登录密钥，不重写业务规则。
- 旧 Razor 页面在对应模块验收前保留，可按路由回滚。
- 页面与照片由 RSC/SSR 输出；Next 不直接访问 SQLite。

## 运行架构

```text
浏览器
  ├─ 页面与静态资源 ───────→ Next.js standalone
  ├─ /api/v1/* ─────────────→ .NET API
  ├─ /media/*、/uploads/* ──→ .NET 鉴权与图片服务
  └─ /healthz ─────────────→ .NET

Next.js RSC ── 内部 HTTP＋透传 Cookie ──→ .NET 服务层
```

开发环境用 Next rewrites 保持同源；生产由 nginx 分流。Next 与 .NET 必须同源，避免 CORS 和 SameSite Cookie 问题。

## 目录

```text
frontend/
  src/app/                  # App Router 页面、layout、error/loading、proxy
  src/components/ui/        # shadcn/ui 与基础组件
  src/components/layout/    # 导航、页脚、后台壳
  src/features/             # auth/home/moments/media/anniversaries/...
  src/lib/                  # apiFetch、auth、CSRF、表单、媒体
  src/styles/globals.css    # Tailwind v4 @theme 与设计令牌
  e2e/                      # Playwright
src/OurStory.Web/Api/V1/    # 薄 JSON API
tests/OurStory.Tests/Api/   # API、鉴权、防伪与契约测试
docker/nginx/               # 同源网关配置
```

## 不可回退的约束

1. 可见性继续由 `MomentViewer`、服务层和 `SitePrivacy` 决定，不能在浏览器过滤全量数据。
2. RSC 取数透传 Cookie，使用 `cache: 'no-store'` 和动态渲染；QueryClient 按请求创建，禁止跨用户共享缓存。
3. 私密页面、API、原图、派生图、备份不进入公共缓存；私人图片不使用默认 Next 图片优化器。
4. `/api/v1/me` 只返回安全引导数据和 CSRF token，不返回口令、记录密码、邮箱、访客指纹、LLM/OSS/SMTP/VAPID 私钥或配置原文。
5. 新 API 密钥字段只写并返回 `HasXxx`，旧 Razor 行为不在迁移中改变。
6. 花信保留 `requestKey` 幂等和二次确认；商城保留数据库事务；农历继续由 `ChineseLunarCalendar` 计算。
7. 正文继续由 Markdig 渲染，API 返回 `ArticleMedia` 改写后的 HTML，Next 不引入第二套 Markdown 解析器。
8. `sw.js` 留在根路径，只处理 Push，不增加页面/图片 fetch 缓存；通知 URL 不变。
9. 记录浏览改为正文显示后的显式调用；每日来访奖励改为服务端去重的显式调用。
10. 无 JavaScript 可阅读；写操作显示 noscript 提示。

## .NET v1 API

### 基础

- `GET /api/v1/me`：身份、角色、公开设置、MembersOnly、PersonalMode、站点今天、CSRF。
- `POST /api/v1/auth/login|logout`：保留现有 Cookie、持久化和安全回跳，响应改为 JSON。
- 小驼峰、统一分页、`{ok,message,errors}`、401/403/404/422。
- `X-CSRF-Token`；心动继续使用专用限时令牌；记录解锁增加尝试限流。
- 浏览器写操作用的防伪令牌由浏览器自己向 `/api/v1/me` 要（`src/lib/client-api.ts`）。服务端渲染时嵌进页面的那一个配的是「Next 替访客取数」那次请求里的 Cookie，浏览器用不了。
- OpenAPI 构建时生成，`openapi-typescript` 生成前端类型，CI 检查漂移。
- SitePrivacy 只放行安全 bootstrap 和登录入口；PersonalMode 同时覆盖新旧隐藏路径。

### 领域

- 首页聚合、记录列表/详情/前后篇、解锁、留言、浏览。
- 相册、搜索、那年今日、年度回顾。
- 纪念日时间轴、即将到来、公历/农历月历。
- 心有灵犀、花信、商城、氛围组、通知及全部后台 CRUD。
- 图片上传、Markdown 预览、媒体引用检查和删除。
- 设置、账号、通知测试、内容导出和完整备份。

## 模块拆分

| 模块 | 主要组件 | 迁移重点 |
|---|---|---|
| 全局壳与鉴权 | SiteLayout、AdminLayout、响应式导航、登录、错误页 | 44px 触控、焦点、主题三态、404/403/500 |
| 首页 | PersonalHero、HomeHero、FeatureGrid、RecentMoments、OnThisDay、HeartbeatButton | 个人/双人/访客；心动乐观计数、批量补发、上限与回滚 |
| 点点滴滴 | MomentTimeline、MomentCard、ArticleBody、UnlockDialog、Comments | 草稿/上锁/已解锁；失败保留输入；真实浏览 |
| 照片与上传 | MasonryAlbum、PhotoLightbox、MediaPicker、UploadQueue | 比例、拖放、逐张进度、HEIC、引用检查 |
| 纪念日 | AnniversaryTimeline、UpcomingList、LunarCalendar、后台编辑 | 服务端农历、闰月级联、加载重试 |
| 搜索与回看 | SearchForm、SearchHit、ReviewStats、ReviewMonths | 服务端搜索、CSS 图表、打印 |
| 心有灵犀 | DailyQuestion、AnswerForm、AffinityHistory | 未答/等待/揭晓；封存题不可改 |
| 花信 | CycleDashboard、CycleCalendar、RecordDialog、InsightCard | 幂等、二次确认、症状互斥、敏感内容 |
| 心意商城 | WishGrid、WarehouseList、PublishDialog、PresetPicker | 访客/余额/终态；预设不覆盖；发布不可改删 |
| 通知 | PushSettings、DeviceList、EmailSettings | 同步点击权限、iOS、超时、账号切换、测试邮件 |
| 后台核心 | 数据驱动侧栏、表格、RHF＋Zod、统一确认框 | 设置/账号/评论/氛围组/备份；脏表单保护 |
| PWA 与系统 | sw.js、manifest、图标、metadata | 根作用域、无缓存、通知 URL、noindex |

移除未开放的首页“留言信箱”占位卡，留言仍保留在记录详情。

## 开源组件

| 用途 | 选型 | 边界 |
|---|---|---|
| 基础组件 | shadcn/ui＋Base UI，MIT | 复制源码并映射现有变量；统一 Dialog、Drawer、Dropdown、Tabs、Select、Switch、Skeleton |
| Toast | Sonner，MIT | 成功/失败/离线/限流 |
| 动效 | Motion，MIT | 心动、弹层、数字和少量布局；普通过渡用 CSS |
| 动效参考 | Motion Primitives、Magic UI、Animata，MIT | 挑选少量模式并保留许可记录 |
| 深色模式 | next-themes，MIT | data-theme、storageKey=cc-color-mode，前后台三态 |
| 客户端状态 | TanStack Query，MIT | 必要的 RSC 水合，不做全站客户端取数 |
| 后台表单 | React Hook Form＋Zod，MIT | 脏状态、提交、服务端字段错误、失败不丢内容 |
| 上传选择 | react-dropzone，MIT | 多选与校验；上传仍走现有接口和 XHR 进度 |
| 图片查看器 | yet-another-react-lightbox，MIT | Zoom、Captions、Counter、触摸、键盘、预载与内存释放 |
| 图标 | lucide-react | 替换 Sprite，保留通知图标 URL |

不引入 Vaul（声明停止维护）、cmdk、Recharts、第二套 HeroUI/Radix、前端 Markdown 渲染库。React Bits 因 MIT＋Commons Clause 不作为复制来源；Aceternity 因官方仓库/许可无法核实而排除。

## UI/UX 方向

- 保留粉紫品牌、衬线标题和深浅色，统一断点、间距、圆角与状态。
- 重做响应式导航，所有图标链接有可读名称，触控目标约 44×44px。
- 照片优先，减少装饰性玻璃和重复大标题；相册保留原始比例。
- 年度图表继续用 CSS；打印使用 Tailwind print 变体和分页规则。
- 所有弹层有焦点陷阱与焦点返回；支持 reduced-motion。
- 修复心动上限写死、相伴计时浏览器时区、留言失败丢内容、后台失败图标、个人模式统计/manifest 残留。

## 实施阶段

### 阶段 0：基线（已完成）

- [x] 建立 `local/next-migration` 分支，原提交 `1854a9a` 可回滚。
- [x] 完整备份：`D:\A_project\cc-ourstory-tools\migration-baseline\ourstory-before-next.zip`（含敏感数据，不入库）。
- [x] 迁移前 .NET 测试：616 通过，0 失败。
- [ ] 保存旧站桌面/手机/深浅色/打印截图基线。

### 阶段 1：API 与契约基础

- [x] `/api/v1/me`、登录登出、CSRF、结构化错误（`{ok,message,errors}`，统一 `Cache-Control: no-store`）。
- [x] OpenAPI 文档与 TypeScript 类型生成：开发环境导出 `/openapi/v1.json`，`npm run gen:api` 裁出 `/api/v1` 并生成 `frontend/src/lib/api-schema.d.ts`（`api-types.ts` 只是别名，不手写字段）。改了响应形状要重新生成。
- [x] 首页聚合、记录列表/详情/前后篇、解锁、留言、每日来访和浏览接口，响应类型收在 `ApiV1Contracts`。媒体接口仍走旧的 `MapMediaEndpoints`，尚未并入 v1。
- [x] 匿名/成员、错误口令、解锁 Cookie、CSRF、按访客＋记录的解锁限流、上锁记录不返回留言、缓存头测试。
- [x] 旧 Razor 保持可用，既有 616 项测试不回退。
- [x] `/api/v1/home` 只返回首页用得到的字段（`ApiV1Contracts.Home`），不再把整个 `SiteSettings` 给匿名访客；个人模式下名字、头像、情话、相恋天数统一清空。
- [x] 每日来访改成显式的 `POST /api/v1/visit`，中间件不再对 `/api/v1` 发奖（否则 Next 的预取和取数会虚增）。

### 阶段 2：Next 工程与全局壳

- [x] 初始化 frontend：严格 TypeScript、ESLint、Tailwind v4、shadcn/ui（Base UI 基座）、Prettier、Vitest 与 Playwright。
- [x] 服务端取数 `apiFetch`（透传 Cookie、`no-store`、结构化错误）、每请求 QueryClient、noscript 回退导航。
- [x] `proxy.ts`：把当前地址通过请求头交给服务端组件；`/api`、`/media`、`/uploads`、`/healthz` 在**运行时**按 `BACKEND_ORIGIN` 转发（2026-12-25 修正：原来写在 `next.config.ts` 的 rewrites 里，目标地址在构建时就定死了，镜像只构建一次、运行时才拿到后端地址，转发却指着默认值）。整站私密的权威校验在 `(site)/layout.tsx`，渲染前就把匿名访客送去登录。
- [x] 前台布局：响应式导航（宽屏常驻、窄屏左侧抽屉）、三态配色、页脚、跳到正文。
- [ ] 后台布局、确认框；Toast 已挂载但还没有调用方。
- [x] 站点侧统一的错误页和未找到页（`error.tsx`、`not-found.tsx`、`global-error.tsx`）。
- [x] **阅读型页面不放 `loading.tsx`**：流式骨架先输出、正文靠内联脚本换上去，禁用 JavaScript 时会永远停在骨架上（端到端测试抓到后已移除）。加载反馈只在本来就依赖脚本的写操作页面里用。
- [x] standalone Dockerfile、同源网关、compose 三服务、CI。Dockerfile 的构建阶段和 compose 的 `build.args` 要给 `BACKEND_ORIGIN`（兜底转发的目标地址在构建时定死）。
      **本机没有 Docker，镜像构建和网关配置没有在本地验证过**，要等推送后 CI 第一次构建（`docker` job 会把整套服务起来并验证切换）。

### 开发与测试用的演示内容（2026-12-25）

- `DemoSeeder`：开发环境＋配置里打开 `Site:DemoSeed`＋库里没有任何记录，三个条件同时满足才写入——8 篇点点滴滴（封面和配图是 ImageSharp 现画的，一篇上锁 `letter-to-future`（口令 `demo-lock`）、一篇草稿、两篇落在往年的今天）、3 个纪念日、3 件心愿，并把出厂设置的站点名换成「阿明和小予」。生产环境配了也不写；站点名改过的不动设置。
- 端到端测试有两套沙箱（`e2e/sandbox.mjs`）：双人模式 5180/3100，个人模式 5181/3101。个人模式那套先用空库启动一次把演示内容写好，再改库里的站点模式后正式启动。`*.personal.spec.ts` 只在个人模式的项目里跑。

阶段 2 验收（2026-12-24，Playwright＋系统 Edge，生产构建的 standalone 服务）：

- 单元测试 42 项、端到端 65 项全部通过；7 项为设计内跳过（桌面宽度下没有抽屉、触屏项目里没有常驻导航）。
- 端到端跑在隔离沙箱里：后端 5180、前端 3100，数据、密钥和编译产物都在 `frontend/.e2e/` 下，碰不到本机站点和真实数据。
- 真实浏览器验收抓出并修掉的问题：
  1. Tailwind 指令从未被编译：`next.config.ts` 里没有 loader 规则，也没有 PostCSS 配置。改用 `@tailwindcss/postcss`。
  2. 配色值不对接：后端是 `auto/light/dark`，next-themes 只认 `system/light/dark`，「跟随系统」永远落到浅色。
  3. 主题按钮水合不匹配：访客带着已存配色打开时，按钮状态永远停在服务端渲染的「跟随系统」。
  4. `usePathname()` 返回 null 时导航整页崩溃。
  5. 用 Base UI 的 Button 渲染链接会给 `<a>` 加上 `role="button"`，读屏念成按钮。改成只借用按钮样式类。
  6. 手写的 CSS 没有放进 `@layer`，压过了 Tailwind 的工具类，`xl:hidden` 失效。
  7. 浅色主题下导航文字对比度 3.85:1、选中项 3.86:1，不达 4.5:1；站点名链接的可读名称与可见文字不一致；窄屏禁用 JavaScript 时没有登录入口。

### 阶段 3：第一条垂直切片

- [x] 登录/退出：`(auth)/login`，React Hook Form＋Zod，失败不丢输入、焦点回到口令框，登录后按安全的回跳地址回去。
- [x] 首页 `/`：双人 / 个人 / 访客三种形态，接 `/api/v1/home`。相伴计时用服务端给的两个真实时间戳相减，不再按访客所在时区换算；个人模式只渲染一个人的记录，不读任何双人字段。
- [x] 时间轴 `/moments`：按年份分组的时间轴＋分页。宽屏左侧是日期块、右侧是卡片；手机上取消日期栏，日期并进卡片的标签行。
- [x] 记录详情 `/moments/[slug]`：服务端渲染的正文、上一篇/下一篇、上锁时的密码表单；正文配图用 yet-another-react-lightbox（Zoom、Captions、Counter，标签全部中文）。
- [x] 个人模式（首页、列表、详情）；[x] 访客解锁、成员全可见、MembersOnly（单元测试）、直接 URL。
- [x] 匿名访客拿到的 HTML、数据流和接口里都没有上锁和草稿的正文；[x] 无 JS 可阅读（首页、登录页、列表、详情、上锁页）；[x] 两会话身份隔离（登录、解锁、成员与访客）。

首页验收（2026-12-25，Playwright＋系统 Edge，两套沙箱，生产构建的 standalone 服务）：

- .NET 671 项、前端单元测试 99 项、端到端 96 项（89 通过、7 项设计内跳过）全部通过。
- 首页在 320 / 375 / 768 / 1440、深浅色、双人和个人模式下都没有横向溢出，图片全部能加载，axe 没有违规项。
- 这一轮抓出并修掉的问题：
  1. **禁用 JavaScript 时首页一直停在骨架上**：`loading.tsx` 让正文靠内联脚本换上去。阅读型页面已不用它。
  2. **接口和图片的转发目标在构建时就被写死**：`next.config.ts` 的 rewrites 指向默认的 5080，运行时给的 `BACKEND_ORIGIN` 对它不生效。改到 `src/proxy.ts` 按运行时转发；兜底转发用的地址在构建脚本和 Dockerfile 里给对。
  3. **后端缩略图的并发缺陷（旧站就有）**：多个访客同时打开同一张还没生成缩略图的图片时，后到的请求会把「写到一半的文件」当成现成的发出去——Windows 上直接 500，别的系统上可能发出半个文件，还会被浏览器按不可变缓存记住。改成先写临时文件、写完原子换名，并有回归测试。
  4. 手机宽度下英文小标题折成两行、计时数字顶到卡片边；320 宽度下主视觉的栅格被内容撑出视口；个人模式下两张栏目卡片没铺满一行；桌面导航不居中。
  5. 一条已有的 .NET 测试看时辰失败（拿 UTC 的日期去比站点时区的「今天」），改成按站点时区取日期。

点点滴滴验收（2026-12-25，Playwright＋系统 Edge，两套沙箱，生产构建的 standalone 服务）：

- .NET 671 项、前端单元测试 162 项、端到端 146 项（139 通过、7 项设计内跳过）全部通过，整套连跑两遍结果一致。
- 列表、公开记录、上锁记录在 375、768、1440 和深浅色下都没有横向溢出，图片全部能加载，axe 没有违规项；个人模式下列表和详情不出现任何「在一起第几天」。
- 新增 `e2e/auth.spec.ts`（第一次来的访客登录、口令不对、登录状态只在那个会话里）、`e2e/moments.spec.ts`、`e2e/moments.personal.spec.ts`，无脚本用例补了列表、详情和上锁页。
- 这一轮抓出并修掉的问题：
  1. **第一次来的访客，所有写操作都失败**（最严重）。页面里嵌的防伪令牌，配的是「Next 替访客取引导数据」那一次请求里的防伪 Cookie，而那个 Cookie 浏览器收不到，于是登录、解锁、留言一律被判成「页面已过期」，刷新也没用。以前的端到端测试只验证阅读，没有在真实浏览器里提交过表单，所以一直没暴露；是详情页的「记浏览」返回 400 才发现的。修法在 `src/lib/client-api.ts`：写请求发出前，由浏览器自己向后端要一对令牌（`GET /api/v1/me`，经代理转发，Cookie 直接到浏览器），同一页复用；遇到「页面已过期」重新要一对再试一次。引导数据里的 `csrfToken` 留在契约里，但浏览器不再用它。
  2. 试过在服务端渲染时用 `cookies().set()` 把后端种的 Cookie 转交给浏览器——不行。Next 16 只允许在 Server Action 和 Route Handler 里改 Cookie，在服务端组件里调用直接 500。
  3. 翻页器的「首页」「尾页」和页码里的 1、最后一页指向同一个地址，同一个目标出现两次。去掉首尾两个文字链接。
  4. 写在段落里、自己占一行的配图（前后是 `<br>`）没有上下间距：后端只把「整段只有一张图」的包成 figure，这种留在原段落里按行内图排（旧站同样）。用纯 CSS 识别紧挨 `<br>` 的图片，让它按整块图片排，不依赖脚本。
  5. 解锁失败后焦点没回到密码框：提交期间输入框被禁用，禁用着的元素收不到焦点。改成只禁用按钮。
  6. 「已上锁」标签和「已解锁」提示的文字压在浅粉底上对比度只有 4.0:1，小字号不够，换成更深一档的文字色（约 5.3:1）。
  7. 日期块被拉到和卡片一样高；手机上左侧的日期栏把卡片挤得太窄，标签折成两行。
  8. 图片查看器缩放按钮的名字还是英文：标签的键名是带空格的 `"Zoom in"`、`"Zoom out"`，写成 `ZoomIn` 不生效。
  9. 本机整套端到端偶发 7 条失败，全是 `browserType.launch`：20 个逻辑核默认开 10 个并发浏览器，系统提交内存吃紧时个别 Edge 实例起不来。本机并发压到 4（CI 仍按默认）。

### 阶段 4：记录交互与后台编辑

- [x] 心动、每日来访、留言、浏览：心动先加上去、停手后攒着批量上报、卸载时补发，上限和数字都以接口为准；每日来访改成正文显示后显式调用；留言列表服务端渲染，表单依赖脚本并给无脚本提示。
- [x] 后台外壳、记录列表、新建/编辑、Markdown 预览、正文与封面上传（含 HEIC 转 JPEG）、删除确认、草稿找回、离开保护。
- [x] 创建—编辑—上传—预览—发布—解锁—评论—删除闭环；刷新、后退、保存失败、保存时接着写都不丢内容。

阶段 4 验收（2026-12-25，Playwright＋系统 Edge，三套沙箱，生产构建的 standalone 服务）：

- .NET 693 项、前端单元测试 554 项、端到端 222 项（212 通过、10 项设计内跳过）全部通过，整套连跑两遍结果一致。
- 端到端分成两摊、各用一套数据：只读回归仍跑在演示内容从头到尾不变的环境里（阶段 3 的 146 项一条不少）；会新建、修改、删除记录的用例跑在第三套沙箱里，每个用例跑完清掉自己建的记录。混在一套里时，新发布的记录会把只读用例断言的「7 个瞬间」这类数字改掉。
- 后台四个页面（总览、记录列表、新建、编辑）在 1440 / 1024 / 768 / 375、深浅色下 axe 没有违规项、没有横向溢出，触屏下的可点目标都不小于 44px。
- 新增接口：留言 `GET`/`POST /api/v1/moments/{slug}/comments`、每日来访 `POST /api/v1/visit`、后台记录 `GET /api/v1/admin/moments`、`GET`/`POST /api/v1/admin/moments/{id}`、`POST /api/v1/admin/moments`、`POST /api/v1/admin/moments/{id}/delete`、上传 `POST /api/v1/admin/media`、预览 `POST /api/v1/admin/markdown/preview`。心动沿用原来的 `POST /api/heartbeat` 和它的限时令牌。
- 新增 `e2e/heartbeat.spec.ts`、`e2e/comments.spec.ts`、`e2e/admin.spec.ts`。
- 这一轮抓出并修掉的问题：
  1. **访客的心动一点就被拒（403）**。心动令牌按「地址＋浏览器标识」认访客，而 Next 替访客取首页数据时没把这两样带给后端，页面里嵌的令牌属于「Next 服务器」这个访客。`apiFetch` 现在原样转发 `user-agent` 和 `x-forwarded-for`。
  2. 后台保存接口在请求没带状态时默认成「发布」，草稿会被发出去。现在没带就沿用原来的状态。
  3. 心动卸载时补发之后才回来的旧回执不含补发的数，会把页面上的数字盖回去。旧回执不再拿来校准。
  4. 编辑器用了没声明的 `status`，落到了浏览器全局的 `window.status`（一个字符串）上，按钮文字不随「草稿 / 发布」变化。
  5. 后端按栏目拒绝时顶部多出一句「服务暂时没有响应」；不是后端给的错误把浏览器的英文原话显示给人看。现在只信接口给的错误，其余统一成一句人话。
  6. 正文里插入图片后光标落错位置；混选了非图片文件时「只能上传图片」的提醒被上传成功的提示盖掉。
  7. 保存在途时程序触发的第二次提交会真的再发一次请求。提交期间一律拦下。
  8. **保存的那一会儿接着写的内容会丢**：保存成功后表单被重置成提交时的那一版并跳走。现在保存回来时对比表单，没停手就不跳走（编辑的留在这一页，新建的转到刚建那一篇的编辑页），刚写的算未保存，提示再存一次。
  9. **离开时最后不到 0.6 秒打的字可能丢**：草稿是停手 0.6 秒后才存的，离开页面、按后退键时挂着的那一次没存。现在要离开（浏览器开口问之前、人选了「不保存并离开」、页面被收走）和页面卸载时立刻存；改回原样时把旧草稿收走。
  10. 新建成功后跳转没成，再按保存会重复建一篇。现在这一页记住刚建的那一篇，之后的保存都是改它。
  11. 编辑页在 1024–1279 宽时正文栏只有约 370px，两栏布局改到 1280 起；页签组件依赖的 `data-horizontal` / `data-vertical` 变体没定义，工具栏跑到正文左边；用 `<fieldset>` 当网格容器把状态卡片排歪。
  12. 无障碍：未选中页签的文字对比度 3.65:1；编辑页有两个 `<aside>`；隐藏的「去掉访问密码」复选框没有读屏名称；触屏下列表按钮、页签、「选择图片」、标题框只有 25–40px 高。
  13. **深色模式的访客在慢设备上先看到浅色页面**（整套端到端里偶发的对比度失败查出来的，阶段 2 的「主题无闪烁」在这里才算真正做到）。主题脚本渲染在 `<body>` 里、排在样式表后面，首屏偶尔会抢在它前面画出来；`body` 上的一条 0.3 秒颜色过渡又把切换拖成一段发灰、对比度很低的画面。空闲机器上前后只差几毫秒看不出来，CPU 降速 6 倍时 12 次里有 10 次，最长持续约一秒。修了三层：同样的配色判断提到 `<head>` 里（`themeScript`，和 next-themes 共用存储键、属性和默认值）；去掉 `body` 的过渡（手动切换时库本来就临时禁用过渡，它只在这里起作用）；样式里加一层「脚本还没写、系统是深色」的兜底，深色变量、`dark:` 变体和 `color-scheme` 都覆盖这个状态，关了脚本的深色访客因此也能看到深色。另加 `<meta name="color-scheme">`，样式表下完之前的底色也按站点设置或系统配色。降速重测 15 次，页面一出现就是深色、之后没有任何变化。
  14. 测试本身：写操作用例和只读用例共用一份数据（见上）；按标签找「访问密码」是子串匹配，补了读屏名称之后同时命中密码框和那个复选框；「窄屏」用例在打开编辑页之后才去量列表；留言表单的防重复提交用例靠固定的 40 毫秒延时，机器一忙就不成立。
- 留意：Next 会把它自己的样式表和脚本排在 `<head>` 里用户内容的前面（用 `next/script` 的 `beforeInteractive` 也一样），脚本排不到样式表前面。所以自己明确选了深色、系统却是浅色的访客，理论上仍可能在首屏和脚本之间闪一帧，和修复前一样；「跟随系统」的访客已由样式兜底彻底解决。
- 测试方法上踩到的坑：Playwright 的 `getByLabel` 和按名字找角色都是子串匹配，要精确就加 `{ exact: true }`；`toHaveValue(string)` 是精确比较；视觉隐藏的单选框 `.check()` 点不到，点它外面的文字；文字选择器会跳过 `<noscript>` 里的内容；接口登录要先 `GET /api/v1/me` 拿防伪令牌；「请求还没回来」不能用固定的毫秒数来演，要让假后端一直不答复、由测试放行；无障碍检查落在颜色过渡的中途会报一片对比度不足，检查辅助函数现在会打印量到的颜色和当时的页面状态。

### 阶段 5：发现与回看

- [x] 搜索 `/search`：GET 表单，无 JS 可用；命中的地方高亮；上锁的命中只给标题、心情、地点和一句提示；页面 noindex。
- [x] 照片墙 `/album`：纯 CSS 瀑布流，照片各按自己的长相排（比例夹在 0.6 到 2.2 之间）；年份 / 心情 / 地点筛选无 JS 可用，三个下拉互相约束；点开进查看器。
- [x] 年度回顾 `/review`、`/review/[year]`：数字动效（系统要求减少动态效果时直接显示最终值）、月份柱状图和心情条（纯 CSS）、年份切换、打印样式和打印按钮。
- [x] 纪念日 `/anniversaries`、`/anniversaries/[id]`：时间轴和每年提醒、公历 / 农历月历（翻月、换历法、选月份都写在地址里，无 JS 可用）、详情和前后篇。
- [x] 访客的搜索、照片墙、年度回顾、那年今日、纪念日都不含上锁 / 私密数据；打印 PDF 和 375px 通过。

阶段 5 验收（2026-12-25，Playwright＋系统 Edge，三套沙箱，生产构建的 standalone 服务）：

- .NET 760 项、前端单元测试 646 项、端到端 298 项（287 通过、11 项设计内跳过）全部通过，整套连跑两遍结果一致。
- 新增接口：照片墙 `GET /api/v1/album`、搜索 `GET /api/v1/search`、年度回顾 `GET /api/v1/review`、纪念日 `GET /api/v1/anniversaries`、`GET /api/v1/anniversaries/{id}`；照片墙的缩略图走 `GET /media/thumb/…`（新的一档规格：限宽 720、不裁切，墙上才排得开各种长相）。
- 后端把两块计算从旧页面里挪了出来，Razor 页面和新接口共用同一份：`AnniversaryCalendar`（月历怎么排格子）和 `AnniversaryLists`（时间轴和每年提醒怎么排、怎么分批）。地址里的整数参数（页码、年份、月份）一律按字符串接、在 `ApiV1Params` 里转。
- 新增 `e2e/search.spec.ts`、`e2e/album.spec.ts`、`e2e/review.spec.ts`、`e2e/anniversaries.spec.ts`、`e2e/discover.personal.spec.ts`；无脚本用例补了这五个页面；`e2e/admin.spec.ts` 补了混合长宽比的照片墙和那年今日的上锁记录。
- 这一轮抓出并修掉的问题：
  1. **地址里带了不是数字的页码，接口回的是一段异常文字**。页码按 `int` 绑定，`?page=abc` 在绑定时就是 400 加一段异常文字，而不是约定好的结构化错误。四个列表接口（点点滴滴、照片墙、搜索、后台记录）改成按字符串接、自己转：读不出来、0、负数都当第 1 页；顺手给页码设了上限 100000——服务里按「(页码 − 1) × 每页条数」算偏移量，超大页码会溢出成负数。
  2. **站内跳转以后下拉停在旧值**。年份、月份、心情这些下拉是不受控的，`defaultValue` 只在挂载时生效；点「下一个月」这类站内链接时表单没有重新挂载，下拉还停在旧的月份，这时只改年份点「查看」会落回旧月份。现在地址变了就重新挂载。
  3. **查看器里照片的说明出两遍**。没有替代文字的照片，查看器拿说明去顶标题，同一句出现两次。
  4. `/anniversaries/0` 显示的是 1 号那一天：编号解析把 0 当成「没给」回退到 1。现在 0 和乱写一样是 404。
  5. `/review/0000` 显示的是今年：年份 0 被当成「没给年份」。
  6. **月份标签在窄卡片里放不下**（抓了两次）。第一次是手机和 A4 纸上「10 月」被切掉，改成按卡片宽窄决定写不写「月」字。第二次是第一回定的阈值太小：桌面两栏里卡片的内容区正好 426px，「10 月」宽 27px、格子只有 26px，端到端量文字宽度时查出来的（`mobile-chromium` 下是通过的，桌面才溢出）。实测 320 到 1920 各个宽度和 A4 以后定成 512px。
  7. 「下一次日子」把只发生一次、还没到的日子漏了，现在算进去；它没有「第几天」。
  8. 时间轴超过十条时的「再看 N 个」套了好几层折叠，改成只套一层。
  9. 数字动效数到一半时，最终值变了、或者系统开始要求减少动态效果，屏幕上会残留一个半截的中间值。
  10. 旧 Razor 纪念日页的三处（新接口和旧页面共用计算时对照出来的）：月历格子的分类键成了小驼峰（`firstMeeting`），旧页面的脚本和样式按全小写拼类名，对不上；「私密收藏」的条数连访客也给，现在有几条只告诉登录成员；排法和新接口各写一份，现在共用 `AnniversaryLists`。
  11. 搜索高亮太淡（浅粉底上几乎看不出来）；打印出来的页面标题贴着纸边。
  12. 深色月历里不属于本月的格子对比度不够；月历表头只靠 `aria-label` 起名、里面没有文字，无障碍检查判成空表头。
- 测试本身：
  - 端到端里写死了日期和天数（「2026.12.22」「第 2436 天」），演示内容是按「今天」推算的，换个日子跑就错。改成从接口读。
  - C# 测试拿和实现同一个公式算期望值（同义反复），以及对着一条服务已经清空过的命中去断言「接口没有把它清空」。前者改成独立的算法或字面量（农历日期的字面量按「正月初一是哪天」自己推了一遍核对），后者改成只断言接口该负责的部分。
  - 补上的缺口：地址参数怎么读（`ApiV1Params`、`ResolveYear`、闰月标记）、纪念日接口对访客和成员的区别、访客输对密码解锁后照片也上墙、照片墙那一档缩略图不裁切、那年今日里上锁的记录。
- 留意：照片墙每个请求都全量取记录、量尺寸是串行的，几百张以内没问题，再多要在后端加缓存；农历能算范围最边缘的月份在月历上到不了；查看器「加载失败」的监听要等水合后才挂上；没在真手机上测过。
- 开发和测试方法上踩到的坑：
  - 服务端组件不能给客户端组件传函数，点击处理要放进客户端组件里；`<li>` 里再嵌 `<li>` 会让水合前后对不上。
  - 纯 CSS 瀑布流的行高按长宽比算，`Math.ceil` 要留一点容差（`100 / 58` 算出来是 58.00000000000001）。
  - 浏览器默认不印背景色，CSS 图表的柱子要声明 `print-color-adjust: exact`；核对时要用「不印背景」的方式生成 PDF 再渲染出来看（`page.pdf()` 默认就是这样）。
  - 容器查询量的是卡片内容区的宽度，不含内边距；阈值要实测两头，别按算术估。
  - `next-route-announcer` 元素只在客户端水合后才出现，可以当「水合完了」的信号；等数字动效时要先等它。
  - 本机 user-event：`click(el)` 不带选项，修饰键用 `fireEvent.click(el, { ctrlKey: true })`（看返回值有没有被拦），中键走的是 `auxclick`。
  - `(await x.json())` 换行后不能以 `as` 开头（语法错误），写成带类型的变量声明；JSX 注释不能放在开标签的属性之间；C# 测试方法名里不能有标点。
  - 手工起停沙箱：`bash .e2e/sandbox-up.sh couple|writer|personal`（起另两套之前会先把 couple 起好）、`bash .e2e/sandbox-down.sh`；改了 `frontend/src` 要先停再起才会重新构建，Playwright 自己拉起的服务在跑完后会被关掉。

### 阶段 6：情侣专属与剩余后台

- [x] 心有灵犀、花信、商城、氛围组、通知、设置、账号、评论、备份。
- [x] 幂等、二次确认、事务、发布不可改删、设备切换、密钥只写。
- [x] PWA、Push、邮件测试和 manifest。

实现与审查记录（2026-12-26）：

- 心有灵犀、花信、心意商城、氛围组、纪念日后台、图片管理、通知、账号、留言后台、内容导出与完整备份均已接入真实 v1 API；站点设置的 45 个输入也全部迁入。后台 13 个栏目全部就绪，旧 Razor 仍保留用于回退。
- 花信保留 `requestKey` 幂等和结构化二次确认，并修掉同一天开始—结束—再开始时当前状态误取已结束记录的问题；商城继续使用数据库事务、发布者不可自兑和核销终态。
- 通知覆盖当前设备订阅/退订、设备测试与移除、给对方捎话、偏好保存和测试邮件。Push 的写接口与 `pushsubscriptionchange` 都带防伪令牌；跨账号接管必须由用户明确点击开启，自动恢复只能认回当前账号的记录，遇到他人设备会停下，避免重复端点和设备编号。
- 私密配置采用“只写＋HasXxx”：OSS Secret、SMTP 密码、SMTP 用户名、发件邮箱、当前账号通知邮箱和 LLM Key 都不进入浏览器或 RSC。邮箱留空保留原值，测试邮件可以使用服务器已保存的地址；访客留言列表不带邮箱或指纹。
- 设置仍按原顺序先保存数据库、再写配置文件，只有 Boy 能改九项心意/商城规则；普通奖励直接拒绝超出 0–20 的值，避免保存后再被服务层钳成另一个数。
- 个人模式在页面和 API 两层关闭情侣互动（含 `/api/push/send`），纪念日、图片、账号、留言、备份、通知和设置仍可用于个人记录。`/admin/anniversaries` 和 `/admin/media` 不再误回 404。
- PWA 使用根作用域 `sw.js`，只处理 Push，不缓存页面或图片；manifest、三种图标、Apple 元数据、通知点击和订阅换发均已迁移。standalone 测试启动与 Dockerfile 都会复制 `frontend/public`。
- 完整备份和内容导出下载真实 ZIP、`Cache-Control: no-store`；临时文件在成功或中途失败时都会清理，失败路径有半成品删除测试。
- 审查修掉的其他问题：非法/已删除纪念日 ID 的 404、数字枚举绕过校验、已有农历日子不预加载月份、账号与留言时间未按站点时区转换、图片引用错误被模态框挡住、主按钮 hover 与 Toast 对比度不足。
- 视觉检查覆盖 1440 浅色和 375 深色共 20 张页面截图，均无横向溢出；无障碍检查覆盖各新页面。退出中的 Toast 会先关闭再检查稳定页面，避免把动画中的透明度误判成稳定配色。
- 自动化基线：.NET **813/813**、前端单测 **755/755**，TypeScript、ESLint、Prettier 和生产构建通过。整套 Playwright 共 **366** 条，**346 通过、20 个设计内跳过、0 失败，连续两遍全过**。
- 重复运行稳定性也做了专项收尾：答题双方无论是否已答都先打开页面；出题与答题串行；历史记录按备注跨页查找；商城用 `focus` 定位种子心愿、用隔离账本里的 backfill 测试心意准备余额；Toast 用 DOM 点击处理退出动画；派生图等待按真实生成耗时设置。核心浏览器验收覆盖真实 ZIP、留言管理、设置保存恢复、Girl 越权提交、Push 设备接管、manifest、Service Worker 与个人模式直连。
- 尚未在真 iPhone Safari 上验证 HEIC 和主屏幕 Push；没有真实 SMTP/Web Push 网关投递，也没有本地 Docker 构建（本机无 Docker/WSL 损坏）。Six Labors Release 许可仍待解决。旧 Razor 未删除，未做生产切换。

### 阶段 7：加固与切换

- [x] 全量 E2E、可访问性、视觉回归、性能、SEO、缓存与安全测试。
- [x] 测试域名和数据副本演练；准备 nginx 只读页→记录后台→情侣模块→全站四组配置（生产尚未执行切换）。
- [x] 任一组可恢复旧 Razor，路由回退不需要数据库回滚；回退命令使用强制重建，不用 `restart`。
- [ ] 生产逐组切换和最终验收后，再清理旧视图/CSS/JS；当前保留旧 Razor，只迁移关键 PageModel 测试和共享代码。

阶段 7 验收记录（2026-12-27）：

- **安全**：Markdig 禁用原始 HTML，链接重写只放行相对地址、http/https/mailto 等安全协议，危险协议有 11 条实测。原图和派生图统一 `private/no-store`，不再向共享缓存写 `public/immutable`。后端与直连 Next 都补 nosniff、禁嵌入、同源 Referrer、Permissions Policy 和同源优先 CSP，并用响应相等性检查防漂移。两级代理的 `ForwardLimit` 显式设为 2。
- **SEO/性能**：公开页 canonical 去掉筛选和分页参数；上锁记录 noindex；新增 robots.txt 和公开固定栏目 sitemap，个人模式不列商城，MembersOnly 时 robots 全站禁抓且 sitemap 为空。动态 HTML 仍 `private/no-store`，带指纹 Next 静态资源才 immutable；首屏响应、HTML 体积和外部 CDN 有预算回归。
- **部署**：Compose 注入真实 `NEXT_PUBLIC_SITE_ORIGIN`；SEO 文件交给 Next；新旧 Service Worker/manifest/图标保持同一份字节；网关不再被 Next 健康状态挡住旧版回退。共享构建的就绪检查改为真正请求 Next 首页。CI 新增 Chromium 全套 Playwright，Docker 冒烟增加 SEO 与 Service Worker 一致性检查。
- **旧 Razor 解耦**：农历月份选项抽到 `AnniversaryLunarMonths`，旧页面与 v1 API 共用；浏览计数测试改为直接测 `RecordViewAsync` 的重复计数、上锁/404/CSRF；MembersOnly/PersonalMode 的保存和失败不改写有接口级测试；旧 `/admin/anniversaries/edit/{id}` 由 Next 兼容。其余 PageModel 与旧视图尚未删除。
- **真实副本与恢复演练**：用 SQLite 在线备份准备 `data-rehearsal` 副本，在 `https://love.example.test` 公开源下检查登录、内容、图片和写入隔离；写入副本后下载完整 ZIP，停站、改名旧目录、解压恢复、重启，再验证新写内容和图片。恢复环境直接登录正常，保存的 Cookie 在后续重启后仍有效。源环境未被写入，旧目录保留。可重复脚本在 `frontend/e2e/rehearsal/`。
- **最终自动化**：.NET **828/828**、前端单测 **760/760**、Playwright 共 **380** 条，**360 通过、20 个设计内跳过、0 失败，连续两遍全过**。类型、lint、格式、生产构建和 npm 生产依赖审计通过。
- **仍未做**：本机无 Docker/WSL 损坏，未在本地构建容器；未执行生产路由切换；真 iPhone Safari 的 HEIC/主屏幕 Push、真实 SMTP/Web Push 网关仍未测。Six Labors Release 许可和镜像不可变发布仍是上线前门槛。

## 验证门槛

```text
dotnet test OurStory.sln
cd frontend
npm ci
npm run lint
npm run typecheck
npm run test
npm run build
npm run test:e2e
```

- .NET 保留 616 项并新增 API/安全测试；OpenAPI 无漂移；EF 无待生成迁移。
- Vitest＋React Testing Library：表单、权限、上传、心动、错误处理。
- Playwright 使用真实 .NET＋SQLite 测试库：匿名/成员/个人/整站私密、CRUD、解锁、评论、上传、备份、花信幂等和商城事务。
- axe＋人工键盘/中文读屏；视觉快照 375/768/1440、深浅色、reduced-motion、打印。
- 两会话交叉访问、禁用 JS、浏览器返回、API 直连和 Service Worker 检查。
- 真机补齐 iPhone Safari HEIC 和主屏幕 Push；生产必须 HTTPS。
- 发布前解决 Six Labors Release 许可，并完成备份恢复演练。

## 关键复用文件

- `src/OurStory.Web/Program.cs`
- `src/OurStory.Web/Infrastructure/SitePrivacy.cs`
- `src/OurStory.Web/Infrastructure/ArticleMedia.cs`
- `src/OurStory.Web/Infrastructure/DailyVisitReward.cs`
- `src/OurStory.Web/Infrastructure/MomentUnlockStore.cs`
- `src/OurStory.Web/Infrastructure/HeartbeatTokenService.cs`
- `src/OurStory.Services/Moments/Models/MomentViewer.cs`
- `src/OurStory.Core/Time/SiteClock.cs`
- `src/OurStory.Core/Time/ChineseLunarCalendar.cs`
- `docker/Dockerfile`、`compose.yaml`、`.github/workflows/ci.yml`、`release.yml`
