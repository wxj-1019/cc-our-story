import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useRouter } from "next/navigation";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Bootstrap } from "@/lib/api-types";
import { Providers } from "@/lib/providers";
import { AuthShell } from "./auth-shell";
import { LoginForm } from "./login-form";

vi.mock("next/navigation", () => ({ useRouter: vi.fn() }));

const bootstrap: Bootstrap = {
  ok: true,
  authenticated: false,
  user: null,
  site: {
    title: "我们的小站",
    description: "",
    colorMode: "auto",
    membersOnly: false,
    personalMode: false,
  },
  today: "2026-12-25",
  csrfToken: "csrf-1",
};

function renderForm(returnUrl = "/admin") {
  const replace = vi.fn();
  const refresh = vi.fn();
  vi.mocked(useRouter).mockReturnValue({
    replace,
    refresh,
    push: vi.fn(),
  } as never);
  render(
    <Providers bootstrap={bootstrap}>
      <LoginForm returnUrl={returnUrl} />
    </Providers>,
  );
  return { replace, refresh };
}

/**
 * 假的后端：写请求按给的状态码和内容答复。
 * 取防伪令牌的请求（/api/v1/me，由 apiSend 自己发出）单独答复，并且不占「写请求」的计数。
 */
function stubReply(status: number, body: unknown) {
  const fetchMock = vi.fn().mockImplementation(async (path: string) => {
    await new Promise((resolve) => setTimeout(resolve, 20));
    const reply =
      path === "/api/v1/me"
        ? { status: 200, body: bootstrap }
        : { status, body };
    return new Response(JSON.stringify(reply.body), {
      status: reply.status,
      headers: { "content-type": "application/json" },
    });
  });
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

/** 发到后端的写请求（不算取令牌的那一次）。 */
function writes(fetchMock: ReturnType<typeof vi.fn>) {
  return fetchMock.mock.calls.filter(([path]) => path !== "/api/v1/me");
}

afterEach(() => vi.unstubAllGlobals());

describe("LoginForm", () => {
  it("每个字段都有可读名称，提交按钮说清楚了去哪", () => {
    renderForm();

    expect(screen.getByLabelText("登录名")).toHaveAttribute(
      "autocomplete",
      "username",
    );
    expect(screen.getByLabelText("密码")).toHaveAttribute("type", "password");
    expect(screen.getByLabelText("三十天内不用再登录")).toBeChecked();
    expect(screen.getByRole("button", { name: "进入后台" })).toHaveAttribute(
      "type",
      "submit",
    );
    expect(screen.getByRole("link", { name: "回到首页" })).toHaveAttribute(
      "href",
      "/",
    );
  });

  it("什么都没填就提交：在浏览器里拦下，不发请求", async () => {
    const fetchMock = stubReply(200, { ok: true, returnUrl: "/admin" });
    renderForm();

    await userEvent.click(screen.getByRole("button", { name: "进入后台" }));

    expect(await screen.findByText("请填写登录名。")).toBeVisible();
    expect(screen.getByText("请填写密码。")).toBeVisible();
    expect(screen.getByLabelText("登录名")).toHaveAttribute(
      "aria-invalid",
      "true",
    );
    expect(screen.getByLabelText("登录名")).toHaveAccessibleDescription(
      "请填写登录名。",
    );
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("提交时带上防伪令牌和要回去的地址", async () => {
    const fetchMock = stubReply(401, {
      ok: false,
      message: "登录名或密码不对。",
    });
    renderForm("/moments/sea?page=2");
    await userEvent.type(screen.getByLabelText("登录名"), "boy");
    await userEvent.type(screen.getByLabelText("密码"), "wrong");
    await userEvent.click(screen.getByRole("button", { name: "进入后台" }));

    await screen.findByRole("alert");
    const sent = writes(fetchMock);
    expect(sent).toHaveLength(1);
    const [url, init] = sent[0] as [string, RequestInit];
    expect(url).toBe("/api/v1/auth/login");
    expect(new Headers(init.headers).get("x-csrf-token")).toBe("csrf-1");
    expect(JSON.parse(init.body as string)).toEqual({
      userName: "boy",
      password: "wrong",
      rememberMe: true,
      returnUrl: "/moments/sea?page=2",
    });
  });

  it("密码不对：显示后端的提示，焦点回到密码框", async () => {
    renderForm();
    stubReply(401, { ok: false, message: "登录名或密码不对。" });
    await userEvent.type(screen.getByLabelText("登录名"), "boy");
    await userEvent.type(screen.getByLabelText("密码"), "wrong");
    await userEvent.click(screen.getByRole("button", { name: "进入后台" }));

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("登录名或密码不对。");
    await waitFor(() => expect(screen.getByLabelText("密码")).toHaveFocus());
    // 输入的内容还在，不用从头再填
    expect(screen.getByLabelText("登录名")).toHaveValue("boy");
    expect(screen.getByRole("button", { name: "进入后台" })).toBeEnabled();
  });

  it("失败次数太多（429）：把后端说的等待时间原样告诉人，输入不丢", async () => {
    renderForm();
    stubReply(429, { ok: false, message: "尝试次数太多，请 15 分钟后再试。" });
    await userEvent.type(screen.getByLabelText("登录名"), "boy");
    await userEvent.type(screen.getByLabelText("密码"), "right");
    await userEvent.click(screen.getByRole("button", { name: "进入后台" }));

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "尝试次数太多，请 15 分钟后再试。",
    );
    expect(screen.getByLabelText("登录名")).toHaveValue("boy");
  });

  it("忘记密码：默认折叠，点开能看到去哪里重置，触控区够大", async () => {
    renderForm();
    const summary = screen.getByText("忘记密码？");
    const details = summary.closest("details");
    expect(details).not.toHaveAttribute("open");
    expect(summary).toHaveClass("min-h-11");

    await userEvent.click(summary);
    expect(details).toHaveAttribute("open");
    expect(screen.getByText(/--reset-password/)).toBeVisible();
  });

  it("登录成功：回到来之前的那一页", async () => {
    const { replace, refresh } = renderForm();
    stubReply(200, { ok: true, returnUrl: "/admin" });
    await userEvent.type(screen.getByLabelText("登录名"), "boy");
    await userEvent.type(screen.getByLabelText("密码"), "right");
    await userEvent.click(screen.getByRole("button", { name: "进入后台" }));

    await waitFor(() => expect(replace).toHaveBeenCalledWith("/admin"));
    expect(refresh).toHaveBeenCalledOnce();
  });

  it("防伪令牌一直配不上：自动重试一次后提示刷新，而不是说密码不对", async () => {
    renderForm();
    const fetchMock = stubReply(400, {
      ok: false,
      message: "页面已过期，请刷新后重试。",
    });
    await userEvent.type(screen.getByLabelText("登录名"), "boy");
    await userEvent.type(screen.getByLabelText("密码"), "right");
    await userEvent.click(screen.getByRole("button", { name: "进入后台" }));

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "页面已过期，请刷新后重试。",
    );
    // 第二次写请求前又取了一次新令牌；两次都不行才作罢。
    expect(writes(fetchMock)).toHaveLength(2);
  });

  it("提交过程中按钮禁用，连点也不会发两次", async () => {
    const fetchMock = stubReply(200, { ok: true, returnUrl: "/admin" });
    renderForm();
    await userEvent.type(screen.getByLabelText("登录名"), "boy");
    await userEvent.type(screen.getByLabelText("密码"), "right");
    await userEvent.dblClick(screen.getByRole("button", { name: "进入后台" }));

    await waitFor(() => expect(writes(fetchMock)).toHaveLength(1));
  });

  it("密码可以显示出来核对，也可以再藏起来", async () => {
    renderForm();
    const password = screen.getByLabelText("密码");
    const toggle = screen.getByRole("button", { name: "显示密码" });
    expect(toggle).toHaveAttribute("aria-pressed", "false");

    await userEvent.click(toggle);
    expect(password).toHaveAttribute("type", "text");
    expect(screen.getByRole("button", { name: "隐藏密码" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );

    await userEvent.click(screen.getByRole("button", { name: "隐藏密码" }));
    expect(password).toHaveAttribute("type", "password");
  });
});

describe("AuthShell 天气承载", () => {
  it("根容器带 auth-weather-shell 且不铺不透明底色，表单纸面与错误提示保留", async () => {
    vi.mocked(useRouter).mockReturnValue({
      replace: vi.fn(),
      refresh: vi.fn(),
      push: vi.fn(),
    } as never);
    const { container } = render(
      <Providers bootstrap={bootstrap}>
        <AuthShell>
          <LoginForm returnUrl="/admin" />
        </AuthShell>
      </Providers>,
    );

    const root = container.firstElementChild;
    expect(root).toHaveClass("auth-weather-shell");
    expect(root).not.toHaveClass("bg-surface-soft");
    expect(root).not.toHaveClass("bg-background");
    expect(screen.getByRole("link", { name: "跳到主要内容" })).toHaveAttribute(
      "href",
      "#content",
    );
    expect(document.getElementById("content")).toHaveAttribute(
      "tabindex",
      "-1",
    );

    const paper = screen
      .getByRole("heading", { level: 1, name: "我们的小站" })
      .closest("section");
    expect(paper).toHaveClass("bg-card");

    await userEvent.click(screen.getByRole("button", { name: "进入后台" }));
    expect(await screen.findByText("请填写登录名。")).toBeVisible();
    expect(screen.getByText("请填写密码。")).toBeVisible();
  });
});
