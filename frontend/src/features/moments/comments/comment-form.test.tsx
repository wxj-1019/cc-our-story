import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { loadDraft } from "@/lib/comment-draft";
import { CommentForm } from "./comment-form";

vi.mock("next/navigation", () => ({ useRouter: vi.fn() }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

type Reply = { status: number; body: unknown };

const token: Reply = { status: 200, body: { ok: true, csrfToken: "token-1" } };
const created: Reply = {
  status: 201,
  body: { ok: true, id: 9, url: "/moments/sea#comment-9" },
};
const noName: Reply = {
  status: 422,
  body: { ok: false, message: "还没有填写称呼。" },
};
const closed: Reply = {
  status: 403,
  body: { ok: false, message: "这条记录现在不能留言。" },
};

const respond = (reply: Reply) =>
  new Response(JSON.stringify(reply.body), {
    status: reply.status,
    headers: { "content-type": "application/json" },
  });

/** 假的后端：取令牌的请求单独答复；写请求按先后依次答复，并且慢一点。 */
function stubBackend(delay: number, ...replies: Reply[]) {
  const seen: { path: string; init: RequestInit }[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (path: string, init: RequestInit = {}) => {
      await new Promise((resolve) => setTimeout(resolve, delay));
      const reply =
        path === "/api/v1/me"
          ? token
          : replies[Math.min(writes(seen).length, replies.length - 1)];
      seen.push({ path, init });
      return respond(reply);
    }),
  );
  return seen;
}

/**
 * 假的后端，但第一个写请求一直不答复，等测试放行（release）。
 * 「提交还没回来」这段时间不能用固定的毫秒数来演：机器一忙，那点时间在两次操作之间就过去了。
 */
function holdBackend(...replies: Reply[]) {
  const seen: { path: string; init: RequestInit }[] = [];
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

const writes = (seen: { path: string; init: RequestInit }[]) =>
  seen.filter((call) => call.path !== "/api/v1/me");
const lastBody = (seen: { path: string; init: RequestInit }[]) =>
  JSON.parse(String(writes(seen).at(-1)?.init.body));

type Props = Partial<Parameters<typeof CommentForm>[0]>;

function renderForm({
  slug = "sea",
  authenticated = false,
  displayName = "",
  requireMail = false,
  ...rest
}: Props = {}) {
  const refresh = vi.fn();
  vi.mocked(useRouter).mockReturnValue({ refresh } as never);
  const view = render(
    <>
      <div id="respond">
        <CommentForm
          slug={slug}
          authenticated={authenticated}
          displayName={displayName}
          requireMail={requireMail}
          {...rest}
        />
      </div>
    </>,
  );
  return { refresh, unmount: view.unmount };
}

/** 草稿是挂载之后才从浏览器里读回来填上的：等它一个节拍。 */
const settled = () =>
  act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 5));
  });

const content = () => screen.getByLabelText(/留言内容/);
const name = () => screen.getByLabelText(/名字/);
/** 提交按钮：提交中文字会变，所以按两种文字找。 */
const submit = () =>
  screen.getByRole("button", { name: /留下这句话|正在发表/ });

beforeEach(() => {
  localStorage.clear();
  // jsdom 不实现滚动，表单把视线带到留言框时会用到。
  Element.prototype.scrollIntoView = vi.fn();
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("CommentForm 的表单本身", () => {
  it("每一栏都有可读名称；没有脚本时整个表单收起来", () => {
    stubBackend(0, created);
    renderForm();

    expect(content()).toHaveAttribute("name", "text");
    expect(name()).toHaveAttribute("autocomplete", "name");
    expect(screen.getByLabelText("邮箱")).toHaveAttribute("type", "email");
    expect(screen.getByLabelText("个人网站")).toHaveAttribute("type", "url");
    expect(submit()).toHaveAttribute("type", "submit");
    expect(content().closest("form")).toHaveAttribute("data-js-only");
  });

  it("成员没有名字、邮箱、网站这些栏", () => {
    stubBackend(0, created);
    renderForm({ authenticated: true, displayName: "阿明" });

    expect(screen.queryByLabelText(/名字/)).toBeNull();
    expect(screen.queryByLabelText("邮箱")).toBeNull();
    expect(screen.getByText(/正在以/)).toHaveTextContent(
      "正在以 阿明 的身份留言。",
    );
  });

  it("快写满时提示还能写多少", () => {
    stubBackend(0, created);
    renderForm();

    expect(screen.queryByText(/还能写/)).toBeNull();
    fireEvent.change(content(), { target: { value: "字".repeat(1850) } });
    expect(screen.getByText("还能写 150 字")).toBeInTheDocument();

    fireEvent.change(content(), { target: { value: "字".repeat(2005) } });
    expect(screen.getByText("超出了 5 字")).toBeInTheDocument();
  });
});

describe("发表", () => {
  it("带着防伪令牌、把访客填的都发过去；成功后清空、让页面重新取留言", async () => {
    const seen = stubBackend(10, created);
    const { refresh } = renderForm();
    await userEvent.type(name(), " 阿客 ");
    await userEvent.type(screen.getByLabelText("邮箱"), "ke@example.com");
    await userEvent.type(screen.getByLabelText("个人网站"), "ke.example");
    await userEvent.type(content(), "这条路真的很好走。");

    await userEvent.click(submit());

    await waitFor(() => expect(refresh).toHaveBeenCalledTimes(1));
    const [post] = writes(seen);
    expect(post.path).toBe("/api/v1/moments/sea/comments");
    expect(new Headers(post.init.headers).get("x-csrf-token")).toBe("token-1");
    expect(lastBody(seen)).toEqual({
      replyTo: 0,
      author: "阿客",
      mail: "ke@example.com",
      url: "ke.example",
      text: "这条路真的很好走。",
    });
    expect(content()).toHaveValue("");
    expect(toast.success).toHaveBeenCalledWith("留言已发表");
    expect(submit()).toBeEnabled();
  });

  it("地址里的字符转义", async () => {
    const seen = stubBackend(10, created);
    renderForm({ slug: "sea side" });
    await userEvent.type(name(), "阿客");
    await userEvent.type(content(), "你好");

    await userEvent.click(submit());

    await waitFor(() =>
      expect(writes(seen)[0]?.path).toBe("/api/v1/moments/sea%20side/comments"),
    );
  });

  it("成员发表：身份由后端认，不带名字邮箱", async () => {
    const seen = stubBackend(10, created);
    renderForm({ authenticated: true, displayName: "阿明" });
    await userEvent.type(content(), "谢谢你们来过。");

    await userEvent.click(submit());

    await waitFor(() => expect(writes(seen)).toHaveLength(1));
    expect(lastBody(seen)).toEqual({
      replyTo: 0,
      author: null,
      mail: null,
      url: null,
      text: "谢谢你们来过。",
    });
  });

  it("提交期间按钮说明在做什么，连点也不会发两次", async () => {
    const { seen, release } = holdBackend(created);
    renderForm();
    await userEvent.type(name(), "阿客");
    await userEvent.type(content(), "你好");

    await userEvent.dblClick(submit());

    expect(submit()).toBeDisabled();
    expect(submit()).toHaveTextContent("正在发表…");
    await waitFor(() => expect(writes(seen)).toHaveLength(1));
    // 请求还挂着的时候怎么点都只有这一个。
    expect(writes(seen)).toHaveLength(1);

    await act(async () => {
      release();
    });
    await waitFor(() => expect(submit()).toBeEnabled());
    expect(writes(seen)).toHaveLength(1);
  });
});

describe("没发出去", () => {
  it("内容是空的：本地就拦下，不发请求", async () => {
    const seen = stubBackend(10, created);
    renderForm();
    await userEvent.type(name(), "阿客");

    await userEvent.click(submit());

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "留言内容不能为空。",
    );
    expect(writes(seen)).toHaveLength(0);
    expect(content()).toHaveFocus();
  });

  it("站点要求留邮箱而没填：提示在邮箱旁", async () => {
    const seen = stubBackend(10, created);
    renderForm({ requireMail: true });
    await userEvent.type(name(), "阿客");
    await userEvent.type(content(), "你好");

    await userEvent.click(submit());

    expect(await screen.findByRole("alert")).toHaveTextContent("请填写邮箱。");
    expect(screen.getByLabelText(/邮箱/)).toHaveAttribute(
      "aria-invalid",
      "true",
    );
    expect(writes(seen)).toHaveLength(0);
  });

  it("后端拒绝了：显示它给的那句话，标出是哪一栏，写的内容一个字不丢", async () => {
    stubBackend(10, noName);
    renderForm();
    await userEvent.type(content(), "写了一大段心里话");

    await userEvent.click(submit());

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "还没有填写称呼。",
    );
    expect(name()).toHaveAttribute("aria-invalid", "true");
    expect(name()).toHaveAttribute("aria-describedby", "comment-failure");
    expect(content()).toHaveValue("写了一大段心里话");
    expect(submit()).toBeEnabled();
  });

  it("这篇记录不能留言了：说明情况，内容还在", async () => {
    stubBackend(10, closed);
    renderForm();
    await userEvent.type(name(), "阿客");
    await userEvent.type(content(), "来晚了");

    await userEvent.click(submit());

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "这条记录现在不能留言。",
    );
    expect(content()).toHaveValue("来晚了");
    expect(name()).toHaveValue("阿客");
  });

  it("断网：按网络问题提示，内容还在", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockRejectedValue(new TypeError("Failed to fetch")),
    );
    renderForm();
    await userEvent.type(name(), "阿客");
    await userEvent.type(content(), "信号不好");

    await userEvent.click(submit());

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "网络好像不太顺畅，请检查连接后再试。",
    );
    expect(content()).toHaveValue("信号不好");
  });
});

describe("草稿：写了一半不丢", () => {
  it("输入时悄悄存进浏览器；重新打开这一篇时找回来", async () => {
    stubBackend(10, created);
    const first = renderForm();
    await userEvent.type(content(), "写到一半");
    await settled();
    expect(loadDraft("sea")).toEqual({ text: "写到一半", replyTo: null });
    first.unmount();

    renderForm();
    await settled();

    expect(content()).toHaveValue("写到一半");
    expect(screen.getByText("已找回上次没发出去的内容。")).toBeInTheDocument();
  });

  it("名字邮箱不存：草稿里只有留言内容", async () => {
    stubBackend(10, created);
    renderForm();
    await userEvent.type(name(), "阿客");
    await userEvent.type(content(), "写到一半");
    await settled();

    expect(Object.values(localStorage).join()).not.toContain("阿客");
  });

  it("「清空」把找回的草稿丢掉", async () => {
    stubBackend(10, created);
    localStorage.setItem(
      "cc-comment-draft:sea",
      JSON.stringify({ text: "昨天的", replyTo: null }),
    );
    renderForm();
    await settled();

    await userEvent.click(screen.getByRole("button", { name: "清空" }));

    expect(content()).toHaveValue("");
    expect(screen.queryByText(/已找回/)).toBeNull();
    expect(loadDraft("sea")).toBeNull();
  });

  it("发表成功后草稿跟着清掉", async () => {
    stubBackend(10, created);
    renderForm();
    await userEvent.type(name(), "阿客");
    await userEvent.type(content(), "写完了");
    await settled();
    expect(loadDraft("sea")).not.toBeNull();

    await userEvent.click(submit());
    await waitFor(() => expect(content()).toHaveValue(""));

    expect(loadDraft("sea")).toBeNull();
  });

  it("清空输入框后草稿也撤掉", async () => {
    stubBackend(10, created);
    renderForm();
    await userEvent.type(content(), "又不要了");
    await settled();
    await userEvent.clear(content());
    await settled();

    expect(loadDraft("sea")).toBeNull();
  });
});

describe("回复", () => {
  /** 列表里的「回复」链接是服务端渲染的，这里照它的样子摆一个在表单外面。 */
  function ReplyLink({
    id = 7,
    name = "阿客",
  }: { id?: number; name?: string } = {}) {
    return (
      <a
        href={`/moments/sea?replyTo=${id}#respond`}
        data-reply-to={id}
        data-reply-name={name}
      >
        回复
      </a>
    );
  }

  it("点「回复」不离开页面：表单变成回复状态，焦点来到留言框", async () => {
    stubBackend(10, created);
    renderForm({ replyNames: { 7: "阿客" } });
    render(<ReplyLink />);

    const link = screen.getByRole("link", { name: "回复" });
    const navigation = vi.fn();
    // 如果没被拦下，浏览器会去打开这个链接。
    link.addEventListener("click", navigation);

    await userEvent.click(link);

    expect(navigation).not.toHaveBeenCalled();
    expect(
      screen.getByRole("heading", { level: 3, name: "回复 @阿客" }),
    ).toBeInTheDocument();
    expect(content()).toHaveFocus();
  });

  it("回复发表时带着回复对象的编号", async () => {
    const seen = stubBackend(10, created);
    renderForm({ replyTo: { id: 7, name: "阿客" } });
    await userEvent.type(name(), "小予");
    await userEvent.type(content(), "欢迎常来");

    await userEvent.click(submit());

    await waitFor(() => expect(writes(seen)).toHaveLength(1));
    expect(lastBody(seen)).toMatchObject({ replyTo: 7, text: "欢迎常来" });
  });

  it("「取消回复」回到普通留言", async () => {
    stubBackend(10, created);
    renderForm({ replyTo: { id: 7, name: "阿客" } });

    await userEvent.click(screen.getByRole("button", { name: "取消回复" }));

    expect(
      screen.getByRole("heading", { level: 3, name: "写下想说的话" }),
    ).toBeInTheDocument();
    expect(content()).toHaveFocus();
  });

  it("回复对象也存进草稿，找回时还是回复状态", async () => {
    stubBackend(10, created);
    localStorage.setItem(
      "cc-comment-draft:sea",
      JSON.stringify({ text: "回你的", replyTo: 7 }),
    );
    renderForm({ replyNames: { 7: "阿客" } });
    await settled();

    expect(
      screen.getByRole("heading", { level: 3, name: "回复 @阿客" }),
    ).toBeInTheDocument();
  });

  it("地址里已经带着回复对象时，草稿里的回复对象不覆盖它", async () => {
    stubBackend(10, created);
    localStorage.setItem(
      "cc-comment-draft:sea",
      JSON.stringify({ text: "回你的", replyTo: 7 }),
    );
    renderForm({ replyTo: { id: 3, name: "小予" }, replyNames: { 7: "阿客" } });
    await settled();

    expect(
      screen.getByRole("heading", { level: 3, name: "回复 @小予" }),
    ).toBeInTheDocument();
  });
});
