import { renderToStaticMarkup } from "react-dom/server";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Bootstrap } from "@/lib/api-types";
import { getBootstrap } from "@/lib/api";
import AdminLayout from "./layout";

vi.mock("next/headers", () => ({ headers: vi.fn() }));
vi.mock("next/navigation", () => ({
  redirect: vi.fn((url: string) => {
    throw new Error(`redirect ${url}`);
  }),
}));
vi.mock("@/lib/api", () => ({ getBootstrap: vi.fn() }));
vi.mock("@/components/layout/admin-shell", () => ({
  AdminShell: ({
    children,
    user,
  }: {
    children: ReactNode;
    user: { displayName: string };
  }) => (
    <div data-testid="shell">
      以 {user.displayName} 登录{children}
    </div>
  ),
}));

class Redirect extends Error {
  constructor(readonly url: string) {
    super(`redirect ${url}`);
  }
}

function bootstrap(authenticated: boolean): Bootstrap {
  return {
    ok: true,
    authenticated,
    user: authenticated
      ? { id: 1, userName: "boy", role: "boy", displayName: "阿明" }
      : null,
    site: {
      title: "CC",
      description: "",
      colorMode: "auto",
      membersOnly: false,
      personalMode: false,
    },
    today: "2026-12-25",
    csrfToken: "token",
  };
}

/** proxy.ts 把当前地址放在 x-url 请求头里交给页面。 */
function render(url: string | null, authenticated: boolean) {
  vi.mocked(headers).mockResolvedValue({ get: () => url } as never);
  vi.mocked(getBootstrap).mockResolvedValue(bootstrap(authenticated));
  return AdminLayout({ children: <p>页面内容</p> })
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
  vi.mocked(redirect).mockReset();
  vi.mocked(redirect).mockImplementation((url: string) => {
    throw new Error(`redirect ${url}`);
  });
});

describe("后台布局：只给登了录的成员", () => {
  it("匿名访客在取任何数据之前就被送去登录，回来还停在原来那一页", async () => {
    const outcome = await render("/admin/moments/edit/3", false).catch(
      (error: unknown) => error,
    );

    expect(outcome).toBeInstanceOf(Redirect);
    expect((outcome as Redirect).url).toBe(
      "/login?returnUrl=%2Fadmin%2Fmoments%2Fedit%2F3",
    );
  });

  it("请求头里的地址不是站内地址时，登录后回后台首页", async () => {
    for (const unsafe of [
      "https://evil.example/",
      "//evil.example/",
      "/\\evil.example",
      "",
    ]) {
      const outcome = await render(unsafe, false).catch(
        (error: unknown) => error,
      );
      expect(outcome, unsafe).toBeInstanceOf(Redirect);
      expect((outcome as Redirect).url, unsafe).toBe(
        "/login?returnUrl=%2Fadmin",
      );
    }
  });

  it("没有当前地址时同样回后台首页", async () => {
    const outcome = await render(null, false).catch((error: unknown) => error);

    expect((outcome as Redirect).url).toBe("/login?returnUrl=%2Fadmin");
  });

  it("已登录的成员照常进入，外壳拿到这个人的称呼", async () => {
    const { html } = await render("/admin", true);

    expect(html).toContain("以 阿明 登录");
    expect(html).toContain("页面内容");
    expect(redirect).not.toHaveBeenCalled();
  });
});
