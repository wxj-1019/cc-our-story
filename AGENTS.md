# AGENTS.md · CC Our Story 项目协作说明

给在本仓库工作的代码代理（以及未来的自己）看的说明。**做任何迭代前先读本文件与 [`docs/TODO.md`](docs/TODO.md)。**

## 项目是什么

- 两个人的私人站点「CC Our Story」：Next.js 16 前台全站（`frontend/`）+ .NET 10 后端（`src/`）+ SQLite（数据卷）+ 单机 Docker Compose（`web` / `frontend` / `gateway`）。
- 特性主线：全站一套天气系统（晴/多云/雾/雨/雪/雷暴 × 晨昏夜 × 强度 × 风速，落到真实内容上）+ 统一材质与微交互 + 记录/纪念日/照片墙/年度回顾/心意商城/心有灵犀/花信如期/搜索/留言。
- 线上：`http://49.234.190.85`（`/opt/cc-our-story`，当前基线见 `docs/DONE.md` 最新记录）。

## 必读文档

| 文档 | 内容 |
|---|---|
| [`docs/TODO.md`](docs/TODO.md) | **未完成**的迭代待办（唯一权威清单，带编号、优先级、证据、建议、工作量） |
| [`docs/DONE.md`](docs/DONE.md) | **已完成**记录（只增不删，带日期、提交、验证方式） |
| [`frontend/AGENTS.md`](frontend/AGENTS.md) | Next.js 版本规则（`next dev` 自动生成，勿手改） |
| [`docs/OPTIMIZATION.md`](docs/OPTIMIZATION.md) | 2026-12-24 的历史优化总方案（背景参考） |

## 迭代流程（必须遵守）

1. 从 `docs/TODO.md` 领取条目（记下编号，如 `UX-01`）。
2. 实现 + 跑测试（见下）+ 浏览器/无头验证。
3. **完成一项就同步两处**：
   - 在 `docs/TODO.md` 中**删除**该条目；
   - 在 `docs/DONE.md` 末尾**追加**一行：`- [日期] 编号 · 标题 · 提交/部署 · 验证方式`。
4. 若改动影响到本文件或 README 的「当前待办速览」，同步更新。
5. 涉及线上变更：先备份、再部署、最后核对线上（步骤见「生产部署」）。

## 当前待办速览（与 `docs/TODO.md` 保持一致；权威清单以 TODO 为准）

**P0 / P1**
- `SEC-01` 登录接口无失败限速，且当前口令为生日（生日公开显示）→ 加登录限速/锁定，提示改强口令。
- `UX-01` 1280px 宽时停靠天气卡与女生人物卡间隙仅 6px → 停靠阈值 `80rem`→`88rem` 或署名不换行并上移。
- `UX-02` 文字链接触控区过小（天气署名 17px、纪念日「查看这个日子」20px、后台行操作 21px）→ 最小 44px 命中区。
- `CONTENT-01` 冷启动内容为空（0 篇记录）→ 首页空状态引导卡 /「下一个日子」预告；补真实内容。
- `OPS-01` 生产未配置 HTTPS（Web Push / Secure Cookie 未验证）→ 域名 + 证书反代。
- `OPS-02` 生产备份是手动的 → 每日定时备份 + 保留策略。

**P2**
- `UX-03` 顶栏导航 8 栏 + 3 控件密度高 → 低频栏目收进「更多」。
- `UX-04` 天气卡高度随署名换行 275↔298px → 署名不换行 / 固定高度。
- `UX-05` 空状态页脚悬浮 → 主内容区 min-height。
- `UX-06` 登录页缺「忘记密码」提示。
- `UX-07` 深色主题天气卡署名偏暗。
- `UX-08` 纪念日时间轴三个时间口径并排略绕。
- `UX-09` 超宽屏停靠天气卡偏离视觉重心。
- `UX-10` 后台账号页仍用「口令」措辞 → 统一为「密码」。

**质量与工程**
- `QA-01` 偶发不稳定测试（上传/清单相关，重跑通过）→ 查明根因。
- `QA-02` e2e 运行方式文档化。
- `QA-03` 阴天动画视觉基线（可选）。
- `OPS-03` 部署运维手册（`docs/DEPLOY.md`）。
- `OPS-04` 磁盘与镜像清理策略（升级后 `docker image prune -f`）。

## 开发与测试命令

```bash
# 前端（frontend/）
npx vitest run src            # 单元/组件测试（基线：116 个文件 / 1492 用例）
npx tsc --noEmit -p tsconfig.json
npx eslint src
npx prettier --check src

# 后端（仓库根目录；Windows 上 dotnet watch 锁住输出时用隔离 artifacts 路径）
DOTNET_CLI_HOME=/d/A_project/.dotnet-home NUGET_PACKAGES=/d/A_project/.nuget/packages \
  /d/A_project/.dotnet/dotnet.exe test tests/OurStory.Tests \
  --artifacts-path <系统临时目录>/ourstory-check/artifacts --nologo
```

- 本地开发：后端 `dotnet watch` 监听 5080（不要用 launchSettings 自动开浏览器），前端 `npm --prefix frontend run dev` 监听 3000。
- e2e（Playwright）在 Windows 上需在隔离副本里跑（Next 构建锁、真实依赖、独立端口，脚本在 `frontend/e2e/`）。
- 模拟天气：`frontend/e2e/fake-weather.mjs`（e2e）或本地临时代理（占位 5090）；项目里所有天气状态都可以用 `cond/force/day/hour/month/wind` 构造。

## 生产部署（2026-12-31 实测路径）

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
- 线上数据改动（设置、纪念日、账号）走 SQLite 前必须先跑备份；设置表有内存缓存，改完 `docker compose restart web`。
- 账号口令重置用官方维护命令：`docker compose exec -T web dotnet OurStory.Web.dll --reset-password <用户名>`。
- 保持视觉一致、相册的独特性与全站天气氛围；无障碍（对比度、键盘、减少动态、无 JS）是硬约束。
