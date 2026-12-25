import { act, cleanup, render, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// 「进没进视口」「系统要不要求减少动态效果」由测试说了算；数数那一步换成一个直接汇报的假动画。
const state = vi.hoisted(() => ({ inView: false, reduced: false }));
const animate = vi.hoisted(() => vi.fn());

vi.mock("motion/react", async (importOriginal) => {
  const actual = await importOriginal<typeof import("motion/react")>();
  return {
    ...actual,
    useInView: () => state.inView,
    useReducedMotion: () => state.reduced,
    animate: (...args: unknown[]) => animate(...args),
  };
});

import { AnimatedNumber } from "./animated-number";

type Motion = { get: () => number; set: (value: number) => void };
type Options = { onUpdate: (latest: number) => void };
type Animate = (
  value: Motion,
  target: number,
  options: Options,
) => {
  stop: () => void;
};

/** 最近一次开始数的那一步：起点、目标、怎么汇报。 */
function lastCall(): [Motion, number, Options] {
  const last = animate.mock.calls.at(-1);
  if (!last) throw new Error("没有开始数");
  return last as [Motion, number, Options];
}

/** 页面上给人看的那个数（读屏用的那一份不算）。 */
const shown = () =>
  document.querySelector<HTMLElement>("[aria-hidden='true']")?.textContent;

/** 给读屏的那一份。 */
const spoken = () =>
  document.querySelector<HTMLElement>(".sr-only")?.textContent;

/** 渲染一个数到一半的数字：动画已经汇报过 shown，最终值是 value，之后不再汇报。 */
function renderWithAnimationAt(shownSoFar: number, value: number) {
  animate.mockImplementation((() => {
    // 这里拿不到真正要汇报的时机，由下面的 act 直接触发一次
    return { stop: vi.fn() };
  }) as Animate);
  const view = render(<AnimatedNumber value={value} />);
  state.inView = true;
  view.rerender(<AnimatedNumber value={value} />);
  // 直接走一次动画的汇报
  const { onUpdate } = lastCall()[2];
  act(() => onUpdate(shownSoFar));
  return view;
}

beforeEach(() => {
  state.inView = false;
  state.reduced = false;
  animate.mockReset();
});

afterEach(() => cleanup());

describe("AnimatedNumber", () => {
  it("还没滚到眼前：就是最终值，读屏听到的也是它", () => {
    render(<AnimatedNumber value={3456} />);

    expect(shown()).toBe("3,456");
    expect(spoken()).toBe("3,456");
    expect(animate).not.toHaveBeenCalled();
  });

  it("滚到眼前时从 0 数上去；数的过程中读屏拿到的仍是最终值", async () => {
    const run = vi.fn<Animate>((value, target, { onUpdate }) => {
      // 开始数的那一刻起点是 0
      expect(value.get()).toBe(0);
      onUpdate(target / 2);
      return { stop: vi.fn() };
    });
    animate.mockImplementation(run);
    const view = render(<AnimatedNumber value={3456} />);

    state.inView = true;
    view.rerender(<AnimatedNumber value={3456} />);

    await waitFor(() => expect(shown()).toBe("1,728"));
    expect(run).toHaveBeenCalledTimes(1);
    expect(lastCall()[1]).toBe(3456);
    // 给读屏的那一份不跟着跳
    expect(spoken()).toBe("3,456");
  });

  it("数的过程中是中间值，数完停在最终值", () => {
    let finish: () => void = () => {};
    animate.mockImplementation(((_value, target, { onUpdate }) => {
      onUpdate(target / 2);
      finish = () => onUpdate(target);
      return { stop: vi.fn() };
    }) as Animate);
    const view = render(<AnimatedNumber value={12} />);
    state.inView = true;
    view.rerender(<AnimatedNumber value={12} />);
    expect(shown()).toBe("6");

    act(() => finish());
    expect(shown()).toBe("12");
  });

  it("数到一半系统开始要求减少动态效果：那个半截值不再显示，直接是最终值", () => {
    const view = renderWithAnimationAt(512, 1200);
    expect(shown()).toBe("512");

    state.reduced = true;
    view.rerender(<AnimatedNumber value={1200} />);

    expect(shown()).toBe("1,200");
  });

  it("数到一半最终值变了：旧的半截值不带到新的数上", () => {
    const view = renderWithAnimationAt(512, 1200);

    view.rerender(<AnimatedNumber value={900} />);

    // 新的数还没开始汇报之前，显示的是新的最终值，不是 512
    expect(shown()).toBe("900");
  });

  it("系统要求减少动态效果：不数，直接是最终值", () => {
    state.inView = true;
    state.reduced = true;

    render(<AnimatedNumber value={800} />);

    expect(shown()).toBe("800");
    expect(animate).not.toHaveBeenCalled();
  });

  it("数字变了（换了年份）：从当前显示的接着数过去，不从头数", async () => {
    const run = vi.fn<Animate>((value, target, { onUpdate }) => {
      // 真的动画会一路把当前的值写回去，这里也写，下一步才知道从几接着数
      const next = Math.round(value.get() + (target - value.get()) / 2);
      value.set(next);
      onUpdate(next);
      return { stop: vi.fn() };
    });
    animate.mockImplementation(run);
    const view = render(<AnimatedNumber value={100} />);
    state.inView = true;
    view.rerender(<AnimatedNumber value={100} />);
    await waitFor(() => expect(shown()).toBe("50"));

    view.rerender(<AnimatedNumber value={200} />);

    // 100 → 200 的中点是 150；从 50 接着数，中点是 125
    await waitFor(() => expect(shown()).toBe("125"));
    expect(run).toHaveBeenCalledTimes(2);
    expect(lastCall()[1]).toBe(200);
  });
});
