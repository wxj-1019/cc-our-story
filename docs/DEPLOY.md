# 部署运维手册

> 给站长和代理看的线上操作手册：怎么发一版、怎么回滚、怎么核对、怎么跑端到端测试、怎么清磁盘。
> 命令都在仓库根目录或服务器上执行；**凭据不入库、不写进任何文档**，SSH 密码只在部署当时的会话里用。
> 改动线上之前先读一遍 [`AGENTS.md`](../AGENTS.md) 的「生产部署」一节，这里是它的展开版。

## 1. 线上形态一览

| 项 | 值 |
|---|---|
| 地址 | `http://49.234.190.85`（纯 HTTP，HTTPS 见 `OPS-01`） |
| 服务器目录 | `/opt/cc-our-story`（是解压出来的发布包 + `DEPLOYED_COMMIT` 文件，**不是 git 仓库**） |
| Compose 项目名 | `cc-our-story`；服务 `web`（.NET，容器内 8080）/ `frontend`（Next standalone）/ `gateway`（nginx，宿主机 80 对外，8080 不对外） |
| 数据卷 | `cc-our-story_ourstory_data` —— **永不删除** |
| 镜像源（写在服务器 `.env`） | `NODE_IMAGE=dockerproxy.net/library/node:24-bookworm-slim`、`NPM_REGISTRY=https://registry.npmmirror.com`、`NGINX_IMAGE=nginx:alpine`；MCR 直连 |
| 网关分流 | `NEXT_ROUTES` 里列出的路径前缀交给 Next，其余给后端（本地开发没有网关，发现不了漏配） |
| 备份脚本 | `/root/cc-our-story-tools/server_backup.sh`，产物在 `/root/cc-our-story-backups/<时间戳>/` |

`frontend/public/` 下新增顶层目录、或新增 Next 页面前缀时，必须同时更新 `.env` 的 `NEXT_ROUTES`（仓库里 `docker/nginx/gateway.conf.template` 与 `deployment.test.ts` 会校验模板），否则线上请求落到后端变成 404。

## 2. 发布前（本机）

```bash
# 前端（frontend/）
npx vitest run src && npx tsc --noEmit -p tsconfig.json && npx eslint src && npx prettier --check src scripts playwright.config.ts e2e package.json
# 后端（仓库根目录；Windows 上 dotnet watch 锁着输出时用隔离 artifacts 路径）
DOTNET_CLI_HOME=/d/A_project/.dotnet-home NUGET_PACKAGES=/d/A_project/.nuget/packages \
  /d/A_project/.dotnet/dotnet.exe test tests/OurStory.Tests --artifacts-path <临时目录>/ourstory-check/artifacts --nologo
# 文档
node scripts/check-docs.mjs
```

端到端（Playwright）按第 6 节在隔离副本里跑。改了接口契约时先 `OPENAPI_ORIGIN=http://127.0.0.1:5080 npm run gen:api`（在 `frontend/`，后端 5080 在跑），快照 `frontend/openapi/v1.json` 会一起提交。

提交推送到 `fork`（`wxj-1019/cc-our-story`；`origin` 只有读权限），确认 `fork/main` 就是要发的提交。同一仓库可能有另一个会话在并行工作：只提交自己的改动，不要带上别人未提交的文件。

## 3. 标准发布：先备份 → 再部署 → 最后核对

### 3.1 备份（必做）

```bash
ssh root@49.234.190.85 bash /root/cc-our-story-tools/server_backup.sh
# 输出里核对 INTEGRITY=ok，记下备份目录名，写进 docs/DONE.md
```

### 3.2 把新版本放到服务器

两种方式任选：

**A. 本机打包上传**（发的是确切的提交，不依赖服务器访问 GitHub）

```bash
git archive --format=tar.gz --prefix=cc-our-story/ -o cc-our-story-<短sha>.tar.gz <commit>
sha256sum cc-our-story-<短sha>.tar.gz
scp cc-our-story-<短sha>.tar.gz root@49.234.190.85:/tmp/
```

**B. 服务器上拉代码**

```bash
git clone --depth 1 --branch main https://github.com/wxj-1019/cc-our-story.git /opt/cc-our-story-next
```

### 3.3 构建与切换（服务器）

```bash
cd /opt && tar -xzf /tmp/cc-our-story-<短sha>.tar.gz && mv cc-our-story cc-our-story-next   # 方式 A；方式 B 跳过
echo <commit> > /opt/cc-our-story-next/DEPLOYED_COMMIT
cp /opt/cc-our-story/.env /opt/cc-our-story-next/.env
cd /opt/cc-our-story-next && docker compose build          # 首次较慢；镜像源已写在 .env
# 这版新增了 Next 页面前缀时，先在 .env 的 NEXT_ROUTES 末尾追加（例如 |/tarot），up 时网关会自动重建
docker tag cc-our-story-web:latest cc-our-story-web:<旧短sha> && docker tag cc-our-story-frontend:latest cc-our-story-frontend:<旧短sha>   # 给回滚留镜像（旧 sha 见 /opt/cc-our-story/DEPLOYED_COMMIT）
cd /opt/cc-our-story && docker compose down
mv /opt/cc-our-story /opt/cc-our-story-previous && mv /opt/cc-our-story-next /opt/cc-our-story
cd /opt/cc-our-story && docker compose up -d
```

只改了前端的版本也是同一套流程（`web` 镜像内容不变，但按标准流程走，不要手工替换容器）。

### 3.4 核对（第 5 节）→ 收尾

```bash
docker image prune -f        # 清掉这次构建产生的悬空镜像（第 7 节）
```

## 4. 回滚

```bash
cd /opt/cc-our-story && docker compose down
mv /opt/cc-our-story /opt/cc-our-story-failed && mv /opt/cc-our-story-previous /opt/cc-our-story
cd /opt/cc-our-story && docker compose up -d
```

- 目录换回去就带着它自己的 `.env`；如果发布时改过 `NEXT_ROUTES`，回滚目录里的旧值是对的，不要再复制新 `.env` 过去。
- 旧镜像若已被清理，用 3.3 里提前打的 `<旧短sha>` 标签：`docker tag cc-our-story-web:<旧短sha> cc-our-story-web:latest`（frontend 同理）再 `up -d`；或者干脆在回滚目录里重新 `docker compose build`。
- **数据库迁移不回滚**：只加表 / 加列的迁移回滚是安全的；带删表的迁移（例如 `RemoveAffinity`）回滚前先确认数据已经不需要。

## 5. 线上核对清单

```bash
for p in / /login /moments /anniversaries /tarot /healthz; do printf '%s ' "$p"; curl -s -o /dev/null -w '%{http_code}\n' "http://49.234.190.85$p"; done
curl -s -o /dev/null -w '%{http_code}\n' http://49.234.190.85/api/v1/weather          # 200
docker compose ps && docker compose logs --tail 50 web | grep -iE 'fail|error|unhandled' || true
df -h /
```

- 以上全部 200；`/api/v1/weather` 返回杭州 / 昆明两地的数据。
- 页面指纹：首页 HTML 含 `home-weather-slot`，CSS 含当前天气的类名（如 `weather-stratus`）。
- 真实浏览器打开首页、后台各一页：控制台 0 error。
- 把核对结果（提交、备份目录、时间）追加到 [`docs/DONE.md`](DONE.md)。

## 6. 端到端测试（Playwright）在 Windows 上怎么跑

**必须在隔离副本里跑**：本机 `next dev`（3000）锁着 `frontend/.next`；副本要有自己真实的 `node_modules`（不能用目录联接，Turbopack 解析不到）；端口与数据目录独立，碰不到本机站点和真实数据。

```bash
# 1) 同步源码到副本（Git Bash 里要加 MSYS_NO_PATHCONV=1，否则 /E 会被改写成盘符）
MSYS_NO_PATHCONV=1 robocopy D:\A_project\cc-our-story <副本目录> /E \
  /XD .git .zcode node_modules .next .e2e test-results playwright-report App_Data bin obj TestResults artifacts .turbo /NFL /NDL /NJH /NP
# 2) 装依赖
cd <副本目录>/frontend && npm ci --prefer-offline
# 3) 跑（按需选 spec；不要设 CI=1，否则不复用已经起好的服务）
export DOTNET_ROOT=D:/A_project/.dotnet DOTNET_CLI_HOME=D:/A_project/.dotnet-home NUGET_PACKAGES=D:/A_project/.nuget/packages PATH="/d/A_project/.dotnet:$PATH"
npx playwright test home.spec.ts no-script.spec.ts --workers=4
```

- 沙箱三套：`couple`（后端 5180 / 前端 3100，只读回归用例）、`writer`（5182 / 3102，`playwright.config.ts` 里 `writing` 正则命中的写用例）、`personal`（5181 / 3101，`*.personal.spec.ts`）；假天气服务 6190。`webServer` 会按需自动起停，首次要把后端和前端完整编译一遍，给足时间。
- 手动起一套看页面：`node e2e/start-backend.mjs couple`、`node e2e/start-frontend.mjs couple`（后者以线上的方式构建并启动 standalone 产物）。跑 e2e 前要把手动起的这套停干净（3100 / 5180 / 6190）：手动起的后端会锁住 `.e2e/artifacts`，Playwright 自己的 writer 后端就编译不过。
- 改了源码要重新同步副本再跑；只同步前端会让沙箱跑着旧后端。robocopy 会把另一个会话没提交的半成品一起带进副本——要验证「只有我的改动」，用 `git archive HEAD | tar -x -C <副本目录>` 铺一遍已提交的内容，再只拷自己的文件；注意这样不会删副本里多出来的旧文件（比如已经放弃的新文件），跑之前对比一下两边的文件清单。
- 回归尽量全量跑（33 个 spec、4 个 worker 约 3–5 分钟；纯背景的 `weather*.spec.ts` 最慢，可以放最后单独跑）。只跑页面 spec 会漏掉跨模块的断言：2027-01-01「场景隐藏即暂停」漏了调色层，就是 `admin-weather` 不在回归集里才一直没被发现。
- 浏览器：仓库锁定的 Playwright 需要对应版本的 chromium，缺了先 `npx playwright install chromium`。
- 已知的坑：`html { scroll-behavior: smooth }` 让 `scrollIntoView` 立刻返回，量坐标前传 `behavior: "instant"`；旋转重叠的元素用 `document.elementFromPoint` 找可点位置；客户端组件在状态切换后会卸载的，要在切换前量。

## 7. 磁盘与镜像清理

- **每次发布后**：`docker image prune -f`（只清悬空镜像，安全；回滚用的镜像靠 3.3 里的 `docker tag` 保住）。
- 看占用：`df -h /`、`docker system df`；构建缓存过大时 `docker builder prune -f`（下次构建会慢一点，别的没影响）。
- 旧发布目录：`/opt/cc-our-story-previous` 只保留一代，再发一版前把更早的删掉。
- 备份目录 `/root/cc-our-story-backups/` 目前是**手动**跑的、没有保留策略（`OPS-02` 待定：每日定时备份 + 保留最近 14 份）。手动清理时只删时间戳早于保留份数的目录，删前先 `ls` 核对。

## 8. 改线上数据

- 改设置、纪念日、账号等走 SQLite 之前**先备份**（3.1）；设置表有内存缓存，直接改库后要 `docker compose restart web`。
- 重置密码用官方维护命令：`docker compose exec -T web dotnet OurStory.Web.dll --reset-password <用户名>`。
- 「仅成员可见」「个人模式」等开关在后台改，不要直接改库。

## 9. 还没做的

- `OPS-01`：HTTPS（域名 + 证书反代到 gateway，再把 `NEXT_PUBLIC_SITE_ORIGIN` 换成 https，重新验证 Web Push、canonical / sitemap）。
- `OPS-02`：定时备份（cron 或 systemd timer）+ 保留策略，做完后更新第 7 节。
