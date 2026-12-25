import { describe, expect, it } from "vitest";
import { toColorMode, toTheme } from "./color-mode";

describe("配色值在站点设置和 next-themes 之间换算", () => {
  it("站点的 auto 对应 next-themes 的 system", () => {
    expect(toTheme("auto")).toBe("system");
  });

  it("light / dark 原样传递", () => {
    expect(toTheme("light")).toBe("light");
    expect(toTheme("dark")).toBe("dark");
  });

  it("认不出的值一律当作跟随系统，不把无效值写进 data-theme", () => {
    for (const value of ["", "AUTO", "blue", "夜色"]) {
      expect(toTheme(value)).toBe("system");
    }
  });

  it("next-themes 的 system 和尚未挂载时的 undefined 都对应站点的 auto", () => {
    expect(toColorMode("system")).toBe("auto");
    expect(toColorMode(undefined)).toBe("auto");
  });
});
