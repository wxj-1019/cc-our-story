import "@testing-library/jest-dom/vitest";
import { cleanup } from "@testing-library/react";
import { afterEach } from "vitest";

afterEach(() => cleanup());

// jsdom 不实现 matchMedia，而 next-themes、motion 和站内的水合判断都靠它。
// 个别测试文件跑在 node 环境里（文件开头标注 @vitest-environment node），那里没有 window。
//
// 这里给的是普通函数，不是 vi.fn()：配置里的 restoreMocks 会在每条用例之后把 vi.fn 的实现重置掉，
// 同一个文件里第二条再用到它的用例就会拿到 undefined。个别用例要有别的结果时，
// 在用例里写 vi.spyOn(window, "matchMedia").mockImplementation(...)，用例结束后会自动还原成这一份。
if (typeof window !== "undefined") {
  Object.defineProperty(window, "matchMedia", {
    writable: true,
    configurable: true,
    value: (query: string): MediaQueryList => ({
      matches: false,
      media: query,
      onchange: null,
      addListener: () => {},
      removeListener: () => {},
      addEventListener: () => {},
      removeEventListener: () => {},
      dispatchEvent: () => false,
    }),
  });
}
