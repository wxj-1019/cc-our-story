import { render, waitFor } from "@testing-library/react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { WeatherData } from "@/lib/api-types";
import { WeatherGroundImpacts } from "./weather-ground-impacts";

function weather(overrides: Partial<WeatherData> = {}): WeatherData {
  return {
    ok: true,
    locationLabel: "上海",
    temperatureC: 8.5,
    apparentTemperatureC: 6.25,
    humidityPercent: 72,
    windSpeedKph: 12.4,
    wmoCode: 61,
    condition: "rain",
    conditionText: "小雨",
    intensity: 1,
    isDay: true,
    observedAt: "2025-12-31T23:20:00+00:00",
    observedAtText: "07:20",
    fetchedAt: "2026-01-01T00:00:00+00:00",
    stale: false,
    ambientEnabled: true,
    animationIntensity: "subtle",
    nearbyEnabled: true,
    ...overrides,
  };
}

function getElement<T extends Element = HTMLElement>(
  root: ParentNode,
  selector: string,
): T {
  const element = root.querySelector<T>(selector);
  expect(element, `找不到元素 ${selector}`).not.toBeNull();
  return element as T;
}

function numberVar(el: HTMLElement, name: string, unit: string): number {
  const raw = el.style.getPropertyValue(name);
  expect(raw.endsWith(unit), `${name} 应以 ${unit} 为单位，实际为 ${raw}`).toBe(
    true,
  );
  const value = Number.parseFloat(raw);
  expect(Number.isFinite(value)).toBe(true);
  return value;
}

function normalizedImpactStyles(root: ParentNode): string[] {
  return Array.from(
    root.querySelectorAll<HTMLElement>(".weather-ground-impact"),
  ).map((el) =>
    (el.getAttribute("style") ?? "")
      .split(";")
      .map((part) => part.trim())
      .filter(Boolean)
      .map((part) => part.replace(/\s*:\s*/, ":"))
      .sort()
      .join(";"),
  );
}

describe("WeatherGroundImpacts 地面撞击层", () => {
  it("渲染约定的根节点、唯一湿地带与固定 7 个地面撞击，不带 particle/scene 类名", () => {
    // 不包 WeatherProvider 直接渲染，确认组件只依赖 props。
    const { container } = render(
      <WeatherGroundImpacts
        weather={weather({
          intensity: 3,
          isDay: false,
          animationIntensity: "standard",
        })}
        paused={false}
      />,
    );

    const roots = container.querySelectorAll(".weather-ground-impacts");
    expect(roots).toHaveLength(1);
    const root = getElement(container, ".weather-ground-impacts");
    expect(root.tagName).toBe("DIV");
    expect(root.className).toBe("weather-ground-impacts");
    expect(root.getAttribute("aria-hidden")).toBe("true");
    expect(root.getAttribute("data-animated")).toBe("true");
    expect(root.getAttribute("data-paused")).toBe("false");
    expect(root.getAttribute("data-weather-force")).toBe("3");
    expect(root.getAttribute("data-day")).toBe("false");
    expect(root.getAttribute("data-intensity")).toBe("standard");
    expect(root).not.toHaveClass("weather-scene", "weather-particle");
    expect(root.querySelector(".weather-scene")).toBeNull();
    expect(root.querySelector(".weather-particle")).toBeNull();

    for (const el of [root, ...root.querySelectorAll<HTMLElement>("[class]")]) {
      for (const token of el.classList) {
        expect(token).not.toContain("particle");
        expect(token).not.toContain("scene");
      }
    }

    expect(root.children).toHaveLength(3);
    const wetness = getElement(root, ".weather-ground-wetness");
    const strikersBox = getElement(root, ".weather-ground-strikers");
    const dropsBox = getElement(root, ".weather-ground-impact-drops");
    expect(root.querySelectorAll(".weather-ground-wetness")).toHaveLength(1);
    expect(root.querySelectorAll(".weather-ground-impact-drops")).toHaveLength(
      1,
    );
    expect(wetness.tagName).toBe("SPAN");
    expect(wetness.className).toBe("weather-ground-wetness");
    expect(wetness.parentElement).toBe(root);
    expect(wetness.children).toHaveLength(0);
    expect(wetness.getAttribute("aria-hidden")).toBeNull();
    expect(dropsBox.tagName).toBe("DIV");
    expect(dropsBox.className).toBe("weather-ground-impact-drops");
    expect(dropsBox.parentElement).toBe(root);
    expect(wetness.nextElementSibling).toBe(strikersBox);
    expect(strikersBox.nextElementSibling).toBe(dropsBox);

    const strikers = strikersBox.querySelectorAll<HTMLElement>(
      ".weather-ground-striker",
    );
    expect(strikers).toHaveLength(7);
    expect(strikersBox.children).toHaveLength(7);
    strikers.forEach((striker) => {
      expect(striker.tagName).toBe("SPAN");
      expect(striker.className).toBe(
        "weather-rain-striker weather-ground-striker",
      );
      expect(striker.parentElement).toBe(strikersBox);
      expect(striker).not.toHaveClass("weather-particle", "weather-scene");
    });

    const impacts = dropsBox.querySelectorAll<HTMLElement>(
      ".weather-ground-impact",
    );
    expect(impacts).toHaveLength(7);
    expect(dropsBox.children).toHaveLength(7);
    expect(root.querySelectorAll(".weather-rain-impact")).toHaveLength(7);
    impacts.forEach((impact) => {
      expect(impact.tagName).toBe("SPAN");
      expect(impact.className).toBe(
        "weather-rain-impact weather-ground-impact",
      );
      expect(impact.parentElement).toBe(dropsBox);
      expect(impact).not.toHaveClass("weather-particle", "weather-scene");
      expect(impact.children).toHaveLength(0);
    });
  });

  it("每个地面 incoming 雨滴与同落点水花共享 x、y、duration、delay 和 opacity", () => {
    const { container } = render(
      <WeatherGroundImpacts weather={weather()} paused={false} />,
    );
    const strikers = Array.from(
      container.querySelectorAll<HTMLElement>(".weather-ground-striker"),
    );
    const impacts = Array.from(
      container.querySelectorAll<HTMLElement>(".weather-ground-impact"),
    );
    expect(strikers).toHaveLength(impacts.length);

    strikers.forEach((striker, index) => {
      const impact = impacts[index]!;
      const declarations = (striker.getAttribute("style") ?? "")
        .split(";")
        .map((part) => part.trim())
        .filter(Boolean);
      expect(declarations).toHaveLength(5);
      for (const name of ["--x", "--y", "--duration", "--delay", "--opacity"]) {
        expect(striker.style.getPropertyValue(name)).toBe(
          impact.style.getPropertyValue(name),
        );
      }
    });
  });

  it("7 个撞击的内联 CSS 变量区间合规、负延迟错相且只写自定义属性", () => {
    const { container } = render(
      <WeatherGroundImpacts weather={weather()} paused={false} />,
    );
    const impacts = Array.from(
      container.querySelectorAll<HTMLElement>(".weather-ground-impact"),
    );
    expect(impacts).toHaveLength(7);

    const vars = impacts.map((impact) => {
      const declarations = (impact.getAttribute("style") ?? "")
        .split(";")
        .map((part) => part.trim())
        .filter(Boolean);
      expect(declarations).toHaveLength(6);
      for (const declaration of declarations) {
        expect(declaration.startsWith("--")).toBe(true);
      }
      // 视觉定位/尺寸/动画属性交给 CSS，内联只给自定义变量。
      expect(impact.style.left).toBe("");
      expect(impact.style.top).toBe("");
      expect(impact.style.width).toBe("");
      expect(impact.style.height).toBe("");
      expect(impact.style.transform).toBe("");
      expect(impact.style.opacity).toBe("");

      const x = numberVar(impact, "--x", "%");
      const y = numberVar(impact, "--y", "%");
      const size = numberVar(impact, "--size", "px");
      const duration = numberVar(impact, "--duration", "s");
      const delay = numberVar(impact, "--delay", "s");
      const opacity = Number(impact.style.getPropertyValue("--opacity"));

      expect(x).toBeGreaterThanOrEqual(8);
      expect(x).toBeLessThanOrEqual(92);
      expect(y).toBeGreaterThanOrEqual(88);
      expect(y).toBeLessThanOrEqual(93);
      expect(size).toBeGreaterThanOrEqual(12);
      expect(size).toBeLessThanOrEqual(22);
      expect(duration).toBeGreaterThanOrEqual(0.9);
      expect(duration).toBeLessThanOrEqual(1.8);

      expect(delay).toBeLessThan(0);
      // 负延迟落在一个周期内，首帧即处于错开的周期相位。
      expect(Math.abs(delay)).toBeLessThan(duration);
      expect(Number.isFinite(opacity)).toBe(true);
      expect(opacity).toBeGreaterThan(0);
      expect(opacity).toBeLessThanOrEqual(1);

      return { x, y, size, duration, delay, opacity };
    });

    for (const key of [
      "x",
      "y",
      "size",
      "duration",
      "delay",
      "opacity",
    ] as const) {
      expect(new Set(vars.map((item) => item[key])).size).toBe(7);
    }
    expect(Math.max(...vars.map((item) => item.x))).toBeGreaterThanOrEqual(75);
    expect(Math.min(...vars.map((item) => item.x))).toBeLessThanOrEqual(25);
  });

  it("data-paused / force / day / intensity 随 props 同步变化且不重建节点", () => {
    const { container, rerender } = render(
      <WeatherGroundImpacts
        weather={weather({
          intensity: 1,
          isDay: true,
          animationIntensity: "subtle",
        })}
        paused={false}
      />,
    );
    const root = getElement(container, ".weather-ground-impacts");
    expect(root.getAttribute("data-paused")).toBe("false");
    expect(root.getAttribute("data-weather-force")).toBe("1");
    expect(root.getAttribute("data-day")).toBe("true");
    expect(root.getAttribute("data-intensity")).toBe("subtle");
    expect(root.getAttribute("data-animated")).toBe("true");

    const beforeImpacts = Array.from(
      container.querySelectorAll(".weather-ground-impact"),
    );
    const beforeStyles = normalizedImpactStyles(container);

    rerender(
      <WeatherGroundImpacts
        weather={weather({
          condition: "thunderstorm",
          intensity: 2,
          isDay: false,
          animationIntensity: "full",
          windSpeedKph: 36,
        })}
        paused={true}
      />,
    );
    expect(container.querySelector(".weather-ground-impacts")).toBe(root);
    expect(root.getAttribute("data-paused")).toBe("true");
    expect(root.getAttribute("data-weather-force")).toBe("2");
    expect(root.getAttribute("data-day")).toBe("false");
    expect(root.getAttribute("data-intensity")).toBe("full");
    expect(root.getAttribute("data-animated")).toBe("true");
    expect(
      Array.from(container.querySelectorAll(".weather-ground-impact")),
    ).toEqual(beforeImpacts);
    expect(normalizedImpactStyles(container)).toEqual(beforeStyles);
  });

  it("SSR 与客户端重复渲染完全确定、逐字节一致且不调用 Math.random", () => {
    const randomSpy = vi.spyOn(Math, "random");
    try {
      const input = weather({
        intensity: 2,
        isDay: false,
        animationIntensity: "standard",
      });
      const first = renderToStaticMarkup(
        <WeatherGroundImpacts weather={input} paused={false} />,
      );
      const second = renderToStaticMarkup(
        <WeatherGroundImpacts weather={input} paused={false} />,
      );
      expect(first).toBe(second);
      expect(first).toContain('class="weather-ground-impacts"');
      expect(first).toContain('aria-hidden="true"');
      expect(first).toContain('data-animated="true"');
      expect(first).toContain('data-paused="false"');
      expect(first).toContain('data-weather-force="2"');
      expect(first).toContain('data-day="false"');
      expect(first).toContain('data-intensity="standard"');
      expect(first).toContain('class="weather-ground-wetness"');
      expect(first).toContain('class="weather-ground-impact-drops"');
      expect(
        first.match(/class="weather-rain-striker weather-ground-striker"/g),
      ).toHaveLength(7);
      expect(
        first.match(/class="weather-rain-impact weather-ground-impact"/g),
      ).toHaveLength(7);
      expect(first).not.toContain("weather-particle");
      expect(first).not.toContain("weather-scene");

      const ssrDoc = new DOMParser().parseFromString(first, "text/html");
      const clientA = render(
        <WeatherGroundImpacts weather={input} paused={false} />,
      ).container;
      const clientB = render(
        <WeatherGroundImpacts weather={input} paused={false} />,
      ).container;
      expect(clientA.innerHTML).toBe(clientB.innerHTML);
      expect(normalizedImpactStyles(clientA)).toEqual(
        normalizedImpactStyles(ssrDoc),
      );
      expect(normalizedImpactStyles(clientA)).toHaveLength(7);
      expect(randomSpy).not.toHaveBeenCalled();
    } finally {
      randomSpy.mockRestore();
    }
  });

  it("不同风速、温湿度或 paused 只改根数据属性，撞击几何参数保持固定", () => {
    const base = render(
      <WeatherGroundImpacts weather={weather()} paused={false} />,
    ).container;
    const expected = normalizedImpactStyles(base);

    for (const overrides of [
      { windSpeedKph: 0 },
      { windSpeedKph: 60 },
      { intensity: 3, condition: "thunderstorm" },
      { humidityPercent: 10, temperatureC: -5 },
    ] as Partial<WeatherData>[]) {
      const markup = renderToStaticMarkup(
        <WeatherGroundImpacts weather={weather(overrides)} paused={true} />,
      );
      const doc = new DOMParser().parseFromString(markup, "text/html");
      expect(normalizedImpactStyles(doc)).toEqual(expected);
      expect(doc.querySelectorAll(".weather-ground-impact")).toHaveLength(7);
    }
  });

  it("fadeOnMount=false 新挂载直接 opacity=1；fadeOnMount=true 真实新挂载先 opacity<1 淡入再收敛到 1", async () => {
    // 对照：fadeOnMount=false 全新挂载直接停在 animate 值 1，不播淡入。
    const still = render(
      <WeatherGroundImpacts
        weather={weather({ condition: "rain" })}
        paused={false}
        fadeOnMount={false}
      />,
    );
    const stillRoot = getElement<HTMLElement>(
      still.container,
      ".weather-ground-impacts",
    );
    expect(stillRoot.style.opacity).toBe("1");
    still.unmount();

    // 全新挂载 fadeOnMount=true（不是 rerender 复用节点）：忽略该参数的实现会在此处直接为 1 而失败。
    const { container } = render(
      <WeatherGroundImpacts
        weather={weather({ condition: "thunderstorm", intensity: 3 })}
        paused={true}
        fadeOnMount={true}
      />,
    );
    const root = getElement<HTMLElement>(container, ".weather-ground-impacts");
    expect(root.className).toBe("weather-ground-impacts");
    expect(root).toHaveAttribute("data-paused", "true");
    expect(root).toHaveAttribute("data-weather-force", "3");
    expect(root).toHaveAttribute("data-animated", "true");
    expect(root.querySelectorAll(".weather-ground-impact")).toHaveLength(7);
    expect(container.querySelector(".weather-rain-impacts")).toBeNull();

    const firstOpacity = Number(root.style.opacity);
    expect(firstOpacity).toBeGreaterThanOrEqual(0);
    expect(firstOpacity).toBeLessThan(1);

    const samples: number[] = [firstOpacity];
    await waitFor(
      () => {
        const current = Number(root.style.opacity);
        samples.push(current);
        expect(current).toBe(1);
      },
      { timeout: 2000 },
    );
    expect(samples.some((value) => value < 1)).toBe(true);
    expect(samples.at(-1)).toBe(1);
    expect(root.className).toBe("weather-ground-impacts");
    expect(root).toHaveAttribute("data-paused", "true");
  }, 10000);
});
