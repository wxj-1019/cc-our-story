import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { useReducedMotion } from "motion/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useOptionalWeather } from "@/features/weather/weather-context";
import { TarotHero } from "./tarot-hero";

vi.mock("motion/react", () => ({ useReducedMotion: vi.fn() }));
vi.mock("@/features/weather/weather-context", () => ({
  useOptionalWeather: vi.fn(),
}));
vi.mock("@/lib/use-hydrated", () => ({
  useHydrated: () => true,
  useTouchScreen: () => false,
}));

function weather(ambientEnabled = true, paused = false) {
  return { weather: { ambientEnabled }, paused } as never;
}

function finePointer(matches: boolean) {
  vi.spyOn(window, "matchMedia").mockImplementation((query: string) => ({
    matches: query === "(hover: hover) and (pointer: fine)" ? matches : false,
    media: query,
    onchange: null,
    addListener: vi.fn(),
    removeListener: vi.fn(),
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    dispatchEvent: vi.fn(),
  }));
}

beforeEach(() => {
  vi.mocked(useReducedMotion).mockReturnValue(false);
  vi.mocked(useOptionalWeather).mockReturnValue(weather());
  finePointer(true);
});

describe("TarotHero", () => {
  it("用三张真实牌组成装饰星轨，保留唯一 h1 与占卜入口", () => {
    const { container } = render(<TarotHero todayStatus="今日已抽「星星」" />);

    expect(
      screen.getByRole("heading", { level: 1, name: "塔罗占卜" }),
    ).toBeTruthy();
    expect(screen.getByText("今日已抽「星星」")).toBeTruthy();
    expect(screen.getByRole("link", { name: "开始占卜" })).toHaveAttribute(
      "href",
      "#tarot-ritual",
    );
    const deck = container.querySelector("[data-slot='tarot-hero-deck']");
    expect(deck?.getAttribute("aria-hidden")).toBe("true");
    expect(deck?.querySelectorAll(".tarot-card[data-flipped]")).toHaveLength(3);
    expect(deck?.querySelectorAll("a, button")).toHaveLength(0);
    expect(
      container
        .querySelector("[data-slot='tarot-hero']")
        ?.getAttribute("data-animated"),
    ).toBe("true");
  });

  it("精确指针下只给装饰牌阵写视差变量", async () => {
    const { container } = render(<TarotHero />);
    const hero = container.querySelector("[data-slot='tarot-hero']")!;
    fireEvent.pointerMove(hero, {
      clientX: 180,
      clientY: 90,
      pointerType: "mouse",
    });

    await waitFor(() => {
      const deck = container.querySelector<HTMLElement>(
        "[data-slot='tarot-hero-deck']",
      )!;
      expect(deck.style.getPropertyValue("--hero-ry")).not.toBe("");
      expect(deck.style.getPropertyValue("--hero-rx")).not.toBe("");
    });
  });

  it("减少动态时不启用循环，也不响应指针视差", () => {
    vi.mocked(useReducedMotion).mockReturnValue(true);
    const { container } = render(<TarotHero />);
    const hero = container.querySelector("[data-slot='tarot-hero']")!;
    expect(hero.getAttribute("data-animated")).toBe("false");

    fireEvent.pointerMove(hero, {
      clientX: 180,
      clientY: 90,
      pointerType: "mouse",
    });
    const deck = container.querySelector<HTMLElement>(
      "[data-slot='tarot-hero-deck']",
    )!;
    expect(deck.style.getPropertyValue("--hero-ry")).toBe("");
  });

  it("环境动画关闭时停用星轨循环", () => {
    vi.mocked(useOptionalWeather).mockReturnValue(weather(false));
    const { container } = render(<TarotHero />);
    expect(
      container
        .querySelector("[data-slot='tarot-hero']")
        ?.getAttribute("data-animated"),
    ).toBe("false");
  });

  it("天气暂不可用不等于关闭动画，塔罗仪式仍可运行", () => {
    vi.mocked(useOptionalWeather).mockReturnValue({
      weather: null,
      paused: false,
    } as never);
    const { container } = render(<TarotHero />);
    expect(
      container
        .querySelector("[data-slot='tarot-hero']")
        ?.getAttribute("data-animated"),
    ).toBe("true");
  });

  it("离屏时只暂停动画，不卸载装饰牌", () => {
    let observe!: (entries: Array<{ isIntersecting: boolean }>) => void;
    vi.stubGlobal(
      "IntersectionObserver",
      class {
        constructor(
          callback: (entries: Array<{ isIntersecting: boolean }>) => void,
        ) {
          observe = callback;
        }
        observe = vi.fn();
        disconnect = vi.fn();
        unobserve = vi.fn();
      },
    );
    const { container } = render(<TarotHero />);
    const hero = container.querySelector("[data-slot='tarot-hero']")!;
    const deck = container.querySelector("[data-slot='tarot-hero-deck']")!;

    act(() => observe([{ isIntersecting: false }]));
    expect(hero.getAttribute("data-paused")).toBe("true");
    expect(deck.querySelectorAll(".tarot-card")).toHaveLength(3);

    act(() => observe([{ isIntersecting: true }]));
    expect(hero.getAttribute("data-paused")).toBe("false");
  });
});
