import { act, fireEvent, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LoveTimer, elapsed } from "./love-timer";

const START = Date.UTC(2020, 3, 20, 12); // 2020-04-20T12:00:00Z
// 起点之后 5 天 3 小时 4 分 5 秒
const NOW = START + 443_045_000;

function digits(container: HTMLElement) {
  return [...container.querySelectorAll("[aria-hidden='true'] strong")].map(
    (node) => node.textContent,
  );
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(NOW);
});

afterEach(() => {
  vi.useRealTimers();
});

describe("elapsed", () => {
  it("两个真实时间戳相减，得到天和补齐两位的时分秒", () => {
    expect(elapsed(NOW, START)).toEqual({
      days: 5,
      hours: "03",
      minutes: "04",
      seconds: "05",
    });
  });

  it("起始时间还没到时全是 0，不会出现负数", () => {
    const zeros = { days: 0, hours: "00", minutes: "00", seconds: "00" };
    expect(elapsed(START - 1000, START)).toEqual(zeros);
    expect(elapsed(START, START)).toEqual(zeros);
  });

  it("时分秒满了向高位进位，天数不补零", () => {
    expect(elapsed(START + 86_400_000 - 1000, START)).toEqual({
      days: 0,
      hours: "23",
      minutes: "59",
      seconds: "59",
    });
    expect(elapsed(START + 86_400_000, START)).toEqual({
      days: 1,
      hours: "00",
      minutes: "00",
      seconds: "00",
    });
  });
});

describe("LoveTimer", () => {
  it("首次渲染只用服务端给的 nowUnixMs，不看浏览器时钟", () => {
    // 浏览器的时钟和服务端差了三年多：水合前后的输出仍然只由属性决定，不会对不上。
    vi.setSystemTime(new Date("2030-06-01T08:00:00Z"));
    const { container } = render(
      <LoveTimer nowUnixMs={NOW} loveStartedAtUnixMs={START} />,
    );
    expect(digits(container)).toEqual(["5", "03", "04", "05"]);
  });

  it("挂载后跟着浏览器时钟每秒走一格", () => {
    const { container } = render(
      <LoveTimer nowUnixMs={NOW} loveStartedAtUnixMs={START} />,
    );
    expect(digits(container)).toEqual(["5", "03", "04", "05"]);

    act(() => vi.advanceTimersByTime(1000));
    expect(digits(container)).toEqual(["5", "03", "04", "06"]);

    act(() => vi.advanceTimersByTime(3000));
    expect(digits(container)).toEqual(["5", "03", "04", "09"]);

    // 分、时、天照样进位：再走 51 秒正好到 5 分。
    act(() => vi.advanceTimersByTime(51_000));
    expect(digits(container)).toEqual(["5", "03", "05", "00"]);
  });

  it("切回标签页时立刻校正，不用等下一格", () => {
    const { container } = render(
      <LoveTimer nowUnixMs={NOW} loveStartedAtUnixMs={START} />,
    );
    // 标签页在后台放了一分钟：浏览器把定时器节流了，但时钟没有停。
    vi.setSystemTime(NOW + 60_000);
    act(() => fireEvent(document, new Event("visibilitychange")));
    expect(digits(container)).toEqual(["5", "03", "05", "05"]);
  });

  it("卸载后不再走时", () => {
    const { container, unmount } = render(
      <LoveTimer nowUnixMs={NOW} loveStartedAtUnixMs={START} />,
    );
    unmount();
    expect(vi.getTimerCount()).toBe(0);
    expect(container).toBeEmptyDOMElement();
  });

  it("每秒在变的数字不读给读屏，另有一句概述，而且不是 live region", () => {
    const { container } = render(
      <LoveTimer nowUnixMs={NOW} loveStartedAtUnixMs={START} />,
    );
    const ticking = container.querySelector("[aria-hidden='true']");
    expect(ticking).not.toBeNull();
    expect(ticking?.querySelectorAll("strong")).toHaveLength(4);
    expect(container.querySelector("[aria-live]")).toBeNull();

    const summary = container.querySelector("p.sr-only");
    expect(summary?.textContent).toBe("在一起 5 天 3 小时 4 分钟");
  });
});
