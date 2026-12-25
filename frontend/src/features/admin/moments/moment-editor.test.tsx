import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useRouter } from "next/navigation";
import { toast, type ExternalToast } from "sonner";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { AdminMomentEdit, MomentSaveRequest } from "@/lib/api-types";
import { carryOver } from "./moment-draft";
import { MomentEditor } from "./moment-editor";
import { newMomentValues } from "./moment-schema";

vi.mock("next/navigation", () => ({
  useRouter: vi.fn(),
  usePathname: vi.fn(() => "/admin/moments/edit/12"),
}));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

type Reply = { status: number; body: unknown };

const token: Reply = { status: 200, body: { ok: true, csrfToken: "token-1" } };
const created: Reply = {
  status: 201,
  body: { ok: true, id: 41, slug: "snow", url: "/moments/snow" },
};
const updated: Reply = {
  status: 200,
  body: { ok: true, id: 12, slug: "seaside", url: "/moments/seaside" },
};

/** 假的后端：取令牌单独答复，写请求按先后依次答复。 */
function stubBackend(...replies: Reply[]) {
  const seen: { path: string; init: RequestInit }[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (path: string, init: RequestInit = {}) => {
      seen.push({ path, init });
      const writesSeen = seen.filter((call) => call.path !== "/api/v1/me");
      const reply =
        path === "/api/v1/me"
          ? token
          : replies[Math.min(writesSeen.length - 1, replies.length - 1)];
      return new Response(JSON.stringify(reply.body), {
        status: reply.status,
        headers: { "content-type": "application/json" },
      });
    }),
  );
  return seen;
}

type Call = { path: string; init: RequestInit };

const respond = (reply: Reply) =>
  new Response(JSON.stringify(reply.body), {
    status: reply.status,
    headers: { "content-type": "application/json" },
  });

/**
 * 假的后端，但第一个写请求先不答复，等测试放行（release）——用来演「保存还没回来」。
 * 之后写请求按先后依次答复；用完了就一直回最后那一个。
 */
function stubHeldBackend(...replies: Reply[]) {
  const seen: Call[] = [];
  let release!: () => void;
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  const rest = [...replies];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (path: string, init: RequestInit = {}) => {
      seen.push({ path, init });
      if (path === "/api/v1/me") return respond(token);
      const reply = rest.shift() ?? replies[replies.length - 1];
      if (writes(seen).length === 1) await held;
      return respond(reply);
    }),
  );
  return { seen, release };
}

const writes = (seen: Call[]) =>
  seen.filter((call) => call.path !== "/api/v1/me");
const bodyOf = (call: Call | undefined) =>
  JSON.parse(String(call?.init.body)) as MomentSaveRequest;

function existing(overrides: Partial<AdminMomentEdit> = {}): AdminMomentEdit {
  return {
    id: 12,
    title: "海边的下午",
    slug: "seaside",
    content: "风很大，照片里全是笑。",
    summary: "风很大",
    coverUrl: "/uploads/sea.jpg",
    mood: "开心",
    location: "青岛",
    momentDate: "2026-12-22T15:40:00",
    hasPassword: false,
    status: "published",
    allowComment: true,
    url: "/moments/seaside",
    ...overrides,
  };
}

const DRAFT_KEY = "cc-moment-draft:12";

const push = vi.fn();
const refresh = vi.fn();
const replace = vi.fn();

beforeEach(() => {
  push.mockReset();
  refresh.mockReset();
  replace.mockReset();
  vi.mocked(toast.success).mockClear();
  vi.mocked(toast.error).mockClear();
  vi.mocked(useRouter).mockReturnValue({ push, refresh, replace } as never);
  localStorage.clear();
});

const titleInput = () => screen.getByLabelText("标题");
const contentInput = () => screen.getByLabelText("正文");
const alert = () => screen.queryByRole("alert");
const dialog = () => screen.queryByRole("dialog");

function type(input: HTMLElement, value: string) {
  fireEvent.change(input, { target: { value } });
}

async function saveAs(name: string) {
  await userEvent.click(screen.getByRole("button", { name }));
}

describe("MomentEditor 新建", () => {
  it("标题一上来就有焦点，正文和日期都是空的", () => {
    render(<MomentEditor moment={null} />);

    expect(titleInput()).toHaveFocus();
    expect(titleInput()).toHaveValue("");
    expect(contentInput()).toHaveValue("");
    expect(screen.getByLabelText("发生日期")).toHaveValue("");
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent(
      "写一篇新的",
    );
  });

  it("标题空着就提交：本地拦下，标在标题旁边，焦点给标题，不发请求", async () => {
    const seen = stubBackend(created);
    render(<MomentEditor moment={null} />);

    await saveAs("发布");

    expect(await screen.findByText("标题不能为空。")).toBeInTheDocument();
    expect(alert()).toHaveTextContent("还有几项没填好。");
    expect(titleInput()).toHaveAttribute("aria-invalid", "true");
    expect(titleInput()).toHaveAccessibleDescription("标题不能为空。");
    await waitFor(() => expect(titleInput()).toHaveFocus());
    expect(seen).toEqual([]);
  });

  it("封面地址写成脚本会被拦下", async () => {
    stubBackend(created);
    render(<MomentEditor moment={null} />);
    type(titleInput(), "下雪了");
    type(screen.getByLabelText("封面图地址"), "javascript:alert(1)");

    await saveAs("发布");

    expect(
      await screen.findByText(
        "封面图地址要以 / 开头，或者是完整的 http(s) 地址。",
      ),
    ).toBeInTheDocument();
    expect(push).not.toHaveBeenCalled();
  });

  it("填好后发布：送到新建接口，空着的栏都是 null，带着防伪令牌", async () => {
    const seen = stubBackend(created);
    render(<MomentEditor moment={null} />);
    type(titleInput(), "下雪了");
    type(contentInput(), "一觉醒来外面全白了。");

    await saveAs("发布");

    await waitFor(() => expect(push).toHaveBeenCalledWith("/admin/moments"));
    const call = writes(seen)[0];
    expect(call?.path).toBe("/api/v1/admin/moments");
    expect(call?.init.method).toBe("POST");
    expect(call?.init.headers).toMatchObject({
      "content-type": "application/json",
      "x-csrf-token": "token-1",
    });
    expect(bodyOf(call)).toEqual({
      title: "下雪了",
      slug: null,
      content: "一觉醒来外面全白了。",
      summary: null,
      coverUrl: null,
      mood: null,
      location: null,
      // 日期留空：让后端按现在算。
      momentDate: null,
      password: null,
      clearPassword: false,
      status: "published",
      allowComment: true,
    });
    expect(vi.mocked(toast.success).mock.calls[0][0]).toBe("已发布。");
  });

  it("选「存为草稿」：按钮也跟着变，送过去的状态是 draft", async () => {
    const seen = stubBackend(created);
    render(<MomentEditor moment={null} />);
    type(titleInput(), "下雪了");

    await userEvent.click(screen.getByRole("radio", { name: /^存为草稿/ }));
    await saveAs("存为草稿");

    await waitFor(() => expect(push).toHaveBeenCalled());
    expect(bodyOf(writes(seen)[0]).status).toBe("draft");
    expect(vi.mocked(toast.success).mock.calls[0][0]).toBe("已存为草稿。");
  });

  it("发布成功后的提示带一个「查看」，点开就是这一篇；草稿的不带", async () => {
    const open = vi.spyOn(window, "open").mockImplementation(() => null);
    stubBackend(created);
    render(<MomentEditor moment={null} />);
    type(titleInput(), "下雪了");
    type(contentInput(), "一觉醒来外面全白了。");

    await saveAs("发布");

    await waitFor(() => expect(toast.success).toHaveBeenCalledTimes(1));
    const [message, rawOptions] = vi.mocked(toast.success).mock.calls[0];
    expect(message).toBe("已发布。");
    const options = rawOptions as ExternalToast | undefined;
    // 提示上的「查看」也可以是一段界面；这里只认带 onClick 的按钮。
    const action = options?.action;
    const button =
      action && typeof action === "object" && "label" in action
        ? action
        : undefined;
    expect(button?.label).toBe("查看");
    button?.onClick({} as never);
    expect(open).toHaveBeenCalledWith(
      "/moments/snow",
      "_blank",
      "noopener,noreferrer",
    );
  });

  it("正在保存：按钮变字并禁用，这一下不会再发第二个请求", async () => {
    let finish!: (response: Response) => void;
    const fetchMock = vi.fn(async (path: string) => {
      if (path === "/api/v1/me") {
        return new Response(JSON.stringify(token.body), { status: 200 });
      }
      return new Promise<Response>((resolve) => {
        finish = resolve;
      });
    });
    vi.stubGlobal("fetch", fetchMock);
    render(<MomentEditor moment={null} />);
    type(titleInput(), "下雪了");

    await saveAs("发布");
    const busyButtons = await screen.findAllByRole("button", {
      name: "正在保存…",
    });
    expect(busyButtons).toHaveLength(2);
    for (const button of busyButtons) expect(button).toBeDisabled();
    // 等保存的请求真的发出去，再试着重复提交。
    // （令牌一个页面只请求一次，前几条用例已经要过了，所以这里只会有保存这一个请求。）
    const saveCalls = () =>
      fetchMock.mock.calls.filter(([path]) => path !== "/api/v1/me");
    await waitFor(() => expect(saveCalls()).toHaveLength(1));
    const form = titleInput().closest("form")!;
    fireEvent.submit(form);
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 20));
    });

    expect(saveCalls()).toHaveLength(1);
    await act(async () => {
      finish(new Response(JSON.stringify(created.body), { status: 201 }));
    });
    await waitFor(() => expect(push).toHaveBeenCalled());
  });

  it("后端按栏目拒绝：提示放到各自那一栏，焦点落到第一栏，不另念一遍总提示", async () => {
    stubBackend({
      status: 422,
      body: {
        ok: false,
        message: "还有几项没填好。",
        errors: {
          title: "这个标题已经用过了。",
          slug: "这个地址已经被占用了。",
        },
      },
    });
    render(<MomentEditor moment={null} />);
    type(titleInput(), "下雪了");
    type(screen.getByLabelText("地址短名"), "snow");

    await saveAs("发布");

    expect(await screen.findByText("这个标题已经用过了。")).toBeInTheDocument();
    expect(screen.getByText("这个地址已经被占用了。")).toBeInTheDocument();
    expect(alert()).toBeNull();
    expect(titleInput()).toHaveAttribute("aria-invalid", "true");
    await waitFor(() => expect(titleInput()).toHaveFocus());
    // 填的内容还在。
    expect(titleInput()).toHaveValue("下雪了");
    expect(push).not.toHaveBeenCalled();
  });

  it("栏目错误在下一次改动后消失", async () => {
    stubBackend({
      status: 422,
      body: {
        ok: false,
        message: "还有几项没填好。",
        errors: { slug: "这个地址已经被占用了。" },
      },
    });
    render(<MomentEditor moment={null} />);
    type(titleInput(), "下雪了");
    type(screen.getByLabelText("地址短名"), "snow");
    await saveAs("发布");
    await screen.findByText("这个地址已经被占用了。");

    type(screen.getByLabelText("地址短名"), "snow-2");

    await waitFor(() =>
      expect(screen.queryByText("这个地址已经被占用了。")).toBeNull(),
    );
  });

  it("登录过期：说一声并给重新登录的入口，填的内容都还在", async () => {
    stubBackend({
      status: 401,
      body: { ok: false, message: "请先登录后台。" },
    });
    render(<MomentEditor moment={null} />);
    type(titleInput(), "下雪了");
    type(contentInput(), "一觉醒来外面全白了。");

    await saveAs("发布");

    const failure = await screen.findByRole("alert");
    expect(failure).toHaveTextContent("请先登录后台。");
    const link = within(failure).getByRole("link", { name: "重新登录" });
    expect(link).toHaveAttribute(
      "href",
      "/login?returnUrl=%2Fadmin%2Fmoments%2Fedit%2F12",
    );
    expect(titleInput()).toHaveValue("下雪了");
    expect(contentInput()).toHaveValue("一觉醒来外面全白了。");
    expect(push).not.toHaveBeenCalled();
  });

  it("后端挂了：一句通用的话，内容不丢，还能接着改再试", async () => {
    stubBackend({ status: 500, body: { ok: false, message: "" } });
    render(<MomentEditor moment={null} />);
    type(titleInput(), "下雪了");
    type(contentInput(), "一觉醒来外面全白了。");

    await saveAs("发布");

    expect(alert()).toHaveTextContent("服务暂时没有响应，请稍后重试。");
    expect(titleInput()).toHaveValue("下雪了");
    expect(contentInput()).toHaveValue("一觉醒来外面全白了。");
    expect(screen.getByRole("button", { name: "发布" })).toBeEnabled();
  });

  it("记录已经不存在了：照实说", async () => {
    stubBackend({
      status: 404,
      body: { ok: false, message: "这条记录不存在。" },
    });
    render(<MomentEditor moment={existing()} />);

    await saveAs("保存并发布");

    expect(alert()).toHaveTextContent("这条记录不存在。");
  });

  it("没有 JavaScript 时给一句说明", () => {
    const { container } = render(<MomentEditor moment={null} />);

    // jsdom 不保留 noscript 里的内容，只能确认这个标签在。
    expect(container.querySelector("noscript")).toBeInTheDocument();
  });
});

describe("MomentEditor 编辑", () => {
  it("各栏照着接口预填，日期到分钟为止，状态和留言开关也对", () => {
    render(<MomentEditor moment={existing()} />);

    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent(
      "编辑这篇记录",
    );
    expect(titleInput()).toHaveValue("海边的下午");
    expect(contentInput()).toHaveValue("风很大，照片里全是笑。");
    expect(screen.getByLabelText("摘要")).toHaveValue("风很大");
    expect(screen.getByLabelText("封面图地址")).toHaveValue("/uploads/sea.jpg");
    expect(screen.getByLabelText(/^心情/)).toHaveValue("开心");
    expect(screen.getByLabelText(/^地点/)).toHaveValue("青岛");
    expect(screen.getByLabelText("发生日期")).toHaveValue("2026-12-22T15:40");
    expect(screen.getByLabelText("地址短名")).toHaveValue("seaside");
    expect(screen.getByRole("radio", { name: /^发布/ })).toBeChecked();
    expect(screen.getByRole("checkbox", { name: "允许留言" })).toBeChecked();
    // 编辑时不抢焦点：一进来就选中标题反而容易误改。
    expect(titleInput()).not.toHaveFocus();
  });

  it("摘要下面显示还剩多少字", () => {
    render(<MomentEditor moment={existing()} />);

    expect(screen.getByText("3/400")).toBeInTheDocument();
  });

  it("保存送到这一篇的接口；没碰密码框，密码就是「不改」", async () => {
    const seen = stubBackend(updated);
    render(<MomentEditor moment={existing({ hasPassword: true })} />);
    type(titleInput(), "海边的下午（改）");

    await saveAs("保存并发布");

    await waitFor(() => expect(push).toHaveBeenCalledWith("/admin/moments"));
    const call = writes(seen)[0];
    expect(call?.path).toBe("/api/v1/admin/moments/12");
    expect(bodyOf(call)).toMatchObject({
      title: "海边的下午（改）",
      momentDate: "2026-12-22T15:40",
      password: null,
      clearPassword: false,
      status: "published",
    });
    expect(vi.mocked(toast.success).mock.calls[0][0]).toBe(
      "修改已保存，已经发布。",
    );
  });

  it("页面上有一处「查看」指向前台，新标签打开；草稿没有", () => {
    render(<MomentEditor moment={existing()} />);

    const view = screen.getByRole("link", { name: "查看" });
    expect(view).toHaveAttribute("href", "/moments/seaside");
    expect(view).toHaveAttribute("target", "_blank");
  });

  it("草稿不给「查看」", () => {
    render(<MomentEditor moment={existing({ status: "draft" })} />);

    expect(screen.queryByRole("link", { name: "查看" })).toBeNull();
    expect(screen.getByRole("radio", { name: /^存为草稿/ })).toBeChecked();
    expect(
      screen.getByRole("button", { name: "存为草稿" }),
    ).toBeInTheDocument();
  });

  it("不勾允许留言，送过去的就是 false", async () => {
    const seen = stubBackend(updated);
    render(<MomentEditor moment={existing()} />);

    await userEvent.click(screen.getByRole("checkbox", { name: "允许留言" }));
    await saveAs("保存并发布");

    await waitFor(() => expect(push).toHaveBeenCalled());
    expect(bodyOf(writes(seen)[0]).allowComment).toBe(false);
  });

  it("已上锁的：不画密码框，只说「已设置」，因为接口本来就不给密码", () => {
    render(<MomentEditor moment={existing({ hasPassword: true })} />);

    expect(screen.getByText("已设置访问密码")).toBeInTheDocument();
    expect(screen.queryByLabelText("访问密码")).toBeNull();
  });

  it("更改密码：出现输入框，填了才送新的", async () => {
    const seen = stubBackend(updated);
    render(<MomentEditor moment={existing({ hasPassword: true })} />);

    await userEvent.click(screen.getByRole("button", { name: "更改密码" }));
    type(screen.getByLabelText("访问密码"), "新的暗号");
    await saveAs("保存并发布");

    await waitFor(() => expect(push).toHaveBeenCalled());
    expect(bodyOf(writes(seen)[0])).toMatchObject({
      password: "新的暗号",
      clearPassword: false,
    });
  });

  it("点开更改又决定不改：密码留空，回到「已设置」", async () => {
    render(<MomentEditor moment={existing({ hasPassword: true })} />);

    await userEvent.click(screen.getByRole("button", { name: "更改密码" }));
    type(screen.getByLabelText("访问密码"), "随手打的");
    await userEvent.click(screen.getByRole("button", { name: "不改密码" }));

    expect(screen.queryByLabelText("访问密码")).toBeNull();
    expect(screen.getByText("已设置访问密码")).toBeInTheDocument();
  });

  it("去掉密码：先说清楚后果，能反悔；保存时明说要清掉", async () => {
    const seen = stubBackend(updated);
    render(<MomentEditor moment={existing({ hasPassword: true })} />);

    await userEvent.click(screen.getByRole("button", { name: "去掉密码" }));
    expect(screen.getByText("保存后这篇记录就不再上锁。")).toBeInTheDocument();

    // 反悔。
    await userEvent.click(screen.getByRole("button", { name: "保留密码" }));
    expect(screen.queryByText("保存后这篇记录就不再上锁。")).toBeNull();
    expect(screen.getByText("已设置访问密码")).toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: "去掉密码" }));
    await saveAs("保存并发布");

    await waitFor(() => expect(push).toHaveBeenCalled());
    expect(bodyOf(writes(seen)[0])).toMatchObject({
      password: null,
      clearPassword: true,
    });
  });

  it("没上锁的记录也能直接设密码", async () => {
    const seen = stubBackend(updated);
    render(<MomentEditor moment={existing()} />);

    type(screen.getByLabelText("访问密码"), "我们的暗号");
    await saveAs("保存并发布");

    await waitFor(() => expect(push).toHaveBeenCalled());
    expect(bodyOf(writes(seen)[0])).toMatchObject({
      password: "我们的暗号",
      clearPassword: false,
    });
  });

  it("密码框是密码类型，浏览器别拿登录口令来自动填", () => {
    render(<MomentEditor moment={existing()} />);

    expect(screen.getByLabelText("访问密码")).toHaveAttribute(
      "type",
      "password",
    );
    expect(screen.getByLabelText("访问密码")).toHaveAttribute(
      "autocomplete",
      "new-password",
    );
  });

  it("上传封面：传完把地址填进封面栏", async () => {
    stubXhrUpload("/uploads/cover.png");
    const { container } = render(<MomentEditor moment={existing()} />);
    // 页面上有两个文件框：正文的拖放区和封面。只拿封面那一个。
    const picker = container.querySelector(
      'input[aria-label="选择封面图片"]',
    ) as HTMLInputElement;
    expect(picker).not.toBeNull();

    await act(async () => {
      fireEvent.change(picker, {
        target: {
          files: [new File(["bytes"], "cover.png", { type: "image/png" })],
        },
      });
    });

    await waitFor(() =>
      expect(screen.getByLabelText("封面图地址")).toHaveValue(
        "/uploads/cover.png",
      ),
    );
    expect(vi.mocked(toast.success)).toHaveBeenCalledWith("封面已换上。");
    // 选过的文件清掉：同一张再选一次也要能触发。
    expect(picker.value).toBe("");
  });
});

/** 上传走 XMLHttpRequest：这个假的会自己回话。 */
function stubXhrUpload(url: string) {
  class AutoXHR {
    upload = { addEventListener() {} };
    status = 0;
    responseText = "";
    responseType = "";
    timeout = 0;
    private handlers: Record<string, () => void> = {};
    open() {}
    setRequestHeader() {}
    addEventListener(type: string, listener: () => void) {
      this.handlers[type] = listener;
    }
    send() {
      setTimeout(() => {
        this.status = 200;
        this.responseText = JSON.stringify({ ok: true, url });
        this.handlers.load?.();
      }, 0);
    }
    abort() {}
  }
  vi.stubGlobal("XMLHttpRequest", AutoXHR);
}

describe("MomentEditor 保存的那一会儿人没停手", () => {
  const AGAIN = "保存的时候你又改了几处，还没存，记得再存一次。";

  it("编辑：不跳走，刚写的还在、算未保存；再存一次存的是新内容", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const { seen, release } = stubHeldBackend(updated, updated);
    render(<MomentEditor moment={existing()} />);
    type(titleInput(), "改好的标题");
    await saveAs("保存并发布");
    await waitFor(() => expect(writes(seen)).toHaveLength(1));

    // 保存还没回来，接着写。
    type(contentInput(), "保存的时候又写的一句。");
    await act(async () => {
      release();
    });
    await waitFor(() => expect(toast.success).toHaveBeenCalledTimes(1));
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 20));
    });

    expect(push).not.toHaveBeenCalled();
    expect(titleInput()).toHaveValue("改好的标题");
    expect(contentInput()).toHaveValue("保存的时候又写的一句。");
    expect(vi.mocked(toast.success).mock.calls[0][0]).toBe(
      `修改已保存，已经发布。${AGAIN}`,
    );
    // 这一篇在服务端已经变了：页面上跟着换新的样子。
    expect(refresh).toHaveBeenCalledTimes(1);
    expect(JSON.parse(localStorage.getItem(DRAFT_KEY) ?? "{}").content).toBe(
      "保存的时候又写的一句。",
    );

    // 刚写的还没存：离开要问。
    await userEvent.click(screen.getByRole("link", { name: "全部记录" }));
    expect(dialog()).toHaveAccessibleName("更改尚未保存");
    await userEvent.click(screen.getByRole("button", { name: "继续编辑" }));
    await waitFor(() => expect(dialog()).toBeNull());

    await saveAs("保存并发布");
    await waitFor(() => expect(writes(seen)).toHaveLength(2));
    expect(writes(seen)[1]?.path).toBe("/api/v1/admin/moments/12");
    expect(bodyOf(writes(seen)[1]).content).toBe("保存的时候又写的一句。");
    await waitFor(() => expect(push).toHaveBeenCalledWith("/admin/moments"));
  });

  it("在密码框里接着写了：留下来带到下一次保存，存下去的那次不算", async () => {
    const { seen, release } = stubHeldBackend(updated, updated);
    render(<MomentEditor moment={existing()} />);
    type(screen.getByLabelText("访问密码"), "保存前输的密码");
    await saveAs("保存并发布");
    await waitFor(() => expect(writes(seen)).toHaveLength(1));
    expect(bodyOf(writes(seen)[0]).password).toBe("保存前输的密码");

    type(screen.getByLabelText("访问密码"), "保存时又改的密码");
    await act(async () => {
      release();
    });
    await waitFor(() => expect(toast.success).toHaveBeenCalledTimes(1));
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 20));
    });

    expect(push).not.toHaveBeenCalled();
    expect(screen.getByLabelText("访问密码")).toHaveValue("保存时又改的密码");
    // 密码不进浏览器。
    expect(localStorage.getItem(DRAFT_KEY) ?? "").not.toContain(
      "保存时又改的密码",
    );
  });

  it("保存前输的密码、保存时没再动：存下之后就清空，照旧跳走", async () => {
    const seen = stubBackend(updated);
    render(<MomentEditor moment={existing()} />);
    type(screen.getByLabelText("访问密码"), "就这一个密码");
    await saveAs("保存并发布");

    await waitFor(() => expect(push).toHaveBeenCalledWith("/admin/moments"));
    expect(bodyOf(writes(seen)[0]).password).toBe("就这一个密码");
    expect(screen.getByLabelText("访问密码")).toHaveValue("");
  });

  it("新建：转到刚建的那一篇的编辑页，刚写的内容原样带过去", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const { seen, release } = stubHeldBackend(created, updated);
    const { unmount } = render(<MomentEditor moment={null} />);
    type(titleInput(), "下雪了");
    await saveAs("发布");
    await waitFor(() => expect(writes(seen)).toHaveLength(1));

    type(contentInput(), "保存的时候又写的一句。");
    await act(async () => {
      release();
    });
    await waitFor(() =>
      expect(replace).toHaveBeenCalledWith("/admin/moments/edit/41"),
    );
    expect(push).not.toHaveBeenCalled();
    expect(vi.mocked(toast.success).mock.calls[0][0]).toBe(`已发布。${AGAIN}`);
    expect(localStorage.getItem("cc-moment-draft:new")).toBeNull();
    expect(localStorage.getItem("cc-moment-draft:41")).toContain(
      "保存的时候又写的一句。",
    );

    // 到了那一篇的编辑页。路由是假的，这里手动换成它（接口给的是刚存下去的那一版）。
    unmount();
    render(
      <MomentEditor
        moment={existing({
          id: 41,
          slug: "snow",
          title: "下雪了",
          content: "",
          summary: "",
          coverUrl: "",
          mood: "",
          location: "",
          momentDate: "",
        })}
      />,
    );
    expect(titleInput()).toHaveValue("下雪了");
    expect(contentInput()).toHaveValue("保存的时候又写的一句。");
    // 是自己刚写的内容，不用再问「要不要恢复」。
    expect(screen.queryByText(/浏览器里留着一份/)).toBeNull();

    // 和服务端的不一样：算未保存。
    await userEvent.click(screen.getByRole("link", { name: "全部记录" }));
    expect(dialog()).toHaveAccessibleName("更改尚未保存");
  });

  it("带过去的内容只认一次：取走之后再打开这一篇，不会又冒出来", () => {
    carryOver(41, { ...newMomentValues(), content: "早就写过的一句。" });
    const first = render(<MomentEditor moment={existing({ id: 41 })} />);
    expect(first.getByLabelText("正文")).toHaveValue("早就写过的一句。");
    first.unmount();

    const again = render(<MomentEditor moment={existing({ id: 41 })} />);
    expect(again.getByLabelText("正文")).toHaveValue("风很大，照片里全是笑。");
  });

  it("带过去的内容只认半分钟：隔了很久才打开这一篇，不会冒出旧内容", () => {
    const later = Date.now() + 60_000;
    carryOver(41, { ...newMomentValues(), content: "隔了一分钟才来取。" });
    // 放下之后过一分钟才打开这一篇。
    const now = vi.spyOn(Date, "now").mockReturnValue(later);

    const page = render(<MomentEditor moment={existing({ id: 41 })} />);

    expect(page.getByLabelText("正文")).toHaveValue("风很大，照片里全是笑。");
    now.mockRestore();
  });

  it("在「写一篇」这一页建好了、跳转没成，再按保存：改的是刚建的那一篇，不会再建一篇", async () => {
    const seen = stubBackend(created, updated);
    render(<MomentEditor moment={null} />);
    type(titleInput(), "下雪了");
    await saveAs("发布");
    await waitFor(() => expect(push).toHaveBeenCalledWith("/admin/moments"));

    // 路由是假的，人还停在「写一篇」这一页，又改了改再保存。
    type(titleInput(), "下雪了（补了一句）");
    await saveAs("发布");

    await waitFor(() => expect(writes(seen)).toHaveLength(2));
    expect(writes(seen)[1]?.path).toBe("/api/v1/admin/moments/41");
    expect(bodyOf(writes(seen)[1]).title).toBe("下雪了（补了一句）");
    expect(vi.mocked(toast.success).mock.calls[1][0]).toBe(
      "修改已保存，已经发布。",
    );
  });

  it("保存成功后，停手的计时器不会再把这一页的内容当成草稿写回去", async () => {
    stubBackend(created);
    render(<MomentEditor moment={null} />);
    type(titleInput(), "写完马上就保存");
    await saveAs("发布");
    await waitFor(() => expect(push).toHaveBeenCalled());

    // 距离最后一次打字还不到 600 毫秒；等那个「一会儿」过去。
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 700));
    });

    expect(localStorage.getItem("cc-moment-draft:new")).toBeNull();
  });

  it("正在保存时点别的链接：对话框说清楚保存还在进行，不说「不会存」", async () => {
    const { release } = stubHeldBackend(updated);
    render(<MomentEditor moment={existing()} />);
    type(titleInput(), "改好的标题");
    await saveAs("保存并发布");
    await waitFor(() =>
      expect(screen.getAllByRole("button", { name: "正在保存…" })).toHaveLength(
        2,
      ),
    );

    await userEvent.click(screen.getByRole("link", { name: "全部记录" }));

    expect(dialog()).toHaveTextContent("正在保存。");
    expect(dialog()).toHaveTextContent("浏览器里留着一份草稿");
    expect(dialog()).not.toHaveTextContent("不会存成记录");

    await userEvent.click(screen.getByRole("button", { name: "继续编辑" }));
    await waitFor(() => expect(dialog()).toBeNull());
    await act(async () => {
      release();
    });
    await waitFor(() => expect(push).toHaveBeenCalledWith("/admin/moments"));
  });
});

describe("MomentEditor 草稿", () => {
  const draft = {
    title: "没写完的那篇",
    slug: "",
    content: "写到这里突然有事……",
    summary: "",
    coverUrl: "",
    mood: "",
    location: "",
    momentDate: "",
    status: "published",
    allowComment: true,
    savedAt: new Date(2026, 11, 25, 14, 30).getTime(),
  };

  it("浏览器里有没保存的内容：说一声，恢复后各栏回来，并且算作有改动", async () => {
    localStorage.setItem(DRAFT_KEY, JSON.stringify(draft));
    render(<MomentEditor moment={existing()} />);

    const banner = await screen.findByText(/浏览器里留着一份/);
    expect(banner).toHaveTextContent("今天 14:30");

    await userEvent.click(screen.getByRole("button", { name: "恢复" }));

    expect(titleInput()).toHaveValue("没写完的那篇");
    expect(contentInput()).toHaveValue("写到这里突然有事……");
    expect(screen.queryByText(/浏览器里留着一份/)).toBeNull();
    // 恢复来的内容和服务端的不一样：算改过，离开要问。
    await userEvent.click(screen.getByRole("link", { name: "全部记录" }));
    expect(dialog()).toHaveAccessibleName("更改尚未保存");
  });

  it("「不要了」：清掉那份草稿，页面保持服务端的内容", async () => {
    localStorage.setItem(DRAFT_KEY, JSON.stringify(draft));
    render(<MomentEditor moment={existing()} />);

    await userEvent.click(
      await screen.findByRole("button", { name: "不要了" }),
    );

    expect(localStorage.getItem(DRAFT_KEY)).toBeNull();
    expect(screen.queryByText(/浏览器里留着一份/)).toBeNull();
    expect(titleInput()).toHaveValue("海边的下午");
  });

  it("草稿和已经保存的内容一样：不打扰", async () => {
    localStorage.setItem(
      DRAFT_KEY,
      JSON.stringify({
        title: "海边的下午",
        slug: "seaside",
        content: "风很大，照片里全是笑。",
        summary: "风很大",
        coverUrl: "/uploads/sea.jpg",
        mood: "开心",
        location: "青岛",
        momentDate: "2026-12-22T15:40",
        status: "published",
        allowComment: true,
        savedAt: Date.now(),
      }),
    );
    render(<MomentEditor moment={existing()} />);

    // 等Effect那一拍过去再确认没有横幅。
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 20));
    });

    expect(screen.queryByText(/浏览器里留着一份/)).toBeNull();
  });

  it("边写边留底：停手一会儿后存进去；密码不存", async () => {
    render(<MomentEditor moment={existing()} />);
    type(titleInput(), "改了一半的标题");
    type(screen.getByLabelText("访问密码"), "绝对不能存下来的密码");

    await waitFor(
      () => expect(localStorage.getItem(DRAFT_KEY)).toContain("改了一半的标题"),
      { timeout: 2000 },
    );

    const stored = localStorage.getItem(DRAFT_KEY) ?? "";
    expect(stored).not.toContain("绝对不能存下来的密码");
    expect(stored).not.toContain("password");
    expect(JSON.parse(stored).content).toBe("风很大，照片里全是笑。");
  });

  it("新建的那一份草稿单独存，不和编辑的混", async () => {
    render(<MomentEditor moment={null} />);
    type(titleInput(), "还没想好标题");

    await waitFor(
      () =>
        expect(localStorage.getItem("cc-moment-draft:new")).toContain(
          "还没想好标题",
        ),
      { timeout: 2000 },
    );
    expect(localStorage.getItem(DRAFT_KEY)).toBeNull();
  });

  it("要离开的这一刻：还没到时间的改动也立刻留下", () => {
    render(<MomentEditor moment={existing()} />);
    type(titleInput(), "刚写了几个字还没停手");

    // 停手之前不存。
    expect(localStorage.getItem(DRAFT_KEY)).toBeNull();
    window.dispatchEvent(new Event("beforeunload", { cancelable: true }));
    expect(localStorage.getItem(DRAFT_KEY)).toContain("刚写了几个字还没停手");
  });

  it("页面被收走（手机上切走、关掉）：也一样立刻留下", () => {
    render(<MomentEditor moment={existing()} />);
    type(titleInput(), "切走之前写的");

    window.dispatchEvent(new Event("pagehide"));

    expect(localStorage.getItem(DRAFT_KEY)).toContain("切走之前写的");
  });

  it("选「不保存并离开」：走之前先把最新的内容留下", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    render(<MomentEditor moment={existing()} />);
    type(titleInput(), "写到一半就走");

    await userEvent.click(screen.getByRole("link", { name: "全部记录" }));
    await userEvent.click(screen.getByRole("button", { name: "不保存并离开" }));

    await waitFor(() => expect(push).toHaveBeenCalled());
    expect(localStorage.getItem(DRAFT_KEY)).toContain("写到一半就走");
  });

  it("页面卸载（比如拦不住的后退）：停手不到时间的改动也留下", () => {
    const { unmount } = render(<MomentEditor moment={existing()} />);
    type(titleInput(), "按了后退之前写的");

    expect(localStorage.getItem(DRAFT_KEY)).toBeNull();
    unmount();

    expect(localStorage.getItem(DRAFT_KEY)).toContain("按了后退之前写的");
  });

  it("改了又改回去、马上离开：以前的草稿跟着收走", async () => {
    const { unmount } = render(<MomentEditor moment={existing()} />);
    type(titleInput(), "改了一半");
    await waitFor(
      () => expect(localStorage.getItem(DRAFT_KEY)).toContain("改了一半"),
      { timeout: 2000 },
    );

    // 改回原样，停手的计时器还没到点就走了。
    type(titleInput(), "海边的下午");
    unmount();

    expect(localStorage.getItem(DRAFT_KEY)).toBeNull();
  });

  it("没动过就离开：不动浏览器里已有的那份草稿", () => {
    // 回来时提示「有没保存的内容」，人既没选恢复也没选不要就走了：那份草稿得留着。
    localStorage.setItem(DRAFT_KEY, JSON.stringify(draft));
    const { unmount } = render(<MomentEditor moment={existing()} />);

    unmount();

    expect(JSON.parse(localStorage.getItem(DRAFT_KEY) ?? "{}").content).toBe(
      "写到这里突然有事……",
    );
  });

  it("保存成功后草稿清掉，离开也不再问", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    stubBackend(updated);
    localStorage.setItem(DRAFT_KEY, JSON.stringify(draft));
    render(<MomentEditor moment={existing()} />);
    await userEvent.click(await screen.findByRole("button", { name: "恢复" }));
    await saveAs("保存并发布");

    await waitFor(() => expect(push).toHaveBeenCalledWith("/admin/moments"));
    expect(localStorage.getItem(DRAFT_KEY)).toBeNull();
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 20));
    });

    // 路由是假的，页面还在这儿：这时候点链接不该再问。
    await userEvent.click(screen.getByRole("link", { name: "全部记录" }));
    expect(dialog()).toBeNull();
  });
});

describe("MomentEditor 离开保护", () => {
  it("没改动时点链接不问", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    render(<MomentEditor moment={existing()} />);

    await userEvent.click(screen.getByRole("link", { name: "全部记录" }));

    expect(dialog()).toBeNull();
  });

  it("有改动时点链接先问；选「继续编辑」留下，改动还在", async () => {
    render(<MomentEditor moment={existing()} />);
    type(titleInput(), "改过的标题");

    await userEvent.click(screen.getByRole("link", { name: "全部记录" }));
    expect(dialog()).toHaveAccessibleName("更改尚未保存");
    expect(dialog()).toHaveTextContent("浏览器里留着一份草稿");

    await userEvent.click(screen.getByRole("button", { name: "继续编辑" }));

    await waitFor(() => expect(dialog()).toBeNull());
    expect(push).not.toHaveBeenCalled();
    expect(titleInput()).toHaveValue("改过的标题");
  });

  it("改了又改回去：不算有改动", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    render(<MomentEditor moment={existing()} />);
    type(titleInput(), "改了一下的标题");
    type(titleInput(), "海边的下午");

    await userEvent.click(screen.getByRole("link", { name: "全部记录" }));

    expect(dialog()).toBeNull();
  });

  it("只是动了「去掉密码」也算改动", async () => {
    render(<MomentEditor moment={existing({ hasPassword: true })} />);

    await userEvent.click(screen.getByRole("button", { name: "去掉密码" }));
    await userEvent.click(screen.getByRole("link", { name: "全部记录" }));

    expect(dialog()).toBeInTheDocument();
  });

  it("保存成功后跳转没成、人还停在这一页：再改照样算未保存", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    stubBackend(updated);
    render(<MomentEditor moment={existing()} />);
    type(titleInput(), "海边的下午（改）");
    await saveAs("保存并发布");
    await waitFor(() => expect(push).toHaveBeenCalledTimes(1));

    // 路由是假的，页面还在这儿。刚存下的那一版现在就是「原来的样子」：这时候点离开不问。
    await userEvent.click(screen.getByRole("link", { name: "全部记录" }));
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 20));
    });
    expect(dialog()).toBeNull();

    // 接着改：又算未保存了。
    type(titleInput(), "海边的下午（又改）");
    await userEvent.click(screen.getByRole("link", { name: "全部记录" }));

    expect(dialog()).toHaveAccessibleName("更改尚未保存");
  });
});
