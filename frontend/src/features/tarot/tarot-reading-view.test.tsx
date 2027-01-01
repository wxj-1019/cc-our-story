import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useRouter } from "next/navigation";
import { describe, expect, it, vi } from "vitest";
import { TarotFan } from "./tarot-fan";
import { TarotReadingView, spreadSummary } from "./tarot-reading-view";
import { tarotReading } from "./tarot-fixtures";

vi.mock("next/navigation", () => ({ useRouter: vi.fn() }));

describe("TarotReadingView", () => {
  it("把牌阵念成一句话给读屏，牌面本身不念", () => {
    expect(spreadSummary(tarotReading())).toBe(
      "过去：愚者，正位；现在：星星，逆位；未来：太阳，正位",
    );
  });

  it("展示问题、每个位置的牌和牌意、综合小结；逆位的牌带标签", () => {
    const { container } = render(<TarotReadingView reading={tarotReading()} />);

    expect(screen.getByText("「新的一年，我们的关系会怎么走？」")).toBeTruthy();
    expect(screen.getByText("愚者 · 正位")).toBeTruthy();
    expect(screen.getByText("星星 · 逆位")).toBeTruthy();
    expect(screen.getByText("太阳 · 正位")).toBeTruthy();
    for (const image of container.querySelectorAll(".tarot-face-art")) {
      expect(image.getAttribute("loading")).toBe("eager");
    }
    // 位置名出现两次：牌上面一次，牌意里一次
    expect(screen.getAllByText("过去")).toHaveLength(2);
    expect(screen.getByText(/^现在是「星星」（逆位）：失望/)).toBeTruthy();
    expect(
      container.querySelectorAll(".tarot-card[data-flipped]"),
    ).toHaveLength(3);
    expect(
      container.querySelectorAll("[data-slot='tarot-reveal-card']"),
    ).toHaveLength(3);
    expect(
      container.querySelectorAll(".tarot-card[data-reversed]"),
    ).toHaveLength(1);
    expect(
      screen.getByText("逆位", { selector: ".tarot-reversed-tag" }),
    ).toBeTruthy();
    expect(screen.getByText(/牌面只是一面镜子/)).toBeTruthy();
    // 整副牌用 aria-hidden 收掉了，读屏只听一句摘要
    expect(
      container.querySelector(".tarot-slots")?.getAttribute("aria-hidden"),
    ).toBe("true");
    expect(
      screen.getByText("过去：愚者，正位；现在：星星，逆位；未来：太阳，正位"),
    ).toBeTruthy();
  });

  it("没有模型也没写过解读：不出现 AI 这一块", () => {
    vi.mocked(useRouter).mockReturnValue({ refresh: vi.fn() } as never);
    render(<TarotReadingView reading={tarotReading()} aiEnabled={false} />);
    expect(screen.queryByText("AI 解读")).toBeNull();
  });

  it("有模型：出现 AI 解读的入口", () => {
    vi.mocked(useRouter).mockReturnValue({ refresh: vi.fn() } as never);
    render(<TarotReadingView reading={tarotReading()} aiEnabled />);
    expect(screen.getByRole("heading", { name: "AI 解读" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "写一段 AI 解读" })).toBeTruthy();
  });

  it("缩略版只留问题、牌和紧凑牌名，牌图仍懒加载", () => {
    const { container } = render(
      <TarotReadingView reading={tarotReading()} compact />,
    );
    expect(screen.getByText("「新的一年，我们的关系会怎么走？」")).toBeTruthy();
    expect(screen.getByText("愚者 · 正位")).toBeTruthy();
    expect(screen.getByText("星星 · 逆位")).toBeTruthy();
    expect(screen.queryByText(/^现在是「星星」/)).toBeNull();
    expect(screen.queryByText("AI 解读")).toBeNull();
    expect(
      container.querySelectorAll(".tarot-card[data-compact]"),
    ).toHaveLength(3);
    for (const image of container.querySelectorAll(".tarot-face-art")) {
      expect(image.getAttribute("loading")).toBe("lazy");
    }
  });
});

describe("TarotFan", () => {
  it("摊开 count 张背面朝上的按钮，点一下把位置交给牌阵", async () => {
    const user = userEvent.setup();
    const onPick = vi.fn();
    const { container } = render(
      <TarotFan count={22} picked={[]} onPick={onPick} />,
    );
    const fan = screen.getByRole("group", {
      name: "牌堆，共 22 张，点一张交给牌阵",
    });
    const buttons = within(fan).getAllByRole("button");
    expect(buttons).toHaveLength(22);
    expect(buttons[0]).toHaveAccessibleName("第 1 张");
    expect(
      buttons[0]!.querySelector("[data-slot='tarot-deal-card']"),
    ).not.toBeNull();
    expect(buttons[21]!.style.getPropertyValue("--tarot-deal-delay")).toBe(
      "300ms",
    );
    expect(
      container.querySelectorAll(".tarot-card[data-flipped]"),
    ).toHaveLength(0);

    await user.click(buttons[4]!);
    expect(onPick).toHaveBeenCalledWith(4);
  });

  it("点走的牌标成已选并禁用；Tab 只停一张，方向键跳过点走的", async () => {
    const user = userEvent.setup();
    render(<TarotFan count={5} picked={[1]} onPick={() => {}} />);
    const fan = screen.getByRole("group", { name: /牌堆/ });
    const buttons = within(fan).getAllByRole("button");
    expect(buttons[1]).toHaveAttribute("aria-pressed", "true");
    expect(buttons[1]).toHaveProperty("disabled", true);
    expect(buttons.filter((button) => button.tabIndex === 0)).toHaveLength(1);

    await user.tab();
    expect(document.activeElement).toBe(buttons[0]);
    await user.keyboard("{ArrowRight}");
    // 右边一张点走了，跳过去停在第 3 张
    expect(document.activeElement).toBe(buttons[2]);
    await user.keyboard("{End}");
    expect(document.activeElement).toBe(buttons[4]);
    await user.keyboard("{Home}");
    expect(document.activeElement).toBe(buttons[0]);
    await user.keyboard("{ArrowLeft}");
    // 已经在最左边，停着不动
    expect(document.activeElement).toBe(buttons[0]);
  });

  it("外部选中当前 active 牌时，Tab 落点自动移到下一张空牌", () => {
    render(<TarotFan count={4} picked={[0]} onPick={() => {}} />);
    const buttons = screen.getAllByRole("button");
    expect(buttons.filter((button) => button.tabIndex === 0)).toEqual([
      buttons[1],
    ]);
  });

  it("翻牌进行中整副牌不可点", () => {
    render(<TarotFan count={3} picked={[]} onPick={() => {}} disabled />);
    for (const button of screen.getAllByRole("button")) {
      expect(button).toHaveProperty("disabled", true);
    }
  });
});
