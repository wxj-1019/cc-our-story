// @vitest-environment node
import { NextRequest } from "next/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import proxy from "./proxy";

function request(
  path: string,
  init?: ConstructorParameters<typeof NextRequest>[1],
) {
  return new NextRequest(new URL(path, "http://localhost"), init);
}

function target(response: Response) {
  return response.headers.get("x-middleware-rewrite");
}

afterEach(() => {
  delete process.env.BACKEND_ORIGIN;
});

describe("proxy 转给后端的地址", () => {
  it("接口、派生图、上传目录和健康检查原样转给后端，查询串保留", () => {
    for (const path of [
      "/api/v1/me?x=1",
      "/api/v1/auth/login",
      "/media/cover/2026/a.jpg?v=2",
      "/uploads/2026/a.jpg",
      "/healthz",
    ]) {
      expect(target(proxy(request(path)))).toBe(`http://127.0.0.1:5080${path}`);
    }
  });

  it("后端地址取自运行时的环境变量，不是构建时的默认值", async () => {
    // 镜像只构建一次，后端地址是容器启动时才给的；转发要是用了构建时的值，图片和接口全打到错的机器上。
    vi.resetModules();
    process.env.BACKEND_ORIGIN = "http://web:8080/";
    const { default: runtimeProxy } = await import("./proxy");

    expect(target(runtimeProxy(request("/api/v1/home")))).toBe(
      "http://web:8080/api/v1/home",
    );
  });
});

describe("proxy 对站点页面", () => {
  // 改写后的请求头由 Next 放在响应的 x-middleware-request-* 头里带回给框架。
  const forwardedUrl = (response: Response) =>
    response.headers.get("x-middleware-request-x-url");

  it("页面请求照常往下走，并把当前地址通过请求头交给服务端组件", () => {
    const response = proxy(request("/moments/seaside?page=2"));

    expect(target(response)).toBeNull();
    expect(response.headers.get("Location")).toBeNull();
    expect(forwardedUrl(response)).toBe("/moments/seaside?page=2");
  });

  it("客户端自带的同名请求头不信任，一律以实际地址为准", () => {
    const response = proxy(
      request("/anniversaries", {
        headers: { "x-url": "https://evil.example/" },
      }),
    );

    expect(response.status).toBe(200);
    expect(forwardedUrl(response)).toBe("/anniversaries");
  });

  it("长得像但不是这些前缀的地址不转给后端", () => {
    for (const path of [
      "/apiary",
      "/media",
      "/uploads-page/1",
      "/healthz-details",
    ]) {
      expect(target(proxy(request(path)))).toBeNull();
    }
  });
});
