import { act, fireEvent, render, screen } from "@testing-library/react";
import { useRouter } from "next/navigation";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { tarotReading } from "./tarot-fixtures";
import { TarotAiPanel } from "./tarot-ai-panel";

vi.mock("next/navigation", () => ({ useRouter: vi.fn() }));

const refresh = vi.fn();

function stubBackend(
  answer: (
    path: string,
    init: RequestInit,
  ) => { status: number; body: unknown },
) {
  const seen: string[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (path: string, init: RequestInit = {}) => {
      seen.push(`${init.method ?? "GET"} ${path}`);
      const result =
        path === "/api/v1/me"
          ? { status: 200, body: { ok: true, csrfToken: "token-1" } }
          : answer(path, init);
      return new Response(JSON.stringify(result.body), {
        status: result.status,
        headers: { "content-type": "application/json" },
      });
    }),
  );
  return seen;
}

// 没特别说就是「还在写」。
const response = (
  overrides: Partial<ReturnType<typeof tarotReading>> = {},
) => ({
  status: 200,
  body: {
    reading: tarotReading({ aiStatus: "pending", ...overrides }),
    aiEnabled: true,
    ok: true,
  },
});

beforeEach(() => {
  // 假时钟下点击用 fireEvent：user-event 自己的等待会和假时钟缠在一起。
  vi.useFakeTimers();
  refresh.mockReset();
  vi.mocked(useRouter).mockReturnValue({ refresh } as never);
});

afterEach(() => {
  vi.useRealTimers();
});

/** 往前拨 n 轮（每轮 4 秒），每拨一轮都让 React 把状态更新和 effect 跑完。 */
async function poll(times = 1) {
  for (let index = 0; index < times; index++) {
    await act(async () => {
      await vi.advanceTimersByTimeAsync(4000);
    });
  }
}

describe("TarotAiPanel", () => {
  it("排队中：显示占位，每 4 秒读一次记录，写好后正文出现并刷新页面", async () => {
    let calls = 0;
    const seen = stubBackend(() => {
      calls++;
      return response(
        calls >= 2
          ? {
              aiStatus: "ready",
              aiText: "模型写的一段解读。",
              aiUpdatedAt: "2026-12-30 20:31",
            }
          : {},
      );
    });
    render(
      <TarotAiPanel
        reading={tarotReading({ aiStatus: "pending" })}
        aiEnabled
      />,
    );

    expect(screen.getByRole("status")).toHaveTextContent(
      "AI 解读正在写，写好后会自动出现在这里。",
    );
    expect(seen).toHaveLength(0);

    await poll();
    expect(seen).toEqual(["GET /api/v1/tarot/readings/1"]);
    expect(screen.getByRole("status")).toBeTruthy();

    await poll();
    expect(seen).toHaveLength(2);
    expect(screen.getByRole("status")).toHaveTextContent("AI 解读已写好");
    expect(screen.getByText("模型写的一段解读。")).toBeTruthy();
    expect(screen.getByText(/2026-12-30 20:31 写好/)).toBeTruthy();
    expect(refresh).toHaveBeenCalledTimes(1);

    // 写好以后不再读
    await poll(3);
    expect(seen).toHaveLength(2);
  });

  it("读了两分钟还没写好：停下来告诉页面主人，可以再等等", async () => {
    const seen = stubBackend(() => response());
    render(
      <TarotAiPanel
        reading={tarotReading({ aiStatus: "pending" })}
        aiEnabled
      />,
    );

    await poll(30);
    expect(seen).toHaveLength(30);
    expect(screen.getByRole("status")).toHaveTextContent(
      "解读还在写，过一会儿刷新页面看看。",
    );

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "再等等" }));
    });
    await poll();
    expect(seen).toHaveLength(31);
  });

  it("已经写好的直接显示正文，不去读记录", () => {
    const seen = stubBackend(() => response());
    render(
      <TarotAiPanel
        reading={tarotReading({
          aiStatus: "ready",
          aiText: "写好的。",
          aiUpdatedAt: "2026-12-30 20:31",
        })}
        aiEnabled={false}
      />,
    );
    expect(screen.getByText("写好的。")).toBeTruthy();
    expect(seen).toHaveLength(0);
  });

  it("写失败的可以重试：重新安排后继续等", async () => {
    const seen = stubBackend((path, init) => {
      if (init.method === "POST") {
        return {
          status: 202,
          body: {
            reading: tarotReading({ aiStatus: "pending" }),
            aiEnabled: true,
            ok: true,
          },
        };
      }
      void path;
      return response({ aiStatus: "ready", aiText: "第二次写成了。" });
    });
    render(
      <TarotAiPanel reading={tarotReading({ aiStatus: "failed" })} aiEnabled />,
    );
    expect(screen.getByText("这一次没有写成解读，牌义不受影响。")).toBeTruthy();

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "再试一次" }));
    });
    expect(seen).toEqual([
      "GET /api/v1/me",
      "POST /api/v1/tarot/readings/1/interpret",
    ]);
    expect(screen.getByRole("status")).toBeTruthy();

    await poll(2);
    expect(screen.getByText("第二次写成了。")).toBeTruthy();
  });

  it("还没有安排过、而且有模型：给一个写一段的入口", async () => {
    stubBackend((_path, init) =>
      init.method === "POST"
        ? {
            status: 202,
            body: {
              reading: tarotReading({ aiStatus: "pending" }),
              aiEnabled: true,
              ok: true,
            },
          }
        : response(),
    );
    render(
      <TarotAiPanel reading={tarotReading({ aiStatus: "none" })} aiEnabled />,
    );
    expect(screen.getByRole("button", { name: "写一段 AI 解读" })).toBeTruthy();

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "写一段 AI 解读" }));
    });
    expect(screen.getByRole("status")).toBeTruthy();
  });

  it("没有模型、也没写过：什么都不显示", () => {
    stubBackend(() => response());
    const { container } = render(
      <TarotAiPanel
        reading={tarotReading({ aiStatus: "none" })}
        aiEnabled={false}
      />,
    );
    expect(container).toBeEmptyDOMElement();
  });

  it("重新安排被拒绝时把后端的话原样告诉页面主人", async () => {
    stubBackend(() => ({
      status: 429,
      body: {
        message: "这一天的 AI 解读已经写了 10 段，明天再来吧。",
        ok: false,
      },
    }));
    render(
      <TarotAiPanel reading={tarotReading({ aiStatus: "failed" })} aiEnabled />,
    );

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "再试一次" }));
    });
    expect(screen.getByRole("alert")).toHaveTextContent("明天再来吧");
  });
});
