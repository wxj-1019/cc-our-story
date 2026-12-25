import { expect, test as base } from "@playwright/test";

/**
 * 每个页面都收集控制台报错和未捕获异常。
 * 水合错误只打在控制台，页面照样显示，不主动收集就发现不了。
 */
export const test = base.extend<{ consoleErrors: string[] }>({
  consoleErrors: [
    async ({ page }, use) => {
      const errors: string[] = [];
      page.on("console", (message) => {
        if (message.type() === "error") errors.push(message.text());
      });
      page.on("pageerror", (error) => errors.push(error.message));
      await use(errors);
    },
    { auto: true },
  ],
});

export { expect };
