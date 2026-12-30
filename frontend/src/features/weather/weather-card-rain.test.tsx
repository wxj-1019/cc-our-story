import { render } from "@testing-library/react";
import { renderToStaticMarkup, renderToString } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { WeatherCardRain } from "./weather-card-rain";

function getElement<T extends HTMLElement = HTMLElement>(
  parent: ParentNode,
  selector: string,
): T {
  const el = parent.querySelector<T>(selector);
  expect(el, `找不到元素 ${selector}`).not.toBeNull();
  return el as T;
}

function declarationsOf(el: HTMLElement): string[] {
  return (el.getAttribute("style") ?? "")
    .split(";")
    .map((part) => part.trim())
    .filter(Boolean);
}

function cssVar(el: HTMLElement, name: string): string {
  return el.style.getPropertyValue(name).trim();
}

function numberFrom(value: string, unit?: string): number {
  if (unit) expect(value.endsWith(unit)).toBe(true);
  const raw = unit ? value.slice(0, -unit.length) : value;
  expect(raw).toMatch(/^-?\d+(?:\.\d+)?$/);
  const num = Number(raw);
  expect(Number.isFinite(num)).toBe(true);
  return num;
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe("WeatherCardRain 卡片顶缘雨点撞击", () => {
  it("无 Provider 直接渲染：湿痕 + 6 incoming 雨丝 + 6 撞击 + 2 水流，层级固定", () => {
    const { container } = render(<WeatherCardRain />);

    const roots = container.querySelectorAll(".weather-card-rain");
    expect(roots).toHaveLength(1);
    const root = getElement(container, ".weather-card-rain");
    expect(root.tagName).toBe("DIV");
    expect(root.className).toBe("weather-card-rain");
    expect(root.getAttribute("aria-hidden")).toBe("true");
    expect(root.parentElement).toBe(container);

    // 湿痕、incoming 雨丝、撞击层、水流层顺序固定。
    expect(root.children).toHaveLength(4);
    const wetness = root.children[0] as HTMLElement;
    const strikersBox = root.children[1] as HTMLElement;
    const impactsBox = root.children[2] as HTMLElement;
    const runoffsBox = root.children[3] as HTMLElement;

    expect(wetness.tagName).toBe("SPAN");
    expect(wetness.className).toBe("weather-card-rain-wetness");
    expect(wetness.parentElement).toBe(root);

    expect(strikersBox.className).toBe("weather-card-rain-strikers");
    expect(strikersBox.children).toHaveLength(6);
    for (const striker of Array.from(strikersBox.children)) {
      expect(striker.tagName).toBe("SPAN");
      expect(striker.className).toBe(
        "weather-rain-striker weather-card-rain-striker",
      );
      expect(striker.parentElement).toBe(strikersBox);
    }

    expect(impactsBox.tagName).toBe("DIV");
    expect(impactsBox.className).toBe("weather-card-rain-impacts");
    expect(impactsBox.parentElement).toBe(root);
    expect(impactsBox.children).toHaveLength(6);
    expect(impactsBox.querySelectorAll(".weather-rain-impact")).toHaveLength(6);
    expect(
      impactsBox.querySelectorAll(".weather-card-rain-impact"),
    ).toHaveLength(6);
    for (const impact of Array.from(impactsBox.children)) {
      expect(impact.tagName).toBe("SPAN");
      expect(impact.className).toBe(
        "weather-rain-impact weather-card-rain-impact",
      );
      expect(impact.parentElement).toBe(impactsBox);
    }

    expect(runoffsBox.tagName).toBe("DIV");
    expect(runoffsBox.className).toBe("weather-card-rain-runoffs");
    expect(runoffsBox.parentElement).toBe(root);
    expect(runoffsBox.children).toHaveLength(2);
    for (const runoff of Array.from(runoffsBox.children)) {
      expect(runoff.tagName).toBe("SPAN");
      expect(runoff.className).toBe("weather-card-rain-runoff");
      expect(runoff.parentElement).toBe(runoffsBox);
    }

    expect(container.querySelectorAll(".weather-rain-impact")).toHaveLength(6);
    expect(
      container.querySelectorAll(".weather-card-rain-impact"),
    ).toHaveLength(6);
    expect(
      container.querySelectorAll(".weather-card-rain-runoff"),
    ).toHaveLength(2);
    expect(
      container.querySelectorAll(".weather-card-rain-wetness"),
    ).toHaveLength(1);
  });

  it("每个 incoming 雨丝与同位置撞击共享 x、rim-y、duration、delay 和 opacity", () => {
    const { container } = render(<WeatherCardRain />);
    const strikers = Array.from(
      container.querySelectorAll<HTMLElement>(".weather-card-rain-striker"),
    );
    const impacts = Array.from(
      container.querySelectorAll<HTMLElement>(".weather-card-rain-impact"),
    );
    expect(strikers).toHaveLength(impacts.length);

    strikers.forEach((striker, index) => {
      const impact = impacts[index]!;
      expect(declarationsOf(striker)).toHaveLength(5);
      for (const name of [
        "--x",
        "--rim-y",
        "--duration",
        "--delay",
        "--opacity",
      ]) {
        expect(cssVar(striker, name)).toBe(cssVar(impact, name));
      }
      expect(striker).not.toHaveClass("weather-particle", "weather-scene");
    });
  });

  it("撞击只写 6 个安全范围内的 CSS 变量：x 12–88%、rim-y 9–12px、size 10–14px、duration 1.5–2.4s、负 delay 错相、opacity", () => {
    const { container } = render(<WeatherCardRain />);
    const impacts = Array.from(
      container.querySelectorAll<HTMLElement>(".weather-card-rain-impact"),
    );
    expect(impacts).toHaveLength(6);

    const delays: number[] = [];
    const phases: number[] = [];
    const xs: number[] = [];
    const expectedVars = [
      "--x",
      "--rim-y",
      "--size",
      "--duration",
      "--delay",
      "--opacity",
    ];

    for (const impact of impacts) {
      const declarations = declarationsOf(impact);
      // 仅 CSS 自定义属性，没有 left/top/width/opacity/transform 等内联视觉样式。
      expect(declarations).toHaveLength(expectedVars.length);
      for (const declaration of declarations) {
        expect(declaration.startsWith("--")).toBe(true);
      }
      for (const name of expectedVars) {
        expect(cssVar(impact, name)).not.toBe("");
      }
      expect(impact.style.left).toBe("");
      expect(impact.style.top).toBe("");
      expect(impact.style.width).toBe("");
      expect(impact.style.height).toBe("");
      expect(impact.style.opacity).toBe("");
      expect(impact.style.transform).toBe("");
      expect(impact.style.animation).toBe("");

      const x = numberFrom(cssVar(impact, "--x"), "%");
      expect(x).toBeGreaterThanOrEqual(12);
      expect(x).toBeLessThanOrEqual(88);
      xs.push(x);

      const rimY = numberFrom(cssVar(impact, "--rim-y"), "px");
      expect(rimY).toBeGreaterThanOrEqual(9);
      expect(rimY).toBeLessThanOrEqual(12);

      const size = numberFrom(cssVar(impact, "--size"), "px");
      expect(size).toBeGreaterThanOrEqual(10);
      expect(size).toBeLessThanOrEqual(14);

      const duration = numberFrom(cssVar(impact, "--duration"), "s");
      expect(duration).toBeGreaterThanOrEqual(1.5);
      expect(duration).toBeLessThanOrEqual(2.4);

      const delay = numberFrom(cssVar(impact, "--delay"), "s");
      expect(delay).toBeLessThan(0);
      // 负延迟落在一个周期内，首帧就错开在不同相位。
      expect(Math.abs(delay)).toBeLessThan(duration);
      delays.push(delay);
      phases.push(Number((Math.abs(delay) / duration).toFixed(3)));

      const opacity = numberFrom(cssVar(impact, "--opacity"));
      expect(opacity).toBeGreaterThan(0);
      expect(opacity).toBeLessThanOrEqual(1);
    }

    // 位置与相位充分错开，不是同一份参数复制 6 次。
    expect(new Set(xs).size).toBe(6);
    expect(new Set(delays).size).toBe(6);
    expect(new Set(phases).size).toBeGreaterThanOrEqual(5);
  });

  it("水流只写 5 个安全范围内的 CSS 变量：x、length 8–16px、duration 4–8s、负 delay、opacity", () => {
    const { container } = render(<WeatherCardRain />);
    const runoffs = Array.from(
      container.querySelectorAll<HTMLElement>(".weather-card-rain-runoff"),
    );
    expect(runoffs).toHaveLength(2);

    const delays: number[] = [];
    const expectedVars = [
      "--x",
      "--length",
      "--duration",
      "--delay",
      "--opacity",
    ];

    for (const runoff of runoffs) {
      const declarations = declarationsOf(runoff);
      expect(declarations).toHaveLength(expectedVars.length);
      for (const declaration of declarations) {
        expect(declaration.startsWith("--")).toBe(true);
      }
      for (const name of expectedVars) {
        expect(cssVar(runoff, name)).not.toBe("");
      }
      expect(runoff.style.left).toBe("");
      expect(runoff.style.top).toBe("");
      expect(runoff.style.width).toBe("");
      expect(runoff.style.height).toBe("");
      expect(runoff.style.opacity).toBe("");
      expect(runoff.style.transform).toBe("");

      const x = numberFrom(cssVar(runoff, "--x"), "%");
      expect(x).toBeGreaterThanOrEqual(12);
      expect(x).toBeLessThanOrEqual(88);

      const length = numberFrom(cssVar(runoff, "--length"), "px");
      expect(length).toBeGreaterThanOrEqual(8);
      expect(length).toBeLessThanOrEqual(16);

      const duration = numberFrom(cssVar(runoff, "--duration"), "s");
      expect(duration).toBeGreaterThanOrEqual(4);
      expect(duration).toBeLessThanOrEqual(8);

      const delay = numberFrom(cssVar(runoff, "--delay"), "s");
      expect(delay).toBeLessThan(0);
      expect(Math.abs(delay)).toBeLessThan(duration);
      delays.push(delay);

      const opacity = numberFrom(cssVar(runoff, "--opacity"));
      expect(opacity).toBeGreaterThan(0);
      expect(opacity).toBeLessThanOrEqual(1);
    }

    expect(delays[0]).not.toBe(delays[1]);
  });

  it("纯函数无 hooks、无 Provider、无 Math.random，无文本与任何交互元素，也不含场景/粒子类", () => {
    const randomSpy = vi.spyOn(Math, "random");

    // 直接当普通函数调用：一旦内部使用 hooks 就会因缺少 React 渲染上下文而抛错。
    const element = WeatherCardRain();
    expect(element).toBeTruthy();

    const markup = renderToStaticMarkup(element);
    const { container } = render(<WeatherCardRain />);
    const root = getElement(container, ".weather-card-rain");

    expect(randomSpy).not.toHaveBeenCalled();
    expect(root.textContent).toBe("");
    expect(markup.replace(/<[^>]+>/g, "")).toBe("");
    expect(
      root.querySelector(
        "a, button, input, select, textarea, summary, details, [tabindex], [role], [contenteditable]",
      ),
    ).toBeNull();
    expect(root.querySelector("[data-js-only]")).toBeNull();

    // 不借用场景或粒子类，避免混入 Background 的统计与选择器。
    expect(root.classList.contains("weather-scene")).toBe(false);
    expect(root.classList.contains("weather-particle")).toBe(false);
    expect(root.hasAttribute("data-weather-scene")).toBe(false);
    expect(
      root.querySelector(
        ".weather-scene, .weather-particle, .weather-rain-streak, .weather-rain-impacts, .weather-glass-drop, [data-weather-scene]",
      ),
    ).toBeNull();
    expect(markup).not.toContain("weather-scene");
    expect(markup).not.toContain("weather-particle");
    expect(markup).not.toContain("use client");
  });

  it("SSR（renderToStaticMarkup 与 renderToString）与客户端多次渲染逐字节确定", () => {
    const staticA = renderToStaticMarkup(<WeatherCardRain />);
    const staticB = renderToStaticMarkup(<WeatherCardRain />);
    const stringA = renderToString(<WeatherCardRain />);
    const stringB = renderToString(<WeatherCardRain />);

    expect(staticA).toBe(staticB);
    expect(stringA).toBe(stringB);
    expect(
      staticA.startsWith('<div class="weather-card-rain" aria-hidden="true">'),
    ).toBe(true);
    expect(staticA).toContain(
      '<span class="weather-card-rain-wetness"></span>',
    );
    expect(
      staticA.match(/class="weather-rain-impact weather-card-rain-impact"/g),
    ).toHaveLength(6);
    expect(staticA.match(/class="weather-card-rain-runoff"/g)).toHaveLength(2);
    expect(
      staticA.match(/class="weather-rain-striker weather-card-rain-striker"/g),
    ).toHaveLength(6);

    const clientA = render(<WeatherCardRain />).container.innerHTML;
    const clientB = render(<WeatherCardRain />).container.innerHTML;
    expect(clientA).toBe(clientB);

    // SSR DOM 与客户端 DOM 的 CSS 变量完全一致（忽略浏览器 style 序列化空格差异）。
    const ssrDoc = new DOMParser().parseFromString(staticA, "text/html");
    const normalize = (parent: ParentNode) =>
      Array.from(parent.querySelectorAll("[style]")).map((el) =>
        (el.getAttribute("style") ?? "")
          .split(";")
          .map((part) => part.trim())
          .filter(Boolean)
          .map((part) => part.replace(/\s*:\s*/, ":"))
          .sort()
          .join(";"),
      );
    expect(normalize(ssrDoc)).toHaveLength(14);
    expect(normalize(containerOf(clientA))).toEqual(normalize(ssrDoc));
  });
});

function containerOf(html: string): HTMLElement {
  const host = document.createElement("div");
  host.innerHTML = html;
  return host;
}
