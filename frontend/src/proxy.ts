import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { backendUrl } from "@/lib/backend";
import { applySecurityHeaders } from "@/lib/security-headers";

// 这几类地址永远由后端提供：接口、派生图、上传目录、健康检查。
//
// 转发放在这里而不是 next.config.ts 的 rewrites：rewrites 的目标地址在构建时就写死了，
// 而镜像只构建一次、运行时才拿到后端地址，转发却还指着构建那一侧的默认值。
const backendPrefixes = ["/api/", "/media/", "/uploads/"];

function goesToBackend(pathname: string) {
  return (
    pathname === "/healthz" ||
    backendPrefixes.some((prefix) => pathname.startsWith(prefix))
  );
}

function secured(response: NextResponse): NextResponse {
  applySecurityHeaders(response.headers);
  return response;
}

// 服务端组件拿不到当前地址（布局里没有 searchParams），由这里通过请求头传进去，
// 用来拼「登录后回到原来那一页」的地址。值一律以这里为准，不信任客户端自带的同名请求头。
export default function proxy(request: NextRequest) {
  const { pathname, search } = request.nextUrl;

  if (goesToBackend(pathname)) {
    // 交给后端的请求原样带过去：Cookie、正文和查询串都不动，后端按 Cookie 判断可见性。
    return secured(NextResponse.rewrite(backendUrl(`${pathname}${search}`)));
  }

  const headers = new Headers(request.headers);
  headers.set("x-url", `${pathname}${search}`);

  return secured(NextResponse.next({ request: { headers } }));
}

export const config = {
  // Next 自己的脚本、样式和图标不经过这里。
  matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"],
};
