import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { THEME_ATTRIBUTE, THEME_STORAGE_KEY } from "./color-mode";
import { themeScript } from "./theme-script";

/** 这段脚本是写给真实浏览器的：原样执行一遍，看它把 html 写成什么样。 */
function run(options: {
  stored?: string | null;
  systemDark?: boolean;
  defaultTheme?: "system" | "light" | "dark";
}) {
  const {
    stored = null,
    systemDark = false,
    defaultTheme = "system",
  } = options;
  localStorage.clear();
  if (stored !== null) localStorage.setItem(THEME_STORAGE_KEY, stored);
  vi.spyOn(window, "matchMedia").mockImplementation(
    (query) =>
      ({
        matches: query.includes("dark") && systemDark,
        media: query,
        onchange: null,
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
        addListener: vi.fn(),
        removeListener: vi.fn(),
        dispatchEvent: vi.fn(),
      }) as unknown as MediaQueryList,
  );
  document.documentElement.removeAttribute(THEME_ATTRIBUTE);
  document.documentElement.removeAttribute("style");
  window.eval(themeScript(defaultTheme));
  const root = document.documentElement;
  return {
    theme: root.getAttribute(THEME_ATTRIBUTE),
    colorScheme: root.style.colorScheme,
  };
}

describe("head 里的配色脚本", () => {
  it("和 next-themes 用同一个存储键、同一个属性", () => {
    expect(THEME_STORAGE_KEY).toBe("cc-color-mode");
    expect(THEME_ATTRIBUTE).toBe("data-theme");
  });

  it("没存过、跟随系统、系统是深色：深色", () => {
    expect(run({ systemDark: true })).toEqual({
      theme: "dark",
      colorScheme: "dark",
    });
  });

  it("没存过、跟随系统、系统是浅色：浅色", () => {
    expect(run({ systemDark: false })).toEqual({
      theme: "light",
      colorScheme: "light",
    });
  });

  it("访客自己选的优先于系统配色", () => {
    expect(run({ stored: "dark", systemDark: false }).theme).toBe("dark");
    expect(run({ stored: "light", systemDark: true }).theme).toBe("light");
  });

  it("存的是「跟随系统」：按系统定", () => {
    expect(run({ stored: "system", systemDark: true }).theme).toBe("dark");
    expect(run({ stored: "system", systemDark: false }).theme).toBe("light");
  });

  it("站点默认就是深色、访客没存过：深色，不看系统", () => {
    expect(run({ defaultTheme: "dark", systemDark: false }).theme).toBe("dark");
  });

  it("浏览器不让读本地存储（比如设了禁止）：不报错，也不乱写", () => {
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new DOMException("denied");
    });

    expect(() => run({ systemDark: true })).not.toThrow();
    expect(document.documentElement.getAttribute(THEME_ATTRIBUTE)).toBeNull();
  });
});

// jsdom 的 documentElement 是全局共享的：别把这几条测试写上去的属性留给别的测试文件。
afterEach(() => {
  document.documentElement.removeAttribute(THEME_ATTRIBUTE);
  document.documentElement.removeAttribute("style");
});

beforeEach(() => {
  localStorage.clear();
});
