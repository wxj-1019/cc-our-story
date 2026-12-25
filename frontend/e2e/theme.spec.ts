import type { Locator, Page } from "@playwright/test";
import { expect, test } from "./fixtures";

const html = (page: Page): Locator => page.locator("html");

test.describe("配色", () => {
  test("跟随系统：系统是深色就是深色", async ({ page }) => {
    await page.emulateMedia({ colorScheme: "dark" });
    await page.goto("/");

    await expect(html(page)).toHaveAttribute("data-theme", "dark");
    await expect(
      page.getByRole("button", { name: "配色：跟随系统，点击切换到浅色" }),
    ).toBeVisible();
  });

  test("跟随系统：系统是浅色就是浅色", async ({ page }) => {
    await page.emulateMedia({ colorScheme: "light" });
    await page.goto("/");

    await expect(html(page)).toHaveAttribute("data-theme", "light");
  });

  test("跟随系统时系统配色变了，页面跟着变", async ({ page }) => {
    await page.emulateMedia({ colorScheme: "light" });
    await page.goto("/");
    await expect(html(page)).toHaveAttribute("data-theme", "light");

    await page.emulateMedia({ colorScheme: "dark" });
    await expect(html(page)).toHaveAttribute("data-theme", "dark");
  });

  test("三态循环：跟随系统 → 浅色 → 深色 → 跟随系统，刷新后保持", async ({
    page,
  }) => {
    await page.emulateMedia({ colorScheme: "light" });
    await page.goto("/");

    await page
      .getByRole("button", { name: "配色：跟随系统，点击切换到浅色" })
      .click();
    await expect(html(page)).toHaveAttribute("data-theme", "light");
    await expect(
      page.getByRole("button", { name: "配色：浅色，点击切换到深色" }),
    ).toBeVisible();

    await page
      .getByRole("button", { name: "配色：浅色，点击切换到深色" })
      .click();
    await expect(html(page)).toHaveAttribute("data-theme", "dark");

    await page.reload();
    await expect(html(page)).toHaveAttribute("data-theme", "dark");
    await expect(
      page.getByRole("button", { name: "配色：深色，点击切换到跟随系统" }),
    ).toBeVisible();

    await page
      .getByRole("button", { name: "配色：深色，点击切换到跟随系统" })
      .click();
    await expect(html(page)).toHaveAttribute("data-theme", "light");
    expect(
      await page.evaluate(() => localStorage.getItem("cc-color-mode")),
    ).toBe("system");
  });

  test("手动选了浅色时，系统是深色也不跟着变", async ({ page }) => {
    await page.emulateMedia({ colorScheme: "light" });
    await page.goto("/");
    await page
      .getByRole("button", { name: "配色：跟随系统，点击切换到浅色" })
      .click();

    await page.emulateMedia({ colorScheme: "dark" });
    await expect(html(page)).toHaveAttribute("data-theme", "light");
  });

  test("访客之前在旧前台选的配色（同一个存储键）继续生效", async ({ page }) => {
    await page.addInitScript(() => {
      if (location.protocol.startsWith("http"))
        localStorage.setItem("cc-color-mode", "dark");
    });
    await page.emulateMedia({ colorScheme: "light" });
    await page.goto("/");

    await expect(html(page)).toHaveAttribute("data-theme", "dark");
    await expect(
      page.getByRole("button", { name: "配色：深色，点击切换到跟随系统" }),
    ).toBeVisible();
  });

  test("带着已存的配色打开页面：按钮状态是对的，也没有水合报错", async ({
    page,
    consoleErrors,
  }) => {
    // 服务端不知道访客存的配色。按钮若在首次客户端渲染时就按存的配色显示，两边就对不上；
    // React 水合不纠正属性差异，按钮会停在服务端那一份状态上。
    await page.addInitScript(() => {
      if (location.protocol.startsWith("http"))
        localStorage.setItem("cc-color-mode", "light");
    });
    await page.emulateMedia({ colorScheme: "dark" });
    await page.goto("/");

    await expect(html(page)).toHaveAttribute("data-theme", "light");
    await expect(
      page.getByRole("button", { name: "配色：浅色，点击切换到深色" }),
    ).toBeVisible();
    expect(consoleErrors).toEqual([]);
  });

  test("深色在首屏绘制前就生效，不会先闪一下浅色", async ({ page }) => {
    // 在页面任何脚本之前挂上监听：记下 data-theme 变成深色的精确时刻，以及首次内容绘制的时刻。
    await page.addInitScript(() => {
      if (!location.protocol.startsWith("http")) return;
      const record = window as unknown as {
        __themeSetAt: number;
        __firstPaint: number;
      };
      record.__themeSetAt = -1;
      record.__firstPaint = -1;
      new MutationObserver((_records, observer) => {
        if (document.documentElement?.getAttribute("data-theme") === "dark") {
          record.__themeSetAt = performance.now();
          observer.disconnect();
        }
      }).observe(document, {
        attributes: true,
        attributeFilter: ["data-theme"],
        subtree: true,
        childList: true,
      });
      new PerformanceObserver((list) => {
        for (const entry of list.getEntries()) {
          if (entry.name === "first-contentful-paint")
            record.__firstPaint = entry.startTime;
        }
      }).observe({ type: "paint", buffered: true });
      localStorage.setItem("cc-color-mode", "dark");
    });

    await page.emulateMedia({ colorScheme: "light" });
    await page.goto("/");

    const read = () =>
      page.evaluate(() => {
        const record = window as unknown as {
          __themeSetAt: number;
          __firstPaint: number;
        };
        return {
          themeSetAt: record.__themeSetAt,
          firstPaint: record.__firstPaint,
        };
      });
    await expect
      .poll(async () => (await read()).firstPaint, "等浏览器记录首次内容绘制")
      .toBeGreaterThanOrEqual(0);

    const { themeSetAt, firstPaint } = await read();
    expect(themeSetAt, "主题生效的时刻").toBeGreaterThanOrEqual(0);
    expect(themeSetAt, "主题应早于首次内容绘制生效").toBeLessThan(firstPaint);
  });

  test("慢设备上系统是深色的访客也不会先看到浅色：每一帧的底色都是深色", async ({
    browser,
    baseURL,
  }) => {
    const context = await browser.newContext({
      baseURL,
      colorScheme: "dark",
      locale: "zh-CN",
    });
    try {
      const page = await context.newPage();
      // CPU 降速 6 倍，模拟慢设备。空闲机器上首屏和主题脚本只差几毫秒看不出来，
      // 慢的时候首屏会抢在脚本前面画出来——曾经就是这样：先画成浅色，再淡入深色。
      const session = await context.newCDPSession(page);
      await session.send("Emulation.setCPUThrottlingRate", { rate: 6 });
      await page.addInitScript(() => {
        const record = window as unknown as { __bodyColors: string[] };
        record.__bodyColors = [];
        let last = "";
        const sample = () => {
          if (document.body) {
            const color = getComputedStyle(document.body).backgroundColor;
            // 样式表还没到的那一段是透明的，不算。
            if (color !== last && color !== "rgba(0, 0, 0, 0)") {
              last = color;
              record.__bodyColors.push(color);
            }
          }
          if (performance.now() < 3000) requestAnimationFrame(sample);
        };
        requestAnimationFrame(sample);
      });

      for (const path of ["/", "/moments/seaside-afternoon"]) {
        await page.goto(path);
        await expect(html(page)).toHaveAttribute("data-theme", "dark");
        await page.waitForTimeout(1500);

        const colors = await page.evaluate(
          () => (window as unknown as { __bodyColors: string[] }).__bodyColors,
        );
        expect(colors.length, `${path} 至少该记到一帧`).toBeGreaterThan(0);
        expect(colors, `${path} 出现过的底色`).not.toContain(
          "rgb(255, 253, 251)",
        );
        expect(colors.at(-1), `${path} 最后的底色`).toBe("rgb(23, 21, 27)");
      }
    } finally {
      await context.close();
    }
  });

  test("深浅两色下正文和背景的对比度都够", async ({ page }) => {
    const contrast = (selector: string) =>
      page
        .locator(selector)
        .first()
        .evaluate((element) => {
          const luminance = (color: string) => {
            const [r, g, b] = color
              .match(/[\d.]+/g)!
              .slice(0, 3)
              .map(Number);
            const channel = (value: number) => {
              const s = value / 255;
              return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
            };
            return (
              0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b)
            );
          };
          const alphaOf = (color: string) =>
            color === "transparent"
              ? 0
              : Number(color.match(/[\d.]+/g)?.[3] ?? 1);

          const text = luminance(getComputedStyle(element).color);
          // 一层层往上找第一层不是透明的背景色。
          let node: HTMLElement | null = element as HTMLElement;
          let background = Number.NaN;
          while (node) {
            const candidate = getComputedStyle(node).backgroundColor;
            if (alphaOf(candidate) > 0) {
              background = luminance(candidate);
              break;
            }
            node = node.parentElement;
          }
          if (Number.isNaN(background)) background = 1;

          return (
            (Math.max(text, background) + 0.05) /
            (Math.min(text, background) + 0.05)
          );
        });

    for (const scheme of ["light", "dark"] as const) {
      await page.emulateMedia({ colorScheme: scheme });
      await page.goto("/");
      await expect(html(page)).toHaveAttribute("data-theme", scheme);

      // 导航文字用的是次要前景色，是最容易对比度不足的地方。
      expect(
        await contrast("nav[aria-label='站内导航'] a"),
        `${scheme} 导航文字对比度`,
      ).toBeGreaterThanOrEqual(4.5);
      expect(
        await contrast("footer p"),
        `${scheme} 页脚文字对比度`,
      ).toBeGreaterThanOrEqual(4.5);
      expect(
        await contrast("h1"),
        `${scheme} 标题对比度`,
      ).toBeGreaterThanOrEqual(4.5);
    }
  });
});
