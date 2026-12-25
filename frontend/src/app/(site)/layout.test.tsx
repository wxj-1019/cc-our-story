import { renderToStaticMarkup } from "react-dom/server";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Bootstrap } from "@/lib/api-types";
import { getBootstrap } from "@/lib/api";
import SiteLayout from "./layout";

vi.mock("next/headers", () => ({ headers: vi.fn() }));
// 真正的 redirect 靠抛出一个特殊错误来中止渲染；这里照做，否则后面的代码会继续跑。
vi.mock("next/navigation", () => ({
  redirect: vi.fn((url: string) => {
    throw new Error(`redirect ${url}`);
  }),
}));
vi.mock("@/lib/api", () => ({ getBootstrap: vi.fn() }));
vi.mock("@/components/layout/site-shell", () => ({
  SiteShell: ({ children }: { children: ReactNode }) => (
    <div data-testid="shell">{children}</div>
  ),
}));

class Redirect extends Error {
  constructor(readonly url: string) {
    super(`redirect ${url}`);
  }
}

function bootstrap(
  overrides: { membersOnly?: boolean; authenticated?: boolean } = {},
): Bootstrap {
  return {
    ok: true,
    authenticated: overrides.authenticated ?? false,
    user: overrides.authenticated
      ? { id: 1, userName: "boy", role: "Boy", displayName: "阿明" }
      : null,
    site: {
      title: "CC",
      description: "",
      colorMode: "auto",
      membersOnly: overrides.membersOnly ?? false,
      personalMode: false,
    },
    today: "2026-12-25",
    csrfToken: "token",
  };
}

/** proxy.ts 把当前地址放在 x-url 请求头里交给页面。 */
function render(
  url: string | null,
  overrides: Parameters<typeof bootstrap>[0] = {},
) {
  vi.mocked(headers).mockResolvedValue({ get: () => url } as never);
  vi.mocked(getBootstrap).mockResolvedValue(bootstrap(overrides));
  return SiteLayout({ children: <p>页面内容</p> })
    .then((element) => renderToStaticMarkup(element))
    .then(
      (html) => ({ html }),
      (error: unknown) => {
        if (!(error instanceof Error) || !error.message.startsWith("redirect "))
          throw error;
        throw new Redirect(error.message.slice("redirect ".length));
      },
    );
}

beforeEach(() => {
  vi.mocked(redirect).mockClear();
  vi.mocked(redirect).mockImplementation((url: string) => {
    throw new Error(`redirect ${url}`);
  });
});

describe("站点布局：整站仅成员可见", () => {
  it("匿名访客被送去登录，回来还停在原来要打开的那一页", async () => {
    const outcome = await render("/moments/letter-to-future", {
      membersOnly: true,
    }).catch((error: unknown) => error);

    expect(outcome).toBeInstanceOf(Redirect);
    expect((outcome as Redirect).url).toBe(
      "/login?returnUrl=%2Fmoments%2Fletter-to-future",
    );
  });

  it("请求头里的地址不是站内地址时，登录后回首页", async () => {
    for (const unsafe of [
      "https://evil.example/",
      "//evil.example/",
      "/\\evil.example",
    ]) {
      const outcome = await render(unsafe, { membersOnly: true }).catch(
        (error: unknown) => error,
      );
      expect(outcome, unsafe).toBeInstanceOf(Redirect);
      expect((outcome as Redirect).url, unsafe).toBe("/login?returnUrl=%2F");
    }
  });

  it("没有当前地址（直接渲染）时同样回首页", async () => {
    const outcome = await render(null, { membersOnly: true }).catch(
      (error: unknown) => error,
    );

    expect((outcome as Redirect).url).toBe("/login?returnUrl=%2F");
  });

  it("已登录的成员照常进入", async () => {
    const { html } = await render("/moments", {
      membersOnly: true,
      authenticated: true,
    });

    expect(html).toContain("页面内容");
    expect(redirect).not.toHaveBeenCalled();
  });

  it("站点没有设成仅成员可见时，匿名访客照常进入", async () => {
    const { html } = await render("/moments");

    expect(html).toContain("页面内容");
    expect(redirect).not.toHaveBeenCalled();
  });
});
