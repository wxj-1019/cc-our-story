import { expect, test } from "./fixtures";
import { signIn } from "./helpers";

// 写操作（登录、留言、保存）需要脚本；阅读内容和栏目不需要。
test.use({ javaScriptEnabled: false });

/** 无脚本 SSR（含 reducedMotion=reduce）共享天气契约：唯一静态场景、零动画、无客户端动态雨层与死按钮。 */
async function expectStaticSsrWeatherOnly(
  page: import("@playwright/test").Page,
) {
  await expect(page.locator(".weather-backdrop")).toHaveCount(1);
  await expect(page.locator(".weather-backdrop > .weather-scene")).toHaveCount(
    1,
  );
  await expect(page.locator(".weather-scene")).toHaveCount(1);

  const scene = page.locator(".weather-backdrop > .weather-scene");
  await expect(scene).toHaveAttribute("data-animated", "false");
  await expect
    .poll(() =>
      scene.evaluate(
        (element) => element.getAnimations({ subtree: true }).length,
      ),
    )
    .toBe(0);
  await expect
    .poll(() =>
      page
        .locator(".weather-backdrop")
        .evaluate((element) => element.getAnimations({ subtree: true }).length),
    )
    .toBe(0);

  await expect(page.locator(".weather-ground-impacts")).toHaveCount(0);
  await expect(page.locator(".weather-rain-glass")).toHaveCount(0);
  await expect(page.locator(".weather-card-rain-shell")).toHaveCount(0);
  await expect(page.locator(".weather-card-rain")).toHaveCount(0);

  for (const name of [/阿明.*晴天市/, /小予.*雪夜城/]) {
    await expect(
      page.getByRole("button", { name, includeHidden: true }),
    ).toBeHidden();
  }
  await expect(
    page.getByRole("button", { name: "使用附近天气", includeHidden: true }),
  ).toBeHidden();
  await expect(page.locator("button.weather-nearby-exit")).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: /返回城市/, includeHidden: true }),
  ).toBeHidden();
}

// Playwright 的文字选择器和无障碍快照都会跳过 <noscript> 里的内容，
// 所以这里一律按元素和角色定位。

test.describe("禁用 JavaScript", () => {
  test.use({ viewport: { width: 375, height: 800 } });

  test("页面照常返回，内容是服务端渲染好的，双城天气静态可读且无失效切换按钮", async ({
    page,
  }) => {
    const response = await page.goto("/");
    expect(response?.status()).toBe(200);

    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await expect(page.locator("header a[href='/']").first()).toBeVisible();
    await expect(page.locator("footer")).toContainText("©");

    // innerText 只包含真正排出来的文字（不含 display:none 的交互卡），也不受 Playwright 文本引擎跳过 <noscript> 的影响。
    const compactMainText = (
      await page
        .locator("main")
        .evaluate((element) => (element as HTMLElement).innerText)
    ).replace(/\s+/g, "");
    expect(compactMainText).toContain("晴天市");
    expect(compactMainText).toContain("雪夜城");
    expect(compactMainText).toContain("中雪");
    expect(compactMainText).toContain("22°");
    expect(compactMainText).toContain("-2°");

    for (const name of [/阿明.*晴天市/, /小予.*雪夜城/]) {
      await expect(
        page.getByRole("button", { name, includeHidden: true }),
      ).toBeHidden();
    }
    const visibleSwitchButtons = await page.evaluate(
      () =>
        [...document.querySelectorAll("button")].filter((button) => {
          const text = button.textContent ?? "";
          const matchesCitySwitch =
            /阿明[\s\S]*晴天市/.test(text) || /小予[\s\S]*雪夜城/.test(text);
          const style = getComputedStyle(button);
          return (
            matchesCitySwitch &&
            style.display !== "none" &&
            style.visibility !== "hidden" &&
            button.getClientRects().length > 0
          );
        }).length,
    );
    expect(visibleSwitchButtons).toBe(0);

    await expect(
      page.getByRole("button", { name: "使用附近天气", includeHidden: true }),
    ).toBeHidden();

    // 全站天气提升到根级 WeatherProvider 后：没有脚本也只由全局 .weather-backdrop 渲染唯一场景，
    // 首页天气卡与正文 main 不再内嵌场景，背板不挡点击，也不渲染点不动的「返回城市」控件。
    await expect(page.locator(".weather-backdrop")).toHaveCount(1);
    await expect(
      page.locator(".weather-backdrop > .weather-scene"),
    ).toHaveCount(1);
    await expect(page.locator(".weather-scene")).toHaveCount(1);
    await expect(page.locator("main .weather-scene")).toHaveCount(0);
    await expect(
      page.getByRole("region", { name: "当前天气" }).locator(".weather-scene"),
    ).toHaveCount(0);
    await expect(page.locator(".weather-backdrop")).toHaveCSS(
      "pointer-events",
      "none",
    );
    await expect(page.locator(".weather-backdrop > .weather-scene")).toHaveCSS(
      "pointer-events",
      "none",
    );
    await expect(
      page.locator("button.weather-nearby-exit:visible"),
    ).toHaveCount(0);
    await expect(
      page.getByRole("button", { name: /返回城市/, includeHidden: true }),
    ).toBeHidden();

    await expectStaticSsrWeatherOnly(page);
  });

  test.describe("系统减少动态效果（reducedMotion=reduce）", () => {
    test.use({ reducedMotion: "reduce" });

    test("无脚本 reduce 下 SSR 同样只输出唯一静态 scene、零动画且无 ground/glass/card-rain-shell，静态天气与正文可读、无死按钮", async ({
      page,
    }) => {
      const response = await page.goto("/");
      expect(response?.status()).toBe(200);

      await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
      await expect(page.locator("header a[href='/']").first()).toBeVisible();
      await expect(page.locator("footer")).toContainText("©");
      await expect(page.locator(".weather-backdrop")).toHaveCSS(
        "pointer-events",
        "none",
      );

      const compactMainText = (
        await page
          .locator("main")
          .evaluate((element) => (element as HTMLElement).innerText)
      ).replace(/\s+/g, "");
      expect(compactMainText).toContain("晴天市");
      expect(compactMainText).toContain("雪夜城");
      expect(compactMainText).toContain("中雪");
      expect(compactMainText).toContain("22°");
      expect(compactMainText).toContain("-2°");

      await expect(page.locator(".weather-scene")).toHaveCSS(
        "pointer-events",
        "none",
      );
      await expect(page.locator(".weather-scene")).toHaveCSS(
        "animation-name",
        "none",
      );
      await expectStaticSsrWeatherOnly(page);

      // 点点滴滴列表页（挂载卡片雨的页面之一）在无脚本 reduce 下 SSR 同样不含卡片雨壳。
      const momentsResponse = await page.goto("/moments");
      expect(momentsResponse?.status()).toBe(200);
      await expect(
        page.getByRole("heading", { level: 1, name: "点点滴滴" }),
      ).toBeVisible();
      await expect(
        page.locator("main a[href^='/moments/']").first(),
      ).toBeVisible();
      await expectStaticSsrWeatherOnly(page);
    });
  });

  test("有一份不靠脚本的栏目清单，窄屏下登录入口也在里面", async ({ page }) => {
    await page.goto("/");

    const nav = page.locator("noscript nav[aria-label='站点栏目']");
    await expect(nav).toBeVisible();
    for (const [label, href] of [
      ["首页", "/"],
      ["塔罗占卜", "/tarot"],
      ["点点滴滴", "/moments"],
      ["照片墙", "/album"],
      ["纪念日", "/anniversaries"],
      ["年度回顾", "/review"],
    ]) {
      await expect(nav.getByRole("link", { name: label })).toHaveAttribute(
        "href",
        href,
      );
    }
    await expect(
      nav.getByRole("link", { name: "登录", exact: true }),
    ).toHaveAttribute("href", "/login");
    await expect(page.locator("noscript .noscript-note")).toBeVisible();
  });

  test("点了没反应的控件收起来了，能用的留着", async ({ page }) => {
    await page.goto("/");

    await expect(
      page.getByRole("button", { name: "打开导航菜单", includeHidden: true }),
    ).toBeHidden();
    await expect(
      page.getByRole("button", { name: /配色：/, includeHidden: true }),
    ).toBeHidden();
    await expect(page.getByRole("link", { name: "搜索记录" })).toBeVisible();
  });

  test("关了脚本、系统是深色：页面也是深色的", async ({ page }) => {
    await page.emulateMedia({ colorScheme: "dark" });
    await page.goto("/");

    // 没有脚本就没有 data-theme：深色全靠样式里「跟着系统走」的那一层。
    expect(await page.locator("html").getAttribute("data-theme")).toBeNull();
    expect(
      await page.evaluate(
        () => getComputedStyle(document.body).backgroundColor,
      ),
    ).toBe("rgb(23, 21, 27)");
    expect(
      await page.evaluate(
        () => getComputedStyle(document.documentElement).colorScheme,
      ),
    ).toBe("dark");
  });

  test("页面上没有横向溢出", async ({ page }) => {
    await page.goto("/");
    await expect(page.locator("footer")).toBeAttached();

    const sizes = await page.evaluate(() => ({
      scroll: document.documentElement.scrollWidth,
      inner: window.innerWidth,
    }));
    expect(sizes.scroll).toBeLessThanOrEqual(sizes.inner);
  });

  test("点点滴滴的列表是服务端渲染好的，点进去正文和配图也在", async ({
    page,
  }) => {
    const response = await page.goto("/moments");
    expect(response?.status()).toBe(200);

    await expect(
      page.getByRole("heading", { level: 1, name: "点点滴滴" }),
    ).toBeVisible();
    const card = page.getByRole("link", { name: /海边的下午/ });
    await expect(card).toBeVisible();
    await expect(
      page.getByRole("link", { name: /写给未来的一封信/ }),
    ).toContainText("输入密码打开");

    // 普通的页面跳转，不靠脚本。
    await card.click();
    await expect(
      page.getByRole("heading", { level: 1, name: "海边的下午" }),
    ).toBeVisible();
    await expect(page.locator(".article-body")).toContainText(
      "你说海水比去年凉了",
    );

    // 配图不靠脚本也显示；点开要看脚本，所以光标不装作能点。
    const image = page.locator(".article-body [data-lightbox]").first();
    await image.scrollIntoViewIfNeeded();
    await expect(image).toHaveCSS("cursor", "default");
    await expect
      .poll(() =>
        image
          .locator("img")
          .evaluate((element) => (element as HTMLImageElement).naturalWidth),
      )
      .toBeGreaterThan(0);

    await expect(
      page
        .getByRole("navigation", { name: "更早和更新的记录" })
        .getByRole("link", {
          name: /更早的一篇/,
        }),
    ).toHaveAttribute("href", "/moments/weekend-kitchen");
  });

  test("上锁的记录：没有脚本时表单收起来，改成一句提示", async ({ page }) => {
    const response = await page.goto("/moments/letter-to-future");
    expect(response?.status()).toBe(200);

    await expect(
      page.getByRole("heading", { level: 1, name: "写给未来的一封信" }),
    ).toBeVisible();
    await expect(page.locator(".article-body")).toHaveCount(0);
    await expect(page.locator("form[data-js-only]")).toBeHidden();

    const hint = page.locator("main noscript p");
    await expect(hint).toBeVisible();
    expect(await hint.textContent()).toContain("解锁需要启用 JavaScript");
  });

  test("点点滴滴的列表和详情在手机宽度下没有横向溢出", async ({ page }) => {
    for (const path of ["/moments", "/moments/seaside-afternoon"]) {
      await page.goto(path);
      await expect(page.locator("footer")).toBeAttached();
      const sizes = await page.evaluate(() => ({
        scroll: document.documentElement.scrollWidth,
        inner: window.innerWidth,
      }));
      expect(sizes.scroll, path).toBeLessThanOrEqual(sizes.inner);
    }
  });

  test("搜索是一张普通的表单，没有脚本也提交得了，结果能点进去", async ({
    page,
  }) => {
    await page.goto("/search");

    const box = page.getByRole("searchbox");
    await box.fill("海");
    await box.press("Enter");
    await expect(page).toHaveURL(/\/search\?q=%E6%B5%B7$/);
    await expect(
      page.getByRole("heading", { level: 2, name: "海边的下午" }),
    ).toBeVisible();

    await page.getByRole("link", { name: /海边的下午/ }).click();
    await expect(
      page.getByRole("heading", { level: 1, name: "海边的下午" }),
    ).toBeVisible();
  });

  test("照片墙：照片排得出来、都能加载；没有脚本时点一张是去它所属的记录", async ({
    page,
  }) => {
    await page.goto("/album");

    await expect(
      page.getByRole("heading", { level: 1, name: "照片墙" }),
    ).toBeVisible();
    const tiles = page.locator(".album-grid > li");
    expect(await tiles.count()).toBeGreaterThanOrEqual(5);

    const first = tiles.first().locator("a");
    const href = (await first.getAttribute("href")) ?? "";
    expect(href).toMatch(/^\/(moments|anniversaries)\//);
    // 有脚本时点了是看大图，没有脚本时它就是一个普通的链接
    await expect(first).toHaveCSS("cursor", "pointer");
    await first.scrollIntoViewIfNeeded();
    await expect
      .poll(() =>
        first
          .locator("img")
          .evaluate((image) => (image as HTMLImageElement).naturalWidth),
      )
      .toBeGreaterThan(0);

    await first.click();
    expect(new URL(page.url()).pathname).toBe(
      new URL(href, page.url()).pathname,
    );
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  });

  test("年度回顾：数字和两张图是服务端渲染好的，年份切换是链接，打印按钮收起来、换成一句提示", async ({
    page,
  }) => {
    await page.goto("/review");

    await expect(
      page.getByRole("heading", { level: 1, name: /\d{4} 年度回顾/ }),
    ).toBeVisible();
    // 给读屏的那一份就是最终值
    const numbers = await page
      .locator("main dl .sr-only")
      .evaluateAll((nodes) => nodes.map((node) => node.textContent ?? ""));
    expect(numbers.length).toBeGreaterThanOrEqual(4);
    for (const number of numbers) {
      expect(number).toMatch(/^\d[\d,]*$/);
    }
    await expect(
      page.getByRole("heading", { name: "哪个月写得最勤" }),
    ).toBeVisible();
    await expect(
      page.getByRole("heading", { name: "这一年的心情" }),
    ).toBeVisible();
    await expect(
      page.getByRole("button", {
        name: "打印 / 保存 PDF",
        includeHidden: true,
      }),
    ).toBeHidden();
    await expect(page.locator("main noscript p")).toContainText("Ctrl+P");

    const years = page
      .getByRole("navigation", { name: "切换年份" })
      .getByRole("link");
    expect(await years.count()).toBeGreaterThan(0);
    await years.first().click();
    await expect(page).toHaveURL(/\/review\/\d{4}$/);
    await expect(
      page.getByRole("heading", { level: 1, name: /\d{4} 年度回顾/ }),
    ).toBeVisible();
  });

  test("纪念日：时间轴、每年提醒和月历都在；翻月、换历法、选月份都不靠脚本", async ({
    page,
  }) => {
    await page.goto("/anniversaries");

    expect(
      await page
        .getByRole("region", { name: "时间轴" })
        .getByRole("link")
        .count(),
    ).toBeGreaterThanOrEqual(3);
    expect(
      await page
        .getByRole("region", { name: "每年提醒" })
        .getByRole("link")
        .count(),
    ).toBeGreaterThanOrEqual(1);
    // 桌面是 table，手机 agenda 是有同样年月名称的 region；两种都无脚本可读。
    const calendar = page.getByRole("table").or(
      page.getByRole("region", {
        name: /^\d{4} 年 .+，(?:公历|农历)$/,
      }),
    );
    await expect(calendar).toHaveAccessibleName(/\d{4} 年 \d+ 月，公历/);

    await page.getByRole("link", { name: "下一个月" }).click();
    await expect(page).toHaveURL(/\/anniversaries\?year=\d{4}&month=\d+$/);
    await expect(calendar).toHaveAccessibleName(/\d{4} 年 \d+ 月，公历/);

    await page
      .getByRole("group", { name: "按哪种历法看" })
      .getByRole("link", { name: "农历", exact: true })
      .click();
    await expect(page).toHaveURL(/calendar=lunar/);
    await expect(calendar).toHaveAccessibleName(/，农历$/);

    // 选月份是一张 GET 表单：年月都在地址里，历法用一个隐藏项带着
    const form = page.getByRole("form", { name: "选择月份" });
    await form.locator("select[name='month']").selectOption("1");
    await form.getByRole("button", { name: "查看" }).click();
    await expect(page).toHaveURL(/calendar=lunar&year=\d{4}&month=1$/);
    await expect(calendar).toHaveAccessibleName(/\d{4} 年 .+，农历$/);
  });

  test("花信：当前状态、统计、月历和历史都能读，登记按钮收起来", async ({
    page,
  }) => {
    await signIn(page);
    const response = await page.goto("/cycles");
    expect(response?.status()).toBe(200);

    await expect(
      page.getByRole("heading", { level: 1, name: "花信如期" }),
    ).toBeVisible();
    await expect(page.getByText("CURRENT STATUS")).toBeVisible();
    await expect(page.getByText("平均周期")).toBeVisible();
    await expect(page.getByRole("group", { name: "花信月历" })).toBeVisible();
    await expect(page.getByText("历史时间轴")).toBeVisible();
    // 登记和补充都要靠脚本：按钮收起来，换成一句提示
    await expect(page.getByRole("button", { name: "今天开始" })).toHaveCount(0);
    await expect(page.getByRole("button", { name: "补记一次" })).toHaveCount(0);
    await expect(page.locator("main noscript .noscript-note")).toContainText(
      "登记和补充花信需要启用 JavaScript",
    );
    // 翻月不靠脚本：上一个月、下一个月是链接
    await expect(
      page.getByRole("link", { name: "上一个月", exact: true }),
    ).toHaveAttribute("href", /\/cycles\?year=\d{4}&month=\d+/);
    await expect(
      page.getByRole("link", { name: "下一个月", exact: true }),
    ).toHaveAttribute("href", /\/cycles\?year=\d{4}&month=\d+/);

    const sizes = await page.evaluate(() => ({
      scroll: document.documentElement.scrollWidth,
      inner: window.innerWidth,
    }));
    expect(sizes.scroll).toBeLessThanOrEqual(sizes.inner);
  });

  test("心意商城：公开的心愿和筛选链接都能用，兑换按钮收起来", async ({
    page,
  }) => {
    const response = await page.goto("/shop");
    expect(response?.status()).toBe(200);

    await expect(
      page.getByRole("heading", { level: 1, name: "心意商城" }),
    ).toBeVisible();
    await expect(page.getByText("一起看一次日出")).toBeVisible();
    // 私密的心愿不给访客看；登录后才能兑换这句提示也在
    await expect(page.getByText("做一顿不放辣椒的晚饭")).toHaveCount(0);
    await expect(page.getByText("登录后才能兑换").first()).toBeVisible();
    await expect(page.getByRole("button", { name: "立即兑换" })).toHaveCount(0);

    // 按发布者筛选是普通的链接
    await page.getByRole("link", { name: "她发布的" }).click();
    await expect(page).toHaveURL(/\/shop\?seller=girl/);
    await expect(page.getByText("牵手逛一圈旧书市集")).toBeVisible();
    await expect(page.getByText("一起看一次日出")).toHaveCount(0);

    const sizes = await page.evaluate(() => ({
      scroll: document.documentElement.scrollWidth,
      inner: window.innerWidth,
    }));
    expect(sizes.scroll).toBeLessThanOrEqual(sizes.inner);
  });

  test("搜索、照片墙、年度回顾、纪念日在手机宽度下都没有横向溢出", async ({
    page,
  }) => {
    for (const path of [
      "/search?q=海",
      "/album",
      "/review",
      "/anniversaries",
      "/anniversaries?calendar=lunar",
    ]) {
      await page.goto(path);
      await expect(page.locator("footer")).toBeAttached();
      const sizes = await page.evaluate(() => ({
        scroll: document.documentElement.scrollWidth,
        inner: window.innerWidth,
      }));
      expect(sizes.scroll, path).toBeLessThanOrEqual(sizes.inner);
    }
  });
});

test("首页的区块、计时数字和图片都是服务端渲染好的", async ({ page }) => {
  await page.goto("/");

  await expect(
    page.getByRole("heading", { level: 1, name: "两个人的小宇宙" }),
  ).toBeVisible();
  for (const name of ["相伴", "心动珍藏", "我们的专属空间", "最近的点点滴滴"]) {
    await expect(page.getByRole("region", { name })).toBeAttached();
  }

  // 计时没有脚本就停在服务端渲染的那一刻，但四位数字和读屏用的概述都在。
  const together = page.getByRole("region", { name: "相伴" });
  const digits = together.locator("[aria-hidden='true'] strong");
  await expect(digits).toHaveCount(4);
  await expect(digits.nth(3)).toHaveText(/^\d{2}$/);
  await expect(together).toContainText(/在一起 \d+ 天/);

  // 首屏那张封面不靠脚本也能显示。
  const first = page.locator("main img").first();
  await expect(first).toBeVisible();
  await expect
    .poll(() => first.evaluate((img) => (img as HTMLImageElement).naturalWidth))
    .toBeGreaterThan(0);
});

test("禁用 JavaScript 的桌面宽度：常驻导航和登录入口可用，回退清单不重复出现", async ({
  page,
}) => {
  test.skip(
    test.info().project.name !== "desktop-chromium",
    "常驻导航只在桌面项目里出现",
  );

  await page.setViewportSize({ width: 1440, height: 800 });
  await page.goto("/");

  const nav = page.getByRole("navigation", { name: "站内导航" });
  await expect(nav).toBeVisible();
  await expect(nav.getByRole("link", { name: "点点滴滴" })).toHaveAttribute(
    "href",
    "/moments",
  );
  await expect(
    page.getByRole("link", { name: "登录", exact: true }),
  ).toBeVisible();
  await expect(
    page.locator("noscript nav[aria-label='站点栏目']"),
  ).toBeHidden();
});

test("塔罗占卜：抽牌的牌桌收起来，换成一句提示；抽过的牌和牌义读得到，详情页也在", async ({
  page,
}) => {
  await signIn(page);
  const response = await page.goto("/tarot");
  expect(response?.status()).toBe(200);

  await expect(
    page.getByRole("heading", { level: 1, name: "塔罗占卜" }),
  ).toBeVisible();
  // 牌桌全靠脚本：收起来，换成一句提示
  await expect(page.getByRole("button", { name: "洗牌" })).toHaveCount(0);
  await expect(page.locator("main noscript .noscript-note")).toContainText(
    "抽牌需要启用 JavaScript",
  );
  await expect(
    page.getByRole("heading", { name: "我们抽过的牌" }),
  ).toBeVisible();

  // 演示数据里有三次占卜：历史里的牌面（翻开的小牌）是服务端渲染好的
  const history = page.getByRole("region", { name: "我们抽过的牌" });
  await expect(
    history.locator(".tarot-card[data-flipped]").first(),
  ).toBeVisible();

  // 点进一条看牌意
  const first = history.getByRole("link").first();
  await first.click();
  await expect(page).toHaveURL(/\/tarot\/readings\/\d+$/);
  await expect(page.locator(".tarot-lines")).toBeVisible();
  await expect(page.locator(".tarot-lines dt").first()).toBeVisible();
  await expect(page.getByRole("link", { name: "回到塔罗占卜" })).toBeVisible();
  await expect(page.getByRole("button", { name: "洗牌" })).toHaveCount(0);

  const sizes = await page.evaluate(() => ({
    scroll: document.documentElement.scrollWidth,
    inner: window.innerWidth,
  }));
  expect(sizes.scroll).toBeLessThanOrEqual(sizes.inner);
});
