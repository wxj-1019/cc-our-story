import type { NextConfig } from "next";

// 这个文件只在构建时执行一次，结果写进产物，之后改环境变量不再生效。
// 所以接口和图片的转发不放在这里（在 src/proxy.ts 里按运行时的 BACKEND_ORIGIN 转发），
// 这里只剩下面那一条兜底。
const backend = process.env.BACKEND_ORIGIN ?? "http://127.0.0.1:5080";

const nextConfig: NextConfig = {
  output: "standalone",
  poweredByHeader: false,
  cacheComponents: false,
  partialPrefetching: false,
  images: { unoptimized: true },
  async rewrites() {
    return {
      // Next 里还没有的路由（迁移期间的后台等旧页面、它们的静态资源）一律转给后端。
      // 排在动态路由之后，所以 /moments/[slug] 这类页面不会被它抢走。
      //
      // 目标地址在构建时就定死了：next dev 每次启动都重新读环境变量，没有问题；
      // 构建产物要在构建时就把 BACKEND_ORIGIN 给对（e2e/start-frontend.mjs 和 docker/frontend.Dockerfile 都是这么做的）。
      // 生产环境实际由 nginx 网关按路径分流（docker/nginx/gateway.conf.template），这一条只是直接访问前端时的兜底。
      fallback: [{ source: "/:path*", destination: `${backend}/:path*` }],
    };
  },
};

export default nextConfig;
