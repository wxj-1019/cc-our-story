# Next 前端的镜像。和 docker/Dockerfile 一样只用经典语法，不写 `# syntax=`，原因见那个文件。
#
# 有一点绕不开：Node 官方镜像只发布在 Docker Hub，mcr.microsoft.com 上没有。
# 在连不上 Docker Hub 的网络里本地构建会卡在拉基础镜像；可以换成镜像站的地址，
# 或者直接用 CI（.github/workflows/ci.yml）构建好的镜像。

# ---- 依赖 ---------------------------------------------------------------
ARG NODE_IMAGE=node:24-bookworm-slim
ARG NPM_REGISTRY=https://registry.npmjs.org
FROM ${NODE_IMAGE} AS deps
ARG NPM_REGISTRY=https://registry.npmjs.org
WORKDIR /app

# 先只拷依赖描述，依赖没变时这一层能命中缓存。
# .npmrc 里限定了哪些包允许跑安装脚本，要一起带上。
COPY frontend/package.json frontend/package-lock.json frontend/.npmrc ./
RUN npm ci --registry=${NPM_REGISTRY}

# ---- 构建 ---------------------------------------------------------------
FROM ${NODE_IMAGE} AS build
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1

# next.config.ts 里那条兜底转发（还没迁移的旧页面）的目标地址在构建时就定死了，
# 所以构建阶段要提前给，并且和运行阶段的默认值保持一致；改了一处就要改另一处。
# 接口和图片的转发不看这个值，它们在运行时读 BACKEND_ORIGIN（src/proxy.ts）。
ARG BACKEND_ORIGIN=http://web:8080
ENV BACKEND_ORIGIN=$BACKEND_ORIGIN

COPY --from=deps /app/node_modules ./node_modules
COPY frontend/ ./

# next.config.ts 里配的是 output: "standalone"，构建后会多出一份 .next/standalone，
# 里面是 server.js 加一份精简过的 node_modules，运行镜像只需要它。
RUN npm run build

# ---- 运行 ---------------------------------------------------------------
FROM ${NODE_IMAGE} AS runner
WORKDIR /app

# HOSTNAME 在容器里默认是主机名，不显式给地址的话 Next 会去监听一块不存在的网卡。
# BACKEND_ORIGIN 是前端在服务端取数时访问后端的地址，对应 compose 里的服务名和端口。
ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1 \
    PORT=3000 \
    HOSTNAME=0.0.0.0 \
    BACKEND_ORIGIN=http://web:8080

RUN groupadd --system --gid 1001 nodejs \
    && useradd --system --uid 1001 --gid nodejs nextjs

# standalone 产物不带静态资源和 public 目录，要自己放回去（和 e2e/start-frontend.mjs 做的是同样的事）。
COPY --from=build --chown=nextjs:nodejs /app/.next/standalone ./
COPY --from=build --chown=nextjs:nodejs /app/.next/static ./.next/static
COPY --from=build --chown=nextjs:nodejs /app/public ./public

USER nextjs
EXPOSE 3000
CMD ["node", "server.js"]
