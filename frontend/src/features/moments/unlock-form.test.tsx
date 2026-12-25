import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useRouter } from "next/navigation";
import { afterEach, describe, expect, it, vi } from "vitest";
import { UnlockForm } from "./unlock-form";

vi.mock("next/navigation", () => ({ useRouter: vi.fn() }));

type Reply = { status: number; body: unknown };

const token: Reply = { status: 200, body: { ok: true, csrfToken: "token-1" } };
const unlocked: Reply = { status: 200, body: { ok: true } };
const wrongPassword: Reply = {
  status: 403,
  body: { ok: false, message: "密码不正确，请检查后重新输入。" },
};

/** 假的后端：按请求先后依次答复，每个请求都慢一点（delay 毫秒）。取令牌的请求单独答复，不占写请求的计数。 */
function stubBackend(delay: number, ...replies: Reply[]) {
  const seen: { path: string; init: RequestInit }[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (path: string, init: RequestInit = {}) => {
      await new Promise((resolve) => setTimeout(resolve, delay));
      const reply =
        path === "/api/v1/me"
          ? token
          : replies[Math.min(seen.length, replies.length - 1)];
      seen.push({ path, init });
      return new Response(JSON.stringify(reply.body), {
        status: reply.status,
        headers: { "content-type": "application/json" },
      });
    }),
  );
  return () => seen;
}

function renderForm() {
  const refresh = vi.fn();
  vi.mocked(useRouter).mockReturnValue({ refresh } as never);
  render(
    <>
      {/* 解锁成功后焦点要交还给页面标题。 */}
      <h1 id="moment-title" tabIndex={-1}>
        写给未来的一封信
      </h1>
      <UnlockForm slug="letter to future" />
    </>,
  );
  return refresh;
}

const password = () => screen.getByLabelText("密码");
const writes = (seen: { path: string; init: RequestInit }[]) =>
  seen.filter((call) => call.path !== "/api/v1/me");

afterEach(() => vi.unstubAllGlobals());

describe("UnlockForm", () => {
  it("密码框有可读名称，不让浏览器自动填充；没有脚本时整个表单收起来", () => {
    renderForm();

    const input = password();
    expect(input).toHaveAttribute("type", "password");
    expect(input).toHaveAttribute("autocomplete", "off");
    expect(input).toHaveAttribute("name", "protectPassword");
    expect(screen.getByRole("button", { name: "解锁" })).toHaveAttribute(
      "type",
      "submit",
    );
    expect(input.closest("form")).toHaveAttribute("data-js-only");
  });

  it("什么都没填就提交：提示输入密码，不发请求", async () => {
    const seen = stubBackend(20, unlocked);
    renderForm();

    await userEvent.click(screen.getByRole("button", { name: "解锁" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("请输入密码。");
    expect(writes(seen())).toHaveLength(0);
    expect(password()).toHaveFocus();
  });

  it("密码不对：显示后端的提示，焦点回到密码框并选中输入的内容", async () => {
    const seen = stubBackend(20, wrongPassword);
    renderForm();
    await userEvent.type(password(), "wrong");

    await userEvent.click(screen.getByRole("button", { name: "解锁" }));

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "密码不正确，请检查后重新输入。",
    );
    const input = password() as HTMLInputElement;
    expect(input).toHaveAttribute("aria-invalid", "true");
    expect(input).toHaveAccessibleDescription("密码不正确，请检查后重新输入。");
    await waitFor(() => expect(input).toHaveFocus());
    expect(input).toHaveValue("wrong");
    expect(input.selectionStart).toBe(0);
    expect(input.selectionEnd).toBe(5);
    expect(screen.getByRole("button", { name: "解锁" })).toBeEnabled();

    const { path, init } = writes(seen())[0];
    expect(path).toBe("/api/v1/moments/letter%20to%20future/unlock");
    expect(new Headers(init.headers).get("x-csrf-token")).toBe("token-1");
    expect(JSON.parse(init.body as string)).toEqual({
      protectPassword: "wrong",
    });
  });

  it("解锁成功：让服务端重新取数，焦点交给标题", async () => {
    const seen = stubBackend(20, unlocked);
    const refresh = renderForm();
    await userEvent.type(password(), "  demo-lock  ");

    await userEvent.click(screen.getByRole("button", { name: "解锁" }));

    await waitFor(() => expect(refresh).toHaveBeenCalledTimes(1));
    expect(JSON.parse(writes(seen())[0].init.body as string)).toEqual({
      protectPassword: "demo-lock",
    });
    expect(screen.getByRole("status")).toHaveTextContent(
      "已解锁，正文就在下面。",
    );
    expect(screen.getByRole("heading", { level: 1 })).toHaveFocus();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("提交过程中按钮禁用并说明在做什么，连点也不会发两次", async () => {
    const seen = stubBackend(400, unlocked);
    renderForm();
    await userEvent.type(password(), "demo-lock");

    const submit = screen.getByRole("button", { name: "解锁" });
    await userEvent.dblClick(submit);

    expect(
      await screen.findByRole("button", { name: "正在解锁…" }),
    ).toBeDisabled();
    await waitFor(() => expect(writes(seen())).toHaveLength(1));
  });

  it("断网时给出一句人话，焦点同样回到密码框", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockRejectedValue(new TypeError("Failed to fetch")),
    );
    renderForm();
    await userEvent.type(password(), "demo-lock");

    await userEvent.click(screen.getByRole("button", { name: "解锁" }));

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "网络好像不太顺畅，请检查连接后再试。",
    );
    await waitFor(() => expect(password()).toHaveFocus());
  });
});
