import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures";
import { expectNoAxeViolations } from "./helpers";

// 手机 / 平板 / 桌面三个宽度各走一遍。桌面项目和触屏项目都会跑，
// 所以 375 宽在「鼠标＋窄屏」和「触屏」两种环境下都被量过。
const viewports = [
  { name: "超窄手机", width: 320, height: 568 },
  { name: "手机", width: 390, height: 844 },
  { name: "平板", width: 768, height: 1024 },
  { name: "桌面", width: 1440, height: 900 },
];

/** 站点名链接：页头里第一个指向首页的链接（导航里还有别的「首页」）。名称直接取自内容，所以按结构定位。 */
const brandLink = (page: Page) => page.locator("header a[href='/']").first();

/** 宽屏（≥1280）下导航常驻，抽屉不出现；更窄的宽度才用抽屉。 */
const usesDrawer = (width: number) => width < 1280;

/** 页头里看得见的链接和按钮的尺寸，用来确认都点得中。 */
async function headerTargets(page: Page) {
  const targets = page.locator("header a:visible, header button:visible");
  const measured: { name: string; width: number; height: number }[] = [];
  for (const target of await targets.all()) {
    const box = await target.boundingBox();
    if (!box) continue;
    measured.push({
      name: (
        (await target.getAttribute("aria-label")) ||
        (await target.textContent()) ||
        ""
      ).trim(),
      width: box.width,
      height: box.height,
    });
  }
  return measured;
}

test.describe("全局外壳", () => {
  for (const { name, width, height } of viewports) {
    test.describe(`${name} ${width}px`, () => {
      test.use({ viewport: { width, height } });

      test("页面没有横向溢出", async ({ page }) => {
        await page.goto("/");
        await page.locator("footer").waitFor();

        const { scrollWidth, innerWidth, offenders } = await page.evaluate(
          () => {
            const root = document.documentElement;
            const viewportWidth = window.innerWidth;
            // 把伸出视口右缘的元素点名报出来，省得对着「溢出了」猜是谁。
            const overflowing = [
              ...document.querySelectorAll<HTMLElement>("body *"),
            ]
              .filter((element) => {
                const rect = element.getBoundingClientRect();
                if (rect.width === 0 || rect.height === 0) return false;
                return (
                  getComputedStyle(element).position !== "fixed" &&
                  rect.right > viewportWidth + 1
                );
              })
              .slice(0, 5)
              .map(
                (element) =>
                  `${element.tagName.toLowerCase()}.${[...element.classList].slice(0, 3).join(".")}`,
              );
            return {
              scrollWidth: root.scrollWidth,
              innerWidth: viewportWidth,
              offenders: overflowing,
            };
          },
        );

        expect(
          scrollWidth,
          `伸出视口的元素：${offenders.join("、") || "无"}`,
        ).toBeLessThanOrEqual(innerWidth);
      });

      test("页头里的链接和按钮都点得中（不小于 44×44）", async ({ page }) => {
        await page.goto("/");
        await brandLink(page).waitFor();

        const measured = await headerTargets(page);
        // 防止可见性判断失效后什么都没量到、测试空过。
        expect(measured.length).toBeGreaterThanOrEqual(4);
        const tooSmall = measured.filter(
          ({ width: w, height: h }) => w < 44 || h < 44,
        );
        expect(tooSmall, "太小的触控目标").toEqual([]);
      });

      test("加载时控制台没有报错（含水合错误）", async ({
        page,
        consoleErrors,
      }) => {
        await page.goto("/");
        await page.locator("footer").waitFor();
        // 等水合完成再下结论：按钮挂载后才会响应点击。
        await page
          .getByRole("button", { name: "配色：跟随系统，点击切换到浅色" })
          .click();
        await expect(
          page.getByRole("button", { name: "配色：浅色，点击切换到深色" }),
        ).toBeVisible();

        expect(consoleErrors).toEqual([]);
      });

      test("无障碍检查没有违规项", async ({ page }) => {
        await page.goto("/");
        await page.locator("footer").waitFor();

        await expectNoAxeViolations(page);
      });

      test("用键盘打开导航抽屉，Esc 关闭后焦点回到触发按钮", async ({
        page,
      }) => {
        test.skip(!usesDrawer(width), "这个宽度下导航常驻，没有抽屉");
        await page.goto("/");

        // 模态抽屉打开后，外面的一切都会被标成 aria-hidden，角色定位要带上 includeHidden 才找得到触发按钮。
        const trigger = page.getByRole("button", {
          name: "打开导航菜单",
          includeHidden: true,
        });
        await trigger.focus();
        await page.keyboard.press("Enter");

        const dialog = page.getByRole("dialog");
        await expect(dialog).toBeVisible();
        await expect(
          dialog
            .getByRole("navigation", { name: "移动站内导航" })
            .getByRole("link", { name: "点点滴滴" }),
        ).toBeVisible();
        await expect(trigger).toHaveAttribute("aria-expanded", "true");
        // 焦点是抽屉打开之后才移进去的，机器忙的时候会晚一拍，所以等它落进去而不是只看一眼。
        await expect
          .poll(() =>
            dialog.evaluate((element) =>
              element.contains(document.activeElement),
            ),
          )
          .toBe(true);

        await page.keyboard.press("Escape");
        await expect(dialog).toBeHidden();
        await expect(trigger).toBeFocused();
        await expect(trigger).toHaveAttribute("aria-expanded", "false");
      });

      test("导航抽屉贴着左缘、整屏高、宽度适中，点遮罩关闭", async ({
        page,
      }) => {
        test.skip(!usesDrawer(width), "这个宽度下导航常驻，没有抽屉");
        await page.goto("/");
        await page.getByRole("button", { name: "打开导航菜单" }).click();

        const dialog = page.getByRole("dialog");
        await expect(dialog).toBeVisible();
        await expect
          .poll(() =>
            dialog.evaluate((element) => element.getBoundingClientRect().left),
          )
          .toBe(0);

        const box = await dialog.boundingBox();
        expect(box).not.toBeNull();
        const expectedWidth = Math.min(0.85 * width, 320);
        expect(Math.abs(box!.width - expectedWidth)).toBeLessThanOrEqual(1);
        expect(box!.height).toBeGreaterThanOrEqual(height - 2);

        await page.mouse.click(width - 10, 400);
        await expect(dialog).toBeHidden();
      });

      test("滚到底后页脚不被移动底栏覆盖", async ({ page }) => {
        test.skip(!usesDrawer(width), "桌面没有固定底栏");
        await page.goto("/");
        await page.evaluate(() =>
          window.scrollTo(0, document.documentElement.scrollHeight),
        );

        const footer = await page.locator("footer").boundingBox();
        const nav = await page
          .getByRole("navigation", { name: "核心导航" })
          .boundingBox();
        expect(footer && nav).not.toBeNull();
        expect(footer!.y + footer!.height).toBeLessThanOrEqual(nav!.y + 1);
      });

      test("移动底栏标签至少 12px", async ({ page }) => {
        test.skip(!usesDrawer(width), "桌面没有固定底栏");
        await page.goto("/");
        const label = page
          .getByRole("navigation", { name: "核心导航" })
          .getByRole("link", { name: "首页", exact: true });
        await expect(label).toBeVisible();

        expect(
          await label.evaluate((element) =>
            Number.parseFloat(getComputedStyle(element).fontSize),
          ),
        ).toBeGreaterThanOrEqual(12);
      });

      test("从抽屉里点栏目后抽屉收起", async ({ page }) => {
        test.skip(!usesDrawer(width), "这个宽度下导航常驻，没有抽屉");
        await page.goto("/");
        await page.getByRole("button", { name: "打开导航菜单" }).click();

        // 目前只有首页迁到了新前台，其余栏目在后续阶段补；这里只验证「点了就收起」。
        await page
          .getByRole("navigation", { name: "移动站内导航" })
          .getByRole("link", { name: "首页" })
          .click();

        await expect(page).toHaveURL(/\/$/);
        await expect(page.getByRole("dialog")).toBeHidden();
      });
    });
  }

  test("viewport 启用安全区和键盘内容缩放，且没有禁止用户缩放", async ({
    page,
  }) => {
    await page.goto("/");
    const content = await page
      .locator('meta[name="viewport"]')
      .getAttribute("content");

    expect(content).toContain("viewport-fit=cover");
    expect(content).toContain("interactive-widget=resizes-content");
    expect(content).not.toContain("user-scalable=no");
    expect(content).not.toContain("maximum-scale");
  });

  test("Tab 键第一个停在「跳到主要内容」，回车后焦点落到正文", async ({
    page,
  }) => {
    await page.goto("/");
    await page.keyboard.press("Tab");

    const skip = page.getByRole("link", { name: "跳到主要内容" });
    await expect(skip).toBeFocused();
    await expect(skip).toBeInViewport();

    await page.keyboard.press("Enter");
    await expect(page.locator("#content")).toBeFocused();
  });
});
