import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useRouter } from "next/navigation";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { TAROT_SPREADS, tarotReading } from "./tarot-fixtures";
import { TarotDrawPanel } from "./tarot-draw-panel";

vi.mock("next/navigation", () => ({ useRouter: vi.fn() }));

const refresh = vi.fn();

type Seen = { path: string; method: string; body: Record<string, unknown> };

function stubBackend(
  respond: (
    path: string,
    init: RequestInit,
  ) => { status: number; body: unknown },
) {
  const seen: Seen[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (path: string, init: RequestInit = {}) => {
      const body = init.body
        ? (JSON.parse(String(init.body)) as Record<string, unknown>)
        : {};
      seen.push({ path, method: init.method ?? "GET", body });
      const answer =
        path === "/api/v1/me"
          ? { status: 200, body: { ok: true, csrfToken: "token-1" } }
          : respond(path, init);
      return new Response(JSON.stringify(answer.body), {
        status: answer.status,
        headers: { "content-type": "application/json" },
      });
    }),
  );
  return seen;
}

const happy = () =>
  stubBackend((path, init) => {
    if (path === "/api/v1/tarot/shuffles") {
      return {
        status: 200,
        body: { shuffleId: "abc", cardCount: 22, ok: true },
      };
    }
    if (path === "/api/v1/tarot/readings" && init.method === "POST") {
      return { status: 201, body: { id: 7, ok: true } };
    }
    if (path === "/api/v1/tarot/readings/7") {
      return {
        status: 200,
        body: { reading: tarotReading({ id: 7 }), aiEnabled: false, ok: true },
      };
    }
    return { status: 404, body: { message: "没有这一次占卜。", ok: false } };
  });

beforeEach(() => {
  refresh.mockReset();
  vi.mocked(useRouter).mockReturnValue({ refresh } as never);
});

describe("TarotDrawPanel", () => {
  it("展示牌阵说明与当前将抽数量", async () => {
    const { container } = render(
      <TarotDrawPanel spreads={TAROT_SPREADS} aiEnabled={false} />,
    );

    expect(
      container.querySelector("[data-slot='tarot-ask-atmosphere']"),
    ).not.toBeNull();
    expect(container.querySelectorAll("[data-spread-glyph]")).toHaveLength(
      TAROT_SPREADS.length,
    );
    expect(
      container.querySelectorAll(
        "[data-spread-glyph] a, [data-spread-glyph] button",
      ),
    ).toHaveLength(0);
    expect(container.querySelector("[data-stage-kicker]")).toHaveTextContent(
      "QUESTION RITUAL",
    );
    expect(
      container
        .querySelector("[data-stage-kicker]")
        ?.getAttribute("aria-hidden"),
    ).toBe("true");
    expect(
      screen.getAllByText("一个问题，一张牌，看看此刻的提示。").length,
    ).toBeGreaterThan(0);
    expect(
      screen.getByText("过去、现在、未来，三张牌看一件事的来路和去处。"),
    ).toBeTruthy();
    expect(screen.getByText(/将抽 1 张/)).toBeTruthy();

    await userEvent.click(screen.getByRole("radio", { name: /时间之流/ }));
    expect(screen.getByText(/将抽 3 张/)).toBeTruthy();
  });

  it("洗牌 → 点满 → 翻牌：请求体带着洗牌编号、问题和位置，成功后展示结果并刷新页面", async () => {
    const seen = happy();
    render(<TarotDrawPanel spreads={TAROT_SPREADS} aiEnabled={false} />);

    expect(screen.getByRole("form")).toBeTruthy();
    await userEvent.type(
      screen.getByRole("textbox", { name: /想问什么/ }),
      " 新的一年会怎么走？ ",
    );
    await userEvent.click(screen.getByRole("radio", { name: /时间之流/ }));
    await userEvent.click(screen.getByRole("button", { name: /洗牌/ }));

    const fan = await screen.findByRole("group", { name: /牌堆，共 22 张/ });
    expect(seen.at(-1)).toEqual({
      path: "/api/v1/tarot/shuffles",
      method: "POST",
      body: {},
    });
    expect(within(fan).getAllByRole("button")).toHaveLength(22);
    // 没点满之前翻牌是灰的
    expect(screen.getByRole("button", { name: "翻牌" })).toHaveProperty(
      "disabled",
      true,
    );

    const cards = within(fan).getAllByRole("button");
    await userEvent.click(cards[3]!);
    await userEvent.click(cards[10]!);
    expect(screen.getByRole("button", { name: "第 4 张，已选" })).toBeTruthy();
    await userEvent.click(cards[17]!);
    expect(await screen.findByText("已选满 3 张，可以翻牌了。")).toBeTruthy();

    await userEvent.click(screen.getByRole("button", { name: "翻牌" }));

    const draw = seen.find(
      (call) =>
        call.path === "/api/v1/tarot/readings" && call.method === "POST",
    );
    expect(draw?.body).toEqual({
      shuffleId: "abc",
      question: "新的一年会怎么走？",
      spread: "timeline",
      picks: [3, 10, 17],
    });
    expect(
      await screen.findByText(/^过去是「愚者」（正位）：新的开始/),
    ).toBeTruthy();
    expect(screen.getByText("再占一次")).toBeTruthy();
    expect(refresh).toHaveBeenCalled();
    // 牌堆没了，结果里有三张牌；它们先背面朝上，下一帧才翻开
    expect(screen.queryByRole("group", { name: /牌堆/ })).toBeNull();
    await waitFor(() =>
      expect(
        document.querySelectorAll(".tarot-card[data-flipped]"),
      ).toHaveLength(3),
    );
  });

  it("点过的牌不能再点，点满以后牌堆整个不可点", async () => {
    happy();
    render(<TarotDrawPanel spreads={TAROT_SPREADS} aiEnabled={false} />);
    await userEvent.click(screen.getByRole("button", { name: /洗牌/ }));

    const fan = await screen.findByRole("group", { name: /牌堆/ });
    const cards = within(fan).getAllByRole("button");
    await userEvent.click(cards[5]!);
    expect(cards[5]).toHaveProperty("disabled", true);
    expect(screen.getByRole("button", { name: "翻牌" })).toHaveProperty(
      "disabled",
      false,
    );
    // 默认是一牌阵：点满一张后其余的牌都点不动
    expect(cards[6]).toHaveProperty("disabled", true);
    expect(screen.getByRole("button", { name: "帮我选" })).toHaveProperty(
      "disabled",
      true,
    );
  });

  it("翻牌前可以撤回上一张，牌堆位置恢复可选", async () => {
    happy();
    render(<TarotDrawPanel spreads={TAROT_SPREADS} aiEnabled={false} />);
    await userEvent.click(screen.getByRole("radio", { name: /时间之流/ }));
    await userEvent.click(screen.getByRole("button", { name: /洗牌/ }));

    const fan = await screen.findByRole("group", { name: /牌堆/ });
    const card = within(fan).getAllByRole("button")[2]!;
    await userEvent.click(card);
    expect(card).toHaveAttribute("aria-pressed", "true");

    await userEvent.click(screen.getByRole("button", { name: "撤回上一张" }));
    expect(card).toHaveAttribute("aria-pressed", "false");
    expect(card).toHaveProperty("disabled", false);
    expect(screen.getByRole("button", { name: "翻牌" })).toHaveProperty(
      "disabled",
      true,
    );
  });

  it("帮我选在剩下的牌里随机补满，不重复、不越过已经点过的", async () => {
    happy();
    render(<TarotDrawPanel spreads={TAROT_SPREADS} aiEnabled={false} />);
    await userEvent.click(screen.getByRole("radio", { name: /心与君/ }));
    await userEvent.click(screen.getByRole("button", { name: /洗牌/ }));

    const fan = await screen.findByRole("group", { name: /牌堆/ });
    const cards = within(fan).getAllByRole("button");
    await userEvent.click(cards[2]!);
    await userEvent.click(screen.getByRole("button", { name: "帮我选" }));

    const taken = cards.filter(
      (card) => card.getAttribute("aria-pressed") === "true",
    );
    expect(taken).toHaveLength(3);
    expect(taken.map((card) => card.getAttribute("aria-label"))).toContain(
      "第 3 张，已选",
    );
    expect(new Set(taken).size).toBe(3);
    expect(screen.getByRole("button", { name: "翻牌" })).toHaveProperty(
      "disabled",
      false,
    );
  });

  it("问题太长时本地就拦下，不发洗牌请求", async () => {
    const seen = happy();
    render(<TarotDrawPanel spreads={TAROT_SPREADS} aiEnabled={false} />);
    await userEvent.type(
      screen.getByRole("textbox", { name: /想问什么/ }),
      "问".repeat(201),
    );
    await userEvent.click(screen.getByRole("button", { name: /洗牌/ }));

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "问题不能超过 200 个字",
    );
    expect(seen.filter((call) => call.path !== "/api/v1/me")).toHaveLength(0);
  });

  it("保存成功但读取失败：保留这次记录，重试读取不会重复创建", async () => {
    let reads = 0;
    const seen = stubBackend((path, init) => {
      if (path === "/api/v1/tarot/shuffles") {
        return {
          status: 200,
          body: { shuffleId: "abc", cardCount: 22, ok: true },
        };
      }
      if (path === "/api/v1/tarot/readings" && init.method === "POST") {
        return { status: 201, body: { id: 7, ok: true } };
      }
      if (path === "/api/v1/tarot/readings/7") {
        reads++;
        return reads === 1
          ? { status: 500, body: { message: "暂时读不到。", ok: false } }
          : {
              status: 200,
              body: {
                reading: tarotReading({ id: 7 }),
                aiEnabled: false,
                ok: true,
              },
            };
      }
      return { status: 404, body: { message: "没有这一次占卜。", ok: false } };
    });
    render(<TarotDrawPanel spreads={TAROT_SPREADS} aiEnabled={false} />);
    await userEvent.click(screen.getByRole("button", { name: /洗牌/ }));
    const fan = await screen.findByRole("group", { name: /牌堆/ });
    await userEvent.click(within(fan).getAllByRole("button")[0]!);
    await userEvent.click(screen.getByRole("button", { name: "翻牌" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("已经保存");
    await userEvent.click(screen.getByRole("button", { name: "重新读取牌面" }));
    expect(
      await screen.findByText(/^过去是「愚者」（正位）：新的开始/),
    ).toBeTruthy();
    expect(
      seen.filter(
        (call) =>
          call.path === "/api/v1/tarot/readings" && call.method === "POST",
      ),
    ).toHaveLength(1);
  });

  it("这副牌用过了（409）：牌堆收起，只能重新洗牌", async () => {
    stubBackend((path, init) => {
      if (path === "/api/v1/tarot/shuffles") {
        return {
          status: 200,
          body: { shuffleId: "abc", cardCount: 22, ok: true },
        };
      }
      if (path === "/api/v1/tarot/readings" && init.method === "POST") {
        return {
          status: 409,
          body: {
            message: "这副牌已经抽过或者放得太久了，重新洗一次吧。",
            ok: false,
          },
        };
      }
      return { status: 404, body: {} };
    });
    render(<TarotDrawPanel spreads={TAROT_SPREADS} aiEnabled={false} />);
    await userEvent.click(screen.getByRole("button", { name: /洗牌/ }));

    const fan = await screen.findByRole("group", { name: /牌堆/ });
    await userEvent.click(within(fan).getAllByRole("button")[0]!);
    await userEvent.click(screen.getByRole("button", { name: "翻牌" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("重新洗一次吧");
    expect(screen.queryByRole("group", { name: /牌堆/ })).toBeNull();
    expect(screen.queryByText("已选满 1 张，可以翻牌了。")).toBeNull();
    expect(screen.queryByText(/点「翻牌」/)).toBeNull();
    expect(screen.getByRole("button", { name: "重新洗牌" })).toBeTruthy();
  });

  it("后端没给洗牌编号时不渲染空的牌堆", async () => {
    stubBackend((path) =>
      path === "/api/v1/tarot/shuffles"
        ? { status: 200, body: { shuffleId: "", cardCount: 0, ok: true } }
        : { status: 404, body: {} },
    );
    render(<TarotDrawPanel spreads={TAROT_SPREADS} aiEnabled={false} />);
    await userEvent.click(screen.getByRole("button", { name: /洗牌/ }));

    await waitFor(() =>
      expect(screen.getByRole("button", { name: "重新洗牌" })).toBeTruthy(),
    );
    expect(screen.queryByRole("group", { name: /牌堆/ })).toBeNull();
  });

  it("再占一次回到提问表单，牌阵和问题保留给下一次", async () => {
    happy();
    render(<TarotDrawPanel spreads={TAROT_SPREADS} aiEnabled={false} />);
    await userEvent.click(screen.getByRole("button", { name: /洗牌/ }));
    await userEvent.click(screen.getByRole("button", { name: "帮我选" }));
    await userEvent.click(screen.getByRole("button", { name: "翻牌" }));
    await screen.findByText("再占一次");

    await userEvent.click(screen.getByRole("button", { name: "再占一次" }));

    expect(screen.getByRole("button", { name: /洗牌/ })).toBeTruthy();
    expect(screen.getByRole("textbox", { name: /想问什么/ })).toHaveFocus();
    expect(screen.getByRole("radio", { name: /一牌/ })).toHaveProperty(
      "checked",
      true,
    );
  });
});
