# ❤️ 心与君 · 情侣空间

> 本仓库是 [keeleycenc/cc-our-story](https://github.com/keeleycenc/cc-our-story)（MIT）的个人定制版：线上站点名「心与君」，标识「信珺」。下文的产品说明、截图和部署步骤沿用上游。

<p align="center">
  <strong>把两个人的心动、回忆和约定，写进属于自己的小宇宙</strong>
</p>

<p align="center">
  <a href="https://github.com/keeleycenc/cc-our-story/actions/workflows/ci.yml"><img alt="CI" src="https://github.com/keeleycenc/cc-our-story/actions/workflows/ci.yml/badge.svg"></a>
  <a href="https://github.com/keeleycenc/cc-our-story/releases/latest"><img alt="Latest release" src="https://img.shields.io/github/v/release/keeleycenc/cc-our-story?display_name=tag&sort=semver"></a>
  <a href="LICENSE"><img alt="MIT License" src="https://img.shields.io/github/license/keeleycenc/cc-our-story"></a>
  <img alt=".NET 10" src="https://img.shields.io/badge/.NET-10-512BD4?logo=dotnet">
  <img alt="Docker" src="https://img.shields.io/badge/Docker-ready-2496ED?logo=docker&logoColor=white">
</p>

<p align="center">
  <a href="https://keeleycenc.com"><strong>在线体验</strong></a> ·
  <a href="#-本地部署">快速开始</a>
  <a href="https://github.com/keeleycenc/cc-our-story/releases/latest">下载最新版</a> ·
  <a href="https://github.com/keeleycenc/cc-our-story/issues">反馈建议</a>
</p>

[![CC Our Story 首页：深色与浅色主题预览](screenshot.png)](https://keeleycenc.com)

基于 ASP.NET Core Razor Pages、Entity Framework Core 和 SQLite，支持最低1 核 2G 的轻量服务器上 Docker 一键部署

## ✨ 功能

- 首页：展示彼此的信息、相伴时间、最近留下的回忆，以及默认城市或主动授权后的附近天气氛围
- 心动：男女主记录「想你」，路过的访客送上祝福
- 点点滴滴：用图片和文字，按时间轴收藏相恋中的每个瞬间
- 全文搜索：按关键词搜索点点滴滴和纪念日，多关键词取交集，命中片段高亮，权限规则与列表一致
- 年度回顾：按年统计记录、照片、字数、留言和心动，提供月份分布、心情排行与最常被翻开的一条，可打印或保存为 PDF
- 独立照片墙：把记录封面和正文图片按时间收进 `/album`，遵循上锁与草稿可见性，支持分页和原图查看
- 纪念日：记住每一个特别的日子，不错过下一次重逢
- 留言：登录用户和访客都能写下想说的话，也可以彼此回复
- 心意商城：把想为彼此做的事挂成心愿，用心意兑换、由对方履约确认
- 塔罗占卜：带着一个问题洗牌、亲手点牌、翻牌；78 张全牌的固定牌义，加上后台写好的模型解读，每次占卜都存档可回看（`/tarot`，只对两位成员开放）
- Web Push / Email 通知：两条渠道可独立开启或同时使用，TA 的每一刻更新都不会错过
- LLM 氛围组：基于大语言模型的虚拟氛围组功能
- 内容保护：重要的记录可以上锁，私密的纪念日只留给彼此
- 整站私密：打开一个开关，没登录的人只能看到登录页，图片地址也要登录才能看
- 个人记录模式：可隐藏心动、花信如期、心意商城和氛围组，保留记录与回看，随时可恢复
- 数据导出与备份：内容可导出为通用 Markdown 和 JSON，完整备份可打成 ZIP，也支持命令行定时备份
- 后台：写记录、管纪念日和留言、传图片、改站点设置与账号密码等
- 深浅色：默认跟随系统，也可以手动固定喜欢的配色
- 图片懒加载：封面和正文图片用 WebP 派生资源，结合骨架屏和懒加载
- iPhone 图片：HEIC / HEIF 会在上传前尝试用浏览器转成 JPG；无法解码时会提示先导出 JPG，实际兼容性取决于浏览器和系统
- 图片查看器：Lightbox 跟手滑动与渐进加载，压缩图先显，原图解码无感替换
- 附件存储：默认存在本地，配好参数即可切换到阿里云 OSS
- 内联图标：使用 [Lucide](https://lucide.dev) 图标子集，不依赖任何 CDN
- 花信如期：私密资产，记录女友经期，提供周期参考、每日状态补充与模型小结

## 🧩 权限模型

只有三种身份：

| 身份 | 有账号 | 能做什么                             |
| ---- | ------ | ------------------------------------ |
| 男主 | ✅     | 后台全部功能，看得到草稿和上锁的记录 |
| 女主 | ✅     | 后台全部功能，看得到草稿和上锁的记录 |
| 访客 | ❌     | 已发布的内容、留言、点爱心送祝福等   |

数据库里永远只有两行用户。访客没有账号，靠一串指纹（IP + UA + 站点密钥的哈希）区分，不存原始 IP

## 🔒️ 整站私密模式

站点默认是半公开的：没登录的访客能看到没上锁的内容，`/media/...` 和 `/uploads/...` 下的图片地址也不校验登录。只想两个人自己看，就到「后台 → 站点设置 → 整站私密」打开「整站仅情侣可见」，保存后立即生效，不用重启

打开之后：

- 没登录的人访问任何页面都会跳到登录页，登录后回到原来要去的页面；页面里的取数请求和 `/api/...` 接口收到 401 和一句提示
- `/uploads/...`（原图）和 `/media/...`（缩略图、正文配图）同样要登录才能看
- 照常对外开放的只有登录页、退出登录、健康检查 `/healthz`、错误页和站点自己的样式脚本（`/assets/`、`favicon.ico`、`manifest.webmanifest`、`sw.js`），少了它们登录页打不开
- 两位成员登录后一切照旧，登录、浏览、上传都不受影响

几点要知道：

- 开关存在设置表里（`site.membersOnly`），全新部署默认是关的，行为和原来完全一样；两位成员谁都能改
- Service Worker（`sw.js`）只用来收通知，不缓存页面和图片，访客的设备上不会留下内容
- 它挡的是「没有登录票据就进不来」，不是加密。已经登录过的手机和电脑上，浏览器自己的缓存和「返回」键还能翻到看过的页面，公用设备上用完记得退出登录
- 用阿里云 OSS 且存储桶是公共读的时候，图片的最终地址在 OSS 上，不经过站点，这个开关管不到。想彻底不外泄，把存储桶设成私有读，或者用本地存储
- 站点前面如果挂了会缓存图片的 CDN 或反向代理，要让它不要缓存 `/uploads` 和 `/media`，否则成员看过的图片可能被缓存后发给别人

## 👤 个人记录模式

如果暂时不是情侣使用，到「后台 → 站点设置 → 个人记录模式」打开「隐藏情侣互动内容」。开启后：

- 隐藏首页双人头像、相恋天数、心动和情侣互动区块，改为简洁的个人记录入口。
- 前台和后台的「花信如期」「心意商城」「氛围组」入口，以及对应的页面地址和 API 都隐藏。
- 年度回顾不再显示「心动次数」和「在一起天数」。
- 点点滴滴、纪念日、全文搜索、那年今日、独立照片墙、年度回顾、导出备份继续可用；塔罗占卜也保留，只隐藏情侣牌阵「心与君」。

已有记录和设置都不会删除，关闭这个开关即可恢复。默认关闭，保持原来的双人空间行为。

## 🌦️ 全站天气与氛围

Next.js 前台、登录页和后台共享同一片天气背景与界面光色。双人模式可到「后台 → 站点设置 → 天气与氛围」分别填写男生城市、女生城市；首页用双方姓名/城市切换同一张天气卡，当前城市、附近天气与全站背景同步变化。个人模式仍只填写默认城市。旧配置只有 `DefaultCity` 时双方暂时回退到它，升级不会丢城市。天气默认关闭且不预填城市，不会猜测站点使用者的位置。

天气状态由根级 Provider 统一持有，全站只有一个固定场景：Next 软导航、查询参数和前进后退不会重置城市或重复创建定时器。正文、留言、编辑器和后台表单使用稳定纸面；系统减少动态效果、页面进入后台、弹层打开和打印都有对应的静态、暂停或隐藏规则。

- 双方城市由 .NET 服务端并发调用 Open-Meteo，无需浏览器定位权限；天气卡保留 Open-Meteo 来源链接，使用时需遵守其许可与调用额度。
- 附近天气只在访客点击「使用附近天气」后申请权限，生产环境需要 HTTPS。浏览器先把坐标保留到约 10 公里级的一位小数，再POST到本站；服务端会再次粗化，第三方只收到粗化坐标。
- 精确坐标不写入数据库、日志、缓存键或页面响应；附近结果显示为「附近」，不做反向地理编码。定位拒绝、超时或第三方故障都保留默认天气和当前页面内容。
- 天气在服务端缓存 15 分钟，失败时最多回退到 6 小时内的缓存并明确标记；单次上游调用约 5 秒超时，失败后有 30 秒退避，附近接口另有按访客地址的限流。浏览器与 Service Worker 不缓存天气响应。
- 晴、云、雨、雪、雾和雷暴使用克制的 CSS/Motion 景深场景；天气与昼夜切换整帧交叉淡化，雨雪有远近层次，雷暴不做频闪。系统设置「减少动态效果」时显示对应天气的静态剪影，不运行循环粒子。
- 无 JavaScript 时仍能看到服务端天气背景、首页双方城市静态摘要、当前天气文字和来源链接，城市切换及定位按钮会隐藏。旧 Razor 回退页不额外复制这套功能。

访客地址与协议只接受 `Site:TrustedProxyNetworks` 中受信代理传来的 `X-Forwarded-For` / `X-Forwarded-Proto`，默认信任回环、`10/8`、`172.16/12` 和 `192.168/16`，不再信任任意来源。公网 TLS 代理必须把自己的出口 IP 加进去，例如 `203.0.113.7/32`；该列表是整组替换，修改后需重启：

```json
{
  "Site": {
    "TrustedProxyNetworks": [
      "127.0.0.0/8",
      "::1/128",
      "10.0.0.0/8",
      "172.16.0.0/12",
      "192.168.0.0/16",
      "203.0.113.7/32"
    ]
  }
}
```

最外层代理还要覆盖客户端伪造的 `X-Forwarded-For` 和 `X-Forwarded-Proto`，不能把用户提交的这些头原样传给站点；`.NET` 后端端口不要直接暴露到公网。没有正确配置公网代理时，站点会安全地忽略转发头，但多个访客可能共享代理地址的限流分区。

### Docker 配置入口（容器部署）

- **存在哪里、怎么生效**：天气配置保存在数据卷 `ourstory_data` 里的 `/data/ourstory.json` 的 `Weather` 节点（如 `Enabled`、`DefaultCity`、`BoyCity`、`GirlCity`），不读取 `Weather__*` 环境变量——在 `.env` 或 Compose 里写 `Weather__Enabled=true` 之类不会生效。
- **优先在后台保存**：Next 的天气表单在「站点设置 → 天气与氛围」（路径 `/admin/settings`），保存后立即写入配置并生效，不用重启容器。也可以直接编辑数据卷中的 `/data/ourstory.json` 的 `Weather` 节点，但手工改文件后要执行 `docker compose restart web` 才会重新读取。
- **各迁移阶段怎么用 Next 天气设置页**：
  - **G2、G3、G4**：G2/G3 的 `NEXT_ROUTES` 已显式包含 `/admin/settings`，G4 的 `/admin` 已覆盖它，可直接用 Next 站点设置页保存天气。
  - **G1**：默认不含任何 `/admin` 后台路由，保留原有安全边界；如需使用 Next 天气设置页，在 G1 的 `NEXT_ROUTES` 末尾显式追加 `|/admin/settings`（接在原值后面，不要另起一行覆盖前半段）。
  - **G0 / 未设置 `NEXT_ROUTES`**：页面全部走旧版，天气配置仍读写同一个 `/data/ourstory.json` 的 `Weather` 节点，可手工改文件后重启 `web`。

  改完 `.env` 里的 `NEXT_ROUTES` 后，用 `docker compose up -d --force-recreate gateway` 强制重建网关（`restart` 不会应用新的环境变量；下文「迁移到 Next.js 的前端」章节原有的 `docker compose up -d --force-recreate --wait gateway` 也继续可用）：

  ```bash
  docker compose up -d --force-recreate gateway
  ```

- **上游服务地址保持官方默认**：实时天气服务 `ForecastBaseUrl` 默认是 `https://api.open-meteo.com`，城市搜索 `GeocodingBaseUrl` 默认是 `https://geocoding-api.open-meteo.com`，官方 URL 默认即可。**只有省略（不写）或从 `ourstory.json` 中删除这两个 JSON 键时才会保留官方默认值**；不要写空字符串（`""`）或 `null`，二者都会覆盖默认地址并导致天气请求报错、失败（空字符串拼出的请求地址无效，`null` 也无法作为字符串地址使用）。这两个键仅供服务端配置与隔离测试使用，生产环境不要改成测试假服务地址或本机回环地址。

## 💾 数据导出与备份

「后台 → 导出备份」提供两种 ZIP 下载，作用不一样：

- **内容导出**：每条点点滴滴一个 Markdown 文件，包含标题、日期、心情、地点、状态和原始正文；引用的本地图片一并复制，链接改为相对路径。另有 `anniversaries.md`、`comments.json`、`tarot.json`（占卜的问题、牌阵、牌面与解读）、`site.json` 和格式说明。内容导出不含密钥、密码、留言邮箱和访客指纹，适合阅读或迁移到其它软件。
- **完整备份**：站点运行中使用 SQLite 在线备份接口生成的一致性数据库，加上 `uploads/` 原始图片、`keys/` 数据保护密钥和 `ourstory.json` 配置，适合原样恢复。缩略图缓存不包含在内，恢复后会重新生成。**备份里有密码哈希和密钥，必须妥善保管。**

服务器上也可以直接执行维护命令，执行完就退出，不启动站点：

```bash
# 本地开发
dotnet run --project src/OurStory.Web -- --export ./exports/latest
dotnet run --project src/OurStory.Web -- --backup ./backups/ourstory.zip

# 容器部署
docker compose exec web dotnet OurStory.Web.dll --export /data/exports/latest
docker compose exec web dotnet OurStory.Web.dll --backup /data/backups/ourstory-$(date +%F).zip
```

把 `--backup` 写进服务器的定时任务即可自动备份，并定期把备份复制到另一台机器。

手动恢复完整备份：

1. 停止站点，把当前数据目录改名留作第二份保险。
2. 新建空的数据目录，把 ZIP 中的 `ourstory.db`、`ourstory.json`、`keys/` 和 `uploads/` 解压到里面。
3. 启动站点，确认记录、图片和两个账号的登录状态都正常。
4. 验证无误之前不要删除改名后的旧数据目录。

## 📥 微信官方导出照片导入

`frontend/scripts/wechat-import.mjs` 把**微信官方导出的原图**补入点点滴滴，并让图片进入照片墙。工具需要 Node.js 24 和本机可用的 Playwright 浏览器通道（默认 Edge）。它不读取或破解微信数据库，只处理你另行导出的目录；源文件始终只读，也不直接复制进 `uploads` 或写 SQLite。

```bash
cd frontend

# 1. 只读扫描：真实解码、格式校验、SHA-256 去重和分组预览
npm run wechat:import -- scan --dir "D:\A_project\wechat-export"

# 2. 仍然只是 dry-run：预览前 3 张会如何分组
npm run wechat:import -- import --dir "D:\A_project\wechat-export" --limit 3

# 3. smoke：正常登录，逐张上传前 3 张并创建草稿
npm run wechat:import -- import --dir "D:\A_project\wechat-export" --limit 3 --publish-draft

# 4. 确认草稿后全量续跑；同一命令再执行一次不应新增重复对象或记录
npm run wechat:import -- import --dir "D:\A_project\wechat-export" --publish-draft
```

- `--publish-draft` 的意思是**实际写入草稿，不是公开发布**。创建和续跑都显式保持 `status: "draft"`、`allowComment: false`，不会触发发布通知或 AI 评论。已发布或后来开启评论的组会被跳过，不会被工具擅自改回草稿。
- 只有实际导入才需要管理员登录。登录名和密码在执行时交互输入，不接受命令行凭据参数，也不会写入清单。默认连接 `http://127.0.0.1:5080`，复用正在运行的本地后端。
- 支持可真实解码的 JPG/JPEG/PNG/GIF/WebP/AVIF；扩展名与内容不符、视频、缩略图、空文件和加密 `.dat` 不会进入上传。HEIC/HEIF 只在本机浏览器原生支持解码时转换为独立临时 JPG，否则明确列入失败报告；官方导出时优先选择 JPG。
- 日期使用导入日期（默认中国时区当天），可用 `--moment-date YYYY-MM-DD` 指定；不会把文件修改时间冒充拍摄时间。默认按第一级导出目录分组，每组最多 50 张，可用 `--group` 覆盖组名、`--limit N` 限制本次候选数量。
- 清单默认在仓库外的 `.tmp/wechat-import/local.json`，包含文件哈希、URL、分组和 Moment 关联，不包含登录凭据。原子写入与单实例锁用于断点续跑；本地还会只读索引现有 `uploads`，远端则通过媒体列表和实际下载字节的 SHA-256 对账。上传超时或 5xx 后不会直接盲目重传。
- 扫描或导入结束会清理 HEIC 临时文件。线上与本地清单分开；生产实际导入还必须先验证完整备份、建立 SSH 隧道，使用回环 `--base-url` 并传 `--confirm-production-backup`。工具不接受生产公网地址。

## 📂 目录结构

```bash
CC.OurStory/
├─ .github/workflows/          # CI 与打包发布
├─ docker/
│  ├─ Dockerfile               # 后端运行镜像
│  ├─ frontend.Dockerfile      # Next 前端运行镜像
│  └─ nginx/                   # 同源网关：按路径把请求分给前端或后端
├─ frontend/                   # Next.js 前端（迁移中）
│  ├─ src/app/                 # 页面
│  ├─ src/components/          # 基础组件与布局
│  └─ e2e/                     # Playwright 端到端测试及其隔离沙箱的启动脚本
├─ src/                        # 源代码
│  ├─ OurStory.Core/           # 领域模型、设置契约、通用工具（不依赖任何框架）
│  ├─ OurStory.Data/           # EF Core + SQLite：DbContext、映射、迁移
│  ├─ OurStory.Services/       # 业务服务
│  └─ OurStory.Web/            # ASP.NET Core 站点
│     ├─ Pages/                # 前台页面
│     ├─ Areas/Admin/Pages/    # 后台
│     ├─ Api/V1/               # 供 Next 前端使用的 JSON 接口
│     ├─ Infrastructure/       # 图标、令牌、访客指纹、通知投递等
│     └─ wwwroot/              # 样式脚本、manifest 与 Service Worker
├─ tests/OurStory.Tests/       # 单元测试
├─ compose.yaml                # 一键起站配置文件
├─ Directory.Build.props       # 全解决方案共用的属性与包版本
├─ global.json                 # 锁定的 SDK 大版本
└─ OurStory.sln
```

分层是单向的：`Web → Services → Data → Core`。`frontend` 不直接连数据库，所有数据都通过 `Web` 的 `/api/v1` 接口取得。

## 🧪 本地部署

### 需要什么

- [.NET SDK 10](https://dotnet.microsoft.com/download)（`dotnet --version` 应当是 10.x）
- 想用 Docker 的话，装个 Docker Desktop 就够了

### 方式一：dotnet watch（开发时用这个）

```powershell
# 改 `.cshtml`、`.cs`、`wwwroot` 下的样式脚本都会立刻生效，不用停掉重开，浏览器还会自己刷新
dotnet watch --project src/OurStory.Web
```

打开 <http://localhost:5080>。移动端需要访问的话需加 `--lan` 开启局域网监听：

```powershell
# 日志会打印内网地址。可指定端口：--lan 8080。Docker 不受此开关影响
dotnet watch --project src/OurStory.Web --lan
```

第一次启动会自动建库，并创建 `boy` / `girl` 两个账号。**密码是随机生成的，只在启动日志里出现这一次**

```text
warn: OurStory.Web.Infrastructure[0]已创建 Boy 账号：登录名 boy，初始密码 xxxxxxxxxxxxxx —— 这串密码只在这里出现一次，登录后请到后台改掉
```

然后到 <http://localhost:5080/login> 登录，后台在 <http://localhost:5080/admin>

### 演示数据（只在开发环境）

空站点看起来什么都没有。想在本地先看到有内容的页面，可以在数据目录的 `ourstory.json` 里打开演示数据，然后以开发环境（`Development`）启动：

```json
{ "Site": { "DemoSeed": true } }
```

启动时会往**空库**里写一组内容：8 篇点点滴滴（封面和配图是程序现画的，其中一篇上了锁、一篇是草稿、两篇落在往年的今天）、3 个纪念日、3 件心愿，并把站点名换成「阿明和小予」。几点要知道：

- 只在开发环境生效，生产环境配了也不写；
- 库里只要已经有记录就什么都不做，站点名改过的话也不动站点设置；
- 上了锁的那篇密码是 `demo-lock`，只适合在本地和测试里用。

### 方式二：Docker 一键起站

```powershell
Copy-Item .env.example .env
docker compose up -d --build
```

打开 <http://localhost:8080>。两个账号的初始密码是随机生成的，从日志查看：

```bash
docker compose logs web
```

### 迁移到 Next.js 的前端（进行中）

前台正在逐步迁到 `frontend/` 下的 Next.js＋Tailwind，后端和数据库不动。迁移期间新旧两套前端并存，哪些地址走新前端由网关决定。

本地开发要同时跑两个进程：后端照上面的方式启动（`http://localhost:5080`），前端另开一个终端：

```powershell
cd frontend
npm install
npm run dev     # http://localhost:3000，/api、/media、/uploads 会转发给 5080 的后端
```

检查与测试：

```bash
cd frontend
npm run lint          # ESLint
npm run typecheck     # tsc --noEmit
npm test              # Vitest 单元测试
npm run format        # Prettier
npm run build         # 生产构建（standalone）
npm run test:e2e      # Playwright 端到端测试
```

端到端测试**不需要先手动启动任何服务**，也不会碰本机站点和真实数据：它会在 `frontend/.e2e/` 下另建隔离环境（独立的数据库、附件、密钥和编译产物），自己把后端和前端拉起来，跑完再收掉。第一次运行要完整编译一遍后端，会慢一些。Playwright 还会在 `127.0.0.1:6190` 自动管理无状态的假 Open-Meteo 服务，晴雨雪与故障场景只由测试坐标决定，完整回归不访问真实天气服务。

手动启动沙箱、需要在浏览器里看天气时，另开一个终端运行 `node e2e/fake-weather.mjs`；它只用于隔离测试，不要指向真实数据目录。

默认有 `couple`、`writer`、`personal` 三套环境，端口分别是 5180/3100、5182/3102、5181/3101。`couple` 只读，`writer` 跑会写数据的用例，`personal` 只跑文件名以 `.personal.spec.ts` 结尾的测试。

> Windows 上如果本机同时开着 `npm run dev`（3000），要在**隔离副本**里跑 e2e：本机的 `next dev` 锁着 `frontend/.next`，副本还需要自己真实的 `node_modules`。完整步骤见 [`docs/DEPLOY.md`](docs/DEPLOY.md) 第 6 节。

- **自动跑 E2E**：直接执行 `npm run test:e2e`，不需要手动先启动任何服务。`playwright.config.ts` 的 `webServer` 会自动托管假天气服务以及 `node e2e/start-backend.mjs <profile>`、`node e2e/start-frontend.mjs <profile>`（按所选 `--project` 决定是否加起 writer / personal），测试结束后统一回收。
- **手动在浏览器里看沙箱**：使用已入库的 `e2e/start-backend.mjs` 和 `e2e/start-frontend.mjs`（都在 `frontend/` 目录下运行），**分终端前台启动**——每条 `node` 服务命令占一个终端，要停止就到对应终端按 `Ctrl+C`（脚本会跟随子进程一起退出）。注意只有 `couple` 的 `start-frontend.mjs` 会执行 `npm run build` 生成 `.next/standalone` 产物；`writer`、`personal`（以及下面的 `rehearsal`）都复用 `couple` 的产物，并会**等 `couple` 前端已经可以访问后**才监听端口，所以必须先起好 `couple`：

```bash
# 以下每条 node 服务命令分别在独立终端运行（都在 frontend/ 目录下）：

# 1. 先启动 couple：后端（终端 1）与前端（终端 2，负责构建并启动 standalone 服务）
node e2e/start-backend.mjs couple
node e2e/start-frontend.mjs couple

# 2. 确认 couple 前端已可访问后，按需启动 writer / personal（各用独立终端）
node e2e/start-backend.mjs writer
node e2e/start-frontend.mjs writer
node e2e/start-backend.mjs personal
node e2e/start-frontend.mjs personal
```

三个后端的数据目录互相独立，普通 profile 每次启动会重置自己的沙箱数据；后端编译产物共用 `.e2e/artifacts`，启动脚本内自带编译文件锁，不会互相写冲突。改了前端源码后，重启 `couple` 前端让它重新 `npm run build`，再重启 `writer` / `personal` 前端即可用上新产物。

另有一套 `rehearsal`（5183/3103）保留复制来的数据，可用于测试公开源、数据副本和完整备份恢复；它是 `resetData: false`，启动脚本不会清空它的副本，但目录里必须已有准备好的 `ourstory.db`，且同样依赖 `couple` 前端产物。恢复演练只在 `.e2e/` 里操作，不能拿本机真实数据做。以下假设第 1 步的 `couple` 后端与前端两个终端保持运行（`check.mjs` 会同时访问 `3100` 的 `couple` 与 `3103` 的 `rehearsal`）：

```bash
# 1. 另开一个终端，从 couple 数据目录在线备份准备一致性副本
python -I e2e/rehearsal/prepare.py .e2e/data .e2e/data-rehearsal

# 2. 各开一个终端启动 rehearsal 后端与前端（前端带上要验证的自定义公开源）
node e2e/start-backend.mjs rehearsal
NEXT_PUBLIC_SITE_ORIGIN=https://love.example.test node e2e/start-frontend.mjs rehearsal

# 3. 再开一个终端检查登录/图片/公开源与写入隔离，并下载完整 ZIP 到 .e2e/rehearsal-backup.zip
node e2e/rehearsal/check.mjs

# 4. 在 rehearsal 的前、后端两个终端按 Ctrl+C 停掉它们（couple 两个终端保持运行），再解压 ZIP 到新目录
python -I e2e/rehearsal/restore.py .e2e/rehearsal-backup.zip .e2e/data-rehearsal

# 5. 在 rehearsal 的两个原终端分别重跑后端与前端（同第 2 步），再执行恢复后检查
node e2e/start-backend.mjs rehearsal
NEXT_PUBLIC_SITE_ORIGIN=https://love.example.test node e2e/start-frontend.mjs rehearsal
node e2e/rehearsal/check.mjs --restored
```

`cookie.mjs --save` 和 `cookie.mjs` 还可以在恢复环境重启前后验证登录 Cookie 是否继续有效。所有 ZIP、数据库副本和 Cookie 文件都只留在被忽略的 `.e2e/` 下。

没装 Playwright 自带的 Chromium、又不想再下载一份时，可以让它复用系统里已装的浏览器：

```bash
PLAYWRIGHT_CHANNEL=msedge npm run test:e2e    # 或 chrome
```

容器部署时，在 `.env` 里设置 `NEXT_ROUTES`（一段正则）决定哪些地址走新前端，不设时页面全部走旧版。`NEXT_PUBLIC_SITE_ORIGIN` 同时设成真实的公开 HTTPS 源，供 canonical、robots.txt 和 sitemap.xml 使用。

G0 是回退基线（新前端出问题时退回这里），首次迁移按 G1–G4 四步推进，每步验证通过后再进下一步：

```dotenv
# G0：回退基线，页面全部走旧 Razor（robots.txt 和 sitemap.xml 仍由 Next 提供）
NEXT_ROUTES=

# G1：登录、公开阅读与 SEO
NEXT_ROUTES=/|/login|/moments|/album|/search|/review|/anniversaries|/robots\.txt|/sitemap\.xml

# G2：再接管记录、图片、纪念日和留言后台（含站点/天气设置）
NEXT_ROUTES=/|/login|/moments|/album|/search|/review|/anniversaries|/robots\.txt|/sitemap\.xml|/admin/moments|/admin/media|/admin/anniversaries|/admin/comments|/admin/settings

# G3：再接管情侣模块及其后台（含站点/天气设置）
NEXT_ROUTES=/|/login|/moments|/album|/search|/review|/anniversaries|/robots\.txt|/sitemap\.xml|/admin/moments|/admin/media|/admin/anniversaries|/admin/comments|/admin/settings|/affinity|/cycles|/shop|/admin/affinity|/admin/cycles|/admin/shop|/admin/atmosphere

# G4：全部已迁移页面（含其余后台）
NEXT_ROUTES=/|/login|/moments|/album|/search|/review|/anniversaries|/robots\.txt|/sitemap\.xml|/affinity|/cycles|/shop|/tarot|/admin
```

其中 `/admin/settings` 是 Next 的「站点设置」页（内含「天气与氛围」表单）：G2/G3 已显式包含，G4 由 `/admin` 覆盖；G1 保持只接管公开页与登录页的安全边界，不默认切走任何后台地址。

已经在跑的站点升级到带「塔罗占卜」的版本时，服务器 `.env` 里的 `NEXT_ROUTES` 还是旧的 G4（没有 `/tarot`），要手动在末尾追加 `|/tarot` 再重建网关，否则 `/tarot`、`/tarot/readings/{id}` 会落到后端变成 404：

```bash
# 在 /opt/cc-our-story/.env 的 NEXT_ROUTES 末尾追加 |/tarot，然后
docker compose up -d --force-recreate gateway
```

网关按路径前缀分流：以后在 `frontend/public/` 下新增顶层目录，或新增 Next 页面前缀，同样要补进 `NEXT_ROUTES`（`frontend/src/lib/deployment.test.ts` 会校验示例值）。

每次改完**重建**网关配置，而不是只重启进程：

```bash
docker compose up -d --force-recreate --wait gateway
```

新前端出了问题，恢复上一组写好的 `NEXT_ROUTES` 再执行同一条命令；系统性故障就恢复 G0。回滚只改路由，不需要回滚数据库。`/logout`、`/error/*`、API、媒体、健康检查和共享静态资源仍由后端负责。

### 🃏 塔罗牌面资源

「塔罗占卜」的牌面图片放在 `frontend/src/features/tarot/cards/`，**可以随时只放几张**：没有放图的牌显示内置的占位牌面（纸色底 + 牌名 + 罗马数字）。现在 78 张牌面都已就位：取自博客项目 `my-awesome-blog` 的 AI 生成塔罗插画，用 `frontend/scripts/tarot/crop-blog-deck.py` 裁掉金框和底部标题条、只留插画（原图里烙进去的少量文字/残字裁不掉）；要换成自己设计的牌面，按同一命名替换文件即可。规范详见该目录的 `README.md`，要点：

- 文件名就是牌的 key（与后端牌库 `src/OurStory.Services/Tarot/Models/TarotCardData.cs` 一致）：牌背 `back.webp`（可选，没有就用页面画的朱印牌背）；大阿卡纳 `major-00.webp` … `major-21.webp`；小牌 `<wands|cups|swords|pentacles>-<ace|02…10|page|knight|queen|king>.webp`。格式 `webp`（推荐）/ `png` / `jpg` / `avif` / `svg`。
- 建议 420×720 px（7:12），按**正位朝上**画；逆位、圆角、纸边、细线和文字标签都由页面画，图里不用留。
- 放好图后在 `frontend/` 下运行 `npm run tarot:cards`，它会重写 `src/features/tarot/card-art.generated.ts`（列出哪些牌有图）；图片和这个生成文件一起提交。

模型解读走站点已有的 OpenAI Responses 通道：没单独配置时自动沿用「花信如期」小结的模型配置，可在「后台 → 塔罗占卜」（`/admin/tarot`）单独配置并试写一次。解读由后台任务在抽牌后约一分钟内写入，页面请求本身不调用模型；每人每天最多 20 次占卜（超出要等明天）、10 次模型解读（超出后仍可抽牌，只给固定牌义）。

## 🚀 远端部署

完整的操作手册（先备份 → 部署 → 核对、回滚、线上核对清单、e2e 隔离副本怎么跑、磁盘清理）见 [`docs/DEPLOY.md`](docs/DEPLOY.md)。下面是概要。

### 方式一：Docker（推荐）

把仓库拉到服务器上，照着 [Docker 一键起站](#方式二docker-一键起站) 做一遍就行。数据在名为 `ourstory_data` 的卷里

### 方式二：把发布包拖到目录下

在本机打包：

```powershell
dotnet publish src/OurStory.Web -c Release -o dist
```

服务器上装了 .NET 10 运行时的话，把 `dist/` 整个传上去，然后：

```bash
dotnet OurStory.Web.dll
```

服务器上什么都没装，就打一个自带运行时的包（不需要目标机装任何东西）：

```powershell
dotnet publish src/OurStory.Web -c Release -r linux-x64 --self-contained true -o dist
```

传上去之后 `chmod +x OurStory.Web && ./OurStory.Web` 即可。[Releases](../../releases) 里两种包都有现成的

> 这种方式跑的是后端和旧版页面，**不包含 Next 前端**（它需要 Node.js 运行环境和单独的产物）。想用新前端，目前请走上面的 Docker 方式。

站点默认监听 5000 端口，想换用 `ASPNETCORE_HTTP_PORTS=8080`。长期跑建议交给 systemd：

```ini
# /etc/systemd/system/ourstory.service
[Unit]
Description=CC Our Story
After=network.target

[Service]
WorkingDirectory=/srv/ourstory
ExecStart=/srv/ourstory/OurStory.Web
Restart=always
RestartSec=5
User=www-data
Environment=ASPNETCORE_HTTP_PORTS=8080

[Install]
WantedBy=multi-user.target
```

`WorkingDirectory` 一定要写：`App_Data` 是相对当前工作目录解析的，不写的话 systemd 会用 `/`，数据库就跑到根目录去了。不想操心这个就加一行 `Environment=OURSTORY_DATA_DIR=/srv/ourstory-data`，写绝对路径

### 升级

**Docker 的话不用管文件**，重新构建镜像就行，数据在卷里不受影响：

```bash
git pull
docker compose up -d --build
```

**发布包的话就是解压覆盖**，但顺序不能乱 —— 必须先停进程：

```bash
systemctl stop ourstory
cp -a /srv/ourstory/App_Data /srv/backup/App_Data-$(date +%F)   # 备份
unzip -o CCOurStory-v1.0.1-linux-x64.zip -d /srv/ourstory
chmod +x /srv/ourstory/OurStory.Web                             # 自带运行时的包才需要
systemctl start ourstory
```

### 放在 Nginx 后面

```nginx
server {
    listen 80;
    server_name our.example.com;

    location / {
        proxy_pass         http://127.0.0.1:8080;
        proxy_http_version 1.1;
        proxy_set_header   Host              $host;
        proxy_set_header   X-Real-IP         $remote_addr;
        proxy_set_header   X-Forwarded-For   $proxy_add_x_forwarded_for;
        proxy_set_header   X-Forwarded-Proto $scheme;
        proxy_set_header   Upgrade           $http_upgrade;
        proxy_set_header   Connection        keep-alive;
    }
}
```

`X-Forwarded-For` 一定要转发：访客指纹靠它区分不同的人，缺了这个头，所有访客会被算成同一个。外层 TLS 代理和站点网关组成的两级链路已显式支持；不要把后端端口直接暴露给公网，转发头只能来自受控代理链。

## 🔔 通知

本站支持浏览器标准 Web Push 与 SMTP Email 两条通知渠道。两条渠道彼此独立，任一渠道暂时不可用都不会阻止另一条继续投递

**前提**：站点必须使用 HTTPS（本地调试 `http://localhost` 亦可）。反代请配好证书，否则浏览器不会授予通知权限

### Web Push 开通步骤

**需要双方各自操作一遍：**

1. **iOS 强制（Android 和 PC 端跳过此步）**：iPhone/iPad 需先用 Safari 打开站点，点击「分享 → 添加到主屏幕」，之后从主屏幕图标进入
2. 进入「后台 → 通知」，点击「开启通知」，浏览器弹出权限框时选择「允许」
3. 勾选需要接收的通知项，保存

每台设备（手机、平板、电脑）需单独开通，已开通设备统一列出，可随时移除

### Email 开通步骤

1. 站点管理员进入「后台 → 站点设置 → 邮件通知」，填写 SMTP Host、端口、加密方式、账号、密码或授权码、发件地址及站点公开地址并启用服务
2. 双方各自进入「后台 → 通知」，填写自己的接收邮箱，可先发送测试邮件确认投递
3. 在接收渠道中勾选 Email；Topic 偏好会同时作用于 Email 与 Web Push

SMTP 发送基于 MailKit，支持不加密、STARTTLS 与 SSL/TLS，可用于 QQ 邮箱、163、Gmail、Outlook 或自建 SMTP

### 注意事项

- **VAPID 密钥**（站点在浏览器端的身份标识）首次启动自动生成，保存在数据目录的 `ourstory.json` 中。**请勿修改**，否则所有已授权设备将集体失效
- 若配置文件为只读挂载，启动日志会提示通知功能不可用
- 同一浏览器只存一份推送订阅。多账号切换登录时，订阅归属**最后点开启**的账号，另一账号设备列表会清空——属浏览器限制，非站点问题。通知页会标明当前归属。多人需各自收通知请用不同浏览器
- 订阅保留在浏览器中，清空服务端设备记录不会自动退订。如页面提示「服务端已无对应记录」，点击开启重新登记即可，无需手动撤销浏览器权限
- **Chrome 首次读取通知状态可能很慢**（要连 Google 的推送服务，网络不通时能卡一两分钟），Edge 走 Windows 通知服务则很快

## 🫂 氛围组

- 发布「点点滴滴」后，它们会隔几分钟到几小时偶尔留下一两句，也可以回复评论，让情侣空间更有生活气息
- 只要兼容 **OpenAI Responses 协议**就能接入：官方、第三方服务或自建网关都可以，不绑定具体厂商

### 添加角色

进入「后台 → 氛围组 → 添加角色」：

| 配置项           | 说明                             |
| ---------------- | -------------------------------- |
| 名字、头像、人设 | 定义角色是谁、什么性格           |
| 服务地址         | 例如 `https://api.openai.com/v1` |
| 模型、API Key    | 配置实际使用的模型服务           |
| 会看图           | 支持时会结合动态图片一起理解     |
| 概率与延迟       | 控制留言、回复概率和随机等待时间 |

可以添加多个角色，每个角色使用不同的模型、服务和人设

### 注意

- 草稿不会发送给模型，上锁内容默认也不会发送
- 图片分析失败或模型不支持图片时，会自动降级为纯文本
- 每个角色不会在同一条记录下反复开新留言，避免刷屏
- 模型超时、限流或调用失败不会影响正常发布和留言
- 延迟任务丢失时，后台巡检会尝试补回近期遗漏的互动

## ❓ 忘记密码

站点没有「找回密码」的页面 —— 只有两个人用，加邮件找回不值当，而且多一个对外入口就多一处能被打的地方。重置放在命令行上：能敲到这条命令的人，本来就已经能读到数据库文件了

先看看有哪些账号：

```bash
# 本地
dotnet run --project src/OurStory.Web -- --list-accounts

# 容器
docker compose exec web dotnet OurStory.Web.dll --list-accounts

# 服务器
cd /srv/ourstory && ./OurStory.Web --list-accounts
```

重置成一串随机密码（打印出来，只出现这一次）：

```bash
# 本地
dotnet run --project src/OurStory.Web -- --reset-password boy

# 容器
docker compose exec web dotnet OurStory.Web.dll --reset-password boy

# 服务器
cd /srv/ourstory && ./OurStory.Web --reset-password boy
```

想自己指定就再带一个参数（至少 8 位）：`--new-password '新密码'`。维护命令执行完就退出，**不会**启动站点、不会占端口。`--help` 能看到全部

## 🗄️ 数据库

用 EF Core 迁移，启动时自动执行。改了实体之后生成新迁移：

```bash
dotnet tool restore
dotnet dotnet-ef migrations add 迁移名 --project src/OurStory.Data
```

## 😃 git commit emoji

| emoji | emoji代码                     | commit 说明                        |
| ----- | ----------------------------- | ---------------------------------- |
| 🎉    | `:tada:`                      | 初次提交                           |
| ✨    | `:sparkles:`                  | 新功能                             |
| ⚡️    | `:zap:`                       | 性能改善                           |
| 🐛    | `:bug:`                       | 修复 Bug                           |
| 🚑️    | `:ambulance:`                 | 紧急修复 Bug                       |
| 🎨    | `:art:`                       | 改进代码结构/代码格式              |
| 🚚    | `:truck:`                     | 移动或重命名文件、目录、命名空间等 |
| 💄    | `:lipstick:`                  | 更新 UI 和样式文件                 |
| 🔥    | `:fire:`                      | 移除代码或文件                     |
| 📝    | `:memo:`                      | 撰写文档                           |
| 🚀    | `:rocket:`                    | 部署功能                           |
| ✅    | `:white_check_mark:`          | 添加或更新测试                     |
| 🔒️    | `:lock:`                      | 更新安全相关代码                   |
| ⬆️    | `:arrow_up:`                  | 升级依赖                           |
| ⬇️    | `:arrow_down:`                | 降级依赖                           |
| 🔀    | `:twisted_rightwards_arrows:` | 合并分支                           |
| ⏪️    | `:rewind:`                    | 回退到上一个版本                   |
| 🔧    | `:wrench:`                    | 修改配置文件                       |
| 🗑️    | `:wastebasket:`               | 删除不再需要的代码或文件           |
| ✏️    | `:pencil2:`                   | 修正拼写或语法错误                 |
| ♻️    | `:recycle:`                   | 重构代码                           |
| 💩    | `:poop:`                      | 改进的(屎)坏(山)代码               |
| 👻    | `:ghost:`                     | 添加或更新 GIF                     |
| 👷    | `:construction_worker:`       | 添加或更新 CI 构建系统             |
| 🥚    | `:egg:`                       | 添加或更新彩蛋                     |
| 🏗️    | `:building_construction:`     | 进行体系结构更改/重大重构          |
| 💡    | `:bulb:`                      | 在源代码中添加或更新注释           |

## 🗂️ 迭代待办与已完成记录

项目的迭代清单与完成记录分两份文档维护，并同步记录在本文件的协作说明 `AGENTS.md` 中：

- [`docs/TODO.md`](docs/TODO.md)：**未完成**的待办，带编号（如 `UX-01`、`SEC-01`）、优先级、证据、建议与工作量；
- [`docs/DONE.md`](docs/DONE.md)：**已完成**记录，只增不删（日期 · 编号 · 提交/部署 · 验证方式）；
- [`AGENTS.md`](AGENTS.md)：给代码代理的协作说明（迭代流程、当前待办速览、开发/测试/部署命令）。

**流程**：完成一项后，从 `docs/TODO.md` 删除该条目，并在 `docs/DONE.md` 追加一行记录；速览由 `node scripts/check-docs.mjs --write` 从 `docs/TODO.md` 生成（勿手改），提交前运行 `node scripts/check-docs.mjs` 校验，CI 也会执行同一检查。

**当前 P1 待办速览**（由 `scripts/check-docs.mjs` 从 `docs/TODO.md` 生成，勿手改）：

<!-- TODO-SUMMARY:START -->
<!-- 本块由 scripts/check-docs.mjs 从 docs/TODO.md 生成，勿手改；更新 TODO 后运行 node scripts/check-docs.mjs --write -->
- `SEC-02` 生日日期对外公开，生日做密码可以被一次猜中
- `OPS-01` 生产未配置 HTTPS
- `OPS-02` 生产备份是手动的

共 5 项未完成（P0 / P1 3 项在列），完整清单见 [`docs/TODO.md`](docs/TODO.md)，已完成记录见 [`docs/DONE.md`](docs/DONE.md)，协作流程见 [`AGENTS.md`](AGENTS.md)。
<!-- TODO-SUMMARY:END -->

## 📄 许可证

项目代码使用 [MIT License](LICENSE)
