import type { Locator, Page } from "@playwright/test";
import { expect, test } from "@playwright/test";
import { expectNoHorizontalOverflow } from "./helpers";

// 天气浏览器验收共用的定位、动画相位、可见性与截图工具。
// 放在非 .spec.ts 模块里，避免跨 spec 互相 import 导致用例重复注册。

export function weatherRegion(page: Page) {
  return page.getByRole("region", { name: "当前天气" });
}

export function weatherSceneLocator(page: Page) {
  return page.locator(".weather-scene");
}

/** 近景玻璃水滴层：与 .weather-scene 同级挂在 .weather-backdrop 下，不是 scene 也不带 particle。 */
export function rainGlassLocator(page: Page) {
  return page.locator(".weather-rain-glass");
}

/** 切城按钮在 SSR 后、React 水合前可点但不生效；把点击与 aria-pressed 同步放进一次重试。 */
export async function switchCityButtonClick(button: Locator) {
  await expect(async () => {
    await button.click();
    await expect(button).toHaveAttribute("aria-pressed", "true", {
      timeout: 1_500,
    });
  }).toPass({ timeout: 10_000 });
}

/** 只取 CSS 关键帧动画，排除 Motion 整帧交叉淡化产生的 WAAPI 过渡。 */
async function sceneCssTimes(page: Page) {
  return weatherSceneLocator(page).evaluate((element) =>
    element
      .getAnimations({ subtree: true })
      .filter(
        (animation): animation is CSSAnimation =>
          animation instanceof CSSAnimation &&
          (animation.playState === "running" ||
            animation.playState === "paused"),
      )
      .map((animation) =>
        typeof animation.currentTime === "number" ? animation.currentTime : 0,
      ),
  );
}

export async function sceneCssPlayStates(page: Page) {
  return weatherSceneLocator(page).evaluate((element) =>
    element
      .getAnimations({ subtree: true })
      .filter(
        (animation) =>
          animation instanceof CSSAnimation &&
          (animation.playState === "running" ||
            animation.playState === "paused"),
      )
      .map((animation) => animation.playState),
  );
}

export async function expectSceneCssAnimationsPaused(page: Page) {
  await expect
    .poll(async () => {
      const states = await sceneCssPlayStates(page);
      return states.length > 0 && states.every((state) => state === "paused");
    })
    .toBe(true);
}

export async function expectSceneCssAnimationsRunning(page: Page) {
  await expect
    .poll(async () => {
      const states = await sceneCssPlayStates(page);
      return states.length > 0 && states.every((state) => state === "running");
    })
    .toBe(true);
}

/** 暂停时不只看 playState，也持续采样到动画时钟真正冻结，覆盖浏览器 pending pause 的最后一帧。 */
export async function expectScenePhaseFrozen(page: Page, waitMs = 140) {
  await expect
    .poll(async () => {
      const before = await sceneCssTimes(page);
      if (before.length === 0) return false;
      await page.waitForTimeout(waitMs);
      const after = await sceneCssTimes(page);
      return (
        after.length === before.length &&
        after.every((time, index) => time === before[index])
      );
    })
    .toBe(true);
}

export async function expectScenePhaseAdvancing(page: Page, waitMs = 140) {
  const before = await sceneCssTimes(page);
  expect(before.length, "恢复后场景内应有 CSS 循环动画").toBeGreaterThan(0);
  await page.waitForTimeout(waitMs);
  const after = await sceneCssTimes(page);
  expect(after.length).toBe(before.length);
  expect(after.some((time, index) => time > before[index])).toBe(true);
}

// ---- 全背板（scene + glass）与玻璃层探针：只读取 CSSAnimation，不改动上面旧 scene 探针的统计口径。 ----

export async function backdropCssPlayStates(page: Page): Promise<string[]> {
  return page.locator(".weather-backdrop").evaluate((element) =>
    element
      .getAnimations({ subtree: true })
      .filter(
        (animation) =>
          animation instanceof CSSAnimation &&
          (animation.playState === "running" ||
            animation.playState === "paused"),
      )
      .map((animation) => animation.playState),
  );
}

export async function glassCssPlayStates(page: Page): Promise<string[]> {
  return rainGlassLocator(page).evaluate((element) =>
    element
      .getAnimations({ subtree: true })
      .filter(
        (animation) =>
          animation instanceof CSSAnimation &&
          (animation.playState === "running" ||
            animation.playState === "paused"),
      )
      .map((animation) => animation.playState),
  );
}

export async function expectBackdropCssAnimationsPaused(page: Page) {
  await expect
    .poll(
      async () => {
        const states = await backdropCssPlayStates(page);
        return states.length > 0 && states.every((state) => state === "paused");
      },
      {
        message:
          ".weather-backdrop 内 scene 与 glass 的 CSSAnimation 应全部 paused",
      },
    )
    .toBe(true);
}

export async function expectBackdropCssAnimationsRunning(page: Page) {
  await expect
    .poll(
      async () => {
        const states = await backdropCssPlayStates(page);
        return (
          states.length > 0 && states.every((state) => state === "running")
        );
      },
      {
        message:
          ".weather-backdrop 内 scene 与 glass 的 CSSAnimation 应全部 running",
      },
    )
    .toBe(true);
}

export async function expectGlassCssAnimationsPaused(page: Page) {
  await expect
    .poll(
      async () => {
        const states = await glassCssPlayStates(page);
        return states.length > 0 && states.every((state) => state === "paused");
      },
      { message: ".weather-rain-glass 内应有 CSSAnimation 且全部 paused" },
    )
    .toBe(true);
}

export async function expectGlassCssAnimationsRunning(page: Page) {
  await expect
    .poll(
      async () => {
        const states = await glassCssPlayStates(page);
        return (
          states.length > 0 && states.every((state) => state === "running")
        );
      },
      { message: ".weather-rain-glass 内应有 CSSAnimation 且全部 running" },
    )
    .toBe(true);
}

/**
 * 卡片雨探针目标：root CSS 选择器或 root Locator（可为 .weather-card-rain-shell、外层卡片或 a 容器）。
 * 默认遍历全部 .weather-card-rain-shell 子树，只统计 CSSAnimation（排除 Motion 壳淡入淡出的 WAAPI），自动去重。
 * 传入具体卡片壳可避免把离屏被 IO 暂停的其他卡片壳误判为失败。
 */
export type CardRainProbeTarget = string | Locator;

const DEFAULT_CARD_RAIN_ROOT_SELECTOR = ".weather-card-rain-shell";

function cardRainRootLocator(
  page: Page,
  target?: CardRainProbeTarget,
): Locator {
  if (target === undefined) {
    return page.locator(DEFAULT_CARD_RAIN_ROOT_SELECTOR);
  }
  return typeof target === "string" ? page.locator(target) : target;
}

type CardRainClockProgress = {
  count: number;
  runningAtStart: number;
  pausedAtStart: number;
  stillRunning: number;
  stillPaused: number;
  advanced: number;
  unchanged: number;
};

/** 同一批 CSSAnimation 实例在短采样窗口前后各读一次 playState 与 currentTime，支持条件轮询与冻结/推进校验。 */
async function measureCardRainCssClocks(
  page: Page,
  target?: CardRainProbeTarget,
  waitMs = 140,
): Promise<CardRainClockProgress> {
  return cardRainRootLocator(page, target).evaluateAll(
    (roots, wait) =>
      new Promise<CardRainClockProgress>((resolve) => {
        const found = new Set<Animation>();
        const animations: CSSAnimation[] = [];
        for (const root of roots) {
          for (const animation of root.getAnimations({ subtree: true })) {
            if (
              animation instanceof CSSAnimation &&
              (animation.playState === "running" ||
                animation.playState === "paused") &&
              !found.has(animation)
            ) {
              found.add(animation);
              animations.push(animation);
            }
          }
        }
        const timeOf = (animation: CSSAnimation) =>
          typeof animation.currentTime === "number" ? animation.currentTime : 0;
        const startStates = animations.map((animation) => animation.playState);
        const before = animations.map(timeOf);

        setTimeout(() => {
          let runningAtStart = 0;
          let pausedAtStart = 0;
          let stillRunning = 0;
          let stillPaused = 0;
          let advanced = 0;
          let unchanged = 0;
          animations.forEach((animation, index) => {
            if (startStates[index] === "running") runningAtStart += 1;
            if (startStates[index] === "paused") pausedAtStart += 1;
            const now = timeOf(animation);
            if (
              startStates[index] === "running" &&
              animation.playState === "running"
            ) {
              stillRunning += 1;
              if (now > before[index]) advanced += 1;
            }
            if (
              startStates[index] === "paused" &&
              animation.playState === "paused"
            ) {
              stillPaused += 1;
              if (now === before[index]) unchanged += 1;
            }
          });
          resolve({
            count: animations.length,
            runningAtStart,
            pausedAtStart,
            stillRunning,
            stillPaused,
            advanced,
            unchanged,
          });
        }, wait);
      }),
    waitMs,
  );
}

/**
 * 目标范围内的卡片雨 CSSAnimation 真实处于 running 且所有时钟在短采样内持续推进。
 * 使用 expect.poll 做条件等待（内部只包含固定长度采样窗口，不用任意 sleep 代替条件等待）。
 */
export async function expectCardRainCssAnimationsRunning(
  page: Page,
  target?: CardRainProbeTarget,
  waitMs = 140,
) {
  await expect
    .poll(
      async () => {
        const result = await measureCardRainCssClocks(page, target, waitMs);
        return (
          result.count > 0 &&
          result.stillRunning === result.count &&
          result.advanced === result.count
        );
      },
      {
        message:
          "目标卡片雨壳内应有 CSSAnimation 且全部 running、currentTime 推进",
      },
    )
    .toBe(true);
}

/** 目标范围内的卡片雨 CSSAnimation 全部保持 paused 且 currentTime 不推进。 */
export async function expectCardRainCssAnimationsPaused(
  page: Page,
  target?: CardRainProbeTarget,
  waitMs = 140,
) {
  await expect
    .poll(
      async () => {
        const result = await measureCardRainCssClocks(page, target, waitMs);
        return (
          result.count > 0 &&
          result.stillPaused === result.count &&
          result.unchanged === result.count
        );
      },
      {
        message:
          "目标卡片雨壳内应有 CSSAnimation 且全部 paused、currentTime 冻结",
      },
    )
    .toBe(true);
}

export type CardRainStrikerImpactClockPair = {
  x: string;
  strikerTime: number;
  impactTime: number;
  strikerPlayState: string;
  impactPlayState: string;
};

/**
 * 按 --x 位置配对目标卡片雨壳中实际渲染的 incoming striker 与同落点 impact 的元素级 CSSAnimation
 * （排除 impact 的 ::before/::after 伪元素水花动画，也跳过 force/coarse 下 display:none 的减量粒子）。
 */
export async function readCardRainStrikerImpactClocks(
  page: Page,
  target: CardRainProbeTarget,
): Promise<CardRainStrikerImpactClockPair[]> {
  return cardRainRootLocator(page, target).evaluateAll((roots) => {
    const pairs: CardRainStrikerImpactClockPair[] = [];
    const visitedStrikers = new Set<Element>();
    const isRendered = (element: Element) =>
      getComputedStyle(element).display !== "none" &&
      getComputedStyle(element).visibility !== "hidden";

    for (const root of roots) {
      const impactsByX = new Map<string, Element>();
      for (const impact of root.querySelectorAll(".weather-card-rain-impact")) {
        if (isRendered(impact)) {
          impactsByX.set(
            getComputedStyle(impact).getPropertyValue("--x").trim(),
            impact,
          );
        }
      }

      for (const striker of root.querySelectorAll(
        ".weather-card-rain-striker",
      )) {
        if (!isRendered(striker) || visitedStrikers.has(striker)) continue;
        visitedStrikers.add(striker);
        const x = getComputedStyle(striker).getPropertyValue("--x").trim();
        const impact = impactsByX.get(x);
        if (!impact) continue;

        const strikerAnim = striker
          .getAnimations()
          .find(
            (animation): animation is CSSAnimation =>
              animation instanceof CSSAnimation &&
              animation.animationName === "weather-rain-striker-fall" &&
              (animation.playState === "running" ||
                animation.playState === "paused"),
          );
        const impactAnim = impact
          .getAnimations()
          .find(
            (animation): animation is CSSAnimation =>
              animation instanceof CSSAnimation &&
              animation.animationName === "weather-card-impact-ring" &&
              (animation.playState === "running" ||
                animation.playState === "paused"),
          );
        if (!strikerAnim || !impactAnim) continue;

        pairs.push({
          x,
          strikerTime:
            typeof strikerAnim.currentTime === "number"
              ? strikerAnim.currentTime
              : 0,
          impactTime:
            typeof impactAnim.currentTime === "number"
              ? impactAnim.currentTime
              : 0,
          strikerPlayState: strikerAnim.playState,
          impactPlayState: impactAnim.playState,
        });
      }
    }
    return pairs;
  });
}

type BackdropClockProgress = {
  count: number;
  stillPaused: number;
  unchanged: number;
  stillRunning: number;
  advanced: number;
  glassCount: number;
  glassStillPaused: number;
  glassUnchanged: number;
  glassStillRunning: number;
  glassAdvanced: number;
};

/**
 * 在一次 evaluate 内抓住同一批 CSSAnimation 实例（含伪元素动画）采样前后 currentTime，
 * 不按数组索引跨次匹配，避免伪元素/隐藏节点顺序差异造成误判。
 * 滚动驱动的动画（`animation-timeline: scroll()`，天空云层的视差）时钟跟滚动条走，页面静止时
 * 既不前进也不算「被冻住」，不纳入这组按时间推进 / 冻结的比对（见 weather-global-helpers 的 readSceneCssClocks）。
 */
async function measureBackdropClocks(
  page: Page,
  waitMs: number,
  initialState: "running" | "paused",
): Promise<BackdropClockProgress> {
  return page.locator(".weather-backdrop").evaluate(
    (backdrop, { wait, state }) =>
      new Promise<BackdropClockProgress>((resolve) => {
        const timeOf = (animation: CSSAnimation) =>
          typeof animation.currentTime === "number" ? animation.currentTime : 0;
        const isScrollDriven = (animation: Animation) =>
          (animation.timeline as { constructor?: { name?: string } } | null)
            ?.constructor?.name === "ScrollTimeline";
        const collect = (root: Element | null) =>
          root
            ? (root
                .getAnimations({ subtree: true })
                .filter(
                  (animation): animation is CSSAnimation =>
                    animation instanceof CSSAnimation &&
                    animation.playState === state &&
                    !isScrollDriven(animation),
                ) as CSSAnimation[])
            : [];
        const all = collect(backdrop);
        const glass = collect(backdrop.querySelector(".weather-rain-glass"));
        const before = all.map(timeOf);
        const glassBefore = glass.map(timeOf);

        setTimeout(() => {
          let stillPaused = 0;
          let unchanged = 0;
          let stillRunning = 0;
          let advanced = 0;
          all.forEach((animation, index) => {
            const now = timeOf(animation);
            if (animation.playState === "paused") stillPaused += 1;
            if (animation.playState === "running") stillRunning += 1;
            if (now === before[index]) unchanged += 1;
            if (now > before[index]) advanced += 1;
          });

          let glassStillPaused = 0;
          let glassUnchanged = 0;
          let glassStillRunning = 0;
          let glassAdvanced = 0;
          glass.forEach((animation, index) => {
            const now = timeOf(animation);
            if (animation.playState === "paused") glassStillPaused += 1;
            if (animation.playState === "running") glassStillRunning += 1;
            if (now === glassBefore[index]) glassUnchanged += 1;
            if (now > glassBefore[index]) glassAdvanced += 1;
          });

          resolve({
            count: all.length,
            stillPaused,
            unchanged,
            stillRunning,
            advanced,
            glassCount: glass.length,
            glassStillPaused,
            glassUnchanged,
            glassStillRunning,
            glassAdvanced,
          });
        }, wait);
      }),
    { wait: waitMs, state: initialState },
  );
}

/** 整个 .weather-backdrop（scene + glass）的 CSS 动画时钟都停止前进；requireGlass 时玻璃层也必须有动画被冻结。 */
export async function expectBackdropPhaseFrozen(
  page: Page,
  waitMs = 160,
  { requireGlass = true }: { requireGlass?: boolean } = {},
) {
  await expectBackdropCssAnimationsPaused(page);
  const result = await measureBackdropClocks(page, waitMs, "paused");
  expect(
    result.count,
    "冻结时 .weather-backdrop 应有 CSSAnimation",
  ).toBeGreaterThan(0);
  expect(result.stillPaused, "冻结后所有 CSSAnimation 仍应保持 paused").toBe(
    result.count,
  );
  expect(result.unchanged, "冻结后所有 CSSAnimation currentTime 不应变化").toBe(
    result.count,
  );
  if (requireGlass) {
    expect(
      result.glassCount,
      "冻结时 .weather-rain-glass 内应有正在检查的 CSSAnimation",
    ).toBeGreaterThan(0);
    expect(
      result.glassStillPaused,
      "玻璃层 CSSAnimation 应全部保持 paused",
    ).toBe(result.glassCount);
    expect(
      result.glassUnchanged,
      "玻璃层 CSSAnimation currentTime 不应变化",
    ).toBe(result.glassCount);
  }
}

/** 整个 .weather-backdrop（scene + glass）的 CSS 动画时钟都继续推进，不残留被单独冻住的层。 */
export async function expectBackdropPhaseAdvancing(
  page: Page,
  waitMs = 160,
  { requireGlass = true }: { requireGlass?: boolean } = {},
) {
  await expectBackdropCssAnimationsRunning(page);
  const result = await measureBackdropClocks(page, waitMs, "running");
  expect(
    result.count,
    "恢复播放时 .weather-backdrop 应有 running CSSAnimation",
  ).toBeGreaterThan(0);
  expect(result.stillRunning, "采样期间背板 CSSAnimation 应持续 running").toBe(
    result.count,
  );
  expect(result.advanced, "恢复后所有背板 CSSAnimation 时钟都应前进").toBe(
    result.count,
  );
  if (requireGlass) {
    expect(
      result.glassCount,
      "恢复后玻璃层应有运行中的 CSSAnimation",
    ).toBeGreaterThan(0);
    expect(result.glassStillRunning, "玻璃层 CSSAnimation 应持续 running").toBe(
      result.glassCount,
    );
    expect(result.glassAdvanced, "玻璃层所有 CSSAnimation 时钟都应前进").toBe(
      result.glassCount,
    );
  }
}

export type RainLayerCounts = {
  streaks: number;
  visibleStreaks: number;
  impacts: number;
  visibleImpacts: number;
  glassStreaks: number;
  visibleGlassStreaks: number;
  glassDrops: number;
  visibleGlassDrops: number;
  particles: number;
  glassParticles: number;
};

/**
 * 统计雨丝/撞击/玻璃水滴 DOM 总数与“渲染可见”数量：
 * 可见性看自身及祖先 display/visibility 与渲染盒（getClientRects），不看关键帧瞬时 opacity
 * （雨丝与撞击在周期内有 opacity:0 关键帧，单帧读 opacity 会把正在跑的动画误判成隐藏）。
 */
export async function readRainLayerCounts(
  page: Page,
): Promise<RainLayerCounts> {
  return page.evaluate(() => {
    const isRendered = (element: Element) => {
      const style = getComputedStyle(element);
      return (
        style.display !== "none" &&
        style.visibility !== "hidden" &&
        element.getClientRects().length > 0
      );
    };
    const countGroup = (selector: string) => {
      const all = Array.from(document.querySelectorAll(selector));
      return { total: all.length, visible: all.filter(isRendered).length };
    };
    const streaks = countGroup(".weather-backdrop .weather-rain-streak");
    const impacts = countGroup(".weather-backdrop .weather-rain-impact");
    const glassStreaks = countGroup(
      ".weather-rain-glass .weather-glass-rain-streak",
    );
    const glassDrops = countGroup(".weather-rain-glass .weather-glass-drop");
    return {
      streaks: streaks.total,
      visibleStreaks: streaks.visible,
      impacts: impacts.total,
      visibleImpacts: impacts.visible,
      glassStreaks: glassStreaks.total,
      visibleGlassStreaks: glassStreaks.visible,
      glassDrops: glassDrops.total,
      visibleGlassDrops: glassDrops.visible,
      particles: document.querySelectorAll(".weather-particle").length,
      glassParticles: document.querySelectorAll(
        ".weather-rain-glass .weather-particle",
      ).length,
    };
  });
}

/**
 * 验证某一类装饰节点（雨丝 .weather-rain-streak、撞击 .weather-rain-impact、玻璃层等）
 * 不只是静态样式：其自身/子元素/伪元素上确实有 running CSSAnimation，且所有时钟持续推进。
 */
export async function expectRainLayerCssAdvancing(
  page: Page,
  selector: string,
  label: string,
  waitMs = 180,
) {
  const runningCount = () =>
    page.evaluate((sel) => {
      const found = new Set<Animation>();
      for (const element of document.querySelectorAll(sel)) {
        for (const animation of element.getAnimations({ subtree: true })) {
          if (
            animation instanceof CSSAnimation &&
            animation.playState === "running"
          ) {
            found.add(animation);
          }
        }
      }
      return found.size;
    }, selector);

  await expect
    .poll(runningCount, {
      message: `${label}（${selector}）应有正在运行的 CSS 关键帧动画`,
    })
    .toBeGreaterThan(0);

  const result = await page.evaluate(
    ({ sel, wait }) =>
      new Promise<{ count: number; stillRunning: number; advanced: number }>(
        (resolve) => {
          const found = new Set<Animation>();
          for (const element of document.querySelectorAll(sel)) {
            for (const animation of element.getAnimations({ subtree: true })) {
              if (
                animation instanceof CSSAnimation &&
                animation.playState === "running"
              ) {
                found.add(animation);
              }
            }
          }
          const animations = [...found] as CSSAnimation[];
          const before = animations.map((animation) =>
            typeof animation.currentTime === "number"
              ? animation.currentTime
              : 0,
          );
          setTimeout(() => {
            let stillRunning = 0;
            let advanced = 0;
            animations.forEach((animation, index) => {
              const current =
                typeof animation.currentTime === "number"
                  ? animation.currentTime
                  : 0;
              if (animation.playState === "running") stillRunning += 1;
              if (current > before[index]) advanced += 1;
            });
            resolve({ count: animations.length, stillRunning, advanced });
          }, wait);
        },
      ),
    { sel: selector, wait: waitMs },
  );

  expect(result.count, `${label} 采样到的 CSS 动画数量`).toBeGreaterThan(0);
  expect(result.stillRunning, `${label} 动画应保持 running`).toBe(result.count);
  expect(result.advanced, `${label} 动画时钟应全部实际推进`).toBe(result.count);
}

export type RainGlassExpectation = {
  force?: string | number;
  day?: boolean;
  intensity?: string;
  paused?: boolean;
};

/**
 * 雨天/雷暴 animated 时的玻璃层契约：
 * 与 scene 同级且全局唯一、不是 scene、不带 particle、含凝结层与 8 个水滴、根 data-* 齐全且与 scene 同步。
 */
export async function expectRainGlassMounted(
  page: Page,
  expected: RainGlassExpectation = {},
) {
  const glass = rainGlassLocator(page);
  await expect(page.locator(".weather-backdrop"), "全站背板唯一").toHaveCount(
    1,
  );
  await expect(glass, "雨/雷暴 animated 时玻璃层全局唯一").toHaveCount(1);
  await expect(
    page.locator(".weather-backdrop > .weather-rain-glass"),
    "玻璃层应是 .weather-backdrop 的直接子节点（与 .weather-scene 同级）",
  ).toHaveCount(1);

  expect(
    await glass.evaluate((element) =>
      element.classList.contains("weather-scene"),
    ),
    "glass 自身不能带 weather-scene 类",
  ).toBe(false);
  expect(
    await glass.evaluate((element) =>
      element.classList.contains("weather-particle"),
    ),
    "glass 自身不能带 weather-particle 类",
  ).toBe(false);
  await expect(glass.locator(".weather-scene")).toHaveCount(0);
  await expect(glass.locator(".weather-particle")).toHaveCount(0);

  await expect(glass.locator(".weather-rain-glass-condensation")).toHaveCount(
    1,
  );
  await expect(glass.locator(".weather-glass-drop")).toHaveCount(8);

  await expect(glass).toHaveAttribute("data-animated", "true");
  await expect(glass).toHaveCSS("pointer-events", "none");

  const scene = weatherSceneLocator(page);
  await expect(scene).toHaveCount(1);
  const sceneAttrs = await scene.evaluate((element) => ({
    paused: element.getAttribute("data-paused"),
    force: element.getAttribute("data-weather-force"),
    day: element.getAttribute("data-day"),
    intensity: element.getAttribute("data-intensity"),
  }));
  await expect(glass).toHaveAttribute(
    "data-paused",
    expected.paused !== undefined
      ? String(expected.paused)
      : (sceneAttrs.paused ?? "false"),
  );
  await expect(glass).toHaveAttribute(
    "data-weather-force",
    String(expected.force ?? sceneAttrs.force ?? ""),
  );
  await expect(glass).toHaveAttribute(
    "data-day",
    expected.day !== undefined
      ? String(expected.day)
      : String(sceneAttrs.day ?? ""),
  );
  const intensity = expected.intensity ?? sceneAttrs.intensity;
  if (intensity !== null && intensity !== undefined) {
    await expect(glass).toHaveAttribute("data-intensity", intensity);
  }

  // force >= 1 时玻璃根与至少一部分水滴可见；force 0 整层 display:none 由专门断言覆盖。
  await expect(glass.locator(".weather-glass-rain-streak")).toHaveCount(10);
  const forceValue = Number(expected.force ?? sceneAttrs.force);
  if (Number.isFinite(forceValue) && forceValue >= 1) {
    await expect(glass).toBeVisible();
    await expect(
      glass.locator(".weather-rain-glass-condensation"),
    ).toBeVisible();
    const counts = await readRainLayerCounts(page);
    expect(counts.glassDrops).toBe(8);
    expect(counts.glassParticles).toBe(0);
    expect(counts.visibleGlassDrops).toBeGreaterThan(0);
  }
  return glass;
}

/** 真实触发组件监听的 visibilitychange，并直接改变它读取的 document.hidden。 */
export async function setDocumentHidden(page: Page, hidden: boolean) {
  await page.evaluate((nextHidden) => {
    Object.defineProperty(document, "hidden", {
      configurable: true,
      get: () => nextHidden,
    });
    Object.defineProperty(document, "visibilityState", {
      configurable: true,
      get: () => (nextHidden ? "hidden" : "visible"),
    });
    document.dispatchEvent(new Event("visibilitychange"));
  }, hidden);
  await expect.poll(() => page.evaluate(() => document.hidden)).toBe(hidden);
}

export async function nextAnimationFrames(page: Page, frames = 2) {
  await page.evaluate(
    (count) =>
      new Promise<void>((resolve) => {
        const tick = (left: number) => {
          if (left <= 0) {
            resolve();
            return;
          }
          requestAnimationFrame(() => tick(left - 1));
        };
        tick(count);
      }),
    frames,
  );
}

/** 场景与卡片各自的全部 getAnimations（含 WAAPI）数量。 */
export async function sceneAndCardAnimations(page: Page) {
  return weatherSceneLocator(page).evaluate((sceneElement) => {
    const card = document.querySelector('[aria-label="当前天气"]');
    return {
      scene: sceneElement.getAnimations({ subtree: true }).length,
      card: card ? card.getAnimations({ subtree: true }).length : -1,
    };
  });
}

export async function sceneAnimationDetails(page: Page) {
  return weatherSceneLocator(page).evaluate((sceneElement) =>
    sceneElement.getAnimations({ subtree: true }).map((animation) => {
      const effect = animation.effect;
      const target = effect && "target" in effect ? effect.target : null;
      return {
        type: animation.constructor.name,
        name: animation instanceof CSSAnimation ? animation.animationName : "",
        state: animation.playState,
        currentTime: animation.currentTime,
        target: target instanceof Element ? target.className : "",
      };
    }),
  );
}

export async function sceneAndCardRunningAnimations(page: Page) {
  return weatherSceneLocator(page).evaluate((sceneElement) => {
    const card = document.querySelector('[aria-label="当前天气"]');
    const running = (root: Element | null) =>
      root
        ? root
            .getAnimations({ subtree: true })
            .filter((animation) => animation.playState === "running").length
        : -1;
    return { scene: running(sceneElement), card: running(card) };
  });
}

type SwitchProbeSummary = {
  samples: number;
  maxScene: number;
  maxCard: number;
  motionEvents: number;
};

type SwitchProbeState = {
  samples: number;
  maxScene: number;
  maxCard: number;
  motionEvents: number;
  rafId: number;
  observer: MutationObserver;
  onMotionEvent: (event: Event) => void;
  stop: () => SwitchProbeSummary;
};

declare global {
  interface Window {
    __weatherSwitchProbe?: SwitchProbeState;
  }
}

/**
 * 在切城前挂上探针：MutationObserver 在 React 每次提交 DOM 的同一微任务里同步读
 * getAnimations，并用 rAF 连续采样；同时捕获 animationstart / transitionrun。
 * 这样能抓到“切城瞬间一闪而过”的动画，而不是等动画结束后再查一次 0。
 */
export async function installSwitchAnimationProbe(page: Page) {
  await page.evaluate(() => {
    const state: SwitchProbeState = {
      samples: 0,
      maxScene: 0,
      maxCard: 0,
      motionEvents: 0,
      rafId: 0,
      observer: null as unknown as MutationObserver,
      onMotionEvent: () => {},
      stop: (): SwitchProbeSummary => ({
        samples: 0,
        maxScene: 0,
        maxCard: 0,
        motionEvents: 0,
      }),
    };

    const sample = () => {
      const scene = document.querySelector(".weather-scene");
      const card = document.querySelector('[aria-label="当前天气"]');
      // finished/已移除的动画不再产生运动；探针只记录真正 running 的对象。
      const running = (root: Element | null) =>
        root
          ? root
              .getAnimations({ subtree: true })
              .filter((animation) => animation.playState === "running").length
          : 0;
      const sceneCount = running(scene);
      const cardCount = running(card);
      state.samples += 1;
      state.maxScene = Math.max(state.maxScene, sceneCount);
      state.maxCard = Math.max(state.maxCard, cardCount);
    };

    const insideWeather = (target: EventTarget | null) =>
      target instanceof Element &&
      (Boolean(target.closest(".weather-scene")) ||
        Boolean(target.closest('[aria-label="当前天气"]')));

    state.onMotionEvent = (event: Event) => {
      if (insideWeather(event.target)) {
        state.motionEvents += 1;
      }
      sample();
    };

    state.observer = new MutationObserver(() => sample());
    state.observer.observe(document.body, {
      subtree: true,
      childList: true,
      attributes: true,
      characterData: true,
    });
    document.addEventListener("animationstart", state.onMotionEvent, true);
    document.addEventListener("transitionrun", state.onMotionEvent, true);

    const loop = () => {
      sample();
      state.rafId = requestAnimationFrame(loop);
    };
    state.rafId = requestAnimationFrame(loop);
    sample();

    state.stop = () => {
      cancelAnimationFrame(state.rafId);
      state.observer.disconnect();
      document.removeEventListener("animationstart", state.onMotionEvent, true);
      document.removeEventListener("transitionrun", state.onMotionEvent, true);
      sample();
      delete window.__weatherSwitchProbe;
      return {
        samples: state.samples,
        maxScene: state.maxScene,
        maxCard: state.maxCard,
        motionEvents: state.motionEvents,
      };
    };

    window.__weatherSwitchProbe = state;
  });
}

export async function stopSwitchAnimationProbe(page: Page) {
  const summary = await page.evaluate(() => {
    const probe = window.__weatherSwitchProbe;
    if (!probe) throw new Error("切城动画探针未安装或已停止");
    return probe.stop();
  });
  return summary;
}

/**
 * 天气模块本身、内部卡片/轨道/按钮不横向撑破视口，且触控按钮宽高都 >= 44px。
 * 省略号 <p> 自身 scrollWidth 大于 clientWidth 是设计行为，所以只检查外层容器与按钮不溢出。
 */
export async function expectWeatherFitsAndTouchable(page: Page, label: string) {
  await expectNoHorizontalOverflow(page, label);
  const measured = await page.evaluate(() => {
    const vw = document.documentElement.clientWidth;
    const problems: string[] = [];
    const visibleRects = (selector: string) =>
      [...document.querySelectorAll<HTMLElement>(selector)].filter(
        (element) => element.getBoundingClientRect().width > 0,
      );

    for (const selector of [
      ".weather-city-switch",
      ".weather-card",
      ".weather-card-heading",
      ".weather-card-place",
      ".weather-card-details",
      ".weather-card-footer",
      ".weather-message",
      ".weather-city-option",
      ".weather-nearby",
    ]) {
      for (const element of visibleRects(selector)) {
        const rect = element.getBoundingClientRect();
        if (rect.left < -1 || rect.right > vw + 1) {
          problems.push(
            `${selector} 超出视口（left=${Math.round(rect.left)}, right=${Math.round(rect.right)}, vw=${vw}）`,
          );
        }
      }
    }

    for (const selector of [
      ".weather-card",
      ".weather-city-switch",
      ".weather-city-option",
      ".weather-nearby",
    ]) {
      for (const element of visibleRects(selector)) {
        if (element.scrollWidth - element.clientWidth > 1) {
          problems.push(
            `${selector} 内部横向溢出 ${element.scrollWidth - element.clientWidth}px`,
          );
        }
      }
    }

    const buttons = visibleRects(".weather-city-option, .weather-nearby").map(
      (element) => {
        const rect = element.getBoundingClientRect();
        return {
          text: (element.textContent ?? "").trim().slice(0, 24),
          width: rect.width,
          height: rect.height,
        };
      },
    );

    return { problems, buttons };
  });

  expect(measured.problems, `${label} 布局`).toEqual([]);
  expect(
    measured.buttons.length,
    `${label} 应找到天气触控按钮`,
  ).toBeGreaterThanOrEqual(2);
  for (const button of measured.buttons) {
    expect(
      button.width,
      `${label} 按钮「${button.text}」宽度`,
    ).toBeGreaterThanOrEqual(44);
    expect(
      button.height,
      `${label} 按钮「${button.text}」高度`,
    ).toBeGreaterThanOrEqual(44);
  }
}

export type WeatherScreenshotOptions = {
  condition?: string;
  day?: boolean;
  force?: number;
  theme?: "light" | "dark";
  reduced?: boolean;
};

/**
 * 保存代表性截图：等目标天气、字体 ready、整帧交叉淡化收尾与稳定帧；
 * 动态场景用 Web Animations pause() 固定当前相位（粒子保持自然分布），
 * 绝不使用 Playwright 的禁用动画截图选项（它会把粒子相位打回起点）。
 * 文件名固定含场景 slug 与 project.name。
 */
export async function captureWeatherScreenshot(
  page: Page,
  sceneSlug: string,
  options: WeatherScreenshotOptions = {},
) {
  const card = weatherRegion(page);
  const scene = weatherSceneLocator(page);
  await expect(card).toHaveCount(1);
  await expect(card).toBeVisible();
  await expect(scene).toHaveCount(1);

  if (options.condition !== undefined) {
    await expect(scene).toHaveAttribute(
      "data-weather-scene",
      options.condition,
    );
  }
  if (options.day !== undefined) {
    await expect(scene).toHaveAttribute("data-day", String(options.day));
  }
  if (options.force !== undefined) {
    await expect(scene).toHaveAttribute(
      "data-weather-force",
      String(options.force),
    );
  }
  if (options.theme !== undefined) {
    await expect(page.locator("html")).toHaveAttribute(
      "data-theme",
      options.theme,
    );
  }

  // 先等字体就绪，再做布局与相位稳定判断。
  await page.evaluate(() => document.fonts.ready.then(() => true));
  await expect
    .poll(() => page.evaluate(() => document.fonts.status))
    .toBe("loaded");

  await page.evaluate(() => window.scrollTo(0, 0));
  await card.scrollIntoViewIfNeeded();

  const animated =
    !options.reduced && (await scene.getAttribute("data-animated")) === "true";

  if (animated) {
    await expect(scene).toHaveAttribute("data-animated", "true");
    await expect(scene).toHaveAttribute("data-paused", "false");
    await expect(scene.locator(".weather-scene-frame")).toHaveCount(1);
    await expect(scene.locator(".weather-scene-frame")).toHaveCSS(
      "opacity",
      "1",
    );
    await nextAnimationFrames(page, 2);

    // 同时冻结 scene、同级 ground/glass 与卡片的 CSSAnimation；JSHandle 直接持有实例引用，
    // 截图后在 finally 里恢复播放，避免截完图还把背板留在暂停态影响后续断言。
    const pausedHandle = await scene.evaluateHandle((sceneElement) => {
      const cardElement = document.querySelector('[aria-label="当前天气"]');
      const glassElement = document.querySelector(".weather-rain-glass");
      const groundElement = document.querySelector(".weather-ground-impacts");
      const roots = [
        sceneElement,
        cardElement,
        glassElement,
        groundElement,
      ].filter((root): root is Element => root !== null);
      const seen = new Set<Animation>();
      const running: CSSAnimation[] = [];
      for (const root of roots) {
        for (const animation of root.getAnimations({ subtree: true })) {
          if (
            animation instanceof CSSAnimation &&
            !seen.has(animation) &&
            animation.playState === "running"
          ) {
            seen.add(animation);
            animation.pause();
            running.push(animation);
          }
        }
      }
      return running;
    });

    try {
      // 给浏览器一个提交暂停和完成样式重算的机会，再记录冻结基线。
      await nextAnimationFrames(page, 2);

      // 暂停后确认相位不再变化，且场景与卡片都没有还在 running 的动画。
      await expectScenePhaseFrozen(page, 120);
      await expect
        .poll(() => sceneAndCardRunningAnimations(page))
        .toEqual({ scene: 0, card: 0 });

      // glass 若挂载（雨天/雷暴动态场景），同样要求 CSS 动画全部 paused 且时钟冻结。
      if ((await rainGlassLocator(page).count()) > 0) {
        await expectGlassCssAnimationsPaused(page);
        await expectBackdropPhaseFrozen(page, 120, { requireGlass: true });
      }
    } finally {
      await page.evaluate((animations) => {
        for (const animation of animations) animation.play();
      }, pausedHandle);
      await pausedHandle.dispose();
    }
  } else {
    await expect(scene).toHaveAttribute("data-animated", "false");
    await expect(
      rainGlassLocator(page),
      "reduce 或 ambientEnabled=false 时不应挂载玻璃层",
    ).toHaveCount(0);
    await nextAnimationFrames(page, 2);
    expect(await sceneAndCardAnimations(page)).toEqual({ scene: 0, card: 0 });
    await nextAnimationFrames(page, 2);
    expect(await sceneAndCardAnimations(page)).toEqual({ scene: 0, card: 0 });
  }

  await page.mouse.move(0, 0);
  const fileName = `${sceneSlug}-${test.info().project.name}.png`;
  const path = test.info().outputPath(fileName);
  await page.screenshot({ path, animations: "allow" });
  test
    .info()
    .attachments.push({ name: fileName, path, contentType: "image/png" });
  return fileName;
}
