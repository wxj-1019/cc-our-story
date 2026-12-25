import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { home } from "@/test/fixtures";
import type { Home } from "@/lib/api-types";
import {
  HeartbeatButton,
  HeartbeatProvider,
  HeartNumber,
} from "./heartbeat-context";
import type { HeartbeatReceipt } from "./heartbeat-math";

/** 和后端回包形状一致的一份回执：服务端记下了 1 下。 */
const receipt: HeartbeatReceipt = {
  ok: true,
  accepted: 1,
  limited: false,
  dailyLimit: 99,
  role: "guest",
  totals: { boy: 120, girl: 98, guest: 7 },
  self: { total: 7, today: 1, streak: 0, best: 1 },
  display: { total: 225, today: 6, streak: 1, best: 30 },
};

function stubBackend(reply: HeartbeatReceipt = receipt, status = 200) {
  const posts: { path: string; body: URLSearchParams; init: RequestInit }[] =
    [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL, init: RequestInit = {}) => {
      posts.push({
        path: String(input),
        body: new URLSearchParams(String(init.body)),
        init,
      });
      return new Response(JSON.stringify(reply), {
        status,
        headers: { "content-type": "application/json" },
      });
    }),
  );
  return posts;
}

function tree(overrides: Partial<Home["heartbeat"]> = {}, token = "token-1") {
  const value = home({ heartbeat: { ...home().heartbeat, ...overrides } });
  return (
    <HeartbeatProvider heartbeat={value.heartbeat} token={token}>
      <HeartbeatButton>
        <span>
          祝福{" "}
          <HeartNumber
            kind="guest"
            fallback={value.heartbeat.totals.guest}
            bump
          />
        </span>
      </HeartbeatButton>
      <span>
        <HeartNumber kind="today" fallback={value.heartbeat.display.today} />
      </span>
    </HeartbeatProvider>
  );
}

/** 「祝福 N」那个胶囊里的数。 */
const guestCount = () =>
  screen.getByText("祝福").textContent?.replace("祝福", "").trim();
/** 那颗心（访客是「送上」，成员是「送出」，到上限是「送达」）。 */
const heart = () => screen.getByRole("button", { name: /送/ });

afterEach(() => {
  // 先卸载组件（引擎会在卸载时补发攒着的点击），再撤掉假的后端。
  cleanup();
  vi.unstubAllGlobals();
});

describe("脚本接上之前", () => {
  it("爱心只是装饰：服务端渲染出来的 HTML 里没有按不动的按钮", () => {
    const html = renderToStaticMarkup(tree());

    expect(html).not.toContain("<button");
    expect(html).toContain("LOVE");
    // 数字照常显示，读的人和搜索引擎看到的是接口给的值。
    expect(html).toContain(">6<");
  });

  it("没有状态那一层时（单独渲染、没拿到令牌）：一直是装饰，数字用传进来的兜底值", () => {
    render(
      <HeartbeatButton>
        <HeartNumber kind="girl" fallback={98} />
      </HeartbeatButton>,
    );

    expect(screen.queryByRole("button")).toBeNull();
    expect(screen.getByText("98")).toBeInTheDocument();
  });
});

describe("接上之后", () => {
  it("是一个真正的按钮，说明随身份：访客送祝福", () => {
    stubBackend();
    render(tree());

    expect(heart()).toHaveAccessibleName("送上一句祝福");
  });

  it("成员的说明不一样", () => {
    stubBackend();
    render(tree({ role: "boy" }));

    expect(heart()).toHaveAccessibleName("送出一颗心，让对方知道你在想他");
  });

  it("触屏设备给出「轻点、长按」的提示；它不在读屏的播报区里，不会一打开就被念出来", () => {
    stubBackend();
    vi.spyOn(window, "matchMedia").mockImplementation(
      (query: string): MediaQueryList =>
        ({
          matches: query === "(hover: none)",
          media: query,
          onchange: null,
          addListener: () => {},
          removeListener: () => {},
          addEventListener: () => {},
          removeEventListener: () => {},
          dispatchEvent: () => false,
        }) as MediaQueryList,
    );
    render(tree());

    expect(screen.getByText("轻点一次 · 长按连续传递")).toBeInTheDocument();
    expect(screen.getByRole("status")).toBeEmptyDOMElement();
  });

  it("鼠标设备不显示触屏提示", () => {
    stubBackend();
    render(tree());

    expect(screen.queryByText("轻点一次 · 长按连续传递")).toBeNull();
  });
});

describe("点一下", () => {
  it("数字先加上去；停手后带着专用令牌和点击报给后端，回执来了再校准", async () => {
    const posts = stubBackend();
    render(tree());

    fireEvent.click(heart());
    fireEvent.click(heart());
    // 乐观计数：本地先加了 2。
    expect(guestCount()).toBe("8");

    await waitFor(() => expect(posts).toHaveLength(1));
    expect(posts[0].path).toBe("/api/heartbeat");
    expect(posts[0].init.method).toBe("POST");
    expect(posts[0].init.credentials).toBe("same-origin");
    expect(posts[0].init.cache).toBe("no-store");
    expect(new Headers(posts[0].init.headers).get("content-type")).toBe(
      "application/x-www-form-urlencoded",
    );
    // 心动接口用自己的令牌，不是防伪请求头。
    expect(new Headers(posts[0].init.headers).has("x-csrf-token")).toBe(false);
    expect(posts[0].body.get("_")).toBe("token-1");
    expect(posts[0].body.getAll("taps[]")).toHaveLength(2);

    // 服务端说只记上了 1 下（6 + 1 = 7），跟着校准。
    await waitFor(() => expect(guestCount()).toBe("7"));
  });

  it("连击的反馈念给读屏听", () => {
    stubBackend();
    render(tree());

    fireEvent.click(heart());
    expect(screen.getByRole("status")).toHaveTextContent("第 6 份祝福已送达");

    fireEvent.click(heart());
    expect(screen.getByRole("status")).toHaveTextContent("祝福连击 · ×2");
  });

  it("自己那一栏的数每点一下都重播一遍放大动画，别人的不动", () => {
    stubBackend();
    const value = home();
    render(
      <HeartbeatProvider heartbeat={value.heartbeat} token="token-1">
        <HeartbeatButton />
        <div>
          <span>
            想你 <HeartNumber kind="boy" fallback={120} bump />
          </span>
          <span>
            想你 <HeartNumber kind="girl" fallback={98} />
          </span>
        </div>
      </HeartbeatProvider>,
    );
    const [mine, hers] = screen
      .getAllByText("想你")
      .map((pill) => within(pill).getByText(/\d+/));

    expect(mine).not.toHaveAttribute("data-bump");
    fireEvent.click(heart());

    expect(
      screen
        .getAllByText("想你")
        .map((pill) => within(pill).getByText(/\d+/))[0],
    ).toHaveAttribute("data-bump");
    expect(hers).not.toHaveAttribute("data-bump");
  });
});

describe("到上限", () => {
  it("页面一打开就满了：按钮是「逻辑禁用」，说明里带着上限，数字来自接口而不是写死", () => {
    stubBackend();
    render(
      tree({ dailyLimit: 7, self: { total: 7, today: 7, streak: 0, best: 7 } }),
    );

    expect(heart()).toHaveAttribute("aria-disabled", "true");
    expect(heart()).toHaveAccessibleName(
      "今天的 7 份祝福已经全部送达，明天再继续",
    );

    fireEvent.click(heart());
    expect(screen.getByRole("status")).toHaveTextContent("今日祝福已达上限");
    // 访客的累计还是接口给的 6，没有多算。
    expect(guestCount()).toBe("6");
  });

  it("点满的那一刻放庆祝画面，上面的数字来自接口", async () => {
    const posts = stubBackend({
      ...receipt,
      limited: true,
      dailyLimit: 2,
      self: { total: 2, today: 2, streak: 0, best: 2 },
    });
    render(tree({ dailyLimit: 2 }));

    fireEvent.click(heart());
    expect(document.querySelector(".heart-celebration")).toBeNull();

    fireEvent.click(heart());
    const celebration = document.querySelector(".heart-celebration");
    expect(celebration).not.toBeNull();
    expect(celebration).toHaveTextContent("2 份祝福 · 愿你们长长久久");
    // 庆祝画面不给读屏看，念的是提示行里的这一句。
    expect(celebration).toHaveAttribute("aria-hidden", "true");
    expect(screen.getByRole("status")).toHaveTextContent(
      "今天的 2 份祝福已经全部送达",
    );

    await waitFor(() => expect(posts).toHaveLength(1));
    await waitFor(() =>
      expect(heart()).toHaveAttribute("aria-disabled", "true"),
    );
  });

  it("成员的庆祝词是「心动」", () => {
    stubBackend();
    render(tree({ role: "girl", dailyLimit: 1 }));

    fireEvent.click(heart());

    expect(document.querySelector(".heart-celebration")).toHaveTextContent(
      "1 次心动 · 爱你长长久久",
    );
  });
});
