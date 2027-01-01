import { act, render } from "@testing-library/react";
import { useReducedMotion } from "motion/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useOptionalWeather } from "@/features/weather/weather-context";
import { RitualAtmosphere } from "./tarot-ritual-atmosphere";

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

beforeEach(() => {
  vi.mocked(useReducedMotion).mockReturnValue(false);
  vi.mocked(useOptionalWeather).mockReturnValue(weather());
});

describe("RitualAtmosphere", () => {
  it("星盘有十二刻度、月相与固定星尘，全部装饰对读屏和键盘隐藏", () => {
    const { container } = render(<RitualAtmosphere />);
    const root = container.querySelector("[data-slot='tarot-ask-atmosphere']")!;
    expect(root.getAttribute("aria-hidden")).toBe("true");
    expect(root.getAttribute("data-animated")).toBe("true");
    expect(root.querySelectorAll("[data-zodiac-tick]")).toHaveLength(12);
    expect(root.querySelectorAll("[data-moon-phase]")).toHaveLength(1);
    expect(root.querySelectorAll("[data-ritual-star]")).toHaveLength(10);
    expect(root.querySelectorAll("a, button, input")).toHaveLength(0);
  });

  it("减少动态时直接呈现静态星盘", () => {
    vi.mocked(useReducedMotion).mockReturnValue(true);
    const { container } = render(<RitualAtmosphere />);
    expect(
      container
        .querySelector("[data-slot='tarot-ask-atmosphere']")
        ?.getAttribute("data-animated"),
    ).toBe("false");
  });

  it("明确关闭环境动画才停用；天气暂不可用仍可运行", () => {
    vi.mocked(useOptionalWeather).mockReturnValue(weather(false));
    const off = render(<RitualAtmosphere />);
    expect(
      off.container
        .querySelector("[data-slot='tarot-ask-atmosphere']")
        ?.getAttribute("data-animated"),
    ).toBe("false");
    off.unmount();

    vi.mocked(useOptionalWeather).mockReturnValue({
      weather: null,
      paused: false,
    } as never);
    const available = render(<RitualAtmosphere />);
    expect(
      available.container
        .querySelector("[data-slot='tarot-ask-atmosphere']")
        ?.getAttribute("data-animated"),
    ).toBe("true");
  });

  it("离屏只暂停，不卸载星盘与星尘", () => {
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
    const { container } = render(<RitualAtmosphere />);
    const root = container.querySelector("[data-slot='tarot-ask-atmosphere']")!;

    act(() => observe([{ isIntersecting: false }]));
    expect(root.getAttribute("data-paused")).toBe("true");
    expect(root.querySelectorAll("[data-zodiac-tick]")).toHaveLength(12);
    expect(root.querySelectorAll("[data-ritual-star]")).toHaveLength(10);

    act(() => observe([{ isIntersecting: true }]));
    expect(root.getAttribute("data-paused")).toBe("false");
  });
});
