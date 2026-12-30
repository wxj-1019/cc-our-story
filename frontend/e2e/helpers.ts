import AxeBuilder from "@axe-core/playwright";
import { readFileSync } from "node:fs";
import path from "node:path";
import { request } from "@playwright/test";
import type { APIRequestContext, Page } from "@playwright/test";
import { expect, test } from "./fixtures";

// 沙箱里空库首次启动时按这份配置建两个账号，口令固定，供测试登录（见 e2e/start-backend.mjs）。
// Playwright 会把测试和它引用的脚本都转成 CommonJS：import.meta 用不了，只能靠 __dirname 找同目录的文件。
export const accounts: {
  boy: { userName: string; password: string };
  girl: { userName: string; password: string };
} = JSON.parse(readFileSync(path.join(__dirname, "accounts.json"), "utf8"));

/**
 * 演示内容里谁都能看的一篇、上了锁的一篇（口令见 DemoSeeder.LockedPassword）和唯一的一篇草稿。
 * 匿名访客从任何一个入口都不该读到后两篇的正文。
 */
export const publicTitle = "海边的下午";
export const lockedSlug = "letter-to-future";
export const lockedTitle = "写给未来的一封信";
export const lockedPassword = "demo-lock";
export const draftSlug = "new-year-fireworks";

/** 只出现在正文里、不会出现在标题或摘要里的几句。 */
export const lockedLetter = "这封信写给五年以后的我们";
export const draftBody = "人很多，烟花很响";
export const privateTexts = [lockedLetter, draftBody, "这一篇还没写完"];

/** JSON 里所有字符串值摊平成一串，后端把中文转成 \uXXXX 也能查到。 */
export function flatten(value: unknown, into: string[] = []): string[] {
  if (typeof value === "string") into.push(value);
  else if (Array.isArray(value)) value.forEach((item) => flatten(item, into));
  else if (value && typeof value === "object")
    Object.values(value).forEach((item) => flatten(item, into));
  return into;
}

/**
 * 一段响应正文里不该有上锁和草稿的正文。
 * control 是这个响应里一定查得到的公开内容：查得到它，才说明「没查到私密内容」不是漏查。
 */
export async function expectNoPrivateText(
  name: string,
  body: string,
  control = publicTitle,
) {
  expect(body, `${name} 是空的`).not.toBe("");
  expect(body, `${name} 里应当有公开内容`).toContain(control);
  for (const text of privateTexts) {
    expect(body, `${name} 里不该有「${text}」`).not.toContain(text);
  }
}

/**
 * 页面上每张图滚到可见时都能加载出来。
 * 懒加载的图片离视口太远时浏览器本来就不会去取，所以不能滚回顶部再检查「是否都加载了」。
 */
export async function expectEveryImageLoads(
  page: Page,
  {
    scope = "main img",
    minimum = 1,
  }: { scope?: string; minimum?: number } = {},
) {
  const images = page.locator(scope);
  const count = await images.count();
  expect(count, "页面上应当有图片").toBeGreaterThanOrEqual(minimum);

  for (let index = 0; index < count; index++) {
    const image = images.nth(index);
    const src = await image.getAttribute("src");
    await image.scrollIntoViewIfNeeded();
    await expect
      .poll(
        () =>
          image.evaluate(
            (element) =>
              (element as HTMLImageElement).complete &&
              (element as HTMLImageElement).naturalWidth > 0,
          ),
        { message: `第 ${index + 1} 张图片（${src}）应当加载出来` },
      )
      .toBe(true);
  }
  return count;
}

/** 页面没有横向溢出。 */
export async function expectNoHorizontalOverflow(page: Page, name = "") {
  await expect
    .poll(
      () =>
        page.evaluate(
          () =>
            document.documentElement.scrollWidth -
            document.documentElement.clientWidth,
        ),
      { message: `${name}不该出现横向溢出`.trim() },
    )
    .toBeLessThanOrEqual(0);
}

/** 墙上的一张照片量出来的样子。位置按文档坐标记，量之前滚过页也不受影响。 */
export type WallTile = {
  href: string | null;
  top: number;
  bottom: number;
  left: number;
  right: number;
  /** 格子的宽除以高。 */
  boxRatio: number;
  /** 图片自己的宽除以高（按加载出来的缩略图量）。 */
  imageRatio: number;
  /** 图片铺满了格子。 */
  fillsBox: boolean;
};

/**
 * 把墙上每张照片滚一遍（缩略图是懒加载的，不滚到眼前不会去取），等它们都加载出来，再量每个格子。
 * 要在照片墙的页面上调用。
 */
export async function measureWall(page: Page): Promise<WallTile[]> {
  const tiles = page.locator(".album-grid > li");
  const count = await tiles.count();
  for (let index = 0; index < count; index++) {
    await tiles.nth(index).scrollIntoViewIfNeeded();
  }
  await expect
    .poll(
      () =>
        page.evaluate(() =>
          [
            ...document.querySelectorAll<HTMLImageElement>(".album-grid img"),
          ].every((image) => image.complete && image.naturalWidth > 0),
        ),
      { message: "墙上的缩略图都应当加载出来", timeout: 30_000 },
    )
    .toBe(true);

  // 滚动到最后一张时鼠标可能还停在照片上，先移开并等缩放过渡结束，
  // 避免把 hover 中间帧的尺寸误当成布局尺寸。
  await page.mouse.move(0, 0);
  await expect
    .poll(
      () =>
        page.evaluate(() =>
          [
            ...document.querySelectorAll<HTMLImageElement>(".album-grid img"),
          ].every((image) => {
            const transform = getComputedStyle(image).transform;
            return (
              transform === "none" || transform === "matrix(1, 0, 0, 1, 0, 0)"
            );
          }),
        ),
      { timeout: 3_000 },
    )
    .toBe(true);

  return page.evaluate(() => {
    const scrollX = window.scrollX;
    const scrollY = window.scrollY;
    return [...document.querySelectorAll<HTMLElement>(".album-grid > li")].map(
      (tile) => {
        const link = tile.querySelector("a") as HTMLElement;
        const image = tile.querySelector("img") as HTMLImageElement;
        const box = link.getBoundingClientRect();
        const inside = image.getBoundingClientRect();
        return {
          href: link.getAttribute("href"),
          top: box.top + scrollY,
          bottom: box.bottom + scrollY,
          left: box.left + scrollX,
          right: box.right + scrollX,
          boxRatio: box.width / box.height,
          imageRatio: image.naturalWidth / image.naturalHeight,
          fillsBox:
            Math.abs(inside.width - box.width) < 1 &&
            Math.abs(inside.height - box.height) < 1,
        };
      },
    );
  });
}

// 排墙时长宽比夹在这个范围里（见 src/features/album/album-query.ts）。
const MIN_WALL_RATIO = 0.6;
const MAX_WALL_RATIO = 2.2;

/**
 * 每张照片的格子就是它自己的长宽比（太长太窄的夹回上面那个范围），同一页里没有两张照片重叠。
 * 行高按列宽的百分之一取整：最宽的照片（2.2）要占 46 行，长宽比刚好比这条线窄一点点的会多占一行，
 * 格子和图片差到 2.1%，所以余量留 3%。
 */
export function expectWallKeepsRatios(tiles: WallTile[]) {
  expect(tiles.length, "墙上应当有照片").toBeGreaterThan(0);
  for (const tile of tiles) {
    const expected = Math.min(
      MAX_WALL_RATIO,
      Math.max(MIN_WALL_RATIO, tile.imageRatio),
    );
    expect(
      Math.abs(tile.boxRatio / expected - 1),
      `${tile.href} 的格子高宽比是 ${tile.boxRatio.toFixed(3)}，图片是 ${tile.imageRatio.toFixed(3)}`,
    ).toBeLessThan(0.03);
    expect(tile.fillsBox, `${tile.href} 的图片应当铺满格子`).toBe(true);
  }

  for (let i = 0; i < tiles.length; i++) {
    for (let j = i + 1; j < tiles.length; j++) {
      const a = tiles[i];
      const b = tiles[j];
      const overlaps =
        a.left < b.right &&
        b.left < a.right &&
        a.top < b.bottom &&
        b.top < a.bottom;
      expect(overlaps, `${a.href} 和 ${b.href} 重叠了`).toBe(false);
    }
  }
}

/** 关闭还留在页面上的 Toast，等退出动画收完再检查稳定页面的无障碍。 */
export async function dismissToasts(page: Page) {
  const toasts = page.locator("[data-sonner-toast]");
  for (let guard = 0; guard < 12; guard++) {
    const count = await toasts.count();
    if (count === 0) return;
    const close = toasts.first().getByRole("button", { name: "Close toast" });
    if (await close.count()) {
      try {
        // Toast 退出时会移动并很快卸载，Playwright 的稳定性等待可能一直等不到；直接发 DOM 点击。
        await close.evaluate((button: HTMLElement) => button.click());
      } catch {
        // 也可能在调用前就已经自动消失了，下面的数量断言会确认。
      }
    }
    await expect(toasts).toHaveCount(count - 1);
  }
  await expect(toasts).toHaveCount(0);
}

/**
 * 无障碍检查没有违规项。
 * 有的话，报错里带上每一处量到的颜色和比例，以及当时页面的主题、背景色、正在跑的过渡和动画：
 * 偶发的「对比度不足」要靠这些才分得清是样式真有问题，还是分析恰好落在了颜色过渡的中途。
 */
export async function expectNoAxeViolations(page: Page) {
  const results = await new AxeBuilder({ page }).analyze();
  if (results.violations.length === 0) return;

  const state = await page.evaluate(() => {
    const body = getComputedStyle(document.body);
    const name = (animation: Animation) => {
      const target = (animation.effect as KeyframeEffect | null)?.target;
      const tag = target instanceof Element ? target.tagName : "?";
      return "transitionProperty" in animation
        ? `${animation.transitionProperty}@${tag}`
        : `${(animation as CSSAnimation).animationName}@${tag}`;
    };
    return {
      主题: document.documentElement.getAttribute("data-theme"),
      背景: body.backgroundColor,
      文字: body.color,
      正在跑的: document
        .getAnimations()
        .filter((animation) => animation.playState === "running")
        .slice(0, 8)
        .map(name),
    };
  });
  const lines = results.violations.flatMap(({ id, impact, nodes }) => [
    `${id}（${impact}，${nodes.length} 处）`,
    ...nodes
      .slice(0, 3)
      .map(
        ({ target, failureSummary }) =>
          `  ${target.join(" ")}：${(failureSummary ?? "")
            .replace(/\s+/g, " ")
            .slice(0, 240)}`,
      ),
  ]);
  throw new Error(
    `无障碍检查有 ${results.violations.length} 类违规。\n当时的页面：${JSON.stringify(
      state,
    )}\n${lines.join("\n")}`,
  );
}

/**
 * 直接走接口登录（口令是沙箱里固定的那个）。登录状态写进这个浏览器上下文的 Cookie，
 * 之后打开页面就是登录后的样子。适合「登录只是前提」的用例；登录页本身的表现由 auth.spec.ts 从页面走。
 */
export async function signIn(page: Page, who: "boy" | "girl" = "boy") {
  await signInRequest(page.request, who);
}

async function signInRequest(
  request: APIRequestContext,
  who: "boy" | "girl" = "boy",
) {
  const account = accounts[who];
  // 登录是写请求，和别的写请求一样要带防伪令牌；令牌和 Cookie 是一对，得由这个上下文自己去要。
  const me = await (await request.get("/api/v1/me")).json();
  const response = await request.post("/api/v1/auth/login", {
    headers: { "x-csrf-token": me.csrfToken },
    data: { ...account, rememberMe: false, returnUrl: "/" },
  });
  expect(response.status(), "接口登录应当成功").toBe(200);
}

/** 新建出来的记录。 */
export type CreatedMoment = { id: number; slug: string; url: string };

const createdMoment = "created-moment";

/**
 * 记下这个用例建出来的记录，removeTrackedMoments 会把它删掉。
 * 写操作的用例共用一套沙箱，记录堆多了会把后台列表的第一页挤满，所以每个用例跑完都清掉自己建的那几篇。
 * createMoment 会自动记；从页面上写出来的那几篇，拿到编号后由用例自己记一下。
 */
export function trackMoment(id: number) {
  test.info().annotations.push({
    type: createdMoment,
    description: String(id),
  });
}

/**
 * 删掉这个用例建过的记录（见 trackMoment）。放在 test.afterEach 里调用，用例中途失败了也会清。
 * 另开一个接口上下文登录去删，不借用用例自己的页面：有的用例跑到最后已经退出了登录。
 */
export async function removeTrackedMoments(baseURL: string) {
  const ids = test
    .info()
    .annotations.filter((annotation) => annotation.type === createdMoment)
    .map((annotation) => Number(annotation.description));
  if (ids.length === 0) return;

  const context = await request.newContext({ baseURL });
  try {
    await signInRequest(context);
    for (const id of ids) {
      const me = await (await context.get("/api/v1/me")).json();
      const response = await context.post(
        `/api/v1/admin/moments/${id}/delete`,
        { headers: { "x-csrf-token": me.csrfToken }, data: {} },
      );
      // 404 是用例自己已经删过（比如「删除」那一条）。
      expect([200, 404], `清掉用例建的记录 ${id}`).toContain(response.status());
    }
  } finally {
    await context.dispose();
  }
}

/**
 * 直接走接口新建一篇记录（要先登录）。适合「有一篇记录可改」只是前提的用例，
 * 真正从页面上写一篇的过程由 admin.spec.ts 单独走一遍。
 */
export async function createMoment(
  page: Page,
  moment: {
    title: string;
    content?: string;
    password?: string;
    status?: "published" | "draft";
    allowComment?: boolean;
    /** 已经上传好的图片地址（见 admin.spec.ts 里上传的办法）。 */
    coverUrl?: string;
    mood?: string;
    location?: string;
    /** 发生日期，按后台表单里的填法（yyyy-MM-ddTHH:mm，站点时区）。不给就是现在。 */
    momentDate?: string;
  },
): Promise<CreatedMoment> {
  const me = await (await page.request.get("/api/v1/me")).json();
  const response = await page.request.post("/api/v1/admin/moments", {
    headers: { "x-csrf-token": me.csrfToken },
    data: {
      title: moment.title,
      content: moment.content ?? "给端到端测试用的一篇。",
      password: moment.password ?? null,
      clearPassword: false,
      status: moment.status ?? "published",
      allowComment: moment.allowComment ?? true,
      ...(moment.coverUrl === undefined ? {} : { coverUrl: moment.coverUrl }),
      ...(moment.mood === undefined ? {} : { mood: moment.mood }),
      ...(moment.location === undefined ? {} : { location: moment.location }),
      ...(moment.momentDate === undefined
        ? {}
        : { momentDate: moment.momentDate }),
    },
  });
  expect(response.status(), "接口新建记录应当成功").toBe(201);
  const created = (await response.json()) as CreatedMoment;
  trackMoment(created.id);
  return created;
}
